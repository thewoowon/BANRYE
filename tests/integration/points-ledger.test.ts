import { describe, expect, it } from 'vitest';
import { DOMAINS } from '../../src/application/domains.js';
import { runVerification } from '../../src/application/verify.js';
import { replayFinding } from '../../src/application/replay.js';
import { pointsLedgerDomain } from '../../src/domains/points-ledger/index.js';
import { resolveTarget } from '../../src/targets/registry.js';
import { budget, loadedSpec, tempOut } from '../helpers/fixtures.js';
import specJson from '../../fixtures/points-ledger/spec.json' with { type: 'json' };

const spec = () => loadedSpec(structuredClone(specJson));

describe('points-ledger domain on the synthetic fixture', () => {
  it('the targeted scenarios match the reference implementation (no violation on any seed tried)', async () => {
    for (const seed of [1, 2, 3]) {
      const outcome = await runVerification({
        spec: spec(), domain: pointsLedgerDomain, target: resolveTarget('fixture:points-ledger'), budget: budget({ seed, maxTrials: 150, maxSteps: 20 }),
        strategies: { targeted: true, seeded: true }, stopOnFirstViolation: false, outputRoot: '', persist: false,
      });
      expect(outcome.findings).toEqual([]);
      expect(outcome.report.executionStatus).toBe('completed');
    }
  });

  it.each([
    ['lost-entry', 'PL-001'],
    ['rate-round-up', 'PL-004'],
    ['stale-balance', 'PL-003'],
    ['legacy-any-store', 'PL-007'],
    ['stamp-store-points', 'PL-006'],
    ['recent-uncapped', 'PL-008'],
    ['lost-update', 'PL-009'],
    ['batch-overdraft', 'PL-003'],
    ['batch-overdraft', 'PL-009'],
  ])('seeded defect %s is found under %s and replays', async (variant, rule) => {
    const out = await tempOut();
    const outcome = await runVerification({
      spec: spec(), domain: pointsLedgerDomain, target: resolveTarget(`fixture:points-ledger:${variant}`), budget: budget({ seed: 1, maxTrials: 100, maxSteps: 20 }),
      strategies: { targeted: true, seeded: true }, stopOnFirstViolation: false, outputRoot: out,
    });
    expect(outcome.exitCode).toBe(1);
    const index = outcome.findings.findIndex((f) => f.rule.id === rule);
    expect(index).toBeGreaterThanOrEqual(0);
    const replay = await replayFinding({ findingPath: outcome.findingPaths[index]!, outputRoot: out, domains: DOMAINS, resolveTarget });
    expect(replay.record.result.state).toBe('reproduced');
  });
});
