import type { Budget, ExecutionStatus, OracleVerdict, Rule } from '../core/types.js';
import type { AuthoritativeRule } from '../oracle/registry.js';
import type { LoadedSpec } from '../specification/load.js';
import type { ExplorerKind } from '../strategies/explorer.js';
import type { TargetEntry } from '../targets/registry.js';
import { REPORT_SCHEMA, type Finding, type Report, type RuleReport, type TrialSummary } from '../evidence/schemas.js';
import { ruleContentHash } from '../core/rule-hash.js';
import { decideExit, ruleStatusFrom } from './outcome.js';
import { ABNORMAL, type ExecutedTrial, type SkippedTrials } from './trial-plan.js';

type Counts = { satisfied: number; violated: number; inconclusive: number; notApplicable: number };
export interface RuleStats {
  readonly all: Counts;
  readonly targeted: Counts;
  readonly seeded: Counts;
  trialsExercising: number;
  trialsViolating: number;
  /** Exercised checks (satisfied + violated) by the kind of the action at that step (ADR-0025). */
  readonly byAction: Map<string, number>;
  /** Targeted scenarios whose trial exercised the rule (ADR-0025). */
  readonly scenarios: Set<string>;
}

const zero = (): Counts => ({ satisfied: 0, violated: 0, inconclusive: 0, notApplicable: 0 });
function bump(counts: Counts, verdict: OracleVerdict): void {
  if (verdict.kind === 'satisfied_on_trace') counts.satisfied++;
  else if (verdict.kind === 'violated') counts.violated++;
  else if (verdict.kind === 'inconclusive') counts.inconclusive++;
  else counts.notApplicable++;
}

/** Per-rule verdict counts over every executed step, split by strategy. Only authoritative rules are counted. */
export function aggregateRuleStats(rules: readonly AuthoritativeRule[], executed: readonly ExecutedTrial[]): ReadonlyMap<string, RuleStats> {
  const stats = new Map<string, RuleStats>();
  for (const { rule } of rules) stats.set(rule.id, { all: zero(), targeted: zero(), seeded: zero(), trialsExercising: 0, trialsViolating: 0, byAction: new Map(), scenarios: new Set() });
  for (const { plan, record } of executed) {
    for (const [ruleId, s] of stats) {
      let exercised = false;
      let violated = false;
      for (const step of record.steps) {
        const verdict = step.verdicts[ruleId];
        if (!verdict) continue;
        bump(s.all, verdict);
        bump(s[plan.strategy], verdict);
        if (verdict.kind === 'satisfied_on_trace' || verdict.kind === 'violated') {
          exercised = true;
          s.byAction.set(step.action.kind, (s.byAction.get(step.action.kind) ?? 0) + 1);
        }
        if (verdict.kind === 'violated') violated = true;
      }
      if (exercised) s.trialsExercising++;
      if (exercised && plan.scenarioId !== null) s.scenarios.add(plan.scenarioId);
      if (violated) s.trialsViolating++;
    }
  }
  return stats;
}

export function decideExecutionStatus(args: {
  readonly executed: readonly ExecutedTrial[];
  readonly authoritativeRules: number;
  readonly terminationReason: string;
}): ExecutionStatus {
  const { executed, terminationReason } = args;
  const internalErrors = executed.some((t) => t.record.status === 'oracle_error');
  const anyAbnormal = executed.some((t) => ABNORMAL.has(t.record.status) || t.record.closeError !== null);
  const freshSessions = executed.filter((t) => t.record.sessionFresh === true).length;
  // `blocked` = a prerequisite is missing (no authoritative rules, no executable plan, or
  // sessions were attempted and none was fresh). Running out of time or being aborted before
  // or during exploration is a bounded, `partial` run — even if no trial started.
  const budgetLimited = terminationReason === 'time_budget_exhausted' || terminationReason === 'aborted';
  let executionStatus: ExecutionStatus;
  if (internalErrors) executionStatus = 'error';
  else if (args.authoritativeRules === 0) executionStatus = 'blocked';
  else if (executed.length > 0 && freshSessions === 0) executionStatus = 'blocked';
  else if (executed.length === 0 && !budgetLimited) executionStatus = 'blocked';
  else if (anyAbnormal || budgetLimited) executionStatus = 'partial';
  else executionStatus = 'completed';
  return executionStatus;
}

