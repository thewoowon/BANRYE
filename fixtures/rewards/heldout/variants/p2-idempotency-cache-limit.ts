import { RewardsService, type ServiceResult } from '../../service.js';

const IDEMPOTENCY_CACHE_LIMIT = 6;

/**
 * HELD-OUT DEFECT (pilot #2): the request record cache is bounded and evicts its oldest entries.
 */
export class P2IdempotencyCacheLimitService extends RewardsService {
  override earn(storeId: string, accountId: string, amount: number, requestKey: string): ServiceResult {
    const result = super.earn(storeId, accountId, amount, requestKey);
    this.evictOldest();
    return result;
  }

  override redeem(storeId: string, accountId: string, tokenId: string, requestKey: string): ServiceResult {
    const result = super.redeem(storeId, accountId, tokenId, requestKey);
    this.evictOldest();
    return result;
  }

  override cancelEarn(storeId: string, accountId: string, earnRequestKey: string, requestKey: string): ServiceResult {
    const result = super.cancelEarn(storeId, accountId, earnRequestKey, requestKey);
    this.evictOldest();
    return result;
  }

  private evictOldest(): void {
    for (const key of this.idempotency.keys()) {
      if (this.idempotency.size <= IDEMPOTENCY_CACHE_LIMIT) return;
      this.idempotency.delete(key);
    }
  }
}
