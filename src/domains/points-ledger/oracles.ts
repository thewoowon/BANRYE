import { z } from 'zod';
import type { Observation, OracleVerdict } from '../../core/types.js';
import { canonicalEquals, canonicalJson } from '../../core/canonical-json.js';
import type { OracleDefinition } from '../../oracle/registry.js';
import {
  balanceOf,
  type BatchOperation,
  type CustomerProjection,
  type LedgerAction,
  type LedgerEntry,
  type LedgerInitial,
  type LedgerResult,
  type LedgerState,
  type OperationResult,
  type SingleAction,
  type StoreInitial,
} from './contract.js';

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
/** The step's action when it is a single earn/use; undefined for a concurrent batch. */
const single = (step: Step): SingleAction | undefined => {
  const a = action(step);
  return a.kind === 'concurrent' ? undefined : a;
};
/** Every operation of the step with its own result (one for earn/use, 2–4 for a concurrent batch). */
function opsOf(step: Step): { op: BatchOperation; result: OperationResult }[] {
  const a = action(step);
  const result = step.result;
  if (a.kind !== 'concurrent') return result.status === 'batch' ? [] : [{ op: { kind: a.kind, ...a.input }, result }];
  if (result.status !== 'batch' || result.results.length !== a.input.ops.length) return [];
  return a.input.ops.map((op, i) => ({ op, result: result.results[i]! }));
}
const BATCH_NA = na('concurrent batch (judged by points-ledger.serializable)');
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
    const a = action(step) as SingleAction;
    const removed = removedRows(step);
    if (removed.length > 0) return violated('ledger entries disappeared', [], removed);
    if (!single(step)) return BATCH_NA;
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
    const a = single(step);
    if (a?.kind !== 'use') return satisfied;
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
export function expectedEarn(store: StoreInitial, entered: number, p: Pick<EarnParams, 'maxPurchase' | 'maxRateBps'>): number | undefined {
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
    const a = single(step);
    if (!a) return BATCH_NA;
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
    if (!single(step)) return BATCH_NA;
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
    const changed = step.after.customers.flatMap((c) => {
      const b = find(step.before, c.storeId, c.customerId);
      if (!b) return [];
      const was = { stamps: b.stamps, level: b.level, coupons: b.coupons };
      const now = { stamps: c.stamps, level: c.level, coupons: c.coupons };
      return canonicalEquals(was, now) ? [] : [{ storeId: c.storeId, customerId: c.customerId, before: was, after: now }];
    });
    if (changed.length > 0) return violated('point operation changed stamp-card fields', 'unchanged', changed);
    const accepted = opsOf(step).filter(({ op, result }) => storeOf(initial, op.storeId)?.mode === 'stamp' && result.status === 'ok');
    if (accepted.length > 0) return violated('point operation accepted on a stamp-mode store', 'rejected', accepted);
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
    const ops = opsOf(step);
    const targets = new Set(ops.map(({ op }) => keyOf(op.storeId, op.customerId)));
    const keys = (s: LedgerState) => s.customers.map((c) => `${keyOf(c.storeId, c.customerId)}\u0000${c.record}`).sort();
    if (!canonicalEquals(keys(step.before), keys(step.after))) return violated('records were created or deleted', keys(step.before), keys(step.after));
    const others = step.after.customers.filter((c) => !targets.has(keyOf(c.storeId, c.customerId)) && !canonicalEquals(c, find(step.before, c.storeId, c.customerId)));
    if (others.length > 0) return violated('operation changed another record', 'unchanged', others);
    const foreign = addedRows(step).filter((r) => !targets.has(keyOf(r.storeId, r.customerId)));
    if (foreign.length > 0) return violated('ledger entries appended for another store or customer', [], foreign);
    const orphans = ops.filter(({ op, result }) => !find(step.before, op.storeId, op.customerId) && result.status === 'ok');
    if (orphans.length > 0) return violated('operation accepted for a customer without a record in that store', 'rejected', orphans);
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
    const a = single(step);
    if (!a) return BATCH_NA;
    if (step.result.status !== 'ok') return na('operation rejected');
    const before = find(step.before, a.input.storeId, a.input.customerId);
    const after = find(step.after, a.input.storeId, a.input.customerId);
    if (!before || !after) return na('no record (isolation)');
    const expected = [{ action: a.kind, amount: step.result.amount }, ...before.recent].slice(0, params.limit);
    if (canonicalEquals(expected, after.recent)) return satisfied;
    return violated('recent summary does not reflect the operation', expected, after.recent);
  },
};

// ---- concurrent batches are serializable ----------------------------------------------------------------------
const serialParams = z.strictObject({
  maxPurchase: z.number().int().min(1),
  maxRateBps: z.number().int().min(1),
  limit: z.number().int().min(1).max(1000),
  /** Whether an operation may report `failed` (target could not complete it, e.g. contention). It must still have no effect. */
  allowFailed: z.boolean(),
});
type SerialParams = z.infer<typeof serialParams>;
type ExpectedOutcome = { status: 'ok'; amount: number; balance: number } | { status: 'rejected' } | { status: 'skipped' };
type Replay = { outcomes: ExpectedOutcome[]; records: Map<string, { balance: number; recent: CustomerProjection['recent'] }>; rows: string[] };

