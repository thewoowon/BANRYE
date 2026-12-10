import type { TargetAdapter } from '../core/types.js';
import { ConfigError } from '../core/errors.js';
import { REWARDS_VARIANTS, createRewardsAdapter, createServiceAdapter, type RewardsVariant } from '../../fixtures/rewards/adapter.js';
import { HELDOUT_VARIANTS, type HeldoutVariant } from '../../fixtures/rewards/heldout/index.js';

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

export const HELDOUT_PREFIX = 'heldout-';
const HELDOUT_NAME = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const HELDOUT_FILE = /^fixtures\/rewards\/heldout\/variants\/[a-z0-9-]+\.ts$/;

/**
 * Held-out variants (sealed submissions by an independent author) become targets
 * `fixture:rewards:heldout-<name>`. Names and file paths are validated; an invalid
 * registration is a configuration error, never silently skipped.
 */
export function heldoutEntries(variants: Readonly<Record<string, HeldoutVariant>>): TargetEntry[] {
  return Object.entries(variants).map(([name, v]) => {
    if (!HELDOUT_NAME.test(name)) throw new ConfigError(`held-out variant name "${name}" must be lowercase letters, digits and dashes`);
    if (!HELDOUT_FILE.test(v.file)) throw new ConfigError(`held-out variant "${name}" file must be fixtures/rewards/heldout/variants/<name>.ts, got ${v.file}`);
    return {
      ref: `fixture:rewards:${HELDOUT_PREFIX}${name}`,
      id: 'rewards',
      domain: 'rewards',
      variant: `${HELDOUT_PREFIX}${name}`,
      description: `Held-out variant (sealed submission): ${v.description}`,
      sourceFiles: [...REWARDS_COMMON, v.file],
      createAdapter: () => createServiceAdapter(v.service),
    };
  });
}

const TARGETS: ReadonlyMap<string, TargetEntry> = new Map(
  [...(Object.keys(REWARDS_VARIANTS) as RewardsVariant[]).map((v) => rewardsEntry(v)), ...heldoutEntries(HELDOUT_VARIANTS)].map((entry) => [entry.ref, entry]),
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
