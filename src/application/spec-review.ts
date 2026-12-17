import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { canonicalEquals, canonicalHash, sha256Hex } from '../core/canonical-json.js';
import { ConfigError, describeError } from '../core/errors.js';
import { ruleContentHash } from '../core/rule-hash.js';
import type { Rule } from '../core/types.js';
import type { AnyDomainPack } from '../domains/domain-pack.js';
import { writeJsonExclusive } from '../evidence/store.js';
import { approvalGap } from '../oracle/registry.js';
import { parseSpecPack } from '../specification/schema.js';
import { draftRule, validateResponse, type ProposalCheck } from '../assist/proposals.js';
import { packScenario, reservedScenarioIds, validateScenarioResponse } from '../assist/scenarios.js';
import { SCENARIO_PACK_SCHEMA, parseScenarioPack, type ScenarioPackFile } from '../specification/scenario-pack.js';
import { PROPOSAL_SCHEMA, proposalRecordSchema, readSourceDocuments, type ProposalRecord } from './propose.js';
import { recordedPath } from './environment.js';

/**
 * The review workflow after `banrye propose` (ADR-0020). Both steps read a spec and write a NEW spec file
 * (never in place, never over an existing file):
 * - `adoptProposals` appends accepted model proposals as drafts; existing rules are copied unchanged;
 * - `approveRules` is the human step that approves rules with a content-bound approval record.
 */
type RawSpec = Record<string, unknown> & { rules: Record<string, unknown>[] };

async function readRawSpec(path: string, domains: ReadonlyMap<string, AnyDomainPack>): Promise<RawSpec> {
  let raw: unknown;
  try {
    raw = JSON.parse(await readFile(path, 'utf8')) as unknown;
  } catch (error) {
    throw new ConfigError(`cannot read specification ${path}: ${describeError(error)}`);
  }
  parseSpecPack(raw, domains); // full validation (throws ConfigError)
  return raw as RawSpec;
}

async function readJson(path: string, what: string): Promise<unknown> {
  const text = await readText(path, what);
  try {
    return JSON.parse(text) as unknown;
  } catch (error) {
    throw new ConfigError(`${what} ${path} is not valid JSON: ${describeError(error)}`);
  }
}

async function readText(path: string, what: string): Promise<string> {
  try {
    return await readFile(path, 'utf8');
  } catch (error) {
    throw new ConfigError(`cannot read ${what} ${path}: ${describeError(error)}`);
  }
}

export interface AdoptOutcome {
  readonly outPath: string;
  readonly proposalId: string;
  readonly adopted: readonly Rule[];
  /** Proposals not adopted, with the reason (rejected on re-validation, or not selected). */
  readonly skipped: readonly { readonly id: string | null; readonly reason: string }[];
  readonly specChangedSinceProposal: boolean;
}

/**
 * Loads a proposal for adoption: record schema, hashes of the raw answer and the request, the spec it was made
 * for, and the documents it was grounded in (unchanged). The stored validation result is never used.
 */
async function loadForAdoption(args: { root: string; proposalDir: string; specPath: string; domains: ReadonlyMap<string, AnyDomainPack> }, kind: 'rules' | 'scenarios') {
  const parsedRecord = proposalRecordSchema.safeParse(await readJson(join(args.proposalDir, 'proposal.json'), 'proposal record'));
  if (!parsedRecord.success) throw new ConfigError(`not a ${PROPOSAL_SCHEMA} record: ${join(args.proposalDir, 'proposal.json')}`);
  const record: ProposalRecord = parsedRecord.data;
  const recordKind = record.kind ?? 'rules';
  if (recordKind !== kind) throw new ConfigError(`proposal ${record.proposalId} proposes ${recordKind}, not ${kind}`);
  if (record.response === null) throw new ConfigError(`proposal ${record.proposalId} has no model answer (${record.call.status}): nothing to adopt`);

  // The raw answer is re-validated; the stored validation result is not trusted.
  const text = await readText(join(args.proposalDir, record.response.file), 'model answer');
  if (`sha256:${sha256Hex(text)}` !== record.response.sha256) throw new ConfigError(`model answer ${record.response.file} does not match the hash in proposal.json: refusing to adopt`);
  const request = await readJson(join(args.proposalDir, record.request.file), 'request');
  if (canonicalHash(request) !== record.request.sha256) throw new ConfigError(`request.json does not match the hash in proposal.json: refusing to adopt`);

  const raw = await readRawSpec(args.specPath, args.domains);
  const spec = parseSpecPack(raw, args.domains);
  if (spec.id !== record.spec.id) throw new ConfigError(`proposal ${record.proposalId} was made for spec ${record.spec.id}, not ${spec.id}`);
  if (spec.domain !== record.domain.id || spec.domainContractVersion !== record.domain.contractVersion) {
    throw new ConfigError(`proposal ${record.proposalId} was made for ${record.domain.id}@${record.domain.contractVersion}, spec is ${spec.domain}@${spec.domainContractVersion}`);
  }
  const domain = args.domains.get(spec.domain);
  if (!domain) throw new ConfigError(`unknown domain ${spec.domain}`);

  // Grounding was checked against the documents as they were; they must still be the same.
  const { documents } = await readSourceDocuments(args.root, record.documents.map((d) => join(args.root, d.path)), true);
  const stale = record.documents.filter((d, i) => documents[i]?.sha256 !== d.sha256).map((d) => d.path);
  if (stale.length > 0) throw new ConfigError(`documents changed since proposal ${record.proposalId} (stale grounding): ${stale.join(', ')}; run propose again`);
  return { record, text, raw, spec, domain, documents };
}

