import { describe, expect, it } from 'vitest';
import type { Observation, OracleVerdict } from '../../src/core/types.js';
import { canonicalizeState, expectedInitialProjection, standardInitialState, type LedgerEntry, type LedgerResult, type LedgerState } from '../../src/domains/points-ledger/contract.js';
import {
  atomicEntry,
  balanceConservation,
  earnAmount,
  expectedEarn,
  isolation,
  modeSeparation,
  noOverdraft,
  recentHistory,
  rejectionNoEffect,
} from '../../src/domains/points-ledger/oracles.js';

/**
 * Hand-written observations from the policy and the standard initial state
 * (S1 manual: …01=300, …02=0, …03 legacy balance 120 in stamps; S2 rate 333: …01=1000, …04=39;
 * S3 stamp mode: …05; S4 rate 10000: …06=5). "Wrong" observations simulate defective targets.
 */
const initial = standardInitialState();
const S0 = expectedInitialProjection(initial);
type Step = Observation<LedgerState, LedgerResult>;
const P = { maxPurchase: 10_000_000, maxRateBps: 10_000, manualSource: 'manual', rateSource: 'rate' };

const act = (kind: 'earn' | 'use', storeId: string, customerId: string, entered: number) => ({ kind, input: { storeId, customerId, entered } });
const step = (action: ReturnType<typeof act>, result: LedgerResult, after: LedgerState, before: LedgerState = S0): Step => ({
  index: 0, action, before, result, after: canonicalizeState(after),
});
const row = (storeId: string, customerId: string, action: 'earn' | 'use', amount: number, extra: Partial<LedgerEntry> = {}): LedgerEntry => ({
  storeId, customerId, action, amount, source: 'manual', purchaseAmount: null, rateBps: null, ...extra,
});
function edit(state: LedgerState, storeId: string, customerId: string, patch: Partial<LedgerState['customers'][number]>, ...rows: LedgerEntry[]): LedgerState {
  return canonicalizeState({
    customers: state.customers.map((c) => (c.storeId === storeId && c.customerId === customerId ? { ...c, ...patch } : c)),
    ledger: [...state.ledger, ...rows],
  });
}
const ok = (balance: number, amount: number): LedgerResult => ({ status: 'ok', balance, amount });
const rejected: LedgerResult = { status: 'rejected', reason: 'x' };
const evalWith = <P0>(oracle: { evaluate(c: { params: P0; initial: typeof initial; history: readonly Step[]; step: Step }): OracleVerdict }, s: Step, params = {} as P0) =>
  oracle.evaluate({ params, initial, history: [], step: s }).kind;

// A correct manual earn of 50 on S1/…01.
const EARN50 = edit(S0, 'S1', '01000000001', { points: 350, recent: [{ action: 'earn', amount: 50 }] }, row('S1', '01000000001', 'earn', 50));
const good = step(act('earn', 'S1', '01000000001', 50), ok(350, 50), EARN50);

describe('points-ledger oracles accept a correct operation', () => {
  it.each([
    ['conservation', balanceConservation], ['atomic', atomicEntry], ['overdraft', noOverdraft], ['mode', modeSeparation], ['isolation', isolation],
  ] as const)('%s: satisfied', (_, oracle) => expect(evalWith(oracle, good)).toBe('satisfied_on_trace'));
  it('earn amount and recent summary: satisfied', () => {
    expect(evalWith(earnAmount, good, P)).toBe('satisfied_on_trace');
    expect(evalWith(recentHistory, good, { limit: 10 })).toBe('satisfied_on_trace');
  });
});

describe('PL-001 balance conservation', () => {
  it('flags a balance change without its ledger entry', () => {
    expect(evalWith(balanceConservation, step(act('earn', 'S1', '01000000001', 50), ok(350, 50), edit(S0, 'S1', '01000000001', { points: 350 })))).toBe('violated');
  });
  it('flags an entry without the balance change', () => {
    expect(evalWith(balanceConservation, step(act('earn', 'S1', '01000000001', 50), ok(300, 50), edit(S0, 'S1', '01000000001', {}, row('S1', '01000000001', 'earn', 50))))).toBe('violated');
  });
  it('reads a legacy record balance from stamps when points is absent', () => {
    const after = edit(S0, 'S1', '01000000003', { points: 125 }, row('S1', '01000000003', 'earn', 5));
    expect(evalWith(balanceConservation, step(act('earn', 'S1', '01000000003', 5), ok(125, 5), after))).toBe('satisfied_on_trace');
    const wrong = edit(S0, 'S1', '01000000003', { points: 5 }, row('S1', '01000000003', 'earn', 5)); // legacy balance dropped
    expect(evalWith(balanceConservation, step(act('earn', 'S1', '01000000003', 5), ok(5, 5), wrong))).toBe('violated');
  });
});

