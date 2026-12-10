import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import type { Action } from '../../src/core/types.js';
import { canonicalEquals } from '../../src/core/canonical-json.js';
import { createRewardsAdapter, REWARDS_VARIANTS, type RewardsVariant } from '../../fixtures/rewards/adapter.js';
import { initialModel, step, type ModelAction, type ModelState } from '../../fixtures/rewards/reference-model.js';
import { rewardsDomain } from '../../src/domains/rewards/index.js';
import { generateSeededSequences } from '../../src/strategies/seeded.js';
import { earn, redeem } from '../helpers/fixtures.js';

const initial = rewardsDomain.initialState();
const signal = new AbortController().signal;

function projectModel(state: ModelState) {
  return rewardsDomain.canonicalizeState({
    accounts: Object.entries(state.balances).map(([k, balance]) => {
      const [storeId, accountId] = k.split('/') as [string, string];
      return { storeId, accountId, balance };
    }),
    ledger: state.ledger.map((e, i) => {
      const [storeId, accountId] = e.account.split('/') as [string, string];
      return { entryId: `e${i + 1}`, storeId, accountId, kind: e.kind, amount: e.amount, tokenId: e.token ? (e.token.split('/')[1] as string) : null, reverses: e.reverses === null ? null : `e${e.reverses}` };
    }),
    tokens: Object.entries(state.tokens).map(([k, t]) => {
      const [storeId, tokenId] = k.split('/') as [string, string];
      return { storeId, tokenId, cost: t.cost, status: t.consumed ? ('consumed' as const) : ('available' as const) };
    }),
  });
}

function modelResult(o: ReturnType<typeof step>['outcome']) {
  if (o.status === 'rejected') return o;
  if ('balance' in o) return o;
  return { status: 'ok' as const, entryId: `e${o.entry}`, replayed: o.replayed };
}

/** Returns the index of the first step where target and model disagree, or -1. */
async function firstDivergence(variant: RewardsVariant, actions: readonly Action[]): Promise<number> {
  const session = await createRewardsAdapter(variant).createSession(initial, signal);
  let model = initialModel(initial);
  try {
    for (let i = 0; i < actions.length; i++) {
      const result = await session.execute(actions[i]!);
      const next = step(model, actions[i] as ModelAction);
      model = next.state;
      const observed = rewardsDomain.canonicalizeState(rewardsDomain.stateSchema.parse(await session.observe()));
      if (!canonicalEquals(result, modelResult(next.outcome)) || !canonicalEquals(observed, projectModel(model))) return i;
    }
    return -1;
  } finally {
    await session.close();
  }
}

describe('correct fixture conforms to the independent reference model', () => {
  it('on every targeted scenario', async () => {
    for (const scenario of rewardsDomain.targetedScenarios(initial)) {
      expect(await firstDivergence('correct', scenario.actions), scenario.id).toBe(-1);
    }
  });

  it('on 500 seeded sequences (seed 2026)', async () => {
    const { sequences } = generateSeededSequences(rewardsDomain, initial, 2026, 500, 20);
    for (const seq of sequences) expect(await firstDivergence('correct', seq)).toBe(-1);
  });

  it('property: arbitrary sequences (fast-check, seed 11)', async () => {
    await fc.assert(
      fc.asyncProperty(fc.array(rewardsDomain.actionArbitrary(initial), { maxLength: 25 }), async (seq) => (await firstDivergence('correct', seq)) === -1),
      { seed: 11, numRuns: 200 },
    );
  });
});

describe('each seeded defect is reachable and diverges from the model', () => {
  const witnesses: Record<Exclude<RewardsVariant, 'correct'>, Action[]> = {
    'duplicate-credit': [earn('s1', 'a1', 100, 'k1'), earn('s1', 'a1', 100, 'k1')],
    'repeat-consumption': [redeem('s2', 'a4', 't4', 'k1'), redeem('s2', 'a4', 't4', 'k2')],
    'insufficient-debit': [redeem('s2', 'a3', 't3', 'k1')],
    'rejected-mutation': [redeem('s1', 'a2', 't2', 'k1')],
  };
  for (const [variant, actions] of Object.entries(witnesses)) {
    it(variant, async () => {
      expect(await firstDivergence(variant as RewardsVariant, actions)).toBeGreaterThanOrEqual(0);
    });
  }
  it('the variant list is exactly the four M1 defects plus correct', () => {
    expect(Object.keys(REWARDS_VARIANTS).sort()).toEqual(['correct', 'duplicate-credit', 'insufficient-debit', 'rejected-mutation', 'repeat-consumption']);
  });
});

describe('adapter lifecycle', () => {
  it('sessions are fresh and isolated', async () => {
    const adapter = createRewardsAdapter('correct');
    const s1 = await adapter.createSession(initial, signal);
    await s1.execute(earn('s1', 'a1', 100, 'k1'));
    const s2 = await adapter.createSession(initial, signal);
    expect(canonicalEquals(rewardsDomain.canonicalizeState(rewardsDomain.stateSchema.parse(await s2.observe())), rewardsDomain.expectedInitialProjection(initial))).toBe(true);
    await s1.close();
    await s2.close();
  });
  it('closed sessions refuse further use; unsupported actions throw', async () => {
    const s = await createRewardsAdapter('correct').createSession(initial, signal);
    await expect(s.execute({ kind: 'transfer', input: {} })).rejects.toThrow(/unsupported action kind: transfer/);
    await s.close();
    await expect(s.observe()).rejects.toThrow(/closed/);
  });
  it('rejects malformed seed data and aborted creation', async () => {
    await expect(createRewardsAdapter('correct').createSession({ stores: 'x' }, signal)).rejects.toThrow(/invalid seed/);
    const c = new AbortController();
    c.abort();
    await expect(createRewardsAdapter('correct').createSession(initial, c.signal)).rejects.toThrow(/aborted/);
  });
});