export async function adoptProposals(args: {
  root: string;
  proposalDir: string;
  specPath: string;
  outPath: string;
  domains: ReadonlyMap<string, AnyDomainPack>;
  /** Ids to adopt; default: every proposal that is accepted on re-validation. */
  select?: readonly string[];
}): Promise<AdoptOutcome> {
  const { record, text, raw, spec, domain, documents } = await loadForAdoption(args, 'rules');
  const validation = validateResponse({ text, domain, existingRuleIds: new Set(spec.rules.map((r) => r.id)), documents });
  const accepted = validation.proposals.filter((p): p is ProposalCheck & { proposal: NonNullable<ProposalCheck['proposal']> } => p.status === 'accepted' && p.proposal !== null);
  const select = args.select ? new Set(args.select) : null;
  if (select) {
    for (const id of select) {
      const check = validation.proposals.find((p) => p.id === id);
      if (!check) throw new ConfigError(`proposal ${record.proposalId} has no proposal ${id}`);
      if (check.status !== 'accepted') throw new ConfigError(`proposal ${id} is rejected and cannot be adopted: ${check.reasons.join('; ')}`);
    }
  }
  const chosen = accepted.filter((p) => !select || select.has(p.proposal.id));
  if (chosen.length === 0) throw new ConfigError(`nothing to adopt from proposal ${record.proposalId} (no accepted proposal selected)`);
  const skipped = validation.proposals
    .filter((p) => !chosen.includes(p as (typeof chosen)[number]))
    .map((p) => ({ id: p.id, reason: p.status === 'accepted' ? 'not selected' : `rejected: ${p.reasons.join('; ')}` }));

  const drafts = chosen.map((p) => draftRule(p.proposal, record.proposalId));
  const next: RawSpec = { ...raw, rules: [...raw.rules, ...(drafts as unknown as Record<string, unknown>[])] };
  parseSpecPack(next, args.domains);
  // Adoption only appends drafts: every existing rule, approved or not, is byte-for-byte the same.
  if (!canonicalEquals(next.rules.slice(0, raw.rules.length), raw.rules) || next.rules.slice(raw.rules.length).some((r) => r['approval'] !== 'draft' || 'approvalRecord' in r)) {
    throw new ConfigError('internal: adoption would change an existing rule or add a non-draft rule; refusing');
  }
  await writeJsonExclusive(args.outPath, next);
  return { outPath: args.outPath, proposalId: record.proposalId, adopted: drafts, skipped, specChangedSinceProposal: canonicalHash(raw) !== record.spec.hash };
}

export interface ApproveOutcome {
  readonly outPath: string;
  readonly approved: readonly { readonly id: string; readonly ruleHash: string; readonly source: Rule['source']; readonly previous: string }[];
}

