import { join } from 'node:path';
import type { Action, Budget, ExecutionStatus, OracleVerdict, Rule, TrialStatus } from '../core/types.js';
import { ConfigError, InternalError } from '../core/errors.js';
import { canonicalHash } from '../core/canonical-json.js';
import type { AnyDomainPack } from '../domains/domain-pack.js';
import { resolveRuleAuthority, type AuthoritativeRule } from '../oracle/registry.js';
import type { LoadedSpec } from '../specification/load.js';
import { runTrial, type TrialRecord } from '../harness/trial-runner.js';
import { seededSource, type GeneratorDescriptor, type SeededOptions } from '../strategies/seeded.js';
import { sequenceExplorer, type Explorer, type ExplorerKind } from '../strategies/explorer.js';
import { modelExplorer } from '../strategies/model.js';
import { shrinkTrace } from '../strategies/shrink.js';
import type { TargetEntry } from '../targets/registry.js';
import {
  FINDING_SCHEMA,
  MANIFEST_SCHEMA,
  REPORT_SCHEMA,
  type Finding,
  type Manifest,
  type Report,
  type RuleReport,
  type TrialSummary,
} from '../evidence/schemas.js';
import { createExclusiveDir, newArtifactId, runDirectory, writeFileExclusive, writeJsonExclusive } from '../evidence/store.js';
import { hashJsonArtifact, hashRawArtifact } from '../evidence/integrity.js';
import { renderSummary } from '../evidence/summary.js';
import { contentHash, engineCodeIdentity, engineVersion, fileHash, findPackageRoot, gitHead, packageManager, runtimeInfo } from './environment.js';
import { classifyForRule, replayTrace, traceEvidence } from './reproduce.js';
import { decideExit, ruleStatusFrom } from './outcome.js';

export const SHRINKER = { name: 'banrye.delete-simplify', version: '1' } as const;
const ABNORMAL: ReadonlySet<TrialStatus> = new Set([
  'session_failed',
  'session_not_fresh',
  'invalid_action',
  'unsupported_action',
  'target_error',
  'step_timeout',
  'invalid_observation',
  'aborted',
]);

export interface VerifyRequest {
  readonly spec: LoadedSpec;
  readonly domain: AnyDomainPack;
  readonly target: TargetEntry;
  readonly budget: Budget;
  readonly strategies: { readonly targeted: boolean; readonly seeded: boolean };
  readonly stopOnFirstViolation: boolean;
  readonly outputRoot: string;
  readonly signal?: AbortSignal;
  readonly progress?: (line: string) => void;
  /** Seeded generator options (benchmark ablations). Default: the standard generator. */
  readonly seededOptions?: SeededOptions;
  /** Which explorer produces the seeded (non-targeted) trials. Default 'sequence'. */
  readonly explorer?: ExplorerKind;
  /**
   * Write the run directory (manifest, report, findings, summary). Default true. The
   * benchmark sets false for its many cells and keeps aggregate evidence instead;
   * such runs have runDir '' and cannot be audited or replayed from disk.
   */
  readonly persist?: boolean;
}

export interface VerifyOutcome {
  readonly runId: string;
  readonly runDir: string;
  readonly manifest: Manifest;
  readonly report: Report;
  readonly findings: readonly Finding[];
  readonly findingPaths: readonly string[];
  readonly exitCode: number;
}

interface PlannedTrial {
  readonly trialId: string;
  readonly strategy: 'targeted' | 'seeded';
  readonly scenarioId: string | null;
  readonly intent: string | null;
  readonly seedTrialIndex: number | null;
  /** Null for seeded trials until execution: the explorer generates and runs them in order. */
  readonly actions: readonly Action[] | null;
}

interface ResolvedTrial extends PlannedTrial {
  readonly actions: readonly Action[];
}

interface ExecutedTrial {
  readonly plan: ResolvedTrial;
  readonly record: TrialRecord;
}

