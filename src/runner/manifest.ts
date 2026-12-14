import { lstatSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { z } from 'zod';
import { ConfigError } from '../core/errors.js';
import { canonicalHash, sha256Hex } from '../core/canonical-json.js';

export const TARGET_MANIFEST_SCHEMA = 'banrye.target/v1';
export const TARGET_APPROVAL_SCHEMA = 'banrye.target-approval/v1';

const id = z.string().regex(/^[a-z0-9][a-z0-9-]{0,62}$/);
const route = z.strictObject({
  method: z.enum(['GET', 'POST', 'PUT', 'PATCH', 'DELETE']),
  path: z.string().regex(/^\/[A-Za-z0-9_\-./{}]*$/),
});

/**
 * Target manifest (ADR-0015). Strict: unknown fields — mounts, devices, env, privileged,
 * networks, capabilities — are rejected, so a manifest cannot weaken the runner's isolation.
 */
export const targetManifestSchema = z.strictObject({
  schemaVersion: z.literal(TARGET_MANIFEST_SCHEMA),
  id,
  variant: id.default('default'),
  description: z.string().min(1).max(300),
  domain: z.string().min(1),
  contractVersion: z.string().min(1),
  /** Build context relative to the manifest; copied to a disposable directory before `docker build --network none`. */
  source: z.strictObject({
    dir: z.string().min(1),
    dockerfile: z.string().min(1).default('Dockerfile'),
  }),
  /** Overrides the image CMD (argv, no shell). */
  command: z.array(z.string().min(1).max(200)).max(32).optional(),
  adapter: z.strictObject({
    kind: z.literal('http'),
    baseUrl: z.string().regex(/^http:\/\/127\.0\.0\.1:\d{2,5}$/),
    readiness: route.extend({ timeoutMs: z.number().int().min(100).max(120_000).default(15_000) }),
    reset: route,
    observe: route,
    actions: z.record(z.string().min(1), route),
    requestTimeoutMs: z.number().int().min(100).max(120_000).default(10_000),
  }),
  limits: z
    .strictObject({
      memoryMb: z.number().int().min(32).max(4096).default(256),
      cpus: z.number().min(0.1).max(8).default(1),
      pids: z.number().int().min(8).max(1024).default(64),
      tmpfsMb: z.number().int().min(1).max(1024).default(16),
      maxLineBytes: z.number().int().min(1024).max(8 << 20).default(1 << 20),
    })
    .default({ memoryMb: 256, cpus: 1, pids: 64, tmpfsMb: 16, maxLineBytes: 1 << 20 }),
});
export type TargetManifest = z.infer<typeof targetManifestSchema>;

export const targetApprovalSchema = z.strictObject({
  schemaVersion: z.literal(TARGET_APPROVAL_SCHEMA),
  manifest: z.string().min(1),
  sourceHash: z.string().regex(/^sha256:[0-9a-f]{64}$/),
  approvedBy: z.string().min(1).max(200),
  approvedAt: z.string().min(1),
  statement: z.string().min(1).max(2000),
});
export type TargetApproval = z.infer<typeof targetApprovalSchema>;

const MAX_SOURCE_FILES = 2000;
const MAX_SOURCE_BYTES = 64 << 20;
const SKIP = new Set(['.git', 'node_modules', '.banrye']);

/** Files of the build context (sorted, '/'-separated, relative to the context dir). Symlinks are refused. */
export function listSourceFiles(dir: string): string[] {
  const out: string[] = [];
  let bytes = 0;
  const walk = (abs: string) => {
    for (const name of readdirSync(abs).sort()) {
      if (SKIP.has(name)) continue;
      const full = join(abs, name);
      const lst = lstatSync(full);
      if (lst.isDirectory()) walk(full);
      else if (lst.isFile()) {
        bytes += lst.size;
        out.push(relative(dir, full).split(sep).join('/'));
      } else throw new ConfigError(`unsupported file type in target source: ${full}`);
      if (out.length > MAX_SOURCE_FILES || bytes > MAX_SOURCE_BYTES) throw new ConfigError(`target source exceeds ${MAX_SOURCE_FILES} files or ${MAX_SOURCE_BYTES} bytes`);
    }
  };
  walk(dir);
  return out;
}

export interface LoadedTarget {
  readonly manifestPath: string;
  readonly manifest: TargetManifest;
  readonly sourceDir: string;
  /** Build-context files relative to sourceDir. */
  readonly sourceFiles: readonly string[];
  /** Covers the manifest (canonical JSON) and every build-context file. The approval binds to it. */
  readonly sourceHash: string;
}

export function loadTargetManifest(manifestPath: string): LoadedTarget {
  let raw: unknown;
  try {
    raw = JSON.parse(readFileSync(manifestPath, 'utf8'));
  } catch (error) {
    throw new ConfigError(`cannot read target manifest ${manifestPath}: ${String(error)}`);
  }
  const parsed = targetManifestSchema.safeParse(raw);
  if (!parsed.success) throw new ConfigError(`invalid target manifest ${manifestPath}: ${parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ')}`);
  const manifest = parsed.data;
  const sourceDir = resolve(dirname(manifestPath), manifest.source.dir);
  if (!statSync(sourceDir, { throwIfNoEntry: false })?.isDirectory()) throw new ConfigError(`target source dir not found: ${sourceDir}`);
  const sourceFiles = listSourceFiles(sourceDir);
  if (!sourceFiles.includes(manifest.source.dockerfile)) throw new ConfigError(`Dockerfile ${manifest.source.dockerfile} not found in ${sourceDir}`);
  const files = sourceFiles.map((f) => ({ path: f, sha256: `sha256:${sha256Hex(readFileSync(join(sourceDir, f)))}` }));
  const sourceHash = canonicalHash({ manifest: raw, files });
  return { manifestPath, manifest, sourceDir, sourceFiles, sourceHash };
}

export function approvalPath(manifestPath: string): string {
  return `${manifestPath}.approval.json`;
}

/** The target may execute only if an approval exists for exactly this manifest + source content. */
export function checkApproval(target: LoadedTarget): TargetApproval {
  const path = approvalPath(target.manifestPath);
  let raw: unknown;
  try {
    raw = JSON.parse(readFileSync(path, 'utf8'));
  } catch {
    throw new ConfigError(`target ${target.manifest.id} is not approved: no approval record at ${path} (run \`banrye target approve\`)`);
  }
  const approval = targetApprovalSchema.safeParse(raw);
  if (!approval.success) throw new ConfigError(`invalid approval record ${path}`);
  if (approval.data.sourceHash !== target.sourceHash) {
    throw new ConfigError(`target ${target.manifest.id} changed since approval (approved ${approval.data.sourceHash}, now ${target.sourceHash}); re-approve before execution`);
  }
  return approval.data;
}
