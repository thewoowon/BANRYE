import { RewardsService, type Account, type ServiceResult, type Token } from '../../service.js';

/**
 * HELD-OUT DEFECT (pilot #2): redemption eligibility reads a per-account balance cache
 * that is refreshed by earn and redeem.
 */
export class P2RedeemBalanceCacheService extends RewardsService {
  private readonly balanceCache = new Map<string, number>();

  override earn(storeId: string, accountId: string, amount: number, requestKey: string): ServiceResult {
    const result = super.earn(storeId, accountId, amount, requestKey);
    this.refreshBalance(storeId, accountId);
    return result;
  }

  override redeem(storeId: string, accountId: string, tokenId: string, requestKey: string): ServiceResult {
    const result = super.redeem(storeId, accountId, tokenId, requestKey);
    this.refreshBalance(storeId, accountId);
    return result;
  }

  protected override checkRedemption(account: Account, token: Token): string | null {
    if (!this.isTokenAvailable(token)) return 'token_consumed';
    const cached = this.balanceCache.get(this.accountKey(account.storeId, account.accountId));
    const balance = cached ?? account.balance;
    if (!this.hasSufficientPoints(balance, token.cost)) return 'insufficient_points';
    return null;
  }

  private refreshBalance(storeId: string, accountId: string): void {
    const account = this.findAccount(storeId, accountId);
    if (account) this.balanceCache.set(this.accountKey(account.storeId, account.accountId), account.balance);
  }
}
