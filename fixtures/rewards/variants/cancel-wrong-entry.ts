import { RewardsService, type LedgerRow } from '../service.js';

/**
 * SEEDED DEFECT (synthetic, M2 public suite): cancellation reverses the wrong earn.
 * The referenced earn is validated to exist, but the reversal is applied to the
 * account's most recent earn instead. Visible only when the account has more
 * than one earn with different amounts.
 * Expected violated rules (declared before execution): INV-007.
 */
export class CancelWrongEntryService extends RewardsService {
  protected override findEarn(storeId: string, accountId: string, earnRequestKey: string): LedgerRow | undefined {
    if (!super.findEarn(storeId, accountId, earnRequestKey)) return undefined;
    return this.ledger.filter((r) => r.kind === 'earn' && r.storeId === storeId && r.accountId === accountId).at(-1);
  }
}
