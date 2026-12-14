import { RewardsService, type Account, type Token } from '../../service.js';

/**
 * HELD-OUT DEFECT (non-independent LLM pilot): variant touching redemption checks.
 */
export class RedeemAService extends RewardsService {
  protected override checkRedemption(account: Account, token: Token): string | null {
    const alreadyRedeemed = this.ledger.some(
      (r) => r.kind === 'redeem' && r.storeId === account.storeId && r.accountId === account.accountId && r.tokenId === token.tokenId,
    );
    if (alreadyRedeemed) return 'token_consumed';
    if (!this.hasSufficientPoints(account.balance, token.cost)) return 'insufficient_points';
    return null;
  }
}
