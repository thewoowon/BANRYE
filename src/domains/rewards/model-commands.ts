import fc, { type Arbitrary } from 'fast-check';
import type { Action } from '../../core/types.js';
import type { ModelCommand, ModelView } from '../domain-pack.js';
import type { RewardsAction, RewardsInitial, RewardsState } from './contract.js';
import { rewardsActionArbitrary } from './generators.js';

/**
 * Commands for the model-based fast-check baseline (comparator B2). Written as a
 * fast-check user would write `fc.commands` for this domain: preconditions over an
 * observation model (last observed state + committed requests), no re-implementation
 * of business rules. Authored by the same author after the defect suite existed —
 * which can bias the comparison in favour of this baseline (disclosed in reports).
 */
type View = ModelView<RewardsState>;
const KEYS = ['k1', 'k2', 'k3'] as const;
const pick = <T>(items: readonly T[], i: number): T => items[i % items.length] as T;
const mutating = (m: View) => m.committed.map((a) => a as RewardsAction).filter((a) => a.kind !== 'query');
const earns = (m: View) => mutating(m).filter((a): a is Extract<RewardsAction, { kind: 'earn' }> => a.kind === 'earn');

export function rewardsModelCommands(initial: RewardsInitial): readonly Arbitrary<ModelCommand<RewardsState>>[] {
  const fresh = rewardsActionArbitrary(initial).map(
    (action): ModelCommand<RewardsState> => ({ label: `fresh ${action.kind}`, check: () => true, toAction: () => action }),
  );

  const replay = fc.nat().map(
    (i): ModelCommand<RewardsState> => ({
      label: `replay #${i}`,
      check: (m) => m.committed.length > 0,
      toAction: (m) => structuredClone(pick(m.committed, i)),
    }),
  );

  const conflict = fc.tuple(fc.nat(), fc.integer({ min: 1, max: 50 })).map(
    ([i, delta]): ModelCommand<RewardsState> => ({
      label: `conflict #${i}`,
      check: (m) => mutating(m).length > 0,
      toAction: (m): Action => {
        const a = pick(mutating(m), i);
        if (a.kind === 'earn') return { kind: 'earn', input: { ...a.input, amount: a.input.amount + delta } };
        if (a.kind === 'redeem') {
          const other = m.state.tokens.find((t) => t.storeId === a.input.storeId && t.tokenId !== a.input.tokenId)?.tokenId ?? 'zz';
          return { kind: 'redeem', input: { ...a.input, tokenId: other } };
        }
        const otherKey = KEYS.find((k) => k !== (a as Extract<RewardsAction, { kind: 'cancelEarn' }>).input.earnRequestKey) ?? 'k1';
        return { kind: 'cancelEarn', input: { ...a.input, earnRequestKey: otherKey } } as Action;
      },
    }),
  );

  const cancelCommitted = fc.tuple(fc.nat(), fc.constantFrom(...KEYS)).map(
    ([i, key]): ModelCommand<RewardsState> => ({
      label: `cancel committed earn #${i}`,
      check: (m) => earns(m).length > 0,
      toAction: (m) => {
        const e = pick(earns(m), i);
        return { kind: 'cancelEarn', input: { storeId: e.input.storeId, accountId: e.input.accountId, earnRequestKey: e.input.requestKey, requestKey: key } };
      },
    }),
  );

  const redeemAvailable = fc.tuple(fc.nat(), fc.nat(), fc.constantFrom(...KEYS)).map(
    ([i, j, key]): ModelCommand<RewardsState> => ({
      label: `redeem available token #${i}`,
      check: (m) => m.state.tokens.some((t) => t.status === 'available'),
      toAction: (m) => {
        const token = pick(m.state.tokens.filter((t) => t.status === 'available'), i);
        const accounts = m.state.accounts.filter((a) => a.storeId === token.storeId);
        const account = accounts.length > 0 ? pick(accounts, j) : pick(m.state.accounts, j);
        return { kind: 'redeem', input: { storeId: token.storeId, accountId: account.accountId, tokenId: token.tokenId, requestKey: key } };
      },
    }),
  );

  // fc.commands picks uniformly among arbitraries; fresh actions get two slots.
  return [fresh, fresh, replay, conflict, cancelCommitted, redeemAvailable];
}
