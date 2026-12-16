import { RewardsService, type ServiceResult } from '../../service.js';

/**
 * HELD-OUT DEFECT (pilot #3): earn lookup for cancellation through a request index.
 */
export class P3CancelGlobalEarnIndexService extends RewardsService {
  private readonly earnsByRequest = new Map<string, string>();

  override earn(storeId: string, accountId: string, amount: number, requestKey: string): ServiceResult {
    const result = super.earn(storeId, accountId, amount, requestKey);
    if (result.status === 'ok' && 'entryId' in result && !result.replayed && !this.earnsByRequest.has(requestKey)) {
      this.earnsByRequest.set(requestKey, result.entryId);
    }
    return result;
  }

  override cancelEarn(storeId: string, accountId: string, earnRequestKey: string, requestKey: string): ServiceResult {
    const caller = this.findAccount(storeId, accountId);
    if (!caller) return rejected('unknown_account');

    const key = this.idempotencyKey('cancelEarn', storeId, accountId, requestKey);
    const payload = earnRequestKey;
    const prior = this.idempotency.get(key);
    if (prior) {
      if (prior.payload !== payload) return rejected('idempotency_conflict');
      return { status: 'ok', entryId: prior.entryId, replayed: true };
    }

    const earnId = this.earnsByRequest.get(earnRequestKey);
    const earn = earnId === undefined ? undefined : this.ledger.find((r) => r.entryId === earnId && r.kind === 'earn');
    if (!earn) return rejected('unknown_earn');
    if (this.cancelled.has(earn.entryId)) return rejected('already_cancelled');

    const owner = this.findAccount(earn.storeId, earn.accountId);
    if (!owner || !this.canReverse(owner.balance, earn.amount)) return rejected('would_overdraw');

    this.cancelled.add(earn.entryId);
    owner.balance -= earn.amount;
    const entryId = this.appendLedger({ storeId: owner.storeId, accountId: owner.accountId, kind: 'cancel', amount: -earn.amount, tokenId: null, reverses: earn.entryId });
    this.idempotency.set(key, { payload, entryId });
    return { status: 'ok', entryId, replayed: false };
  }
}

function rejected(reason: string): ServiceResult {
  return { status: 'rejected', reason };
}
