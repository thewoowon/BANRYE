import type { Action, Observation, OracleVerdict, TargetAdapter, TargetSession, TrialStatus } from '../core/types.js';
import { UnsupportedActionError, describeError } from '../core/errors.js';
import { canonicalEquals } from '../core/canonical-json.js';
import type { AnyDomainPack } from '../domains/domain-pack.js';
import type { AuthoritativeRule } from '../oracle/registry.js';
import { evaluateStep } from '../oracle/evaluate.js';

export interface StepRecord extends Observation {
  readonly verdicts: Readonly<Record<string, OracleVerdict>>;
}

export interface TrialRecord {
  readonly status: TrialStatus;
  /** Steps whose observation was completed (validated before/result/after). */
  readonly steps: readonly StepRecord[];
  /** Step index at which the trial ended abnormally, if any. */
  readonly failedStepIndex: number | null;
  readonly detail: string | null;
  /** Rule IDs with a `violated` verdict on the final step. */
  readonly violatedRules: readonly string[];
  readonly oracleErrors: readonly { ruleId: string; stepIndex: number; error: string }[];
  readonly closeError: string | null;
  readonly sessionFresh: boolean | null;
}

export interface TrialInput {
  readonly adapter: TargetAdapter;
  readonly domain: AnyDomainPack;
  readonly rules: readonly AuthoritativeRule[];
  readonly initial: unknown;
  readonly actions: readonly Action[];
  /** Absolute epoch-ms deadline. Cooperative only: in-process code cannot be preempted. */
  readonly deadline: number;
  readonly signal?: AbortSignal;
}

class DeadlineExceeded extends Error {}

function withDeadline<T>(promise: Promise<T>, deadline: number): Promise<T> {
  const remaining = deadline - Date.now();
  if (remaining <= 0) return Promise.reject(new DeadlineExceeded('deadline exceeded'));
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new DeadlineExceeded(`no response within ${remaining} ms`)), remaining);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

/**
 * Execute one trial: fresh session → fresh-state guard → for each action
 * observe/execute/observe → validate → evaluate approved rules. The trial stops at
 * the first step with a violation (explicit M1 policy) or at the first abnormal
 * condition. Abnormal conditions are recorded, never converted into success:
 * the affected step receives `inconclusive` verdicts for every rule.
 */
