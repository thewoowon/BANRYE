import { join } from 'node:path';
import type { Budget } from '../core/types.js';
import { ConfigError, InternalError } from '../core/errors.js';
import { canonicalHash } from '../core/canonical-json.js';
import type { AnyDomainPack } from '../domains/domain-pack.js';
import { resolveRuleAuthority } from '../oracle/registry.js';
import type { LoadedSpec } from '../specification/load.js';
import type { SeededOptions } from '../strategies/seeded.js';
import type { ExplorerKind } from '../strategies/explorer.js';
import type { TargetEntry } from '../targets/registry.js';
import { MANIFEST_SCHEMA, type Finding, type Manifest, type Report } from '../evidence/schemas.js';
import { createExclusiveDir, newArtifactId, runDirectory, writeFileExclusive, writeJsonExclusive } from '../evidence/store.js';
import { hashJsonArtifact, hashRawArtifact } from '../evidence/integrity.js';
import { renderSummary } from '../evidence/summary.js';
import { contentHash, engineCodeIdentity, engineVersion, fileHash, findPackageRoot, gitHead, packageManager, recordedPath, runtimeInfo } from './environment.js';
import { buildFinding, SHRINKER } from './finding.js';
import { executePlan, planTrials } from './trial-plan.js';
import type { LoadedScenarioPack } from '../specification/scenario-pack.js';
import { aggregateRuleStats, buildReport } from './verify-report.js';
import { entryFor, selectEntries, writeTargetLogs, type LogEntry } from './target-logs.js';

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
  /** Extra targeted scenarios (ADR-0022), validated against this domain and spec when loaded. */
  readonly scenarioPack?: LoadedScenarioPack;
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

/**
 * One bounded verification run: configuration checks -> plan -> execute -> findings
 * (shrink + fresh replay) -> report -> evidence. Each stage lives in its own module
 * (trial-plan, finding, verify-report); this function only sequences them and persists.
 */
export async function runVerification(request: VerifyRequest): Promise<VerifyOutcome> {
  const { spec, domain, target, budget } = request;
  const progress = request.progress ?? (() => undefined);
  const started = new Date();
  const deadline = started.getTime() + budget.maxDurationMs;

  // ---- configuration checks (nothing executed yet) ---------------------------------
  if (spec.pack.domain !== domain.id) throw new ConfigError(`spec domain ${spec.pack.domain} does not match domain pack ${domain.id}`);
  if (target.domain !== domain.id) throw new ConfigError(`target ${target.ref} belongs to domain ${target.domain}, spec is for ${domain.id}`);
  if (target.contractVersion !== undefined && target.contractVersion !== domain.contractVersion) {
    throw new ConfigError(`target ${target.ref} declares ${domain.id} contract ${target.contractVersion}, the domain pack implements ${domain.contractVersion}`);
  }
  if (!request.strategies.targeted && !request.strategies.seeded) throw new ConfigError('at least one strategy (targeted, seeded) must be enabled');
  const explorerKind: ExplorerKind = request.explorer ?? 'sequence';
  if (explorerKind === 'model' && !domain.modelCommands) throw new ConfigError(`domain ${domain.id} provides no model commands; the model explorer is unavailable`);
  if (explorerKind !== 'sequence' && request.seededOptions) throw new ConfigError('seeded generator options apply to the sequence explorer only');
  await target.preflight?.();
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

  // ---- plan + execute ----------------------------------------------------------------
  const plan = planTrials({
    domain,
    initial,
    budget,
    strategies: request.strategies,
    explorerKind,
    ...(request.seededOptions ? { seededOptions: request.seededOptions } : {}),
    ...(request.scenarioPack ? { extraScenarios: request.scenarioPack.scenarios } : {}),
  });
  const execution = await executePlan({
    plan,
    domain,
    target,
    rules: authority.authoritative,
    initial,
    deadline,
    stopOnFirstViolation: request.stopOnFirstViolation,
    ...(request.signal ? { signal: request.signal } : {}),
    progress,
  });
  const { executed, terminationReason } = execution;
  const ruleStats = aggregateRuleStats(authority.authoritative, executed);

  // ---- findings: shrink + fresh replay (one per violated rule, first occurrence) ---------
  const findings: Finding[] = [];
  const findingLogs: LogEntry[] = [];
  const findingOrigins = new Set<string>();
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
    execution: target.execution ?? ('in-process-trusted-fixture' as const),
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
        generator: plan.generator,
        spec,
        engine,
        targetDescriptor,
        occurrences: ruleStats.get(bound.rule.id)?.trialsViolating ?? 0,
        allRules: authority.authoritative,
        onTrial: (role, record) => {
          const entry = entryFor(`${findingId}.${role}`, record);
          if (entry) findingLogs.push(entry);
        },
      });
      findingOrigins.add(first.plan.trialId);
      findings.push(finding);
      progress(
        `${findingId}: ${finding.original.actions.length} -> ${finding.minimized.actions.length} actions (${finding.shrink.status}), replay ${finding.replay.state}`,
      );
    }
  }

  // ---- report ------------------------------------------------------------------------
  const finished = new Date();
  const report = buildReport({
    runId,
    spec,
    target,
    budget,
    explorerKind,
    authority,
    ruleStats,
    executed,
    plannedTargeted: plan.plannedTargeted,
    plannedTotal: plan.planned.length,
    skipped: [...plan.skipped, ...execution.skipped],
    terminationReason,
    findings,
    started,
    finished,
    ...(request.scenarioPack ? { scenarioPack: request.scenarioPack } : {}),
  });
  const { executionStatus, exitCode } = report;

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
    const trialLogs = executed.flatMap((t) => entryFor(t.plan.trialId, t.record) ?? []);
    const { kept, dropped } = selectEntries(findingLogs, trialLogs, findingOrigins);
    artifacts.push(...(await writeTargetLogs(runDir, kept, dropped)));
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
    spec: { path: recordedPath(root, spec.path), id: spec.pack.id, version: spec.pack.version, hash: spec.hash },
    domain: { id: domain.id, contractVersion: domain.contractVersion },
    strategies: {
      targeted: request.strategies.targeted,
      seeded: request.strategies.seeded,
      stopOnFirstViolation: request.stopOnFirstViolation,
      perTrialPolicy: 'stop_trial_at_first_violating_step',
      generator: plan.generator,
      shrinker: { ...SHRINKER },
    },
    budget: { ...budget },
    ...(request.scenarioPack
      ? { scenarioPack: { path: recordedPath(root, request.scenarioPack.path), id: request.scenarioPack.id, hash: request.scenarioPack.hash, scenarios: request.scenarioPack.scenarios.length } }
      : {}),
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
  await writeFileExclusive(summaryPath, renderSummary({ ...manifest, artifacts }, report, findings));
  artifacts.push({ path: 'summary.md', sha256: await hashRawArtifact(summaryPath), hashMethod: 'raw-bytes' });
  const finalManifest: Manifest = { ...manifest, artifacts };
  await writeJsonExclusive(join(runDir, 'manifest.json'), finalManifest);

  return { runId, runDir, manifest: finalManifest, report, findings, findingPaths, exitCode };
}
