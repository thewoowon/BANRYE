import fc, { type Arbitrary } from 'fast-check';
import type { Action } from '../../core/types.js';
import { MAX_EARN_AMOUNT, type RewardsInitial } from './contract.js';

/**
 * Action generator for seeded exploration. Every value pool is derived from the
 * initial fixture and the written policy (never from a target implementation).
 *
 * Weighting (documented, not tuned on held-out data):
 * - small request-key pool (k1..k3) so duplicate/retry and conflicting keys are frequent;
 * - amounts biased to policy boundaries (0, -1, 1, MAX, MAX+1) and to token-cost
 *   boundaries (cost-1, cost, cost+1) so exact/insufficient balances occur;
 * - store/account/token chosen mostly from valid pairs, sometimes crossed or unknown,
 *   so rejection paths are exercised.
 */
export function rewardsActionArbitrary(initial: RewardsInitial): Arbitrary<Action> {
  const stores = initial.stores.map((s) => s.storeId);
  const accounts = initial.stores.flatMap((s) => s.accounts.map((a) => ({ storeId: s.storeId, accountId: a.accountId })));
  const tokens = initial.stores.flatMap((s) => s.tokens.map((t) => ({ storeId: s.storeId, tokenId: t.tokenId })));
  const costs = initial.stores.flatMap((s) => s.tokens.map((t) => t.cost));

  const unknownId = fc.constantFrom('zz', 'x9');
  const requestKey = fc.constantFrom('k1', 'k2', 'k3');

  const accountRef = fc.oneof(
    { weight: 8, arbitrary: fc.constantFrom(...accounts) },
    // cross-store: an existing account presented with a store it does not belong to
    { weight: 1, arbitrary: fc.record({ storeId: fc.constantFrom(...stores), accountId: fc.constantFrom(...accounts.map((a) => a.accountId)) }) },
    { weight: 1, arbitrary: fc.record({ storeId: fc.constantFrom(...stores), accountId: unknownId }) },
  );

  const boundaryAmounts = [
    0,
    -1,
    1,
    MAX_EARN_AMOUNT,
    MAX_EARN_AMOUNT + 1,
    ...costs.flatMap((c) => [c - 1, c, c + 1]),
  ];
  const amount = fc.oneof(
    { weight: 3, arbitrary: fc.constantFrom(...boundaryAmounts) },
    { weight: 3, arbitrary: fc.integer({ min: 1, max: 600 }) },
  );

  const earn = fc
    .record({ ref: accountRef, amount, requestKey })
    .map(({ ref, amount: a, requestKey: k }): Action => ({ kind: 'earn', input: { ...ref, amount: a, requestKey: k } }));

  const allTokenIds = tokens.map((t) => t.tokenId);
  const sameStoreTokens = (storeId: string): string[] => {
    const own = tokens.filter((t) => t.storeId === storeId).map((t) => t.tokenId);
    return own.length > 0 ? own : allTokenIds.length > 0 ? allTokenIds : ['zz'];
  };
  const tokenFor = (storeId: string) =>
    fc.oneof(
      { weight: 8, arbitrary: fc.constantFrom(...sameStoreTokens(storeId)) },
      { weight: 1, arbitrary: fc.constantFrom(...(allTokenIds.length > 0 ? allTokenIds : ['zz'])) },
      { weight: 1, arbitrary: unknownId },
    );

  const redeem = fc
    .tuple(accountRef, requestKey)
    .chain(([ref, k]) =>
      tokenFor(ref.storeId).map((tokenId): Action => ({ kind: 'redeem', input: { ...ref, tokenId, requestKey: k } })),
    );

  // Cancellation keys come from the same small pool as earn keys, so cancels often
  // reference an earlier earn of the same account (and sometimes one that does not exist).
  const cancelEarn = fc
    .record({ ref: accountRef, earnRequestKey: requestKey, requestKey })
    .map(({ ref, earnRequestKey, requestKey: k }): Action => ({ kind: 'cancelEarn', input: { ...ref, earnRequestKey, requestKey: k } }));

  const query = accountRef.map((ref): Action => ({ kind: 'query', input: { ...ref } }));

  return fc.oneof(
    { weight: 5, arbitrary: earn },
    { weight: 5, arbitrary: redeem },
    { weight: 3, arbitrary: cancelEarn },
    { weight: 1, arbitrary: query },
  );
}

/**
 * Simplification candidates for shrinking, in deterministic preference order.
 * The shrinker accepts a candidate only if the same rule is still violated.
 */
export function simplifyRewardsAction(action: Action, initial: RewardsInitial): readonly Action[] {
  const out: Action[] = [];
  const input = action.input as Record<string, unknown>;
  if (action.kind === 'earn' && typeof input['amount'] === 'number') {
    const amount = input['amount'];
    const candidates = [1, 100, Math.trunc(amount / 2)].filter((v) => v >= 1 && v < amount);
    for (const v of [...new Set(candidates)]) out.push({ kind: 'earn', input: { ...input, amount: v } });
  }
  if (action.kind === 'cancelEarn' && typeof input['earnRequestKey'] === 'string' && input['earnRequestKey'] !== 'k1') {
    out.push({ kind: action.kind, input: { ...input, earnRequestKey: 'k1' } });
  }
  if (typeof input['requestKey'] === 'string' && input['requestKey'] !== 'k1') {
    out.push({ kind: action.kind, input: { ...input, requestKey: 'k1' } });
  }
  // Prefer the first account of the same store when the action targets a later one.
  const store = initial.stores.find((s) => s.storeId === input['storeId']);
  const firstAccount = store?.accounts[0]?.accountId;
  if (firstAccount !== undefined && input['accountId'] !== firstAccount && store?.accounts.some((a) => a.accountId === input['accountId'])) {
    out.push({ kind: action.kind, input: { ...input, accountId: firstAccount } });
  }
  return out;
}
