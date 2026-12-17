import type { Action, OracleVerdict, TargetAdapter } from '../core/types.js';
import { canonicalHash } from '../core/canonical-json.js';
import type { AnyDomainPack } from '../domains/domain-pack.js';
import type { AuthoritativeRule } from '../oracle/registry.js';
import { runTrial, type StepRecord, type TrialRecord } from '../harness/trial-runner.js';
import type { ReplayResult, TraceEvidence } from '../evidence/schemas.js';
import type { CandidateOutcome } from '../strategies/shrink.js';

export function observationsHash(steps: readonly StepRecord[]): string {
  return canonicalHash(steps.map((s) => ({ index: s.index, action: s.action, before: s.before, result: s.result, after: s.after })));
}

export function classifyForRule(trial: TrialRecord, ruleId: string): CandidateOutcome {
  if (trial.status === 'stopped_on_violation') {
    const last = trial.steps[trial.steps.length - 1];
    if (trial.violatedRules.includes(ruleId) && last) return { kind: 'same_rule', violationIndex: last.index };
    return { kind: 'other_rule_only', rules: trial.violatedRules };
  }
  if (trial.status === 'completed') return { kind: 'no_violation' };
  return { kind: 'abnormal', detail: `${trial.status}: ${trial.detail ?? ''}` };
}

/** Build trace evidence from a trial that stopped on a violation of `ruleId`. */
export function traceEvidence(actions: readonly Action[], trial: TrialRecord, ruleId: string): TraceEvidence {
  const last = trial.steps[trial.steps.length - 1];
  const verdict = last?.verdicts[ruleId];
  if (!last || verdict?.kind !== 'violated') throw new Error(`trial did not end with a violation of ${ruleId}`);
  return {
    actions: actions.slice(0, last.index + 1).map((a) => ({ kind: a.kind, input: { ...a.input } })),
    violationStepIndex: last.index,
    steps: trial.steps.map((s) => ({ ...s, verdicts: { ...s.verdicts } })),
    verdict: verdict as Extract<OracleVerdict, { kind: 'violated' }>,
    observationsHash: observationsHash(trial.steps),
  };
}

export interface ReplayContext {
  readonly adapter: TargetAdapter;
  readonly domain: AnyDomainPack;
  readonly rules: readonly AuthoritativeRule[];
  readonly initial: unknown;
  readonly deadline: number;
}

/**
 * Exact replay of an explicit action sequence in a fresh session. Reproduced
 * means: the same rule is violated at the same step index. Byte-identical
 * observations are reported separately (`observationsIdentical`).
 */
export async function replayTrace(
  context: ReplayContext,
  trace: TraceEvidence,
  ruleId: string,
): Promise<{ result: ReplayResult; trial: TrialRecord }> {
  const trial = await runTrial({ ...context, actions: trace.actions, logCapture: 'always' });
  const outcome = classifyForRule(trial, ruleId);
  const sameRule = outcome.kind === 'same_rule';
  const sameIndex = sameRule && outcome.violationIndex === trace.violationStepIndex;
  const hash = trial.steps.length > 0 ? observationsHash(trial.steps) : null;
  const identical = hash !== null && hash === trace.observationsHash;
  let state: ReplayResult['state'];
  let detail: string;
  if (outcome.kind === 'abnormal') {
    state = 'blocked';
    detail = `replay could not reach a conclusion: ${outcome.detail}`;
  } else if (sameRule && sameIndex) {
    state = 'reproduced';
    detail = identical
      ? `${ruleId} violated again at step ${trace.violationStepIndex}; observations identical`
      : `${ruleId} violated again at step ${trace.violationStepIndex}; observations differ from the recorded trace`;
  } else {
    state = 'not_reproduced';
    detail =
      outcome.kind === 'same_rule'
        ? `${ruleId} violated at a different step (${outcome.violationIndex} vs ${trace.violationStepIndex})`
        : outcome.kind === 'other_rule_only'
          ? `only other rules violated: ${outcome.rules.join(', ')}`
          : `no violation observed on replay`;
  }
  return {
    trial,
    result: {
      state,
      freshSession: trial.sessionFresh,
      trialStatus: trial.status,
      sameRuleViolated: sameRule,
      sameStepIndex: sameIndex,
      observationsIdentical: identical,
      observationsHash: hash,
      detail,
    },
  };
}
