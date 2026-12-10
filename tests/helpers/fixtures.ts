import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Action, Budget, TargetAdapter, TargetSession } from '../../src/core/types.js';
import { canonicalHash } from '../../src/core/canonical-json.js';
import type { AnyDomainPack } from '../../src/domains/domain-pack.js';
import { DOMAINS } from '../../src/application/domains.js';
import { parseSpecPack } from '../../src/specification/schema.js';
import type { LoadedSpec } from '../../src/specification/load.js';
import type { TargetEntry } from '../../src/targets/registry.js';
import specJson from '../../fixtures/rewards/spec.json' with { type: 'json' };

export const SPEC_PATH = 'fixtures/rewards/spec.json';

export function cloneSpec(): typeof specJson {
  return JSON.parse(JSON.stringify(specJson)) as typeof specJson;
}

export function loadedSpec(raw: unknown = cloneSpec(), domains: ReadonlyMap<string, AnyDomainPack> = DOMAINS): LoadedSpec {
  return { pack: parseSpecPack(raw, domains), hash: canonicalHash(raw), path: '(in-memory)' };
}

export async function tempOut(prefix = 'banrye-test-'): Promise<string> {
  return mkdtemp(join(tmpdir(), prefix));
}

export function budget(overrides: Partial<Budget> = {}): Budget {
  return { seed: 42, maxTrials: 40, maxSteps: 12, maxDurationMs: 20_000, maxShrinkAttempts: 200, ...overrides };
}

/** Wrap a target adapter with a hostile/faulty behaviour for lifecycle tests. */
export function testTarget(createAdapter: () => TargetAdapter, variant = 'test-double'): TargetEntry {
  return {
    ref: `fixture:test:${variant}`,
    id: 'test',
    domain: 'rewards',
    variant,
    description: `test double: ${variant}`,
    sourceFiles: [],
    createAdapter,
  };
}

export function wrapSession(session: TargetSession, overrides: Partial<TargetSession>): TargetSession {
  return {
    observe: overrides.observe ?? (() => session.observe()),
    execute: overrides.execute ?? ((a: Action) => session.execute(a)),
    close: overrides.close ?? (() => session.close()),
  };
}

export const earn = (storeId: string, accountId: string, amount: number, requestKey: string): Action => ({
  kind: 'earn',
  input: { storeId, accountId, amount, requestKey },
});
export const redeem = (storeId: string, accountId: string, tokenId: string, requestKey: string): Action => ({
  kind: 'redeem',
  input: { storeId, accountId, tokenId, requestKey },
});
export const query = (storeId: string, accountId: string): Action => ({ kind: 'query', input: { storeId, accountId } });
export const cancelEarn = (storeId: string, accountId: string, earnRequestKey: string, requestKey: string): Action => ({
  kind: 'cancelEarn',
  input: { storeId, accountId, earnRequestKey, requestKey },
});