const rowKey = (r: { storeId: string; customerId: string; action: string; amount: number }) =>
  canonicalJson({ storeId: r.storeId, customerId: r.customerId, action: r.action, amount: r.amount });

/**
 * Applies the batch one operation at a time in `order`, from the step's before-projection, under the policy
 * (the same rule statements as earn-amount, no-overdraft, isolation, mode-separation and recent-history).
 * Operations the target reported as `failed` are skipped: they must have had no effect.
 */
export function replayInOrder(order: readonly number[], ops: readonly BatchOperation[], results: readonly OperationResult[], before: LedgerState, initial: LedgerInitial, p: SerialParams): Replay {
  const records = new Map<string, { balance: number; recent: CustomerProjection['recent'] }>();
  for (const op of ops) {
    const c = find(before, op.storeId, op.customerId);
    if (c) records.set(keyOf(op.storeId, op.customerId), { balance: balanceOf(c), recent: [...c.recent] });
  }
  const outcomes: ExpectedOutcome[] = ops.map(() => ({ status: 'skipped' }));
  const rows: string[] = [];
  for (const i of order) {
    const op = ops[i]!;
    if (results[i]?.status === 'failed') continue;
    const store = storeOf(initial, op.storeId);
    const record = records.get(keyOf(op.storeId, op.customerId));
    let amount: number | undefined;
    if (store?.mode === 'point' && record) {
      if (op.kind === 'earn') amount = expectedEarn(store, op.entered, p);
      else if (op.entered >= 1 && op.entered <= record.balance) amount = op.entered;
    }
    if (amount === undefined || !record) {
      outcomes[i] = { status: 'rejected' };
      continue;
    }
    record.balance += op.kind === 'earn' ? amount : -amount;
    record.recent = [{ action: op.kind, amount }, ...record.recent].slice(0, p.limit);
    rows.push(rowKey({ storeId: op.storeId, customerId: op.customerId, action: op.kind, amount }));
    outcomes[i] = { status: 'ok', amount, balance: record.balance };
  }
  return { outcomes, records, rows: rows.sort() };
}

function permutations(n: number): number[][] {
  if (n <= 1) return [[0].slice(0, n)];
  return permutations(n - 1).flatMap((p) => Array.from({ length: n }, (_, at) => [...p.slice(0, at), n - 1, ...p.slice(at)]));
}

function explains(replay: Replay, results: readonly OperationResult[], step: Step): boolean {
  for (let i = 0; i < results.length; i += 1) {
    const want = replay.outcomes[i]!;
    const got = results[i]!;
    if (want.status === 'skipped') continue;
    if (want.status === 'rejected' ? got.status !== 'rejected' : got.status !== 'ok' || got.amount !== want.amount || got.balance !== want.balance) return false;
  }
  for (const [key, want] of replay.records) {
    const [storeId, customerId] = key.split('\u0000') as [string, string];
    const after = find(step.after, storeId, customerId);
    if (!after || balanceOf(after) !== want.balance || !canonicalEquals(after.recent, want.recent)) return false;
  }
  const added = addedRows(step).map(rowKey).sort();
  return removedRows(step).length === 0 && canonicalEquals(added, replay.rows);
}

export const serializable: LedgerOracle<SerialParams> = {
  id: 'points-ledger.serializable@1',
  description:
    'Operations submitted concurrently behave as if applied one at a time in some order: every result (accept/reject, points, reported balance), each record balance and recent summary, and the appended ledger entries match that order under the policy; an operation reported as failed has no effect.',
  paramsSchema: serialParams,
  evaluate({ params, initial, step }) {
    const a = action(step);
    if (a.kind !== 'concurrent') return na('single operation');
    const result = step.result;
    if (result.status !== 'batch' || result.results.length !== a.input.ops.length)
      return violated('concurrent batch must report one result per operation', a.input.ops.length, result);
    const { ops } = a.input;
    const results = result.results;
    const failed = results.filter((r) => r.status === 'failed');
    if (failed.length > 0 && !params.allowFailed) return violated('operation failed under concurrency', 'every operation completes (accepted or rejected)', failed);
    for (const order of permutations(ops.length)) if (explains(replayInOrder(order, ops, results, step.before, initial, params), results, step)) return satisfied;
    const asSubmitted = replayInOrder(ops.map((_, i) => i), ops, results, step.before, initial, params);
    const project = (r: Replay) => ({ results: r.outcomes, records: Object.fromEntries([...r.records].map(([k, v]) => [k.replace('\u0000', '/'), v])), entries: r.rows.map((x) => JSON.parse(x) as unknown) });
    const actualRecords = Object.fromEntries(
      [...asSubmitted.records.keys()].map((k) => {
        const [storeId, customerId] = k.split('\u0000') as [string, string];
        const c = find(step.after, storeId, customerId);
        return [`${storeId}/${customerId}`, c ? { balance: balanceOf(c), recent: c.recent } : null];
      }),
    );
    return violated(
      `no one-at-a-time order of the ${ops.length} concurrent operations explains the results and the state (expected shows the submitted order)`,
      project(asSubmitted),
      { results, records: actualRecords, entries: addedRows(step).map((r) => JSON.parse(rowKey(r)) as unknown), removed: removedRows(step) },
    );
  },
};

export const pointsLedgerOracles = [balanceConservation, atomicEntry, noOverdraft, earnAmount, rejectionNoEffect, modeSeparation, isolation, recentHistory, serializable];
