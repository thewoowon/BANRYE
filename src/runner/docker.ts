import { spawn, spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { ConfigError } from '../core/errors.js';

/**
 * Docker CLI access for the isolated runner (ADR-0015). Every container BANRYE starts is
 * created from the argument list built here; target manifests cannot add docker flags,
 * mounts, devices, capabilities or networks. The docker CLI itself is spawned with a minimal
 * environment, and containers never inherit environment variables (no -e / --env-file).
 */
export interface ContainerLimits {
  readonly memoryMb: number;
  readonly cpus: number;
  readonly pids: number;
  readonly tmpfsMb: number;
}

export const DEFAULT_LIMITS: ContainerLimits = { memoryMb: 256, cpus: 1, pids: 64, tmpfsMb: 16 };
export const MANAGED_LABEL = 'banrye.managed';
/** One token per engine process: every container is labelled with it so cleanup can find them all. */
export const OWNER_TOKEN = `p${process.pid}-${randomBytes(4).toString('hex')}`;

/** Only what the docker CLI needs to reach the daemon; nothing else from the host environment. */
export function dockerEnv(source: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {};
  for (const key of ['PATH', 'HOME', 'DOCKER_HOST', 'DOCKER_CONTEXT', 'DOCKER_CONFIG', 'DOCKER_CERT_PATH', 'DOCKER_TLS_VERIFY']) {
    if (source[key] !== undefined) env[key] = source[key];
  }
  return env;
}

/** Hardening flags shared by target and adapter containers. */
export function hardenedRunArgs(name: string, limits: ContainerLimits, network: 'none' | { container: string }): string[] {
  return [
    '--name', name,
    '--label', `${MANAGED_LABEL}=${OWNER_TOKEN}`,
    '--network', network === 'none' ? 'none' : `container:${network.container}`,
    '--read-only',
    '--tmpfs', `/tmp:rw,noexec,nosuid,size=${limits.tmpfsMb}m`,
    '--user', '65534:65534',
    '--cap-drop', 'ALL',
    '--security-opt', 'no-new-privileges',
    '--pids-limit', String(limits.pids),
    '--memory', `${limits.memoryMb}m`,
    '--memory-swap', `${limits.memoryMb}m`,
    '--cpus', String(limits.cpus),
    '--ipc', 'none',
  ];
}

export interface DockerResult {
  readonly code: number | null;
  readonly stdout: string;
  readonly stderr: string;
}

export interface DockerOutputOptions {
  /** Bytes kept per stream (default 1 MiB). */
  readonly maxBytes?: number;
  /** Which end of an oversized stream to keep (default 'head'; logs keep the 'tail'). */
  readonly keep?: 'head' | 'tail';
}

/** Bounded accumulator for one output stream; `truncated` reports dropped bytes. */
class Bounded {
  private chunks: Buffer[] = [];
  private size = 0;
  truncated = false;
  constructor(private readonly max: number, private readonly keep: 'head' | 'tail') {}
  push(chunk: Buffer): void {
    if (this.keep === 'head') {
      if (this.size >= this.max) {
        this.truncated = true;
        return;
      }
      const room = this.max - this.size;
      if (chunk.length > room) this.truncated = true;
      const part = chunk.subarray(0, room);
      this.chunks.push(part);
      this.size += part.length;
      return;
    }
    this.chunks.push(chunk);
    this.size += chunk.length;
    if (this.size > 2 * this.max) this.compact();
  }
  private compact(): void {
    const all = Buffer.concat(this.chunks);
    if (all.length > this.max) this.truncated = true;
    const kept = all.subarray(Math.max(0, all.length - this.max));
    this.chunks = [kept];
    this.size = kept.length;
  }
  text(): string {
    if (this.keep === 'tail' && this.size > this.max) this.compact();
    let s = Buffer.concat(this.chunks).toString('utf8');
    // A cut at the front may split a line (and a UTF-8 sequence): drop the partial first line.
    if (this.keep === 'tail' && this.truncated) s = s.slice(s.indexOf('\n') + 1);
    return s;
  }
}

/** Runs one docker CLI command to completion (bounded output, timeout kills the CLI). */
export function docker(args: readonly string[], timeoutMs = 120_000, output: DockerOutputOptions = {}): Promise<DockerResult & { truncated: boolean }> {
  return new Promise((resolve) => {
    const child = spawn('docker', args, { env: dockerEnv(), stdio: ['ignore', 'pipe', 'pipe'] });
    const max = output.maxBytes ?? 1 << 20;
    const keep = output.keep ?? 'head';
    const out = new Bounded(max, keep);
    const err = new Bounded(max, keep);
    child.stdout.on('data', (c: Buffer) => out.push(c));
    child.stderr.on('data', (c: Buffer) => err.push(c));
    const timer = setTimeout(() => child.kill('SIGKILL'), timeoutMs);
    const finish = (code: number | null, extra = '') => {
      clearTimeout(timer);
      resolve({ code, stdout: out.text(), stderr: `${err.text()}${extra}`, truncated: out.truncated || err.truncated });
    };
    child.on('error', (e) => finish(null, String(e)));
    child.on('close', (code) => finish(code));
  });
}

export interface Preflight {
  readonly ok: boolean;
  readonly serverVersion: string | null;
  readonly problems: readonly string[];
}

/**
 * Isolation prerequisites. The runner refuses to execute anything when these fail; there is no
 * fallback to in-process execution for container targets.
 */
export async function preflight(): Promise<Preflight> {
  const v = await docker(['version', '--format', '{{.Server.Version}}'], 20_000);
  if (v.code !== 0) return { ok: false, serverVersion: null, problems: [`docker daemon unreachable: ${v.stderr.trim().slice(0, 300) || 'no response'}`] };
  return { ok: true, serverVersion: v.stdout.trim(), problems: [] };
}

export async function requireIsolation(): Promise<Preflight> {
  const p = await preflight();
  if (!p.ok) throw new ConfigError(`isolation prerequisites not met; refusing to execute the target: ${p.problems.join('; ')}`);
  return p;
}

export async function imageExists(tag: string): Promise<boolean> {
  return (await docker(['image', 'inspect', '--format', '{{.Id}}', tag], 20_000)).code === 0;
}

/** Builds an image with no network and no pulls: base images must already be present locally. */
export function buildArgs(contextDir: string, dockerfile: string, tag: string): string[] {
  return ['build', '--network', 'none', '--pull=false', '--quiet', '--file', dockerfile, '--tag', tag, contextDir];
}

export async function buildImage(contextDir: string, dockerfile: string, tag: string): Promise<void> {
  const r = await docker(buildArgs(contextDir, dockerfile, tag), 600_000);
  if (r.code !== 0) throw new ConfigError(`image build failed for ${tag} (network disabled, no pull): ${r.stderr.trim().slice(-800)}`);
}

export async function removeContainer(name: string): Promise<void> {
  await docker(['rm', '--force', name], 30_000);
}

/** Containers started by this engine process that still exist (running or not). */
export async function ownedContainers(token = OWNER_TOKEN): Promise<string[]> {
  const r = await docker(['ps', '--all', '--quiet', '--filter', `label=${MANAGED_LABEL}=${token}`], 20_000);
  return r.stdout.split('\n').map((s) => s.trim()).filter((s) => s.length > 0);
}

export async function removeOwnedContainers(token = OWNER_TOKEN): Promise<void> {
  const ids = await ownedContainers(token);
  if (ids.length > 0) await docker(['rm', '--force', ...ids], 60_000);
}

/** A container carrying BANRYE's label, whichever engine process started it. */
export interface ManagedContainer {
  readonly id: string;
  readonly name: string;
  /** The label value: `p<pid>-<random>` of the engine process that started it. */
  readonly owner: string;
  readonly state: string;
  readonly createdAt: string;
}

/** Every container labelled `banrye.managed`, from any engine process (for `banrye cleanup`). */
export async function listManagedContainers(): Promise<ManagedContainer[]> {
  const r = await docker(['ps', '--all', '--no-trunc', '--filter', `label=${MANAGED_LABEL}`, '--format', `{{.ID}}\t{{.Names}}\t{{.Label "${MANAGED_LABEL}"}}\t{{.State}}\t{{.CreatedAt}}`], 20_000);
  if (r.code !== 0) throw new ConfigError(`docker daemon unreachable: ${r.stderr.trim().slice(0, 300) || 'no response'}`);
  return r.stdout
    .split('\n')
    .filter((line) => line.trim().length > 0)
    .map((line) => {
      const [id = '', name = '', owner = '', state = '', createdAt = ''] = line.split('\t');
      return { id, name, owner, state, createdAt };
    });
}

/**
 * Whether the engine process named in an owner label still exists on this machine. `unknown` when the label is
 * not of the form `p<pid>-<random>`. A live pid may belong to an unrelated process (pid reuse); callers treat
 * `alive` as "possibly in use" and keep the container.
 */
export function ownerProcessState(owner: string, exists: (pid: number) => boolean = processExists): 'alive' | 'gone' | 'unknown' {
  const m = /^p(\d+)-[0-9a-f]+$/.exec(owner);
  if (!m) return 'unknown';
  return exists(Number(m[1])) ? 'alive' : 'gone';
}

function processExists(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'EPERM';
  }
}