export function buildReport(args: {
  readonly runId: string;
  readonly spec: LoadedSpec;
  readonly target: TargetEntry;
  readonly budget: Budget;
  readonly explorerKind: ExplorerKind;
  readonly authority: { readonly authoritative: readonly AuthoritativeRule[]; readonly unapproved: readonly unknown[]; readonly reasons?: ReadonlyMap<string, string> };
  readonly ruleStats: ReadonlyMap<string, RuleStats>;
  readonly executed: readonly ExecutedTrial[];
  readonly plannedTargeted: number;
  readonly plannedTotal: number;
  readonly skipped: readonly SkippedTrials[];
  readonly terminationReason: string;
  readonly findings: readonly Finding[];
  readonly started: Date;
  readonly finished: Date;
  readonly scenarioPack?: { readonly id: string; readonly hash: string; readonly scenarios: readonly unknown[] };
}): Report {
  const { spec, target, budget, executed, findings, terminationReason } = args;
  const executionStatus = decideExecutionStatus({ executed, authoritativeRules: args.authority.authoritative.length, terminationReason });
  const findingIdsByRule = new Map(findings.map((f) => [f.rule.id, f.findingId]));

  const rules: RuleReport[] = spec.pack.rules.map((rule: Rule) => {
    const stats = args.ruleStats.get(rule.id);
    const counts = stats?.all ?? zero();
    const findingId = findingIdsByRule.get(rule.id);
    const approvalNote = stats ? undefined : args.authority.reasons?.get(rule.id);
    return {
      ruleId: rule.id,
      version: rule.version,
      title: rule.title,
      approval: rule.approval,
      oracleId: rule.oracleId,
      status: stats ? ruleStatusFrom(counts) : 'unapproved',
      exercisedChecks: counts.satisfied + counts.violated,
      trialsExercising: stats?.trialsExercising ?? 0,
      trialsViolating: stats?.trialsViolating ?? 0,
      exercisedByAction: stats ? Object.fromEntries([...stats.byAction].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) : {},
      exercisingScenarios: stats ? [...stats.scenarios].sort() : [],
      counts,
      byStrategy: { targeted: stats?.targeted ?? zero(), seeded: stats?.seeded ?? zero() },
      findingIds: findingId !== undefined ? [findingId] : [],
      ...(approvalNote !== undefined ? { approvalNote } : {}),
      contentHash: ruleContentHash(rule),
    };
  });
  const approvedStatuses = rules.filter((r) => r.status !== 'unapproved').map((r) => r.status);
  // A rule marked approved but not judged (its approval no longer covers its content) is an unverified area that
  // its approver expected to be checked: incomplete coverage, never a clean run (ADR-0020). Drafts stay neutral.
  const staleApprovals = rules.filter((r) => r.status === 'unapproved' && r.approval === 'approved').map((r) => r.ruleId);
  const { exitCode, outcome } = decideExit(executionStatus, approvedStatuses, staleApprovals.length);

  const errors: Report['errors'] = [];
  for (const { plan, record } of executed) {
    if (ABNORMAL.has(record.status) || record.status === 'oracle_error') {
      errors.push({ kind: record.status, trialId: plan.trialId, stepIndex: record.failedStepIndex, detail: record.detail ?? '' });
    }
    if (record.closeError !== null) errors.push({ kind: 'session_close_error', trialId: plan.trialId, stepIndex: null, detail: record.closeError });
  }

  const trialList: TrialSummary[] = executed.map(({ plan, record }) => ({
    trialId: plan.trialId,
    strategy: plan.strategy,
    scenarioId: plan.scenarioId,
    seedTrialIndex: plan.seedTrialIndex,
    plannedLength: plan.actions.length,
    stepsExecuted: record.steps.filter((s) => s.result !== null).length,
    status: record.status,
    violatedRules: [...record.violatedRules],
    detail: record.detail,
    closeError: record.closeError,
  }));
  const byStatus: Record<string, number> = {};
  for (const t of trialList) byStatus[t.status] = (byStatus[t.status] ?? 0) + 1;

  const executedTargeted = executed.filter((t) => t.plan.strategy === 'targeted').length;
  const executedSeeded = executed.filter((t) => t.plan.strategy === 'seeded').length;
  return {
    schemaVersion: REPORT_SCHEMA,
    runId: args.runId,
    executionStatus,
    terminationReason,
    exitCode,
    outcome,
    timing: { startedAt: args.started.toISOString(), finishedAt: args.finished.toISOString(), durationMs: args.finished.getTime() - args.started.getTime() },
    scope: {
      statement:
        `Bounded exploration of ${target.ref} against ${spec.pack.id}@${spec.pack.version}: ` +
        `${executed.length} trial(s) executed (${executedTargeted} targeted, ` +
        `${executedSeeded} seeded${args.explorerKind === 'model' ? ' via the model explorer' : args.explorerKind === 'guided' ? ' via the coverage-guided explorer' : ''}, seed ${budget.seed}), at most ${budget.maxSteps} steps each, sequential, single process. ` +
        (args.scenarioPack
          ? `Targeted trials include ${args.scenarioPack.scenarios.length} scenario(s) from scenario pack ${args.scenarioPack.id} (${args.scenarioPack.hash}); scenarios are search input and carry no expectation. `
          : '') +
        'No observed violation means none was observed within these bounds; it is not evidence that the target is free of defects.',
      limitations: [
        target.execution === 'container-isolated'
          ? 'Approved external target executed in the isolated container runner (no network, non-root, read-only root, resource limits); isolation reduces risk and does not certify the code as safe; only the data the adapter seeds is used.'
          : 'Synthetic, repository-owned fixture executed in-process; this is not a security sandbox.',
        ...(target.execution === 'container-isolated'
          ? ['Target stdout/stderr is kept (bounded, under target-logs/) only for trials that did not complete cleanly and for replays; clean trials leave no log.']
          : []),
        'Trials run one at a time. Concurrency is exercised only through concurrent batch actions where the domain contract defines them (points-ledger v2: at most 4 operations per batch, judged by the serializable oracle); other races are not covered.',
        'Only approved rules in this specification pack are judged; unapproved rules are listed but not evaluated.',
        ...(staleApprovals.length > 0
          ? [`Rule(s) ${staleApprovals.join(', ')} are marked approved but were not judged: their content changed after approval (approvalRecord.ruleHash does not match). Re-approval is required; until then this run cannot be clean.`]
          : []),
        'Minimized traces are locally minimal (single-deletion / listed simplifications), not globally minimal.',
        'Oracles judge the domain projection reported by the adapter; state outside the projection is not observed.',
      ],
    },
    coverage: {
      approvedRules: args.authority.authoritative.length,
      approvedRulesExercised: rules.filter((r) => r.status !== 'unapproved' && r.exercisedChecks > 0).length,
      unapprovedRules: args.authority.unapproved.length,
    },
    rules,
    trials: {
      planned: { targeted: args.plannedTargeted, seeded: args.plannedTotal - args.plannedTargeted },
      executed: { targeted: executedTargeted, seeded: executedSeeded },
      skipped: [...args.skipped],
      byStatus,
      list: trialList,
    },
    findings: findings.map((f) => ({
      findingId: f.findingId,
      ruleId: f.rule.id,
      path: `findings/${f.findingId}.json`,
      strategy: f.origin.kind,
      shrinkStatus: f.shrink.status,
      originalLength: f.shrink.originalLength,
      minimizedLength: f.shrink.minimizedLength,
      replayState: f.replay.state,
      occurrences: f.occurrences,
    })),
    errors,
  };
}
