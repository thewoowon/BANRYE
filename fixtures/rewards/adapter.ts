import type { Action, TargetAdapter, TargetSession } from '../../src/core/types.js';
import { UnsupportedActionError } from '../../src/core/errors.js';
import { RewardsService, type SeedData } from './service.js';
import { DuplicateCreditService } from './variants/duplicate-credit.js';
import { RepeatConsumptionService } from './variants/repeat-consumption.js';
import { InsufficientDebitService } from './variants/insufficient-debit.js';
import { RejectedMutationService } from './variants/rejected-mutation.js';
import { UnrecordedBonusService } from './variants/unrecorded-bonus.js';
import { CrossStoreAccountService } from './variants/cross-store-account.js';
import { CrossStoreTokenService } from './variants/cross-store-token.js';
import { ConflictOverwriteService } from './variants/conflict-overwrite.js';
import { ReplayAfterConflictService } from './variants/replay-after-conflict.js';
import { DoubleCancelService } from './variants/double-cancel.js';
import { CancelOverdrawService } from './variants/cancel-overdraw.js';
import { CancelReleasesTokensService } from './variants/cancel-releases-tokens.js';
import { CancelWrongEntryService } from './variants/cancel-wrong-entry.js';

/**
 * Trusted in-process adapter for the repository-owned synthetic rewards fixture.
 * Each session constructs a brand-new service instance from the seed data, so no
 * state is shared between trials, shrink attempts or replays. In-process execution
 * is NOT a security sandbox; only reviewed fixture code may run here (M1 policy).
 */
export const REWARDS_VARIANTS = {
  correct: RewardsService,
  'duplicate-credit': DuplicateCreditService,
  'repeat-consumption': RepeatConsumptionService,
  'insufficient-debit': InsufficientDebitService,
  'rejected-mutation': RejectedMutationService,
  'unrecorded-bonus': UnrecordedBonusService,
  'cross-store-account': CrossStoreAccountService,
  'cross-store-token': CrossStoreTokenService,
  'conflict-overwrite': ConflictOverwriteService,
  'replay-after-conflict': ReplayAfterConflictService,
  'double-cancel': DoubleCancelService,
  'cancel-overdraw': CancelOverdrawService,
  'cancel-releases-tokens': CancelReleasesTokensService,
  'cancel-wrong-entry': CancelWrongEntryService,
} as const;
export type RewardsVariant = keyof typeof REWARDS_VARIANTS;

/** Any service class with the RewardsService public surface (public suite and held-out variants). */
export type RewardsServiceClass = new (seed: SeedData) => RewardsService;

export function createRewardsAdapter(variant: RewardsVariant): TargetAdapter {
  return createServiceAdapter(REWARDS_VARIANTS[variant]);
}

export function createServiceAdapter(ServiceClass: RewardsServiceClass): TargetAdapter {
  return {
    async createSession(initial: unknown, signal: AbortSignal): Promise<TargetSession> {
      if (signal.aborted) throw new Error('session creation aborted');
      const service = new ServiceClass(parseSeed(initial));
      let closed = false;
      const ensureOpen = () => {
        if (closed) throw new Error('session already closed');
      };
      return {
        async observe() {
          ensureOpen();
          return service.snapshot();
        },
        async execute(action: Action) {
          ensureOpen();
          const i = action.input;
          switch (action.kind) {
            case 'earn':
              return service.earn(str(i['storeId']), str(i['accountId']), num(i['amount']), str(i['requestKey']));
            case 'redeem':
              return service.redeem(str(i['storeId']), str(i['accountId']), str(i['tokenId']), str(i['requestKey']));
            case 'cancelEarn':
              return service.cancelEarn(str(i['storeId']), str(i['accountId']), str(i['earnRequestKey']), str(i['requestKey']));
            case 'query':
              return service.query(str(i['storeId']), str(i['accountId']));
            default:
              throw new UnsupportedActionError(action.kind);
          }
        },
        async close() {
          closed = true;
        },
      };
    },
  };
}

function str(v: unknown): string {
  if (typeof v !== 'string') throw new TypeError('expected string input');
  return v;
}
function num(v: unknown): number {
  if (typeof v !== 'number') throw new TypeError('expected numeric input');
  return v;
}

/** The fixture's own seeding boundary (as a real service's test-data loader would have). */
function parseSeed(initial: unknown): SeedData {
  const fail = (): never => {
    throw new TypeError('invalid seed data for rewards fixture');
  };
  if (typeof initial !== 'object' || initial === null || !Array.isArray((initial as { stores?: unknown }).stores)) fail();
  const stores = (initial as { stores: unknown[] }).stores.map((s) => {
    const store = s as Record<string, unknown>;
    if (typeof store['storeId'] !== 'string' || !Array.isArray(store['accounts']) || !Array.isArray(store['tokens'])) fail();
    return {
      storeId: store['storeId'] as string,
      accounts: (store['accounts'] as Record<string, unknown>[]).map((a) => {
        if (typeof a['accountId'] !== 'string' || !Number.isSafeInteger(a['openingBalance'])) fail();
        return { accountId: a['accountId'] as string, openingBalance: a['openingBalance'] as number };
      }),
      tokens: (store['tokens'] as Record<string, unknown>[]).map((t) => {
        if (typeof t['tokenId'] !== 'string' || !Number.isSafeInteger(t['cost'])) fail();
        return { tokenId: t['tokenId'] as string, cost: t['cost'] as number };
      }),
    };
  });
  return { stores };
}
