import { describe, expect, it } from 'vitest';
import { initialModel, step, type ModelAction, type ModelState } from '../../fixtures/rewards/reference-model.js';
import { standardInitialState } from '../../src/domains/rewards/contract.js';
import { rewardsScenarios } from '../../src/domains/rewards/scenarios.js';

/** Hand-calculated expectations for every targeted scenario (see scenario intents). */
const EXPECTED: Record<string, { outcomes: string[]; balances: Record<string, number>; ledger: number }> = {
  'T01-earn-replay': { outcomes: ['ok', 'ok:replayed'], balances: { 's1/a1': 400 }, ledger: 1 },
  'T02-redeem-replay': { outcomes: ['ok', 'ok:replayed'], balances: { 's1/a1': 200 }, ledger: 1 },
  'T03-token-reuse-new-key': { outcomes: ['ok', 'rejected:token_consumed'], balances: { 's2/a4': 500 }, ledger: 1 },
  'T04-token-reuse-other-account': { outcomes: ['ok', 'ok', 'rejected:token_consumed'], balances: { 's1/a1': 200, 's1/a2': 500 }, ledger: 2 },
  'T05-one-below-cost': { outcomes: ['rejected:insufficient_points'], balances: { 's2/a3': 99 }, ledger: 0 },
  'T06-zero-balance': { outcomes: ['rejected:insufficient_points'], balances: { 's1/a2': 0 }, ledger: 0 },
  'T07-exact-balance': { outcomes: ['ok', 'ok', 'rejected:insufficient_points'], balances: { 's2/a3': 0 }, ledger: 2 },
  'T08-rejected-redeem-then-retry': { outcomes: ['rejected:insufficient_points', 'ok'], balances: { 's1/a1': 50, 's1/a2': 0 }, ledger: 1 },
  'T09-invalid-inputs': {
    outcomes: [
      'rejected:invalid_amount', 'rejected:invalid_amount', 'rejected:invalid_amount',
      'rejected:unknown_account', 'rejected:unknown_account', 'rejected:unknown_token', 'rejected:unknown_token', 'rejected:unknown_account',
    ],
    balances: { 's1/a1': 300 },
    ledger: 0,
  },
  'T10-idempotency-conflict': { outcomes: ['ok', 'rejected:idempotency_conflict', 'ok:balance=400'], balances: { 's1/a1': 400 }, ledger: 1 },
  'T11-mixed-conservation': { outcomes: ['ok', 'ok', 'ok', 'ok', 'ok:balance=500'], balances: { 's1/a1': 250, 's2/a3': 99, 's2/a4': 500 }, ledger: 4 },
  // ---- contract v2 (written from the policy before any v2 defect variant existed) ----
  'T12-conflict-redeem': { outcomes: ['ok', 'rejected:idempotency_conflict', 'ok:balance=200'], balances: { 's1/a1': 200 }, ledger: 1 },
  'T13-rejection-does-not-bind-key': {
    outcomes: ['rejected:invalid_amount', 'ok', 'rejected:idempotency_conflict', 'ok:balance=350'],
    balances: { 's1/a1': 350 },
    ledger: 1,
  },
  'T14-cross-store-account': {
    outcomes: ['ok', 'rejected:unknown_account', 'rejected:unknown_account', 'ok:balance=400'],
    balances: { 's1/a1': 400, 's2/a3': 99, 's2/a4': 1000 },
    ledger: 1,
  },
  'T15-cross-store-token': { outcomes: ['rejected:unknown_token', 'rejected:unknown_token', 'ok'], balances: { 's1/a1': 200, 's2/a4': 1000 }, ledger: 1 },
  'T16-cancel-once': { outcomes: ['ok', 'ok', 'rejected:already_cancelled', 'ok:balance=300'], balances: { 's1/a1': 300 }, ledger: 2 },
  'T17-cancel-replay-and-conflict': {
    outcomes: ['ok', 'ok', 'ok', 'ok:replayed', 'rejected:idempotency_conflict', 'ok:balance=350'],
    balances: { 's1/a1': 350 },
    ledger: 3,
  },
  'T18-cancel-would-overdraw': { outcomes: ['ok', 'ok', 'rejected:would_overdraw', 'ok:balance=0'], balances: { 's1/a2': 0 }, ledger: 2 },
  'T19-cancel-exact-balance': { outcomes: ['ok', 'ok', 'ok', 'ok', 'rejected:would_overdraw'], balances: { 's2/a3': 0 }, ledger: 4 },
  'T20-cancel-reverses-referenced-earn': { outcomes: ['ok', 'ok', 'ok', 'ok:balance=330'], balances: { 's1/a1': 330 }, ledger: 3 },
  'T21-cancel-unknown-earn': {
    outcomes: [
      'rejected:unknown_earn', 'rejected:invalid_amount', 'rejected:unknown_earn', 'ok',
      'rejected:unknown_earn', 'rejected:unknown_account', 'ok:balance=400',
    ],
    balances: { 's1/a1': 400, 's1/a2': 0 },
    ledger: 1,
  },
  'T22-cancel-keeps-token-consumed': {
    outcomes: ['ok', 'ok', 'ok', 'rejected:token_consumed', 'ok:balance=200'],
    balances: { 's1/a1': 200 },
    ledger: 3,
  },
  'T23-cancel-replay-later': {
    outcomes: ['ok', 'ok', 'ok', 'ok', 'ok:replayed', 'rejected:idempotency_conflict', 'ok', 'ok:replayed', 'ok:balance=200'],
    balances: { 's1/a1': 200 },
    ledger: 5,
  },
};

function label(o: ReturnType<typeof step>['outcome']): string {
  if (o.status === 'rejected') return `rejected:${o.reason}`;
  if ('balance' in o) return `ok:balance=${o.balance}`;
  return o.replayed ? 'ok:replayed' : 'ok';
}

describe('reference model vs hand-calculated scenario expectations', () => {
  const initial = standardInitialState();
  const scenarios = rewardsScenarios(initial);

  it('covers every targeted scenario', () => {
    expect(Object.keys(EXPECTED).sort()).toEqual(scenarios.map((s) => s.id).sort());
  });

  for (const scenario of scenarios) {
    it(scenario.id, () => {
      let state: ModelState = initialModel(initial);
      const outcomes: string[] = [];
      for (const action of scenario.actions) {
        const r = step(state, action as ModelAction);
        state = r.state;
        outcomes.push(label(r.outcome));
      }
      const expected = EXPECTED[scenario.id]!;
      expect(outcomes).toEqual(expected.outcomes);
      for (const [account, balance] of Object.entries(expected.balances)) expect(state.balances[account]).toBe(balance);
      expect(state.ledger).toHaveLength(expected.ledger);
    });
  }
});
