import { z } from 'zod';
import { canonicalJson } from '../../core/canonical-json.js';

/**
 * Observation contract for the `points-ledger` domain (contract v1): store-scoped customer point balances
 * changed by staff through two operations, `earn` and `use`, each recorded as one ledger entry.
 *
 * The domain describes an external system's observable state; it contains no implementation. A target
 * adapter maps its own storage to exactly these shapes (docs/points-ledger-domain.md):
 * - a store runs in `point` mode (balances) or `stamp` mode (stamp card; earn/use do not apply);
 *   a point store earns either the `manual` amount entered, or at a `rate` (basis points) of an entered
 *   purchase amount;
 * - a customer record belongs to one store. `record` distinguishes the current record layout from a
 *   `legacy` one. A record whose `points` is absent (null) holds its point balance in `stamps`
 *   (records created before balances moved to their own field);
 * - `recent` is the record's newest-first summary of its latest operations;
 * - ledger entries carry the store, the customer, the operation, the points applied and, for rate earns,
 *   the purchase amount and the rate used. Entry order and identifiers are not part of the contract.
 *
 * Contract v2 adds `concurrent`: 2–4 earn/use operations submitted at the same moment (as from several
 * devices). Each operation reports its own result; an operation the target could not complete (for example
 * a transaction that gave up under contention) is reported as `failed`, distinct from a policy rejection.
 */
export const DOMAIN_ID = 'points-ledger';
export const CONTRACT_VERSION = '2';

export const idSchema = z
  .string()
  .min(1)
  .max(64)
  .regex(/^[A-Za-z0-9_-]+$/);
const int = z.number().int().min(Number.MIN_SAFE_INTEGER).max(Number.MAX_SAFE_INTEGER);

// ---- engine-owned initial fixture -------------------------------------------------
export const customerInitial = z.strictObject({
  customerId: idSchema,
  record: z.enum(['composite', 'legacy']),
  points: z.number().int().min(0).max(1e12).nullable(),
  stamps: z.number().int().min(0).max(1e9),
  level: z.number().int().min(0).max(1e6),
  coupons: z.number().int().min(0).max(1e6),
});
export const storeInitial = z.strictObject({
  storeId: idSchema,
  mode: z.enum(['point', 'stamp']),
  earnMode: z.enum(['manual', 'rate']),
  rateBps: z.number().int().min(0).max(100_000),
  customers: z.array(customerInitial),
});
export const initialSchema = z
  .strictObject({ stores: z.array(storeInitial).min(1) })
  .superRefine((value, ctx) => {
    const legacy = value.stores.flatMap((s) => s.customers.filter((c) => c.record === 'legacy').map((c) => c.customerId));
    if (new Set(legacy).size !== legacy.length) ctx.addIssue({ code: 'custom', message: 'legacy records are keyed by customer id alone: ids must be unique' });
    for (const s of value.stores) {
      const ids = s.customers.map((c) => c.customerId);
      if (new Set(ids).size !== ids.length) ctx.addIssue({ code: 'custom', message: `store ${s.storeId}: one record per customer` });
    }
  });
export type LedgerInitial = z.infer<typeof initialSchema>;
export type StoreInitial = z.infer<typeof storeInitial>;

// ---- actions --------------------------------------------------------------------
/** Any safe integer is allowed at the boundary so rejection paths are exercised; validity is the target's job. */
export const operationInput = z.strictObject({ storeId: idSchema, customerId: idSchema, entered: int });
export const batchOperation = operationInput.extend({ kind: z.enum(['earn', 'use']) });
export const MAX_BATCH = 4;
export const actionSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('earn'), input: operationInput }),
  z.strictObject({ kind: z.literal('use'), input: operationInput }),
  z.strictObject({ kind: z.literal('concurrent'), input: z.strictObject({ ops: z.array(batchOperation).min(2).max(MAX_BATCH) }) }),
]);
export type LedgerAction = z.infer<typeof actionSchema>;
export type SingleAction = Extract<LedgerAction, { kind: 'earn' | 'use' }>;
export type BatchOperation = z.infer<typeof batchOperation>;

