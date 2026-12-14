import type { Action, Budget } from '../core/types.js';
import { InternalError } from '../core/errors.js';
import { canonicalHash } from '../core/canonical-json.js';
import type { AnyDomainPack } from '../domains/domain-pack.js';
import { resolveRuleAuthority } from '../oracle/registry.js';
import type { LoadedSpec } from '../specification/load.js';
import { runTrial, type TrialRecord } from '../harness/trial-runner.js';
import type { TargetEntry } from '../targets/registry.js';

/**
 * Verdict-reliability audit of one reported counterexample, run by the benchmark itself
 * with the same harness and oracles for every comparator (so comparators are measured
 * identically instead of by their own replay logic):
 *
 * - deterministic:      two fresh-session replays give identical records (status, verdicts, observations)
 * - reproducesExpected: the replay violates at least one rule the defect is declared to violate
 * - keepsOriginalRule:  the replay violates a rule that the counterexample's own original (unshrunk) trace
 *                       violates when replayed the same way (no rule switch while shrinking)
 * - onlyExpectedRules:  the replay violates no undeclared rule
 * - cleanOnControls:    the same actions violate nothing on every control (the counterexample discriminates)
 * - oneMinimal:         removing any single action no longer violates the counterexample's expected rules
 * - unexecutedTail:     actions after the step where the replay ended (never executed; trivially removable)
 *
 * None of these is a detection criterion; they describe how trustworthy a reported counterexample is.
 */
export interface CounterexampleAudit {
  readonly length: number;
  readonly replayStatus: string;
  readonly replayRules: readonly string[];
  readonly deterministic: boolean;
  readonly reproducesExpected: boolean;
  readonly originalLength: number;
  readonly originalRules: readonly string[];
  readonly keepsOriginalRule: boolean;
  readonly onlyExpectedRules: boolean;
  readonly cleanOnControls: boolean;
  readonly controlRules: readonly string[];
  /** null when the counterexample does not reproduce (minimality is then meaningless). */
  readonly oneMinimal: boolean | null;
  /** Indexes whose single removal still violates one of the counterexample's expected rules. */
  readonly removableSteps: readonly number[];
  readonly unexecutedTail: number;
  /** 1-minimal once the unexecuted tail is dropped (a trivial post-processing step); null when not reproduced. */
  readonly oneMinimalExecutedPrefix: boolean | null;
}

export interface AuditContext {
  readonly spec: LoadedSpec;
  readonly domain: AnyDomainPack;
  readonly target: TargetEntry;
  readonly controls: readonly TargetEntry[];
  readonly budget: Omit<Budget, 'seed'>;
}

export async function auditCounterexample(
  ctx: AuditContext,
  actions: readonly Action[],
  expected: readonly string[],
  originalActions: readonly Action[],
): Promise<CounterexampleAudit> {
  const { spec, domain, target, controls, budget } = ctx;
  const authority = resolveRuleAuthority(spec.pack.rules, domain.oracles);
  const parsed = domain.initialSchema.safeParse(domain.initialState());
  if (!parsed.success) throw new InternalError(`domain ${domain.id} produced an invalid initial state`);
  const initial: unknown = parsed.data;
  const replay = async (entry: TargetEntry, seq: readonly Action[]): Promise<TrialRecord> => {
    const adapter = entry.createAdapter();
    try {
      return await runTrial({ adapter, domain, rules: authority.authoritative, initial, actions: seq, deadline: Date.now() + budget.maxDurationMs });
    } finally {
      await adapter.dispose?.();
    }
  };
  const fingerprint = (r: TrialRecord) => canonicalHash({ status: r.status, failedStepIndex: r.failedStepIndex, violatedRules: r.violatedRules, steps: r.steps });

  const first = await replay(target, actions);
  const second = await replay(target, actions);
  const replayRules = [...first.violatedRules];
  const originalRules = [...(await replay(target, originalActions)).violatedRules];
  // Actions actually attempted: completed steps, plus the step that ended the trial abnormally (if any).
  const executed = first.steps.length + (first.failedStepIndex !== null && first.failedStepIndex >= first.steps.length ? 1 : 0);
  const claimed = replayRules.filter((r) => expected.includes(r));

  const controlRules = new Set<string>();
  for (const control of controls) for (const r of (await replay(control, actions)).violatedRules) controlRules.add(r);

  const removableSteps: number[] = [];
  if (claimed.length > 0 && actions.length > 1) {
    for (let i = 0; i < actions.length; i++) {
      const reduced = (await replay(target, [...actions.slice(0, i), ...actions.slice(i + 1)])).violatedRules;
      if (reduced.some((r) => claimed.includes(r))) removableSteps.push(i);
    }
  }

  return {
    length: actions.length,
    replayStatus: first.status,
    replayRules,
    deterministic: fingerprint(first) === fingerprint(second),
    reproducesExpected: claimed.length > 0,
    originalLength: originalActions.length,
    originalRules,
    keepsOriginalRule: replayRules.some((r) => originalRules.includes(r)),
    onlyExpectedRules: replayRules.every((r) => expected.includes(r)),
    cleanOnControls: controlRules.size === 0,
    controlRules: [...controlRules].sort(),
    oneMinimal: claimed.length > 0 ? removableSteps.length === 0 : null,
    removableSteps,
    unexecutedTail: actions.length - executed,
    oneMinimalExecutedPrefix: claimed.length > 0 ? removableSteps.every((i) => i >= executed) : null,
  };
}
