import { RewardsService, type LedgerRow } from '../../service.js';

/**
 * HELD-OUT DEFECT (non-independent LLM pilot): variant touching earn lookup during cancellation.
 */
export class CancelAService extends RewardsService {
  protected override findEarn(storeId: string, accountId: string, earnRequestKey: string): LedgerRow | undefined {
    const earn = super.findEarn(storeId, accountId, earnRequestKey);
    const account = this.findAccount(storeId, accountId);
    if (!earn || !account) return earn;
    // Reverse only what is still available on the account.
    if (account.balance > 0 && account.balance < earn.amount) return { ...earn, amount: account.balance };
    return earn;
  }
}
