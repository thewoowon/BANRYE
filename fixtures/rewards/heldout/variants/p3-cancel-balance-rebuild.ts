import { RewardsService, type Account, type SeedData, type ServiceResult } from '../../service.js';

/**
 * HELD-OUT DEFECT (pilot #3): balance refresh after cancellation.
 */
export class P3CancelBalanceRebuildService extends RewardsService {
  private readonly opening = new Map<string, number>();

  constructor(seed: SeedData) {
    super(seed);
    for (const a of this.accounts.values()) this.opening.set(this.accountKey(a.storeId, a.accountId), a.balance);
  }

  override cancelEarn(storeId: string, accountId: string, earnRequestKey: string, requestKey: string): ServiceResult {
    const result = super.cancelEarn(storeId, accountId, earnRequestKey, requestKey);
    if (result.status === 'ok' && 'entryId' in result && !result.replayed) {
      const account = this.findAccount(storeId, accountId);
      if (account) account.balance = this.rebuiltBalance(account);
    }
    return result;
  }

  private rebuiltBalance(account: Account): number {
    let balance = this.opening.get(this.accountKey(account.storeId, account.accountId)) ?? 0;
    for (const row of this.ledger) {
      if (row.storeId !== account.storeId || row.accountId !== account.accountId) continue;
      switch (row.kind) {
        case 'earn':
        case 'cancel':
          balance += row.amount;
          break;
      }
    }
    return balance;
  }
}
