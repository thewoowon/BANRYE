import { describe, expect, it } from 'vitest';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { rewardsDomain } from '../../src/domains/rewards/index.js';
import { runBenchmark } from '../../src/application/benchmark.js';
import { parseSuite } from '../../src/benchmark/suite.js';
import { canonicalHash } from '../../src/core/canonical-json.js';
import { loadedSpec, tempOut } from '../helpers/fixtures.js';
import suiteJson from '../../benchmarks/suites/public.json' with { type: 'json' };

const budget = { maxTrials: 40, maxSteps: 12, maxDurationMs: 20_000, maxShrinkAttempts: 100 };
function subset(targets: string[], controls = ['fixture:rewards']) {
  const raw = { ...JSON.parse(JSON.stringify(suiteJson)), controls, defects: suiteJson.defects.filter((d) => targets.includes(d.target)) };
  return { suite: parseSuite(raw), suiteHash: canonicalHash(raw) };
}

describe('benchmark runner', () => {
  it('runs every comparator, reuses seed-independent cells, and writes manifest/results/report', async () => {
    const { suite, suiteHash } = subset(['fixture:rewards:duplicate-credit', 'fixture:rewards:cancel-releases-tokens']);
    const out = await tempOut();
    const outcome = await runBenchmark({
      suite, suiteHash, suitePath: '(test)', spec: loadedSpec(), domain: rewardsDomain, seeds: [1, 2], budget,
      comparators: ['A-targeted', 'B-fastcheck', 'C-banrye', 'C-no-retry', 'C-seeded-only', 'C-no-shrink'], outputRoot: out,
    });
    expect(outcome.exitCode).toBe(0);
    const { results } = outcome;
    expect(results.witnessChecks.every((w) => w.valid)).toBe(true);
    expect(results.cells).toHaveLength(3 * 6 * 2);
    const a = results.cells.filter((c) => c.comparator === 'A-targeted' && c.target === 'fixture:rewards:duplicate-credit');
    expect(a.map((c) => c.reusedFromSeed)).toEqual([null, 1]);
    expect(a.map((c) => c.seed)).toEqual([1, 2]); // reused cells carry their own seed, so pairing stays per seed
    for (const comparator of ['A-targeted', 'B-fastcheck', 'C-banrye']) {
      const seeds = results.cells.filter((c) => c.comparator === comparator).map((c) => `${c.target}#${c.seed}`);
      expect(new Set(seeds).size, comparator).toBe(seeds.length);
    }
    // duplicate-credit is detected by every comparator here, with a replayed minimized trace.
    for (const c of results.cells.filter((x) => x.target === 'fixture:rewards:duplicate-credit')) {
      expect(c.detected, c.comparator).toBe(true);
      expect(c.unexpectedRules).toEqual([]);
      expect(c.minimized?.replay).toBe('reproduced');
    }
    // Controls: no violation in any comparator.
    expect(results.cells.filter((c) => c.role === 'control').every((c) => c.violatedRules.length === 0 && !c.detected)).toBe(true);
    // No-shrink keeps the original trace.
    for (const c of results.cells.filter((x) => x.comparator === 'C-no-shrink' && x.minimized)) expect(c.minimized!.length).toBe(c.minimized!.originalLength);
    expect(results.paired.map((p) => `${p.reference}>${p.other}`)).toEqual(['C-banrye>A-targeted', 'C-banrye>B-fastcheck', 'C-banrye>C-no-retry', 'C-banrye>C-seeded-only', 'C-banrye>C-no-shrink', 'C-seeded-only>B-fastcheck']);
    const cOverA = results.paired[0]!;
    expect(cOverA.otherOnly).toBe(0); // structural: A's scenarios are C's first trials
    for (const p of results.paired) expect(p.pairs).toBe(4);
    const noShrink = results.paired.find((p) => p.other === 'C-no-shrink' && p.reference === 'C-banrye')!;
    expect(noShrink.referenceOnly + noShrink.otherOnly).toBe(0); // identical detections by construction

    const manifest = JSON.parse(await readFile(join(outcome.dir, 'manifest.json'), 'utf8')) as Record<string, unknown>;
    expect(manifest).toMatchObject({ schemaVersion: 'banrye.benchmark/v1', seeds: [1, 2], evaluation: { kind: 'exploratory, public suite, not blind' } });
    const report = await readFile(join(outcome.dir, 'report.md'), 'utf8');
    expect(report).toMatch(/Exploratory, public-suite, non-blind evaluation/);
    expect(report).toMatch(/Not run: D \(LLM agent with tools\)/);
    // Verdict reliability: every detected cell's counterexample is audited by the benchmark, uniformly.
    expect(report).toMatch(/## Verdict reliability/);
    for (const agg of results.aggregates) {
      const r = agg.reliability;
      expect(r.detected, agg.comparator).toBe(agg.detectedCells);
      expect(r.withCounterexample, agg.comparator).toBe(r.detected);
      for (const k of ['deterministic', 'reproducesExpected', 'onlyExpectedRules', 'cleanOnControls'] as const) expect(r[k], `${agg.comparator} ${k}`).toBe(r.detected);
    }
    for (const c of results.cells.filter((x) => x.comparator === 'C-banrye' && x.detected)) {
      expect(c.audit).toMatchObject({ keepsOriginalRule: true, oneMinimal: true, unexecutedTail: 0 });
    }
    expect(results.cells.filter((c) => !c.detected).every((c) => c.audit === null)).toBe(true);
  });

  it('a defective control is reported as false positives and invalid witnesses (exit 1), never as detections', async () => {
    const { suite, suiteHash } = subset(['fixture:rewards:unrecorded-bonus'], ['fixture:rewards:insufficient-debit']);
    const outcome = await runBenchmark({
      suite, suiteHash, suitePath: '(test)', spec: loadedSpec(), domain: rewardsDomain, seeds: [1], budget,
      comparators: ['C-banrye'], outputRoot: await tempOut(),
    });
    expect(outcome.exitCode).toBe(1);
    const control = outcome.results.cells.find((c) => c.role === 'control')!;
    expect(control.violatedRules).toContain('INV-005');
    expect(control.detected).toBe(false);
    expect(outcome.results.validityProblems.some((p) => /false positive on control fixture:rewards:insufficient-debit/.test(p))).toBe(true);
    expect(outcome.results.aggregates[0]!.controlFalsePositiveCells).toBe(1);
  });

  it('a reported counterexample that also violates on a control is a validity problem (exit 1)', async () => {
    const { suite, suiteHash } = subset(['fixture:rewards:conflict-overwrite'], ['fixture:rewards', 'fixture:rewards:duplicate-credit']);
    const outcome = await runBenchmark({
      suite, suiteHash, suitePath: '(test)', spec: loadedSpec(), domain: rewardsDomain, seeds: [1], budget,
      comparators: ['A-targeted'], outputRoot: await tempOut(),
    });
    const cell = outcome.results.cells.find((c) => c.role === 'defect' && c.detected)!;
    expect(cell.audit?.cleanOnControls).toBe(false);
    expect(outcome.results.validityProblems.some((p) => /counterexample also violates .* on a control \(fixture:rewards:conflict-overwrite, A-targeted, seed 1\)/.test(p))).toBe(true);
    expect(outcome.exitCode).toBe(1);
    expect(outcome.results.aggregates[0]!.reliability.cleanOnControls).toBe(0);
  });

  it('a witness that does not violate its primary rule invalidates the suite (exit 1)', async () => {
    const raw = JSON.parse(JSON.stringify(suiteJson));
    raw.defects = [{ ...raw.defects[0], witness: [{ kind: 'query', input: { storeId: 's1', accountId: 'a1' } }] }];
    const outcome = await runBenchmark({
      suite: parseSuite(raw), suiteHash: canonicalHash(raw), suitePath: '(test)', spec: loadedSpec(), domain: rewardsDomain, seeds: [1], budget,
      comparators: ['A-targeted'], outputRoot: await tempOut(),
    });
    expect(outcome.exitCode).toBe(1);
    expect(outcome.results.witnessChecks[0]).toMatchObject({ valid: false, problem: expect.stringMatching(/does not violate primary rule INV-002/) });
  });

  it('rejects unknown comparators and empty seed lists', async () => {
    const { suite, suiteHash } = subset(['fixture:rewards:duplicate-credit']);
    const req = { suite, suiteHash, suitePath: '(test)', spec: loadedSpec(), domain: rewardsDomain, budget, outputRoot: await tempOut() };
    await expect(runBenchmark({ ...req, seeds: [1], comparators: ['Z'] })).rejects.toThrow(/unknown comparator Z/);
    await expect(runBenchmark({ ...req, seeds: [], comparators: ['C-banrye'] })).rejects.toThrow(/at least one seed/);
  });
});
