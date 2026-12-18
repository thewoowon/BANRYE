import { afterEach, describe, expect, it } from 'vitest';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { DOMAINS } from '../../src/application/domains.js';
import { findPackageRoot } from '../../src/application/environment.js';
import { DEFAULT_ASSIST_BUDGET, proposeRules, proposalRecordSchema, resolveProvider } from '../../src/application/propose.js';
import { createAnthropicProvider, parseAnthropicSpec } from '../../src/providers/anthropic.js';
import { ConfigError } from '../../src/core/errors.js';
import { tempOut } from '../helpers/fixtures.js';

// ADR-0028. Everything here runs against a local stand-in for the Messages API on 127.0.0.1: no network, no key.
const ROOT = findPackageRoot();
const BASE = join(ROOT, 'examples/assist/base.spec.json');
const POLICY = join(ROOT, 'examples/assist/points-policy.md');
const KEY = 'sk-ant-test-0000-must-never-be-recorded';

interface Seen { path: string; headers: IncomingMessage['headers']; body: Record<string, unknown> }
type Reply = (res: ServerResponse) => void;

let server: Server | null = null;
afterEach(async () => {
  if (server) await new Promise<void>((r) => server!.close(() => r()));
  server = null;
});

async function standIn(replies: Reply[]): Promise<{ url: string; seen: Seen[] }> {
  const seen: Seen[] = [];
  server = createServer((req, res) => {
    let raw = '';
    req.on('data', (c: Buffer) => (raw += c.toString('utf8')));
    req.on('end', () => {
      seen.push({ path: req.url ?? '', headers: req.headers, body: JSON.parse(raw || '{}') as Record<string, unknown> });
      const reply = replies[Math.min(seen.length - 1, replies.length - 1)]!;
      reply(res);
    });
  });
  await new Promise<void>((r) => server!.listen(0, '127.0.0.1', () => r()));
  return { url: `http://127.0.0.1:${(server!.address() as AddressInfo).port}`, seen };
}

function sse(opts: { text: string; model?: string; stop?: string; category?: string | null; input?: number; output?: number; thinking?: boolean }): Reply {
  return (res) => {
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    const ev = (name: string, data: unknown) => res.write(`event: ${name}\ndata: ${JSON.stringify(data)}\n\n`);
    ev('message_start', { type: 'message_start', message: { id: 'msg_1', type: 'message', role: 'assistant', model: opts.model ?? 'claude-opus-5-5', content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: opts.input ?? 1200, output_tokens: 1 } } });
    let i = 0;
    if (opts.thinking) {
      ev('content_block_start', { type: 'content_block_start', index: i, content_block: { type: 'thinking', thinking: '', signature: '' } });
      ev('content_block_delta', { type: 'content_block_delta', index: i, delta: { type: 'signature_delta', signature: 'sig' } });
      ev('content_block_stop', { type: 'content_block_stop', index: i });
      i++;
    }
    ev('content_block_start', { type: 'content_block_start', index: i, content_block: { type: 'text', text: '' } });
    for (const part of [opts.text.slice(0, 5), opts.text.slice(5)]) ev('content_block_delta', { type: 'content_block_delta', index: i, delta: { type: 'text_delta', text: part } });
    ev('content_block_stop', { type: 'content_block_stop', index: i });
    const stopDetails = opts.stop === 'refusal' ? { type: 'refusal', category: opts.category ?? null, explanation: null } : null;
    ev('message_delta', { type: 'message_delta', delta: { stop_reason: opts.stop ?? 'end_turn', stop_sequence: null, stop_details: stopDetails }, usage: { output_tokens: opts.output ?? 300 } });
    ev('message_stop', { type: 'message_stop' });
    res.end();
  };
}

const status = (code: number, type: string): Reply => (res) => {
  res.writeHead(code, { 'content-type': 'application/json' });
  res.end(JSON.stringify({ type: 'error', error: { type, message: `stand-in ${type}` } }));
};

const request = { system: 'SYSTEM TEXT', user: 'USER TEXT', maxOutputTokens: 4000 };

