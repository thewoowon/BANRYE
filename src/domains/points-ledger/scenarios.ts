import type { Scenario } from '../domain-pack.js';
import type { LedgerInitial } from './contract.js';

/**
 * Targeted scenarios written from the policy (docs/points-ledger-domain.md) against the standard initial
 * state, with hand-calculated expectations in each intent. All rules are evaluated on every scenario.
 */
export function pointsLedgerScenarios(_initial: LedgerInitial): readonly Scenario[] {
  const earn = (storeId: string, customerId: string, entered: number) => ({ kind: 'earn', input: { storeId, customerId, entered } });
  const use = (storeId: string, customerId: string, entered: number) => ({ kind: 'use', input: { storeId, customerId, entered } });
  const batch = (...ops: { kind: string; input: { storeId: string; customerId: string; entered: number } }[]) => ({ kind: 'concurrent', input: { ops: ops.map((o) => ({ kind: o.kind, ...o.input })) } });
  return [
    { id: 'P01', intent: 'manual earn 50 on S1/…01 (300 → 350, one earn entry of 50)', targetsRules: ['PL-001', 'PL-002', 'PL-004'], actions: [earn('S1', '01000000001', 50)] },
    { id: 'P02', intent: 'use exactly the balance (300 → 0), then use 1 more (rejected)', targetsRules: ['PL-003'], actions: [use('S1', '01000000001', 300), use('S1', '01000000001', 1)] },
    { id: 'P03', intent: 'use 1 on a zero balance (rejected, no change)', targetsRules: ['PL-003'], actions: [use('S1', '01000000002', 1)] },
    { id: 'P04', intent: 'manual earn 0 and −1 (rejected)', targetsRules: ['PL-004'], actions: [earn('S1', '01000000001', 0), earn('S1', '01000000001', -1)] },
    { id: 'P05', intent: 'rate 3.33%: purchase 30 → 0 points (rejected), 31 → 1, 10,000,000 → 333,000, 10,000,001 (rejected)', targetsRules: ['PL-004'], actions: [earn('S2', '01000000004', 30), earn('S2', '01000000004', 31), earn('S2', '01000000004', 10_000_000), earn('S2', '01000000004', 10_000_001)] },
    { id: 'P06', intent: 'rate earn then use the whole balance: 39 + ⌊3000 × 0.0333⌋ = 39 + 99 = 138, use 138', targetsRules: ['PL-001', 'PL-003', 'PL-004'], actions: [earn('S2', '01000000004', 3000), use('S2', '01000000004', 138)] },
    { id: 'P07', intent: 'legacy record (balance 120 held in stamps): earn 5 → 125, use 125 → 0, stamps field unchanged', targetsRules: ['PL-001', 'PL-006', 'PL-007'], actions: [earn('S1', '01000000003', 5), use('S1', '01000000003', 125)] },
    { id: 'P08', intent: 'same customer id in S1 and S2: earn on S2 changes only the S2 record', targetsRules: ['PL-007'], actions: [earn('S2', '01000000001', 1000), use('S1', '01000000001', 10)] },
    { id: 'P09', intent: 'legacy record of S1 addressed through S2 (no record there): rejected, nothing created', targetsRules: ['PL-007'], actions: [earn('S2', '01000000003', 100), use('S2', '01000000003', 1)] },
    { id: 'P10', intent: 'stamp-mode store: point earn and use rejected, stamp card untouched', targetsRules: ['PL-006'], actions: [earn('S3', '01000000005', 10), use('S3', '01000000005', 1)] },
    { id: 'P11', intent: 'unknown store and unknown customer: rejected', targetsRules: ['PL-007'], actions: [earn('S9', '01000000001', 10), earn('S1', '01099999999', 10)] },
    { id: 'P12', intent: 'eleven earns of 1: the recent summary keeps the newest ten', targetsRules: ['PL-008'], actions: Array.from({ length: 11 }, () => earn('S1', '01000000002', 1)) },
    { id: 'P13', intent: 'rate 100%: purchase 7 → 7 points (5 → 12)', targetsRules: ['PL-004'], actions: [earn('S4', '01000000006', 7)] },
    { id: 'P14', intent: 'two concurrent uses of 200 on a balance of 300: exactly one accepted, balance 100, one use entry', targetsRules: ['PL-003', 'PL-009'], actions: [batch(use('S1', '01000000001', 200), use('S1', '01000000001', 200))] },
    { id: 'P15', intent: 'three concurrent earns of 1 on 0: all accepted, balance 3, three entries, reported balances {1, 2, 3}', targetsRules: ['PL-001', 'PL-009'], actions: [batch(earn('S1', '01000000002', 1), earn('S1', '01000000002', 1), earn('S1', '01000000002', 1))] },
    { id: 'P16', intent: 'concurrent earn 50 and use 300 on 300: both orders accept both, final 50', targetsRules: ['PL-009'], actions: [batch(earn('S1', '01000000001', 50), use('S1', '01000000001', 300))] },
    { id: 'P17', intent: 'concurrent use 39 on S2/…04 (39) and earn 1000 on S2/…01 (1000 → 1033): independent records both accepted', targetsRules: ['PL-007', 'PL-009'], actions: [batch(use('S2', '01000000004', 39), earn('S2', '01000000001', 1000))] },
  ];
}
