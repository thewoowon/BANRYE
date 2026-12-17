import type { Action, CapturedLog, Observation, OracleVerdict, TargetAdapter, TargetSession, TrialStatus } from '../core/types.js';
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
  /**
   * Target diagnostic output, captured only for trials that did not complete cleanly and only
   * from targets that offer it (container targets). Absent/null otherwise.
   */
  readonly targetLog?: CapturedLog | null;
  /** Why a capture that was attempted produced nothing (unavailable, failed, timed out). */
  readonly targetLogError?: string | null;
}

/** Upper bound for one log capture; independent of the trial deadline (diagnostics after the fact). */
export const LOG_CAPTURE_TIMEOUT_MS = 15_000;

export interface TrialInput {
  readonly adapter: TargetAdapter;
  readonly domain: AnyDomainPack;
  readonly rules: readonly AuthoritativeRule[];
  readonly initial: unknown;
  readonly actions: readonly Action[];
  /** Absolute epoch-ms deadline. Cooperative only: in-process code cannot be preempted. */
  readonly deadline: number;
  readonly signal?: AbortSignal;
  /**
   * When to ask the target for its log (targets without `captureLog` are never asked).
   * Default 'unless_completed'; replays use 'always' so reproduced and non-reproduced runs can be compared.
   */
  readonly logCapture?: 'unless_completed' | 'always';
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

/** Everything a trial needs except the action sequence. */
export type TrialSetup = Omit<TrialInput, 'actions'>;

type FinishExtra = { failedStepIndex?: number; detail?: string; violatedRules?: string[]; closeError?: string | null; sessionFresh?: boolean | null };

/**
 * Step-wise trial execution: fresh session → fresh-state guard → per action
 * observe/execute/observe → validate → evaluate approved rules. The trial ends at the
 * first step with a violation (explicit M1 policy) or at the first abnormal condition;
 * after that `step` refuses further actions. Abnormal conditions are recorded, never
 * converted into success: the affected step receives `inconclusive` verdicts for every
 * rule. Used by `runTrial` (fixed sequences) and by drivers that choose the next action
 * from what has been observed so far (model-based baselines).
 */
export class TrialStepper {
  private readonly steps: StepRecord[] = [];
  private readonly oracleErrors: { ruleId: string; stepIndex: number; error: string }[] = [];
  private readonly controller = new AbortController();
  private readonly onAbort = () => this.controller.abort();
  private session: TargetSession | null = null;
  private ended: TrialRecord | null = null;
  private previousAfter: unknown = null;
  private closed: TrialRecord | null = null;

  private constructor(private readonly input: TrialSetup) {}

  /** Opens a fresh session and checks it. Never throws: failures end the trial. */
  static async open(input: TrialSetup): Promise<TrialStepper> {
    const stepper = new TrialStepper(input);
    await stepper.start();
    return stepper;
  }

  /** The terminal record once the trial has ended (violation or abnormal), else null. */
  get terminal(): TrialRecord | null {
    return this.ended;
  }

  /** Completed step records so far (read-only view). */
  get records(): readonly StepRecord[] {
    return this.steps;
  }

  /** The validated, canonical state after the last completed step (initial state before any step). */
  get currentState(): unknown {
    return this.previousAfter;
  }

