import { RewardsService, type ServiceResult } from '../service.js';

/**
 * SEEDED DEFECT (synthetic, M2 public suite): unrecorded promotional bonus.
 * Earns of 500 points or more receive a 1% bonus that is added to the balance
 * but never booked in the ledger.
 * Expected violated rules (declared before execution): INV-001.
 */
export class UnrecordedBonusService extends RewardsService {
  override earn(storeId: string, accountId: string, amount: number, requestKey: string): ServiceResult {
    const result = super.earn(storeId, accountId, amount, requestKey);
    if (result.status === 'ok' && 'replayed' in result && !result.replayed && amount >= 500) {
      const account = this.findAccount(storeId, accountId);
      if (account) account.balance += Math.floor(amount / 100);
    }
    return result;
  }
}
