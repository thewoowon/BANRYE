import { RewardsService, type Account, type Token } from '../../service.js';

/**
 * HELD-OUT DEFECT (pilot #2): token usage is derived from the account's redemption history.
 */
export class P2TokenUsagePerAccountService extends RewardsService {
  protected override checkRedemption(account: Account, token: Token): string | null {
    const alreadyUsed = this.ledger.some(
      (row) =>
        row.kind === 'redeem' &&
        row.storeId === account.storeId &&
        row.accountId === account.accountId &&
        row.tokenId === token.tokenId,
    );
    if (alreadyUsed) return 'token_consumed';
    if (!this.hasSufficientPoints(account.balance, token.cost)) return 'insufficient_points';
    return null;
  }
}
