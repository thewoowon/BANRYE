import { beforeAll, describe, expect, it } from 'vitest';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { canonicalHash } from '../../src/core/canonical-json.js';
import { DOMAINS } from '../../src/application/domains.js';
import { findPackageRoot } from '../../src/application/environment.js';
import { DEFAULT_ASSIST_BUDGET, proposeRules, resolveProvider } from '../../src/application/propose.js';
import { adoptScenarios } from '../../src/application/spec-review.js';
import { loadPackModelCost, runBenchmark } from '../../src/application/benchmark.js';
import { NO_MODEL_COST, packModelCost, packProposalIds, type ProposalCost } from '../../src/benchmark/model-cost.js';
import { parseSuite } from '../../src/benchmark/suite.js';
import { rewardsDomain } from '../../src/domains/rewards/index.js';
import { loadScenarioPack, type LoadedScenarioPack } from '../../src/specification/scenario-pack.js';
import { main } from '../../src/cli/main.js';
import { loadedSpec, tempOut } from '../helpers/fixtures.js';
import pilot3 from '../../heldout/rewards-heldout-llm-pilot3.json' with { type: 'json' };

const ROOT = findPackageRoot();
const SPEC = join(ROOT, 'fixtures/rewards/spec.json');
const HARD = 'fixture:rewards:heldout-p3-cancel-declined-retry';
const budget = { maxTrials: 40, maxSteps: 12, maxDurationMs: 20_000, maxShrinkAttempts: 100 };

/** Pilot #3 reduced to the one defect the example pack targets; run here as an ordinary (unsealed) suite. */
const rawSuite = { ...JSON.parse(JSON.stringify(pilot3)), defects: pilot3.defects.filter((d) => d.target === HARD) };
const suite = parseSuite(rawSuite);
const suiteHash = canonicalHash(rawSuite);

let out = '';
let proposalId = '';
let proposalRecord: { usage: { inputTokens: number; outputTokens: number }; call: { durationMs: number } };
let pack: LoadedScenarioPack;

beforeAll(async () => {
  out = await tempOut();
  const p = await resolveProvider('mock:examples/assist/mock-scenarios.json', ROOT, ROOT);
  const proposed = await proposeRules({ root: ROOT, specPath: SPEC, documentPaths: [], provider: p.provider, providerRef: p.recordedRef, domains: DOMAINS, outputRoot: out, budget: DEFAULT_ASSIST_BUDGET, kind: 'scenarios' });
  proposalId = proposed.record.proposalId;
  proposalRecord = JSON.parse(await readFile(join(proposed.proposalDir, 'proposal.json'), 'utf8')) as typeof proposalRecord;
  await adoptScenarios({ root: ROOT, proposalDir: proposed.proposalDir, specPath: SPEC, outPath: join(out, 'pack.json'), domains: DOMAINS });
  pack = await loadScenarioPack(join(out, 'pack.json'), rewardsDomain, loadedSpec().pack);
});

const record = (over: Partial<ProposalCost> = {}): ProposalCost => ({
  schemaVersion: 'banrye.proposal/v1',
  proposalId: 'p1',
  kind: 'scenarios',
  provider: { ref: 'mock:x', kind: 'mock', model: 'm', egress: 'none' },
  call: { status: 'completed', durationMs: 7 },
  usage: { inputTokens: 100, outputTokens: 20, source: 'reported' },
  costUsd: 0.5,
  ...over,
});

