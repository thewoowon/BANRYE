import { RewardsService, type ServiceResult } from '../../service.js';

/**
 * HELD-OUT DEFECT (non-independent LLM pilot): variant touching earn request handling.
 */
export class EarnAService extends RewardsService {
  override earn(storeId: string, accountId: string, amount: number, requestKey: string): ServiceResult {
    const key = this.idempotencyKey('earn', storeId, accountId, requestKey);
    const prior = this.idempotency.get(key);
    // A cancelled earn no longer holds its request key.
    if (prior && this.cancelled.has(prior.entryId)) this.idempotency.delete(key);
    return super.earn(storeId, accountId, amount, requestKey);
  }
}
