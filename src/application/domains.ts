import type { AnyDomainPack } from '../domains/domain-pack.js';
import { pointsLedgerDomain } from '../domains/points-ledger/index.js';
import { rewardsDomain } from '../domains/rewards/index.js';

/** Registry of domain packs compiled into this engine build. */
export const DOMAINS: ReadonlyMap<string, AnyDomainPack> = new Map<string, AnyDomainPack>([
  [rewardsDomain.id, rewardsDomain],
  [pointsLedgerDomain.id, pointsLedgerDomain],
]);
