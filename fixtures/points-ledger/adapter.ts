import type { Action, TargetAdapter, TargetSession } from '../../src/core/types.js';
import { UnsupportedActionError } from '../../src/core/errors.js';
import { PointsLedgerService, type SeedData } from './service.js';
import { BatchOverdraftService, LegacyAnyStoreService, LostEntryService, LostUpdateService, RateRoundUpService, RecentUncappedService, StaleBalanceService, StampStorePointsService } from './variants.js';

/**
 * Trusted in-process adapter for the repository-owned synthetic points-ledger fixture. Every session builds
 * a new service from the seed, so nothing is shared between trials. Not a sandbox: reviewed fixture code only.
 */
export const POINTS_LEDGER_VARIANTS = {
  correct: PointsLedgerService,
  'lost-entry': LostEntryService,
  'rate-round-up': RateRoundUpService,
  'stale-balance': StaleBalanceService,
  'legacy-any-store': LegacyAnyStoreService,
  'stamp-store-points': StampStorePointsService,
  'recent-uncapped': RecentUncappedService,
  'lost-update': LostUpdateService,
  'batch-overdraft': BatchOverdraftService,
} as const;
export type PointsLedgerVariant = keyof typeof POINTS_LEDGER_VARIANTS;

export function createPointsLedgerAdapter(variant: PointsLedgerVariant): TargetAdapter {
  const ServiceClass = POINTS_LEDGER_VARIANTS[variant];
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
          if (action.kind === 'concurrent') {
            if (!Array.isArray(i['ops'])) throw new TypeError('expected ops');
            return service.concurrent(i['ops'].map((o: Record<string, unknown>) => ({ kind: o['kind'] === 'use' ? 'use' : 'earn', storeId: str(o['storeId']), customerId: str(o['customerId']), entered: num(o['entered']) })));
          }
          const args = [str(i['storeId']), str(i['customerId']), num(i['entered'])] as const;
          if (action.kind === 'earn') return service.earn(...args);
          if (action.kind === 'use') return service.use(...args);
          throw new UnsupportedActionError(action.kind);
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
function parseSeed(initial: unknown): SeedData {
  if (typeof initial !== 'object' || initial === null || !Array.isArray((initial as { stores?: unknown }).stores)) throw new TypeError('invalid seed data for points-ledger fixture');
  return structuredClone(initial) as SeedData;
}