  /** Executes one action. Returns the step record, or null if the trial had already ended or ended without a judged step. */
  async step(action: Action): Promise<StepRecord | null> {
    if (this.ended || this.closed) return null;
    const { domain, rules, initial, deadline } = this.input;
    const index = this.steps.length;
    const session = this.session as TargetSession;
    if (!domain.actionSchema.safeParse(action).success) {
      this.ended = this.finish('invalid_action', { failedStepIndex: index, detail: `action ${index} rejected by ${domain.id} action schema`, sessionFresh: true });
      return null;
    }
    if (this.input.signal?.aborted) {
      this.ended = this.finish('aborted', { failedStepIndex: index, detail: 'run aborted', sessionFresh: true });
      return null;
    }
    if (Date.now() >= deadline) {
      this.ended = this.finish('aborted', { failedStepIndex: index, detail: 'time budget exhausted before step', sessionFresh: true });
      return null;
    }

    const previousAfter = this.previousAfter;
    const before = await this.observeValidated();
    if (!before.ok) return this.abnormal(index, action, before.error, 'before');
    if (!canonicalEquals(before.state, previousAfter)) {
      return this.abnormalStatus(index, action, 'invalid_observation', 'state changed between steps without an action (nondeterministic or shared state)');
    }

    let rawResult: unknown;
    try {
      rawResult = await withDeadline(session.execute(action), deadline);
    } catch (error) {
      if (error instanceof DeadlineExceeded) return this.abnormalStatus(index, action, 'step_timeout', describeError(error));
      if (error instanceof UnsupportedActionError) return this.abnormalStatus(index, action, 'unsupported_action', describeError(error));
      return this.abnormalStatus(index, action, 'target_error', describeError(error));
    }
    const parsedResult = domain.resultSchema.safeParse(rawResult);
    if (!parsedResult.success) return this.abnormalStatus(index, action, 'invalid_observation', 'result does not match the domain result contract');

    const after = await this.observeValidated();
    if (!after.ok) return this.abnormal(index, action, after.error, 'after');

    const observation: Observation = { index, action, before: before.state, result: parsedResult.data, after: after.state };
    const evaluation = evaluateStep(rules, initial, this.steps, observation);
    const record: StepRecord = { ...observation, verdicts: evaluation.verdicts };
    this.steps.push(record);
    this.previousAfter = after.state;
    if (evaluation.oracleErrors.length > 0) {
      for (const e of evaluation.oracleErrors) this.oracleErrors.push({ ...e, stepIndex: index });
      this.ended = this.finish('oracle_error', { failedStepIndex: index, detail: evaluation.oracleErrors.map((e) => `${e.ruleId}: ${e.error}`).join('; '), sessionFresh: true });
      return record;
    }
    const violated = Object.entries(evaluation.verdicts)
      .filter(([, v]) => v.kind === 'violated')
      .map(([id]) => id);
    if (violated.length > 0) this.ended = this.finish('stopped_on_violation', { violatedRules: violated, sessionFresh: true });
    return record;
  }

  /** Closes the session (if one was opened) and returns the final record. Idempotent. */
  async close(): Promise<TrialRecord> {
    if (this.closed) return this.closed;
    const result = this.ended ?? this.finish('completed', { sessionFresh: true });
    if (this.session === null) {
      this.closed = result;
      return result;
    }
    this.input.signal?.removeEventListener('abort', this.onAbort);
    // Diagnostics before close: a container target may discard its pod on close.
    let log: { targetLog: CapturedLog | null; targetLogError: string | null } | null = null;
    const wantLog = result.status !== 'completed' || this.input.logCapture === 'always';
    if (wantLog && this.session.captureLog) {
      try {
        const captured = await withDeadline(this.session.captureLog(LOG_CAPTURE_TIMEOUT_MS), Date.now() + LOG_CAPTURE_TIMEOUT_MS + 1000);
        log = { targetLog: captured, targetLogError: captured === null ? 'target offered no log for this session' : null };
      } catch (error) {
        log = { targetLog: null, targetLogError: describeError(error) };
      }
    }
    let closeError: string | null = null;
    try {
      await withDeadline(this.session.close(), Math.max(this.input.deadline, Date.now() + 1000));
    } catch (error) {
      closeError = describeError(error);
    }
    this.controller.abort();
    this.closed = { ...result, closeError, ...(log ?? {}) };
    return this.closed;
  }

