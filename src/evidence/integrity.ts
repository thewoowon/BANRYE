import { readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { canonicalHash, sha256Hex } from '../core/canonical-json.js';
import { describeError } from '../core/errors.js';
import { MANIFEST_SCHEMA, findingSchema, manifestSchema, reportSchema } from './schemas.js';

export interface AuditIssue {
  readonly path: string;
  readonly problem: string;
}

export interface AuditResult {
  readonly runDir: string;
  readonly ok: boolean;
  readonly checkedArtifacts: number;
  readonly issues: readonly AuditIssue[];
}

/** Hash used for a JSON artifact: canonical JSON of the parsed content. */
export async function hashJsonArtifact(path: string): Promise<string> {
  return canonicalHash(JSON.parse(await readFile(path, 'utf8')) as unknown);
}

export async function hashRawArtifact(path: string): Promise<string> {
  return `sha256:${sha256Hex(await readFile(path))}`;
}

/**
 * Verify a run directory: manifest schema; every listed artifact exists and
 * matches its recorded hash; report and findings validate against their schemas;
 * no unlisted finding files; findings reference this run.
 */
export async function auditRun(runDir: string): Promise<AuditResult> {
  const issues: AuditIssue[] = [];
  let checked = 0;
  let manifestRaw: unknown;
  try {
    manifestRaw = JSON.parse(await readFile(join(runDir, 'manifest.json'), 'utf8'));
  } catch (error) {
    return { runDir, ok: false, checkedArtifacts: 0, issues: [{ path: 'manifest.json', problem: `unreadable: ${describeError(error)}` }] };
  }
  const manifest = manifestSchema.safeParse(manifestRaw);
  if (!manifest.success) {
    const declared = (manifestRaw as { schemaVersion?: unknown } | null)?.schemaVersion;
    const problem =
      typeof declared === 'string' && declared !== MANIFEST_SCHEMA
        ? `unsupported manifest schema ${declared} (this engine audits ${MANIFEST_SCHEMA})`
        : `does not match ${MANIFEST_SCHEMA}`;
    return { runDir, ok: false, checkedArtifacts: 0, issues: [{ path: 'manifest.json', problem }] };
  }
  const listed = new Set<string>();
  for (const artifact of manifest.data.artifacts) {
    listed.add(artifact.path);
    const full = join(runDir, artifact.path);
    try {
      const actual = artifact.hashMethod === 'canonical-json' ? await hashJsonArtifact(full) : await hashRawArtifact(full);
      checked++;
      if (actual !== artifact.sha256) issues.push({ path: artifact.path, problem: `hash mismatch: recorded ${artifact.sha256}, actual ${actual}` });
    } catch (error) {
      issues.push({ path: artifact.path, problem: `missing or unreadable: ${describeError(error)}` });
      continue;
    }
    if (artifact.path === 'report.json') {
      const parsed = reportSchema.safeParse(JSON.parse(await readFile(full, 'utf8')));
      if (!parsed.success) issues.push({ path: artifact.path, problem: 'does not match banrye.report/v1' });
      else if (parsed.data.runId !== manifest.data.runId) issues.push({ path: artifact.path, problem: 'runId differs from manifest' });
    } else if (artifact.path.startsWith('findings/')) {
      const parsed = findingSchema.safeParse(JSON.parse(await readFile(full, 'utf8')));
      if (!parsed.success) issues.push({ path: artifact.path, problem: 'does not match the finding schema' });
      else if (parsed.data.runId !== manifest.data.runId) issues.push({ path: artifact.path, problem: 'runId differs from manifest' });
    }
  }
  if (!listed.has('report.json')) issues.push({ path: 'report.json', problem: 'not listed in manifest' });
  let findingFiles: string[] = [];
  try {
    findingFiles = (await readdir(join(runDir, 'findings'))).filter((f) => f.endsWith('.json'));
  } catch {
    findingFiles = [];
  }
  for (const f of findingFiles) {
    if (!listed.has(`findings/${f}`)) issues.push({ path: `findings/${f}`, problem: 'finding file not listed in manifest' });
  }
  return { runDir, ok: issues.length === 0, checkedArtifacts: checked, issues };
}
