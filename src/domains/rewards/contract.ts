import { z } from 'zod';
import { canonicalJson } from '../../core/canonical-json.js';

/**
 * Observation contract for the SYNTHETIC loyalty-rewards domain (contract v2).
 *
 * This is a manually specified synthetic system. It is NOT the Pointo source or
 * its requirements. Every target adapter for this domain must report state and
 * results in exactly these shapes; anything else is an invalid observation.
 *
 * Synthetic policy (documented in docs/rewards-domain.md and the spec assumptions):
 * - Points are integers. Earn amount must be in [1, MAX_EARN_AMOUNT].
 * - Accounts and reward tokens are scoped to one store.
 * - Idempotency scope = (storeId, accountId, operation, requestKey). A key binds
 *   only when its request commits. Same scope + identical payload after commit →
 *   replay: original result, `replayed: true`, no state change. Same scope +
 *   different payload → rejected `idempotency_conflict`, no state change.
 * - A reward token can be consumed once; redemption debits `cost` points.
 * - Rejected operations leave the domain projection unchanged.
 * - (v2) cancelEarn reverses one committed earn, identified by the earn's request key
 *   within the same store/account. An earn can be cancelled at most once; a reversal
 *   that would make the balance negative is rejected (`would_overdraw`). The reversal is
 *   a ledger entry of kind `cancel` with amount = -(earn amount) and `reverses` = the
 *   earn's entryId. Cancellation does not change reward-token state.
 */
export const DOMAIN_ID = 'rewards';
export const CONTRACT_VERSION = '2';
export const MAX_EARN_AMOUNT = 100_000;

export const idSchema = z
  .string()
  .min(1)
  .max(64)
  .regex(/^[A-Za-z0-9_-]+$/);
const points = z.number().int().min(Number.MIN_SAFE_INTEGER).max(Number.MAX_SAFE_INTEGER);

// ---- engine-owned initial fixture -------------------------------------------------
export const initialSchema = z.strictObject({
  stores: z
    .array(
      z.strictObject({
        storeId: idSchema,
        accounts: z.array(z.strictObject({ accountId: idSchema, openingBalance: z.number().int().min(0).max(1e9) })),
        tokens: z.array(z.strictObject({ tokenId: idSchema, cost: z.number().int().min(1).max(1e9) })),
      }),
    )
    .min(1),
});
export type RewardsInitial = z.infer<typeof initialSchema>;

// ---- actions --------------------------------------------------------------------
export const earnInput = z.strictObject({
  storeId: idSchema,
  accountId: idSchema,
  // Any safe integer is allowed at the action boundary so invalid-amount rejection
  // paths can be exercised; the policy range is enforced by the target.
  amount: points,
  requestKey: idSchema,
});
export const redeemInput = z.strictObject({
  storeId: idSchema,
  accountId: idSchema,
  tokenId: idSchema,
  requestKey: idSchema,
});
export const queryInput = z.strictObject({ storeId: idSchema, accountId: idSchema });
export const cancelEarnInput = z.strictObject({
  storeId: idSchema,
  accountId: idSchema,
  /** Request key of the earn being reversed (earn idempotency scope of the same store/account). */
  earnRequestKey: idSchema,
  requestKey: idSchema,
});

export const actionSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('earn'), input: earnInput }),
  z.strictObject({ kind: z.literal('redeem'), input: redeemInput }),
  z.strictObject({ kind: z.literal('query'), input: queryInput }),
  z.strictObject({ kind: z.literal('cancelEarn'), input: cancelEarnInput }),
]);
export type RewardsAction = z.infer<typeof actionSchema>;

