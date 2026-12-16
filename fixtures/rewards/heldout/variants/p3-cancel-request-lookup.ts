import { RewardsService, type LedgerRow } from '../../service.js';

/**
 * HELD-OUT DEFECT (pilot #3): earn resolution for cancellation.
 */
export class P3CancelRequestLookupService extends RewardsService {
  protected override findEarn(storeId: string, accountId: string, earnRequestKey: string): LedgerRow | undefined {
    const suffix = `|${storeId}|${accountId}|${earnRequestKey}`;
    for (const [key, record] of this.idempotency) {
      if (key.endsWith(suffix)) return this.ledger.find((r) => r.entryId === record.entryId);
    }
    return undefined;
  }
}
