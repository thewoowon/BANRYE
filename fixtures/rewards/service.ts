/**
 * SYNTHETIC rewards service — the system under test (SUT) for BANRYE M1.
 *
 * Deliberately written like an ordinary in-memory application service. It is
 * NOT Pointo and makes no claim about any real system. The verification engine
 * never imports this file; it reaches it only through the TargetAdapter in
 * ./adapter.ts. Defective variants in ./variants override single protected
 * methods to inject one semantic defect each.
 */

export const MAX_EARN = 100_000;

export interface SeedData {
  stores: { storeId: string; accounts: { accountId: string; openingBalance: number }[]; tokens: { tokenId: string; cost: number }[] }[];
}

export type ServiceResult =
  | { status: 'ok'; entryId: string; replayed: boolean }
  | { status: 'ok'; balance: number }
  | { status: 'rejected'; reason: string };

export interface Account {
  storeId: string;
  accountId: string;
  balance: number;
}
export interface Token {
  storeId: string;
  tokenId: string;
  cost: number;
  status: 'available' | 'consumed';
}
export interface LedgerRow {
  entryId: string;
  storeId: string;
  accountId: string;
  kind: 'earn' | 'redeem' | 'cancel';
  amount: number;
  tokenId: string | null;
  reverses: string | null;
}
interface IdempotencyRecord {
  payload: string;
  entryId: string;
}

export type Operation = 'earn' | 'redeem' | 'cancelEarn';

export class RewardsService {
  protected readonly accounts = new Map<string, Account>();
  protected readonly tokens = new Map<string, Token>();
  protected readonly ledger: LedgerRow[] = [];
  protected readonly idempotency = new Map<string, IdempotencyRecord>();
  /** First committed earn per (store, account, earn request key); not routed through overridable hooks. */
  private readonly earnsByKey = new Map<string, string>();
  /** entryIds of earns that have been cancelled. */
  protected readonly cancelled = new Set<string>();
  /** Incidental: not part of the domain projection. */
  protected readonly requestLog: string[] = [];
  protected nextEntry = 1;

  constructor(seed: SeedData) {
    for (const store of seed.stores) {
      for (const a of store.accounts) {
        this.accounts.set(this.accountKey(store.storeId, a.accountId), {
          storeId: store.storeId,
          accountId: a.accountId,
          balance: a.openingBalance,
        });
      }
      for (const t of store.tokens) {
        this.tokens.set(this.tokenKey(store.storeId, t.tokenId), {
          storeId: store.storeId,
          tokenId: t.tokenId,
          cost: t.cost,
          status: 'available',
        });
      }
    }
  }

  earn(storeId: string, accountId: string, amount: number, requestKey: string): ServiceResult {
    this.requestLog.push(`earn:${storeId}:${accountId}:${requestKey}`);
    const account = this.findAccount(storeId, accountId);
    if (!account) return reject('unknown_account');

    const key = this.idempotencyKey('earn', storeId, accountId, requestKey);
    const payload = JSON.stringify({ amount });
    const prior = this.idempotency.get(key);
    if (prior) {
      if (prior.payload !== payload) return reject('idempotency_conflict');
      return { status: 'ok', entryId: prior.entryId, replayed: true };
    }

    if (!Number.isInteger(amount) || amount < 1 || amount > MAX_EARN) return reject('invalid_amount');

    const entryId = this.appendLedger({ storeId: account.storeId, accountId: account.accountId, kind: 'earn', amount, tokenId: null, reverses: null });
    account.balance += amount;
    this.idempotency.set(key, { payload, entryId });
    const earnKey = `${storeId}|${accountId}|${requestKey}`;
    if (!this.earnsByKey.has(earnKey)) this.earnsByKey.set(earnKey, entryId);
    return { status: 'ok', entryId, replayed: false };
  }

  redeem(storeId: string, accountId: string, tokenId: string, requestKey: string): ServiceResult {
    this.requestLog.push(`redeem:${storeId}:${accountId}:${requestKey}`);
    const account = this.findAccount(storeId, accountId);
    if (!account) return reject('unknown_account');

    const key = this.idempotencyKey('redeem', storeId, accountId, requestKey);
    const payload = JSON.stringify({ tokenId });
    const prior = this.idempotency.get(key);
    if (prior) {
      if (prior.payload !== payload) return reject('idempotency_conflict');
      return { status: 'ok', entryId: prior.entryId, replayed: true };
    }

    const token = this.findToken(storeId, tokenId);
    if (!token) return reject('unknown_token');

    const refusal = this.checkRedemption(account, token);
    if (refusal) return reject(refusal);

    token.status = 'consumed';
    account.balance -= token.cost;
    const entryId = this.appendLedger({ storeId: account.storeId, accountId: account.accountId, kind: 'redeem', amount: -token.cost, tokenId, reverses: null });
    this.idempotency.set(key, { payload, entryId });
    return { status: 'ok', entryId, replayed: false };
  }