// ---- state projection -------------------------------------------------------------
export const accountProjection = z.strictObject({ storeId: idSchema, accountId: idSchema, balance: points });
export const ledgerEntryProjection = z.strictObject({
  entryId: idSchema,
  storeId: idSchema,
  accountId: idSchema,
  kind: z.enum(['earn', 'redeem', 'cancel']),
  /** Signed: earn > 0, redeem < 0, cancel < 0. */
  amount: points,
  tokenId: idSchema.nullable(),
  /** For `cancel`: entryId of the reversed earn entry; otherwise null. */
  reverses: idSchema.nullable(),
});
export const tokenProjection = z.strictObject({
  storeId: idSchema,
  tokenId: idSchema,
  cost: points,
  status: z.enum(['available', 'consumed']),
});
/**
 * Canonical domain projection. Incidental data (request logs, ID counters,
 * idempotency caches, timestamps) is excluded by contract; INV-008 compares
 * exactly this projection.
 */
export const stateSchema = z.strictObject({
  accounts: z.array(accountProjection),
  ledger: z.array(ledgerEntryProjection),
  tokens: z.array(tokenProjection),
});
export type RewardsState = z.infer<typeof stateSchema>;
export type LedgerEntry = z.infer<typeof ledgerEntryProjection>;

// ---- results --------------------------------------------------------------------
export const resultSchema = z.union([
  z.strictObject({ status: z.literal('ok'), entryId: idSchema, replayed: z.boolean() }),
  z.strictObject({ status: z.literal('ok'), balance: points }),
  z.strictObject({ status: z.literal('rejected'), reason: z.string().min(1).max(100) }),
]);
export type RewardsResult = z.infer<typeof resultSchema>;

export function canonicalizeState(state: RewardsState): RewardsState {
  const byKey = <T>(key: (t: T) => string) => (a: T, b: T) => (key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : 0);
  return {
    accounts: [...state.accounts].sort(byKey((a) => `${a.storeId}\u0000${a.accountId}`)),
    // The contract defines no ledger order, so observations are canonicalized: rows sorted by store, then
    // entryId, then full content (a total order over content, so duplicate rows are kept and order-only
    // differences never count as a state change). Evidence therefore shows this order, not commit order.
    ledger: state.ledger
      .map((entry) => ({ entry, key: `${entry.storeId}\u0000${entry.entryId}\u0000${canonicalJson(entry)}` }))
      .sort(byKey((row) => row.key))
      .map((row) => row.entry),
    tokens: [...state.tokens].sort(byKey((t) => `${t.storeId}\u0000${t.tokenId}`)),
  };
}

export function expectedInitialProjection(initial: RewardsInitial): RewardsState {
  return canonicalizeState({
    accounts: initial.stores.flatMap((s) =>
      s.accounts.map((a) => ({ storeId: s.storeId, accountId: a.accountId, balance: a.openingBalance })),
    ),
    ledger: [],
    tokens: initial.stores.flatMap((s) =>
      s.tokens.map((t) => ({ storeId: s.storeId, tokenId: t.tokenId, cost: t.cost, status: 'available' as const })),
    ),
  });
}

/**
 * The standard synthetic initial fixture: two stores, two accounts per store.
 * Boundary design (chosen from the policy, not from any implementation):
 * - a2 holds 0 points (zero-balance redemption must be rejected);
 * - a3 holds 99 points against a 100-point token (one-below boundary);
 * - a4 holds exactly 2 x t4 cost (repeat consumption is affordable).
 */
export function standardInitialState(): RewardsInitial {
  return {
    stores: [
      {
        storeId: 's1',
        accounts: [
          { accountId: 'a1', openingBalance: 300 },
          { accountId: 'a2', openingBalance: 0 },
        ],
        tokens: [
          { tokenId: 't1', cost: 100 },
          { tokenId: 't2', cost: 250 },
        ],
      },
      {
        storeId: 's2',
        accounts: [
          { accountId: 'a3', openingBalance: 99 },
          { accountId: 'a4', openingBalance: 1000 },
        ],
        tokens: [
          { tokenId: 't3', cost: 100 },
          { tokenId: 't4', cost: 500 },
        ],
      },
    ],
  };
}
