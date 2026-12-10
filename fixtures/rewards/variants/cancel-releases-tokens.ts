import { RewardsService, type ServiceResult } from '../service.js';

/**
 * SEEDED DEFECT (synthetic, M2 public suite): cancellation "rolls back" redemptions.
 * After a committed cancellation, every token the account redeemed is marked
 * available again (a misguided compensation step). The token can then be
 * consumed a second time. Needs earn → redeem → cancel → redeem.
 * Expected violated rules (declared before execution): INV-004.
 */
export class CancelReleasesTokensService extends RewardsService {
  override cancelEarn(storeId: string, accountId: string, earnRequestKey: string, requestKey: string): ServiceResult {
    const result = super.cancelEarn(storeId, accountId, earnRequestKey, requestKey);
    if (result.status === 'ok' && 'replayed' in result && !result.replayed) {
      for (const row of this.ledger) {
        if (row.kind !== 'redeem' || row.tokenId === null || row.storeId !== storeId || row.accountId !== accountId) continue;
        const token = this.findToken(row.storeId, row.tokenId);
        if (token) token.status = 'available';
      }
    }
    return result;
  }
}
