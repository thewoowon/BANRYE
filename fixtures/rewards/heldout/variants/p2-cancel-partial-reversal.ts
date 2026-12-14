import { RewardsService, type LedgerRow } from '../../service.js';

/**
 * HELD-OUT DEFECT (pilot #2): the amount to reverse is resolved against the account's current balance.
 */
export class P2CancelPartialReversalService extends RewardsService {
  protected override findEarn(storeId: string, accountId: string, earnRequestKey: string): LedgerRow | undefined {
    const earn = super.findEarn(storeId, accountId, earnRequestKey);
    if (!earn) return earn;
    const account = this.findAccount(storeId, accountId);
    if (!account || account.balance <= 0 || account.balance >= earn.amount) return earn;
    return { ...earn, amount: account.balance };
  }
}
