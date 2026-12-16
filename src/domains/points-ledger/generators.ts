import fc, { type Arbitrary } from 'fast-check';
import type { Action } from '../../core/types.js';
import type { GenerationContext } from '../domain-pack.js';
import { balanceOf, type LedgerAction, type LedgerInitial } from './contract.js';

/**
 * Action generator for seeded exploration. Every value pool comes from the initial fixture and the written
 * policy (never from a target implementation):
 * - (store, customer) mostly from existing records, sometimes crossed (a customer of another store) or
 *   unknown, so isolation and rejection paths are exercised;
 * - `entered` biased to policy boundaries: 0, −1, 1, 2; opening balances and balance ± 1 (use);
 *   for rate stores the smallest purchase yielding one point and the one below it, the purchase cap and
 *   cap + 1; plus small and medium values so balances move.
 * With a generation context, most steps stay on the trial's focus record (operations accumulate on it).
 */
export function pointsLedgerActionArbitrary(initial: LedgerInitial, context?: GenerationContext): Arbitrary<Action> {
  const records = initial.stores.flatMap((s) => s.customers.map((c) => ({ storeId: s.storeId, customerId: c.customerId })));
  const storeIds = initial.stores.map((s) => s.storeId);
  const customerIds = [...new Set(records.map((r) => r.customerId))];
  const balances = initial.stores.flatMap((s) => s.customers.map((c) => balanceOf(c)));
  const rateEdges = initial.stores
    .filter((s) => s.earnMode === 'rate' && s.rateBps > 0)
    .flatMap((s) => {
      const first = Math.ceil(10_000 / s.rateBps);
      return [first - 1, first, first + 1];
    });
  const amounts = [...new Set([0, -1, 1, 2, 10, 100, 9_999_999, 10_000_000, 10_000_001, ...balances.flatMap((b) => [b - 1, b, b + 1]), ...rateEdges])].filter(
    (n) => Number.isSafeInteger(n),
  );
  const entered = fc.oneof(
    { weight: 3, arbitrary: fc.constantFrom(...amounts) },
    { weight: 3, arbitrary: fc.integer({ min: 1, max: 500 }) },
    { weight: 1, arbitrary: fc.integer({ min: 501, max: 200_000 }) },
  );
  const focus = context === undefined ? undefined : records[context.focus % records.length];
  const valid = focus ? fc.oneof({ weight: 4, arbitrary: fc.constant(focus) }, { weight: 2, arbitrary: fc.constantFrom(...records) }) : fc.constantFrom(...records);
  const crossed = fc.record({ storeId: fc.constantFrom(...storeIds), customerId: fc.constantFrom(...customerIds) });
  const unknown = fc.record({ storeId: fc.constantFrom(...storeIds, 'S9'), customerId: fc.constantFrom(...customerIds, '01099999999') });
  const target = fc.oneof({ weight: 8, arbitrary: valid }, { weight: 2, arbitrary: crossed }, { weight: 1, arbitrary: unknown });
  return fc
    .record({ kind: fc.constantFrom<'earn' | 'use'>('earn', 'use'), target, entered })
    .map(({ kind, target: t, entered: n }) => ({ kind, input: { storeId: t.storeId, customerId: t.customerId, entered: n } }) as Action);
}

/** Simpler candidates for one action, in preference order: smaller amounts, then the first record. */
export function simplifyPointsLedgerAction(action: Action, initial: LedgerInitial): readonly Action[] {
  const a = action as LedgerAction;
  const out: Action[] = [];
  const n = a.input.entered;
  for (const m of [1, 0, Math.trunc(n / 2), n - 1]) if (m !== n && Math.abs(m) < Math.abs(n)) out.push({ kind: a.kind, input: { ...a.input, entered: m } });
  if (a.kind === 'use') out.push({ kind: 'earn', input: a.input });
  const first = initial.stores[0]?.customers[0];
  if (first && (a.input.storeId !== initial.stores[0]?.storeId || a.input.customerId !== first.customerId))
    out.push({ kind: a.kind, input: { ...a.input, storeId: initial.stores[0]!.storeId, customerId: first.customerId } });
  return out;
}
