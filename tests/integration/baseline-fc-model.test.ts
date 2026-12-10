import { describe, expect, it } from 'vitest';
import type { ModelView } from '../../src/domains/domain-pack.js';
import type { RewardsState } from '../../src/domains/rewards/contract.js';
import { rewardsDomain } from '../../src/domains/rewards/index.js';
import { rewardsModelCommands } from '../../src/domains/rewards/model-commands.js';
import { runFastCheckModelBaseline } from '../../src/application/baseline-fc-model.js';
import { resolveTarget } from '../../src/targets/registry.js';
import fc from 'fast-check';
import { budget, earn, loadedSpec, testTarget, wrapSession } from '../helpers/fixtures.js';

const initial = rewardsDomain.initialState();
const S0 = rewardsDomain.canonicalizeState(rewardsDomain.expectedInitialProjection(initial)) as RewardsState;

describe('rewards model commands (baseline material)', () => {
  const samples = (m: ModelView<RewardsState>) =>
    rewardsModelCommands(initial).flatMap((arb) => fc.sample(arb, { seed: 3, numRuns: 30 })).filter((c) => c.check(m));

  it('without committed requests only fresh and redeem-available commands apply', () => {
    const labels = new Set(samples({ state: S0, committed: [] }).map((c) => c.label.split(' ')[0]));
    expect([...labels].sort()).toEqual(['fresh', 'redeem']);
  });

  it('cancel-committed targets a committed earn; conflict changes only the payload; redeem picks an available token of the account store', () => {
    const committed = [earn('s2', 'a4', 40, 'k2')];
    const tokens = S0.tokens.map((t) => (t.tokenId === 't3' ? { ...t, status: 'consumed' as const } : t));
    const m = { state: { ...S0, tokens }, committed };
    for (const c of samples(m)) {
      const a = c.toAction(m) as { kind: string; input: Record<string, unknown> };
      if (c.label.startsWith('cancel')) expect(a.input).toMatchObject({ storeId: 's2', accountId: 'a4', earnRequestKey: 'k2' });
      if (c.label.startsWith('conflict')) {
        expect(a).toMatchObject({ kind: 'earn', input: { storeId: 's2', accountId: 'a4', requestKey: 'k2' } });
        expect(a.input['amount']).not.toBe(40);
      }
      if (c.label.startsWith('redeem')) {
        expect(a.input['tokenId']).not.toBe('t3');
        const store = S0.tokens.find((t) => t.tokenId === a.input['tokenId'])!.storeId;
        expect(a.input['storeId']).toBe(store);
        expect(S0.accounts.some((x) => x.storeId === store && x.accountId === a.input['accountId'])).toBe(true);
      }
      if (c.label.startsWith('replay')) expect(a).toEqual(committed[0]);
    }
  });
});

describe('B2 fast-check model-based baseline', () => {
  const run = (ref: string, seed = 1, target = resolveTarget(ref)) =>
    runFastCheckModelBaseline({ spec: loadedSpec(), domain: rewardsDomain, target, budget: budget({ seed, maxTrials: 100, maxSteps: 20 }) });

  it('finds no violation on the correct fixture and completes the full budget', async () => {
    const r = await run('fixture:rewards');
    expect(r).toMatchObject({ comparator: 'fast-check-model-baseline', executionStatus: 'completed', firstFailure: null, counterexample: null, trialsExecuted: 100 });
  });

  it('detects double-cancel through committed-earn cancellation and the shrunk counterexample replays in a fresh session', async () => {
    const r = await run('fixture:rewards:double-cancel');
    expect(r.firstFailure?.violatedRules).toEqual(['INV-007']);
    expect(r.counterexample).toMatchObject({ replayReproduced: true, replayViolatedRules: ['INV-007'], ruleSwitched: false });
    expect(r.counterexample!.actions.length).toBeLessThanOrEqual(r.firstFailure!.length);
  });

  it('an abnormal target step is not a detection (it is recorded as partial)', async () => {
    const base = resolveTarget('fixture:rewards');
    const failing = testTarget(() => ({
      createSession: async (i, sig) => {
        const inner = await base.createAdapter().createSession(i, sig);
        return wrapSession(inner, { execute: (a) => (a.kind === 'redeem' ? Promise.reject(new Error('boom')) : inner.execute(a)) });
      },
    }));
    const r = await run('fixture:rewards', 1, failing);
    expect(r.firstFailure).toBeNull();
    expect(r.executionStatus).toBe('partial');
    expect(r.abnormalTrials).toBeGreaterThan(0);
  });

  it('requires domain model commands', async () => {
    const { modelCommands: _m, ...withoutCommands } = rewardsDomain;
    await expect(
      runFastCheckModelBaseline({ spec: loadedSpec(), domain: withoutCommands, target: resolveTarget('fixture:rewards'), budget: budget() }),
    ).rejects.toThrow(/provides no model commands/);
  });
});
