import { z } from 'zod';
import { ConfigError } from '../core/errors.js';

/**
 * Model cost of a comparator (ADR-0024). Handoff 06: record actual cost and time; the deterministic core
 * reports zero model tokens, not zero compute cost; do not equate token budgets between LLM and non-LLM
 * comparators, compare at matched wall time and report cost separately.
 *
 * A comparator that runs a scenario pack pays for the model calls the pack came from, once: the pack is
 * generated before the benchmark and reused by every cell. The calls are the proposal records the pack's
 * inferred scenarios reference (`proposal:<id>#<scenario>`); discarded attempts are not visible here.
 */

/** The fields of a `banrye.proposal/v1` record (ADR-0020) that cost needs; other fields are ignored here. */
export const proposalCostSchema = z.object({
  schemaVersion: z.literal('banrye.proposal/v1'),
  proposalId: z.string(),
  kind: z.enum(['rules', 'scenarios']).optional(),
  provider: z.object({ ref: z.string(), kind: z.string(), model: z.string(), egress: z.enum(['none', 'network']) }),
  call: z.object({ status: z.enum(['completed', 'provider_error']), durationMs: z.number().min(0) }),
  usage: z.object({ inputTokens: z.number().int().min(0), outputTokens: z.number().int().min(0), source: z.enum(['reported', 'estimated']) }).nullable(),
  costUsd: z.number().min(0).nullable(),
});
export type ProposalCost = z.infer<typeof proposalCostSchema>;

export interface ProposalCostLine {
  readonly proposalId: string;
  /** Canonical hash of the proposal record read. */
  readonly recordHash: string;
  readonly provider: string;
  readonly model: string;
  readonly egress: 'none' | 'network';
  readonly inputTokens: number;
  readonly outputTokens: number;
  readonly usageSource: 'reported' | 'estimated' | 'none';
  readonly costUsd: number;
  readonly durationMs: number;
}

export interface ModelCost {
  readonly calls: number;
  readonly inputTokens: number;
  readonly outputTokens: number;
  /** `none`: no model call; `mixed`: some usage reported by the provider, some estimated by the engine. */
  readonly usageSource: 'none' | 'reported' | 'estimated' | 'mixed';
  readonly costUsd: number;
  /** Wall time of the model calls, spent once before the benchmark (not part of any cell's duration). */
  readonly oneTimeMs: number;
  readonly basis: string;
  readonly proposals: readonly ProposalCostLine[];
}

export const NO_MODEL_COST: ModelCost = {
  calls: 0,
  inputTokens: 0,
  outputTokens: 0,
  usageSource: 'none',
  costUsd: 0,
  oneTimeMs: 0,
  basis: 'deterministic: no model calls (zero model tokens; compute cost is the wall time reported per cell)',
  proposals: [],
};

const PROPOSAL_REF = /^proposal:([A-Za-z0-9._-]+)#/;

/**
 * The proposals a pack's scenarios come from. Human-written scenarios cost no model call. An inferred
 * scenario without a proposal reference has an unknown cost and is refused: a comparison must not omit it.
 */
export function packProposalIds(scenarios: readonly { readonly id: string; readonly source: { readonly kind: string; readonly ref: string } }[]): { ids: string[]; human: number } {
  const ids = new Set<string>();
  let human = 0;
  for (const s of scenarios) {
    if (s.source.kind === 'human') {
      human += 1;
      continue;
    }
    const m = PROPOSAL_REF.exec(s.source.ref);
    if (!m) throw new ConfigError(`scenario ${s.id} is inferred but names no proposal (source.ref ${JSON.stringify(s.source.ref)}): its model cost is unknown`);
    ids.add(m[1] as string);
  }
  return { ids: [...ids].sort(), human };
}

export function packModelCost(records: readonly { readonly hash: string; readonly record: ProposalCost }[], human: number): ModelCost {
  const proposals: ProposalCostLine[] = records.map(({ hash, record }) => {
    if (record.kind !== 'scenarios') throw new ConfigError(`proposal ${record.proposalId} proposes ${record.kind ?? 'rules'}, not scenarios`);
    if (record.usage === null || record.costUsd === null) {
      // A failed call that still produced scenarios cannot happen; a record without usage is not a source of a pack.
      throw new ConfigError(`proposal ${record.proposalId} records no usage or cost (call ${record.call.status}); its model cost is unknown`);
    }
    return {
      proposalId: record.proposalId,
      recordHash: hash,
      provider: record.provider.ref,
      model: record.provider.model,
      egress: record.provider.egress,
      inputTokens: record.usage.inputTokens,
      outputTokens: record.usage.outputTokens,
      usageSource: record.usage.source,
      costUsd: record.costUsd,
      durationMs: record.call.durationMs,
    };
  });
  const sources = new Set(proposals.map((p) => p.usageSource));
  const usageSource: ModelCost['usageSource'] = proposals.length === 0 ? 'none' : sources.size > 1 ? 'mixed' : (proposals[0] as ProposalCostLine).usageSource === 'reported' ? 'reported' : 'estimated';
  const sum = (f: (p: ProposalCostLine) => number) => proposals.reduce((a, p) => a + f(p), 0);
  return {
    calls: proposals.length,
    inputTokens: sum((p) => p.inputTokens),
    outputTokens: sum((p) => p.outputTokens),
    usageSource,
    costUsd: sum((p) => p.costUsd),
    oneTimeMs: sum((p) => p.durationMs),
    basis:
      proposals.length === 0
        ? `scenario pack of ${human} human-written scenario(s): no model calls`
        : `one-time: ${proposals.length} model call(s) produced the scenario pack, reused by every cell of this comparator${human > 0 ? `; ${human} human-written scenario(s) cost no model call` : ''}`,
    proposals,
  };
}
