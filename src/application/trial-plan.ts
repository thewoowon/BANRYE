import type { Action, Budget, TargetAdapter, TrialStatus } from '../core/types.js';
import { InternalError } from '../core/errors.js';
import type { AnyDomainPack, Scenario } from '../domains/domain-pack.js';
import type { AuthoritativeRule } from '../oracle/registry.js';
import { runTrial, type TrialRecord } from '../harness/trial-runner.js';
import { seededSource, type GeneratorDescriptor, type SeededOptions } from '../strategies/seeded.js';
import { sequenceExplorer, type Explorer, type ExplorerKind } from '../strategies/explorer.js';
import { modelExplorer } from '../strategies/model.js';
import { guidedExplorer } from '../strategies/guided.js';
import type { TargetEntry } from '../targets/registry.js';

/** Trial statuses that make a run `partial` (they are reported as errors, not verdicts). */
export const ABNORMAL: ReadonlySet<TrialStatus> = new Set([
  'session_failed',
  'session_not_fresh',
  'invalid_action',
  'unsupported_action',
  'target_error',
  'step_timeout',
  'invalid_observation',
  'aborted',
]);

export interface PlannedTrial {
  readonly trialId: string;
  readonly strategy: 'targeted' | 'seeded';
  readonly scenarioId: string | null;
  readonly intent: string | null;
  readonly seedTrialIndex: number | null;
  /** Null for seeded trials until execution: the explorer generates and runs them in order. */
  readonly actions: readonly Action[] | null;
}

export interface ResolvedTrial extends PlannedTrial {
  readonly actions: readonly Action[];
}

export interface ExecutedTrial {
  readonly plan: ResolvedTrial;
  readonly record: TrialRecord;
}

export interface SkippedTrials {
  readonly scenarioId: string | null;
  readonly count: number;
  readonly reason: string;
}

export interface TrialPlan {
  readonly planned: readonly PlannedTrial[];
  readonly plannedTargeted: number;
  readonly skipped: readonly SkippedTrials[];
  readonly explorer: Explorer | null;
  readonly generator: GeneratorDescriptor | null;
}

const trialId = (index: number): string => `T${String(index + 1).padStart(4, '0')}`;

/** Targeted scenarios first (within budget), then one slot per remaining seeded trial. Nothing is executed. */
export function planTrials(args: {
  readonly domain: AnyDomainPack;
  readonly initial: unknown;
  readonly budget: Budget;
  readonly strategies: { readonly targeted: boolean; readonly seeded: boolean };
  readonly explorerKind: ExplorerKind;
  readonly seededOptions?: SeededOptions;
  /** Scenario-pack scenarios (ADR-0022), planned after the domain's own targeted scenarios. */
  readonly extraScenarios?: readonly Scenario[];
}): TrialPlan {
  const { domain, initial, budget } = args;
  const planned: PlannedTrial[] = [];
  const skipped: SkippedTrials[] = [];
  if (args.strategies.targeted) {
    for (const scenario of [...domain.targetedScenarios(initial), ...(args.extraScenarios ?? [])]) {
      if (scenario.actions.length > budget.maxSteps) {
        skipped.push({ scenarioId: scenario.id, count: 1, reason: `scenario length ${scenario.actions.length} exceeds maxSteps ${budget.maxSteps}` });
      } else if (planned.length >= budget.maxTrials) {
        skipped.push({ scenarioId: scenario.id, count: 1, reason: 'trial budget exhausted by earlier targeted scenarios' });
      } else {
        planned.push({
          trialId: trialId(planned.length),
          strategy: 'targeted',
          scenarioId: scenario.id,
          intent: scenario.intent,
          seedTrialIndex: null,
          actions: scenario.actions,
        });
      }
    }
  }
  const plannedTargeted = planned.length;
  let explorer: Explorer | null = null;
  if (args.strategies.seeded) {
    const count = budget.maxTrials - plannedTargeted;
    explorer =
      args.explorerKind === 'model'
        ? modelExplorer(domain, initial, budget.seed, count, budget.maxSteps)
        : args.explorerKind === 'guided'
          ? guidedExplorer(domain, initial, budget.seed, count, budget.maxSteps)
          : sequenceExplorer(seededSource(domain, initial, budget.seed, count, budget.maxSteps, args.seededOptions));
    for (let i = 0; i < count; i++) {
      planned.push({ trialId: trialId(planned.length), strategy: 'seeded', scenarioId: null, intent: null, seedTrialIndex: i, actions: null });
    }
  }
  return { planned, plannedTargeted, skipped, explorer, generator: explorer?.generator ?? null };
}

