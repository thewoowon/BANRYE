import { describe, expect, it } from 'vitest';
import { auditCounterexample, type AuditContext } from '../../src/application/counterexample-audit.js';
import { rewardsDomain } from '../../src/domains/rewards/index.js';
import { resolveTarget } from '../../src/targets/registry.js';
import { createServiceAdapter } from '../../fixtures/rewards/adapter.js';
import { RewardsService } from '../../fixtures/rewards/service.js';
import { DuplicateCreditService } from '../../fixtures/rewards/variants/duplicate-credit.js';
import { earn, loadedSpec, query, redeem, testTarget } from '../helpers/fixtures.js';

const budget = { maxTrials: 10, maxSteps: 12, maxDurationMs: 20_000, maxShrinkAttempts: 50 };
const control = resolveTarget('fixture:rewards');
const dup = resolveTarget('fixture:rewards:duplicate-credit');
const ctx = (target = dup, controls = [control]): AuditContext => ({ spec: loadedSpec(), domain: rewardsDomain, target, controls, budget });
const EXPECTED = ['INV-002', 'INV-003'];
const twice = [earn('s1', 'a1', 100, 'k1'), earn('s1', 'a1', 100, 'k1')];

describe('counterexample audit (benchmark-side, comparator-independent)', () => {
  it('a minimal, deterministic, discriminating counterexample passes every check', async () => {
    const a = await auditCounterexample(ctx(), twice, EXPECTED, twice);
    expect(a).toMatchObject({
      length: 2, deterministic: true, reproducesExpected: true, keepsOriginalRule: true, onlyExpectedRules: true,
      cleanOnControls: true, controlRules: [], oneMinimal: true, removableSteps: [], unexecutedTail: 0, oneMinimalExecutedPrefix: true,
    });
    expect(a.replayRules).toContain('INV-002');
  });

  it('flags a removable leading action (not 1-minimal) and a never-executed tail separately', async () => {
    const padded = [query('s1', 'a1'), ...twice];
    const p = await auditCounterexample(ctx(), padded, EXPECTED, padded);
    expect(p).toMatchObject({ oneMinimal: false, removableSteps: [0], unexecutedTail: 0, oneMinimalExecutedPrefix: false });

    const tailed = [...twice, redeem('s1', 'a1', 't1', 'k9')];
    const t = await auditCounterexample(ctx(), tailed, EXPECTED, tailed);
    expect(t).toMatchObject({ oneMinimal: false, removableSteps: [2], unexecutedTail: 1, oneMinimalExecutedPrefix: true });
  });

  it('flags a counterexample that also violates on a control (does not discriminate)', async () => {
    const a = await auditCounterexample(ctx(dup, [control, resolveTarget('fixture:rewards:duplicate-credit')]), twice, EXPECTED, twice);
    expect(a.cleanOnControls).toBe(false);
    expect(a.controlRules).toContain('INV-002');
  });

  it('flags a counterexample that does not reproduce, and then makes no minimality claim', async () => {
    const a = await auditCounterexample(ctx(), [earn('s1', 'a1', 100, 'k1')], EXPECTED, twice);
    expect(a).toMatchObject({ reproducesExpected: false, keepsOriginalRule: false, oneMinimal: null, oneMinimalExecutedPrefix: null });
  });

  it('flags a rule switch: the counterexample violates a rule, but none of its original trace\'s rules', async () => {
    // On duplicate-credit, a same-key earn with a different amount violates INV-003 only; the exact retry violates INV-002 only.
    const original = [earn('s1', 'a1', 100, 'k1'), earn('s1', 'a1', 50, 'k1')];
    const a = await auditCounterexample(ctx(), twice, EXPECTED, original);
    expect(a).toMatchObject({ originalRules: ['INV-003'], replayRules: ['INV-002'], reproducesExpected: true, keepsOriginalRule: false });
    expect((await auditCounterexample(ctx(), original, EXPECTED, original)).keepsOriginalRule).toBe(true);
  });

  it('flags non-deterministic replay (target behaves differently across fresh sessions)', async () => {
    let sessions = 0;
    const flaky = testTarget(() => {
      const ok = createServiceAdapter(RewardsService);
      const bad = createServiceAdapter(DuplicateCreditService);
      return { createSession: (initial, signal) => (sessions++ % 2 === 0 ? bad : ok).createSession(initial, signal) };
    }, 'flaky');
    const a = await auditCounterexample(ctx({ ...flaky, domain: 'rewards' }), twice, EXPECTED, twice);
    expect(a.deterministic).toBe(false);
  });
});
