import type { Action } from '../core/types.js';

/** Outcome of running one candidate sequence in a fresh session. */
export type CandidateOutcome =
  | { readonly kind: 'same_rule'; readonly violationIndex: number }
  | { readonly kind: 'other_rule_only'; readonly rules: readonly string[] }
  | { readonly kind: 'no_violation' }
  | { readonly kind: 'abnormal'; readonly detail: string };

export type ShrinkStatus =
  | 'locally_minimal'
  | 'attempt_budget_exhausted'
  | 'time_budget_exhausted'
  | 'not_attempted'
  | 'unstable_original';

export interface ShrinkAttempt {
  readonly n: number;
  readonly op: 'rerun_original' | 'delete' | 'simplify';
  readonly index: number;
  readonly chunk: number;
  readonly candidateLength: number;
  readonly outcome: CandidateOutcome['kind'];
  readonly accepted: boolean;
}

export interface ShrinkResult {
  readonly status: ShrinkStatus;
  readonly actions: readonly Action[];
  readonly violationIndex: number;
  readonly attempts: number;
  readonly maxAttempts: number;
  readonly accepted: number;
  readonly rejectedNoViolation: number;
  readonly rejectedOtherRuleOnly: number;
  readonly rejectedAbnormal: number;
  readonly originalLength: number;
  readonly log: readonly ShrinkAttempt[];
}

export interface ShrinkInput {
  readonly actions: readonly Action[];
  readonly violationIndex: number;
  readonly maxAttempts: number;
  readonly deadline: number;
  /** Must run the candidate in a fresh session and classify it against the *target* rule. */
  readonly run: (candidate: readonly Action[]) => Promise<CandidateOutcome>;
  readonly simplify: (action: Action) => readonly Action[];
  readonly now?: () => number;
}

/**
 * Deterministic, bounded shrinking that never switches the target finding:
 * a candidate is accepted only when the *same rule* is violated again. Candidates
 * that violate only other rules are rejected and counted.
 *
 * Algorithm: (0) re-run the original trace once to detect nondeterminism;
 * (1) chunked deletion with halving chunk sizes down to single actions;
 * (2) per-action simplification from the domain's candidate list;
 * repeat (1)+(2) until a full pass accepts nothing. On normal termination the
 * result is *locally* minimal: no single action can be removed and no listed
 * simplification applies. It is not claimed to be globally minimal.
 */
export async function shrinkTrace(input: ShrinkInput): Promise<ShrinkResult> {
  const now = input.now ?? Date.now;
  const log: ShrinkAttempt[] = [];
  let current: readonly Action[] = input.actions.slice(0, input.violationIndex + 1);
  let violationIndex = input.violationIndex;
  const counts = { accepted: 0, no_violation: 0, other_rule_only: 0, abnormal: 0 };
  const originalLength = current.length;

  const result = (status: ShrinkStatus): ShrinkResult => ({
    status,
    actions: current,
    violationIndex,
    attempts: log.length,
    maxAttempts: input.maxAttempts,
    accepted: counts.accepted,
    rejectedNoViolation: counts.no_violation,
    rejectedOtherRuleOnly: counts.other_rule_only,
    rejectedAbnormal: counts.abnormal,
    originalLength,
    log,
  });

  if (input.maxAttempts === 0) return result('not_attempted');

  class Stop extends Error {
    constructor(readonly status: ShrinkStatus) {
      super(status);
    }
  }

  const attempt = async (op: ShrinkAttempt['op'], index: number, chunk: number, candidate: readonly Action[]): Promise<boolean> => {
    if (log.length >= input.maxAttempts) throw new Stop('attempt_budget_exhausted');
    if (now() >= input.deadline) throw new Stop('time_budget_exhausted');
    const outcome = await input.run(candidate);
    const accepted = outcome.kind === 'same_rule';
    log.push({ n: log.length + 1, op, index, chunk, candidateLength: candidate.length, outcome: outcome.kind, accepted });
    if (outcome.kind === 'same_rule') {
      if (op !== 'rerun_original') counts.accepted++;
      current = candidate.slice(0, outcome.violationIndex + 1);
      violationIndex = outcome.violationIndex;
    } else {
      counts[outcome.kind]++;
    }
    return accepted;
  };

  try {
    if (!(await attempt('rerun_original', 0, 0, current))) return result('unstable_original');

    let changed = true;
    while (changed) {
      changed = false;
      // (1) chunked deletion
      for (let chunk = Math.max(1, Math.floor(current.length / 2)); chunk >= 1; chunk = chunk === 1 ? 0 : Math.max(1, Math.floor(chunk / 2))) {
        let i = 0;
        while (i < current.length && current.length - chunk >= 1) {
          const candidate = [...current.slice(0, i), ...current.slice(i + chunk)];
          if (await attempt('delete', i, chunk, candidate)) changed = true;
          else i += chunk;
        }
      }
      // (2) simplification
      for (let i = 0; i < current.length; i++) {
        let progressed = true;
        while (progressed) {
          progressed = false;
          const action = current[i];
          if (action === undefined) break;
          for (const replacement of input.simplify(action)) {
            const candidate = current.map((a, j) => (j === i ? replacement : a));
            if (await attempt('simplify', i, 1, candidate)) {
              changed = true;
              progressed = true;
              break;
            }
          }
        }
      }
    }
    return result('locally_minimal');
  } catch (error) {
    if (error instanceof Stop) return result(error.status);
    throw error;
  }
}
