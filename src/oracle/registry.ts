import { z } from 'zod';
import type { Observation, OracleVerdict, Rule } from '../core/types.js';
import { ConfigError } from '../core/errors.js';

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
  /** Draft or rejected rules: reported as `unapproved`, never evaluated. */
  readonly unapproved: readonly Rule[];
}

/**
 * The single gate deciding which rules may produce verdicts. Only rules whose
 * approval is exactly `approved` *and* that carry an approval record are bound to
 * an oracle. Everything else is excluded before any execution happens.
 */
export function resolveRuleAuthority(rules: readonly Rule[], registry: OracleRegistry): RuleAuthority {
  const authoritative: AuthoritativeRule[] = [];
  const unapproved: Rule[] = [];
  for (const rule of rules) {
    if (rule.approval !== 'approved' || rule.approvalRecord === undefined) {
      unapproved.push(rule);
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
  return { authoritative, unapproved };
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
