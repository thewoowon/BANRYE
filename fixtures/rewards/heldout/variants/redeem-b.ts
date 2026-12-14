import { RewardsService, type Account, type ServiceResult, type Token } from '../../service.js';

/**
 * HELD-OUT DEFECT (non-independent LLM pilot): variant touching balance lookup for redemption.
 */
export class RedeemBService extends RewardsService {
  private readonly lastBalance = new Map<string, number>();

  override query(storeId: string, accountId: string): ServiceResult {
    const result = super.query(storeId, accountId);
    if (result.status === 'ok' && 'balance' in result) this.lastBalance.set(this.accountKey(storeId, accountId), result.balance);
    return result;
  }

  protected override checkRedemption(account: Account, token: Token): string | null {
    if (!this.isTokenAvailable(token)) return 'token_consumed';
    const balance = this.lastBalance.get(this.accountKey(account.storeId, account.accountId)) ?? account.balance;
    if (!this.hasSufficientPoints(balance, token.cost)) return 'insufficient_points';
    return null;
  }
}