describe('PL-002 one operation, one entry', () => {
  it('flags two entries for one operation, a removed entry, an unchanged record and a misreported balance', () => {
    const twice = edit(S0, 'S1', '01000000001', { points: 400 }, row('S1', '01000000001', 'earn', 50), row('S1', '01000000001', 'earn', 50));
    expect(evalWith(atomicEntry, step(act('earn', 'S1', '01000000001', 50), ok(400, 50), twice))).toBe('violated');
    expect(evalWith(atomicEntry, step(act('use', 'S1', '01000000001', 1), rejected, S0, EARN50))).toBe('violated');
    expect(evalWith(atomicEntry, step(act('earn', 'S1', '01000000001', 50), ok(300, 50), edit(S0, 'S1', '01000000001', {}, row('S1', '01000000001', 'earn', 50))))).toBe('violated');
    expect(evalWith(atomicEntry, step(act('earn', 'S1', '01000000001', 50), ok(999, 50), EARN50))).toBe('violated');
  });
});

describe('PL-003 no overdraft', () => {
  it('accepts using exactly the balance and flags using more, a negative balance and a wrong deduction', () => {
    const all = edit(S0, 'S1', '01000000001', { points: 0, recent: [{ action: 'use', amount: 300 }] }, row('S1', '01000000001', 'use', 300));
    expect(evalWith(noOverdraft, step(act('use', 'S1', '01000000001', 300), ok(0, 300), all))).toBe('satisfied_on_trace');
    const over = edit(S0, 'S1', '01000000001', { points: -1 }, row('S1', '01000000001', 'use', 301));
    expect(evalWith(noOverdraft, step(act('use', 'S1', '01000000001', 301), ok(-1, 301), over))).toBe('violated');
    const zero = edit(S0, 'S1', '01000000002', { points: 0 }, row('S1', '01000000002', 'use', 1));
    expect(evalWith(noOverdraft, step(act('use', 'S1', '01000000002', 1), ok(0, 1), zero))).toBe('violated');
    const wrong = edit(S0, 'S1', '01000000001', { points: 290 }, row('S1', '01000000001', 'use', 5));
    expect(evalWith(noOverdraft, step(act('use', 'S1', '01000000001', 5), ok(290, 5), wrong))).toBe('violated');
    // a use of 0 must be rejected even though it would deduct "exactly" nothing
    const zeroUse = edit(S0, 'S1', '01000000001', { recent: [{ action: 'use', amount: 0 }] }, row('S1', '01000000001', 'use', 0));
    expect(evalWith(noOverdraft, step(act('use', 'S1', '01000000001', 0), ok(300, 0), zeroUse))).toBe('violated');
  });
});

describe('PL-004 earn amount', () => {
  const s2 = initial.stores[1]!;
  it('computes floor(purchase × rate / 10000) with exact integer arithmetic and the policy bounds', () => {
    expect(expectedEarn(s2, 30, P)).toBeUndefined(); // 30 × 333 / 10000 = 0.999
    expect(expectedEarn(s2, 31, P)).toBe(1);
    expect(expectedEarn(s2, 3000, P)).toBe(99);
    expect(expectedEarn(s2, 10_000_000, P)).toBe(333_000);
    expect(expectedEarn(s2, 10_000_001, P)).toBeUndefined();
    expect(expectedEarn(initial.stores[0]!, 0, P)).toBeUndefined();
    expect(expectedEarn(initial.stores[0]!, 12_345, P)).toBe(12_345);
  });
  it('flags rounding up, a missing purchase/rate record, an accepted zero-point earn and a rejected valid earn', () => {
    const rateRow = (amount: number, purchase: number) => row('S2', '01000000004', 'earn', amount, { source: 'rate', purchaseAmount: purchase, rateBps: 333 });
    const up = edit(S0, 'S2', '01000000004', { points: 40 }, rateRow(1, 30));
    expect(evalWith(earnAmount, step(act('earn', 'S2', '01000000004', 30), ok(40, 1), up), P)).toBe('violated');
    const exact = edit(S0, 'S2', '01000000004', { points: 138 }, rateRow(99, 3000));
    expect(evalWith(earnAmount, step(act('earn', 'S2', '01000000004', 3000), ok(138, 99), exact), P)).toBe('satisfied_on_trace');
    const noPurchase = edit(S0, 'S2', '01000000004', { points: 138 }, row('S2', '01000000004', 'earn', 99, { source: 'rate' }));
    expect(evalWith(earnAmount, step(act('earn', 'S2', '01000000004', 3000), ok(138, 99), noPurchase), P)).toBe('violated');
    expect(evalWith(earnAmount, step(act('earn', 'S1', '01000000001', 50), rejected, S0), P)).toBe('violated');
    expect(evalWith(earnAmount, step(act('earn', 'S1', '01000000001', 0), rejected, S0), P)).toBe('satisfied_on_trace');
  });
});

