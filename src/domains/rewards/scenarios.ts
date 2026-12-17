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
const cancel = (storeId: string, accountId: string, earnRequestKey: string, requestKey: string): Action => ({
  kind: 'cancelEarn',
  input: { storeId, accountId, earnRequestKey, requestKey },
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
    {
      id: 'T12-conflict-redeem',
      intent: 'a1 redeems t1 with k1 (a1=200); k1 with a different token (t2) is rejected idempotency_conflict; a1 stays 200, t2 available.',
      targetsRules: ['INV-003', 'INV-008'],
      actions: [redeem('s1', 'a1', 't1', 'k1'), redeem('s1', 'a1', 't2', 'k1'), query('s1', 'a1')],
    },
    {
      id: 'T13-rejection-does-not-bind-key',
      intent:
        'earn 0 with k1 is rejected (invalid_amount) and does not bind k1; earn 50 with k1 commits (a1=350); earn 60 with k1 is then a conflict; a1 stays 350.',
      targetsRules: ['INV-003', 'INV-008'],
      actions: [earn('s1', 'a1', 0, 'k1'), earn('s1', 'a1', 50, 'k1'), earn('s1', 'a1', 60, 'k1'), query('s1', 'a1')],
    },
    {
      id: 'T14-cross-store-account',
      intent:
        'a1 (s1) earns 100 with k1 (a1=400). The same account presented under s2 (earn with the same key, cancel) is rejected unknown_account; nothing in s1 or s2 changes; a1=400.',
      targetsRules: ['INV-006', 'INV-008'],
      actions: [earn('s1', 'a1', 100, 'k1'), earn('s2', 'a1', 100, 'k1'), cancel('s2', 'a1', 'k1', 'k2'), query('s1', 'a1')],
    },
    {
      id: 'T15-cross-store-token',
      intent:
        'a4 (s2) redeems t1 (an s1 token) under s2: unknown_token; a1 (s1) redeems t3 (an s2 token) under s1: unknown_token; a1 then redeems t1 in s1: accepted (a1=200), so t1 was still available.',
      targetsRules: ['INV-006', 'INV-004'],
      actions: [redeem('s2', 'a4', 't1', 'k1'), redeem('s1', 'a1', 't3', 'k1'), redeem('s1', 'a1', 't1', 'k2')],
    },
    {
      id: 'T16-cancel-once',
      intent: 'a1 earns 100 (k1, a1=400) and cancels it (c1, a1=300); a second cancellation with a new key (c2) is rejected already_cancelled; a1=300.',
      targetsRules: ['INV-007', 'INV-001'],
      actions: [earn('s1', 'a1', 100, 'k1'), cancel('s1', 'a1', 'k1', 'c1'), cancel('s1', 'a1', 'k1', 'c2'), query('s1', 'a1')],
    },
    {
      id: 'T17-cancel-replay-and-conflict',
      intent:
        'earn 100 (k1) and 50 (k2): a1=450. cancel k1 with c1: a1=350. Same cancel replayed: ok (replayed), a1=350. c1 reused for earn k2: idempotency_conflict; a1=350.',
      targetsRules: ['INV-002', 'INV-003', 'INV-007'],
      actions: [
        earn('s1', 'a1', 100, 'k1'),
        earn('s1', 'a1', 50, 'k2'),
        cancel('s1', 'a1', 'k1', 'c1'),
        cancel('s1', 'a1', 'k1', 'c1'),
        cancel('s1', 'a1', 'k2', 'c1'),
        query('s1', 'a1'),
      ],
    },
    {
      id: 'T18-cancel-would-overdraw',
      intent: 'a2 earns 250 (a2=250) and spends it on t2 (a2=0); cancelling the earn would overdraw: rejected would_overdraw; a2 stays 0.',
      targetsRules: ['INV-007', 'INV-005', 'INV-008'],
      actions: [earn('s1', 'a2', 250, 'k1'), redeem('s1', 'a2', 't2', 'k1'), cancel('s1', 'a2', 'k1', 'c1'), query('s1', 'a2')],
    },
    {
      id: 'T19-cancel-exact-balance',
      intent:
        'a3=99 earns 1 (k1, 100) and 100 (k2, 200), redeems t3 (100, a3=100). Cancelling k2 (100) with balance exactly 100 is accepted (a3=0); cancelling k1 (1) with balance 0 is rejected would_overdraw.',
      targetsRules: ['INV-007', 'INV-005'],
      actions: [
        earn('s2', 'a3', 1, 'k1'),
        earn('s2', 'a3', 100, 'k2'),
        redeem('s2', 'a3', 't3', 'k1'),
        cancel('s2', 'a3', 'k2', 'c1'),
        cancel('s2', 'a3', 'k1', 'c2'),
      ],
    },
    {
      id: 'T20-cancel-reverses-referenced-earn',
      intent: 'earn 100 (k1, a1=400) and 30 (k2, a1=430); cancelling k1 reverses exactly 100: a1=330, cancel entry amount -100 referencing the k1 earn.',
      targetsRules: ['INV-007', 'INV-001'],
      actions: [earn('s1', 'a1', 100, 'k1'), earn('s1', 'a1', 30, 'k2'), cancel('s1', 'a1', 'k1', 'c1'), query('s1', 'a1')],
    },
    {
      id: 'T21-cancel-unknown-earn',
      intent:
        'Every cancellation without a matching committed earn is rejected without mutation: no earn yet (unknown_earn); earn key whose earn was rejected (unknown_earn); another account\'s earn key (unknown_earn); account under another store (unknown_account). a1 ends at 400.',
      targetsRules: ['INV-007', 'INV-006', 'INV-008'],
      actions: [
        cancel('s1', 'a1', 'k1', 'c1'),
        earn('s1', 'a1', 0, 'k2'),
        cancel('s1', 'a1', 'k2', 'c1'),
        earn('s1', 'a1', 100, 'k1'),
        cancel('s1', 'a2', 'k1', 'c1'),
        cancel('s2', 'a1', 'k1', 'c1'),
        query('s1', 'a1'),
      ],
    },
    {
      id: 'T22-cancel-keeps-token-consumed',
      intent: 'earn 100 (a1=400), redeem t1 (a1=300), cancel the earn (a1=200); t1 stays consumed, so redeeming it again (new key) is rejected token_consumed; a1=200.',
      targetsRules: ['INV-004', 'INV-007'],
      actions: [
        earn('s1', 'a1', 100, 'k1'),
        redeem('s1', 'a1', 't1', 'k1'),
        cancel('s1', 'a1', 'k1', 'c1'),
        redeem('s1', 'a1', 't1', 'k2'),
        query('s1', 'a1'),
      ],
    },
    {
      // Added after ADR-0025's rule map showed INV-002/INV-003 judged on a single cancellation per run.
      // Written after the pilot #3 results were known; it deliberately contains no declined-then-retried cancellation.
      id: 'T23-cancel-replay-later',
      intent:
        'earn 100 (k1) and 50 (k2): a1=450. cancel k1 (c1): a1=350. redeem t1 (r1): a1=250. Replaying c1 after the redemption: ok (replayed), a1=250. c1 reused for k2: idempotency_conflict. cancel k2 (c2): a1=200; replayed: ok (replayed), a1=200.',
      targetsRules: ['INV-002', 'INV-003', 'INV-007'],
      actions: [
        earn('s1', 'a1', 100, 'k1'),
        earn('s1', 'a1', 50, 'k2'),
        cancel('s1', 'a1', 'k1', 'c1'),
        redeem('s1', 'a1', 't1', 'r1'),
        cancel('s1', 'a1', 'k1', 'c1'),
        cancel('s1', 'a1', 'k2', 'c1'),
        cancel('s1', 'a1', 'k2', 'c2'),
        cancel('s1', 'a1', 'k2', 'c2'),
        query('s1', 'a1'),
      ],
    },
  ];
}
