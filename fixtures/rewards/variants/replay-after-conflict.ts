import { RewardsService, type Operation, type ServiceResult } from '../service.js';

/**
 * SEEDED DEFECT (synthetic, M2 public suite): conflict handling clears the key.
 * A conflicting request is correctly rejected, but the handler also discards the
 * stale-looking idempotency binding. The next request with that key is then
 * processed as new. Needs at least three steps (commit, conflict, retry).
 * Expected violated rules (declared before execution): INV-002 (retry of the
 * original payload commits again); INV-003 (retry of a different payload commits).
 */
export class ReplayAfterConflictService extends RewardsService {
  override earn(storeId: string, accountId: string, amount: number, requestKey: string): ServiceResult {
    return this.clearOnConflict('earn', storeId, accountId, requestKey, super.earn(storeId, accountId, amount, requestKey));
  }

  override redeem(storeId: string, accountId: string, tokenId: string, requestKey: string): ServiceResult {
    return this.clearOnConflict('redeem', storeId, accountId, requestKey, super.redeem(storeId, accountId, tokenId, requestKey));
  }

  override cancelEarn(storeId: string, accountId: string, earnRequestKey: string, requestKey: string): ServiceResult {
    return this.clearOnConflict('cancelEarn', storeId, accountId, requestKey, super.cancelEarn(storeId, accountId, earnRequestKey, requestKey));
  }

  private clearOnConflict(op: Operation, storeId: string, accountId: string, requestKey: string, result: ServiceResult): ServiceResult {
    if (result.status === 'rejected' && result.reason === 'idempotency_conflict') {
      this.idempotency.delete(this.idempotencyKey(op, storeId, accountId, requestKey));
    }
    return result;
  }
}
