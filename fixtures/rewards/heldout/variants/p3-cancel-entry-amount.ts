import { RewardsService, type LedgerRow } from '../../service.js';

/**
 * HELD-OUT DEFECT (pilot #3): cancellation ledger row construction.
 */
export class P3CancelEntryAmountService extends RewardsService {
  protected override appendLedger(row: Omit<LedgerRow, 'entryId'>): string {
    if (row.kind !== 'cancel' || row.reverses === null) return super.appendLedger(row);
    const original = this.ledger.find((r) => r.entryId === row.reverses);
    return super.appendLedger({ ...row, amount: original ? original.amount : row.amount });
  }
}
