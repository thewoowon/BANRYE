import { join } from 'node:path';
import { z } from 'zod';
import { canonicalHash, sha256Hex } from '../core/canonical-json.js';
import { ConfigError } from '../core/errors.js';
import type { AnyDomainPack } from '../domains/domain-pack.js';
import { engineIdentitySchema } from '../evidence/schemas.js';
import { createExclusiveDir, newArtifactId, writeFileExclusive, writeJsonExclusive } from '../evidence/store.js';
import { costUsd, type ModelProvider } from '../assist/provider.js';
import { buildExplanationPrompt, validateExplanationResponse, type ExplanationValidation } from '../assist/explanations.js';
import { engineCodeIdentity, engineVersion, recordedPath } from './environment.js';
import { readFindingArtifact } from './finding-file.js';
import { gateRequest, invokeProvider, providerRecord, proposalRecordSchema, validateAssistBudget, type AssistBudget } from './propose.js';

/**
 * `banrye explain` (ADR-0023): one bounded request asking a model to explain a stored finding, recorded under
 * <out>/explanations/<id>/. It reads the finding and writes nothing else: the run, its verdict and the finding
 * are unchanged. The verdict shown is the oracle's, copied from the finding.
 */
export const EXPLANATION_SCHEMA = 'banrye.explanation/v1';
export const EXPLANATION_REQUEST_SCHEMA = 'banrye.explanation-request/v1';
export const EXPLANATION_LABEL = 'model output: untrusted explanation, not a verdict; claims checked against recorded evidence, hypotheses unverified';

const hash = z.string().regex(/^sha256:[0-9a-f]{64}$/);
const base = proposalRecordSchema.shape;

export const explanationRecordSchema = z.strictObject({
  schemaVersion: z.literal(EXPLANATION_SCHEMA),
  explanationId: z.string(),
  createdAt: z.string(),
  label: z.literal(EXPLANATION_LABEL),
  engine: engineIdentitySchema,
  provider: base.provider,
  budget: base.budget,
  finding: z.strictObject({
    path: z.string(),
    hash,
    integrity: z.enum(['verified_against_manifest', 'mismatch', 'manifest_unavailable']),
    findingId: z.string(),
    runId: z.string(),
    target: z.string(),
  }),
  /** The authority: the oracle's verdict as recorded in the finding. */
  verdict: z.strictObject({ ruleId: z.string(), oracleId: z.string(), violationStepIndex: z.number().int(), message: z.string() }),
  request: z.strictObject({
    file: z.literal('request.json'),
    sha256: hash,
    promptVersion: z.string(),
    nonce: z.string(),
    chars: z.number().int(),
    neutralisedDelimiters: z.number().int(),
    worstCaseCostUsd: z.number(),
  }),
  call: base.call,
  usage: base.usage,
  costUsd: base.costUsd,
  response: base.response,
  validation: z.unknown(),
  summary: z.strictObject({ claimsChecked: z.number().int(), claimsRejected: z.number().int(), hypothesesUnverified: z.number().int(), hypothesesRejected: z.number().int() }),
});
export type ExplanationRecord = z.infer<typeof explanationRecordSchema>;

export interface ExplainOutcome {
  readonly explanationDir: string;
  readonly record: ExplanationRecord;
  readonly validation: ExplanationValidation;
  /** 0 answer parsed (claims checked or rejected are results); 1 provider error or unusable answer. */
  readonly exitCode: 0 | 1;
}

export async function explainFinding(args: {
  root: string;
  findingPath: string;
  provider: ModelProvider;
  providerRef: string;
  domains: ReadonlyMap<string, AnyDomainPack>;
  outputRoot: string;
  budget: AssistBudget;
  egressApprovedBy?: string;
  now?: () => Date;
}): Promise<ExplainOutcome> {
  const now = args.now ?? (() => new Date());
  const budget = validateAssistBudget(args.budget);
  const artifact = await readFindingArtifact(args.findingPath);
  if (artifact.integrity === 'mismatch') {
    throw new ConfigError(`finding ${artifact.path} does not match the hash recorded in its run manifest; it will not be explained (run banrye audit)`);
  }
  const { finding } = artifact;
  const domain = args.domains.get(finding.domain.id) ?? null;
  const prompt = buildExplanationPrompt({ finding, findingHash: artifact.hash, domain });
  const { descriptor } = args.provider;
  const { chars, worstCaseCostUsd, egressApprovedBy } = gateRequest({
    prompt,
    provider: args.provider,
    budget,
    egressApprovedBy: args.egressApprovedBy,
    contents: `finding ${finding.findingId} with ${finding.minimized.steps.length} recorded steps`,
  });

  const explanationId = newArtifactId('explanation', now());
  const dir = join(args.outputRoot, 'explanations', explanationId);
  await createExclusiveDir(dir);
  const request = { schemaVersion: EXPLANATION_REQUEST_SCHEMA, system: prompt.system, user: prompt.user, maxOutputTokens: budget.maxOutputTokens };
  await writeJsonExclusive(join(dir, 'request.json'), request);

  const { call, response } = await invokeProvider(args.provider, prompt, budget);
  const validation: ExplanationValidation =
    response === null
      ? { response: 'not_json', detail: 'no answer (provider error)', summary: null, claims: [], hypotheses: [], suggestedChecks: [] }
      : validateExplanationResponse({ text: response.text, finding });
  if (response !== null) await writeFileExclusive(join(dir, 'response.txt'), response.text);

  const code = await engineCodeIdentity(args.root);
  const record = explanationRecordSchema.parse({
    schemaVersion: EXPLANATION_SCHEMA,
    explanationId,
    createdAt: now().toISOString(),
    label: EXPLANATION_LABEL,
    engine: { name: 'banrye', version: engineVersion(args.root), codeHash: code.codeHash, codeRoot: code.codeRoot },
    provider: providerRecord(args.providerRef, descriptor, egressApprovedBy),
    budget,
    finding: {
      path: recordedPath(args.root, artifact.path),
      hash: artifact.hash,
      integrity: artifact.integrity,
      findingId: finding.findingId,
      runId: finding.runId,
      target: finding.target.ref,
    },
    verdict: { ruleId: finding.rule.id, oracleId: finding.rule.oracleId, violationStepIndex: finding.minimized.violationStepIndex, message: finding.minimized.verdict.message },
    request: { file: 'request.json', sha256: canonicalHash(request), promptVersion: prompt.promptVersion, nonce: prompt.nonce, chars, neutralisedDelimiters: prompt.neutralised, worstCaseCostUsd },
    call,
    usage: response?.usage ?? null,
    costUsd: response ? costUsd(descriptor.pricing, response.usage) : null,
    response: response ? { file: 'response.txt', sha256: `sha256:${sha256Hex(response.text)}`, chars: response.text.length } : null,
    validation,
    summary: {
      claimsChecked: validation.claims.filter((c) => c.status === 'checked').length,
      claimsRejected: validation.claims.filter((c) => c.status === 'rejected').length,
      hypothesesUnverified: validation.hypotheses.filter((h) => h.status === 'unverified').length,
      hypothesesRejected: validation.hypotheses.filter((h) => h.status === 'rejected').length,
    },
  });
  await writeJsonExclusive(join(dir, 'explanation.json'), record);
  const exitCode = call.status === 'completed' && validation.response === 'parsed' ? 0 : 1;
  return { explanationDir: dir, record, validation, exitCode };
}
