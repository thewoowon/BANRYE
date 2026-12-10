import { describe, expect, it } from 'vitest';
import type { Observation, OracleVerdict } from '../../src/core/types.js';
import { standardInitialState, expectedInitialProjection, type RewardsResult, type RewardsState } from '../../src/domains/rewards/contract.js';
import { idempotentReplay, ledgerConservation, noOverdraft, rejectionNoMutation, tokenSingleConsumption } from '../../src/domains/rewards/oracles.js';
import { earn, query, redeem } from '../helpers/fixtures.js';

/**
 * Hand-calculated observations. Every state below is written by hand from the
 * synthetic policy (s1: a1=300, a2=0, t1=100, t2=250; s2: a3=99, a4=1000, t3=100, t4=500).
 * "Wrong" observations simulate defective targets; the oracle must flag them.
 */
const initial = standardInitialState();
const S0: RewardsState = expectedInitialProjection(initial);
type Step = Observation<RewardsState, RewardsResult>;

function withBalance(state: RewardsState, accountId: string, balance: number): RewardsState {
  return { ...state, accounts: state.accounts.map((a) => (a.accountId === accountId ? { ...a, balance } : a)) };
}
function withLedger(state: RewardsState, ...entries: RewardsState['ledger']): RewardsState {
  return { ...state, ledger: [...state.ledger, ...entries] };
}
function withToken(state: RewardsState, tokenId: string, status: 'available' | 'consumed'): RewardsState {
  return { ...state, tokens: state.tokens.map((t) => (t.tokenId === tokenId ? { ...t, status } : t)) };
}
const e = (entryId: string, accountId: string, storeId: string, amount: number, tokenId: string | null = null) => ({
  entryId, storeId, accountId, kind: amount > 0 ? ('earn' as const) : ('redeem' as const), amount, tokenId,
});
const ok = (entryId: string, replayed = false): RewardsResult => ({ status: 'ok', entryId, replayed });
const rejected = (reason: string): RewardsResult => ({ status: 'rejected', reason });
const step = (index: number, action: Step['action'], before: RewardsState, result: RewardsResult, after: RewardsState): Step => ({ index, action, before, result, after });

const ctx = <P>(params: P, history: Step[], s: Step) => ({ params, initial, history, step: s });
const kind = (v: OracleVerdict) => v.kind;

// Correct earn: a1 300 -> 400 with ledger e1 +100.
const S1 = withLedger(withBalance(S0, 'a1', 400), e('e1', 'a1', 's1', 100));
const earnK1 = earn('s1', 'a1', 100, 'k1');
const step0 = step(0, earnK1, S0, ok('e1'), S1);

describe('INV-001 ledger conservation', () => {
  it('satisfied on a hand-calculated correct earn', () => {
    expect(kind(ledgerConservation.evaluate(ctx({}, [], step0)))).toBe('satisfied_on_trace');
  });
  it('flags a balance credited without a ledger entry', () => {
    const wrong = withBalance(S0, 'a1', 400);
    const v = ledgerConservation.evaluate(ctx({}, [], step(0, earnK1, S0, ok('e1'), wrong)));
    expect(v).toMatchObject({ kind: 'violated', expected: [{ accountId: 'a1', expected: 300 }], actual: [{ balance: 400 }] });
  });
  it('flags a ledger entry without the balance change', () => {
    const wrong = withLedger(S0, e('e1', 'a1', 's1', 100));
    expect(kind(ledgerConservation.evaluate(ctx({}, [], step(0, earnK1, S0, ok('e1'), wrong))))).toBe('violated');
  });
  it('uses the engine-owned opening balance, not the reported pre-state', () => {
    // Target lies consistently in before/after (a1 starts at 500): conservation still fails.
    const lie = withBalance(S0, 'a1', 500);
    expect(kind(ledgerConservation.evaluate(ctx({}, [], step(0, query('s1', 'a1'), lie, { status: 'ok', balance: 500 }, lie))))).toBe('violated');
  });
  it('flags a missing account', () => {
    const wrong = { ...S0, accounts: S0.accounts.filter((a) => a.accountId !== 'a4') };
    expect(kind(ledgerConservation.evaluate(ctx({}, [], step(0, earnK1, S0, ok('e1'), wrong))))).toBe('violated');
  });
});

