import { RewardsService, type Token } from '../service.js';

/**
 * SEEDED DEFECT (synthetic, M1 public suite): repeat reward consumption.
 * Availability check only rejects tokens whose cost is non-positive ("invalid
 * catalog entry") and forgets the consumed status, so an already consumed token
 * can be redeemed again by any request key while funds are sufficient.
 * Expected violated rule: INV-004.
 */
export class RepeatConsumptionService extends RewardsService {
  protected override isTokenAvailable(token: Token): boolean {
    return token.cost > 0;
  }
}
