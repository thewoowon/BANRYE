import { RewardsService, type LedgerRow } from '../../service.js';

const MAX_ENTRY_AMOUNT = 50_000;

/**
 * HELD-OUT DEFECT (non-independent LLM pilot): variant touching ledger writes.
 */
export class LedgerAService extends RewardsService {
  protected override appendLedger(row: Omit<LedgerRow, 'entryId'>): string {
    const amount = row.amount > MAX_ENTRY_AMOUNT ? MAX_ENTRY_AMOUNT : row.amount;
    return super.appendLedger({ ...row, amount });
  }
}
