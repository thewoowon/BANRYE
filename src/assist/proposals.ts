import { z } from 'zod';
import type { Rule } from '../core/types.js';
import type { AnyDomainPack } from '../domains/domain-pack.js';
import { formatZodIssues } from '../oracle/registry.js';
import { identifier } from '../specification/schema.js';
import type { SourceDocument } from './prompt.js';

/**
 * Validation of a model's answer (ADR-0020). The answer is untrusted text. Each proposal is checked on its
 * own, so one bad proposal does not hide the others; a rejected proposal can never be adopted. A proposal
 * is data that binds an existing trusted oracle: it has no approval field, no code and no verdict.
 */
export const MAX_RESPONSE_CHARS = 200_000;
export const MIN_QUOTE_CHARS = 12;
export const DEFAULT_REQUIRED_EVIDENCE = ['before/after projection', 'action', 'result'] as const;

// Control characters (other than tab and newline) could rewrite a terminal when a proposal is printed.
const CONTROL = /[\u0000-\u0008\u000b-\u001f\u007f-\u009f‪-‮⁦-⁩]/;
export const text = (max: number) =>
  z
    .string()
    .min(1)
    .max(max)
    .refine((s) => !CONTROL.test(s), 'control or bidirectional-override characters are not allowed');

export const citationSchema = z.strictObject({
  document: text(500),
  quote: text(500).refine((s) => normalise(s).length >= MIN_QUOTE_CHARS, `a quote must have at least ${MIN_QUOTE_CHARS} characters`),
});

export const proposalSchema = z.strictObject({
  id: identifier,
  title: text(200),
  statement: text(2000),
  oracleId: text(128),
  params: z.record(z.string(), z.unknown()),
  assumptions: z.array(text(1000)).max(20),
  requiredEvidence: z.array(text(500)).max(20).optional(),
  citations: z.array(citationSchema).min(1).max(10),
  rationale: text(2000),
});
export type Proposal = z.infer<typeof proposalSchema>;

const uncoveredSchema = z.strictObject({ document: text(500), quote: citationSchema.shape.quote, reason: text(1000) });
export type Uncovered = z.infer<typeof uncoveredSchema>;

const envelopeSchema = z.strictObject({
  proposals: z.array(z.unknown()).max(50),
  uncovered: z.array(z.unknown()).max(50).optional(),
  notes: text(4000).optional(),
});

export interface ProposalCheck {
  readonly index: number;
  /** The proposed id when it could be read, else null. */
  readonly id: string | null;
  readonly status: 'accepted' | 'rejected';
  readonly reasons: readonly string[];
  readonly proposal: Proposal | null;
}

export interface UncoveredCheck {
  readonly index: number;
  readonly status: 'accepted' | 'rejected';
  readonly reasons: readonly string[];
  readonly item: Uncovered | null;
}

export interface ResponseValidation {
  readonly response: 'parsed' | 'too_large' | 'not_json' | 'invalid_envelope';
  readonly detail: string | null;
  readonly proposals: readonly ProposalCheck[];
  readonly uncovered: readonly UncoveredCheck[];
  readonly notes: string | null;
}

export function normalise(s: string): string {
  return s.replace(/\s+/g, ' ').trim();
}

/** A JSON object, optionally inside one fenced code block; nothing else is accepted. */
export function extractJson(raw: string): unknown {
  const trimmed = raw.trim();
  const fenced = /^```(?:json)?\s*\n([\s\S]*)\n```$/.exec(trimmed);
  return JSON.parse(fenced ? (fenced[1] as string) : trimmed) as unknown;
}

export function groundingIssues(citations: readonly { document: string; quote: string }[], documents: ReadonlyMap<string, string>): string[] {
  const issues: string[] = [];
  for (const [i, c] of citations.entries()) {
    const doc = documents.get(c.document);
    if (doc === undefined) issues.push(`citations.${i}: document ${JSON.stringify(c.document)} was not sent`);
    else if (!doc.includes(normalise(c.quote))) issues.push(`citations.${i}: quote does not occur in ${c.document} (ungrounded)`);
  }
  return issues;
}

