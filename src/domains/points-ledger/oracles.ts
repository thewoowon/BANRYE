import { z } from 'zod';
import type { Observation, OracleVerdict } from '../../core/types.js';
import { canonicalEquals, canonicalJson } from '../../core/canonical-json.js';
import type { OracleDefinition } from '../../oracle/registry.js';
import { balanceOf, type CustomerProjection, type LedgerAction, type LedgerEntry, type LedgerInitial, type LedgerResult, type LedgerState, type StoreInitial } from './contract.js';

/**
 * Independent oracles for the points-ledger domain. Each judges one step from the engine's own action
 * record, the engine-owned initial fixture and validated projections. They encode rule statements; none
 * imports or mirrors a target implementation.
 */
type Step = Observation<LedgerState, LedgerResult>;
type Ctx<P> = { readonly params: P; readonly initial: LedgerInitial; readonly history: readonly Step[]; readonly step: Step };
type LedgerOracle<P> = OracleDefinition<LedgerState, LedgerResult, LedgerInitial, P> & { evaluate(context: Ctx<P>): OracleVerdict };

const noParams = z.strictObject({});
const satisfied: OracleVerdict = { kind: 'satisfied_on_trace' };
const na = (reason: string): OracleVerdict => ({ kind: 'not_applicable', reason });
const violated = (message: string, expected: unknown, actual: unknown): OracleVerdict => ({ kind: 'violated', message, expected, actual });

// ---- helpers -------------------------------------------------------------------------------------------
const action = (step: Step) => step.action as LedgerAction;
const keyOf = (storeId: string, customerId: string) => `${storeId}\u0000${customerId}`;
const find = (state: LedgerState, storeId: string, customerId: string): CustomerProjection | undefined =>
  state.customers.find((c) => c.storeId === storeId && c.customerId === customerId);
const storeOf = (initial: LedgerInitial, storeId: string): StoreInitial | undefined => initial.stores.find((s) => s.storeId === storeId);
const signed = (e: LedgerEntry) => (e.action === 'earn' ? e.amount : -e.amount);

/** Rows of `a` not matched by an identical row of `b` (multiset difference over whole-row content). */
export function rowsMissingFrom(a: readonly LedgerEntry[], b: readonly LedgerEntry[]): LedgerEntry[] {
  const left = new Map<string, number>();
  for (const row of b) left.set(canonicalJson(row), (left.get(canonicalJson(row)) ?? 0) + 1);
  return a.filter((row) => {
    const k = canonicalJson(row);
    const n = left.get(k) ?? 0;
    if (n === 0) return true;
    left.set(k, n - 1);
    return false;
  });
}
const addedRows = (step: Step) => rowsMissingFrom(step.after.ledger, step.before.ledger);
const removedRows = (step: Step) => rowsMissingFrom(step.before.ledger, step.after.ledger);

function openingBalance(initial: LedgerInitial, storeId: string, customerId: string): number | undefined {
  const c = storeOf(initial, storeId)?.customers.find((x) => x.customerId === customerId);
  return c ? balanceOf(c) : undefined;
}

// ---- ledger conservation --------------------------------------------------------------------------
export const balanceConservation: LedgerOracle<Record<string, never>> = {
  id: 'points-ledger.balance-conservation@1',
  description: 'Every point-store balance equals its opening balance plus its signed ledger entries (earn +, use −).',
  paramsSchema: noParams,
  evaluate({ initial, step }) {
    const mismatches = [];
    for (const c of step.after.customers) {
      if (storeOf(initial, c.storeId)?.mode !== 'point') continue;
      const opening = openingBalance(initial, c.storeId, c.customerId);
      if (opening === undefined) continue; // a record that did not exist initially is judged by isolation
      const sum = step.after.ledger.filter((e) => e.storeId === c.storeId && e.customerId === c.customerId).reduce((a, e) => a + signed(e), 0);
      if (balanceOf(c) !== opening + sum) mismatches.push({ storeId: c.storeId, customerId: c.customerId, balance: balanceOf(c), opening, ledgerSum: sum });
    }
    if (mismatches.length === 0) return satisfied;
    return violated('balance differs from opening balance + signed ledger entries', mismatches.map((m) => ({ ...m, balance: m.opening + m.ledgerSum })), mismatches);
  },
};

