import { RewardsService, type Account, type Token } from '../../service.js';

/**
 * HELD-OUT DEFECT (pilot #3): redemption spendable balance.
 */
export class P3RedeemPendingReversalsService extends RewardsService {
  protected override checkRedemption(account: Account, token: Token): string | null {
    if (!this.isTokenAvailable(token)) return 'token_consumed';
    if (!this.hasSufficientPoints(this.spendable(account), token.cost)) return 'insufficient_points';
    return null;
  }

  private spendable(account: Account): number {
    let pendingReversals = 0;
    for (const row of this.ledger) {
      if (row.kind === 'cancel' && row.storeId === account.storeId && row.accountId === account.accountId) {
        pendingReversals += row.amount;
      }
    }
    return account.balance - pendingReversals;
  }
}
