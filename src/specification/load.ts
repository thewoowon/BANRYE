import { readFile } from 'node:fs/promises';
import type { SpecPack } from '../core/types.js';
import { ConfigError, describeError } from '../core/errors.js';
import { canonicalHash } from '../core/canonical-json.js';
import type { AnyDomainPack } from '../domains/domain-pack.js';
import { parseSpecPack } from './schema.js';

export interface LoadedSpec {
  readonly pack: SpecPack;
  /** Canonical hash of the parsed spec content (whitespace-independent). */
  readonly hash: string;
  readonly path: string;
}

const MAX_SPEC_BYTES = 1024 * 1024;

/** Specs are data. They are read and validated, never executed. */
export async function loadSpecFile(path: string, domains: ReadonlyMap<string, AnyDomainPack>): Promise<LoadedSpec> {
  let text: string;
  try {
    const buffer = await readFile(path);
    if (buffer.byteLength > MAX_SPEC_BYTES) throw new ConfigError(`specification file too large: ${path}`);
    text = buffer.toString('utf8');
  } catch (error) {
    if (error instanceof ConfigError) throw error;
    throw new ConfigError(`cannot read specification file ${path}: ${describeError(error)}`);
  }
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch (error) {
    throw new ConfigError(`specification file is not valid JSON: ${path}: ${describeError(error)}`);
  }
  const pack = parseSpecPack(raw, domains);
  return { pack, hash: canonicalHash(raw), path };
}