// ---- one operation = one record change + one ledger entry ------------------------------------------
export const atomicEntry: LedgerOracle<Record<string, never>> = {
  id: 'points-ledger.atomic-entry@1',
  description: 'An accepted operation changes its record and appends exactly one matching ledger entry; entries are never removed; the reported balance is the recorded one.',
  paramsSchema: noParams,
  evaluate({ step }) {
    const a = action(step);
    const removed = removedRows(step);
    if (removed.length > 0) return violated('ledger entries disappeared', [], removed);
    const result = step.result;
    if (result.status !== 'ok') return na('operation rejected (judged by rejection-no-effect)');
    const added = addedRows(step);
    const { storeId, customerId } = a.input;
    const expectedRow = { storeId, customerId, action: a.kind, amount: result.amount };
    const matching = added.filter((r) => r.storeId === storeId && r.customerId === customerId && r.action === a.kind && r.amount === result.amount);
    if (added.length !== 1 || matching.length !== 1) return violated('accepted operation must append exactly one matching ledger entry', [expectedRow], added);
    const before = find(step.before, storeId, customerId);
    const after = find(step.after, storeId, customerId);
    if (!after || canonicalEquals(before, after)) return violated('accepted operation left its customer record unchanged', 'record changed', after ?? null);
    if (balanceOf(after) !== result.balance) return violated('reported balance differs from the recorded balance', balanceOf(after), result.balance);
    return satisfied;
  },
};

// ---- no overdraft -----------------------------------------------------------------------------------
export const noOverdraft: LedgerOracle<Record<string, never>> = {
  id: 'points-ledger.no-overdraft@1',
  description: 'Point balances never go negative; a use is accepted only for 1 ≤ points ≤ balance at that moment and deducts exactly that.',
  paramsSchema: noParams,
  evaluate({ initial, step }) {
    const negative = step.after.customers.filter((c) => storeOf(initial, c.storeId)?.mode === 'point' && balanceOf(c) < 0);
    if (negative.length > 0) return violated('negative point balance', '>= 0', negative.map((c) => ({ storeId: c.storeId, customerId: c.customerId, balance: balanceOf(c) })));
    const a = action(step);
    if (a.kind !== 'use') return satisfied;
    if (step.result.status !== 'ok') return satisfied;
    const before = find(step.before, a.input.storeId, a.input.customerId);
    const after = find(step.after, a.input.storeId, a.input.customerId);
    if (!before || !after) return satisfied; // unknown records: isolation
    const balance = balanceOf(before);
    if (a.input.entered < 1 || a.input.entered > balance) return violated('use accepted outside 1..balance', `rejected (balance ${balance})`, { entered: a.input.entered, result: step.result });
    if (step.result.amount !== a.input.entered || balanceOf(after) !== balance - a.input.entered)
      return violated('use must deduct exactly the entered points', { amount: a.input.entered, balance: balance - a.input.entered }, { amount: step.result.amount, balance: balanceOf(after) });
    return satisfied;
  },
};

// ---- earn amount ------------------------------------------------------------------------------------
const earnParams = z.strictObject({
  maxPurchase: z.number().int().min(1),
  maxRateBps: z.number().int().min(1),
  manualSource: z.string().min(1),
  rateSource: z.string().min(1),
});
type EarnParams = z.infer<typeof earnParams>;

/** The points an earn should apply, or undefined when it must be rejected. */
export function expectedEarn(store: StoreInitial, entered: number, p: EarnParams): number | undefined {
  if (!Number.isSafeInteger(entered) || entered < 1) return undefined;
  if (store.earnMode === 'manual' || store.rateBps <= 0) return entered;
  if (entered > p.maxPurchase || store.rateBps > p.maxRateBps) return undefined;
  const points = Number((BigInt(entered) * BigInt(store.rateBps)) / 10_000n);
  return points >= 1 ? points : undefined;
}

export const earnAmount: LedgerOracle<EarnParams> = {
  id: 'points-ledger.earn-amount@1',
  description:
    'On a point store: a manual earn applies the entered points (≥1); a rate earn applies ⌊purchase × rate / 10000⌋ for a purchase in 1..maxPurchase and records the purchase and rate; an earn yielding no points is rejected; a valid earn for an existing record is accepted.',
  paramsSchema: earnParams,
  evaluate({ params, initial, step }) {
    const a = action(step);
    if (a.kind !== 'earn') return na('not an earn');
    const store = storeOf(initial, a.input.storeId);
    if (!store || store.mode !== 'point') return na('not a point store');
    if (!find(step.before, a.input.storeId, a.input.customerId)) return na('no record for this customer in this store (isolation)');
    const expected = expectedEarn(store, a.input.entered, params);
    const rate = store.earnMode === 'rate' && store.rateBps > 0;
    if (expected === undefined) {
      if (step.result.status === 'ok') return violated('earn accepted although it yields no valid points', 'rejected', { entered: a.input.entered, result: step.result });
      return satisfied;
    }
    if (step.result.status !== 'ok') return violated('valid earn was rejected', { amount: expected }, step.result);
    if (step.result.amount !== expected) return violated('earn applied a different amount', expected, step.result.amount);
    const row = addedRows(step).find((r) => r.storeId === a.input.storeId && r.customerId === a.input.customerId && r.action === 'earn');
    if (row) {
      const want = rate
        ? { amount: expected, source: params.rateSource, purchaseAmount: a.input.entered, rateBps: store.rateBps }
        : { amount: expected, source: params.manualSource, purchaseAmount: null, rateBps: null };
      const got = { amount: row.amount, source: row.source, purchaseAmount: row.purchaseAmount, rateBps: row.rateBps };
      if (!canonicalEquals(want, got)) return violated('earn ledger entry does not record how the points were computed', want, got);
    }
    return satisfied;
  },
};

