import { RewardsService, type Account } from '../service.js';

/**
 * SEEDED DEFECT (synthetic, M2 public suite): cross-store account resolution.
 * When an account id is not found in the addressed store, the lookup falls back
 * to any store holding an account with that id ("account ids are unique anyway").
 * An action addressed to store S then mutates an account of another store.
 * Expected violated rules (declared before execution): INV-006.
 */
export class CrossStoreAccountService extends RewardsService {
  protected override findAccount(storeId: string, accountId: string): Account | undefined {
    return super.findAccount(storeId, accountId) ?? [...this.accounts.values()].find((a) => a.accountId === accountId);
  }
}
