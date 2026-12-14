import { RewardsService, type Token } from '../../service.js';

/**
 * HELD-OUT DEFECT (pilot #2): token lookups go through a small catalog cache.
 */
export class P2TokenCatalogCacheService extends RewardsService {
  private readonly catalog = new Map<string, Token>();

  protected override findToken(storeId: string, tokenId: string): Token | undefined {
    const cached = this.catalog.get(tokenId);
    if (cached) return cached;
    const token = super.findToken(storeId, tokenId);
    if (token) this.catalog.set(tokenId, token);
    return token;
  }
}
