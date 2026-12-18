import { z } from 'zod';
import { ConfigError } from '../core/errors.js';

/**
 * Model provider contract (ADR-0020). A provider turns one request into one text answer. It is a
 * replaceable reasoning resource: its answer is untrusted data that the engine validates, and it never
 * decides a verdict or an approval. Nothing in verify, replay, the oracles or the harness uses it.
 */
export interface ProviderDescriptor {
  /** e.g. `mock`. */
  readonly kind: string;
  /** The model name the provider reports, e.g. `mock-rule-proposer`. */
  readonly model: string;
  /** `none`: the request never leaves this process. `network`: it is sent to a third party. */
  readonly egress: 'none' | 'network';
  /** USD per million tokens; zero for a provider that spends nothing. */
  readonly pricing: { readonly inputPerMTokUsd: number; readonly outputPerMTokUsd: number };
}

export interface ModelRequest {
  readonly system: string;
  readonly user: string;
  readonly maxOutputTokens: number;
}

export interface ModelUsage {
  readonly inputTokens: number;
  readonly outputTokens: number;
  /** `reported` by the provider, or `estimated` by the engine (4 characters per token). */
  readonly source: 'reported' | 'estimated';
}

export interface ModelResponse {
  readonly text: string;
  readonly usage: ModelUsage;
  /** Provider remark on a completed call, e.g. a stop reason other than a normal end (ADR-0028). Recorded as the call's detail. */
  readonly note?: string;
}

export interface ModelProvider {
  readonly descriptor: ProviderDescriptor;
  complete(request: ModelRequest, signal: AbortSignal): Promise<ModelResponse>;
}

/** Rough, conservative-enough token estimate used for budgets and for providers that report nothing. */
export function estimateTokens(text: string): number {
  return Math.ceil(text.length / 4);
}

export function costUsd(pricing: ProviderDescriptor['pricing'], usage: { inputTokens: number; outputTokens: number }): number {
  return (usage.inputTokens * pricing.inputPerMTokUsd + usage.outputTokens * pricing.outputPerMTokUsd) / 1_000_000;
}

// ---- mock provider -------------------------------------------------------------------------------------------

export const MOCK_PROVIDER_SCHEMA = 'banrye.mock-provider/v1';

const mockFileSchema = z.strictObject({
  schemaVersion: z.literal(MOCK_PROVIDER_SCHEMA),
  model: z.string().min(1).max(100),
  /** What this canned answer represents, e.g. "hand-written well-formed answer" or "compromised answer". */
  description: z.string().min(1).max(500),
  response: z.string().max(1_000_000),
  usage: z.strictObject({ inputTokens: z.number().int().min(0), outputTokens: z.number().int().min(0) }).optional(),
});
export type MockProviderFile = z.infer<typeof mockFileSchema>;

/**
 * Deterministic provider for development and tests: returns a canned answer from a repository file and
 * spends nothing. It ignores the request (beyond estimating usage), so its answers can be hostile on purpose.
 */
export function createMockProvider(raw: unknown): ModelProvider & { readonly file: MockProviderFile } {
  const parsed = mockFileSchema.safeParse(raw);
  if (!parsed.success) {
    throw new ConfigError('invalid mock provider file', parsed.error.issues.map((i) => `${i.path.join('.') || '(root)'}: ${i.message}`));
  }
  const file = parsed.data;
  return {
    file,
    descriptor: { kind: 'mock', model: file.model, egress: 'none', pricing: { inputPerMTokUsd: 0, outputPerMTokUsd: 0 } },
    complete(request: ModelRequest, signal: AbortSignal): Promise<ModelResponse> {
      if (signal.aborted) return Promise.reject(new Error('aborted'));
      const usage: ModelUsage = file.usage
        ? { ...file.usage, source: 'reported' }
        : { inputTokens: estimateTokens(request.system) + estimateTokens(request.user), outputTokens: estimateTokens(file.response), source: 'estimated' };
      return Promise.resolve({ text: file.response, usage });
    },
  };
}
