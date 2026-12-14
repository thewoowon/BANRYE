import { RewardsService, type ServiceResult } from '../../service.js';

/**
 * HELD-OUT DEFECT (non-independent LLM pilot): variant touching cancellation bookkeeping.
 */
export class CancelCService extends RewardsService {
  override cancelEarn(storeId: string, accountId: string, earnRequestKey: string, requestKey: string): ServiceResult {
    const result = super.cancelEarn(storeId, accountId, earnRequestKey, requestKey);
    if (result.status === 'rejected' && result.reason === 'already_cancelled') {
      const account = this.findAccount(storeId, accountId);
      const earn = this.findEarn(storeId, accountId, earnRequestKey);
      if (account && earn) {
        this.appendLedger({ storeId: account.storeId, accountId: account.accountId, kind: 'cancel', amount: 0, tokenId: null, reverses: earn.entryId });
      }
    }
    return result;
  }
}