export async function runTrial(input: TrialInput): Promise<TrialRecord> {
  const { adapter, domain, rules, initial, actions, deadline } = input;
  const steps: StepRecord[] = [];
  const oracleErrors: { ruleId: string; stepIndex: number; error: string }[] = [];
  const inconclusiveAll = (reason: string): Record<string, OracleVerdict> =>
    Object.fromEntries(rules.map((r) => [r.rule.id, { kind: 'inconclusive', reason } satisfies OracleVerdict]));

  const finish = (
    status: TrialStatus,
    extra: { failedStepIndex?: number; detail?: string; violatedRules?: string[]; closeError?: string | null; sessionFresh?: boolean | null } = {},
  ): TrialRecord => ({
    status,
    steps,
    failedStepIndex: extra.failedStepIndex ?? null,
    detail: extra.detail ?? null,
    violatedRules: extra.violatedRules ?? [],
    oracleErrors,
    closeError: extra.closeError ?? null,
    sessionFresh: extra.sessionFresh ?? null,
  });

  // 1. Validate every action before touching the target.
  for (let i = 0; i < actions.length; i++) {
    const parsed = domain.actionSchema.safeParse(actions[i]);
    if (!parsed.success) return finish('invalid_action', { failedStepIndex: i, detail: `action ${i} rejected by ${domain.id} action schema` });
  }

  // 2. Fresh session.
  const controller = new AbortController();
  const onAbort = () => controller.abort();
  input.signal?.addEventListener('abort', onAbort, { once: true });
  let session: TargetSession;
  try {
    session = await withDeadline(adapter.createSession(initial, controller.signal), deadline);
  } catch (error) {
    input.signal?.removeEventListener('abort', onAbort);
    controller.abort();
    return finish(error instanceof DeadlineExceeded ? 'aborted' : 'session_failed', { detail: describeError(error) });
  }

  let result: TrialRecord;
  try {
    result = await executeInSession(session);
  } finally {
    input.signal?.removeEventListener('abort', onAbort);
  }
  let closeError: string | null = null;
  try {
    await withDeadline(session.close(), Math.max(deadline, Date.now() + 1000));
  } catch (error) {
    closeError = describeError(error);
  }
  controller.abort();
  return { ...result, closeError };

  async function observeValidated(): Promise<{ ok: true; state: unknown } | { ok: false; error: unknown }> {
    try {
      const raw = await withDeadline(session.observe(), deadline);
      const parsed = domain.stateSchema.safeParse(raw);
      if (!parsed.success) return { ok: false, error: new Error('observation does not match the domain state contract') };
      return { ok: true, state: domain.canonicalizeState(parsed.data) };
    } catch (error) {
      return { ok: false, error };
    }
  }

  async function executeInSession(s: TargetSession): Promise<TrialRecord> {
    // 3. Fresh-state guard: the session must report exactly the expected initial projection.
    const first = await observeValidated();
    if (!first.ok) {
      return first.error instanceof DeadlineExceeded
        ? finish('aborted', { detail: describeError(first.error) })
        : finish('invalid_observation', { failedStepIndex: 0, detail: `initial observation: ${describeError(first.error)}` });
    }
    const expected = domain.canonicalizeState(domain.expectedInitialProjection(initial));
    if (!canonicalEquals(first.state, expected)) {
      return finish('session_not_fresh', { detail: 'initial observation differs from the expected projection of the provided initial state', sessionFresh: false });
    }

    let previousAfter: unknown = first.state;
    for (let index = 0; index < actions.length; index++) {
      const action = actions[index] as Action;
      if (input.signal?.aborted) return finish('aborted', { failedStepIndex: index, detail: 'run aborted', sessionFresh: true });
      if (Date.now() >= deadline) return finish('aborted', { failedStepIndex: index, detail: 'time budget exhausted before step', sessionFresh: true });

      const before = await observeValidated();
      if (!before.ok) return abnormal(index, action, before.error, 'before');
      if (!canonicalEquals(before.state, previousAfter)) {
        return abnormalStatus(index, action, 'invalid_observation', 'state changed between steps without an action (nondeterministic or shared state)');
      }

      let rawResult: unknown;
      try {
        rawResult = await withDeadline(s.execute(action), deadline);
      } catch (error) {
        if (error instanceof DeadlineExceeded) return abnormalStatus(index, action, 'step_timeout', describeError(error));
        if (error instanceof UnsupportedActionError) return abnormalStatus(index, action, 'unsupported_action', describeError(error));
        return abnormalStatus(index, action, 'target_error', describeError(error));
      }
      const parsedResult = domain.resultSchema.safeParse(rawResult);
      if (!parsedResult.success) return abnormalStatus(index, action, 'invalid_observation', 'result does not match the domain result contract');

      const after = await observeValidated();
      if (!after.ok) return abnormal(index, action, after.error, 'after');

      const observation: Observation = { index, action, before: before.state, result: parsedResult.data, after: after.state };
      const evaluation = evaluateStep(rules, initial, steps, observation);
      steps.push({ ...observation, verdicts: evaluation.verdicts });
      previousAfter = after.state;
      if (evaluation.oracleErrors.length > 0) {
        for (const e of evaluation.oracleErrors) oracleErrors.push({ ...e, stepIndex: index });
        return finish('oracle_error', { failedStepIndex: index, detail: evaluation.oracleErrors.map((e) => `${e.ruleId}: ${e.error}`).join('; '), sessionFresh: true });
      }
      const violated = Object.entries(evaluation.verdicts)
        .filter(([, v]) => v.kind === 'violated')
        .map(([id]) => id);
      if (violated.length > 0) return finish('stopped_on_violation', { violatedRules: violated, sessionFresh: true });
    }
    return finish('completed', { sessionFresh: true });
  }

  function abnormal(index: number, action: Action, error: unknown, phase: string): TrialRecord {
    if (error instanceof DeadlineExceeded) return abnormalStatus(index, action, 'step_timeout', `${phase} observation: ${describeError(error)}`);
    return abnormalStatus(index, action, 'invalid_observation', `${phase} observation: ${describeError(error)}`);
  }

  function abnormalStatus(index: number, action: Action, status: TrialStatus, detail: string): TrialRecord {
    // Record the step with inconclusive verdicts so the affected rules cannot appear clean.
    steps.push({ index, action, before: null, result: null, after: null, verdicts: inconclusiveAll(`${status}: ${detail}`) });
    return finish(status, { failedStepIndex: index, detail, sessionFresh: true });
  }
}