describe('INV-002 idempotent replay', () => {
  const p = { operations: ['earn', 'redeem'] as ('earn' | 'redeem')[] };
  it('not applicable to a first request', () => {
    expect(kind(idempotentReplay.evaluate(ctx(p, [], step0)))).toBe('not_applicable');
  });
  it('satisfied when the replay changes nothing', () => {
    expect(kind(idempotentReplay.evaluate(ctx(p, [step0], step(1, earnK1, S1, ok('e1', true), S1))))).toBe('satisfied_on_trace');
  });
  it('flags a second credit (expected 1 credit, actual 2)', () => {
    const S2 = withLedger(withBalance(S1, 'a1', 500), e('e2', 'a1', 's1', 100));
    const v = idempotentReplay.evaluate(ctx(p, [step0], step(1, earnK1, S1, ok('e2'), S2)));
    expect(v).toMatchObject({
      kind: 'violated',
      expected: { committedEffectsForRequest: 1, balance: 400, newLedgerEntries: [] },
      actual: { committedEffectsForRequest: 2, balance: 500, newLedgerEntries: [{ entryId: 'e2', amount: 100 }] },
    });
  });
  it('flags a replay that credits balance silently, even when reported as replayed', () => {
    const S2 = withBalance(S1, 'a1', 500);
    expect(kind(idempotentReplay.evaluate(ctx(p, [step0], step(1, earnK1, S1, ok('e1', true), S2))))).toBe('violated');
  });
  it('different payload, different key, account or operation is not a replay', () => {
    expect(kind(idempotentReplay.evaluate(ctx(p, [step0], step(1, earn('s1', 'a1', 200, 'k1'), S1, rejected('idempotency_conflict'), S1))))).toBe('not_applicable');
    expect(kind(idempotentReplay.evaluate(ctx(p, [step0], step(1, earn('s1', 'a1', 100, 'k2'), S1, ok('e2'), S1))))).toBe('not_applicable');
    expect(kind(idempotentReplay.evaluate(ctx(p, [step0], step(1, earn('s1', 'a2', 100, 'k1'), S1, ok('e2'), S1))))).toBe('not_applicable');
  });
  it('a rejected earlier request does not count as committed', () => {
    const rejectedFirst = step(0, earnK1, S0, rejected('x'), S0);
    expect(kind(idempotentReplay.evaluate(ctx(p, [rejectedFirst], step(1, earnK1, S0, ok('e1'), S1))))).toBe('not_applicable');
  });
  it('respects the operations parameter', () => {
    const S2 = withLedger(withBalance(S1, 'a1', 500), e('e2', 'a1', 's1', 100));
    expect(kind(idempotentReplay.evaluate(ctx({ operations: ['redeem'] as ('earn' | 'redeem')[] }, [step0], step(1, earnK1, S1, ok('e2'), S2))))).toBe('not_applicable');
  });
});

describe('INV-004 single token consumption', () => {
  const r1 = redeem('s2', 'a4', 't4', 'k1');
  const R1 = withLedger(withToken(withBalance(S0, 'a4', 500), 't4', 'consumed'), e('e1', 'a4', 's2', -500, 't4'));
  const first = step(0, r1, S0, ok('e1'), R1);
  it('not applicable to the first consumption', () => {
    expect(kind(tokenSingleConsumption.evaluate(ctx({}, [], first)))).toBe('not_applicable');
  });
  it('satisfied when a second redemption with a new key is rejected', () => {
    expect(kind(tokenSingleConsumption.evaluate(ctx({}, [first], step(1, redeem('s2', 'a4', 't4', 'k2'), R1, rejected('token_consumed'), R1))))).toBe('satisfied_on_trace');
  });
  it('satisfied for an idempotent replay of the original redemption', () => {
    expect(kind(tokenSingleConsumption.evaluate(ctx({}, [first], step(1, r1, R1, ok('e1', true), R1))))).toBe('satisfied_on_trace');
  });
  it('flags a second consumption (ledger shows two redemptions)', () => {
    const R2 = withLedger(withBalance(R1, 'a4', 0), e('e2', 'a4', 's2', -500, 't4'));
    const v = tokenSingleConsumption.evaluate(ctx({}, [first], step(1, redeem('s2', 'a4', 't4', 'k2'), R1, ok('e2'), R2)));
    expect(v.kind).toBe('violated');
  });
  it('flags a second consumption even when the target omits the token id from the ledger', () => {
    const R2 = withLedger(withBalance(R1, 'a4', 0), e('e2', 'a4', 's2', -500, null));
    const v = tokenSingleConsumption.evaluate(ctx({}, [first], step(1, redeem('s2', 'a4', 't4', 'k2'), R1, ok('e2'), R2)));
    expect(v).toMatchObject({ kind: 'violated', actual: { consumptions: 2, earlierConsumptionSteps: [0] } });
  });
});