describe('PL-005 rejection has no effect', () => {
  it('flags a rejected operation that changed state', () => {
    expect(evalWith(rejectionNoEffect, step(act('use', 'S1', '01000000002', 1), rejected, S0))).toBe('satisfied_on_trace');
    expect(evalWith(rejectionNoEffect, step(act('use', 'S1', '01000000001', 999), rejected, edit(S0, 'S1', '01000000001', { recent: [{ action: 'use', amount: 999 }] })))).toBe('violated');
  });
});

describe('PL-006 mode separation', () => {
  it('flags stamp-card changes and point operations accepted on a stamp-mode store', () => {
    const stamps = edit(S0, 'S1', '01000000003', { points: 125, stamps: 0 }, row('S1', '01000000003', 'earn', 5));
    expect(evalWith(modeSeparation, step(act('earn', 'S1', '01000000003', 5), ok(125, 5), stamps))).toBe('violated');
    const onStamp = edit(S0, 'S3', '01000000005', { points: 10 }, row('S3', '01000000005', 'earn', 10));
    expect(evalWith(modeSeparation, step(act('earn', 'S3', '01000000005', 10), ok(10, 10), onStamp))).toBe('violated');
  });
});

describe('PL-007 isolation', () => {
  it('flags changes to the same customer in another store, records created, and acceptance without a record', () => {
    const otherStore = edit(S0, 'S2', '01000000001', { points: 1050 }, row('S2', '01000000001', 'earn', 50));
    expect(evalWith(isolation, step(act('earn', 'S1', '01000000001', 50), ok(1050, 50), otherStore))).toBe('violated');
    const created = canonicalizeState({ ...S0, customers: [...S0.customers, { storeId: 'S2', customerId: '01000000003', record: 'composite', points: 100, stamps: 0, level: 0, coupons: 0, recent: [] }] });
    expect(evalWith(isolation, step(act('earn', 'S2', '01000000003', 100), ok(100, 100), created))).toBe('violated');
    expect(evalWith(isolation, step(act('earn', 'S2', '01000000003', 100), ok(100, 100), S0))).toBe('violated');
    expect(evalWith(isolation, step(act('earn', 'S2', '01000000003', 100), rejected, S0))).toBe('satisfied_on_trace');
    // the right record changes, but the entry is written for the same customer in another store
    const misfiled = edit(S0, 'S1', '01000000001', { points: 350, recent: [{ action: 'earn', amount: 50 }] }, row('S2', '01000000001', 'earn', 50));
    expect(evalWith(isolation, step(act('earn', 'S1', '01000000001', 50), ok(350, 50), misfiled))).toBe('violated');
  });
});

describe('PL-008 recent summary', () => {
  it('flags a missing, wrong or uncapped summary', () => {
    const ten = Array.from({ length: 10 }, () => ({ action: 'earn' as const, amount: 1 }));
    const before = edit(S0, 'S1', '01000000002', { points: 10, recent: ten }, ...ten.map(() => row('S1', '01000000002', 'earn', 1)));
    const capped = edit(before, 'S1', '01000000002', { points: 11, recent: ten }, row('S1', '01000000002', 'earn', 1));
    expect(evalWith(recentHistory, step(act('earn', 'S1', '01000000002', 1), ok(11, 1), capped, before), { limit: 10 })).toBe('satisfied_on_trace');
    const uncapped = edit(before, 'S1', '01000000002', { points: 11, recent: [...ten, { action: 'earn', amount: 1 }] }, row('S1', '01000000002', 'earn', 1));
    expect(evalWith(recentHistory, step(act('earn', 'S1', '01000000002', 1), ok(11, 1), uncapped, before), { limit: 10 })).toBe('violated');
    expect(evalWith(recentHistory, step(act('earn', 'S1', '01000000001', 50), ok(350, 50), edit(S0, 'S1', '01000000001', { points: 350 }, row('S1', '01000000001', 'earn', 50))), { limit: 10 })).toBe('violated');
  });
});
