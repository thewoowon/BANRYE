import { readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { z } from 'zod';
import { canonicalHash, sha256Hex } from '../core/canonical-json.js';
import { ConfigError, describeError } from '../core/errors.js';
import type { AnyDomainPack } from '../domains/domain-pack.js';
import { createExclusiveDir, newArtifactId, writeFileExclusive, writeJsonExclusive } from '../evidence/store.js';
import { engineIdentitySchema } from '../evidence/schemas.js';
import { loadSpecFile } from '../specification/load.js';
import { buildRuleProposalPrompt, type SourceDocument } from '../assist/prompt.js';
import { costUsd, createMockProvider, estimateTokens, type ModelProvider, type ModelResponse } from '../assist/provider.js';
import { createAnthropicProvider } from '../providers/anthropic.js';
import { validateResponse, type ResponseValidation } from '../assist/proposals.js';
import { buildScenarioProposalPrompt, reservedScenarioIds, validateScenarioResponse, type ScenarioValidation } from '../assist/scenarios.js';
import { engineCodeIdentity, engineVersion, recordedPath } from './environment.js';

/**
 * `banrye propose` (ADR-0020): one bounded request to a model provider for draft rules, recorded as
 * evidence. It never writes or changes a specification; `proposal adopt` and `spec approve` are separate.
 */
export const PROPOSAL_SCHEMA = 'banrye.proposal/v1';
export const PROPOSAL_REQUEST_SCHEMA = 'banrye.proposal-request/v1';

export const MAX_DOCUMENTS = 10;
export const MAX_DOCUMENT_BYTES = 256 * 1024;

export interface AssistBudget {
  /** Characters of the whole request (instructions + catalogue + documents). */
  readonly maxInputChars: number;
  readonly maxOutputTokens: number;
  /** Worst case (estimated input + max output) must not exceed this. */
  readonly maxCostUsd: number;
  readonly timeoutMs: number;
}

export const DEFAULT_ASSIST_BUDGET: AssistBudget = { maxInputChars: 400_000, maxOutputTokens: 8_000, maxCostUsd: 0, timeoutMs: 120_000 };

export function validateAssistBudget(b: AssistBudget): AssistBudget {
  const issues: string[] = [];
  if (!Number.isSafeInteger(b.maxInputChars) || b.maxInputChars < 1 || b.maxInputChars > 2_000_000) issues.push('maxInputChars must be an integer in 1..2000000');
  if (!Number.isSafeInteger(b.maxOutputTokens) || b.maxOutputTokens < 1 || b.maxOutputTokens > 64_000) issues.push('maxOutputTokens must be an integer in 1..64000');
  if (!Number.isFinite(b.maxCostUsd) || b.maxCostUsd < 0 || b.maxCostUsd > 100) issues.push('maxCostUsd must be a number in 0..100');
  if (!Number.isSafeInteger(b.timeoutMs) || b.timeoutMs < 1 || b.timeoutMs > 600_000) issues.push('timeoutMs must be an integer in 1..600000');
  if (issues.length > 0) throw new ConfigError('invalid assistance budget', issues);
  return b;
}

const hash = z.string().regex(/^sha256:[0-9a-f]{64}$/);

export const proposalRecordSchema = z.strictObject({
  schemaVersion: z.literal(PROPOSAL_SCHEMA),
  proposalId: z.string(),
  createdAt: z.string(),
  label: z.literal('model output: untrusted draft proposals, not rules, not approvals, not verdicts'),
  /** What was asked for (ADR-0022). Absent = rules (records written before it). */
  kind: z.enum(['rules', 'scenarios']).optional(),
  engine: engineIdentitySchema,
  provider: z.strictObject({
    ref: z.string(),
    kind: z.string(),
    model: z.string(),
    egress: z.enum(['none', 'network']),
    egressApprovedBy: z.string().nullable(),
    pricing: z.strictObject({ inputPerMTokUsd: z.number(), outputPerMTokUsd: z.number() }),
  }),
  budget: z.strictObject({ maxInputChars: z.number(), maxOutputTokens: z.number(), maxCostUsd: z.number(), timeoutMs: z.number() }),
  spec: z.strictObject({ path: z.string(), id: z.string(), version: z.string(), hash }),
  domain: z.strictObject({ id: z.string(), contractVersion: z.string() }),
  documents: z.array(z.strictObject({ path: z.string(), sha256: hash, bytes: z.number().int() })),
  request: z.strictObject({
    file: z.literal('request.json'),
    sha256: hash,
    promptVersion: z.string(),
    nonce: z.string(),
    chars: z.number().int(),
    neutralisedDelimiters: z.record(z.string(), z.number().int()),
    worstCaseCostUsd: z.number(),
  }),
  call: z.strictObject({ status: z.enum(['completed', 'provider_error']), detail: z.string().nullable(), durationMs: z.number() }),
  usage: z.strictObject({ inputTokens: z.number().int(), outputTokens: z.number().int(), source: z.enum(['reported', 'estimated']) }).nullable(),
  costUsd: z.number().nullable(),
  response: z.strictObject({ file: z.literal('response.txt'), sha256: hash, chars: z.number().int() }).nullable(),
  validation: z.unknown(),
  summary: z.strictObject({ accepted: z.number().int(), rejected: z.number().int(), uncoveredAccepted: z.number().int(), uncoveredRejected: z.number().int() }),
});
export type ProposalRecord = z.infer<typeof proposalRecordSchema>;

/**
 * `mock:<file>` (ADR-0020): a canned answer, no egress, no cost. `anthropic:<model>[@<effort>]` (ADR-0028): a
 * network provider; the request gates (worst-case cost, named egress approval) still apply before anything is sent.
 */
export async function resolveProvider(ref: string, cwd: string, root: string): Promise<{ provider: ModelProvider; recordedRef: string }> {
  if (ref.startsWith('anthropic:')) {
    const provider = createAnthropicProvider(ref.slice('anthropic:'.length));
    return { provider, recordedRef: `anthropic:${provider.descriptor.model}` };
  }
  if (!ref.startsWith('mock:') || ref.length === 'mock:'.length) {
    throw new ConfigError(`unknown model provider ${JSON.stringify(ref)}: use mock:<file> or anthropic:<model>[@<effort>] (ADR-0020, ADR-0028)`);
  }
  const path = resolve(cwd, ref.slice('mock:'.length));
  let raw: unknown;
  try {
    raw = JSON.parse(await readFile(path, 'utf8')) as unknown;
  } catch (error) {
    throw new ConfigError(`cannot read mock provider file ${path}: ${describeError(error)}`);
  }
  return { provider: createMockProvider(raw), recordedRef: `mock:${recordedPath(root, path)}` };
}

export async function readSourceDocuments(root: string, paths: readonly string[], allowNone = false): Promise<{ documents: SourceDocument[]; bytes: Map<string, number> }> {
  if (paths.length === 0 && !allowNone) throw new ConfigError('at least one --doc <path> is required');
  if (paths.length > MAX_DOCUMENTS) throw new ConfigError(`at most ${MAX_DOCUMENTS} documents per request`);
  const documents: SourceDocument[] = [];
  const bytes = new Map<string, number>();
  for (const p of paths) {
    const recorded = recordedPath(root, p);
    if (bytes.has(recorded)) throw new ConfigError(`document listed twice: ${recorded}`);
    let buffer: Buffer;
    try {
      buffer = await readFile(p);
    } catch (error) {
      throw new ConfigError(`cannot read document ${recorded}: ${describeError(error)}`);
    }
    if (buffer.byteLength > MAX_DOCUMENT_BYTES) throw new ConfigError(`document too large (${buffer.byteLength} bytes > ${MAX_DOCUMENT_BYTES}): ${recorded}`);
    let text: string;
    try {
      text = new TextDecoder('utf-8', { fatal: true }).decode(buffer);
    } catch {
      throw new ConfigError(`document is not valid UTF-8 text: ${recorded}`);
    }
    documents.push({ path: recorded, text, sha256: `sha256:${sha256Hex(buffer)}` });
    bytes.set(recorded, buffer.byteLength);
  }
  return { documents, bytes };
}

export function summarise(validation: ResponseValidation | ScenarioValidation): ProposalRecord['summary'] {
  if ('scenarios' in validation) {
    return {
      accepted: validation.scenarios.filter((s) => s.status === 'accepted').length,
      rejected: validation.scenarios.filter((s) => s.status === 'rejected').length,
      uncoveredAccepted: 0,
      uncoveredRejected: 0,
    };
  }
  return {
    accepted: validation.proposals.filter((p) => p.status === 'accepted').length,
    rejected: validation.proposals.filter((p) => p.status === 'rejected').length,
    uncoveredAccepted: validation.uncovered.filter((u) => u.status === 'accepted').length,
    uncoveredRejected: validation.uncovered.filter((u) => u.status === 'rejected').length,
  };
}

export type CallRecord = ProposalRecord['call'];

/**
 * Gates applied before any request leaves the engine (ADR-0020), shared by propose and explain: request
 * size, worst-case cost, and a named approval for a provider that sends data off this machine.
 */
export function gateRequest(args: { prompt: { system: string; user: string }; provider: ModelProvider; budget: AssistBudget; egressApprovedBy?: string | undefined; contents: string }): {
  chars: number;
  worstCaseCostUsd: number;
  egressApprovedBy: string;
} {
  const { prompt, budget } = args;
  const { descriptor } = args.provider;
  const chars = prompt.system.length + prompt.user.length;
  if (chars > budget.maxInputChars) throw new ConfigError(`request is ${chars} characters, over --max-input-chars ${budget.maxInputChars}; nothing was sent`);
  const worstCaseCostUsd = costUsd(descriptor.pricing, { inputTokens: estimateTokens(prompt.system) + estimateTokens(prompt.user), outputTokens: budget.maxOutputTokens });
  if (worstCaseCostUsd > budget.maxCostUsd) {
    throw new ConfigError(`worst-case cost ${worstCaseCostUsd.toFixed(4)} USD exceeds --max-cost-usd ${budget.maxCostUsd}; nothing was sent`);
  }
  const egressApprovedBy = args.egressApprovedBy?.trim() ?? '';
  if (descriptor.egress !== 'none' && egressApprovedBy.length === 0) {
    throw new ConfigError(`provider ${descriptor.kind} sends the request (${chars} characters, ${args.contents}) to a third party: --egress-approved-by <name> is required; nothing was sent`);
  }
  return { chars, worstCaseCostUsd, egressApprovedBy };
}

/** One bounded provider call with a timeout; a failure is recorded, not thrown. */
export async function invokeProvider(provider: ModelProvider, prompt: { system: string; user: string }, budget: AssistBudget): Promise<{ call: CallRecord; response: ModelResponse | null }> {
  const started = Date.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), budget.timeoutMs);
  try {
    const response = await Promise.race([
      provider.complete({ system: prompt.system, user: prompt.user, maxOutputTokens: budget.maxOutputTokens }, controller.signal),
      new Promise<never>((_, reject) => controller.signal.addEventListener('abort', () => reject(new Error(`provider timed out after ${budget.timeoutMs} ms`)), { once: true })),
    ]);
    return { call: { status: 'completed', detail: response.note ?? null, durationMs: Date.now() - started }, response };
  } catch (error) {
    return { call: { status: 'provider_error', detail: describeError(error), durationMs: Date.now() - started }, response: null };
  } finally {
    clearTimeout(timer);
  }
}

