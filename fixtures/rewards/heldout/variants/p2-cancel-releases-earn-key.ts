import { RewardsService, type ServiceResult } from '../../service.js';

/**
 * HELD-OUT DEFECT (pilot #2): after a committed cancellation the earn request record is housekept.
 */
export class P2CancelReleasesEarnKeyService extends RewardsService {
  override cancelEarn(storeId: string, accountId: string, earnRequestKey: string, requestKey: string): ServiceResult {
    const result = super.cancelEarn(storeId, accountId, earnRequestKey, requestKey);
    if (result.status === 'ok' && 'replayed' in result && !result.replayed) {
      this.idempotency.delete(this.idempotencyKey('earn', storeId, accountId, earnRequestKey));
    }
    return result;
  }
}