describe('anthropic provider (ADR-0028)', () => {
  it('parses <model>[@<effort>] and refuses models without a known price', () => {
    expect(parseAnthropicSpec('claude-opus-5-5')).toEqual({ model: 'claude-opus-5-5', effort: 'high' });
    expect(parseAnthropicSpec('claude-sonnet-5-5@low')).toEqual({ model: 'claude-sonnet-5-5', effort: 'low' });
    expect(() => parseAnthropicSpec('claude-opus-4-1')).toThrow(ConfigError);
    expect(() => parseAnthropicSpec('claude-opus-5-5@huge')).toThrow(ConfigError);
    expect(() => parseAnthropicSpec('claude-opus-5-5@high@x')).toThrow(ConfigError);
    const p = createAnthropicProvider('claude-opus-5-5@xhigh');
    expect(p.descriptor).toEqual({ kind: 'anthropic', model: 'claude-opus-5-5@xhigh', egress: 'network', pricing: { inputPerMTokUsd: 4, outputPerMTokUsd: 20 } });
  });

  it('sends one streaming request with the exact prompt, limit and effort, and returns text and reported usage', async () => {
    const api = await standIn([sse({ text: '{"proposals": []}', thinking: true, input: 1500, output: 420 })]);
    const p = createAnthropicProvider('claude-opus-5-5', { baseURL: api.url, apiKey: KEY });
    const r = await p.complete(request, new AbortController().signal);
    expect(r).toEqual({ text: '{"proposals": []}', usage: { inputTokens: 1500, outputTokens: 420, source: 'reported' } });
    expect(api.seen).toHaveLength(1);
    expect(api.seen[0]!.path).toBe('/v1/messages');
    expect(api.seen[0]!.body).toMatchObject({ model: 'claude-opus-5-5', max_tokens: 4000, system: 'SYSTEM TEXT', messages: [{ role: 'user', content: 'USER TEXT' }], output_config: { effort: 'high' }, stream: true });
    expect(api.seen[0]!.body).not.toHaveProperty('fallbacks');
    expect(api.seen[0]!.headers.authorization).toBe(`Bearer ${KEY}`);
  });

  it('records a refusal, a truncated answer and an answer from another model as notes, with usage', async () => {
    const api = await standIn([sse({ text: '', stop: 'refusal', category: 'cyber' }), sse({ text: '{"propos', stop: 'max_tokens' }), sse({ text: '{}', model: 'claude-opus-5' })]);
    const p = createAnthropicProvider('claude-opus-5-5', { baseURL: api.url, apiKey: KEY });
    const s = new AbortController().signal;
    expect(await p.complete(request, s)).toMatchObject({ text: '', note: 'stop_reason refusal (category cyber)', usage: { source: 'reported' } });
    expect(await p.complete(request, s)).toMatchObject({ text: '{"propos', note: 'stop_reason max_tokens' });
    expect(await p.complete(request, s)).toMatchObject({ note: 'answered by claude-opus-5' });
  });

  it('does not retry: an overloaded or rate-limited API is one failed request', async () => {
    for (const [code, type] of [[529, 'overloaded_error'], [429, 'rate_limit_error'], [500, 'api_error']] as const) {
      const api = await standIn([status(code, type), sse({ text: '{}' })]);
      const p = createAnthropicProvider('claude-opus-5-5', { baseURL: api.url, apiKey: KEY });
      await expect(p.complete(request, new AbortController().signal)).rejects.toThrow(new RegExp(`API error ${code}`));
      expect(api.seen).toHaveLength(1);
      await new Promise<void>((r) => server!.close(() => r()));
      server = null;
    }
  });

  it('an authentication failure does not echo the key; an abort stops the call', async () => {
    const api = await standIn([status(401, 'authentication_error')]);
    const p = createAnthropicProvider('claude-opus-5-5', { baseURL: api.url, apiKey: KEY });
    const error = await p.complete(request, new AbortController().signal).catch((e: unknown) => e as Error);
    expect(String(error)).toMatch(/API error 401/);
    expect(String(error)).not.toContain(KEY);
    const controller = new AbortController();
    controller.abort();
    await expect(p.complete(request, controller.signal)).rejects.toThrow(/aborted/);
  });

  it('propose: the cost gate and the egress approval refuse before anything is sent', async () => {
    const api = await standIn([sse({ text: '{}' })]);
    const provider = createAnthropicProvider('claude-opus-5-5', { baseURL: api.url, apiKey: KEY });
    const run = (budget: Partial<typeof DEFAULT_ASSIST_BUDGET>, egressApprovedBy?: string) =>
      proposeRules({ root: ROOT, specPath: BASE, documentPaths: [POLICY], provider, providerRef: 'anthropic:claude-opus-5-5@high', domains: DOMAINS, outputRoot: out, budget: { ...DEFAULT_ASSIST_BUDGET, ...budget }, ...(egressApprovedBy ? { egressApprovedBy } : {}) });
    const out = await tempOut();
    await expect(run({})).rejects.toThrow(/worst-case cost .* exceeds --max-cost-usd 0; nothing was sent/);
    await expect(run({ maxCostUsd: 1 })).rejects.toThrow(/--egress-approved-by <name> is required; nothing was sent/);
    expect(api.seen).toHaveLength(0);
  });

  it('propose: a completed call records the provider, reported usage, computed cost and note, and never the key', async () => {
    const answer = JSON.stringify({ proposals: [], uncovered: [], notes: 'nothing to add' });
    const api = await standIn([sse({ text: answer, input: 2000, output: 500, stop: 'max_tokens', model: 'claude-sonnet-5-5' })]);
    const provider = createAnthropicProvider('claude-sonnet-5-5@medium', { baseURL: api.url, apiKey: KEY });
    const out = await tempOut();
    const r = await proposeRules({ root: ROOT, specPath: BASE, documentPaths: [POLICY], provider, providerRef: 'anthropic:claude-sonnet-5-5@medium', domains: DOMAINS, outputRoot: out, budget: { ...DEFAULT_ASSIST_BUDGET, maxCostUsd: 1 }, egressApprovedBy: 'Test owner' });
    const record = proposalRecordSchema.parse(JSON.parse(await readFile(join(r.proposalDir, 'proposal.json'), 'utf8')));
    expect(record.provider).toEqual({ ref: 'anthropic:claude-sonnet-5-5@medium', kind: 'anthropic', model: 'claude-sonnet-5-5@medium', egress: 'network', egressApprovedBy: 'Test owner', pricing: { inputPerMTokUsd: 2, outputPerMTokUsd: 10 } });
    expect(record.call).toMatchObject({ status: 'completed', detail: 'stop_reason max_tokens' });
    expect(record.usage).toEqual({ inputTokens: 2000, outputTokens: 500, source: 'reported' });
    expect(record.costUsd).toBeCloseTo((2000 * 2 + 500 * 10) / 1_000_000, 12);
    for (const f of await readdir(r.proposalDir)) expect(await readFile(join(r.proposalDir, f), 'utf8')).not.toContain(KEY);
  });

  it('propose: a failed call records no usage and an unknown cost (null), not zero', async () => {
    const api = await standIn([status(529, 'overloaded_error')]);
    const provider = createAnthropicProvider('claude-opus-5-5', { baseURL: api.url, apiKey: KEY });
    const r = await proposeRules({ root: ROOT, specPath: BASE, documentPaths: [POLICY], provider, providerRef: 'anthropic:claude-opus-5-5@high', domains: DOMAINS, outputRoot: await tempOut(), budget: { ...DEFAULT_ASSIST_BUDGET, maxCostUsd: 1 }, egressApprovedBy: 'Test owner' });
    expect(r.exitCode).toBe(1);
    expect(r.record.call.status).toBe('provider_error');
    expect(r.record.usage).toBeNull();
    expect(r.record.costUsd).toBeNull();
  });

  it('resolveProvider: anthropic refs are recorded with the effort; unknown providers are refused', async () => {
    expect((await resolveProvider('anthropic:claude-opus-5-5', ROOT, ROOT)).recordedRef).toBe('anthropic:claude-opus-5-5@high');
    await expect(resolveProvider('anthropic:any-model', ROOT, ROOT)).rejects.toThrow(/unknown Anthropic model/);
    await expect(resolveProvider('openai:gpt', ROOT, ROOT)).rejects.toThrow(/unknown model provider/);
  });
});
