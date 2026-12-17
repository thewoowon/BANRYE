import fc, { type Arbitrary } from 'fast-check';
import type { Action } from '../../core/types.js';
import type { GenerationContext } from '../domain-pack.js';
import { MAX_BATCH, balanceOf, type BatchOperation, type LedgerAction, type LedgerInitial } from './contract.js';

/**
 * Action generator for seeded exploration. Every value pool comes from the initial fixture and the written
 * policy (never from a target implementation):
 * - (store, customer) mostly from existing records, sometimes crossed (a customer of another store) or
 *   unknown, so isolation and rejection paths are exercised;
 * - `entered` biased to policy boundaries: 0, −1, 1, 2; opening balances and balance ± 1 (use);
 *   for rate stores the smallest purchase yielding one point and the one below it, the purchase cap and
 *   cap + 1; plus small and medium values so balances move.
 * With a generation context, most steps stay on the trial's focus record (operations accumulate on it).
 *
 * About one step in five is a `concurrent` batch of 2–4 operations, usually all on one record (contention),
 * sometimes on two; amounts add ⌊balance / 2⌋ + 1 so that two uses can each fit alone but not together.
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
  const kind = fc.constantFrom<'earn' | 'use'>('earn', 'use');
  const singleOp = fc
    .record({ kind, target, entered })
    .map(({ kind: k, target: t, entered: n }) => ({ kind: k, input: { storeId: t.storeId, customerId: t.customerId, entered: n } }) as Action);

  const halves = [...new Set(balances.map((b) => Math.floor(b / 2) + 1))];
  const batchEntered = fc.oneof({ weight: 3, arbitrary: entered }, { weight: 2, arbitrary: fc.constantFrom(...halves) });
  const batchOp = (t: { storeId: string; customerId: string }) => fc.record({ kind, entered: batchEntered }).map(({ kind: k, entered: n }): BatchOperation => ({ kind: k, ...t, entered: n }));
  const sameRecord = valid.chain((t) => fc.array(batchOp(t), { minLength: 2, maxLength: MAX_BATCH }));
  const twoRecords = fc
    .tuple(valid, fc.constantFrom(...records))
    .chain(([t, u]) => fc.tuple(batchOp(t), batchOp(u), fc.array(fc.oneof(batchOp(t), batchOp(u)), { maxLength: MAX_BATCH - 2 })).map(([x, y, rest]) => [x, y, ...rest]));
  const batch = fc
    .oneof({ weight: 4, arbitrary: sameRecord }, { weight: 1, arbitrary: twoRecords })
    .map((ops) => ({ kind: 'concurrent', input: { ops } }) as Action);
  return fc.oneof({ weight: 4, arbitrary: singleOp }, { weight: 1, arbitrary: batch });
}

/** Simpler candidates for one action, in preference order: smaller amounts, then the first record. */
export function simplifyPointsLedgerAction(action: Action, initial: LedgerInitial): readonly Action[] {
  const a = action as LedgerAction;
  const out: Action[] = [];
  if (a.kind === 'concurrent') {
    // Fewer operations first, then smaller amounts inside the batch; a batch is never turned into a single
    // operation (that would no longer exercise concurrency).
    const { ops } = a.input;
    if (ops.length > 2) for (let i = 0; i < ops.length; i += 1) out.push({ kind: 'concurrent', input: { ops: ops.filter((_, j) => j !== i) } });
    ops.forEach((op, i) => {
      for (const m of [1, Math.trunc(op.entered / 2), op.entered - 1])
        if (m !== op.entered && Math.abs(m) < Math.abs(op.entered)) out.push({ kind: 'concurrent', input: { ops: ops.map((o, j) => (j === i ? { ...o, entered: m } : o)) } });
    });
    return out;
  }
  const n = a.input.entered;
  for (const m of [1, 0, Math.trunc(n / 2), n - 1]) if (m !== n && Math.abs(m) < Math.abs(n)) out.push({ kind: a.kind, input: { ...a.input, entered: m } });
  if (a.kind === 'use') out.push({ kind: 'earn', input: a.input });
  const first = initial.stores[0]?.customers[0];
  if (first && (a.input.storeId !== initial.stores[0]?.storeId || a.input.customerId !== first.customerId))
    out.push({ kind: a.kind, input: { ...a.input, storeId: initial.stores[0]!.storeId, customerId: first.customerId } });
  return out;
}
