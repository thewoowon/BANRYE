import { z } from 'zod';
import type { Observation, OracleVerdict, Rule } from '../core/types.js';
import { ConfigError } from '../core/errors.js';
import { ruleContentHash } from '../core/rule-hash.js';

/**
 * Context handed to an oracle for one observed step.
 * - `initial` is the engine-owned initial fixture snapshot (not SUT-reported).
 * - `history` contains only prior steps of the same trial, already validated.
 * Oracles are pure functions of this context; they never see the SUT implementation.
 */
export interface OracleContext<S, R, I, P> {
  readonly params: P;
  readonly initial: I;
  readonly history: readonly Observation<S, R>[];
  readonly step: Observation<S, R>;
}

export interface OracleDefinition<S = unknown, R = unknown, I = unknown, P = unknown> {
  /** Registry key including major version, e.g. `rewards.idempotent-replay@1`. */
  readonly id: string;
  readonly description: string;
  readonly paramsSchema: z.ZodType<P>;
  evaluate(context: OracleContext<S, R, I, P>): OracleVerdict;
}

// The registry stores oracles with erased type parameters; domain packs guarantee
// (via validated observations) that each oracle receives its own contract types.
export type AnyOracle = OracleDefinition<any, any, any, any>;

export class OracleRegistry {
  readonly #oracles = new Map<string, AnyOracle>();

  constructor(oracles: readonly AnyOracle[] = []) {
    for (const oracle of oracles) this.register(oracle);
  }

  register(oracle: AnyOracle): void {
    if (this.#oracles.has(oracle.id)) throw new ConfigError(`duplicate oracle id in registry: ${oracle.id}`);
    this.#oracles.set(oracle.id, oracle);
  }

  get(id: string): AnyOracle | undefined {
    return this.#oracles.get(id);
  }

  ids(): string[] {
    return [...this.#oracles.keys()].sort();
  }
}

/** An approved rule bound to its trusted oracle and validated parameters. */
export interface AuthoritativeRule {
  readonly rule: Rule;
  readonly oracle: AnyOracle;
  readonly params: unknown;
}

export interface RuleAuthority {
  readonly authoritative: readonly AuthoritativeRule[];
  /** Draft or rejected rules, or approvals that do not cover the current content: reported as `unapproved`, never evaluated. */
  readonly unapproved: readonly Rule[];
  /** Why each unapproved rule is not authoritative, by rule id. */
  readonly reasons: ReadonlyMap<string, string>;
}

/** Why a rule may not produce verdicts, or null when its approval covers it. */
export function approvalGap(rule: Rule): string | null {
  if (rule.approval === 'draft') return 'draft: not approved';
  if (rule.approval === 'rejected') return 'rejected';
  if (rule.approval !== 'approved' || rule.approvalRecord === undefined) return 'approved without an approval record';
  const bound = rule.approvalRecord.ruleHash;
  if (bound !== undefined && bound !== ruleContentHash(rule)) {
    return 'rule content changed after approval (approvalRecord.ruleHash does not match): re-approval required';
  }
  return null;
}

/**
 * The single gate deciding which rules may produce verdicts. Only rules whose
 * approval is exactly `approved`, that carry an approval record, and whose content
 * still matches a content-bound record (ADR-0020) are bound to an oracle.
 * Everything else is excluded before any execution happens.
 */
export function resolveRuleAuthority(rules: readonly Rule[], registry: OracleRegistry): RuleAuthority {
  const authoritative: AuthoritativeRule[] = [];
  const unapproved: Rule[] = [];
  const reasons = new Map<string, string>();
  for (const rule of rules) {
    const gap = approvalGap(rule);
    if (gap !== null) {
      unapproved.push(rule);
      reasons.set(rule.id, gap);
      continue;
    }
    const oracle = registry.get(rule.oracleId);
    if (!oracle) throw new ConfigError(`rule ${rule.id} references unknown oracle ${rule.oracleId}`);
    const parsed = oracle.paramsSchema.safeParse(rule.params);
    if (!parsed.success) {
      throw new ConfigError(`rule ${rule.id} has invalid params for ${rule.oracleId}`, formatZodIssues(parsed.error));
    }
    authoritative.push({ rule, oracle, params: parsed.data });
  }
  return { authoritative, unapproved, reasons };
}

export function formatZodIssues(error: z.ZodError): string[] {
  return error.issues.map((issue) => `${issue.path.length > 0 ? issue.path.join('.') : '(root)'}: ${issue.message}`);
}

/** Validates that an oracle returned a well-formed verdict; malformed verdicts are internal errors. */
export const oracleVerdictSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('satisfied_on_trace') }),
  z.strictObject({ kind: z.literal('violated'), expected: z.unknown(), actual: z.unknown(), message: z.string().min(1) }),
  z.strictObject({ kind: z.literal('not_applicable'), reason: z.string().min(1) }),
  z.strictObject({ kind: z.literal('inconclusive'), reason: z.string().min(1) }),
]);
