import { RewardsService, type ServiceResult } from '../../service.js';

/**
 * HELD-OUT DEFECT (pilot #3): token catalog maintenance after redemption.
 */
export class P3TokenPoolRecycleService extends RewardsService {
  override redeem(storeId: string, accountId: string, tokenId: string, requestKey: string): ServiceResult {
    const result = super.redeem(storeId, accountId, tokenId, requestKey);
    if (result.status === 'ok' && 'entryId' in result && !result.replayed) this.replenish(storeId);
    return result;
  }

  private replenish(storeId: string): void {
    const storeTokens = [...this.tokens.values()].filter((t) => t.storeId === storeId);
    if (storeTokens.every((t) => t.status === 'consumed')) {
      for (const t of storeTokens) t.status = 'available';
    }
  }
}
