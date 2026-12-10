import { RewardsService, type Token } from '../service.js';

/**
 * SEEDED DEFECT (synthetic, M2 public suite): cross-store token resolution.
 * When a token id is not in the addressed store's catalog, the lookup falls back
 * to any store's token with that id. A redemption addressed to store S then
 * consumes another store's token.
 * Expected violated rules (declared before execution): INV-006.
 */
export class CrossStoreTokenService extends RewardsService {
  protected override findToken(storeId: string, tokenId: string): Token | undefined {
    return super.findToken(storeId, tokenId) ?? [...this.tokens.values()].find((t) => t.tokenId === tokenId);
  }
}
