import { join } from 'node:path';
import type { CapturedLog } from '../core/types.js';
import type { TrialRecord } from '../harness/trial-runner.js';
import type { Manifest } from '../evidence/schemas.js';
import { writeFileExclusive, writeJsonExclusive } from '../evidence/store.js';
import { hashJsonArtifact, hashRawArtifact } from '../evidence/integrity.js';

/**
 * Target log evidence (ADR-0019). Container targets hand the harness their stdout/stderr for
 * trials that did not complete cleanly; this module writes them next to the run's other evidence.
 * Logs are untrusted target output: stored verbatim (bounded), hashed, listed in the manifest,
 * never parsed and never used for a verdict.
 */

/** Trial logs kept per run beyond the ones attached to findings (bounds disk use on noisy targets). */
export const MAX_TRIAL_LOGS = 50;
export const TARGET_LOG_DIR = 'target-logs';
export const TARGET_LOG_INDEX_SCHEMA = 'banrye.target-logs/v1';

export interface LogEntry {
  /** Trial id (T0007) or finding-scoped label (F01-PT-003.replay). */
  readonly label: string;
  readonly trialStatus: string;
  readonly log: CapturedLog | null;
  readonly error: string | null;
}

export function entryFor(label: string, record: TrialRecord): LogEntry | null {
  if (record.targetLog === undefined && record.targetLogError === undefined) return null; // capture not attempted
  return { label, trialStatus: record.status, log: record.targetLog ?? null, error: record.targetLogError ?? null };
}

export function renderLogFile(label: string, trialStatus: string, log: CapturedLog): string {
  const header = [
    `# banrye target log: ${label}`,
    `# trial status: ${trialStatus}`,
    `# source: ${log.source}`,
    `# window: ${log.from} .. ${log.to}`,
    `# truncated: ${log.truncated ? 'yes (most recent output kept)' : 'no'}`,
    `# note: ${log.note}`,
    '# ---',
  ];
  return `${header.join('\n')}\n${log.text}`;
}

/**
 * Selects which entries are written: every finding-scoped entry, then trial entries in run order up
 * to MAX_TRIAL_LOGS (trials named in `mustKeep`, e.g. a finding's original trial, are always kept).
 */
export function selectEntries(findingEntries: readonly LogEntry[], trialEntries: readonly LogEntry[], mustKeep: ReadonlySet<string>): { kept: LogEntry[]; dropped: number } {
  const kept: LogEntry[] = [...findingEntries];
  let budget = MAX_TRIAL_LOGS;
  let dropped = 0;
  for (const e of trialEntries) {
    if (mustKeep.has(e.label)) kept.push(e);
    else if (budget > 0) {
      kept.push(e);
      budget--;
    } else dropped++;
  }
  return { kept, dropped };
}

/** Writes the selected logs and an index under `<dir>/target-logs/`; returns manifest artifacts. Nothing is written when there are no entries. */
export async function writeTargetLogs(dir: string, entries: readonly LogEntry[], dropped: number): Promise<Manifest['artifacts']> {
  if (entries.length === 0 && dropped === 0) return [];
  const artifacts: Manifest['artifacts'] = [];
  const index: { label: string; trialStatus: string; file: string | null; truncated: boolean | null; error: string | null }[] = [];
  const used = new Set<string>();
  for (const e of entries) {
    if (e.log === null) {
      index.push({ label: e.label, trialStatus: e.trialStatus, file: null, truncated: null, error: e.error ?? 'no log' });
      continue;
    }
    const base = e.label.replace(/[^A-Za-z0-9._-]/g, '_');
    let name = base;
    for (let n = 2; used.has(name); n++) name = `${base}~${n}`;
    used.add(name);
    const rel = `${TARGET_LOG_DIR}/${name}.log`;
    const full = join(dir, rel);
    await writeFileExclusive(full, renderLogFile(e.label, e.trialStatus, e.log));
    artifacts.push({ path: rel, sha256: await hashRawArtifact(full), hashMethod: 'raw-bytes' });
    index.push({ label: e.label, trialStatus: e.trialStatus, file: rel, truncated: e.log.truncated, error: null });
  }
  const indexRel = `${TARGET_LOG_DIR}/index.json`;
  await writeJsonExclusive(join(dir, indexRel), {
    schemaVersion: TARGET_LOG_INDEX_SCHEMA,
    note: 'Target stdout/stderr captured for trials that did not complete cleanly (and for replays). Untrusted target output; never used for verdicts.',
    maxTrialLogs: MAX_TRIAL_LOGS,
    droppedTrialLogs: dropped,
    entries: index,
  });
  artifacts.push({ path: indexRel, sha256: await hashJsonArtifact(join(dir, indexRel)), hashMethod: 'canonical-json' });
  return artifacts;
}