export function validateResponse(args: {
  text: string;
  domain: AnyDomainPack;
  existingRuleIds: ReadonlySet<string>;
  documents: readonly SourceDocument[];
}): ResponseValidation {
  const empty = (response: ResponseValidation['response'], detail: string): ResponseValidation => ({ response, detail, proposals: [], uncovered: [], notes: null });
  if (args.text.length > MAX_RESPONSE_CHARS) return empty('too_large', `${args.text.length} characters > ${MAX_RESPONSE_CHARS}`);
  let raw: unknown;
  try {
    raw = extractJson(args.text);
  } catch (error) {
    return empty('not_json', error instanceof Error ? error.message.slice(0, 300) : 'unparseable');
  }
  const envelope = envelopeSchema.safeParse(raw);
  if (!envelope.success) return empty('invalid_envelope', formatZodIssues(envelope.error).join('; ').slice(0, 1000));

  const documents = new Map(args.documents.map((d) => [d.path, normalise(d.text)]));
  const seen = new Set<string>();
  const proposals: ProposalCheck[] = envelope.data.proposals.map((item, index) => {
    const rawId = typeof item === 'object' && item !== null && typeof (item as { id?: unknown }).id === 'string' ? (item as { id: string }).id : null;
    const id = rawId !== null && identifier.safeParse(rawId).success ? rawId : null;
    const parsed = proposalSchema.safeParse(item);
    if (!parsed.success) return { index, id, status: 'rejected', reasons: formatZodIssues(parsed.error), proposal: null };
    const p = parsed.data;
    const reasons: string[] = [];
    if (args.existingRuleIds.has(p.id)) reasons.push(`id ${p.id} already exists in the spec (a proposal cannot replace or edit an existing rule)`);
    if (seen.has(p.id)) reasons.push(`id ${p.id} is proposed more than once`);
    seen.add(p.id);
    const oracle = args.domain.oracles.get(p.oracleId);
    if (!oracle) reasons.push(`unknown oracle ${p.oracleId} in domain ${args.domain.id}`);
    else {
      const params = oracle.paramsSchema.safeParse(p.params);
      if (!params.success) for (const issue of formatZodIssues(params.error)) reasons.push(`params: ${issue}`);
    }
    reasons.push(...groundingIssues(p.citations, documents));
    return { index, id: p.id, status: reasons.length === 0 ? 'accepted' : 'rejected', reasons, proposal: p };
  });
  const uncovered: UncoveredCheck[] = (envelope.data.uncovered ?? []).map((item, index) => {
    const parsed = uncoveredSchema.safeParse(item);
    if (!parsed.success) return { index, status: 'rejected', reasons: formatZodIssues(parsed.error), item: null };
    const reasons = groundingIssues([parsed.data], documents);
    return { index, status: reasons.length === 0 ? 'accepted' : 'rejected', reasons, item: parsed.data };
  });
  return { response: 'parsed', detail: null, proposals, uncovered, notes: envelope.data.notes ?? null };
}

/**
 * The draft rule an accepted proposal becomes on adoption. Always `draft`, always `inferred`, never with an
 * approval record: only `banrye spec approve` (a named human) can approve it.
 */
export function draftRule(proposal: Proposal, proposalId: string): Rule {
  return {
    id: proposal.id,
    version: '1',
    title: proposal.title,
    statement: proposal.statement,
    approval: 'draft',
    source: { kind: 'inferred', ref: `proposal:${proposalId}#${proposal.id}` },
    oracleId: proposal.oracleId,
    params: proposal.params,
    assumptions: [...proposal.assumptions],
    requiredEvidence: [...(proposal.requiredEvidence ?? DEFAULT_REQUIRED_EVIDENCE)],
  };
}
