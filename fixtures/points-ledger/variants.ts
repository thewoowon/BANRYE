import { PointsLedgerService, type BatchOp, type BatchResult, type CustomerRecord, type LedgerRow, type SeedStore, type ServiceResult } from './service.js';

/**
 * Seeded defects for the synthetic points-ledger fixture (one per rule family). Each overrides one hook of
 * the reference service; descriptions name the rule they are designed to violate.
 */

/** PL-001/PL-002 family: large earns update the balance but their ledger entry is lost. */
export class LostEntryService extends PointsLedgerService {
  protected override appendLedger(row: LedgerRow): void {
    if (row.action === 'earn' && row.amount >= 1000) return;
    super.appendLedger(row);
  }
}

/** PL-004 family: rate earns round up instead of down. */
export class RateRoundUpService extends PointsLedgerService {
  protected override earnPoints(store: SeedStore, entered: number): number | undefined {
    const points = super.earnPoints(store, entered);
    if (points === undefined || store.earnMode !== 'rate') return points;
    return Math.ceil((entered * store.rateBps) / 10_000);
  }
}

/** PL-003 family: use is checked against the opening balance, not the current one. */
export class StaleBalanceService extends PointsLedgerService {
  private readonly opening = new Map<string, number>();
  protected override findRecord(storeId: string, customerId: string): CustomerRecord | undefined {
    const r = super.findRecord(storeId, customerId);
    if (r && !this.opening.has(`${storeId}|${customerId}`)) this.opening.set(`${storeId}|${customerId}`, this.balance(r));
    return r;
  }
  override use(storeId: string, customerId: string, entered: number) {
    const r = this.findRecord(storeId, customerId);
    const opening = this.opening.get(`${storeId}|${customerId}`);
    if (r && opening !== undefined && entered >= 1 && entered <= opening && entered > this.balance(r)) {
      r.points = this.balance(r) - entered;
      this.pushRecent(r, 'use', entered);
      this.appendLedger({ storeId, customerId, action: 'use', amount: entered, source: 'manual', purchaseAmount: null, rateBps: null });
      return { status: 'ok' as const, balance: r.points, amount: entered };
    }
    return super.use(storeId, customerId, entered);
  }
}

/** PL-007 family: a legacy record is found regardless of the store it belongs to. */
export class LegacyAnyStoreService extends PointsLedgerService {
  protected override findRecord(storeId: string, customerId: string): CustomerRecord | undefined {
    return super.findRecord(storeId, customerId) ?? this.records.find((r) => r.record === 'legacy' && r.customerId === customerId);
  }
}

/** PL-006 family: point operations are not refused on stamp-mode stores. */
export class StampStorePointsService extends PointsLedgerService {
  protected override pointStore(storeId: string): SeedStore | undefined {
    return this.stores.get(storeId);
  }
}

/** PL-008 family: the recent summary is not capped. */
export class RecentUncappedService extends PointsLedgerService {
  protected override pushRecent(r: CustomerRecord, action: 'earn' | 'use', amount: number): void {
    r.recent = [{ action, amount }, ...r.recent];
  }
}

/**
 * PL-009 family (lost update): every operation of a batch reads the balance as it was when the batch arrived
 * and writes its own result over it, as two devices doing read-modify-write without a transaction would.
 */
export class LostUpdateService extends PointsLedgerService {
  override concurrent(ops: readonly BatchOp[]): BatchResult {
    const snapshot = new Map(this.records.map((r) => [r, this.balance(r)]));
    const results = ops.map((op): ServiceResult => {
      const r = this.findRecord(op.storeId, op.customerId);
      const read = r ? snapshot.get(r) : undefined;
      if (!r || read === undefined) return this.apply(op);
      const current = this.balance(r);
      r.points = read; // the stale read this operation started from
      const result = this.apply(op);
      if (result.status !== 'ok') r.points = current;
      return result;
    });
    return { status: 'batch', results };
  }
}

/** PL-003 / PL-009 family: every use of a batch is checked against the balance when the batch arrived. */
export class BatchOverdraftService extends PointsLedgerService {
  override concurrent(ops: readonly BatchOp[]): BatchResult {
    const opening = new Map(this.records.map((r) => [r, this.balance(r)]));
    const results = ops.map((op): ServiceResult => {
      const r = this.findRecord(op.storeId, op.customerId);
      if (op.kind !== 'use' || !r || !this.pointStore(op.storeId)) return this.apply(op);
      if (!(Number.isSafeInteger(op.entered) && op.entered >= 1 && op.entered <= (opening.get(r) ?? 0))) return { status: 'rejected', reason: 'insufficient_points' };
      r.points = this.balance(r) - op.entered;
      this.pushRecent(r, 'use', op.entered);
      this.appendLedger({ storeId: op.storeId, customerId: op.customerId, action: 'use', amount: op.entered, source: 'manual', purchaseAmount: null, rateBps: null });
      return { status: 'ok', balance: r.points, amount: op.entered };
    });
    return { status: 'batch', results };
  }
}
