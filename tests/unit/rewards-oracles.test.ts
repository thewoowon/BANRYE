import { describe, expect, it } from 'vitest';
import type { Observation, OracleVerdict } from '../../src/core/types.js';
import { canonicalizeState, standardInitialState, expectedInitialProjection, type RewardsResult, type RewardsState } from '../../src/domains/rewards/contract.js';
import {
  cancellationPolicy,
  idempotencyConflict,
  idempotentReplay,
  ledgerConservation,
  noOverdraft,
  rejectionNoMutation,
  storeIsolation,
  tokenSingleConsumption,
} from '../../src/domains/rewards/oracles.js';
import { cancelEarn, earn, query, redeem } from '../helpers/fixtures.js';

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
  entryId, storeId, accountId, kind: amount > 0 ? ('earn' as const) : ('redeem' as const), amount, tokenId, reverses: null,
});
/** Cancel entry reversing `reverses` by `amount` (negative). */
const c = (entryId: string, accountId: string, storeId: string, amount: number, reverses: string | null) => ({
  entryId, storeId, accountId, kind: 'cancel' as const, amount, tokenId: null, reverses,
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
  const p = { operations: ['earn', 'redeem'] as ('earn' | 'redeem' | 'cancelEarn')[] };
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
    expect(kind(idempotentReplay.evaluate(ctx({ operations: ['redeem'] as ('earn' | 'redeem' | 'cancelEarn')[] }, [step0], step(1, earnK1, S1, ok('e2'), S2))))).toBe('not_applicable');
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
  it('ignores reordered ledger rows on rejection while preserving duplicate rows', () => {
    const first = e('e1', 'a1', 's1', 10);
    const second = { ...first, amount: 20 };
    const before = canonicalizeState(withLedger(S0, first, second, first));
    const after = canonicalizeState(withLedger(S0, second, first, first));
    expect(after.ledger).toHaveLength(3);
    expect(kind(rejectionNoMutation.evaluate(ctx({}, [], step(0, r, before, rejected('insufficient_points'), after)))))
      .toBe('satisfied_on_trace');
  });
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

describe('INV-003 idempotency conflict', () => {
  const p = { operations: ['earn', 'redeem', 'cancelEarn'] as ('earn' | 'redeem' | 'cancelEarn')[] };
  const conflicting = earn('s1', 'a1', 200, 'k1'); // k1 is bound to amount 100 by step0
  it('satisfied when a different payload under a bound key is rejected without change', () => {
    expect(kind(idempotencyConflict.evaluate(ctx(p, [step0], step(1, conflicting, S1, rejected('idempotency_conflict'), S1))))).toBe('satisfied_on_trace');
  });
  it('flags an accepted conflicting request (overwrite: 400 -> 600)', () => {
    const wrong = withLedger(withBalance(S1, 'a1', 600), e('e2', 'a1', 's1', 200));
    const v = idempotencyConflict.evaluate(ctx(p, [step0], step(1, conflicting, S1, ok('e2'), wrong)));
    expect(v).toMatchObject({ kind: 'violated', expected: { result: 'rejected', boundPayload: { amount: 100 }, boundAtStep: 0 } });
  });
  it('flags a conflict that is rejected but still mutates state', () => {
    expect(kind(idempotencyConflict.evaluate(ctx(p, [step0], step(1, conflicting, S1, rejected('idempotency_conflict'), withBalance(S1, 'a1', 600)))))).toBe('violated');
  });
  it('flags a conflicting request answered ok without change (it must be rejected)', () => {
    expect(kind(idempotencyConflict.evaluate(ctx(p, [step0], step(1, conflicting, S1, ok('e1', true), S1))))).toBe('violated');
  });
  it('not applicable: identical payload (replay), unbound key, rejected binder, other scope', () => {
    expect(kind(idempotencyConflict.evaluate(ctx(p, [step0], step(1, earnK1, S1, ok('e1', true), S1))))).toBe('not_applicable');
    expect(kind(idempotencyConflict.evaluate(ctx(p, [], step(0, conflicting, S0, ok('e1'), S0))))).toBe('not_applicable');
    const rejectedFirst = step(0, earn('s1', 'a1', 0, 'k1'), S0, rejected('invalid_amount'), S0);
    expect(kind(idempotencyConflict.evaluate(ctx(p, [rejectedFirst], step(1, conflicting, S0, ok('e1'), S0))))).toBe('not_applicable');
    expect(kind(idempotencyConflict.evaluate(ctx(p, [step0], step(1, earn('s1', 'a2', 200, 'k1'), S1, ok('e2'), S1))))).toBe('not_applicable');
    expect(kind(idempotencyConflict.evaluate(ctx(p, [step0], step(1, redeem('s1', 'a1', 't1', 'k1'), S1, ok('e2'), S1))))).toBe('not_applicable');
  });
  it('respects the operations parameter', () => {
    const wrong = withLedger(withBalance(S1, 'a1', 600), e('e2', 'a1', 's1', 200));
    expect(kind(idempotencyConflict.evaluate(ctx({ operations: ['redeem'] as ('earn' | 'redeem' | 'cancelEarn')[] }, [step0], step(1, conflicting, S1, ok('e2'), wrong))))).toBe('not_applicable');
  });
});

describe('INV-006 store isolation', () => {
  it('satisfied when a cross-store account reference is rejected without change', () => {
    expect(kind(storeIsolation.evaluate(ctx({}, [], step(0, earn('s2', 'a1', 50, 'k1'), S0, rejected('unknown_account'), S0))))).toBe('satisfied_on_trace');
  });
  it('satisfied when a cross-store token reference is rejected without change', () => {
    expect(kind(storeIsolation.evaluate(ctx({}, [], step(0, redeem('s2', 'a4', 't1', 'k1'), S0, rejected('unknown_token'), S0))))).toBe('satisfied_on_trace');
  });
  it('flags an earn under s2 that credits the s1 account', () => {
    const wrong = withLedger(withBalance(S0, 'a1', 350), e('e1', 'a1', 's1', 50));
    const v = storeIsolation.evaluate(ctx({}, [], step(0, earn('s2', 'a1', 50, 'k1'), S0, ok('e1'), wrong)));
    expect(v).toMatchObject({ kind: 'violated', actual: { addressedStore: 's2', foreignChanges: { accounts: [{ storeId: 's1', accountId: 'a1', before: 300, after: 350 }] } } });
  });
  it('flags a redemption under s2 that consumes the s1 token', () => {
    const wrong = withLedger(withToken(withBalance(S0, 'a4', 900), 't1', 'consumed'), e('e1', 'a4', 's2', -100, 't1'));
    const v = storeIsolation.evaluate(ctx({}, [], step(0, redeem('s2', 'a4', 't1', 'k1'), S0, ok('e1'), wrong)));
    expect(v).toMatchObject({ kind: 'violated', actual: { foreignChanges: { tokens: [{ storeId: 's1', tokenId: 't1' }] } } });
  });
  it('records an edit to a foreign ledger row whose ID is unchanged', () => {
    const before = e('e1', 'a4', 's2', -100, 't3');
    const after = { ...before, tokenId: 't4' };
    const observation = step(1, query('s1', 'a1'), withLedger(S0, before),
      { status: 'ok', balance: 300 }, withLedger(S0, after));
    expect(storeIsolation.evaluate(ctx({}, [], observation))).toMatchObject({
      kind: 'violated', actual: { foreignChanges: { ledger: { before: [before], after: [after] } } },
    });
  });
  it('ignores a reordering of foreign ledger rows (the contract defines no ledger order)', () => {
    const two = withLedger(S0, e('e1', 'a4', 's2', 10), e('e2', 'a3', 's2', 20));
    const reordered = { ...two, ledger: [two.ledger[1]!, two.ledger[0]!] };
    expect(kind(storeIsolation.evaluate(ctx({}, [], step(1, query('s1', 'a1'), two, { status: 'ok', balance: 300 }, reordered))))).toBe('not_applicable');
  });
  it('records only the differing foreign rows when rows are reordered and one is edited', () => {
    const r1 = e('e1', 'a4', 's2', 10);
    const r2 = e('e2', 'a3', 's2', 20);
    const edited = { ...r2, amount: 25 };
    const v = storeIsolation.evaluate(ctx({}, [], step(1, query('s1', 'a1'), withLedger(S0, r1, r2), { status: 'ok', balance: 300 }, withLedger(S0, edited, r1))));
    expect(v).toMatchObject({ kind: 'violated', actual: { foreignChanges: { ledger: { before: [r2], after: [edited] } } } });
  });
  it('flags a duplicated foreign row (same content twice)', () => {
    const r1 = e('e1', 'a4', 's2', 10);
    expect(kind(storeIsolation.evaluate(ctx({}, [], step(1, query('s1', 'a1'), withLedger(S0, r1), { status: 'ok', balance: 300 }, withLedger(S0, r1, r1)))))).toBe('violated');
  });
  it('checks foreign changes on every step, even without a cross-store reference', () => {
    expect(kind(storeIsolation.evaluate(ctx({}, [], step(0, earnK1, S0, ok('e1'), withBalance(S1, 'a4', 1001)))))).toBe('violated');
  });
  it('not applicable (unexercised) for same-store and unknown references', () => {
    expect(kind(storeIsolation.evaluate(ctx({}, [], step0)))).toBe('not_applicable');
    expect(kind(storeIsolation.evaluate(ctx({}, [], step(0, earn('s1', 'zz', 5, 'k1'), S0, rejected('unknown_account'), S0))))).toBe('not_applicable');
  });
});

describe('INV-007 earn cancellation', () => {
  // step0: earn k1 100 -> a1=400 (S1, e1). Correct cancel: a1=300, e2 = cancel -100 reversing e1.
  const cancelK1 = cancelEarn('s1', 'a1', 'k1', 'c1');
  const C1 = withLedger(withBalance(S1, 'a1', 300), c('e2', 'a1', 's1', -100, 'e1'));
  const cancelStep = step(1, cancelK1, S1, ok('e2'), C1);
  it('satisfied on a hand-calculated exact reversal', () => {
    expect(kind(cancellationPolicy.evaluate(ctx({}, [step0], cancelStep)))).toBe('satisfied_on_trace');
  });
  it('satisfied when a second cancellation (new key) is rejected, and for an exact replay', () => {
    expect(kind(cancellationPolicy.evaluate(ctx({}, [step0, cancelStep], step(2, cancelEarn('s1', 'a1', 'k1', 'c2'), C1, rejected('already_cancelled'), C1))))).toBe('satisfied_on_trace');
    expect(kind(cancellationPolicy.evaluate(ctx({}, [step0, cancelStep], step(2, cancelK1, C1, ok('e2', true), C1))))).toBe('satisfied_on_trace');
  });
  it('flags a double cancellation (two cancel entries for e1, a1=200)', () => {
    const wrong = withLedger(withBalance(C1, 'a1', 200), c('e3', 'a1', 's1', -100, 'e1'));
    const v = cancellationPolicy.evaluate(ctx({}, [step0, cancelStep], step(2, cancelEarn('s1', 'a1', 'k1', 'c2'), C1, ok('e3'), wrong)));
    expect(v).toMatchObject({ kind: 'violated', expected: { earn: 'e1', maxCancellations: 1 } });
  });
  it('flags a double cancellation even when the second entry omits the reversal reference', () => {
    const wrong = withLedger(withBalance(C1, 'a1', 200), c('e3', 'a1', 's1', -100, null));
    expect(kind(cancellationPolicy.evaluate(ctx({}, [step0, cancelStep], step(2, cancelEarn('s1', 'a1', 'k1', 'c2'), C1, ok('e3'), wrong))))).toBe('violated');
  });
  it.each([['e1', 'satisfied_on_trace'], ['e2', 'violated']])(
    'compares source ID %s for two equally sized earns', (sourceId, expected) => {
      const twoEarns = withLedger(withBalance(S1, 'a1', 500), e('e2', 'a1', 's1', 100));
      const second = step(1, earn('s1', 'a1', 100, 'k2'), S1, ok('e2'), twoEarns);
      const after = withLedger(withBalance(twoEarns, 'a1', 400), c('e3', 'a1', 's1', -100, sourceId));
      expect(kind(cancellationPolicy.evaluate(ctx({}, [step0, second],
        step(2, cancelK1, twoEarns, ok('e3'), after))))).toBe(expected);
    });
  it('reports ambiguous source evidence when the earn step added two candidate rows', () => {
    const ambiguous = withLedger(withBalance(S0, 'a1', 500),
      e('e1', 'a1', 's1', 100), e('e2', 'a1', 's1', 100));
    const first = step(0, earnK1, S0, ok('e1'), ambiguous);
    const after = withLedger(withBalance(ambiguous, 'a1', 400), c('e3', 'a1', 's1', -100, 'e1'));
    expect(kind(cancellationPolicy.evaluate(ctx({}, [first],
      step(1, cancelK1, ambiguous, ok('e3'), after))))).toBe('inconclusive');
  });
  it('allows an unchanged replay after the original cancellation emptied the account', () => {
    const earned = withLedger(withBalance(S0, 'a2', 100), e('e1', 'a2', 's1', 100));
    const first = step(0, earn('s1', 'a2', 100, 'k1'), S0, ok('e1'), earned);
    const action = cancelEarn('s1', 'a2', 'k1', 'c1');
    const empty = withLedger(withBalance(earned, 'a2', 0), c('e2', 'a2', 's1', -100, 'e1'));
    const original = step(1, action, earned, ok('e2'), empty);
    expect(kind(cancellationPolicy.evaluate(ctx({}, [first, original],
      step(2, action, empty, ok('e2', true), empty))))).toBe('satisfied_on_trace');
  });
  it('flags a first cancellation answered ok without any effect (sufficient balance)', () => {
    const v = cancellationPolicy.evaluate(ctx({}, [step0], step(1, cancelK1, S1, ok('e2'), S1)));
    expect(v).toMatchObject({ kind: 'violated', actual: { stateDiff: 'none' } });
  });
  it('flags ok without effect for a different cancel request after the earn was cancelled', () => {
    expect(kind(cancellationPolicy.evaluate(ctx({}, [step0, cancelStep], step(2, cancelEarn('s1', 'a1', 'k1', 'c2'), C1, ok('e2', true), C1))))).toBe('violated');
  });
  it('accepts a rejected first cancellation without effect (sufficient balance)', () => {
    expect(kind(cancellationPolicy.evaluate(ctx({}, [step0], step(1, cancelK1, S1, rejected('unknown_earn'), S1))))).toBe('satisfied_on_trace');
  });
  it('flags a reversal of the wrong amount (earn 100 reversed by -30)', () => {
    const wrong = withLedger(withBalance(S1, 'a1', 370), c('e2', 'a1', 's1', -30, 'e1'));
    expect(kind(cancellationPolicy.evaluate(ctx({}, [step0], step(1, cancelK1, S1, ok('e2'), wrong))))).toBe('violated');
  });
  it('flags a reversal that references a different earn than the requested key', () => {
    // earn k1 100 (e1, 400), earn k2 30 (e2, 430); cancel k1 but the target reverses e2 (-30, a1=400).
    const S2 = withLedger(withBalance(S1, 'a1', 430), e('e2', 'a1', 's1', 30));
    const earnK2 = step(1, earn('s1', 'a1', 30, 'k2'), S1, ok('e2'), S2);
    const wrong = withLedger(withBalance(S2, 'a1', 400), c('e3', 'a1', 's1', -30, 'e2'));
    const v = cancellationPolicy.evaluate(ctx({}, [step0, earnK2], step(2, cancelK1, S2, ok('e3'), wrong)));
    expect(v).toMatchObject({ kind: 'violated', expected: { reversal: -100, balance: 330 } });
  });
  it('satisfied when a would-overdraw cancellation is rejected; flags one that commits', () => {
    // After the earn (400): redeem t2 (250) -> 150, redeem t1 (100) -> 50. Cancelling 100 with 50 would overdraw.
    const R1 = withLedger(withToken(withBalance(S1, 'a1', 150), 't2', 'consumed'), e('e2', 'a1', 's1', -250, 't2'));
    const R2 = withLedger(withToken(withBalance(R1, 'a1', 50), 't1', 'consumed'), e('e3', 'a1', 's1', -100, 't1'));
    const history = [step0, step(1, redeem('s1', 'a1', 't2', 'k1'), S1, ok('e2'), R1), step(2, redeem('s1', 'a1', 't1', 'k2'), R1, ok('e3'), R2)];
    expect(kind(cancellationPolicy.evaluate(ctx({}, history, step(3, cancelK1, R2, rejected('would_overdraw'), R2))))).toBe('satisfied_on_trace');
    expect(kind(cancellationPolicy.evaluate(ctx({}, history, step(3, cancelK1, R2, ok('e4'), R2))))).toBe('violated');
    const overdraw = withLedger(withBalance(R2, 'a1', -50), c('e4', 'a1', 's1', -100, 'e1'));
    const v = cancellationPolicy.evaluate(ctx({}, history, step(3, cancelK1, R2, ok('e4'), overdraw)));
    expect(v).toMatchObject({ kind: 'violated', expected: { balance: 50, earnAmount: 100 } });
  });
  it('boundary: balance exactly equal to the earn amount may be cancelled (a2: 0 -> 100 -> 0)', () => {
    const E = withLedger(withBalance(S0, 'a2', 100), e('e1', 'a2', 's1', 100));
    const earnA2 = step(0, earn('s1', 'a2', 100, 'k1'), S0, ok('e1'), E);
    const after = withLedger(withBalance(E, 'a2', 0), c('e2', 'a2', 's1', -100, 'e1'));
    expect(kind(cancellationPolicy.evaluate(ctx({}, [earnA2], step(1, cancelEarn('s1', 'a2', 'k1', 'c1'), E, ok('e2'), after))))).toBe('satisfied_on_trace');
  });
  it('boundary: one below the earn amount must be rejected (a3: 99 -> 199 -> 99, cancel 100)', () => {
    const E = withLedger(withBalance(S0, 'a3', 199), e('e1', 'a3', 's2', 100));
    const R = withLedger(withToken(withBalance(E, 'a3', 99), 't3', 'consumed'), e('e2', 'a3', 's2', -100, 't3'));
    const history = [step(0, earn('s2', 'a3', 100, 'k1'), S0, ok('e1'), E), step(1, redeem('s2', 'a3', 't3', 'k1'), E, ok('e2'), R)];
    const cancelA3 = cancelEarn('s2', 'a3', 'k1', 'c1');
    expect(kind(cancellationPolicy.evaluate(ctx({}, history, step(2, cancelA3, R, rejected('would_overdraw'), R))))).toBe('satisfied_on_trace');
    const overdrawn = withLedger(withBalance(R, 'a3', -1), c('e3', 'a3', 's2', -100, 'e1'));
    expect(cancellationPolicy.evaluate(ctx({}, history, step(2, cancelA3, R, ok('e3'), overdrawn)))).toMatchObject({ kind: 'violated', expected: { balance: 99, earnAmount: 100 } });
  });
  it('flags a cancellation that commits without any committed earn', () => {
    const wrong = withLedger(withBalance(S0, 'a1', 200), c('e1', 'a1', 's1', -100, null));
    expect(kind(cancellationPolicy.evaluate(ctx({}, [], step(0, cancelK1, S0, ok('e1'), wrong))))).toBe('violated');
  });
  it('flags success without effect when the referenced earn never committed', () => {
    expect(cancellationPolicy.evaluate(ctx({}, [], step(0, cancelK1, S0, ok('e9'), S0))))
      .toMatchObject({ kind: 'violated', actual: { result: { status: 'ok' } } });
  });
  it('not applicable to non-cancellations and to rejected cancellations without an earn', () => {
    expect(kind(cancellationPolicy.evaluate(ctx({}, [], step0)))).toBe('not_applicable');
    expect(kind(cancellationPolicy.evaluate(ctx({}, [], step(0, cancelK1, S0, rejected('unknown_earn'), S0))))).toBe('not_applicable');
  });
});
