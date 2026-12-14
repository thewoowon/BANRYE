import { RewardsService, type ServiceResult } from '../../service.js';

const REQUEST_CACHE_CAPACITY = 4;

/**
 * HELD-OUT DEFECT (non-independent LLM pilot): variant touching request bookkeeping across operations.
 */
export class IdemAService extends RewardsService {
  override earn(storeId: string, accountId: string, amount: number, requestKey: string): ServiceResult {
    const result = super.earn(storeId, accountId, amount, requestKey);
    this.trimRequestCache();
    return result;
  }

  override redeem(storeId: string, accountId: string, tokenId: string, requestKey: string): ServiceResult {
    const result = super.redeem(storeId, accountId, tokenId, requestKey);
    this.trimRequestCache();
    return result;
  }

  override cancelEarn(storeId: string, accountId: string, earnRequestKey: string, requestKey: string): ServiceResult {
    const result = super.cancelEarn(storeId, accountId, earnRequestKey, requestKey);
    this.trimRequestCache();
    return result;
  }

  private trimRequestCache(): void {
    if (this.idempotency.size <= REQUEST_CACHE_CAPACITY) return;
    const oldest = this.idempotency.keys().next().value;
    if (oldest !== undefined) this.idempotency.delete(oldest);
  }
}
