import type { RewardsServiceClass } from '../adapter.js';
import { CancelAService } from './variants/cancel-a.js';
import { CancelBService } from './variants/cancel-b.js';
import { CancelCService } from './variants/cancel-c.js';
import { EarnAService } from './variants/earn-a.js';
import { IdemAService } from './variants/idem-a.js';
import { LedgerAService } from './variants/ledger-a.js';
import { RedeemAService } from './variants/redeem-a.js';
import { RedeemBService } from './variants/redeem-b.js';
import { RedeemCService } from './variants/redeem-c.js';
import { P2RedeemBalanceCacheService } from './variants/p2-redeem-balance-cache.js';
import { P2TokenUsagePerAccountService } from './variants/p2-token-usage-per-account.js';
import { P2TokenCatalogCacheService } from './variants/p2-token-catalog-cache.js';
import { P2CancelReleasesEarnKeyService } from './variants/p2-cancel-releases-earn-key.js';
import { P2IdempotencyCacheLimitService } from './variants/p2-idempotency-cache-limit.js';
import { P2CancelPartialReversalService } from './variants/p2-cancel-partial-reversal.js';
import { P2CancelFailureAuditService } from './variants/p2-cancel-failure-audit.js';
import { P2LedgerDedupeConsecutiveService } from './variants/p2-ledger-dedupe-consecutive.js';
import { P2RedeemDustSweepService } from './variants/p2-redeem-dust-sweep.js';
import { P2EntryIdsPerStoreService } from './variants/p2-entry-ids-per-store.js';
import { P3CancelBalanceRebuildService } from './variants/p3-cancel-balance-rebuild.js';
import { P3CancelDeclinedRetryService } from './variants/p3-cancel-declined-retry.js';
import { P3CancelEntryAmountService } from './variants/p3-cancel-entry-amount.js';
import { P3CancelGlobalEarnIndexService } from './variants/p3-cancel-global-earn-index.js';
import { P3CancelRequestLookupService } from './variants/p3-cancel-request-lookup.js';
import { P3EarnAmountCapService } from './variants/p3-earn-amount-cap.js';
import { P3RedeemConflictReleaseService } from './variants/p3-redeem-conflict-release.js';
import { P3RedeemPendingReversalsService } from './variants/p3-redeem-pending-reversals.js';
import { P3TokenPoolRecycleService } from './variants/p3-token-pool-recycle.js';

/**
 * HELD-OUT VARIANT REGISTRATION POINT.
 *
 * Empty in the engine repository. Only an independent author's sealed submission
 * adds entries here (see docs/heldout/README.md). Registering a variant changes
 * files under fixtures/ only, so the engine code hash recorded at freeze time is
 * unaffected and remains verifiable.
 *
 * Entry name: lowercase letters, digits and dashes; exposed as fixture:rewards:heldout-<name>.
 * `file` is the repository-relative source path, hashed into the target content hash and the seal.
 */
export interface HeldoutVariant {
  readonly service: RewardsServiceClass;
  readonly file: string;
  readonly description: string;
}

