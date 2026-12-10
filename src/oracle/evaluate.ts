import type { Observation, OracleVerdict } from '../core/types.js';
import { describeError } from '../core/errors.js';
import { oracleVerdictSchema, type AuthoritativeRule } from './registry.js';

export interface StepEvaluation {
  readonly verdicts: Readonly<Record<string, OracleVerdict>>;
  /** Oracle failures are BANRYE internal errors; the affected verdict is `inconclusive`. */
  readonly oracleErrors: readonly { ruleId: string; error: string }[];
}

/**
 * Evaluate every authoritative rule on one validated step. An oracle that throws
 * or returns a malformed verdict never yields success: its verdict becomes
 * `inconclusive` and the error is surfaced so the run is marked `error`.
 */
export function evaluateStep(
  rules: readonly AuthoritativeRule[],
  initial: unknown,
  history: readonly Observation[],
  step: Observation,
): StepEvaluation {
  const verdicts: Record<string, OracleVerdict> = {};
  const oracleErrors: { ruleId: string; error: string }[] = [];
  for (const { rule, oracle, params } of rules) {
    try {
      const raw: unknown = oracle.evaluate({ params, initial, history, step });
      const parsed = oracleVerdictSchema.safeParse(raw);
      if (!parsed.success) {
        const error = `oracle ${oracle.id} returned a malformed verdict`;
        oracleErrors.push({ ruleId: rule.id, error });
        verdicts[rule.id] = { kind: 'inconclusive', reason: `oracle_error: ${error}` };
      } else {
        verdicts[rule.id] = parsed.data as OracleVerdict;
      }
    } catch (error) {
      const text = describeError(error);
      oracleErrors.push({ ruleId: rule.id, error: text });
      verdicts[rule.id] = { kind: 'inconclusive', reason: `oracle_error: ${text}` };
    }
  }
  return { verdicts, oracleErrors };
}