  /** Reverse a committed earn identified by its request key (synthetic policy, contract v2). */
  cancelEarn(storeId: string, accountId: string, earnRequestKey: string, requestKey: string): ServiceResult {
    this.requestLog.push(`cancelEarn:${storeId}:${accountId}:${requestKey}`);
    const account = this.findAccount(storeId, accountId);
    if (!account) return reject('unknown_account');

    const key = this.idempotencyKey('cancelEarn', storeId, accountId, requestKey);
    const payload = JSON.stringify({ earnRequestKey });
    const prior = this.idempotency.get(key);
    if (prior) {
      if (prior.payload !== payload) return reject('idempotency_conflict');
      return { status: 'ok', entryId: prior.entryId, replayed: true };
    }

    const earn = this.findEarn(storeId, accountId, earnRequestKey);
    if (!earn) return reject('unknown_earn');
    if (this.cancelled.has(earn.entryId)) return reject('already_cancelled');
    if (!this.canReverse(account.balance, earn.amount)) return reject('would_overdraw');

    this.cancelled.add(earn.entryId);
    account.balance -= earn.amount;
    const entryId = this.appendLedger({ storeId: account.storeId, accountId: account.accountId, kind: 'cancel', amount: -earn.amount, tokenId: null, reverses: earn.entryId });
    this.idempotency.set(key, { payload, entryId });
    return { status: 'ok', entryId, replayed: false };
  }

  query(storeId: string, accountId: string): ServiceResult {
    const account = this.findAccount(storeId, accountId);
    if (!account) return reject('unknown_account');
    return { status: 'ok', balance: account.balance };
  }

  /** Domain projection only (no request log, counters or idempotency cache). */
  snapshot(): { accounts: Account[]; ledger: LedgerRow[]; tokens: Token[] } {
    return {
      accounts: [...this.accounts.values()].map((a) => ({ ...a })),
      ledger: this.ledger.map((r) => ({ ...r })),
      tokens: [...this.tokens.values()].map((t) => ({ ...t })),
    };
  }

  // ---- extension points (overridden by defective variants) ----------------------

  protected idempotencyKey(op: Operation, storeId: string, accountId: string, requestKey: string): string {
    return `${op}|${storeId}|${accountId}|${requestKey}`;
  }

  protected findAccount(storeId: string, accountId: string): Account | undefined {
    return this.accounts.get(this.accountKey(storeId, accountId));
  }

  protected findToken(storeId: string, tokenId: string): Token | undefined {
    return this.tokens.get(this.tokenKey(storeId, tokenId));
  }

  /** Whether reversing `amount` keeps the balance non-negative. */
  protected canReverse(balance: number, amount: number): boolean {
    return balance >= amount;
  }

  protected isTokenAvailable(token: Token): boolean {
    return token.status === 'available';
  }

  protected hasSufficientPoints(balance: number, cost: number): boolean {
    return balance >= cost;
  }

  /** Returns a rejection reason, or null when the redemption may proceed. */
  protected checkRedemption(account: Account, token: Token): string | null {
    if (!this.isTokenAvailable(token)) return 'token_consumed';
    if (!this.hasSufficientPoints(account.balance, token.cost)) return 'insufficient_points';
    return null;
  }

  // ---- internals -----------------------------------------------------------------

  /** The committed earn bound to (store, account, earn request key), if any. */
  protected findEarn(storeId: string, accountId: string, earnRequestKey: string): LedgerRow | undefined {
    const entryId = this.earnsByKey.get(`${storeId}|${accountId}|${earnRequestKey}`);
    if (entryId === undefined) return undefined;
    return this.ledger.find((r) => r.entryId === entryId && r.kind === 'earn');
  }

  protected appendLedger(row: Omit<LedgerRow, 'entryId'>): string {
    const entryId = `e${this.nextEntry++}`;
    this.ledger.push({ entryId, ...row });
    return entryId;
  }

  protected accountKey(storeId: string, accountId: string): string {
    return `${storeId}/${accountId}`;
  }

  protected tokenKey(storeId: string, tokenId: string): string {
    return `${storeId}/${tokenId}`;
  }
}

function reject(reason: string): ServiceResult {
  return { status: 'rejected', reason };
}
