import { RewardsService, type ServiceResult } from '../../service.js';

/**
 * HELD-OUT DEFECT (pilot #2): refused cancellation attempts are kept for later follow-up.
 */
export class P2CancelFailureAuditService extends RewardsService {
  override cancelEarn(storeId: string, accountId: string, earnRequestKey: string, requestKey: string): ServiceResult {
    const result = super.cancelEarn(storeId, accountId, earnRequestKey, requestKey);
    if (result.status === 'rejected' && result.reason === 'would_overdraw') {
      const account = this.findAccount(storeId, accountId);
      const earn = this.findEarn(storeId, accountId, earnRequestKey);
      if (account && earn) {
        this.appendLedger({ storeId: account.storeId, accountId: account.accountId, kind: 'cancel', amount: 0, tokenId: null, reverses: earn.entryId });
      }
    }
    return result;
  }
}