describe('INV-005 no overdraft', () => {
  const r = redeem('s2', 'a3', 't3', 'k1'); // a3 = 99, cost 100
  it('satisfied when the one-below-cost redemption is rejected without change', () => {
    expect(kind(noOverdraft.evaluate(ctx({}, [], step(0, r, S0, rejected('insufficient_points'), S0))))).toBe('satisfied_on_trace');
  });
  it('flags the off-by-one debit (99 -> -1)', () => {
    const wrong = withLedger(withToken(withBalance(S0, 'a3', -1), 't3', 'consumed'), e('e1', 'a3', 's2', -100, 't3'));
    const v = noOverdraft.evaluate(ctx({}, [], step(0, r, S0, ok('e1'), wrong)));
    expect(v).toMatchObject({ kind: 'violated', actual: { negativeAccounts: [{ accountId: 'a3', balance: -1 }] } });
  });
  it('flags an insufficient-funds debit even if the balance stays non-negative (partial debit)', () => {
    const wrong = withLedger(withBalance(S0, 'a3', 0), e('e1', 'a3', 's2', -99, 't3'));
    expect(kind(noOverdraft.evaluate(ctx({}, [], step(0, r, S0, rejected('insufficient_points'), wrong))))).toBe('violated');
  });
  it('an idempotent replay after the balance dropped is not a debit', () => {
    // a1 redeemed t2 (300 -> 50); replay with 50 < 250 must return ok without effect.
    const A = withLedger(withToken(withBalance(S0, 'a1', 50), 't2', 'consumed'), e('e1', 'a1', 's1', -250, 't2'));
    expect(kind(noOverdraft.evaluate(ctx({}, [], step(1, redeem('s1', 'a1', 't2', 'k1'), A, ok('e1', true), A))))).toBe('satisfied_on_trace');
  });
  it('not applicable with sufficient points, unknown token or foreign account', () => {
    expect(kind(noOverdraft.evaluate(ctx({}, [], step(0, redeem('s2', 'a4', 't3', 'k1'), S0, rejected('x'), S0))))).toBe('not_applicable');
    expect(kind(noOverdraft.evaluate(ctx({}, [], step(0, redeem('s2', 'a3', 't9', 'k1'), S0, rejected('unknown_token'), S0))))).toBe('not_applicable');
    expect(kind(noOverdraft.evaluate(ctx({}, [], step(0, redeem('s2', 'a1', 't3', 'k1'), S0, rejected('unknown_account'), S0))))).toBe('not_applicable');
  });
  it('flags any negative balance regardless of the action', () => {
    expect(kind(noOverdraft.evaluate(ctx({}, [], step(0, query('s1', 'a1'), S0, { status: 'ok', balance: 0 }, withBalance(S0, 'a2', -3)))))).toBe('violated');
  });
});

describe('INV-008 rejection leaves state unchanged', () => {
  const r = redeem('s1', 'a2', 't2', 'k1');
  it('satisfied for an unchanged rejected request', () => {
    expect(kind(rejectionNoMutation.evaluate(ctx({}, [], step(0, r, S0, rejected('insufficient_points'), S0))))).toBe('satisfied_on_trace');
  });
  it('flags a rejected request that reserved the token', () => {
    const v = rejectionNoMutation.evaluate(ctx({}, [], step(0, r, S0, rejected('insufficient_points'), withToken(S0, 't2', 'consumed'))));
    expect(v).toMatchObject({ kind: 'violated', actual: { stateDiff: { tokens: [{ tokenId: 't2', before: 'available:250', after: 'consumed:250' }] } } });
  });
  it('not applicable to accepted operations', () => {
    expect(kind(rejectionNoMutation.evaluate(ctx({}, [], step0)))).toBe('not_applicable');
  });
});
