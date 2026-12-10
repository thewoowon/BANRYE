import { describe, expect, it } from 'vitest';
import { rewardsDomain } from '../../src/domains/rewards/index.js';
import { resolveRuleAuthority } from '../../src/oracle/registry.js';
import { TrialStepper, runTrial } from '../../src/harness/trial-runner.js';
import { resolveTarget } from '../../src/targets/registry.js';
import { canonicalEquals } from '../../src/core/canonical-json.js';
import { cancelEarn, earn, loadedSpec, redeem, testTarget, wrapSession } from '../helpers/fixtures.js';

const initial = rewardsDomain.initialState();
const rules = resolveRuleAuthority(loadedSpec().pack.rules, rewardsDomain.oracles).authoritative;
const setup = (ref = 'fixture:rewards') => ({ adapter: resolveTarget(ref).createAdapter(), domain: rewardsDomain, rules, initial, deadline: Date.now() + 10_000 });

describe('TrialStepper', () => {
  it('starts at the expected initial projection and tracks the observed state per step', async () => {
    const s = await TrialStepper.open(setup());
    expect(canonicalEquals(s.currentState, rewardsDomain.canonicalizeState(rewardsDomain.expectedInitialProjection(initial)))).toBe(true);
    const r = await s.step(earn('s1', 'a1', 100, 'k1'));
    expect(r?.index).toBe(0);
    expect(canonicalEquals(s.currentState, r!.after)).toBe(true);
    expect(s.terminal).toBeNull();
    const done = await s.close();
    expect(done).toMatchObject({ status: 'completed', sessionFresh: true, closeError: null });
    expect(done.steps).toHaveLength(1);
    expect(await s.close()).toBe(done); // idempotent
    expect(await s.step(earn('s1', 'a1', 1, 'k2'))).toBeNull(); // closed
  });

  it('ends at the first violation and refuses further steps', async () => {
    const s = await TrialStepper.open(setup('fixture:rewards:double-cancel'));
    await s.step(earn('s1', 'a1', 100, 'k1'));
    await s.step(cancelEarn('s1', 'a1', 'k1', 'c1'));
    expect(s.terminal).toBeNull();
    const third = await s.step(cancelEarn('s1', 'a1', 'k1', 'c2'));
    expect(third?.verdicts['INV-007']).toMatchObject({ kind: 'violated' });
    expect(s.terminal).toMatchObject({ status: 'stopped_on_violation', violatedRules: ['INV-007'] });
    expect(await s.step(redeem('s1', 'a1', 't1', 'k9'))).toBeNull();
    expect((await s.close()).steps).toHaveLength(3);
  });

  it('a schema-invalid action ends the trial before touching the target', async () => {
    let executed = 0;
    const base = resolveTarget('fixture:rewards');
    const counting = testTarget(() => ({
      createSession: async (i, sig) => {
        const inner = await base.createAdapter().createSession(i, sig);
        return wrapSession(inner, { execute: (a) => (executed++, inner.execute(a)) });
      },
    }));
    const s = await TrialStepper.open({ ...setup(), adapter: counting.createAdapter() });
    expect(await s.step({ kind: 'earn', input: { storeId: 's1' } })).toBeNull();
    expect(s.terminal).toMatchObject({ status: 'invalid_action', failedStepIndex: 0 });
    expect(executed).toBe(0);
    expect((await s.close()).closeError).toBeNull();
  });

  it('runTrial over the stepper matches a manual stepper drive step for step', async () => {
    const actions = [earn('s1', 'a1', 100, 'k1'), earn('s1', 'a1', 100, 'k1')];
    const viaRun = await runTrial({ ...setup('fixture:rewards:duplicate-credit'), actions });
    const s = await TrialStepper.open(setup('fixture:rewards:duplicate-credit'));
    for (const a of actions) await s.step(a);
    const manual = await s.close();
    expect(canonicalEquals(viaRun, manual)).toBe(true);
    expect(viaRun.violatedRules).toEqual(['INV-002']);
  });
});
