import { RewardsService } from '../service.js';

/**
 * SEEDED DEFECT (synthetic, M2 public suite): cancellation overdraw check.
 * The reversal guard checks that the balance is positive instead of covering
 * the earn amount, so a cancellation with 0 < balance < earn amount commits and
 * drives the balance negative.
 * Expected violated rules (declared before execution): INV-007, INV-005.
 */
export class CancelOverdrawService extends RewardsService {
  protected override canReverse(balance: number, _amount: number): boolean {
    return balance > 0;
  }
}