let exitHookInstalled = false;
const TERMINATING_SIGNALS = ['SIGINT', 'SIGTERM', 'SIGHUP'] as const;

function removeOwnedContainersSync(): void {
  const ids = spawnSync('docker', ['ps', '--all', '--quiet', '--filter', `label=${MANAGED_LABEL}=${OWNER_TOKEN}`], { env: dockerEnv(), encoding: 'utf8', timeout: 20_000 });
  const list = (ids.stdout ?? '').split('\n').map((s) => s.trim()).filter(Boolean);
  if (list.length > 0) spawnSync('docker', ['rm', '--force', ...list], { env: dockerEnv(), timeout: 60_000 });
}

/**
 * Last-resort cleanup if the engine process ends while containers still exist: on normal exit and on
 * SIGINT/SIGTERM/SIGHUP (which would otherwise terminate Node without an 'exit' event). After cleanup the
 * signal is re-raised so the process still terminates the way the sender expects.
 */
export function installExitCleanup(): void {
  if (exitHookInstalled) return;
  exitHookInstalled = true;
  process.once('exit', removeOwnedContainersSync);
  for (const signal of TERMINATING_SIGNALS) {
    process.once(signal, () => {
      removeOwnedContainersSync();
      process.kill(process.pid, signal);
    });
  }
}
