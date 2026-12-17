import type { Action, Budget, TargetAdapter } from '../core/types.js';
import type { AnyDomainPack } from '../domains/domain-pack.js';
import type { AuthoritativeRule } from '../oracle/registry.js';
import type { LoadedSpec } from '../specification/load.js';
import { runTrial, type TrialRecord } from '../harness/trial-runner.js';
import type { GeneratorDescriptor } from '../strategies/seeded.js';
import { shrinkTrace } from '../strategies/shrink.js';
import type { TargetEntry } from '../targets/registry.js';
import { FINDING_SCHEMA, type Finding } from '../evidence/schemas.js';
import { classifyForRule, replayTrace, traceEvidence } from './reproduce.js';
import type { ExecutedTrial } from './trial-plan.js';

export const SHRINKER = { name: 'banrye.delete-simplify', version: '1' } as const;

/** Shrinks the first violating trial for one rule (same-rule only) and replays the result in a fresh session. */
export async function buildFinding(args: {
  findingId: string;
  runId: string;
  bound: AuthoritativeRule;
  first: ExecutedTrial;
  domain: AnyDomainPack;
  target: TargetEntry;
  initial: unknown;
  initialStateHash: string;
  budget: Budget;
  deadline: number;
  generator: GeneratorDescriptor | null;
  spec: LoadedSpec;
  engine: Finding['engine'];
  targetDescriptor: Finding['target'];
  occurrences: number;
  allRules: readonly AuthoritativeRule[];
  /** Receives the minimized trial's and the replay trial's records (target log evidence). */
  onTrial?: (role: 'minimized' | 'replay', record: TrialRecord) => void;
}): Promise<Finding> {
  const original = traceEvidence(args.first.plan.actions, args.first.record, args.bound.rule.id);
  const adapter = args.target.createAdapter();
  try {
    return await shrinkAndReplay(args, original, adapter);
  } finally {
    await adapter.dispose?.();
  }
}

async function shrinkAndReplay(args: Parameters<typeof buildFinding>[0], original: ReturnType<typeof traceEvidence>, adapter: TargetAdapter): Promise<Finding> {
  const { bound, first, domain, initial, budget, allRules } = args;
  const ruleId = bound.rule.id;

  // Every shrink attempt runs in its own fresh session.
  let lastAccepted: { actions: readonly Action[]; trial: TrialRecord } | null = null;
  const shrink = await shrinkTrace({
    actions: original.actions,
    violationIndex: original.violationStepIndex,
    maxAttempts: budget.maxShrinkAttempts,
    deadline: args.deadline,
    simplify: (action) => domain.simplifyAction(action, initial),
    run: async (candidate) => {
      const trial = await runTrial({ adapter, domain, rules: allRules, initial, actions: candidate, deadline: args.deadline });
      const outcome = classifyForRule(trial, ruleId);
      if (outcome.kind === 'same_rule') lastAccepted = { actions: candidate, trial };
      return outcome;
    },
  });
  const accepted = lastAccepted as { actions: readonly Action[]; trial: TrialRecord } | null;
  const minimized =
    accepted !== null && shrink.status !== 'unstable_original' && shrink.status !== 'not_attempted'
      ? traceEvidence(accepted.actions, accepted.trial, ruleId)
      : original;

  // Fresh replay of the minimized trace, with its own time allowance (budget.maxDurationMs).
  if (accepted !== null && minimized !== original) args.onTrial?.('minimized', accepted.trial);
  const { result: replay, trial: replayTrial } = await replayTrace(
    { adapter, domain, rules: allRules, initial, deadline: Date.now() + budget.maxDurationMs },
    minimized,
    ruleId,
  );
  args.onTrial?.('replay', replayTrial);

  const origin: Finding['origin'] =
    first.plan.strategy === 'targeted'
      ? { kind: 'targeted', scenarioId: first.plan.scenarioId ?? '', intent: first.plan.intent ?? '' }
      : { kind: 'seeded', trialIndex: first.plan.seedTrialIndex ?? -1, generator: args.generator as GeneratorDescriptor };

  return {
    schemaVersion: FINDING_SCHEMA,
    findingId: args.findingId,
    runId: args.runId,
    rule: {
      id: bound.rule.id,
      version: bound.rule.version,
      title: bound.rule.title,
      statement: bound.rule.statement,
      oracleId: bound.rule.oracleId,
      params: bound.params,
      approvalRecord: bound.rule.approvalRecord,
    },
    engine: args.engine,
    target: args.targetDescriptor,
    spec: { id: args.spec.pack.id, version: args.spec.pack.version, hash: args.spec.hash },
    domain: { id: domain.id, contractVersion: domain.contractVersion },
    initialState: initial,
    initialStateHash: args.initialStateHash,
    origin,
    occurrences: args.occurrences,
    original,
    minimized,
    shrink: {
      status: shrink.status,
      shrinker: { ...SHRINKER },
      attempts: shrink.attempts,
      maxAttempts: shrink.maxAttempts,
      accepted: shrink.accepted,
      rejectedNoViolation: shrink.rejectedNoViolation,
      rejectedOtherRuleOnly: shrink.rejectedOtherRuleOnly,
      rejectedAbnormal: shrink.rejectedAbnormal,
      originalLength: original.actions.length,
      minimizedLength: minimized.actions.length,
      log: [...shrink.log],
    },
    replay,
    note:
      'Observed violation of an approved synthetic rule. The replay state records whether a fresh-session replay of the minimized trace reproduced it. ' +
      'A non-reproduced observation is not automatically a false positive.',
  };
}
