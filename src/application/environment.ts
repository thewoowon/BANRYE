import { existsSync, readFileSync } from 'node:fs';
import { readFile, readdir } from 'node:fs/promises';
import { dirname, extname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { canonicalHash, sha256Hex } from '../core/canonical-json.js';

/**
 * Provenance helpers. They only *read* files; no subprocess (not even git) is
 * spawned, so repository dirty state is recorded as `unknown`.
 */
/**
 * How a user-supplied file path is written into evidence: relative to the package root,
 * with '/' separators. Evidence identifies inputs by content hash; the path is a label,
 * and an absolute path would publish the local directory layout (e.g. a user name).
 */
export function recordedPath(root: string, path: string): string {
  return relative(root, resolve(root, path)).split(sep).join('/');
}

export function findPackageRoot(start = dirname(fileURLToPath(import.meta.url))): string {
  let dir = resolve(start);
  for (;;) {
    const candidate = join(dir, 'package.json');
    if (existsSync(candidate)) {
      try {
        const pkg = JSON.parse(readFileSync(candidate, 'utf8')) as { name?: unknown };
        if (pkg.name === 'banrye') return dir;
      } catch {
        /* keep searching */
      }
    }
    const parent = dirname(dir);
    if (parent === dir) throw new Error('cannot locate the banrye package root');
    dir = parent;
  }
}

export function engineVersion(root = findPackageRoot()): string {
  const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as { version: string };
  return pkg.version;
}

export function packageManager(root = findPackageRoot()): string | null {
  const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as { packageManager?: string };
  return pkg.packageManager ?? null;
}

export function runtimeInfo(): { node: string; platform: string; arch: string } {
  return { node: process.version, platform: process.platform, arch: process.arch };
}

export async function fileHash(path: string): Promise<string | null> {
  try {
    return `sha256:${sha256Hex(await readFile(path))}`;
  } catch {
    return null;
  }
}

/** Content hash over the listed source files (path + bytes hash). Null if any file is unavailable. */
export async function contentHash(root: string, files: readonly string[]): Promise<{ hash: string | null; files: { path: string; sha256: string | null }[] }> {
  const entries = await Promise.all(files.map(async (path) => ({ path, sha256: await fileHash(join(root, path)) })));
  const complete = entries.every((e) => e.sha256 !== null);
  return { hash: complete ? canonicalHash(entries) : null, files: entries };
}

/** Reads .git/HEAD (and the referenced ref) directly; returns null outside a git checkout or before the first commit. */
export function gitHead(root: string): string | null {
  try {
    const head = readFileSync(join(root, '.git', 'HEAD'), 'utf8').trim();
    if (/^[0-9a-f]{40}$/.test(head)) return head;
    const match = /^ref: (.+)$/.exec(head);
    if (!match?.[1]) return null;
    const refPath = join(root, '.git', match[1]);
    if (existsSync(refPath)) return readFileSync(refPath, 'utf8').trim();
    const packed = join(root, '.git', 'packed-refs');
    if (existsSync(packed)) {
      const line = readFileSync(packed, 'utf8').split('\n').find((l) => l.endsWith(` ${match[1]}`));
      if (line) return line.split(' ')[0] ?? null;
    }
    return null;
  } catch {
    return null;
  }
}

export interface EngineCodeIdentity {
  /** Canonical hash over (relative path, sha256) of every executing engine module. */
  readonly codeHash: string | null;
  /** Package-relative root of the executing engine code: `src` (TS, e.g. tests) or `dist/src` (built CLI). */
  readonly codeRoot: string;
  readonly files: number;
}

const engineCodeCache = new Map<string, EngineCodeIdentity>();

/**
 * Identity of the engine code that is actually executing: every module with the
 * running module's extension under the engine source root (`src/` when run from
 * TypeScript, `dist/src/` when run from the build). Fixtures are outside this root and
 * are identified separately by the target content hash. Computed once per process.
 */
export async function engineCodeIdentity(root = findPackageRoot()): Promise<EngineCodeIdentity> {
  const self = fileURLToPath(import.meta.url);
  const codeDir = resolve(dirname(self), '..');
  const cached = engineCodeCache.get(codeDir);
  if (cached) return cached;
  const tree = await hashCodeTree(codeDir, extname(self));
  const identity: EngineCodeIdentity = { codeHash: tree.hash, codeRoot: relative(root, codeDir) || '.', files: tree.files };
  engineCodeCache.set(codeDir, identity);
  return identity;
}

/**
 * Canonical hash over (relative path, sha256 of bytes) of every file with extension `ext`
 * below `dir` (excluding declaration files). Null if the tree cannot be read completely.
 */
export async function hashCodeTree(dir: string, ext: string): Promise<{ hash: string | null; files: number }> {
  const files: string[] = [];
  const walk = async (d: string): Promise<void> => {
    for (const entry of await readdir(d, { withFileTypes: true })) {
      const full = join(d, entry.name);
      if (entry.isDirectory()) await walk(full);
      else if (entry.name.endsWith(ext) && !entry.name.endsWith(`.d${ext}`)) files.push(full);
    }
  };
  try {
    await walk(dir);
  } catch {
    return { hash: null, files: 0 };
  }
  files.sort();
  const entries = await Promise.all(files.map(async (f) => ({ path: relative(dir, f), sha256: await fileHash(f) })));
  return { hash: entries.every((e) => e.sha256 !== null) ? canonicalHash(entries) : null, files: entries.length };
}
