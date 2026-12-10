import fc from 'fast-check';
import type { Action, Budget } from '../core/types.js';
import { ConfigError, InternalError } from '../core/errors.js';
import type { AnyDomainPack } from '../domains/domain-pack.js';
import { resolveRuleAuthority } from '../oracle/registry.js';
import type { LoadedSpec } from '../specification/load.js';
import { runTrial, type TrialRecord } from '../harness/trial-runner.js';
import type { TargetEntry } from '../targets/registry.js';

/**
 * Comparator B: fast-check used on its own, as a practitioner would without BANRYE's
 * search policy. Same oracles, same initial fixture, same trial budget (numRuns =
 * maxTrials), same maximum length, same seed and time limit; no targeted scenarios,
 * no verbatim-retry weighting, fast-check's own shrinking.
 *
 * Recorded separately: the *first* failing sequence (what was detected) and the
 * shrunk counterexample, which fast-check may shrink onto a different rule (any
 * failure is accepted). The counterexample is replayed once in a fresh session.
 */
export interface BaselineOutcome {
  readonly comparator: 'fast-check-baseline' | 'fast-check-model-baseline';
  readonly fastCheckVersion: string;
  readonly executionStatus: 'completed' | 'partial' | 'error';
  readonly detail: string | null;
  /** Property runs before (and including) the first failure, or all runs if none failed. */
  readonly trialsExecuted: number;
  readonly abnormalTrials: number;
  readonly firstFailure: { readonly trialIndex: number; readonly violatedRules: readonly string[]; readonly length: number; readonly elapsedMs: number; readonly actions: readonly Action[] } | null;
  readonly counterexample: {
    readonly actions: readonly Action[];
    readonly numShrinks: number;
    readonly replayViolatedRules: readonly string[];
    readonly replayReproduced: boolean;
    readonly ruleSwitched: boolean;
  } | null;
  readonly durationMs: number;
}

export async function runFastCheckBaseline(request: {
  readonly spec: LoadedSpec;
  readonly domain: AnyDomainPack;
  readonly target: TargetEntry;
  readonly budget: Budget;
}): Promise<BaselineOutcome> {
  const { spec, domain, target, budget } = request;
  if (spec.pack.domain !== domain.id || target.domain !== domain.id) throw new ConfigError('spec, domain pack and target must share a domain');
  const authority = resolveRuleAuthority(spec.pack.rules, domain.oracles);
  const initialParsed = domain.initialSchema.safeParse(domain.initialState());
  if (!initialParsed.success) throw new InternalError(`domain ${domain.id} produced an invalid initial state`);
  const initial: unknown = initialParsed.data;
  const adapter = target.createAdapter();
  const started = Date.now();
  const deadline = started + budget.maxDurationMs;

  let calls = 0;
  let abnormal = 0;
  let oracleError: string | null = null;
  let first: BaselineOutcome['firstFailure'] = null;
  const runOnce = (actions: readonly Action[]): Promise<TrialRecord> =>
    runTrial({ adapter, domain, rules: authority.authoritative, initial, actions, deadline: Math.max(deadline, Date.now() + 1000) });

  const property = fc.asyncProperty(fc.array(domain.actionArbitrary(initial), { minLength: 1, maxLength: budget.maxSteps }), async (actions) => {
    calls++;
    const record = await runOnce(actions);
    if (record.status === 'oracle_error') {
      oracleError ??= record.detail ?? 'oracle error';
      return true; // reported as an error below; not a counterexample
    }
    if (record.violatedRules.length === 0) {
      if (record.status !== 'completed') abnormal++;
      return true;
    }
    first ??= { trialIndex: calls, violatedRules: [...record.violatedRules], length: actions.length, elapsedMs: Date.now() - started, actions: [...actions] };
    return false;
  });

  const result = await fc.check(property, {
    seed: budget.seed,
    numRuns: budget.maxTrials,
    interruptAfterTimeLimit: budget.maxDurationMs,
    markInterruptAsFailure: false,
  });

  const firstFailure = first as BaselineOutcome['firstFailure'];
  let counterexample: BaselineOutcome['counterexample'] = null;
  if (result.failed && result.counterexample && firstFailure) {
    const actions = result.counterexample[0] as Action[];
    const replay = await runOnce(actions);
    const replayRules = [...replay.violatedRules];
    counterexample = {
      actions,
      numShrinks: result.numShrinks,
      replayViolatedRules: replayRules,
      replayReproduced: replayRules.length > 0,
      ruleSwitched: replayRules.length > 0 && !replayRules.some((r) => firstFailure.violatedRules.includes(r)),
    };
  }
  const executionStatus = oracleError ? 'error' : result.interrupted || abnormal > 0 ? 'partial' : 'completed';
  return {
    comparator: 'fast-check-baseline',
    fastCheckVersion: fc.__version,
    executionStatus,
    detail: oracleError ?? (result.interrupted ? 'time limit reached' : null),
    trialsExecuted: firstFailure ? firstFailure.trialIndex : result.numRuns,
    abnormalTrials: abnormal,
    firstFailure,
    counterexample,
    durationMs: Date.now() - started,
  };
}
