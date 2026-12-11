import { randomBytes } from 'node:crypto';
import { link, mkdir, readFile, unlink, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

/**
 * Local, append-only evidence storage. Run directories are created exclusively and
 * every file is written to a temporary name and then hard-linked into place, which
 * fails if the destination exists: evidence is never silently overwritten.
 * Integrity hashes (see integrity.ts) detect accidental change; they are not
 * signatures and not a tamper-proof audit store.
 */
export function newArtifactId(prefix: string, date = new Date()): string {
  const stamp = date.toISOString().replace(/[-:]/g, '').replace('.', '');
  return `${prefix}-${stamp}-${randomBytes(4).toString('hex')}`;
}

export async function createExclusiveDir(path: string): Promise<void> {
  await mkdir(dirname(path), { recursive: true });
  await mkdir(path, { recursive: false }); // throws EEXIST rather than reusing a directory
}

export async function writeFileExclusive(path: string, content: string): Promise<void> {
  await mkdir(dirname(path), { recursive: true });
  const tmp = `${path}.tmp-${randomBytes(6).toString('hex')}`;
  await writeFile(tmp, content, { flag: 'wx', encoding: 'utf8' });
  try {
    await link(tmp, path); // atomic publish; EEXIST if the destination already exists
  } finally {
    await unlink(tmp);
  }
}

export async function writeJsonExclusive(path: string, value: unknown): Promise<void> {
  await writeFileExclusive(path, `${JSON.stringify(value, null, 2)}\n`);
}

/**
 * JSON for large tabular evidence: the top-level object is indented as usual, but each
 * element of the named array fields is written compactly on its own line (one row per
 * line). Same data as JSON.stringify: parses to an identical value, so canonical-json
 * hashes are unaffected; only whitespace differs. Keeps big files diffable by row.
 */
export function stringifyRows(value: object, rowFields: ReadonlySet<string>): string {
  const plain: unknown = JSON.parse(JSON.stringify(value)); // apply toJSON / drop undefined exactly as JSON.stringify does
  if (plain === null || typeof plain !== 'object' || Array.isArray(plain)) return `${JSON.stringify(plain, null, 2)}\n`;
  const members = Object.entries(plain).map(([key, field]) => {
    const name = JSON.stringify(key);
    if (rowFields.has(key) && Array.isArray(field) && field.length > 0) {
      return `  ${name}: [\n${field.map((row) => `    ${JSON.stringify(row)}`).join(',\n')}\n  ]`;
    }
    return `  ${name}: ${JSON.stringify(field, null, 2).replace(/\n/g, '\n  ')}`;
  });
  return members.length === 0 ? '{}\n' : `{\n${members.join(',\n')}\n}\n`;
}

export async function writeJsonRowsExclusive(path: string, value: object, rowFields: ReadonlySet<string>): Promise<void> {
  await writeFileExclusive(path, stringifyRows(value, rowFields));
}

export async function readJsonFile(path: string): Promise<unknown> {
  return JSON.parse(await readFile(path, 'utf8')) as unknown;
}

export function runDirectory(outputRoot: string, runId: string): string {
  return join(outputRoot, 'runs', runId);
}

export function replayDirectory(outputRoot: string, replayId: string): string {
  return join(outputRoot, 'replays', replayId);
}
