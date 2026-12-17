import { isAbsolute, join, relative, sep } from 'node:path';
import type { TargetAdapter } from '../core/types.js';
import { ConfigError } from '../core/errors.js';
import { checkApproval, listSourceFiles, loadTargetManifest } from '../runner/manifest.js';
import { ContainerTargetAdapter } from '../runner/container-target.js';
import { requireIsolation } from '../runner/docker.js';
import { REWARDS_VARIANTS, createRewardsAdapter, createServiceAdapter, type RewardsVariant } from '../../fixtures/rewards/adapter.js';
import { HELDOUT_VARIANTS, type HeldoutVariant } from '../../fixtures/rewards/heldout/index.js';
import { POINTS_LEDGER_VARIANTS, createPointsLedgerAdapter, type PointsLedgerVariant } from '../../fixtures/points-ledger/adapter.js';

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
  /** How the target executes. Absent = in-process trusted fixture. */
  readonly execution?: 'in-process-trusted-fixture' | 'container-isolated';
  /** Domain contract version the target declares (container targets); checked against the domain pack. */
  readonly contractVersion?: string;
  /** The target's own operation per action kind, e.g. `POST /cancel-earn` (container targets; ADR-0025). Absent = in-process adapter. */
  readonly operations?: Readonly<Record<string, string>>;
  /** Checks execution prerequisites (e.g. isolation) before anything runs; throws ConfigError if unmet. */
  preflight?(): Promise<void>;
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

const POINTS_LEDGER_COMMON = ['fixtures/points-ledger/service.ts', 'fixtures/points-ledger/adapter.ts'];
const POINTS_LEDGER_DESCRIPTIONS: Record<PointsLedgerVariant, string> = {
  correct: 'Synthetic points-ledger service (reference-correct implementation of the synthetic policy).',
  'lost-entry': 'Seeded defect: large earns update the balance without a ledger entry (PL-001, PL-002).',
  'rate-round-up': 'Seeded defect: rate earns round up (PL-004).',
  'stale-balance': 'Seeded defect: use checked against the opening balance (PL-003).',
  'legacy-any-store': 'Seeded defect: legacy records found through any store (PL-007).',
  'stamp-store-points': 'Seeded defect: point operations accepted on stamp-mode stores (PL-006).',
  'recent-uncapped': 'Seeded defect: recent summary not capped (PL-008).',
  'lost-update': 'Seeded defect: concurrent operations write over each other from a stale read (PL-009, PL-001).',
  'batch-overdraft': 'Seeded defect: concurrent uses checked against the balance when the batch arrived (PL-003, PL-009).',
};

function pointsLedgerEntry(variant: PointsLedgerVariant): TargetEntry {
  return {
    ref: variant === 'correct' ? 'fixture:points-ledger' : `fixture:points-ledger:${variant}`,
    id: 'points-ledger',
    domain: 'points-ledger',
    variant,
    description: POINTS_LEDGER_DESCRIPTIONS[variant],
    sourceFiles: variant === 'correct' ? POINTS_LEDGER_COMMON : [...POINTS_LEDGER_COMMON, 'fixtures/points-ledger/variants.ts'],
    createAdapter: () => createPointsLedgerAdapter(variant),
  };
}

const TARGETS: ReadonlyMap<string, TargetEntry> = new Map(
  [
    ...(Object.keys(REWARDS_VARIANTS) as RewardsVariant[]).map((v) => rewardsEntry(v)),
    ...heldoutEntries(HELDOUT_VARIANTS),
    ...(Object.keys(POINTS_LEDGER_VARIANTS) as PointsLedgerVariant[]).map((v) => pointsLedgerEntry(v)),
  ].map((entry) => [entry.ref, entry]),
);

const FIXTURE_REF = /^fixture:[a-z0-9-]+(:[a-z0-9-]+)?$/;

export function listTargets(): readonly TargetEntry[] {
  return [...TARGETS.values()];
}

const CONTAINER_REF = /^container:(.+)$/;
export const SHIM_DIR = 'runner/shim';

export interface ResolveOptions {
  /** Package root: container manifest paths in refs are relative to it. Required for container targets. */
  readonly root?: string;
  /** Refuse unapproved container targets at resolution time (default true; `inspect` passes false). */
  readonly requireApproval?: boolean;
}

/**
 * `container:<root-relative path to a banrye.target/v1 manifest>` (ADR-0015): executed only in the
 * isolated container runner, only after an approval bound to the manifest + source content hash.
 */
function containerEntry(ref: string, manifestRel: string, options: ResolveOptions): TargetEntry {
  const root = options.root;
  if (!root) throw new ConfigError(`container target ${ref} needs the package root to resolve its manifest`);
  // Refs are recorded in evidence; an absolute path would publish the local directory layout.
  if (isAbsolute(manifestRel)) throw new ConfigError(`container target path must be relative to the package root: ${manifestRel}`);
  const manifestPath = join(root, manifestRel);
  const target = loadTargetManifest(manifestPath);
  if (options.requireApproval ?? true) checkApproval(target);
  const rel = (abs: string) => relative(root, abs).split(sep).join('/');
  const shimDir = join(root, SHIM_DIR);
  return {
    ref,
    id: target.manifest.id,
    domain: target.manifest.domain,
    variant: target.manifest.variant,
    description: target.manifest.description,
    execution: 'container-isolated',
    contractVersion: target.manifest.contractVersion,
    operations: Object.fromEntries(Object.entries(target.manifest.adapter.actions).map(([kind, r]) => [kind, `${r.method} ${r.path}`])),
    sourceFiles: [
      rel(manifestPath),
      ...target.sourceFiles.map((f) => rel(join(target.sourceDir, f))),
      ...listSourceFiles(shimDir).map((f) => `${SHIM_DIR}/${f}`),
    ],
    preflight: async () => {
      await requireIsolation();
    },
    createAdapter: () => {
      // Re-check at execution time: the source may have changed since resolution.
      const current = loadTargetManifest(manifestPath);
      checkApproval(current);
      return new ContainerTargetAdapter({ target: current, shimDir });
    },
  };
}

export function resolveTarget(ref: string, options: ResolveOptions = {}): TargetEntry {
  const container = CONTAINER_REF.exec(ref);
  if (container) return containerEntry(ref, container[1] as string, options);
  if (!FIXTURE_REF.test(ref)) {
    throw new ConfigError(
      `target "${ref}" rejected: only repository-owned synthetic fixtures (fixture:<name>[:<variant>]) run in process; ` +
        'anything else must be an approved container target (container:<manifest path>, executed only in the isolated runner).',
    );
  }
  const entry = TARGETS.get(ref);
  if (!entry) throw new ConfigError(`unknown fixture target "${ref}". Known: ${[...TARGETS.keys()].join(', ')}`);
  return entry;
}
