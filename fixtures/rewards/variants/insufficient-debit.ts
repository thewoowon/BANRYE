import { RewardsService } from '../service.js';

/**
 * SEEDED DEFECT (synthetic, M1 public suite): insufficient-balance debit.
 * Off-by-one in the sufficiency check ("allow rounding tolerance of one point"):
 * a balance exactly one point below the cost is accepted and goes negative.
 * Expected violated rule: INV-005.
 */
export class InsufficientDebitService extends RewardsService {
  protected override hasSufficientPoints(balance: number, cost: number): boolean {
    return balance >= cost - 1;
  }
}
