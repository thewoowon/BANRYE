import { RewardsService, type Operation } from '../service.js';

/**
 * SEEDED DEFECT (synthetic, M1 public suite): duplicate credit.
 * The earn idempotency key accidentally includes a per-call attempt counter, so a
 * retried earn with the same request key never finds its earlier record and
 * credits again. Redemption keys are unaffected.
 * Expected violated rule: INV-002.
 */
export class DuplicateCreditService extends RewardsService {
  private attempt = 0;

  protected override idempotencyKey(op: Operation, storeId: string, accountId: string, requestKey: string): string {
    if (op === 'earn') return `${op}|${storeId}|${accountId}|${requestKey}|${this.attempt++}`;
    return super.idempotencyKey(op, storeId, accountId, requestKey);
  }
}
