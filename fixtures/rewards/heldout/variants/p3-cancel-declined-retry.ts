import { RewardsService, type ServiceResult } from '../../service.js';

/**
 * HELD-OUT DEFECT (pilot #3): cancellation retry handling.
 */
export class P3CancelDeclinedRetryService extends RewardsService {
  override cancelEarn(storeId: string, accountId: string, earnRequestKey: string, requestKey: string): ServiceResult {
    const result = super.cancelEarn(storeId, accountId, earnRequestKey, requestKey);
    if (result.status === 'rejected' && (result.reason === 'would_overdraw' || result.reason === 'already_cancelled')) {
      const earn = this.findEarn(storeId, accountId, earnRequestKey);
      if (earn) {
        this.idempotency.set(this.idempotencyKey('cancelEarn', storeId, accountId, requestKey), {
          payload: JSON.stringify({ earnRequestKey }),
          entryId: earn.entryId,
        });
      }
    }
    return result;
  }
}
