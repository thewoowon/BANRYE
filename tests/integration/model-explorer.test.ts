import { describe, expect, it } from 'vitest';
import { readFile } from 'node:fs/promises';
import { main } from '../../src/cli/main.js';
import { runVerification } from '../../src/application/verify.js';
import { runBenchmark } from '../../src/application/benchmark.js';
import { replayFinding } from '../../src/application/replay.js';
import { parseSuite } from '../../src/benchmark/suite.js';
import { canonicalHash } from '../../src/core/canonical-json.js';
import { rewardsDomain } from '../../src/domains/rewards/index.js';
import { DOMAINS } from '../../src/application/domains.js';
import { modelExplorer } from '../../src/strategies/model.js';
import { resolveRuleAuthority } from '../../src/oracle/registry.js';
import { resolveTarget } from '../../src/targets/registry.js';
import { budget, loadedSpec, tempOut } from '../helpers/fixtures.js';
import suiteJson from '../../benchmarks/suites/public.json' with { type: 'json' };

const initial = rewardsDomain.initialState();
async function explore(seed: number, count: number, n: number, ref = 'fixture:rewards') {
  const explorer = modelExplorer(rewardsDomain, initial, seed, count, 12);
  const harness = { adapter: resolveTarget(ref).createAdapter(), domain: rewardsDomain, rules: resolveRuleAuthority(loadedSpec().pack.rules, rewardsDomain.oracles).authoritative, initial, deadline: Date.now() + 20_000 };
  const out = [];
  for (let i = 0; i < n; i++) out.push(await explorer.next(harness));
  return out;
}

