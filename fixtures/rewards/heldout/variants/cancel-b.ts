import { RewardsService, type ServiceResult } from '../../service.js';

/**
 * HELD-OUT DEFECT (non-independent LLM pilot): variant touching cancellation request keys.
 */
export class CancelBService extends RewardsService {
  override cancelEarn(storeId: string, accountId: string, earnRequestKey: string, requestKey: string): ServiceResult {
    const key = this.idempotencyKey('cancelEarn', storeId, accountId, requestKey);
    const prior = this.idempotency.get(key);
    const target = this.findEarn(storeId, accountId, earnRequestKey);
    if (prior && target) {
      // A reused key that targets another earn is handled as a new cancellation.
      const priorCancel = this.ledger.find((r) => r.entryId === prior.entryId);
      if (priorCancel && priorCancel.reverses !== target.entryId) this.idempotency.delete(key);
    }
    return super.cancelEarn(storeId, accountId, earnRequestKey, requestKey);
  }
}