// ---- state projection -------------------------------------------------------------
export const recentEntry = z.strictObject({ action: z.enum(['earn', 'use']), amount: int });
export const customerProjection = z.strictObject({
  storeId: idSchema,
  customerId: idSchema,
  record: z.enum(['composite', 'legacy']),
  points: int.nullable(),
  stamps: int,
  level: int,
  coupons: int,
  recent: z.array(recentEntry).max(1000),
});
export const ledgerEntry = z.strictObject({
  storeId: idSchema,
  customerId: idSchema,
  action: z.enum(['earn', 'use']),
  amount: int,
  source: z.string().max(64).nullable(),
  purchaseAmount: int.nullable(),
  rateBps: int.nullable(),
});
export const stateSchema = z.strictObject({
  customers: z.array(customerProjection),
  ledger: z.array(ledgerEntry),
});
export type LedgerState = z.infer<typeof stateSchema>;
export type CustomerProjection = z.infer<typeof customerProjection>;
export type LedgerEntry = z.infer<typeof ledgerEntry>;

// ---- results --------------------------------------------------------------------
const okResult = z.strictObject({ status: z.literal('ok'), balance: int, amount: int });
const rejectedResult = z.strictObject({ status: z.literal('rejected'), reason: z.string().min(1).max(100) });
const failedResult = z.strictObject({ status: z.literal('failed'), reason: z.string().min(1).max(200) });
export const operationResultSchema = z.union([okResult, rejectedResult, failedResult]);
export const resultSchema = z.union([
  okResult,
  rejectedResult,
  z.strictObject({ status: z.literal('batch'), results: z.array(operationResultSchema).min(2).max(MAX_BATCH) }),
]);
export type LedgerResult = z.infer<typeof resultSchema>;
export type OperationResult = z.infer<typeof operationResultSchema>;

const byKey =
  <T>(key: (t: T) => string) =>
  (a: T, b: T) =>
    key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : 0;

export function canonicalizeState(state: LedgerState): LedgerState {
  return {
    customers: [...state.customers].sort(byKey((c) => `${c.storeId}\u0000${c.customerId}\u0000${c.record}`)),
    // No entry order or identifier in the contract: rows are sorted by full content (duplicates kept).
    ledger: [...state.ledger].sort(byKey((e) => canonicalJson(e))),
  };
}

export function expectedInitialProjection(initial: LedgerInitial): LedgerState {
  return canonicalizeState({
    customers: initial.stores.flatMap((s) =>
      s.customers.map((c) => ({ storeId: s.storeId, customerId: c.customerId, record: c.record, points: c.points, stamps: c.stamps, level: c.level, coupons: c.coupons, recent: [] })),
    ),
    ledger: [],
  });
}

/** Point balance of a record: `points`, or `stamps` for a record without a points field. */
export function balanceOf(c: { points: number | null; stamps: number }): number {
  return c.points ?? c.stamps;
}

/**
 * Standard synthetic initial state. Boundaries chosen from the policy (not from any implementation):
 * - S1 (point, manual): a funded record, a zero-balance record, a legacy record whose balance is in stamps;
 * - S2 (point, rate 3.33%): the same customer id as in S1 (isolation), a record one point short of 40;
 *   rate 333 makes 30 → 0 points and 31 → 1 point (floor boundary);
 * - S3 (stamp mode): earn/use must not apply;
 * - S4 (point, rate 100%): the rate upper bound.
 */
export function standardInitialState(): LedgerInitial {
  return {
    stores: [
      {
        storeId: 'S1',
        mode: 'point',
        earnMode: 'manual',
        rateBps: 0,
        customers: [
          { customerId: '01000000001', record: 'composite', points: 300, stamps: 0, level: 2, coupons: 1 },
          { customerId: '01000000002', record: 'composite', points: 0, stamps: 0, level: 0, coupons: 0 },
          { customerId: '01000000003', record: 'legacy', points: null, stamps: 120, level: 1, coupons: 0 },
        ],
      },
      {
        storeId: 'S2',
        mode: 'point',
        earnMode: 'rate',
        rateBps: 333,
        customers: [
          { customerId: '01000000001', record: 'composite', points: 1000, stamps: 0, level: 0, coupons: 0 },
          { customerId: '01000000004', record: 'composite', points: 39, stamps: 0, level: 0, coupons: 0 },
        ],
      },
      {
        storeId: 'S3',
        mode: 'stamp',
        earnMode: 'manual',
        rateBps: 0,
        customers: [{ customerId: '01000000005', record: 'composite', points: null, stamps: 7, level: 3, coupons: 2 }],
      },
      {
        storeId: 'S4',
        mode: 'point',
        earnMode: 'rate',
        rateBps: 10_000,
        customers: [{ customerId: '01000000006', record: 'composite', points: 5, stamps: 0, level: 0, coupons: 0 }],
      },
    ],
  };
}