export function providerRecord(ref: string, descriptor: ModelProvider['descriptor'], egressApprovedBy: string): ProposalRecord['provider'] {
  return { ref, kind: descriptor.kind, model: descriptor.model, egress: descriptor.egress, egressApprovedBy: egressApprovedBy || null, pricing: descriptor.pricing };
}

export interface ProposeOutcome {
  readonly proposalDir: string;
  readonly record: ProposalRecord;
  readonly validation: ResponseValidation | ScenarioValidation;
  /** 0 answer parsed (accepted or rejected proposals are results); 1 provider error or unusable answer. */
  readonly exitCode: 0 | 1;
}

export async function proposeRules(args: {
  root: string;
  specPath: string;
  documentPaths: readonly string[];
  provider: ModelProvider;
  providerRef: string;
  domains: ReadonlyMap<string, AnyDomainPack>;
  outputRoot: string;
  budget: AssistBudget;
  egressApprovedBy?: string;
  now?: () => Date;
  /** Draft rules (default) or scenarios (ADR-0022; documents optional). */
  kind?: 'rules' | 'scenarios';
}): Promise<ProposeOutcome> {
  const kind = args.kind ?? 'rules';
  const now = args.now ?? (() => new Date());
  const budget = validateAssistBudget(args.budget);
  const spec = await loadSpecFile(args.specPath, args.domains);
  const domain = args.domains.get(spec.pack.domain);
  if (!domain) throw new ConfigError(`unknown domain ${spec.pack.domain}`);
  const { documents, bytes } = await readSourceDocuments(args.root, args.documentPaths, kind === 'scenarios');
  const reserved = reservedScenarioIds(domain);
  const prompt =
    kind === 'scenarios'
      ? buildScenarioProposalPrompt({ domain, spec: spec.pack, documents, reservedIds: reserved })
      : buildRuleProposalPrompt({ domain, spec: spec.pack, documents });
  const { descriptor } = args.provider;
  const { chars, worstCaseCostUsd, egressApprovedBy } = gateRequest({ prompt, provider: args.provider, budget, egressApprovedBy: args.egressApprovedBy, contents: `${documents.length} documents` });

  const proposalId = newArtifactId('proposal', now());
  const dir = join(args.outputRoot, 'proposals', proposalId);
  await createExclusiveDir(dir);
  const request = { schemaVersion: PROPOSAL_REQUEST_SCHEMA, system: prompt.system, user: prompt.user, maxOutputTokens: budget.maxOutputTokens };
  await writeJsonExclusive(join(dir, 'request.json'), request);

  const { call, response } = await invokeProvider(args.provider, prompt, budget);

  const validation: ResponseValidation | ScenarioValidation =
    response === null
      ? kind === 'scenarios'
        ? { response: 'not_json', detail: 'no answer (provider error)', scenarios: [], notes: null }
        : { response: 'not_json', detail: 'no answer (provider error)', proposals: [], uncovered: [], notes: null }
      : kind === 'scenarios'
        ? validateScenarioResponse({ text: response.text, domain, spec: spec.pack, reservedIds: reserved, documents })
        : validateResponse({ text: response.text, domain, existingRuleIds: new Set(spec.pack.rules.map((r) => r.id)), documents });
  if (response !== null) await writeFileExclusive(join(dir, 'response.txt'), response.text);

  const code = await engineCodeIdentity(args.root);
  const record = proposalRecordSchema.parse({
    schemaVersion: PROPOSAL_SCHEMA,
    proposalId,
    createdAt: now().toISOString(),
    label: 'model output: untrusted draft proposals, not rules, not approvals, not verdicts',
    kind,
    engine: { name: 'banrye', version: engineVersion(args.root), codeHash: code.codeHash, codeRoot: code.codeRoot },
    provider: providerRecord(args.providerRef, descriptor, egressApprovedBy),
    budget,
    spec: { path: recordedPath(args.root, args.specPath), id: spec.pack.id, version: spec.pack.version, hash: spec.hash },
    domain: { id: domain.id, contractVersion: domain.contractVersion },
    documents: documents.map((d) => ({ path: d.path, sha256: d.sha256, bytes: bytes.get(d.path) ?? 0 })),
    request: { file: 'request.json', sha256: canonicalHash(request), promptVersion: prompt.promptVersion, nonce: prompt.nonce, chars, neutralisedDelimiters: prompt.neutralised, worstCaseCostUsd },
    call,
    usage: response?.usage ?? null,
    costUsd: response ? costUsd(descriptor.pricing, response.usage) : null,
    response: response ? { file: 'response.txt', sha256: `sha256:${sha256Hex(response.text)}`, chars: response.text.length } : null,
    validation,
    summary: summarise(validation),
  });
  await writeJsonExclusive(join(dir, 'proposal.json'), record);
  const exitCode = call.status === 'completed' && validation.response === 'parsed' ? 0 : 1;
  return { proposalDir: dir, record, validation, exitCode };
}
