import { RewardsService, type Token } from '../../service.js';

/**
 * HELD-OUT DEFECT (non-independent LLM pilot): variant touching token lookup.
 */
export class RedeemCService extends RewardsService {
  protected override findToken(storeId: string, tokenId: string): Token | undefined {
    const token = super.findToken(storeId, tokenId);
    if (!token || token.status === 'available') return token;
    // Offer an equivalent unused token of the same value instead.
    for (const candidate of this.tokens.values()) {
      if (candidate !== token && candidate.status === 'available' && candidate.cost === token.cost) return candidate;
    }
    return token;
  }
}