describe('model explorer (replaceable explorer behind the same harness and evidence)', () => {
  it('is deterministic per seed, and trial i does not depend on the requested count (lazy batches)', async () => {
    const a = await explore(7, 70, 70);
    const b = await explore(7, 200, 70);
    expect(a.map((t) => t.actions)).toEqual(b.map((t) => t.actions));
    expect(a.map((t) => t.record.status)).toEqual(b.map((t) => t.record.status));
    expect((await explore(8, 70, 5)).map((t) => t.actions)).not.toEqual(a.slice(0, 5).map((t) => t.actions));
    expect(a.some((t) => t.actions.length > 1)).toBe(true);
    // The second batch (trials 64..) continues the stream; it does not repeat the first batch.
    expect(a.slice(64, 70).map((t) => t.actions)).not.toEqual(a.slice(0, 6).map((t) => t.actions));
  });

  it('records the executed actions: replaying them gives the same trial', async () => {
    const [t] = await explore(3, 10, 1, 'fixture:rewards:duplicate-credit');
    const { runTrial } = await import('../../src/harness/trial-runner.js');
    const replay = await runTrial({ adapter: resolveTarget('fixture:rewards:duplicate-credit').createAdapter(), domain: rewardsDomain, rules: resolveRuleAuthority(loadedSpec().pack.rules, rewardsDomain.oracles).authoritative, initial, actions: t!.actions, deadline: Date.now() + 20_000 });
    expect(canonicalHash(replay)).toBe(canonicalHash(t!.record));
  });

  it('verify --explorer model: findings are shrunk on the same rule, replay in a fresh session, and record the explorer', async () => {
    const out = await tempOut();
    const outcome = await runVerification({
      spec: loadedSpec(), domain: rewardsDomain, target: resolveTarget('fixture:rewards:replay-after-conflict'), budget: budget({ seed: 1, maxTrials: 100 }),
      strategies: { targeted: false, seeded: true }, explorer: 'model', stopOnFirstViolation: false, outputRoot: out,
    });
    expect(outcome.exitCode).toBe(1);
    expect(outcome.manifest.strategies.generator).toMatchObject({ explorer: 'model', retryWeight: 'n/a (model explorer)' });
    expect(outcome.report.scope.statement).toMatch(/via the model explorer/);
    const f = outcome.findings[0]!;
    expect(f.origin).toMatchObject({ kind: 'seeded', generator: { explorer: 'model' } });
    expect(f.replay.state).toBe('reproduced');
    const replay = await replayFinding({ findingPath: outcome.findingPaths[0]!, outputRoot: out, domains: DOMAINS, resolveTarget });
    expect(replay.exitCode).toBe(1);
    expect(replay.record.result.state).toBe('reproduced');
  });

  it('on the correct fixture the model explorer observes no violation', async () => {
    const outcome = await runVerification({
      spec: loadedSpec(), domain: rewardsDomain, target: resolveTarget('fixture:rewards'), budget: budget({ seed: 5, maxTrials: 60 }),
      strategies: { targeted: true, seeded: true }, explorer: 'model', stopOnFirstViolation: false, outputRoot: '', persist: false,
    });
    expect(outcome.findings).toEqual([]);
    expect(outcome.report.trials.executed).toMatchObject({ seeded: 60 - outcome.report.trials.executed.targeted });
  });

  it('refuses a domain without model commands and sequence-only options', async () => {
    const { modelCommands: _m, ...noModel } = rewardsDomain;
    const base = { spec: loadedSpec(), target: resolveTarget('fixture:rewards'), budget: budget(), strategies: { targeted: false, seeded: true }, stopOnFirstViolation: false, outputRoot: '', persist: false } as const;
    await expect(runVerification({ ...base, domain: noModel, explorer: 'model' })).rejects.toThrow(/no model commands/);
    await expect(runVerification({ ...base, domain: rewardsDomain, explorer: 'model', seededOptions: { retryWeight: 0 } })).rejects.toThrow(/sequence explorer only/);
  });

  it('CLI: --explorer is validated', async () => {
    let stderr = '';
    const code = await main(['verify', '--target', 'fixture:rewards', '--spec', 'fixtures/rewards/spec.json', '--explorer', 'magic'], { stdout: () => undefined, stderr: (t) => (stderr += t), cwd: process.cwd() });
    expect(code).toBe(3);
    expect(stderr).toMatch(/--explorer must be sequence, model or guided/);
  });

  it('benchmark: C-model comparators run through the same audit and are paired with B2 and C-seeded-only', async () => {
    const raw = { ...JSON.parse(JSON.stringify(suiteJson)), defects: suiteJson.defects.filter((d) => d.target === 'fixture:rewards:replay-after-conflict') };
    const outcome = await runBenchmark({
      suite: parseSuite(raw), suiteHash: canonicalHash(raw), suitePath: '(test)', spec: loadedSpec(), domain: rewardsDomain, seeds: [1, 2],
      budget: { maxTrials: 40, maxSteps: 12, maxDurationMs: 20_000, maxShrinkAttempts: 100 },
      comparators: ['B2-fc-model', 'C-seeded-only', 'C-model', 'C-model-only'], outputRoot: await tempOut(),
    });
    expect(outcome.exitCode).toBe(0);
    expect(outcome.results.paired.map((p) => `${p.reference}>${p.other}`)).toEqual(['C-seeded-only>B2-fc-model', 'C-model-only>B2-fc-model', 'C-model-only>C-seeded-only']);
    for (const c of outcome.results.cells.filter((x) => x.comparator.startsWith('C-model') && x.detected)) {
      expect(c.audit).toMatchObject({ deterministic: true, keepsOriginalRule: true, cleanOnControls: true, oneMinimal: true });
    }
    const report = await readFile(`${outcome.dir}/report.md`, 'utf8');
    expect(report).toMatch(/C-model-only vs B2-fc-model runs the same model commands/);
    // Same seed, same commands: BANRYE's sampled stream matched fc.check's run for run (observation, see report note).
    const pairB2 = outcome.results.paired.find((p) => p.reference === 'C-model-only' && p.other === 'B2-fc-model')!;
    expect(pairB2.referenceOnly + pairB2.otherOnly).toBe(0);
  });
});
