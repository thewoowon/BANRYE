import { describe, expect, it } from 'vitest';
import { rewardsDomain } from '../../src/domains/rewards/index.js';
import { runVerification } from '../../src/application/verify.js';
import { resolveTarget } from '../../src/targets/registry.js';
import { budget, loadedSpec, tempOut } from '../helpers/fixtures.js';

const ALL_RULES = ['INV-001', 'INV-002', 'INV-003', 'INV-004', 'INV-005', 'INV-006', 'INV-007', 'INV-008'];

async function verify(ref: string, opts: { seed?: number; trials?: number; targeted?: boolean; seeded?: boolean } = {}) {
  return runVerification({
    spec: loadedSpec(),
    domain: rewardsDomain,
    target: resolveTarget(ref),
    budget: budget({ seed: opts.seed ?? 42, maxTrials: opts.trials ?? 60 }),
    strategies: { targeted: opts.targeted ?? true, seeded: opts.seeded ?? true },
    stopOnFirstViolation: false,
    outputRoot: await tempOut(),
  });
}

describe('correct fixture (G04)', () => {
  for (const seed of [1, 42, 1337]) {
    it(`seed ${seed}: no observed violation, every rule exercised, exit 0`, async () => {
      const outcome = await verify('fixture:rewards', { seed, trials: 120 });
      expect(outcome.report.executionStatus).toBe('completed');
      expect(outcome.findings).toHaveLength(0);
      for (const r of outcome.report.rules) {
        expect(r.status, r.ruleId).toBe('no_violation_observed');
        expect(r.exercisedChecks, r.ruleId).toBeGreaterThan(0);
        expect(r.counts.violated).toBe(0);
        expect(r.counts.inconclusive).toBe(0);
      }
      expect(outcome.report.rules.map((r) => r.ruleId)).toEqual(ALL_RULES);
      expect(outcome.report.outcome).toBe('no_violation_observed_in_scope');
      expect(outcome.exitCode).toBe(0);
    });
  }

  it('targeted scenarios alone exercise every rule on the correct fixture', async () => {
    const outcome = await verify('fixture:rewards', { seeded: false });
    for (const r of outcome.report.rules) expect(r.byStrategy.targeted.satisfied, r.ruleId).toBeGreaterThan(0);
    expect(outcome.exitCode).toBe(0);
  });
});

/**
 * `rule` is the defect's primary rule (the first finding). `rules` is the exact set of
 * rules the defect violates under the contract-v2 spec: duplicate-credit ignores the
 * earn idempotency key entirely, so it also accepts a conflicting payload (INV-003,
 * added in v2; observed by T10).
 */
const VARIANTS = [
  { ref: 'fixture:rewards:duplicate-credit', rule: 'INV-002', rules: ['INV-002', 'INV-003'] },
  { ref: 'fixture:rewards:repeat-consumption', rule: 'INV-004', rules: ['INV-004'] },
  { ref: 'fixture:rewards:insufficient-debit', rule: 'INV-005', rules: ['INV-005'] },
  { ref: 'fixture:rewards:rejected-mutation', rule: 'INV-008', rules: ['INV-008'] },
];

describe('seeded defects detected by targeted traces (G05, G07, G08)', () => {
  for (const { ref, rule, rules } of VARIANTS) {
    it(`${ref} -> ${rules.join(' + ')}`, async () => {
      const outcome = await verify(ref, { seeded: false });
      const violated = outcome.report.rules.filter((r) => r.status === 'violation_observed').map((r) => r.ruleId);
      expect(violated).toEqual(rules); // exactly the expected rules, no collateral findings
      expect(outcome.exitCode).toBe(1);
      const finding = outcome.findings[0]!;
      expect(finding.rule.id).toBe(rule);
      expect(finding.origin.kind).toBe('targeted');
      // G07: shrinking keeps the same rule, records both traces
      expect(finding.minimized.verdict.kind).toBe('violated');
      expect(finding.minimized.steps.at(-1)!.verdicts[rule]).toMatchObject({ kind: 'violated' });
      expect(finding.minimized.actions.length).toBeLessThanOrEqual(finding.original.actions.length);
      expect(finding.shrink.status).toBe('locally_minimal');
      // G08: fresh replay reproduces
      expect(finding.replay).toMatchObject({ state: 'reproduced', freshSession: true, sameRuleViolated: true, sameStepIndex: true, observationsIdentical: true });
    });
  }

  it('duplicate-credit demo: two-call trace, expected one credit, actual two', async () => {
    const outcome = await verify('fixture:rewards:duplicate-credit', { seeded: false });
    const f = outcome.findings[0]!;
    expect(f.minimized.actions).toEqual([
      { kind: 'earn', input: { storeId: 's1', accountId: 'a1', amount: 100, requestKey: 'k1' } },
      { kind: 'earn', input: { storeId: 's1', accountId: 'a1', amount: 100, requestKey: 'k1' } },
    ]);
    expect(f.minimized.verdict.expected).toMatchObject({ committedEffectsForRequest: 1, balance: 400, newLedgerEntries: [] });
    expect(f.minimized.verdict.actual).toMatchObject({ committedEffectsForRequest: 2, balance: 500, newLedgerEntries: [{ amount: 100 }] });
  });
});

describe('seeded exploration evaluated separately (G05 supplementary, G06)', () => {
  for (const { ref, rule } of VARIANTS) {
    it(`${ref}: seeded-only run with seed 42 / 100 trials`, async () => {
      const outcome = await verify(ref, { targeted: false, trials: 100 });
      const r = outcome.report.rules.find((x) => x.ruleId === rule)!;
      // Recorded as an observation about this seed, not a guarantee of the strategy.
      expect(r.byStrategy.targeted.satisfied + r.byStrategy.targeted.violated).toBe(0);
      expect(r.byStrategy.seeded.violated).toBeGreaterThan(0);
      expect(outcome.findings[0]!.origin).toMatchObject({ kind: 'seeded', generator: { name: 'fast-check', seed: 42 } });
      // Shrinking a seeded trace keeps the same rule.
      expect(outcome.findings.every((f) => (f.minimized.steps.at(-1)!.verdicts[f.rule.id] as { kind: string }).kind === 'violated')).toBe(true);
    });
  }

  it('same seed and budget give identical trial outcomes (determinism)', async () => {
    const a = await verify('fixture:rewards:insufficient-debit', { seed: 7, trials: 50 });
    const b = await verify('fixture:rewards:insufficient-debit', { seed: 7, trials: 50 });
    const strip = (o: typeof a) => o.report.trials.list.map((t) => [t.trialId, t.status, t.stepsExecuted, t.violatedRules.join()]);
    expect(strip(a)).toEqual(strip(b));
    expect(a.findings[0]!.minimized.observationsHash).toBe(b.findings[0]!.minimized.observationsHash);
    expect(a.runId).not.toBe(b.runId);
  });
});