type Counts = { satisfied: number; violated: number; inconclusive: number; notApplicable: number };
const zero = (): Counts => ({ satisfied: 0, violated: 0, inconclusive: 0, notApplicable: 0 });
function bump(counts: Counts, verdict: OracleVerdict): void {
  if (verdict.kind === 'satisfied_on_trace') counts.satisfied++;
  else if (verdict.kind === 'violated') counts.violated++;
  else if (verdict.kind === 'inconclusive') counts.inconclusive++;
  else counts.notApplicable++;
}

export async function runVerification(request: VerifyRequest): Promise<VerifyOutcome> {
  const { spec, domain, target, budget } = request;
  const progress = request.progress ?? (() => undefined);
  const started = new Date();
  const deadline = started.getTime() + budget.maxDurationMs;

  // ---- configuration checks (nothing executed yet) ---------------------------------
  if (spec.pack.domain !== domain.id) throw new ConfigError(`spec domain ${spec.pack.domain} does not match domain pack ${domain.id}`);
  if (target.domain !== domain.id) throw new ConfigError(`target ${target.ref} belongs to domain ${target.domain}, spec is for ${domain.id}`);
  if (!request.strategies.targeted && !request.strategies.seeded) throw new ConfigError('at least one strategy (targeted, seeded) must be enabled');
  const explorerKind: ExplorerKind = request.explorer ?? 'sequence';
  if (explorerKind === 'model' && !domain.modelCommands) throw new ConfigError(`domain ${domain.id} provides no model commands; the model explorer is unavailable`);
  if (explorerKind === 'model' && request.seededOptions) throw new ConfigError('seeded generator options apply to the sequence explorer only');
  const authority = resolveRuleAuthority(spec.pack.rules, domain.oracles);
  const initialParsed = domain.initialSchema.safeParse(domain.initialState());
  if (!initialParsed.success) throw new InternalError(`domain ${domain.id} produced an invalid initial state`);
  const initial: unknown = initialParsed.data;

  const root = findPackageRoot();
  const runId = newArtifactId('run', started);
  const persist = request.persist ?? true;
  const runDir = persist ? runDirectory(request.outputRoot, runId) : '';
  if (persist) await createExclusiveDir(runDir);
  progress(`run ${runId}: target=${target.ref} spec=${spec.pack.id}@${spec.pack.version} seed=${budget.seed}`);

  // ---- plan ------------------------------------------------------------------------
  const planned: PlannedTrial[] = [];
  const skipped: { scenarioId: string | null; count: number; reason: string }[] = [];
  if (request.strategies.targeted) {
    for (const scenario of domain.targetedScenarios(initial)) {
      if (scenario.actions.length > budget.maxSteps) {
        skipped.push({ scenarioId: scenario.id, count: 1, reason: `scenario length ${scenario.actions.length} exceeds maxSteps ${budget.maxSteps}` });
      } else if (planned.length >= budget.maxTrials) {
        skipped.push({ scenarioId: scenario.id, count: 1, reason: 'trial budget exhausted by earlier targeted scenarios' });
      } else {
        planned.push({
          trialId: `T${String(planned.length + 1).padStart(4, '0')}`,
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
  let generator: GeneratorDescriptor | null = null;
  let explorer: Explorer | null = null;
  if (request.strategies.seeded) {
    const count = budget.maxTrials - plannedTargeted;
    explorer =
      explorerKind === 'model'
        ? modelExplorer(domain, initial, budget.seed, count, budget.maxSteps)
        : sequenceExplorer(seededSource(domain, initial, budget.seed, count, budget.maxSteps, request.seededOptions));
    generator = explorer.generator;
    for (let i = 0; i < count; i++) {
      planned.push({
        trialId: `T${String(planned.length + 1).padStart(4, '0')}`,
        strategy: 'seeded',
        scenarioId: null,
        intent: null,
        seedTrialIndex: i,
        actions: null,
      });
    }
  }

  // ---- execute ---------------------------------------------------------------------
  const executed: ExecutedTrial[] = [];
  let terminationReason = 'planned_trials_completed';
  if (authority.authoritative.length === 0) {
    terminationReason = 'no_authoritative_rules';
  } else {
    const adapter = target.createAdapter();
    for (let i = 0; i < planned.length; i++) {
      const pending = planned[i] as PlannedTrial;
      const remaining = planned.length - i;
      if (request.signal?.aborted) {
        terminationReason = 'aborted';
        skipped.push({ scenarioId: null, count: remaining, reason: 'run aborted' });
        break;
      }
      if (Date.now() >= deadline) {
        terminationReason = 'time_budget_exhausted';
        skipped.push({ scenarioId: null, count: remaining, reason: 'time budget exhausted before trial start' });
        break;
      }
      if (request.stopOnFirstViolation && executed.some((t) => t.record.violatedRules.length > 0)) {
        terminationReason = 'stopped_on_first_violation';
        skipped.push({ scenarioId: null, count: remaining, reason: 'stop-on-first-violation policy' });
        break;
      }
      const harness = { adapter, domain, rules: authority.authoritative, initial, deadline, ...(request.signal ? { signal: request.signal } : {}) };
      let plan: ResolvedTrial;
      let record: TrialRecord;
      if (pending.actions !== null) {
        plan = { ...pending, actions: pending.actions };
        record = await runTrial({ ...harness, actions: plan.actions });
      } else {
        if (!explorer) throw new InternalError(`no explorer for seeded trial ${pending.trialId}`);
        const ran = await explorer.next(harness);
        plan = { ...pending, actions: ran.actions };
        record = ran.record;
      }
      executed.push({ plan, record });
      if (record.violatedRules.length > 0) progress(`${plan.trialId} (${plan.scenarioId ?? `seeded#${plan.seedTrialIndex}`}): violated ${record.violatedRules.join(', ')}`);
      if (record.status === 'oracle_error') {
        terminationReason = 'internal_error';
        skipped.push({ scenarioId: null, count: remaining - 1, reason: 'run stopped after an oracle (internal) error' });
        break;
      }
      if (record.status === 'aborted' && Date.now() >= deadline) {
        terminationReason = 'time_budget_exhausted';
        if (remaining - 1 > 0) skipped.push({ scenarioId: null, count: remaining - 1, reason: 'time budget exhausted' });
        break;
      }
    }
  }

  // ---- aggregate ---------------------------------------------------------------------
  const ruleCounts = new Map<string, { all: Counts; targeted: Counts; seeded: Counts; trialsExercising: number; trialsViolating: number }>();
  for (const { rule } of authority.authoritative) {
    ruleCounts.set(rule.id, { all: zero(), targeted: zero(), seeded: zero(), trialsExercising: 0, trialsViolating: 0 });
  }
  for (const { plan, record } of executed) {
    for (const [ruleId, stats] of ruleCounts) {
      let exercised = false;
      let violated = false;
      for (const step of record.steps) {
        const verdict = step.verdicts[ruleId];
        if (!verdict) continue;
        bump(stats.all, verdict);
        bump(stats[plan.strategy], verdict);
        if (verdict.kind === 'satisfied_on_trace' || verdict.kind === 'violated') exercised = true;
        if (verdict.kind === 'violated') violated = true;
      }
      if (exercised) stats.trialsExercising++;
      if (violated) stats.trialsViolating++;
    }
  }

  // ---- findings: shrink + fresh replay (one per violated rule, first occurrence) ---------
  const findings: Finding[] = [];
  const findingIdsByRule = new Map<string, string>();
  const version = engineVersion(root);
  const code = await engineCodeIdentity(root);
  const engine = { name: 'banrye' as const, version, codeHash: code.codeHash, codeRoot: code.codeRoot };
  const targetHash = await contentHash(root, target.sourceFiles);
  const targetDescriptor = {
    ref: target.ref,
    id: target.id,
    domain: target.domain,
    variant: target.variant,
    description: target.description,
    execution: 'in-process-trusted-fixture' as const,
    contentHash: targetHash.hash,
    sourceFiles: targetHash.files,
  };
  const initialStateHash = canonicalHash(initial);
  const internalErrors = executed.some((t) => t.record.status === 'oracle_error');

  if (!internalErrors) {
    for (const bound of authority.authoritative) {
      const first = executed.find((t) => t.record.status === 'stopped_on_violation' && t.record.violatedRules.includes(bound.rule.id));
      if (!first) continue;
      const findingId = `F${String(findings.length + 1).padStart(2, '0')}-${bound.rule.id}`;
      progress(`${findingId}: shrinking ${first.plan.trialId} (${first.record.steps.length} steps)`);
      const finding = await buildFinding({
        findingId,
        runId,
        bound,
        first,
        domain,
        target,
        initial,
        initialStateHash,
        budget,
        deadline,
        generator,
        spec,
        engine,
        targetDescriptor,
        occurrences: ruleCounts.get(bound.rule.id)?.trialsViolating ?? 0,
        allRules: authority.authoritative,
      });
      findings.push(finding);
      findingIdsByRule.set(bound.rule.id, findingId);
      progress(
        `${findingId}: ${finding.original.actions.length} -> ${finding.minimized.actions.length} actions (${finding.shrink.status}), replay ${finding.replay.state}`,
      );
    }
  }

  // ---- statuses ----------------------------------------------------------------------
  const anyAbnormal = executed.some((t) => ABNORMAL.has(t.record.status) || t.record.closeError !== null);
  const freshSessions = executed.filter((t) => t.record.sessionFresh === true).length;
  // `blocked` = a prerequisite is missing (no authoritative rules, no executable plan, or
  // sessions were attempted and none was fresh). Running out of time or being aborted before
  // or during exploration is a bounded, `partial` run — even if no trial started.
  const budgetLimited = terminationReason === 'time_budget_exhausted' || terminationReason === 'aborted';
  let executionStatus: ExecutionStatus;
  if (internalErrors) executionStatus = 'error';
  else if (authority.authoritative.length === 0) executionStatus = 'blocked';
  else if (executed.length > 0 && freshSessions === 0) executionStatus = 'blocked';
  else if (executed.length === 0 && !budgetLimited) executionStatus = 'blocked';
  else if (anyAbnormal || budgetLimited) executionStatus = 'partial';
  else executionStatus = 'completed';

  const rules: RuleReport[] = spec.pack.rules.map((rule: Rule) => {
    const stats = ruleCounts.get(rule.id);
    const counts = stats?.all ?? zero();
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
      counts,
      byStrategy: { targeted: stats?.targeted ?? zero(), seeded: stats?.seeded ?? zero() },
      findingIds: findingIdsByRule.has(rule.id) ? [findingIdsByRule.get(rule.id) as string] : [],
    };
  });
  const approvedStatuses = rules.filter((r) => r.status !== 'unapproved').map((r) => r.status);
  const { exitCode, outcome } = decideExit(executionStatus, approvedStatuses);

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

  const finished = new Date();
  const approvedCount = authority.authoritative.length;
  const report: Report = {
    schemaVersion: REPORT_SCHEMA,
    runId,
    executionStatus,
    terminationReason,
    exitCode,
    outcome,
    timing: { startedAt: started.toISOString(), finishedAt: finished.toISOString(), durationMs: finished.getTime() - started.getTime() },
    scope: {
      statement:
        `Bounded exploration of ${target.ref} against ${spec.pack.id}@${spec.pack.version}: ` +
        `${executed.length} trial(s) executed (${executed.filter((t) => t.plan.strategy === 'targeted').length} targeted, ` +
        `${executed.filter((t) => t.plan.strategy === 'seeded').length} seeded${explorerKind === 'model' ? ' via the model explorer' : ''}, seed ${budget.seed}), at most ${budget.maxSteps} steps each, sequential, single process. ` +
        'No observed violation means none was observed within these bounds; it is not evidence that the target is free of defects.',
      limitations: [
        'Synthetic, repository-owned fixture executed in-process; this is not a security sandbox.',
        'Sequential execution only; concurrency and race conditions are not covered.',
        'Only approved rules in this specification pack are judged; unapproved rules are listed but not evaluated.',
        'Minimized traces are locally minimal (single-deletion / listed simplifications), not globally minimal.',
        'Oracles judge the domain projection reported by the adapter; state outside the projection is not observed.',
      ],
    },
    coverage: {
      approvedRules: approvedCount,
      approvedRulesExercised: rules.filter((r) => r.status !== 'unapproved' && r.exercisedChecks > 0).length,
      unapprovedRules: authority.unapproved.length,
    },
    rules,
    trials: {
      planned: { targeted: plannedTargeted, seeded: planned.length - plannedTargeted },
      executed: {
        targeted: executed.filter((t) => t.plan.strategy === 'targeted').length,
        seeded: executed.filter((t) => t.plan.strategy === 'seeded').length,
      },
      skipped,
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

  // ---- persist (findings -> report -> summary -> manifest) ------------------------------
  const artifacts: Manifest['artifacts'] = [];
  const findingPaths: string[] = [];
  for (const finding of persist ? findings : []) {
    const rel = `findings/${finding.findingId}.json`;
    const full = join(runDir, rel);
    await writeJsonExclusive(full, finding);
    findingPaths.push(full);
    artifacts.push({ path: rel, sha256: await hashJsonArtifact(full), hashMethod: 'canonical-json' });
  }
  if (persist) {
    await writeJsonExclusive(join(runDir, 'report.json'), report);
    artifacts.push({ path: 'report.json', sha256: await hashJsonArtifact(join(runDir, 'report.json')), hashMethod: 'canonical-json' });
  }

  const manifest: Manifest = {
    schemaVersion: MANIFEST_SCHEMA,
    runId,
    engine,
    startedAt: started.toISOString(),
    finishedAt: finished.toISOString(),
    target: targetDescriptor,
    repository: {
      gitHead: gitHead(root),
      dirty: 'unknown',
      note: 'git metadata is read from .git files without spawning git; dirty state is not computed. Target identity is the content hash.',
    },
    spec: { path: spec.path, id: spec.pack.id, version: spec.pack.version, hash: spec.hash },
    domain: { id: domain.id, contractVersion: domain.contractVersion },
    strategies: {
      targeted: request.strategies.targeted,
      seeded: request.strategies.seeded,
      stopOnFirstViolation: request.stopOnFirstViolation,
      perTrialPolicy: 'stop_trial_at_first_violating_step',
      generator,
      shrinker: { ...SHRINKER },
    },
    budget: { ...budget },
    initialState: initial,
    initialStateHash,
    runtime: runtimeInfo(),
    dependencies: { packageManager: packageManager(root), lockfile: 'pnpm-lock.yaml', lockHash: await fileHash(join(root, 'pnpm-lock.yaml')) },
    environment: { allowlist: [], captured: {} },
    executionStatus,
    terminationReason,
    exitCode,
    artifacts: [],
  };
  if (!persist) return { runId, runDir, manifest, report, findings, findingPaths, exitCode };
  const summaryPath = join(runDir, 'summary.md');
  await writeFileExclusive(summaryPath, renderSummary(manifest, report, findings));
  artifacts.push({ path: 'summary.md', sha256: await hashRawArtifact(summaryPath), hashMethod: 'raw-bytes' });
  const finalManifest: Manifest = { ...manifest, artifacts };
  await writeJsonExclusive(join(runDir, 'manifest.json'), finalManifest);

  return { runId, runDir, manifest: finalManifest, report, findings, findingPaths, exitCode };
}

async function buildFinding(args: {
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
}): Promise<Finding> {
  const { bound, first, domain, target, initial, budget, allRules } = args;
  const ruleId = bound.rule.id;
  const original = traceEvidence(first.plan.actions, first.record, ruleId);
  const adapter = target.createAdapter();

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
  const { result: replay } = await replayTrace(
    { adapter, domain, rules: allRules, initial, deadline: Date.now() + budget.maxDurationMs },
    minimized,
    ruleId,
  );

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
