import { readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import type { Action, Budget } from '../core/types.js';
import { ConfigError } from '../core/errors.js';
import { canonicalHash } from '../core/canonical-json.js';
import type { AnyDomainPack } from '../domains/domain-pack.js';
import type { LoadedSpec } from '../specification/load.js';
import { resolveTarget, type TargetEntry } from '../targets/registry.js';
import type { Suite } from '../benchmark/suite.js';
import { exactSignTest, median, wilson } from '../benchmark/stats.js';
import { createExclusiveDir, newArtifactId, writeFileExclusive, writeJsonExclusive, writeJsonRowsExclusive } from '../evidence/store.js';
import { hashJsonArtifact, hashRawArtifact } from '../evidence/integrity.js';
import { engineCodeIdentity, engineVersion, findPackageRoot, recordedPath, runtimeInfo } from './environment.js';
import { runVerification } from './verify.js';
import { runFastCheckBaseline } from './baseline-fastcheck.js';
import { runFastCheckModelBaseline } from './baseline-fc-model.js';
import { auditCounterexample, type CounterexampleAudit } from './counterexample-audit.js';
import type { ExplorerKind } from '../strategies/explorer.js';
import type { GeneratorProfile } from '../strategies/seeded.js';
import type { LoadedScenarioPack } from '../specification/scenario-pack.js';
import { NO_MODEL_COST, packModelCost, packProposalIds, proposalCostSchema, type ModelCost } from '../benchmark/model-cost.js';

export const BENCHMARK_MANIFEST_SCHEMA = 'banrye.benchmark/v1';
export const BENCHMARK_RESULTS_SCHEMA = 'banrye.benchmark-results/v1';

export interface ComparatorDefinition {
  readonly id: string;
  readonly description: string;
  readonly kind: 'banrye' | 'fast-check' | 'fast-check-model';
  readonly targeted: boolean;
  readonly seeded: boolean;
  readonly retryWeight: number;
  readonly shrink: boolean;
  /** Deterministic regardless of seed: executed once per target and reused for every seed. */
  readonly seedIndependent: boolean;
  /** Explorer for BANRYE's seeded trials; absent = sequence explorer. retryWeight applies to the sequence explorer only. */
  readonly explorer?: ExplorerKind;
  /** Sequence-explorer generator profile; absent = the default (v1; ADR-0014, report §20). */
  readonly profile?: GeneratorProfile;
  /** Runs the benchmark's scenario pack after the domain's targeted scenarios (ADR-0024). */
  readonly scenarioPack?: true;
}

export const COMPARATORS: readonly ComparatorDefinition[] = [
  { id: 'A-targeted', description: 'BANRYE targeted scenarios only (spec-derived, no seeded search)', kind: 'banrye', targeted: true, seeded: false, retryWeight: 1, shrink: true, seedIndependent: true },
  { id: 'B-fastcheck', description: 'fast-check alone: fc.check over fc.array(action), same oracles/budget/seed, fc shrinking', kind: 'fast-check', targeted: false, seeded: true, retryWeight: 0, shrink: true, seedIndependent: false },
  { id: 'B2-fc-model', description: 'fast-check model-based: fc.commands over an observation model (fresh, replay, conflict, cancel-committed, redeem-available), same oracles/budget/seed; commands written after the suite existed', kind: 'fast-check-model', targeted: false, seeded: true, retryWeight: 0, shrink: true, seedIndependent: false },
  { id: 'C-banrye', description: 'BANRYE full: targeted + seeded (retry 1/5) + same-rule shrinking + replay', kind: 'banrye', targeted: true, seeded: true, retryWeight: 1, shrink: true, seedIndependent: false },
  { id: 'C-no-retry', description: 'ablation: C without verbatim-retry weighting', kind: 'banrye', targeted: true, seeded: true, retryWeight: 0, shrink: true, seedIndependent: false },
  { id: 'C-seeded-only', description: 'ablation: C without targeted scenarios', kind: 'banrye', targeted: false, seeded: true, retryWeight: 1, shrink: true, seedIndependent: false },
  { id: 'C-no-shrink', description: 'ablation: C without shrinking (detection identical to C by construction)', kind: 'banrye', targeted: true, seeded: true, retryWeight: 1, shrink: false, seedIndependent: false },
  { id: 'C-gen-v2', description: 'ablation: C with the v2 generator (per-trial focus account, long-tail keys, query weight 3; ADR-0014, not the default)', kind: 'banrye', targeted: true, seeded: true, retryWeight: 1, shrink: true, seedIndependent: false, profile: 'v2' },
  { id: 'C-seeded-v2', description: 'ablation: C-seeded-only with the v2 generator', kind: 'banrye', targeted: false, seeded: true, retryWeight: 1, shrink: true, seedIndependent: false, profile: 'v2' },
  { id: 'C-model', description: 'BANRYE with the model explorer: targeted + B2\'s model commands sampled and run by the engine + same-rule shrinking + replay (explorer swap; commands written after the suite existed)', kind: 'banrye', targeted: true, seeded: true, retryWeight: 0, shrink: true, seedIndependent: false, explorer: 'model' },
  { id: 'C-guided', description: 'BANRYE with the coverage-guided explorer (ADR-0017): targeted + feedback-driven mutation of a coverage corpus + same-rule shrinking + replay', kind: 'banrye', targeted: true, seeded: true, retryWeight: 0, shrink: true, seedIndependent: false, explorer: 'guided' },
  { id: 'C-guided-only', description: 'ablation: C-guided without targeted scenarios (guided explorer alone)', kind: 'banrye', targeted: false, seeded: true, retryWeight: 0, shrink: true, seedIndependent: false, explorer: 'guided' },
  { id: 'C-model-only', description: 'ablation: C-model without targeted scenarios (explorer alone, BANRYE shrinking)', kind: 'banrye', targeted: false, seeded: true, retryWeight: 0, shrink: true, seedIndependent: false, explorer: 'model' },
];
/** Available only with a scenario pack (`benchmark --scenarios`, ADR-0024); their model cost is the pack's. */
export const PACK_COMPARATORS: readonly ComparatorDefinition[] = [
  { id: 'A-pack', description: 'A-targeted + the scenario pack\'s scenarios (run after the domain\'s targeted scenarios)', kind: 'banrye', targeted: true, seeded: false, retryWeight: 1, shrink: true, seedIndependent: true, scenarioPack: true },
  { id: 'C-pack', description: 'C-banrye + the scenario pack\'s scenarios (run after the domain\'s targeted scenarios, before seeded trials)', kind: 'banrye', targeted: true, seeded: true, retryWeight: 1, shrink: true, seedIndependent: false, scenarioPack: true },
];
export const REFERENCE_COMPARATOR = 'C-banrye';
/** results.json fields written one row per line (see stringifyRows): the per-cell table dominates the file. */
const RESULT_ROW_FIELDS: ReadonlySet<string> = new Set(['cells']);

export interface BenchmarkCell {
  readonly target: string;
  readonly role: 'control' | 'defect';
  readonly comparator: string;
  readonly seed: number;
  readonly reusedFromSeed: number | null;
  readonly executionStatus: string;
  readonly detail: string | null;
  readonly violatedRules: readonly string[];
  readonly detectedRules: readonly string[];
  readonly unexpectedRules: readonly string[];
  readonly detected: boolean;
  readonly trialsToDetection: number | null;
  readonly msToDetection: number | null;
  readonly trialsExecuted: number;
  readonly durationMs: number;
  readonly minimized: { readonly ruleId: string; readonly originalLength: number; readonly length: number; readonly replay: string; readonly actions: readonly Action[] } | null;
  /** Comparator-reported rule switch (fast-check baselines only); see `audit.keepsFirstRule` for the uniform measure. */
  readonly ruleSwitched: boolean | null;
  /** Benchmark-side audit of the reported counterexample (same harness for every comparator). */
  readonly audit: CounterexampleAudit | null;
}

export interface WitnessCheck {
  readonly target: string;
  readonly valid: boolean;
  readonly violatedOnDefect: readonly string[];
  readonly violatedOnControl: readonly string[];
  readonly problem: string | null;
}

export interface BenchmarkRequest {
  readonly suite: Suite;
  readonly suitePath: string;
  readonly suiteHash: string;
  readonly spec: LoadedSpec;
  readonly domain: AnyDomainPack;
  readonly seeds: readonly number[];
  readonly budget: Omit<Budget, 'seed'>;
  readonly comparators: readonly string[];
  readonly outputRoot: string;
  readonly progress?: (line: string) => void;
  /** Scenario pack for A-pack / C-pack, with the model cost of the proposals it came from (ADR-0024). */
  readonly scenarioPack?: { readonly pack: LoadedScenarioPack; readonly modelCost: ModelCost };
  /** Present for a verified held-out run (seal and freeze checked before execution). */
  readonly heldout?: {
    readonly sealHash: string;
    readonly freezeCodeHash: string;
    readonly checks: readonly { id: string; ok: boolean; detail: string }[];
    readonly dryRun: boolean;
    /** suite.authorship.independent as verified; false = run under --allow-non-independent (ADR-0013). */
    readonly authorIndependent: boolean;
  };
}

export interface BenchmarkOutcome {
  readonly benchmarkId: string;
  readonly dir: string;
  readonly exitCode: number;
  readonly results: BenchmarkResults;
  readonly evaluation: { readonly kind: string; readonly note: string };
}

export interface ComparatorAggregate {
  readonly comparator: string;
  readonly defectCells: number;
  readonly detectedCells: number;
  readonly detectionRate: number;
  readonly ci95: { low: number; high: number };
  readonly defectsDetectedAnySeed: number;
  readonly defectsDetectedAllSeeds: number;
  readonly controlCells: number;
  readonly controlFalsePositiveCells: number;
  readonly unexpectedRuleCells: number;
  readonly nonCompletedCells: number;
  readonly medianTrialsToDetection: number | null;
  readonly medianMsToDetection: number | null;
  readonly medianMinimizedLength: number | null;
  readonly replayReproducedOfDetected: { reproduced: number; detected: number };
  readonly ruleSwitches: number | null;
  /** Counts over detected defect cells; see CounterexampleAudit. */
  readonly reliability: {
    readonly detected: number;
    readonly withCounterexample: number;
    readonly deterministic: number;
    readonly reproducesExpected: number;
    readonly keepsOriginalRule: number;
    readonly withUnexecutedTail: number;
    readonly onlyExpectedRules: number;
    readonly cleanOnControls: number;
    readonly oneMinimal: number;
    readonly oneMinimalExecutedPrefix: number;
  };
  readonly perDefect: readonly { target: string; detected: number; seeds: number; ci95: { low: number; high: number } }[];
  /** Model calls this comparator depends on (ADR-0024); zero tokens for deterministic comparators. */
  readonly modelCost: ModelCost;
}

export interface PairedComparison {
  readonly reference: string;
  readonly other: string;
  readonly pairs: number;
  readonly both: number;
  readonly referenceOnly: number;
  readonly otherOnly: number;
  readonly neither: number;
  readonly exactSignTestP: number;
}

export interface BenchmarkResults {
  readonly schemaVersion: typeof BENCHMARK_RESULTS_SCHEMA;
  readonly benchmarkId: string;
  readonly witnessChecks: readonly WitnessCheck[];
  readonly cells: readonly BenchmarkCell[];
  readonly aggregates: readonly ComparatorAggregate[];
  readonly paired: readonly PairedComparison[];
  readonly validityProblems: readonly string[];
}

export async function runBenchmark(request: BenchmarkRequest): Promise<BenchmarkOutcome> {
  const { suite, spec, domain, seeds, budget } = request;
  const progress = request.progress ?? (() => undefined);
  const started = new Date();
  if (seeds.length === 0) throw new ConfigError('at least one seed is required');
  if (new Set(seeds).size !== seeds.length) throw new ConfigError('seeds must be distinct');
  if (request.scenarioPack && request.heldout) {
    throw new ConfigError('a scenario pack is not part of the held-out freeze, so it could have been made after the sealed defects were seen: held-out runs with --scenarios are refused (ADR-0024)');
  }
  const pack = request.scenarioPack?.pack ?? null;
  const comparators = request.comparators.map((id) => {
    const c = COMPARATORS.find((x) => x.id === id) ?? (pack ? PACK_COMPARATORS.find((x) => x.id === id) : undefined);
    if (!c && PACK_COMPARATORS.some((x) => x.id === id)) throw new ConfigError(`comparator ${id} needs a scenario pack (--scenarios <pack>)`);
    if (!c) throw new ConfigError(`unknown comparator ${id} (known: ${[...COMPARATORS, ...PACK_COMPARATORS].map((x) => x.id).join(', ')})`);
    return c;
  });
  const targets = [
    ...suite.controls.map((ref) => ({ entry: resolveTarget(ref), role: 'control' as const, expected: [] as readonly string[] })),
    ...suite.defects.map((d) => ({ entry: resolveTarget(d.target), role: 'defect' as const, expected: d.expectedRules })),
  ];

  const benchmarkId = newArtifactId('bench', started);
  const priorRunsWithSameSeal = request.heldout ? await countPriorRuns(join(request.outputRoot, 'benchmarks'), request.heldout.sealHash) : 0;
  const dir = join(request.outputRoot, 'benchmarks', benchmarkId);
  await createExclusiveDir(dir);
  progress(`benchmark ${benchmarkId}: ${targets.length} targets x ${comparators.length} comparators x ${seeds.length} seeds`);

  // ---- 1. suite validity: witnesses judged by the engine's own oracles ---------------
  const witnessChecks: WitnessCheck[] = [];
  for (const d of suite.defects) {
    const onDefect = await witnessViolations(spec, domain, resolveTarget(d.target), d.witness as Action[], budget);
    const onControl = await witnessViolations(spec, domain, resolveTarget(suite.controls[0] as string), d.witness as Action[], budget);
    const problems: string[] = [];
    if (!onDefect.includes(d.primaryRule)) problems.push(`witness does not violate primary rule ${d.primaryRule}`);
    const unexpected = onDefect.filter((r) => !d.expectedRules.includes(r));
    if (unexpected.length > 0) problems.push(`witness violates undeclared rules ${unexpected.join(', ')}`);
    if (onControl.length > 0) problems.push(`witness violates ${onControl.join(', ')} on the control`);
    witnessChecks.push({ target: d.target, valid: problems.length === 0, violatedOnDefect: onDefect, violatedOnControl: onControl, problem: problems.join('; ') || null });
  }

  // ---- 2. cells (each reported counterexample is audited by the benchmark itself) ------
  const controlEntries = suite.controls.map((ref) => resolveTarget(ref));
  const cells: BenchmarkCell[] = [];
  for (const { entry, role, expected } of targets) {
    for (const comparator of comparators) {
      const t0 = Date.now();
      let reference: BenchmarkCell | null = null;
      for (const seed of seeds) {
        if (comparator.seedIndependent && reference) {
          cells.push({ ...reference, seed, reusedFromSeed: reference.seed });
          continue;
        }
        const { originalActions, ...raw } = await runCell({ spec, domain, target: entry, role, expected, comparator, budget: { ...budget, seed }, pack });
        const cell: BenchmarkCell =
          raw.role === 'defect' && raw.detected && raw.minimized && originalActions
            ? { ...raw, audit: await auditCounterexample({ spec, domain, target: entry, controls: controlEntries, budget }, raw.minimized.actions, expected, originalActions) }
            : raw;
        cells.push(cell);
        reference ??= cell;
      }
      const mine = cells.filter((c) => c.target === entry.ref && c.comparator === comparator.id);
      progress(`${entry.ref} ${comparator.id}: detected ${mine.filter((c) => c.detected).length}/${mine.length} (${Date.now() - t0} ms)`);
    }
  }

  // ---- 3. aggregate --------------------------------------------------------------------
  const aggregates = comparators.map((c) => aggregate(c, cells, suite, c.scenarioPack && request.scenarioPack ? request.scenarioPack.modelCost : NO_MODEL_COST));
  const paired: PairedComparison[] = [];
  if (comparators.some((c) => c.id === REFERENCE_COMPARATOR)) {
    for (const other of comparators) {
      if (other.id === REFERENCE_COMPARATOR) continue;
      paired.push(pair(REFERENCE_COMPARATOR, other.id, cells));
    }
  }
  // Search policy without targeted scenarios: BANRYE seeded exploration vs fast-check alone / model-based.
  for (const baseline of ['B-fastcheck', 'B2-fc-model']) {
    if (comparators.some((c) => c.id === 'C-seeded-only') && comparators.some((c) => c.id === baseline)) paired.push(pair('C-seeded-only', baseline, cells));
  }
  // Explorer swap: same model commands run by BANRYE vs by fast-check's own runner; BANRYE explorers alone; guided vs baselines.
  for (const [ref, other] of [['C-model-only', 'B2-fc-model'], ['C-model-only', 'C-seeded-only'], ['C-seeded-only', 'C-seeded-v2'], ['C-guided-only', 'C-seeded-only'], ['C-guided-only', 'B-fastcheck'], ['C-guided', 'B-fastcheck'], ['A-pack', 'A-targeted']] as const) {
    if (comparators.some((c) => c.id === ref) && comparators.some((c) => c.id === other)) paired.push(pair(ref, other, cells));
  }
  const validityProblems = [
    ...witnessChecks.filter((w) => !w.valid).map((w) => `${w.target}: ${w.problem}`),
    ...cells.filter((c) => c.role === 'control' && c.violatedRules.length > 0 && c.reusedFromSeed === null).map((c) => `false positive on control ${c.target} (${c.comparator}, seed ${c.seed}): ${c.violatedRules.join(', ')}`),
    ...cells.filter((c) => c.role === 'defect' && c.unexpectedRules.length > 0 && c.reusedFromSeed === null).map((c) => `unexpected rule on ${c.target} (${c.comparator}, seed ${c.seed}): ${c.unexpectedRules.join(', ')}`),
    ...cells.filter((c) => c.audit && !c.audit.cleanOnControls && c.reusedFromSeed === null).map((c) => `counterexample also violates ${c.audit!.controlRules.join(', ')} on a control (${c.target}, ${c.comparator}, seed ${c.seed})`),
    ...cells.filter((c) => c.audit && !c.audit.deterministic && c.reusedFromSeed === null).map((c) => `counterexample replay is not deterministic (${c.target}, ${c.comparator}, seed ${c.seed})`),
  ];
  const nonCompleted = cells.filter((c) => c.executionStatus !== 'completed');
  const exitCode = validityProblems.length > 0 ? 1 : nonCompleted.length > 0 ? 2 : 0;
  const results: BenchmarkResults = { schemaVersion: BENCHMARK_RESULTS_SCHEMA, benchmarkId, witnessChecks, cells, aggregates, paired, validityProblems };

  // ---- 4. persist ------------------------------------------------------------------------
  const finished = new Date();
  const root = findPackageRoot();
  const code = await engineCodeIdentity(root);
  const manifestBase = {
    schemaVersion: BENCHMARK_MANIFEST_SCHEMA,
    benchmarkId,
    engine: { name: 'banrye', version: engineVersion(root), codeHash: code.codeHash, codeRoot: code.codeRoot },
    startedAt: started.toISOString(),
    finishedAt: finished.toISOString(),
    durationMs: finished.getTime() - started.getTime(),
    suite: { path: recordedPath(root, request.suitePath), id: suite.id, version: suite.version, hash: request.suiteHash },
    spec: { path: recordedPath(root, spec.path), id: spec.pack.id, version: spec.pack.version, hash: spec.hash },
    domain: { id: domain.id, contractVersion: domain.contractVersion },
    seeds: [...seeds],
    budget: { ...budget },
    comparators,
    referenceComparator: REFERENCE_COMPARATOR,
    initialStateHash: canonicalHash(domain.initialState()),
    runtime: runtimeInfo(),
    evaluation: evaluationStatement(suite, request.heldout, priorRunsWithSameSeal),
    heldout: request.heldout ? { ...request.heldout, priorRunsWithSameSeal } : null,
    scenarioPack: request.scenarioPack
      ? {
          path: recordedPath(root, request.scenarioPack.pack.path),
          id: request.scenarioPack.pack.id,
          hash: request.scenarioPack.pack.hash,
          scenarios: request.scenarioPack.pack.scenarios.length,
          proposals: request.scenarioPack.modelCost.proposals.map((p) => ({ proposalId: p.proposalId, recordHash: p.recordHash })),
        }
      : null,
    authorship: suite.authorship ?? null,
    notRun: ['D (LLM agent with tools) and E (LLM agent + BANRYE) baselines: blocked — no model access or budget approval in scope.'],
    exitCode,
  };
  await writeJsonRowsExclusive(join(dir, 'results.json'), results, RESULT_ROW_FIELDS);
  const reportPath = join(dir, 'report.md');
  await writeFileExclusive(reportPath, renderBenchmarkReport(manifestBase, results, comparators));
  const artifacts = [
    { path: 'results.json', sha256: await hashJsonArtifact(join(dir, 'results.json')), hashMethod: 'canonical-json' },
    { path: 'report.md', sha256: await hashRawArtifact(reportPath), hashMethod: 'raw-bytes' },
  ];
  await writeJsonExclusive(join(dir, 'manifest.json'), { ...manifestBase, artifacts });
  return { benchmarkId, dir, exitCode, results, evaluation: manifestBase.evaluation };
}

/**
 * Reads the proposal records a pack's inferred scenarios name (ADR-0024). A missing or unreadable record is
 * refused: the comparison would otherwise report the pack's comparators without their model cost.
 */
export async function loadPackModelCost(pack: LoadedScenarioPack, proposalsDir: string): Promise<ModelCost> {
  const { ids, human } = packProposalIds(pack.scenarios);
  const records = [];
  for (const id of ids) {
    const path = join(proposalsDir, id, 'proposal.json');
    let raw: unknown;
    try {
      raw = JSON.parse(await readFile(path, 'utf8'));
    } catch {
      throw new ConfigError(`scenario pack ${pack.id} comes from proposal ${id}, but ${path} cannot be read: its model cost is unknown (pass --proposals <dir>)`);
    }
    const parsed = proposalCostSchema.safeParse(raw);
    if (!parsed.success || parsed.data.proposalId !== id) throw new ConfigError(`${path} is not the banrye.proposal/v1 record of proposal ${id}`);
    records.push({ hash: canonicalHash(raw), record: parsed.data });
  }
  return packModelCost(records, human);
}

function evaluationStatement(suite: Suite, heldout: BenchmarkRequest['heldout'], priorRuns: number): { kind: string; note: string } {
  if (!heldout) {
    return { kind: 'exploratory, public suite, not blind', note: 'Spec, oracles, scenarios, generator and defects were written by the same author; see docs/benchmark-protocol.md. Cells are not independent across defects.' };
  }
  if (heldout.dryRun || !suite.authorship) {
    return { kind: 'held-out procedure dry run, not blind', note: 'Seal and freeze were verified, but the suite is not an independent held-out submission.' };
  }
  const run = priorRuns === 0 ? 'first run' : `re-run #${priorRuns} (post-hoc)`;
  if (!heldout.authorIndependent || !suite.authorship.independent) {
    return {
      kind: `held-out, sealed, non-independent author, ${run}`,
      note:
        `Defects by "${suite.authorship.author}", declared NOT independent of the engine author (${suite.authorship.attestation}). ` +
        `Seal ${heldout.sealHash} and engine freeze ${heldout.freezeCodeHash} verified before execution, so the engine was not tuned on these defects; ` +
        'but shared assumptions between author and engine may inflate detection. Not evidence of superiority or of blind generalization.',
    };
  }
  return {
    kind: `held-out, sealed, ${run}`,
    note: `Seal ${heldout.sealHash} and engine freeze ${heldout.freezeCodeHash} verified before execution. Blindness depends on the procedure in docs/heldout/README.md (freeze before the submission was opened), which this tool cannot verify.`,
  };
}

async function countPriorRuns(benchmarksDir: string, sealHash: string): Promise<number> {
  let entries: string[] = [];
  try {
    entries = await readdir(benchmarksDir);
  } catch {
    return 0;
  }
  let count = 0;
  for (const name of entries) {
    try {
      const m = JSON.parse(await readFile(join(benchmarksDir, name, 'manifest.json'), 'utf8')) as { heldout?: { sealHash?: string } | null };
      if (m.heldout?.sealHash === sealHash) count++;
    } catch {
      // not a benchmark directory or unreadable manifest: ignored
    }
  }
  return count;
}

async function witnessViolations(spec: LoadedSpec, domain: AnyDomainPack, target: TargetEntry, witness: Action[], budget: Omit<Budget, 'seed'>): Promise<string[]> {
  const witnessDomain: AnyDomainPack = { ...domain, targetedScenarios: () => [{ id: 'W-witness', intent: 'suite witness', targetsRules: [], actions: witness }] };
  const outcome = await runVerification({
    spec,
    domain: witnessDomain,
    target,
    budget: { ...budget, seed: 0, maxTrials: 1, maxSteps: Math.max(budget.maxSteps, witness.length), maxShrinkAttempts: 0 },
    strategies: { targeted: true, seeded: false },
    stopOnFirstViolation: false,
    outputRoot: '',
    persist: false,
  });
  return outcome.report.rules.filter((r) => r.status === 'violation_observed').map((r) => r.ruleId);
}

async function runCell(args: {
  spec: LoadedSpec;
  domain: AnyDomainPack;
  target: TargetEntry;
  role: 'control' | 'defect';
  expected: readonly string[];
  comparator: ComparatorDefinition;
  budget: Budget;
  pack: LoadedScenarioPack | null;
}): Promise<BenchmarkCell & { readonly originalActions: readonly Action[] | null }> {
  const { spec, domain, target, role, expected, comparator, budget } = args;
  const base = { target: target.ref, role, comparator: comparator.id, seed: budget.seed, reusedFromSeed: null };
  const split = (violated: readonly string[]) => ({
    violatedRules: [...violated],
    detectedRules: violated.filter((r) => expected.includes(r)),
    unexpectedRules: violated.filter((r) => !expected.includes(r)),
  });

  if (comparator.kind === 'fast-check' || comparator.kind === 'fast-check-model') {
    const b = comparator.kind === 'fast-check' ? await runFastCheckBaseline({ spec, domain, target, budget }) : await runFastCheckModelBaseline({ spec, domain, target, budget });
    const violated = b.firstFailure?.violatedRules ?? [];
    const rules = split(violated);
    const detected = rules.detectedRules.length > 0;
    const cx = b.counterexample;
    return {
      ...base,
      executionStatus: b.executionStatus,
      detail: b.detail,
      ...rules,
      detected,
      trialsToDetection: detected ? (b.firstFailure?.trialIndex ?? null) : null,
      msToDetection: detected ? (b.firstFailure?.elapsedMs ?? null) : null,
      trialsExecuted: b.trialsExecuted,
      durationMs: b.durationMs,
      minimized:
        detected && cx && b.firstFailure
          ? {
              ruleId: cx.replayViolatedRules[0] ?? 'none',
              originalLength: b.firstFailure.length,
              length: cx.actions.length,
              replay: cx.replayReproduced ? 'reproduced' : 'not_reproduced',
              actions: cx.actions,
            }
          : null,
      ruleSwitched: cx ? cx.ruleSwitched : null,
      audit: null,
      originalActions: b.firstFailure?.actions ?? null,
    };
  }

  const started = Date.now();
  const firstSeen = new Map<string, number>();
  const outcome = await runVerification({
    spec,
    domain,
    target,
    budget: comparator.shrink ? budget : { ...budget, maxShrinkAttempts: 0 },
    strategies: { targeted: comparator.targeted, seeded: comparator.seeded },
    stopOnFirstViolation: false,
    outputRoot: '',
    persist: false,
    ...(comparator.scenarioPack && args.pack ? { scenarioPack: args.pack } : {}),
    ...(comparator.explorer === 'model' || comparator.explorer === 'guided' ? { explorer: comparator.explorer } : { seededOptions: { retryWeight: comparator.retryWeight, ...(comparator.profile ? { profile: comparator.profile } : {}) } }),
    progress: (line) => {
      const m = /^(T\d+) .*: violated (.+)$/.exec(line);
      if (!m) return;
      for (const rule of (m[2] as string).split(', ')) if (!firstSeen.has(rule)) firstSeen.set(rule, Date.now() - started);
    },
  });
  const { report } = outcome;
  const violated = report.rules.filter((r) => r.status === 'violation_observed').map((r) => r.ruleId);
  const rules = split(violated);
  const detected = rules.detectedRules.length > 0;
  const firstTrial = report.trials.list.findIndex((t) => t.violatedRules.some((r) => expected.includes(r)));
  const msCandidates = rules.detectedRules.map((r) => firstSeen.get(r)).filter((v): v is number => v !== undefined);
  const finding = outcome.findings.find((f) => expected.includes(f.rule.id));
  return {
    ...base,
    executionStatus: report.executionStatus,
    detail: report.errors[0]?.detail ?? null,
    ...rules,
    detected,
    trialsToDetection: detected && firstTrial >= 0 ? firstTrial + 1 : null,
    msToDetection: detected && msCandidates.length > 0 ? Math.min(...msCandidates) : null,
    trialsExecuted: report.trials.list.length,
    durationMs: report.timing.durationMs,
    minimized: finding
      ? {
          ruleId: finding.rule.id,
          originalLength: finding.original.actions.length,
          length: finding.minimized.actions.length,
          replay: finding.replay.state,
          actions: finding.minimized.actions,
        }
      : null,
    ruleSwitched: null,
    audit: null,
    originalActions: finding ? finding.original.actions : null,
  };
}

function aggregate(c: ComparatorDefinition, cells: readonly BenchmarkCell[], suite: Suite, modelCost: ModelCost): ComparatorAggregate {
  const mine = cells.filter((x) => x.comparator === c.id);
  const defects = mine.filter((x) => x.role === 'defect');
  const controls = mine.filter((x) => x.role === 'control');
  const detected = defects.filter((x) => x.detected);
  const perDefect = suite.defects.map((d) => {
    const ds = defects.filter((x) => x.target === d.target);
    const k = ds.filter((x) => x.detected).length;
    return { target: d.target, detected: k, seeds: ds.length, ci95: wilson(k, ds.length) };
  });
  const nums = (f: (x: BenchmarkCell) => number | null | undefined) => detected.map(f).filter((v): v is number => typeof v === 'number');
  return {
    comparator: c.id,
    defectCells: defects.length,
    detectedCells: detected.length,
    detectionRate: defects.length === 0 ? 0 : detected.length / defects.length,
    ci95: wilson(detected.length, defects.length),
    defectsDetectedAnySeed: perDefect.filter((d) => d.detected > 0).length,
    defectsDetectedAllSeeds: perDefect.filter((d) => d.seeds > 0 && d.detected === d.seeds).length,
    controlCells: controls.length,
    controlFalsePositiveCells: controls.filter((x) => x.violatedRules.length > 0).length,
    unexpectedRuleCells: defects.filter((x) => x.unexpectedRules.length > 0).length,
    nonCompletedCells: mine.filter((x) => x.executionStatus !== 'completed').length,
    medianTrialsToDetection: median(nums((x) => x.trialsToDetection)),
    medianMsToDetection: median(nums((x) => x.msToDetection)),
    medianMinimizedLength: median(nums((x) => x.minimized?.length)),
    replayReproducedOfDetected: { reproduced: detected.filter((x) => x.minimized?.replay === 'reproduced').length, detected: detected.length },
    ruleSwitches: c.kind !== 'banrye' ? mine.filter((x) => x.ruleSwitched === true).length : null,
    reliability: {
      detected: detected.length,
      withCounterexample: detected.filter((x) => x.audit !== null).length,
      deterministic: detected.filter((x) => x.audit?.deterministic === true).length,
      reproducesExpected: detected.filter((x) => x.audit?.reproducesExpected === true).length,
      keepsOriginalRule: detected.filter((x) => x.audit?.keepsOriginalRule === true).length,
      withUnexecutedTail: detected.filter((x) => (x.audit?.unexecutedTail ?? 0) > 0).length,
      onlyExpectedRules: detected.filter((x) => x.audit?.onlyExpectedRules === true).length,
      cleanOnControls: detected.filter((x) => x.audit?.cleanOnControls === true).length,
      oneMinimal: detected.filter((x) => x.audit?.oneMinimal === true).length,
      oneMinimalExecutedPrefix: detected.filter((x) => x.audit?.oneMinimalExecutedPrefix === true).length,
    },
    perDefect,
    modelCost,
  };
}

function pair(reference: string, other: string, cells: readonly BenchmarkCell[]): PairedComparison {
  const key = (x: BenchmarkCell) => `${x.target}#${x.seed}`;
  const ref = new Map(cells.filter((x) => x.comparator === reference && x.role === 'defect').map((x) => [key(x), x.detected]));
  let both = 0;
  let referenceOnly = 0;
  let otherOnly = 0;
  let neither = 0;
  for (const x of cells.filter((c) => c.comparator === other && c.role === 'defect')) {
    const r = ref.get(key(x));
    if (r === undefined) continue;
    if (r && x.detected) both++;
    else if (r) referenceOnly++;
    else if (x.detected) otherOnly++;
    else neither++;
  }
  return { reference, other, pairs: both + referenceOnly + otherOnly + neither, both, referenceOnly, otherOnly, neither, exactSignTestP: exactSignTest(referenceOnly, otherOnly) };
}

const pct = (v: number) => `${(v * 100).toFixed(1)}%`;
const fmt = (v: number | null, digits = 0) => (v === null ? '—' : v.toFixed(digits));

export function renderBenchmarkReport(
  manifest: { benchmarkId: string; evaluation: { kind: string; note: string }; startedAt: string; durationMs: number; suite: { id: string; version: string; hash: string }; spec: { id: string; version: string; hash: string }; engine: { version: string; codeHash: string | null }; seeds: readonly number[]; budget: Omit<Budget, 'seed'>; exitCode: number; scenarioPack?: { path: string; id: string; hash: string; scenarios: number } | null },
  results: BenchmarkResults,
  comparators: readonly ComparatorDefinition[],
): string {
  const L: string[] = [];
  L.push(`# BANRYE benchmark ${manifest.benchmarkId}`, '');
  if (manifest.evaluation.kind.startsWith('held-out, sealed, non-independent author')) {
    L.push(`> **${manifest.evaluation.kind}.** ${manifest.evaluation.note} The defects were written separately from the engine but not by an independent party; the specification, oracles, scenarios and generators are the engine author's. Defects are synthetic and in-process; results describe this suite and these bounds only, and "not detected" is never "no defect".`, '');
  } else if (manifest.evaluation.kind.startsWith('held-out, sealed')) {
    L.push(`> **${manifest.evaluation.kind}.** ${manifest.evaluation.note} Only the defects were written independently; the specification, oracles, scenarios and generators are the engine author's. Defects are synthetic and in-process; results describe this suite and these bounds only, and "not detected" is never "no defect".`, '');
  } else {
    L.push(`> **Exploratory, public-suite, non-blind evaluation** (${manifest.evaluation.kind}). The specification, oracles, targeted scenarios, generator and the defects were not independently authored. Defects are synthetic and in-process. Results describe this suite and these bounds only; they are not evidence of performance on unseen defects or real systems, and "not detected" is never "no defect".`, '');
  }
  L.push('## Setup', '');
  L.push(`- suite: ${manifest.suite.id}@${manifest.suite.version} (${manifest.suite.hash})`);
  L.push(`- spec: ${manifest.spec.id}@${manifest.spec.version} (${manifest.spec.hash})`);
  L.push(`- engine: banrye ${manifest.engine.version} (${manifest.engine.codeHash ?? 'code hash unavailable'})`);
  L.push(`- seeds: ${manifest.seeds.length} (${manifest.seeds.join(', ')})`);
  L.push(`- budget per cell: ${manifest.budget.maxTrials} trials, ≤${manifest.budget.maxSteps} steps, ${manifest.budget.maxDurationMs} ms, ${manifest.budget.maxShrinkAttempts} shrink attempts`);
  L.push(`- started ${manifest.startedAt}, duration ${(manifest.durationMs / 1000).toFixed(1)} s; exit code ${manifest.exitCode}`, '');
  L.push('| comparator | description |', '|---|---|');
  for (const c of comparators) L.push(`| ${c.id} | ${c.description}${c.seedIndependent ? ' (seed-independent: run once, reused per seed)' : ''} |`);
  if (manifest.scenarioPack) L.push('', `Scenario pack (A-pack, C-pack): ${manifest.scenarioPack.id} (${manifest.scenarioPack.hash}), ${manifest.scenarioPack.scenarios} scenario(s) from ${manifest.scenarioPack.path}. Scenarios are search input; the oracles judge every step.`);
  L.push('', 'Not run: D (LLM agent with tools) and E (LLM agent + BANRYE) — blocked: no model access or budget approval in scope.', '');

  L.push('## Suite validity', '');
  const invalid = results.witnessChecks.filter((w) => !w.valid);
  L.push(`${results.witnessChecks.length - invalid.length}/${results.witnessChecks.length} witnesses valid (violate the primary rule, only expected rules, nothing on the control).`);
  for (const w of invalid) L.push(`- INVALID ${w.target}: ${w.problem}`);
  if (results.validityProblems.length > 0) {
    L.push('', '**Validity problems:**');
    for (const p of results.validityProblems) L.push(`- ${p}`);
  } else L.push('', 'No false positives on the control and no violations of undeclared rules in any cell.');
  L.push('');

  L.push('## Detection (defect × seed cells)', '');
  L.push('| comparator | detected cells | rate | 95% CI (Wilson) | defects detected (any seed) | defects detected (all seeds) | control FP cells | median trials to detection | median ms to detection | median minimized length | replay reproduced |');
  L.push('|---|---|---|---|---|---|---|---|---|---|---|');
  const nDefects = results.aggregates[0]?.perDefect.length ?? 0;
  for (const a of results.aggregates) {
    L.push(
      `| ${a.comparator} | ${a.detectedCells}/${a.defectCells} | ${pct(a.detectionRate)} | ${pct(a.ci95.low)}–${pct(a.ci95.high)} | ${a.defectsDetectedAnySeed}/${nDefects} | ${a.defectsDetectedAllSeeds}/${nDefects} | ${a.controlFalsePositiveCells}/${a.controlCells} | ${fmt(a.medianTrialsToDetection, 1)} | ${fmt(a.medianMsToDetection)} | ${fmt(a.medianMinimizedLength, 1)} | ${a.replayReproducedOfDetected.reproduced}/${a.replayReproducedOfDetected.detected} |`,
    );
  }
  L.push('', 'CI note: cells of different defects are not identically distributed; the pooled interval is descriptive only. Per-defect intervals below are over seeds.', '');

  L.push('## Per defect (detected seeds / seeds)', '');
  L.push(`| defect | ${results.aggregates.map((a) => a.comparator).join(' | ')} |`);
  L.push(`|---|${results.aggregates.map(() => '---').join('|')}|`);
  for (const [i, d] of (results.aggregates[0]?.perDefect ?? []).entries()) {
    L.push(`| ${d.target.replace('fixture:rewards:', '')} | ${results.aggregates.map((a) => { const p = a.perDefect[i]!; return `${p.detected}/${p.seeds}`; }).join(' | ')} |`);
  }
  L.push('');

  if (results.paired.length > 0) {
    L.push('## Paired comparisons (same defect, same seed)', '');
    L.push('| reference | other | pairs | both | reference only | other only | neither | exact sign test p (two-sided) |', '|---|---|---|---|---|---|---|---|');
    for (const p of results.paired) L.push(`| ${p.reference} | ${p.other} | ${p.pairs} | ${p.both} | ${p.referenceOnly} | ${p.otherOnly} | ${p.neither} | ${p.exactSignTestP < 0.0001 ? p.exactSignTestP.toExponential(2) : p.exactSignTestP.toFixed(4)} |`);
    L.push('', 'Pairs are not independent (13 defects × seeds share the generator and the suite); p-values are descriptive, uncorrected for multiple comparisons, and say nothing about defects outside this suite.');
    L.push('Structural relations (not findings): C runs A\'s targeted scenarios as its first trials, so C detects everything A detects; C-no-shrink detects exactly what C detects; C\'s seeded trials are the first (maxTrials − targeted) trials of C-seeded-only\'s stream. C-seeded-only vs B-fastcheck compares search policy without targeted scenarios. C-model-only vs B2-fc-model runs the same model commands through BANRYE (lazily sampled, same-rule shrinking, BANRYE replay) instead of fast-check\'s runner and shrinker; with the same seed the sampled command stream has so far matched fc.check\'s run for run (an observation about fast-check 4, not an API guarantee), so their detections are expected to coincide and the pair isolates shrinking and verdict reliability. C-model-only vs C-seeded-only compares the two BANRYE explorers.', '');
  }

  L.push('## Model cost', '');
  L.push('| comparator | model calls | input tokens | output tokens | token source | cost (USD) | one-time model wall time (ms) | basis |', '|---|---|---|---|---|---|---|---|');
  for (const a of results.aggregates) {
    const m = a.modelCost;
    L.push(`| ${a.comparator} | ${m.calls} | ${m.inputTokens} | ${m.outputTokens} | ${m.usageSource} | ${m.costUsd.toFixed(4)} | ${m.oneTimeMs} | ${m.basis} |`);
  }
  for (const line of results.aggregates.find((a) => a.modelCost.proposals.length > 0)?.modelCost.proposals ?? []) {
    L.push(`- proposal ${line.proposalId}: ${line.provider} (${line.model}, egress ${line.egress}), ${line.inputTokens} in / ${line.outputTokens} out (${line.usageSource}), ${line.costUsd.toFixed(4)} USD, ${line.durationMs} ms; record ${line.recordHash}`);
  }
  L.push('', 'Token budgets are not equated across comparators (handoff 06): deterministic comparators use zero model tokens but not zero compute, whose cost is the per-cell wall time above. A pack\'s model calls are spent once, before the benchmark, and are not included in any cell\'s wall time. "estimated" tokens are the engine\'s 4-characters-per-token estimate, not provider-reported usage. A mock provider costs 0 USD by construction.', '');

  L.push('## Verdict reliability (benchmark-side audit of every reported counterexample)', '');
  L.push('Each detected cell\'s reported (minimized) counterexample is re-run by the benchmark with the same harness and oracles for every comparator: twice on the defect in fresh sessions, its original (unshrunk) trace once, once on each control, and once per single-action deletion. Counts are over detected cells.', '');
  L.push('| comparator | detected | counterexample reported | deterministic replay | reproduces an expected rule | keeps original rule | only expected rules | clean on control | 1-minimal | has unexecuted tail | 1-minimal without the tail |');
  L.push('|---|---|---|---|---|---|---|---|---|---|---|');
  for (const a of results.aggregates) {
    const r = a.reliability;
    L.push(`| ${a.comparator} | ${r.detected} | ${r.withCounterexample} | ${r.deterministic} | ${r.reproducesExpected} | ${r.keepsOriginalRule} | ${r.onlyExpectedRules} | ${r.cleanOnControls} | ${r.oneMinimal} | ${r.withUnexecutedTail} | ${r.oneMinimalExecutedPrefix} |`);
  }
  L.push('', '"keeps original rule" = the counterexample still violates a rule that its own original (unshrunk) trace violates on replay (no rule switch during shrinking). "has unexecuted tail" = the counterexample contains actions after the step where the trial stopped, which never run; "1-minimal without the tail" applies the trivial truncation first, so shrinkers are not penalised for it. "1-minimal" = deleting any single action no longer violates the counterexample\'s expected rules; it is not global minimality. A counterexample that violates a rule on a control, or replays non-deterministically, is a validity problem.', '');

  L.push('## Reading these results', '');
  L.push('- A comparator that misses a defect within these bounds has not shown the defect absent; a detection shows one concrete, replayable violation.');
  L.push('- C-no-shrink has the same detections as C by construction (shrinking happens after detection); it is included for minimized length and time.');
  L.push('- Targeted scenarios were written from the specification before the M2 defects existed, but by the same author who later wrote the defects (see suite provenance). Differences driven by A\'s scenarios carry that bias.');
  L.push('- Wall-clock times depend on the machine and load; trial counts are deterministic.');
  if (manifest.scenarioPack) L.push('- A-pack and C-pack depend on who made the pack and what they knew: a pack made with knowledge of the suite\'s defects is not evidence of detection ability. See the pack\'s provenance (proposal records above, or the pack\'s source fields).');
  return `${L.join('\n')}\n`;
}