// ---- rejection has no effect ---------------------------------------------------------------------------------
export const rejectionNoEffect: LedgerOracle<Record<string, never>> = {
  id: 'points-ledger.rejection-no-effect@1',
  description: 'A rejected operation leaves every record and the ledger unchanged.',
  paramsSchema: noParams,
  evaluate({ step }) {
    if (step.result.status !== 'rejected') return na('operation accepted');
    if (canonicalEquals(step.before, step.after)) return satisfied;
    return violated('rejected operation changed the state', step.before, step.after);
  },
};

// ---- mode separation ------------------------------------------------------------------------------------
export const modeSeparation: LedgerOracle<Record<string, never>> = {
  id: 'points-ledger.mode-separation@1',
  description: 'Point operations never change stamps, level or coupons of any record, and never apply on a stamp-mode store.',
  paramsSchema: noParams,
  evaluate({ initial, step }) {
    const a = action(step);
    const changed = step.after.customers.flatMap((c) => {
      const b = find(step.before, c.storeId, c.customerId);
      if (!b) return [];
      const was = { stamps: b.stamps, level: b.level, coupons: b.coupons };
      const now = { stamps: c.stamps, level: c.level, coupons: c.coupons };
      return canonicalEquals(was, now) ? [] : [{ storeId: c.storeId, customerId: c.customerId, before: was, after: now }];
    });
    if (changed.length > 0) return violated('point operation changed stamp-card fields', 'unchanged', changed);
    if (storeOf(initial, a.input.storeId)?.mode === 'stamp' && step.result.status === 'ok')
      return violated('point operation accepted on a stamp-mode store', 'rejected', step.result);
    return satisfied;
  },
};

// ---- store / customer isolation ----------------------------------------------------------------------------
export const isolation: LedgerOracle<Record<string, never>> = {
  id: 'points-ledger.isolation@1',
  description:
    'An operation on (store, customer) changes no other record, appends entries only for that store and customer, creates or deletes no records, and is rejected when that store has no record for the customer.',
  paramsSchema: noParams,
  evaluate({ step }) {
    const a = action(step);
    const target = keyOf(a.input.storeId, a.input.customerId);
    const keys = (s: LedgerState) => s.customers.map((c) => `${keyOf(c.storeId, c.customerId)}\u0000${c.record}`).sort();
    if (!canonicalEquals(keys(step.before), keys(step.after))) return violated('records were created or deleted', keys(step.before), keys(step.after));
    const others = step.after.customers.filter((c) => keyOf(c.storeId, c.customerId) !== target && !canonicalEquals(c, find(step.before, c.storeId, c.customerId)));
    if (others.length > 0) return violated('operation changed another record', 'unchanged', others);
    const foreign = addedRows(step).filter((r) => keyOf(r.storeId, r.customerId) !== target);
    if (foreign.length > 0) return violated('ledger entries appended for another store or customer', [], foreign);
    if (!find(step.before, a.input.storeId, a.input.customerId) && step.result.status === 'ok')
      return violated('operation accepted for a customer without a record in that store', 'rejected', step.result);
    return satisfied;
  },
};

// ---- recent-history summary --------------------------------------------------------------------------------
const recentParams = z.strictObject({ limit: z.number().int().min(1).max(1000) });
export const recentHistory: LedgerOracle<z.infer<typeof recentParams>> = {
  id: 'points-ledger.recent-history@1',
  description: 'After an accepted operation the record summary starts with that operation (points applied), followed by the previous summary, capped at the limit.',
  paramsSchema: recentParams,
  evaluate({ params, step }) {
    if (step.result.status !== 'ok') return na('operation rejected');
    const a = action(step);
    const before = find(step.before, a.input.storeId, a.input.customerId);
    const after = find(step.after, a.input.storeId, a.input.customerId);
    if (!before || !after) return na('no record (isolation)');
    const expected = [{ action: a.kind, amount: step.result.amount }, ...before.recent].slice(0, params.limit);
    if (canonicalEquals(expected, after.recent)) return satisfied;
    return violated('recent summary does not reflect the operation', expected, after.recent);
  },
};

export const pointsLedgerOracles = [balanceConservation, atomicEntry, noOverdraft, earnAmount, rejectionNoEffect, modeSeparation, isolation, recentHistory];
