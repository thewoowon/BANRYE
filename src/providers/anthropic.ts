import Anthropic from '@anthropic-ai/sdk';
import { ConfigError } from '../core/errors.js';
import type { ModelProvider, ModelRequest, ModelResponse, ProviderDescriptor } from '../assist/provider.js';

/**
 * Network model provider for Anthropic's Messages API (ADR-0028). It is the only module that may import a model
 * SDK, and only `application/propose.ts` reaches it. It follows the provider contract of ADR-0020: one request,
 * one text answer, which the engine validates as untrusted data.
 *
 * - Credentials are resolved by the SDK itself (an `ANTHROPIC_API_KEY` or an `ant auth login` profile). This
 *   module never reads the environment and never receives, logs or records a key.
 * - The SDK's automatic retries are off: a retry would spend money outside the worst-case cost gate.
 * - Server-side model fallbacks are not requested: every recorded answer must come from the model the record
 *   names. A refusal is recorded as such.
 */

/** List prices in USD per million tokens (Anthropic first-party API, 2026-11-03). Costs in records are computed from these, not read from a bill. */
export const ANTHROPIC_PRICING: Readonly<Record<string, ProviderDescriptor['pricing']>> = {
  'claude-opus-5-5': { inputPerMTokUsd: 4, outputPerMTokUsd: 20 },
  'claude-sonnet-5-5': { inputPerMTokUsd: 2, outputPerMTokUsd: 10 },
  'claude-fable-5-2': { inputPerMTokUsd: 8, outputPerMTokUsd: 40 },
};
export const ANTHROPIC_PRICING_DATE = '2026-11-03';

const EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max'] as const;
type Effort = (typeof EFFORTS)[number];
export const DEFAULT_EFFORT: Effort = 'high';

/** `<model>[@<effort>]`, e.g. `claude-opus-5-5` or `claude-opus-5-5@xhigh`. */
export function parseAnthropicSpec(spec: string): { model: string; effort: Effort } {
  const [model = '', effort = DEFAULT_EFFORT, ...rest] = spec.split('@');
  if (rest.length > 0 || !(model in ANTHROPIC_PRICING)) {
    throw new ConfigError(
      `unknown Anthropic model ${JSON.stringify(spec)}: this build knows the prices of ${Object.keys(ANTHROPIC_PRICING).join(', ')} (ADR-0028); a model without a known price cannot pass the cost gate`,
    );
  }
  if (!(EFFORTS as readonly string[]).includes(effort)) throw new ConfigError(`unknown effort ${JSON.stringify(effort)} in ${JSON.stringify(spec)}: use one of ${EFFORTS.join(', ')}`);
  return { model, effort: effort as Effort };
}

export interface AnthropicProviderOptions {
  /** Tests only: a local stand-in for the API. */
  readonly baseURL?: string;
  /** Tests only: when absent, the SDK resolves credentials itself. */
  readonly apiKey?: string;
}

export function createAnthropicProvider(spec: string, options: AnthropicProviderOptions = {}): ModelProvider {
  const { model, effort } = parseAnthropicSpec(spec);
  const pricing = ANTHROPIC_PRICING[model] as ProviderDescriptor['pricing'];
  return {
    descriptor: { kind: 'anthropic', model: `${model}@${effort}`, egress: 'network', pricing },
    async complete(request: ModelRequest, signal: AbortSignal): Promise<ModelResponse> {
      let message: Anthropic.Message;
      try {
        // Built per call so that a missing credential fails the call (recorded), not the command's setup.
        const client = new Anthropic({ maxRetries: 0, ...(options.baseURL ? { baseURL: options.baseURL } : {}), ...(options.apiKey ? { apiKey: options.apiKey } : {}) });
        message = await client.messages
          .stream(
            {
              model,
              max_tokens: request.maxOutputTokens,
              system: request.system,
              messages: [{ role: 'user', content: request.user }],
              output_config: { effort },
            },
            { signal },
          )
          .finalMessage();
      } catch (error) {
        throw new Error(describeApiError(error));
      }
      const text = message.content.flatMap((block) => (block.type === 'text' ? [block.text] : [])).join('');
      const u = message.usage;
      const notes: string[] = [];
      if (message.stop_reason !== 'end_turn') {
        const category = message.stop_reason === 'refusal' && message.stop_details?.category ? ` (category ${message.stop_details.category})` : '';
        notes.push(`stop_reason ${message.stop_reason ?? 'none'}${category}`);
      }
      if (message.model !== model) notes.push(`answered by ${message.model}`);
      return {
        text,
        // Cache tokens are counted at the full input price (conservative; this provider requests no caching).
        usage: { inputTokens: u.input_tokens + (u.cache_creation_input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0), outputTokens: u.output_tokens, source: 'reported' },
        ...(notes.length > 0 ? { note: notes.join('; ') } : {}),
      };
    },
  };
}

function describeApiError(error: unknown): string {
  if (error instanceof Anthropic.APIUserAbortError) return 'request aborted';
  if (error instanceof Anthropic.APIConnectionError) return `connection error: ${error.message}`;
  if (error instanceof Anthropic.APIError) return `API error ${error.status ?? ''} ${error.constructor.name}: ${error.message}`.replace(/\s+/g, ' ');
  if (error instanceof Error) return `${error.constructor.name}: ${error.message}`;
  return String(error);
}
