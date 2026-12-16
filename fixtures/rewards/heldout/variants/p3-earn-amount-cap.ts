import { MAX_EARN, RewardsService, type ServiceResult } from '../../service.js';

/**
 * HELD-OUT DEFECT (pilot #3): earn input normalization.
 */
export class P3EarnAmountCapService extends RewardsService {
  override earn(storeId: string, accountId: string, amount: number, requestKey: string): ServiceResult {
    const normalized = Number.isInteger(amount) && amount > MAX_EARN ? MAX_EARN : amount;
    return super.earn(storeId, accountId, normalized, requestKey);
  }
}
