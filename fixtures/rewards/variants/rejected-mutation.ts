import { RewardsService, type Account, type Token } from '../service.js';

/**
 * SEEDED DEFECT (synthetic, M1 public suite): rejected-operation mutation.
 * The token is reserved (marked consumed) before the balance check, and the
 * reservation is not released when the redemption is then rejected for
 * insufficient points. The rejected request mutates token state.
 * Expected violated rule: INV-008.
 */
export class RejectedMutationService extends RewardsService {
  protected override checkRedemption(account: Account, token: Token): string | null {
    if (!this.isTokenAvailable(token)) return 'token_consumed';
    token.status = 'consumed'; // reserve
    if (!this.hasSufficientPoints(account.balance, token.cost)) return 'insufficient_points'; // missing rollback
    return null;
  }
}
