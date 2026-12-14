import type { AnyDomainPack } from '../domains/domain-pack.js';
import type { TargetEntry } from '../targets/registry.js';
import { contentHash, findPackageRoot } from './environment.js';

export interface InspectResult {
  readonly ref: string;
  readonly id: string;
  readonly variant: string;
  readonly description: string;
  readonly domain: { id: string; contractVersion: string | null; oracles: string[]; actions: string[] };
  readonly execution: 'in-process-trusted-fixture' | 'container-isolated';
  readonly contentHash: string | null;
  readonly sourceFiles: { path: string; sha256: string | null }[];
  readonly knownVariants: string[];
}

/** Metadata only: reads registry entries and hashes source files. Never creates a session or runs target code. */
export async function inspectTarget(
  target: TargetEntry,
  domains: ReadonlyMap<string, AnyDomainPack>,
  allTargets: readonly TargetEntry[],
): Promise<InspectResult> {
  const domain = domains.get(target.domain);
  const hashed = await contentHash(findPackageRoot(), target.sourceFiles);
  return {
    ref: target.ref,
    id: target.id,
    variant: target.variant,
    description: target.description,
    domain: {
      id: target.domain,
      contractVersion: domain?.contractVersion ?? null,
      oracles: domain?.oracles.ids() ?? [],
      actions: domain ? [...domain.actionKinds] : [],
    },
    execution: target.execution ?? 'in-process-trusted-fixture',
    contentHash: hashed.hash,
    sourceFiles: hashed.files,
    knownVariants: allTargets.filter((t) => t.id === target.id).map((t) => t.ref),
  };
}
