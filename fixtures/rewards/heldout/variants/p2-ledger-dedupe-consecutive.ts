import { RewardsService, type LedgerRow } from '../../service.js';

/**
 * HELD-OUT DEFECT (pilot #2): ledger writes skip a row identical to the one just written.
 */
export class P2LedgerDedupeConsecutiveService extends RewardsService {
  protected override appendLedger(row: Omit<LedgerRow, 'entryId'>): string {
    const last = this.ledger[this.ledger.length - 1];
    if (
      last !== undefined &&
      last.storeId === row.storeId &&
      last.accountId === row.accountId &&
      last.kind === row.kind &&
      last.amount === row.amount &&
      last.tokenId === row.tokenId &&
      last.reverses === row.reverses
    ) {
      return last.entryId;
    }
    return super.appendLedger(row);
  }
}
