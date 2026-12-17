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

describe('target log capture (ADR-0019)', () => {
  const withLog = (ref: string, calls: string[], fail = false) => {
    const base = resolveTarget(ref);
    return testTarget(() => ({
      createSession: async (i, sig) => {
        const inner = await base.createAdapter().createSession(i, sig);
        return {
          ...wrapSession(inner, { close: () => (calls.push('close'), inner.close()) }),
          captureLog: async () => {
            calls.push('capture');
            if (fail) throw new Error('daemon gone');
            return { source: 'test', from: 'a', to: 'b', truncated: false, note: '', text: 'hello\n' };
          },
        };
      },
    }));
  };

  it('is not requested for a cleanly completed trial', async () => {
    const calls: string[] = [];
    const t = await runTrial({ ...setup(), adapter: withLog('fixture:rewards', calls).createAdapter(), actions: [earn('s1', 'a1', 1, 'k1')] });
    expect(t.status).toBe('completed');
    expect(calls).toEqual(['close']);
    expect(t.targetLog).toBeUndefined();
  });

  it('is captured before close for a violating trial, and always when asked', async () => {
    const calls: string[] = [];
    const actions = [earn('s1', 'a1', 100, 'k1'), earn('s1', 'a1', 100, 'k1')];
    const t = await runTrial({ ...setup('fixture:rewards:duplicate-credit'), adapter: withLog('fixture:rewards:duplicate-credit', calls).createAdapter(), actions });
    expect(t.status).toBe('stopped_on_violation');
    expect(calls).toEqual(['capture', 'close']);
    expect(t).toMatchObject({ targetLog: { text: 'hello\n' }, targetLogError: null });
    const clean = await runTrial({ ...setup(), adapter: withLog('fixture:rewards', []).createAdapter(), actions: [earn('s1', 'a1', 1, 'k1')], logCapture: 'always' });
    expect(clean).toMatchObject({ status: 'completed', targetLog: { text: 'hello\n' } });
  });

  it('a failing capture is recorded, does not change the trial result and does not skip close', async () => {
    const calls: string[] = [];
    const actions = [earn('s1', 'a1', 100, 'k1'), earn('s1', 'a1', 100, 'k1')];
    const t = await runTrial({ ...setup('fixture:rewards:duplicate-credit'), adapter: withLog('fixture:rewards:duplicate-credit', calls, true).createAdapter(), actions });
    expect(t).toMatchObject({ status: 'stopped_on_violation', violatedRules: ['INV-002'], targetLog: null, targetLogError: expect.stringContaining('daemon gone'), closeError: null });
    expect(calls).toEqual(['capture', 'close']);
  });
});
