import { docker, listManagedContainers, ownerProcessState, type ManagedContainer } from '../runner/docker.js';

/**
 * `banrye cleanup` (ADR-0027): removes containers that BANRYE started and that no engine process will remove any
 * more. The isolated runner removes its own containers at teardown and on exit/SIGINT/SIGTERM/SIGHUP (ADR-0015);
 * a process killed with SIGKILL, a crash of the host or a lost daemon connection can still leave some behind.
 *
 * Only containers carrying the `banrye.managed` label AND named `banrye-…` are considered; nothing else is
 * listed or touched. A container whose owner process is still alive, or whose owner label is not recognised, is
 * kept unless `includeLive` is set, since a run may be using it. Removal is per container, so one failure does not hide the others.
 */
export interface CleanupEntry extends ManagedContainer {
  readonly ownerProcess: 'alive' | 'gone' | 'unknown';
  readonly action: 'removed' | 'would_remove' | 'kept' | 'failed';
  readonly reason: string;
}

export interface CleanupResult {
  readonly dryRun: boolean;
  readonly entries: readonly CleanupEntry[];
  readonly removed: number;
  readonly failed: number;
  readonly kept: number;
}

export interface CleanupDeps {
  readonly list: () => Promise<ManagedContainer[]>;
  readonly remove: (id: string) => Promise<{ ok: boolean; error: string }>;
  readonly ownerState: (owner: string) => 'alive' | 'gone' | 'unknown';
}

const DEFAULT_DEPS: CleanupDeps = {
  list: listManagedContainers,
  remove: async (id) => {
    const r = await docker(['rm', '--force', id], 30_000);
    return { ok: r.code === 0, error: r.stderr.trim().slice(0, 300) };
  },
  ownerState: (owner) => ownerProcessState(owner),
};

export async function cleanupContainers(options: { dryRun: boolean; includeLive: boolean }, deps: CleanupDeps = DEFAULT_DEPS): Promise<CleanupResult> {
  const entries: CleanupEntry[] = [];
  for (const c of await deps.list()) {
    const ownerProcess = deps.ownerState(c.owner);
    if (!c.name.startsWith('banrye-')) {
      entries.push({ ...c, ownerProcess, action: 'kept', reason: 'name does not follow the runner naming (banrye-…); not touched' });
      continue;
    }
    if (ownerProcess !== 'gone' && !options.includeLive) {
      const reason = ownerProcess === 'alive'
        ? 'owner engine process is still running (a run may be using it); use --include-live to remove'
        : 'owner label not recognised, so whether a run uses it is unknown; use --include-live to remove';
      entries.push({ ...c, ownerProcess, action: 'kept', reason });
      continue;
    }
    const why = ownerProcess === 'gone' ? 'owner engine process no longer exists' : `owner process ${ownerProcess}, removed on request (--include-live)`;
    if (options.dryRun) {
      entries.push({ ...c, ownerProcess, action: 'would_remove', reason: why });
      continue;
    }
    const r = await deps.remove(c.id);
    entries.push({ ...c, ownerProcess, action: r.ok ? 'removed' : 'failed', reason: r.ok ? why : `removal failed: ${r.error || 'unknown error'}` });
  }
  return {
    dryRun: options.dryRun,
    entries,
    removed: entries.filter((e) => e.action === 'removed').length,
    failed: entries.filter((e) => e.action === 'failed').length,
    kept: entries.filter((e) => e.action === 'kept').length,
  };
}
