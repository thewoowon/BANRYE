import type { TargetAdapter } from '../core/types.js';
import { ConfigError } from '../core/errors.js';
import { REWARDS_VARIANTS, createRewardsAdapter, type RewardsVariant } from '../../fixtures/rewards/adapter.js';

/**
 * Static allowlist of executable targets for M1. Only repository-owned, reviewed
 * synthetic fixtures are listed. There is deliberately no code path that turns a
 * filesystem path, URL, package name or repository into an executable target.
 */
export interface TargetEntry {
  readonly ref: string;
  readonly id: string;
  readonly domain: string;
  readonly variant: string;
  readonly description: string;
  /** Repository-relative source files hashed into the target content hash (read, never executed). */
  readonly sourceFiles: readonly string[];
  createAdapter(): TargetAdapter;
}

const REWARDS_COMMON = ['fixtures/rewards/service.ts', 'fixtures/rewards/adapter.ts'];

const VARIANT_DESCRIPTIONS: Record<RewardsVariant, string> = {
  correct: 'Synthetic rewards service (reference-correct implementation of the synthetic policy).',
  'duplicate-credit': 'Seeded defect: earn retries bypass idempotency.',
  'repeat-consumption': 'Seeded defect: consumed tokens remain redeemable.',
  'insufficient-debit': 'Seeded defect: off-by-one sufficiency check allows overdraft.',
  'rejected-mutation': 'Seeded defect: rejected redemption leaves token reserved.',
  'unrecorded-bonus': 'Seeded defect (M2): unrecorded 1% bonus on earns >= 500 (INV-001).',
  'cross-store-account': 'Seeded defect (M2): account lookup falls back to other stores (INV-006).',
  'cross-store-token': 'Seeded defect (M2): token lookup falls back to other stores (INV-006).',
  'conflict-overwrite': 'Seeded defect (M2): conflicting earn overwrites its key binding (INV-003, INV-002).',
  'replay-after-conflict': 'Seeded defect (M2): conflict rejection clears the key binding (INV-002, INV-003).',
  'double-cancel': 'Seeded defect (M2): cancellation flag not persisted (INV-007).',
  'cancel-overdraw': 'Seeded defect (M2): cancellation guard checks positive balance only (INV-007, INV-005).',
  'cancel-releases-tokens': 'Seeded defect (M2): cancellation re-releases redeemed tokens (INV-004).',
  'cancel-wrong-entry': 'Seeded defect (M2): cancellation reverses the most recent earn (INV-007).',
};

function rewardsEntry(variant: RewardsVariant): TargetEntry {
  const ref = variant === 'correct' ? 'fixture:rewards' : `fixture:rewards:${variant}`;
  return {
    ref,
    id: 'rewards',
    domain: 'rewards',
    variant,
    description: VARIANT_DESCRIPTIONS[variant],
    sourceFiles: variant === 'correct' ? REWARDS_COMMON : [...REWARDS_COMMON, `fixtures/rewards/variants/${variant}.ts`],
    createAdapter: () => createRewardsAdapter(variant),
  };
}

const TARGETS: ReadonlyMap<string, TargetEntry> = new Map(
  (Object.keys(REWARDS_VARIANTS) as RewardsVariant[]).map((v) => {
    const entry = rewardsEntry(v);
    return [entry.ref, entry];
  }),
);

const FIXTURE_REF = /^fixture:[a-z0-9-]+(:[a-z0-9-]+)?$/;

export function listTargets(): readonly TargetEntry[] {
  return [...TARGETS.values()];
}

export function resolveTarget(ref: string): TargetEntry {
  if (!FIXTURE_REF.test(ref)) {
    throw new ConfigError(
      `target "${ref}" rejected: M1 executes only repository-owned synthetic fixtures (fixture:<name>[:<variant>]). ` +
        'Arbitrary projects, paths, URLs and packages are not executable before the isolated runner (M3) exists.',
    );
  }
  const entry = TARGETS.get(ref);
  if (!entry) throw new ConfigError(`unknown fixture target "${ref}". Known: ${[...TARGETS.keys()].join(', ')}`);
  return entry;
}
