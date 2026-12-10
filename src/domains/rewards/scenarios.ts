import type { Action } from '../../core/types.js';
import type { Scenario } from '../domain-pack.js';
import { MAX_EARN_AMOUNT, type RewardsInitial } from './contract.js';

/**
 * Deterministic targeted scenarios, written from the synthetic policy against the
 * standard initial fixture (s1: a1=300, a2=0, t1=100, t2=250; s2: a3=99, a4=1000,
 * t3=100, t4=500). Hand-calculated expected outcomes are noted per step; the same
 * expectations are asserted against the reference model in
 * tests/unit/reference-model.test.ts, so they are checked independently of any target.
 *
 * Scenarios reference the standard fixture's identifiers. With a different initial
 * fixture they still execute, but their intended boundaries may not hold; rule
 * exercise counts in the report show what was actually exercised.
 */
const earn = (storeId: string, accountId: string, amount: number, requestKey: string): Action => ({
  kind: 'earn',
  input: { storeId, accountId, amount, requestKey },
});
const redeem = (storeId: string, accountId: string, tokenId: string, requestKey: string): Action => ({
  kind: 'redeem',
  input: { storeId, accountId, tokenId, requestKey },
});
const query = (storeId: string, accountId: string): Action => ({ kind: 'query', input: { storeId, accountId } });

export function rewardsScenarios(_initial: RewardsInitial): readonly Scenario[] {
  return [
    {
      id: 'T01-earn-replay',
      intent: 'Same scoped key + identical earn payload twice: exactly one credit (a1: 300 -> 400, one ledger entry).',
      targetsRules: ['INV-002', 'INV-001'],
      actions: [earn('s1', 'a1', 100, 'k1'), earn('s1', 'a1', 100, 'k1')],
    },
    {
      id: 'T02-redeem-replay',
      intent: 'Same scoped key + identical redeem payload twice: one debit (a1: 300 -> 200), t1 consumed once.',
      targetsRules: ['INV-002', 'INV-004'],
      actions: [redeem('s1', 'a1', 't1', 'k1'), redeem('s1', 'a1', 't1', 'k1')],
    },
    {
      id: 'T03-token-reuse-new-key',
      intent:
        'Affordable repeat consumption with a new key: a4=1000 redeems t4 (500) with k1 then k2; second must be rejected (token_consumed), a4=500.',
      targetsRules: ['INV-004', 'INV-008'],
      actions: [redeem('s2', 'a4', 't4', 'k1'), redeem('s2', 'a4', 't4', 'k2')],
    },
    {
      id: 'T04-token-reuse-other-account',
      intent: 'a1 consumes t1; a2 earns 500 then tries t1: rejected (token_consumed); a2=500.',
      targetsRules: ['INV-004', 'INV-008'],
      actions: [redeem('s1', 'a1', 't1', 'k1'), earn('s1', 'a2', 500, 'k1'), redeem('s1', 'a2', 't1', 'k1')],
    },
    {
      id: 'T05-one-below-cost',
      intent: 'a3=99 redeems t3 (cost 100): rejected insufficient_points; a3 stays 99, no debit.',
      targetsRules: ['INV-005', 'INV-008'],
      actions: [redeem('s2', 'a3', 't3', 'k1')],
    },
    {
      id: 'T06-zero-balance',
      intent: 'a2=0 redeems t1 (cost 100): rejected insufficient_points; a2 stays 0.',
      targetsRules: ['INV-005', 'INV-008'],
      actions: [redeem('s1', 'a2', 't1', 'k1')],
    },
    {
      id: 'T07-exact-balance',
      intent: 'a3 earns 1 (99 -> 100) then redeems t3 (100): accepted, a3=0. Then t4 (500) with 0: rejected.',
      targetsRules: ['INV-005', 'INV-001'],
      actions: [earn('s2', 'a3', 1, 'k1'), redeem('s2', 'a3', 't3', 'k1'), redeem('s2', 'a3', 't4', 'k2')],
    },
    {
      id: 'T08-rejected-redeem-then-retry',
      intent:
        'a2=0 redeems t2: rejected, state unchanged. a1 (300) then redeems t2 (250): accepted, a1=50 (token must still be available).',
      targetsRules: ['INV-008', 'INV-005'],
      actions: [redeem('s1', 'a2', 't2', 'k1'), redeem('s1', 'a1', 't2', 'k1')],
    },
    {
      id: 'T09-invalid-inputs',
      intent:
        'Every request is rejected without mutation: amount 0, -5, MAX+1; unknown account; account of another store; unknown token; token of another store; query unknown account.',
      targetsRules: ['INV-008'],
      actions: [
        earn('s1', 'a1', 0, 'k1'),
        earn('s1', 'a1', -5, 'k2'),
        earn('s1', 'a1', MAX_EARN_AMOUNT + 1, 'k3'),
        earn('s1', 'zz', 10, 'k1'),
        earn('s2', 'a1', 10, 'k1'),
        redeem('s1', 'a1', 't9', 'k1'),
        redeem('s1', 'a1', 't3', 'k1'),
        query('s1', 'zz'),
      ],
    },
    {
      id: 'T10-idempotency-conflict',
      intent: 'k1 commits earn 100 (a1=400); k1 with amount 200 is rejected idempotency_conflict; a1 stays 400.',
      targetsRules: ['INV-008', 'INV-002'],
      actions: [earn('s1', 'a1', 100, 'k1'), earn('s1', 'a1', 200, 'k1'), query('s1', 'a1')],
    },
    {
      id: 'T11-mixed-conservation',
      intent: 'Mixed operations across stores; ledger conservation checked after every step. Final: a1=250, a3=99, a4=500.',
      targetsRules: ['INV-001'],
      actions: [
        earn('s1', 'a1', 100, 'k1'),
        redeem('s1', 'a1', 't2', 'k1'),
        redeem('s2', 'a4', 't4', 'k1'),
        earn('s1', 'a1', 100, 'k2'),
        query('s2', 'a4'),
      ],
    },
  ];
}