/** The human approval step. `by` names a person or body; it is recorded, never inferred. */
export async function approveRules(args: {
  root: string;
  specPath: string;
  outPath: string;
  ruleIds: readonly string[];
  by: string;
  scope: string;
  domains: ReadonlyMap<string, AnyDomainPack>;
  date?: string;
}): Promise<ApproveOutcome> {
  const by = args.by.trim();
  const scope = args.scope.trim();
  if (by.length === 0) throw new ConfigError('--by <name> is required: an approval records who approved');
  if (scope.length === 0) throw new ConfigError('--scope <text> is required: an approval states what it covers');
  if (args.ruleIds.length === 0) throw new ConfigError('--rules <id,...> is required');
  const raw = await readRawSpec(args.specPath, args.domains);
  const date = args.date ?? new Date().toISOString().slice(0, 10);
  const approved: ApproveOutcome['approved'][number][] = [];
  const rules = raw.rules.map((r) => ({ ...r }));
  for (const id of new Set(args.ruleIds)) {
    const index = rules.findIndex((r) => r['id'] === id);
    if (index < 0) throw new ConfigError(`rule ${id} is not in ${recordedPath(args.root, args.specPath)}`);
    const current = rules[index] as unknown as Rule;
    const gap = approvalGap(current);
    if (gap === null && current.approvalRecord?.ruleHash !== undefined) throw new ConfigError(`rule ${id} is already approved and bound to its content`);
    const ruleHash = ruleContentHash(current);
    rules[index] = { ...rules[index], approval: 'approved', approvalRecord: { by, date, scope, ruleHash } };
    approved.push({ id, ruleHash, source: current.source, previous: gap ?? 'approved without a content binding' });
  }
  const next: RawSpec = { ...raw, rules };
  parseSpecPack(next, args.domains);
  await writeJsonExclusive(args.outPath, next);
  return { outPath: args.outPath, approved };
}

export interface AdoptScenariosOutcome {
  readonly outPath: string;
  readonly proposalId: string;
  readonly packId: string;
  readonly adopted: readonly string[];
  readonly kept: number;
  readonly skipped: readonly { readonly id: string | null; readonly reason: string }[];
}

/**
 * Adopts accepted model-proposed scenarios (ADR-0022) into a NEW scenario pack file, optionally appending to an
 * existing pack (whose scenarios are copied unchanged). Scenarios are re-validated against the current spec,
 * domain and pack.
 */
export async function adoptScenarios(args: {
  root: string;
  proposalDir: string;
  specPath: string;
  outPath: string;
  domains: ReadonlyMap<string, AnyDomainPack>;
  into?: string;
  packId?: string;
  select?: readonly string[];
}): Promise<AdoptScenariosOutcome> {
  const { record, text, spec, domain, documents } = await loadForAdoption(args, 'scenarios');
  let base: ScenarioPackFile | null = null;
  if (args.into !== undefined) {
    const loaded = await readJson(args.into, 'scenario pack');
    parseScenarioPack(loaded, domain, spec);
    base = loaded as ScenarioPackFile;
  }
  const reserved = reservedScenarioIds(domain, base?.scenarios.map((s) => s.id) ?? []);
  const validation = validateScenarioResponse({ text, domain, spec, reservedIds: reserved, documents });
  const select = args.select ? new Set(args.select) : null;
  if (select) {
    for (const id of select) {
      const check = validation.scenarios.find((s) => s.id === id);
      if (!check) throw new ConfigError(`proposal ${record.proposalId} has no scenario ${id}`);
      if (check.status !== 'accepted') throw new ConfigError(`scenario ${id} is rejected and cannot be adopted: ${check.reasons.join('; ')}`);
    }
  }
  const chosen = validation.scenarios.filter((s) => s.status === 'accepted' && s.scenario !== null && (!select || select.has(s.scenario.id)));
  if (chosen.length === 0) throw new ConfigError(`nothing to adopt from proposal ${record.proposalId} (no accepted scenario selected)`);
  const packId = base?.id ?? args.packId ?? `scenarios-${record.proposalId}`;
  const next: ScenarioPackFile = {
    schemaVersion: SCENARIO_PACK_SCHEMA,
    id: packId,
    domain: domain.id,
    domainContractVersion: domain.contractVersion,
    scenarios: [...(base?.scenarios ?? []), ...chosen.map((c) => packScenario(c.scenario!, record.proposalId))],
  };
  parseScenarioPack(next, domain, spec);
  if (base && !canonicalEquals(next.scenarios.slice(0, base.scenarios.length), base.scenarios)) {
    throw new ConfigError('internal: adoption would change an existing scenario; refusing');
  }
  await writeJsonExclusive(args.outPath, next);
  return {
    outPath: args.outPath,
    proposalId: record.proposalId,
    packId,
    adopted: chosen.map((c) => c.scenario!.id),
    kept: base?.scenarios.length ?? 0,
    skipped: validation.scenarios.filter((s) => !chosen.includes(s)).map((s) => ({ id: s.id, reason: s.status === 'accepted' ? 'not selected' : `rejected: ${s.reasons.join('; ')}` })),
  };
}
