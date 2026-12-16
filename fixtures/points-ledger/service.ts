/**
 * Repository-owned SYNTHETIC points-ledger service: the reference-correct implementation of the policy in
 * docs/points-ledger-domain.md, written from that text. It exists to test the points-ledger domain pack
 * (oracles, generators, harness) without any external system. Not a real product.
 */
export interface SeedCustomer {
  customerId: string;
  record: 'composite' | 'legacy';
  points: number | null;
  stamps: number;
  level: number;
  coupons: number;
}
export interface SeedStore {
  storeId: string;
  mode: 'point' | 'stamp';
  earnMode: 'manual' | 'rate';
  rateBps: number;
  customers: SeedCustomer[];
}
export interface SeedData {
  stores: SeedStore[];
}

export interface CustomerRecord {
  storeId: string;
  customerId: string;
  record: 'composite' | 'legacy';
  points: number | null;
  stamps: number;
  level: number;
  coupons: number;
  recent: { action: 'earn' | 'use'; amount: number }[];
}
export interface LedgerRow {
  storeId: string;
  customerId: string;
  action: 'earn' | 'use';
  amount: number;
  source: string | null;
  purchaseAmount: number | null;
  rateBps: number | null;
}
export type ServiceResult = { status: 'ok'; balance: number; amount: number } | { status: 'rejected'; reason: string };
export interface BatchOp {
  kind: 'earn' | 'use';
  storeId: string;
  customerId: string;
  entered: number;
}
export type BatchResult = { status: 'batch'; results: ServiceResult[] };

export const MAX_PURCHASE = 10_000_000;
export const MAX_RATE_BPS = 10_000;
export const RECENT_LIMIT = 10;

export class PointsLedgerService {
  protected readonly stores = new Map<string, SeedStore>();
  protected readonly records: CustomerRecord[] = [];
  protected readonly ledger: LedgerRow[] = [];

  constructor(seed: SeedData) {
    for (const s of seed.stores) {
      this.stores.set(s.storeId, s);
      for (const c of s.customers) this.records.push({ storeId: s.storeId, ...c, recent: [] });
    }
  }

  /** Current-layout record of this store first, then a legacy record that belongs to this store. */
  protected findRecord(storeId: string, customerId: string): CustomerRecord | undefined {
    return (
      this.records.find((r) => r.record === 'composite' && r.storeId === storeId && r.customerId === customerId) ??
      this.records.find((r) => r.record === 'legacy' && r.customerId === customerId && r.storeId === storeId)
    );
  }

  protected balance(r: CustomerRecord): number {
    return r.points ?? r.stamps;
  }

  /** Points an earn applies, or undefined when the earn must be rejected. */
  protected earnPoints(store: SeedStore, entered: number): number | undefined {
    if (!Number.isSafeInteger(entered) || entered < 1) return undefined;
    if (store.earnMode !== 'rate' || store.rateBps <= 0) return entered;
    if (entered > MAX_PURCHASE || store.rateBps > MAX_RATE_BPS) return undefined;
    const points = Math.floor((entered * store.rateBps) / 10_000);
    return points >= 1 ? points : undefined;
  }

  protected canUse(balance: number, entered: number): boolean {
    return Number.isSafeInteger(entered) && entered >= 1 && entered <= balance;
  }

  protected appendLedger(row: LedgerRow): void {
    this.ledger.push(row);
  }

  protected pushRecent(r: CustomerRecord, action: 'earn' | 'use', amount: number): void {
    r.recent = [{ action, amount }, ...r.recent].slice(0, RECENT_LIMIT);
  }

  protected pointStore(storeId: string): SeedStore | undefined {
    const store = this.stores.get(storeId);
    return store && store.mode === 'point' ? store : undefined;
  }

  earn(storeId: string, customerId: string, entered: number): ServiceResult {
    const store = this.pointStore(storeId);
    if (!store) return { status: 'rejected', reason: 'not_point_store' };
    const points = this.earnPoints(store, entered);
    if (points === undefined) return { status: 'rejected', reason: 'invalid_amount' };
    const r = this.findRecord(storeId, customerId);
    if (!r) return { status: 'rejected', reason: 'unknown_customer' };
    r.points = this.balance(r) + points;
    this.pushRecent(r, 'earn', points);
    const rate = store.earnMode === 'rate' && store.rateBps > 0;
    this.appendLedger({
      storeId,
      customerId,
      action: 'earn',
      amount: points,
      source: rate ? 'rate' : 'manual',
      purchaseAmount: rate ? entered : null,
      rateBps: rate ? store.rateBps : null,
    });
    return { status: 'ok', balance: r.points, amount: points };
  }

  use(storeId: string, customerId: string, entered: number): ServiceResult {
    if (!this.pointStore(storeId)) return { status: 'rejected', reason: 'not_point_store' };
    const r = this.findRecord(storeId, customerId);
    if (!r) return { status: 'rejected', reason: 'unknown_customer' };
    if (!this.canUse(this.balance(r), entered)) return { status: 'rejected', reason: 'insufficient_points' };
    r.points = this.balance(r) - entered;
    this.pushRecent(r, 'use', entered);
    this.appendLedger({ storeId, customerId, action: 'use', amount: entered, source: 'manual', purchaseAmount: null, rateBps: null });
    return { status: 'ok', balance: r.points, amount: entered };
  }

  /**
   * Operations submitted together. The reference service is single-threaded, so it applies them one at a
   * time — deliberately in reverse submission order, so that judges must accept any one-at-a-time order.
   */
  concurrent(ops: readonly BatchOp[]): BatchResult {
    const results: ServiceResult[] = new Array<ServiceResult>(ops.length);
    for (let i = ops.length - 1; i >= 0; i -= 1) results[i] = this.apply(ops[i]!);
    return { status: 'batch', results };
  }

  protected apply(op: BatchOp): ServiceResult {
    return op.kind === 'earn' ? this.earn(op.storeId, op.customerId, op.entered) : this.use(op.storeId, op.customerId, op.entered);
  }

  snapshot(): { customers: CustomerRecord[]; ledger: LedgerRow[] } {
    return structuredClone({ customers: this.records, ledger: this.ledger });
  }
}
