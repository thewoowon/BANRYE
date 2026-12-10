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

export async function readJsonFile(path: string): Promise<unknown> {
  return JSON.parse(await readFile(path, 'utf8')) as unknown;
}

export function runDirectory(outputRoot: string, runId: string): string {
  return join(outputRoot, 'runs', runId);
}

export function replayDirectory(outputRoot: string, replayId: string): string {
  return join(outputRoot, 'replays', replayId);
}