  private async start(): Promise<void> {
    const { adapter, domain, initial, deadline } = this.input;
    this.input.signal?.addEventListener('abort', this.onAbort, { once: true });
    try {
      this.session = await withDeadline(adapter.createSession(initial, this.controller.signal), deadline);
    } catch (error) {
      this.input.signal?.removeEventListener('abort', this.onAbort);
      this.controller.abort();
      this.ended = this.finish(error instanceof DeadlineExceeded ? 'aborted' : 'session_failed', { detail: describeError(error) });
      return;
    }
    // Fresh-state guard: the session must report exactly the expected initial projection.
    const first = await this.observeValidated();
    if (!first.ok) {
      this.ended =
        first.error instanceof DeadlineExceeded
          ? this.finish('aborted', { detail: describeError(first.error) })
          : this.finish('invalid_observation', { failedStepIndex: 0, detail: `initial observation: ${describeError(first.error)}` });
      return;
    }
    const expected = domain.canonicalizeState(domain.expectedInitialProjection(initial));
    if (!canonicalEquals(first.state, expected)) {
      this.ended = this.finish('session_not_fresh', { detail: 'initial observation differs from the expected projection of the provided initial state', sessionFresh: false });
      return;
    }
    this.previousAfter = first.state;
  }

  private finish(status: TrialStatus, extra: FinishExtra = {}): TrialRecord {
    return {
      status,
      steps: this.steps,
      failedStepIndex: extra.failedStepIndex ?? null,
      detail: extra.detail ?? null,
      violatedRules: extra.violatedRules ?? [],
      oracleErrors: this.oracleErrors,
      closeError: extra.closeError ?? null,
      sessionFresh: extra.sessionFresh ?? null,
    };
  }

  private async observeValidated(): Promise<{ ok: true; state: unknown } | { ok: false; error: unknown }> {
    const { domain, deadline } = this.input;
    try {
      const raw = await withDeadline((this.session as TargetSession).observe(), deadline);
      const parsed = domain.stateSchema.safeParse(raw);
      if (!parsed.success) return { ok: false, error: new Error('observation does not match the domain state contract') };
      return { ok: true, state: domain.canonicalizeState(parsed.data) };
    } catch (error) {
      return { ok: false, error };
    }
  }

  private abnormal(index: number, action: Action, error: unknown, phase: string): null {
    if (error instanceof DeadlineExceeded) return this.abnormalStatus(index, action, 'step_timeout', `${phase} observation: ${describeError(error)}`);
    return this.abnormalStatus(index, action, 'invalid_observation', `${phase} observation: ${describeError(error)}`);
  }

  private abnormalStatus(index: number, action: Action, status: TrialStatus, detail: string): null {
    const { rules } = this.input;
    const inconclusiveAll = (reason: string): Record<string, OracleVerdict> =>
      Object.fromEntries(rules.map((r) => [r.rule.id, { kind: 'inconclusive', reason } satisfies OracleVerdict]));
    // Record the step with inconclusive verdicts so the affected rules cannot appear clean.
    this.steps.push({ index, action, before: null, result: null, after: null, verdicts: inconclusiveAll(`${status}: ${detail}`) });
    this.ended = this.finish(status, { failedStepIndex: index, detail, sessionFresh: true });
    return null;
  }
}

/**
 * Execute one trial over a fixed action sequence. Every action is validated against
 * the domain action schema before the target is touched.
 */
export async function runTrial(input: TrialInput): Promise<TrialRecord> {
  const { domain, actions } = input;
  for (let i = 0; i < actions.length; i++) {
    if (!domain.actionSchema.safeParse(actions[i]).success) {
      return {
        status: 'invalid_action',
        steps: [],
        failedStepIndex: i,
        detail: `action ${i} rejected by ${domain.id} action schema`,
        violatedRules: [],
        oracleErrors: [],
        closeError: null,
        sessionFresh: null,
      };
    }
  }
  const stepper = await TrialStepper.open(input);
  for (const action of actions) {
    if (stepper.terminal) break;
    await stepper.step(action);
  }
  return stepper.close();
}
