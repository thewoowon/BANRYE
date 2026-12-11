import fc from 'fast-check';
import type { Action, Budget } from '../core/types.js';
import { ConfigError, InternalError } from '../core/errors.js';
import type { AnyDomainPack, ModelCommand } from '../domains/domain-pack.js';
import { resolveRuleAuthority } from '../oracle/registry.js';
import type { LoadedSpec } from '../specification/load.js';
import { runTrial } from '../harness/trial-runner.js';
import { StepCommand, runCommands } from '../strategies/model.js';
import type { TargetEntry } from '../targets/registry.js';
import type { BaselineOutcome } from './baseline-fastcheck.js';

/**
 * Comparator B2: fast-check model-based testing (`fc.commands` + `fc.asyncModelRun`),
 * the strongest conventional property-based setup we can write for the domain. The
 * model is an observation model (last observed state + committed requests), used only
 * for command preconditions and parameters; verdicts come from the same BANRYE oracles
 * via the step-wise harness. Same budget, seed, length and time limit as B and C.
 */
export async function runFastCheckModelBaseline(request: {
  readonly spec: LoadedSpec;
  readonly domain: AnyDomainPack;
  readonly target: TargetEntry;
  readonly budget: Budget;
}): Promise<BaselineOutcome> {
  const { spec, domain, target, budget } = request;
  if (spec.pack.domain !== domain.id || target.domain !== domain.id) throw new ConfigError('spec, domain pack and target must share a domain');
  if (!domain.modelCommands) throw new ConfigError(`domain ${domain.id} provides no model commands for the model-based baseline`);
  const authority = resolveRuleAuthority(spec.pack.rules, domain.oracles);
  const initialParsed = domain.initialSchema.safeParse(domain.initialState());
  if (!initialParsed.success) throw new InternalError(`domain ${domain.id} produced an invalid initial state`);
  const initial: unknown = initialParsed.data;
  const adapter = target.createAdapter();
  const started = Date.now();
  const deadline = started + budget.maxDurationMs;
  const setup = () => ({ adapter, domain, rules: authority.authoritative, initial, deadline: Math.max(deadline, Date.now() + 1000) });

  const commandArbs = domain.modelCommands(initial).map((arb) => arb.map((c: ModelCommand) => new StepCommand(c)));
  let calls = 0;
  let abnormal = 0;
  let oracleError: string | null = null;
  let first: BaselineOutcome['firstFailure'] = null;
  let lastFailing: Action[] | null = null;

  const property = fc.asyncProperty(fc.commands(commandArbs, { maxCommands: budget.maxSteps }), async (cmds) => {
    calls++;
    const { actions: executed, record, violation } = await runCommands(setup(), cmds);
    if (record.status === 'oracle_error') {
      oracleError ??= record.detail ?? 'oracle error';
      return true;
    }
    if (violation === null) {
      if (record.status !== 'completed') abnormal++;
      return true;
    }
    first ??= { trialIndex: calls, violatedRules: [...violation], length: executed.length, elapsedMs: Date.now() - started, actions: [...executed] };
    lastFailing = [...executed];
    return false;
  });

  const result = await fc.check(property, {
    seed: budget.seed,
    numRuns: budget.maxTrials,
    interruptAfterTimeLimit: budget.maxDurationMs,
    markInterruptAsFailure: false,
  });

  const firstFailure = first as BaselineOutcome['firstFailure'];
  const failingActions = lastFailing as Action[] | null;
  let counterexample: BaselineOutcome['counterexample'] = null;
  if (result.failed && firstFailure && failingActions) {
    const replay = await runTrial({ ...setup(), actions: failingActions });
    const replayRules = [...replay.violatedRules];
    counterexample = {
      actions: failingActions,
      numShrinks: result.numShrinks,
      replayViolatedRules: replayRules,
      replayReproduced: replayRules.length > 0,
      ruleSwitched: replayRules.length > 0 && !replayRules.some((r) => firstFailure.violatedRules.includes(r)),
    };
  }
  return {
    comparator: 'fast-check-model-baseline',
    fastCheckVersion: fc.__version,
    executionStatus: oracleError ? 'error' : result.interrupted || abnormal > 0 ? 'partial' : 'completed',
    detail: oracleError ?? (result.interrupted ? 'time limit reached' : null),
    trialsExecuted: firstFailure ? firstFailure.trialIndex : result.numRuns,
    abnormalTrials: abnormal,
    firstFailure,
    counterexample,
    durationMs: Date.now() - started,
  };
}
