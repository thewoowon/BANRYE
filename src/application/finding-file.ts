import { readFile } from 'node:fs/promises';
import { basename, dirname, join, resolve } from 'node:path';
import { ConfigError, describeError } from '../core/errors.js';
import { canonicalHash } from '../core/canonical-json.js';
import { FINDING_SCHEMA, findingSchema, manifestSchema, type Finding, type ReplayRecord } from '../evidence/schemas.js';

export type FindingIntegrity = ReplayRecord['source']['integrity'];

export interface FindingArtifact {
  readonly path: string;
  readonly finding: Finding;
  /** Canonical hash of the file as read. */
  readonly hash: string;
  /** Compared with the run manifest when the finding sits in its run directory. */
  readonly integrity: FindingIntegrity;
}

/** Reads a stored finding and checks it against its run manifest (used by replay and explain). */
export async function readFindingArtifact(path: string): Promise<FindingArtifact> {
  const findingPath = resolve(path);
  let raw: unknown;
  try {
    raw = JSON.parse(await readFile(findingPath, 'utf8'));
  } catch (error) {
    throw new ConfigError(`cannot read finding ${findingPath}: ${describeError(error)}`);
  }
  const declared = (raw as { schemaVersion?: unknown } | null)?.schemaVersion;
  if (typeof declared === 'string' && declared.startsWith('banrye.finding/') && declared !== FINDING_SCHEMA) {
    throw new ConfigError(
      `${findingPath} uses ${declared}; this engine reads ${FINDING_SCHEMA} only. Evidence from another engine generation cannot be replayed exactly; run verify again to create new evidence.`,
    );
  }
  const parsed = findingSchema.safeParse(raw);
  if (!parsed.success) throw new ConfigError(`${findingPath} is not a valid ${FINDING_SCHEMA} artifact`);
  const finding = parsed.data;
  const hash = canonicalHash(raw);

  let integrity: FindingIntegrity = 'manifest_unavailable';
  const runDir = dirname(dirname(findingPath));
  try {
    const manifest = manifestSchema.parse(JSON.parse(await readFile(join(runDir, 'manifest.json'), 'utf8')));
    const listed = manifest.artifacts.find((a) => a.path === `findings/${basename(findingPath)}`);
    if (manifest.runId === finding.runId && listed) integrity = listed.sha256 === hash ? 'verified_against_manifest' : 'mismatch';
  } catch {
    integrity = 'manifest_unavailable';
  }
  return { path: findingPath, finding, hash, integrity };
}
