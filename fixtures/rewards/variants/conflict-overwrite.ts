import { RewardsService, type ServiceResult } from '../service.js';

/**
 * SEEDED DEFECT (synthetic, M2 public suite): conflicting earn overwrites the key.
 * An earn whose request key is bound to a different amount is treated as a
 * correction: the old binding is dropped and the request is processed as new.
 * Expected violated rules (declared before execution): INV-003 (the conflicting
 * request commits); INV-002 (a later replay of the original payload conflicts
 * again, overwrites again and commits a second time).
 */
export class ConflictOverwriteService extends RewardsService {
  override earn(storeId: string, accountId: string, amount: number, requestKey: string): ServiceResult {
    const key = this.idempotencyKey('earn', storeId, accountId, requestKey);
    const prior = this.idempotency.get(key);
    if (prior && prior.payload !== JSON.stringify({ amount })) this.idempotency.delete(key);
    return super.earn(storeId, accountId, amount, requestKey);
  }
}
