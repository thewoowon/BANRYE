import { RewardsService, type ServiceResult } from '../../service.js';

/**
 * HELD-OUT DEFECT (pilot #3): redemption conflict handling.
 */
export class P3RedeemConflictReleaseService extends RewardsService {
  override redeem(storeId: string, accountId: string, tokenId: string, requestKey: string): ServiceResult {
    const result = super.redeem(storeId, accountId, tokenId, requestKey);
    if (result.status === 'rejected' && result.reason === 'idempotency_conflict') {
      const held = this.idempotency.get(this.idempotencyKey('redeem', storeId, accountId, requestKey));
      const row = held ? this.ledger.find((r) => r.entryId === held.entryId) : undefined;
      const heldTokenId = row?.tokenId;
      if (heldTokenId) {
        const token = this.findToken(storeId, heldTokenId);
        if (token) token.status = 'available';
      }
    }
    return result;
  }
}
