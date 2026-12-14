import { RewardsService, type ServiceResult } from '../../service.js';

const DUST_THRESHOLD = 5;

/**
 * HELD-OUT DEFECT (pilot #2): very small balances left after a redemption are tidied up.
 */
export class P2RedeemDustSweepService extends RewardsService {
  override redeem(storeId: string, accountId: string, tokenId: string, requestKey: string): ServiceResult {
    const result = super.redeem(storeId, accountId, tokenId, requestKey);
    if (result.status === 'ok' && 'replayed' in result && !result.replayed) {
      const account = this.findAccount(storeId, accountId);
      if (account && account.balance > 0 && account.balance < DUST_THRESHOLD) account.balance = 0;
    }
    return result;
  }
}
