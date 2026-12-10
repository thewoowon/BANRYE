import { RewardsService, type ServiceResult } from '../service.js';

/**
 * SEEDED DEFECT (synthetic, M2 public suite): cancellation flag not persisted.
 * The "already cancelled" marker is cleared again after the cancellation commits,
 * so the same earn can be cancelled again with a new request key.
 * Expected violated rules (declared before execution): INV-007.
 */
export class DoubleCancelService extends RewardsService {
  override cancelEarn(storeId: string, accountId: string, earnRequestKey: string, requestKey: string): ServiceResult {
    const result = super.cancelEarn(storeId, accountId, earnRequestKey, requestKey);
    if (result.status === 'ok' && 'replayed' in result && !result.replayed) {
      const row = this.ledger.find((r) => r.entryId === result.entryId);
      if (row?.reverses) this.cancelled.delete(row.reverses);
    }
    return result;
  }
}
