import { copyFile, mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { randomBytes } from 'node:crypto';
import type { Action, CapturedLog, TargetAdapter, TargetSession } from '../core/types.js';
import { canonicalHash, sha256Hex } from '../core/canonical-json.js';
import { readFileSync } from 'node:fs';
import { ConfigError } from '../core/errors.js';
import {
  DEFAULT_LIMITS,
  OWNER_TOKEN,
  buildImage,
  docker,
  hardenedRunArgs,
  imageExists,
  installExitCleanup,
  removeContainer,
  requireIsolation,
} from './docker.js';
import { ProtocolChannel, ProtocolError, TARGET_PROTOCOL } from './protocol.js';
import { listSourceFiles, type LoadedTarget } from './manifest.js';
import { LOG_MAX_BYTES, LOG_SKEW_MARGIN_MS, logsArgs, mergeTimestampedLogs } from './logs.js';

/** Bound for the log read done just before a failed or aborted pod is torn down. */
const LOG_CAPTURE_ON_DISCARD_MS = 10_000;

/** Adapter (shim) container limits: it only relays JSON over loopback. */
const SHIM_LIMITS = { memoryMb: 128, cpus: 0.5, pids: 16, tmpfsMb: 1 };

export interface ContainerTargetOptions {
  readonly target: LoadedTarget;
  /** Absolute path of the trusted shim build context (runner/shim). */
  readonly shimDir: string;
}

const builds = new Map<string, Promise<void>>();

/** Builds `tag` from a disposable copy of `files` (relative to `dir`) unless the image already exists. */
function ensureImage(tag: string, dir: string, files: readonly string[], dockerfile: string): Promise<void> {
  let pending = builds.get(tag);
  if (!pending) {
    pending = (async () => {
      if (await imageExists(tag)) return;
      const copy = await mkdtemp(join(tmpdir(), 'banrye-build-'));
      try {
        for (const f of files) {
          await mkdir(dirname(join(copy, f)), { recursive: true });
          await copyFile(join(dir, f), join(copy, f));
        }
        await buildImage(copy, join(copy, dockerfile), tag);
      } finally {
        await rm(copy, { recursive: true, force: true });
      }
    })();
    builds.set(tag, pending);
    pending.catch(() => builds.delete(tag));
  }
  return pending;
}

export function shimImageTag(shimDir: string): { tag: string; files: string[] } {
  const files = listSourceFiles(shimDir);
  const hash = canonicalHash(files.map((f) => ({ path: f, sha256: sha256Hex(readFileSync(join(shimDir, f))) })));
  return { tag: `banrye-shim:${hash.slice('sha256:'.length, 'sha256:'.length + 16)}`, files };
}

export function targetImageTag(target: LoadedTarget): string {
  return `banrye-target-${target.manifest.id}:${target.sourceHash.slice('sha256:'.length, 'sha256:'.length + 16)}`;
}

/** Target container (no network) + adapter container sharing only its loopback, driven over stdio. */
class Pod {
  private constructor(
    readonly sutName: string,
    readonly shimName: string,
    readonly channel: ProtocolChannel,
    private readonly requestTimeoutMs: number,
  ) {}

  static async start(options: ContainerTargetOptions, targetTag: string, shimTag: string): Promise<Pod> {
    const { manifest } = options.target;
    const suffix = randomBytes(4).toString('hex');
    const sutName = `banrye-${OWNER_TOKEN}-sut-${suffix}`;
    const shimName = `banrye-${OWNER_TOKEN}-shim-${suffix}`;
    const limits = { ...DEFAULT_LIMITS, ...manifest.limits };
    const run = await docker(['run', '--detach', ...hardenedRunArgs(sutName, limits, 'none'), targetTag, ...(manifest.command ?? [])], 60_000);
    if (run.code !== 0) {
      await removeContainer(sutName);
      throw new ConfigError(`target container failed to start: ${run.stderr.trim().slice(-500)}`);
    }
    const mapping = {
      baseUrl: manifest.adapter.baseUrl,
      readiness: manifest.adapter.readiness,
      reset: manifest.adapter.reset,
      observe: manifest.adapter.observe,
      actions: manifest.adapter.actions,
      requestTimeoutMs: manifest.adapter.requestTimeoutMs,
      domain: manifest.domain,
      contractVersion: manifest.contractVersion,
    };
    const channel = new ProtocolChannel(
      ['run', '--interactive', '--rm', ...hardenedRunArgs(shimName, SHIM_LIMITS, { container: sutName }), shimTag, JSON.stringify(mapping)],
      limits.maxLineBytes,
    );
    const pod = new Pod(sutName, shimName, channel, manifest.adapter.requestTimeoutMs + 2_000);
    try {
      const hello = (await channel.request('hello', {}, manifest.adapter.readiness.timeoutMs + 10_000)) as { protocol?: unknown } | null;
      if (hello?.protocol !== TARGET_PROTOCOL) throw new ProtocolError(`adapter speaks ${String(hello?.protocol)}, expected ${TARGET_PROTOCOL}`);
    } catch (error) {
      await pod.teardown();
      throw error;
    }
    return pod;
  }

  request(op: string, payload: Record<string, unknown>): Promise<unknown> {
    return this.channel.request(op, payload, this.requestTimeoutMs);
  }

  /**
   * The target container's stdout/stderr since `since` (daemon clock), merged and bounded.
   * Throws when docker cannot read the logs; the caller records that as a capture error.
   */
  async targetLog(since: Date, timeoutMs: number): Promise<CapturedLog> {
    const from = new Date(since.getTime() - LOG_SKEW_MARGIN_MS);
    const r = await docker(logsArgs(this.sutName, from.toISOString()), timeoutMs, { keep: 'tail', maxBytes: LOG_MAX_BYTES * 2 });
    if (r.code !== 0) throw new Error(`docker logs failed (${String(r.code)}): ${r.stderr.trim().slice(-300)}`);
    const merged = mergeTimestampedLogs(r.stdout, r.stderr, { truncatedUpstream: r.truncated });
    return {
      source: 'target container stdout+stderr (docker logs --timestamps)',
      from: from.toISOString(),
      to: new Date().toISOString(),
      truncated: merged.truncated,
      note:
        `window starts ${LOG_SKEW_MARGIN_MS} ms before the session reset and ends at capture; the pod is reused across sessions, ` +
        'so the first lines may belong to the previous session. Timestamps are the docker daemon clock. Untrusted target output.',
      text: merged.text,
    };
  }

  async teardown(): Promise<void> {
    this.channel.close();
    await Promise.all([removeContainer(this.shimName), removeContainer(this.sutName)]);
  }
}

/**
 * TargetAdapter for an approved container target (ADR-0015). One pod per adapter, reset per
 * session (the harness's fresh-state guard verifies every reset). A pod whose channel failed,
 * timed out or was aborted mid-request is torn down and the next session starts a new one.
 */
export class ContainerTargetAdapter implements TargetAdapter {
  private pod: Pod | null = null;
  private starting: Promise<Pod> | null = null;

  constructor(private readonly options: ContainerTargetOptions) {}

  async createSession(initial: unknown, signal: AbortSignal): Promise<TargetSession> {
    installExitCleanup();
    await requireIsolation();
    const pod = await this.livePod();
    const sessionStart = new Date();
    let discarded = false;
    // The log is read once more just before a pod is torn down (afterwards the container and its
    // log are gone); later captureLog calls for this session return that last read.
    let lastCapture: Promise<CapturedLog | null> | null = null;
    const captureNow = (timeoutMs: number): Promise<CapturedLog | null> => {
      lastCapture = pod.targetLog(sessionStart, timeoutMs);
      lastCapture.catch(() => undefined);
      return lastCapture;
    };
    const discard = async () => {
      if (discarded) return;
      discarded = true;
      if (this.pod === pod) this.pod = null;
      await captureNow(LOG_CAPTURE_ON_DISCARD_MS).catch(() => undefined);
      await pod.teardown();
    };
    const onAbort = () => void discard();
    signal.addEventListener('abort', onAbort, { once: true });
    try {
      await pod.request('reset', { initial });
    } catch (error) {
      signal.removeEventListener('abort', onAbort);
      await discard();
      throw error;
    }
    const guarded = async (op: string, payload: Record<string, unknown>) => {
      try {
        return await pod.request(op, payload);
      } catch (error) {
        if (!pod.channel.usable) await discard();
        throw error;
      }
    };
    return {
      observe: () => guarded('observe', {}),
      execute: (action: Action) => guarded('execute', { action }),
      captureLog: (timeoutMs: number) => (discarded ? (lastCapture ?? Promise.resolve(null)) : captureNow(timeoutMs)),
      close: async () => {
        signal.removeEventListener('abort', onAbort);
        // A step the harness gave up on may still be running inside the target: never reuse that pod.
        if (pod.channel.busy || !pod.channel.usable) await discard();
      },
    };
  }

  async dispose(): Promise<void> {
    const pod = this.pod;
    this.pod = null;
    if (pod) await pod.teardown();
  }

  private async livePod(): Promise<Pod> {
    if (this.pod && this.pod.channel.usable && !this.pod.channel.busy) return this.pod;
    if (this.pod) {
      const stale = this.pod;
      this.pod = null;
      await stale.teardown();
    }
    if (!this.starting) {
      this.starting = (async () => {
        const { target, shimDir } = this.options;
        const shim = shimImageTag(shimDir);
        const targetTag = targetImageTag(target);
        await ensureImage(shim.tag, shimDir, shim.files, 'Dockerfile');
        await ensureImage(targetTag, target.sourceDir, target.sourceFiles, target.manifest.source.dockerfile);
        return Pod.start(this.options, targetTag, shim.tag);
      })().finally(() => {
        this.starting = null;
      });
    }
    this.pod = await this.starting;
    return this.pod;
  }
}
