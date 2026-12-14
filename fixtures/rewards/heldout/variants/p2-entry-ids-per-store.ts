import { RewardsService, type LedgerRow } from '../../service.js';

/**
 * HELD-OUT DEFECT (pilot #2): ledger entry identifiers are numbered per store.
 */
export class P2EntryIdsPerStoreService extends RewardsService {
  private readonly storeSequence = new Map<string, number>();

  protected override appendLedger(row: Omit<LedgerRow, 'entryId'>): string {
    const next = (this.storeSequence.get(row.storeId) ?? 0) + 1;
    this.storeSequence.set(row.storeId, next);
    const entryId = `e${next}`;
    this.ledger.push({ entryId, ...row });
    return entryId;
  }
}