describe('model cost of a comparator (ADR-0024)', () => {
  it('a pack costs the proposals its inferred scenarios name; human scenarios cost nothing; unknown cost is refused', () => {
    const human = { id: 'H', source: { kind: 'human', ref: 'docs/x.md' } };
    const inferred = (id: string, ref: string) => ({ id, source: { kind: 'inferred', ref } });
    expect(packProposalIds([human, inferred('A', 'proposal:p2#A'), inferred('B', 'proposal:p1#B'), inferred('C', 'proposal:p2#C')])).toEqual({ ids: ['p1', 'p2'], human: 1 });
    expect(() => packProposalIds([inferred('X', 'a model said so')])).toThrow(/inferred but names no proposal .* model cost is unknown/);

    const two = packModelCost([{ hash: 'h1', record: record() }, { hash: 'h2', record: record({ proposalId: 'p2', usage: { inputTokens: 1, outputTokens: 2, source: 'estimated' }, costUsd: 0.25 }) }], 1);
    expect(two).toMatchObject({ calls: 2, inputTokens: 101, outputTokens: 22, usageSource: 'mixed', costUsd: 0.75, oneTimeMs: 14 });
    expect(two.basis).toMatch(/one-time: 2 model call\(s\).*1 human-written/);
    expect(packModelCost([], 3)).toMatchObject({ calls: 0, costUsd: 0, usageSource: 'none', basis: expect.stringMatching(/3 human-written scenario\(s\): no model calls/) as unknown });
    expect(() => packModelCost([{ hash: 'h', record: record({ kind: 'rules' }) }], 0)).toThrow(/proposes rules, not scenarios/);
    expect(() => packModelCost([{ hash: 'h', record: record({ kind: undefined }) }], 0)).toThrow(/proposes rules, not scenarios/); // absent kind = rules (ADR-0022)
    expect(() => packModelCost([{ hash: 'h', record: record({ usage: null, costUsd: null }) }], 0)).toThrow(/records no usage or cost/);
    expect(NO_MODEL_COST).toMatchObject({ calls: 0, inputTokens: 0, outputTokens: 0, costUsd: 0, basis: expect.stringMatching(/zero model tokens; compute cost is the wall time/) as unknown });
  });

  it('reads the pack\'s proposal records; a missing or mismatched record is refused, not reported as zero', async () => {
    const cost = await loadPackModelCost(pack, join(out, 'proposals'));
    expect(cost).toMatchObject({ calls: 1, inputTokens: proposalRecord.usage.inputTokens, outputTokens: proposalRecord.usage.outputTokens, usageSource: 'estimated', costUsd: 0, oneTimeMs: proposalRecord.call.durationMs });
    expect(cost.proposals[0]).toMatchObject({ proposalId, provider: 'mock:examples/assist/mock-scenarios.json', model: 'mock-scenario-proposer', egress: 'none' });
    expect(cost.proposals[0]!.recordHash).toBe(canonicalHash(JSON.parse(await readFile(join(out, 'proposals', proposalId, 'proposal.json'), 'utf8'))));

    const empty = await tempOut();
    await expect(loadPackModelCost(pack, empty)).rejects.toThrow(/comes from proposal .* cannot be read: its model cost is unknown/);
    await mkdir(join(empty, proposalId));
    await writeFile(join(empty, proposalId, 'proposal.json'), JSON.stringify({ ...record(), proposalId: 'someone-else' }));
    await expect(loadPackModelCost(pack, empty)).rejects.toThrow(/is not the banrye.proposal\/v1 record of proposal/);
  });

  it('benchmark: A-pack and C-pack carry the pack\'s model cost; deterministic comparators report zero model tokens', async () => {
    const modelCost = await loadPackModelCost(pack, join(out, 'proposals'));
    const outcome = await runBenchmark({
      suite, suiteHash, suitePath: '(test)', spec: loadedSpec(), domain: rewardsDomain, seeds: [1, 2], budget,
      comparators: ['A-targeted', 'A-pack', 'C-banrye', 'C-pack'], outputRoot: await tempOut(), scenarioPack: { pack, modelCost },
    });
    expect(outcome.exitCode).toBe(0);
    const agg = Object.fromEntries(outcome.results.aggregates.map((a) => [a.comparator, a]));
    expect(agg['A-targeted']!.detectedCells).toBe(0);
    expect(agg['A-pack']!.detectedCells).toBe(2);
    expect(agg['C-pack']!.detectedCells).toBe(2);
    expect(agg['A-targeted']!.modelCost).toEqual(NO_MODEL_COST);
    expect(agg['C-banrye']!.modelCost).toEqual(NO_MODEL_COST);
    expect(agg['A-pack']!.modelCost).toEqual(modelCost);
    expect(agg['C-pack']!.modelCost).toEqual(modelCost);
    expect(outcome.results.paired.map((p) => `${p.reference}/${p.other}`)).toEqual(expect.arrayContaining(['C-banrye/C-pack', 'A-pack/A-targeted']));
    expect(outcome.results.cells.filter((c) => c.comparator === 'A-pack').map((c) => c.reusedFromSeed)).toEqual([null, 1, null, 1]); // control and defect: seed 2 reuses seed 1 (seed-independent)

    const manifest = JSON.parse(await readFile(join(outcome.dir, 'manifest.json'), 'utf8')) as { scenarioPack: unknown; notRun: string[] };
    expect(manifest.scenarioPack).toEqual({ path: expect.stringMatching(/pack\.json$/) as unknown, id: pack.id, hash: pack.hash, scenarios: 2, proposals: [{ proposalId, recordHash: modelCost.proposals[0]!.recordHash }] });
    const report = await readFile(join(outcome.dir, 'report.md'), 'utf8');
    expect(report).toMatch(/## Model cost/);
    expect(report).toMatch(/\| A-pack \| 1 \| \d+ \| \d+ \| estimated \| 0\.0000 \|/);
    expect(report).toMatch(/\| A-targeted \| 0 \| 0 \| 0 \| none \| 0\.0000 \| 0 \| deterministic/);
    expect(report).toMatch(/made with knowledge of the suite's defects is not evidence of detection ability/);
  });

  it('pack comparators need a pack; a pack is refused in a held-out run', async () => {
    const req = { suite, suiteHash, suitePath: '(test)', spec: loadedSpec(), domain: rewardsDomain, seeds: [1], budget, outputRoot: await tempOut() };
    await expect(runBenchmark({ ...req, comparators: ['A-pack'] })).rejects.toThrow(/comparator A-pack needs a scenario pack/);
    const heldout = { sealHash: 'sha256:x', freezeCodeHash: 'sha256:y', checks: [], dryRun: false, authorIndependent: false };
    await expect(runBenchmark({ ...req, comparators: ['C-pack'], scenarioPack: { pack, modelCost: NO_MODEL_COST }, heldout })).rejects.toThrow(/held-out runs with --scenarios are refused/);
  });

  it('CLI: benchmark --scenarios prints the model cost per comparator', async () => {
    const dir = await tempOut();
    const suitePath = join(dir, 'suite.json');
    await writeFile(suitePath, JSON.stringify(rawSuite));
    const cli = async (args: string[]) => {
      let stdout = '';
      const code = await main(args, { stdout: (t) => (stdout += t), stderr: () => undefined, cwd: ROOT });
      return { code, stdout };
    };
    const base = ['benchmark', '--suite', suitePath, '--seeds', '1', '--trials', '40', '--out', dir];
    const text = await cli([...base, '--comparators', 'A-targeted,A-pack', '--scenarios', join(out, 'pack.json'), '--proposals', join(out, 'proposals')]);
    expect(text.code).toBe(0);
    expect(text.stdout).toMatch(/A-targeted .*no model calls/);
    expect(text.stdout).toMatch(/A-pack .*detected +1\/1 cells.*model 1 call\(s\), \d+ in \/ \d+ out \(estimated\), 0\.0000 USD one-time/);
    expect((await cli([...base, '--comparators', 'A-pack', '--scenarios', join(out, 'pack.json')])).code).toBe(3); // records not under <out>/proposals
    expect((await cli([...base, '--proposals', join(out, 'proposals')])).code).toBe(3);
  });
});