export interface ExecutionResult {
  readonly executed: readonly ExecutedTrial[];
  /** Skips recorded during execution (budget, abort, stop policy); planning skips are not repeated. */
  readonly skipped: readonly SkippedTrials[];
  readonly terminationReason: string;
}

/** Runs the plan in order, each trial in a fresh session, honouring abort, deadline and stop policy. */
export async function executePlan(args: {
  readonly plan: TrialPlan;
  readonly domain: AnyDomainPack;
  readonly target: TargetEntry;
  readonly rules: readonly AuthoritativeRule[];
  readonly initial: unknown;
  readonly deadline: number;
  readonly stopOnFirstViolation: boolean;
  readonly signal?: AbortSignal;
  readonly progress: (line: string) => void;
}): Promise<ExecutionResult> {
  const executed: ExecutedTrial[] = [];
  const skipped: SkippedTrials[] = [];
  if (args.rules.length === 0) return { executed, skipped, terminationReason: 'no_authoritative_rules' };

  const adapter = args.target.createAdapter();
  try {
    return await runPlanned(args, adapter, executed, skipped);
  } finally {
    await adapter.dispose?.();
  }
}

function yieldToEventLoop(): Promise<void> {
  return new Promise((resolve) => setImmediate(resolve));
}

async function runPlanned(
  args: Parameters<typeof executePlan>[0],
  adapter: TargetAdapter,
  executed: ExecutedTrial[],
  skipped: SkippedTrials[],
): Promise<ExecutionResult> {
  const { plan, domain, rules, initial, deadline, signal, progress } = args;
  const { planned, explorer } = plan;
  for (let i = 0; i < planned.length; i++) {
    const pending = planned[i] as PlannedTrial;
    const remaining = planned.length - i;
    // In-process fixtures settle through microtasks only; without a macrotask turn here a
    // cancel request (HTTP, SIGINT) could not be delivered until every planned trial had run.
    await yieldToEventLoop();
    if (signal?.aborted) {
      skipped.push({ scenarioId: null, count: remaining, reason: 'run aborted' });
      return { executed, skipped, terminationReason: 'aborted' };
    }
    if (Date.now() >= deadline) {
      skipped.push({ scenarioId: null, count: remaining, reason: 'time budget exhausted before trial start' });
      return { executed, skipped, terminationReason: 'time_budget_exhausted' };
    }
    if (args.stopOnFirstViolation && executed.some((t) => t.record.violatedRules.length > 0)) {
      skipped.push({ scenarioId: null, count: remaining, reason: 'stop-on-first-violation policy' });
      return { executed, skipped, terminationReason: 'stopped_on_first_violation' };
    }
    const harness = { adapter, domain, rules, initial, deadline, ...(signal ? { signal } : {}) };
    let resolved: ResolvedTrial;
    let record: TrialRecord;
    if (pending.actions !== null) {
      resolved = { ...pending, actions: pending.actions };
      record = await runTrial({ ...harness, actions: resolved.actions });
    } else {
      if (!explorer) throw new InternalError(`no explorer for seeded trial ${pending.trialId}`);
      const ran = await explorer.next(harness);
      resolved = { ...pending, actions: ran.actions };
      record = ran.record;
    }
    executed.push({ plan: resolved, record });
    if (record.violatedRules.length > 0) {
      progress(`${resolved.trialId} (${resolved.scenarioId ?? `seeded#${resolved.seedTrialIndex}`}): violated ${record.violatedRules.join(', ')}`);
    }
    if (record.status === 'oracle_error') {
      skipped.push({ scenarioId: null, count: remaining - 1, reason: 'run stopped after an oracle (internal) error' });
      return { executed, skipped, terminationReason: 'internal_error' };
    }
    if (record.status === 'aborted' && Date.now() >= deadline) {
      if (remaining - 1 > 0) skipped.push({ scenarioId: null, count: remaining - 1, reason: 'time budget exhausted' });
      return { executed, skipped, terminationReason: 'time_budget_exhausted' };
    }
  }
  return { executed, skipped, terminationReason: 'planned_trials_completed' };
}
