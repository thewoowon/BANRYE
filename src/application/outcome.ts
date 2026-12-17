import type { ExecutionStatus, RuleStatus } from '../core/types.js';

/**
 * Stable CLI exit codes (docs/cli.md):
 *   0  completed; every approved rule exercised; no violation observed (bounded scope only)
 *   1  approved-rule violation observed (findings attached)
 *   2  partial / blocked execution, or incomplete coverage (an approved rule
 *      not exercised or inconclusive, or a rule whose approval no longer covers
 *      its content, ADR-0020), or no approved rules
 *   3  configuration or internal error (including oracle failures)
 * Precedence: 3 > 2 (partial/blocked execution) > 1 (violation) > 2 (incomplete coverage) > 0.
 * A partial run that also observed a violation exits 2; its findings are still written.
 */
export const EXIT = { CLEAN: 0, VIOLATION: 1, INCOMPLETE: 2, ERROR: 3 } as const;

export type Outcome = 'violations_observed' | 'no_violation_observed_in_scope' | 'incomplete' | 'blocked' | 'error';

export function decideExit(
  executionStatus: ExecutionStatus,
  approvedRuleStatuses: readonly RuleStatus[],
  /** Rules marked approved that were not judged because their content changed after approval (ADR-0020). */
  staleApprovals = 0,
): { exitCode: number; outcome: Outcome } {
  const anyViolation = approvedRuleStatuses.includes('violation_observed');
  if (executionStatus === 'error') return { exitCode: EXIT.ERROR, outcome: 'error' };
  if (executionStatus === 'blocked') return { exitCode: EXIT.INCOMPLETE, outcome: 'blocked' };
  if (executionStatus === 'partial') return { exitCode: EXIT.INCOMPLETE, outcome: anyViolation ? 'violations_observed' : 'incomplete' };
  if (anyViolation) return { exitCode: EXIT.VIOLATION, outcome: 'violations_observed' };
  if (approvedRuleStatuses.length === 0 || staleApprovals > 0 || approvedRuleStatuses.some((s) => s !== 'no_violation_observed')) {
    return { exitCode: EXIT.INCOMPLETE, outcome: 'incomplete' };
  }
  return { exitCode: EXIT.CLEAN, outcome: 'no_violation_observed_in_scope' };
}

export function ruleStatusFrom(counts: { satisfied: number; violated: number; inconclusive: number }): RuleStatus {
  if (counts.violated > 0) return 'violation_observed';
  if (counts.inconclusive > 0) return 'inconclusive';
  if (counts.satisfied > 0) return 'no_violation_observed';
  return 'not_exercised';
}