export const HELDOUT_VARIANTS: Readonly<Record<string, HeldoutVariant>> = {
  'cancel-a': { service: CancelAService, file: 'fixtures/rewards/heldout/variants/cancel-a.ts', description: 'variant touching earn lookup during cancellation' },
  'cancel-b': { service: CancelBService, file: 'fixtures/rewards/heldout/variants/cancel-b.ts', description: 'variant touching cancellation request keys' },
  'cancel-c': { service: CancelCService, file: 'fixtures/rewards/heldout/variants/cancel-c.ts', description: 'variant touching cancellation bookkeeping' },
  'earn-a': { service: EarnAService, file: 'fixtures/rewards/heldout/variants/earn-a.ts', description: 'variant touching earn request handling' },
  'idem-a': { service: IdemAService, file: 'fixtures/rewards/heldout/variants/idem-a.ts', description: 'variant touching request bookkeeping across operations' },
  'ledger-a': { service: LedgerAService, file: 'fixtures/rewards/heldout/variants/ledger-a.ts', description: 'variant touching ledger writes' },
  'redeem-a': { service: RedeemAService, file: 'fixtures/rewards/heldout/variants/redeem-a.ts', description: 'variant touching redemption checks' },
  'redeem-b': { service: RedeemBService, file: 'fixtures/rewards/heldout/variants/redeem-b.ts', description: 'variant touching balance lookup for redemption' },
  'redeem-c': { service: RedeemCService, file: 'fixtures/rewards/heldout/variants/redeem-c.ts', description: 'variant touching token lookup' },
  'p2-redeem-balance-cache': { service: P2RedeemBalanceCacheService, file: 'fixtures/rewards/heldout/variants/p2-redeem-balance-cache.ts', description: 'Redemption: per-account balance cache' },
  'p2-token-usage-per-account': { service: P2TokenUsagePerAccountService, file: 'fixtures/rewards/heldout/variants/p2-token-usage-per-account.ts', description: 'Redemption: token usage derived from redemption history' },
  'p2-token-catalog-cache': { service: P2TokenCatalogCacheService, file: 'fixtures/rewards/heldout/variants/p2-token-catalog-cache.ts', description: 'Token lookup: catalog cache' },
  'p2-cancel-releases-earn-key': { service: P2CancelReleasesEarnKeyService, file: 'fixtures/rewards/heldout/variants/p2-cancel-releases-earn-key.ts', description: 'Cancellation: post-commit request record housekeeping' },
  'p2-idempotency-cache-limit': { service: P2IdempotencyCacheLimitService, file: 'fixtures/rewards/heldout/variants/p2-idempotency-cache-limit.ts', description: 'Request records: bounded cache' },
  'p2-cancel-partial-reversal': { service: P2CancelPartialReversalService, file: 'fixtures/rewards/heldout/variants/p2-cancel-partial-reversal.ts', description: 'Cancellation: reversal amount resolution' },
  'p2-cancel-failure-audit': { service: P2CancelFailureAuditService, file: 'fixtures/rewards/heldout/variants/p2-cancel-failure-audit.ts', description: 'Cancellation: bookkeeping of refused attempts' },
  'p2-ledger-dedupe-consecutive': { service: P2LedgerDedupeConsecutiveService, file: 'fixtures/rewards/heldout/variants/p2-ledger-dedupe-consecutive.ts', description: 'Ledger: write de-duplication' },
  'p2-redeem-dust-sweep': { service: P2RedeemDustSweepService, file: 'fixtures/rewards/heldout/variants/p2-redeem-dust-sweep.ts', description: 'Redemption: residual balance handling' },
  'p2-entry-ids-per-store': { service: P2EntryIdsPerStoreService, file: 'fixtures/rewards/heldout/variants/p2-entry-ids-per-store.ts', description: 'Ledger: entry identifier allocation' },
  'p3-earn-amount-cap': { service: P3EarnAmountCapService, file: 'fixtures/rewards/heldout/variants/p3-earn-amount-cap.ts', description: 'earn input normalization' },
  'p3-cancel-global-earn-index': { service: P3CancelGlobalEarnIndexService, file: 'fixtures/rewards/heldout/variants/p3-cancel-global-earn-index.ts', description: 'earn lookup for cancellation through a request index' },
  'p3-cancel-request-lookup': { service: P3CancelRequestLookupService, file: 'fixtures/rewards/heldout/variants/p3-cancel-request-lookup.ts', description: 'earn resolution for cancellation' },
  'p3-cancel-declined-retry': { service: P3CancelDeclinedRetryService, file: 'fixtures/rewards/heldout/variants/p3-cancel-declined-retry.ts', description: 'cancellation retry handling' },
  'p3-redeem-conflict-release': { service: P3RedeemConflictReleaseService, file: 'fixtures/rewards/heldout/variants/p3-redeem-conflict-release.ts', description: 'redemption conflict handling' },
  'p3-redeem-pending-reversals': { service: P3RedeemPendingReversalsService, file: 'fixtures/rewards/heldout/variants/p3-redeem-pending-reversals.ts', description: 'redemption spendable balance' },
  'p3-cancel-balance-rebuild': { service: P3CancelBalanceRebuildService, file: 'fixtures/rewards/heldout/variants/p3-cancel-balance-rebuild.ts', description: 'balance refresh after cancellation' },
  'p3-cancel-entry-amount': { service: P3CancelEntryAmountService, file: 'fixtures/rewards/heldout/variants/p3-cancel-entry-amount.ts', description: 'cancellation ledger row construction' },
  'p3-token-pool-recycle': { service: P3TokenPoolRecycleService, file: 'fixtures/rewards/heldout/variants/p3-token-pool-recycle.ts', description: 'token catalog maintenance after redemption' },
};
