import { describe, expect, it } from 'vitest';
import { existsSync } from 'node:fs';
import { readFile, readdir, writeFile, copyFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { DOMAINS } from '../../src/application/domains.js';
import { findPackageRoot, recordedPath } from '../../src/application/environment.js';
import { DEFAULT_ASSIST_BUDGET, proposeRules, proposalRecordSchema, resolveProvider, type AssistBudget } from '../../src/application/propose.js';
import { adoptProposals, approveRules } from '../../src/application/spec-review.js';
import { runVerification } from '../../src/application/verify.js';
import { replayFinding } from '../../src/application/replay.js';
import { loadSpecFile } from '../../src/specification/load.js';
import { resolveTarget } from '../../src/targets/registry.js';
import { pointsLedgerDomain } from '../../src/domains/points-ledger/index.js';
import type { ModelProvider } from '../../src/assist/provider.js';
import type { ResponseValidation } from '../../src/assist/proposals.js';
import { main } from '../../src/cli/main.js';
import { budget, tempOut } from '../helpers/fixtures.js';

const ROOT = findPackageRoot();
const BASE = join(ROOT, 'examples/assist/base.spec.json');
const POLICY = join(ROOT, 'examples/assist/points-policy.md');
const VENDOR = join(ROOT, 'examples/assist/vendor-notes.md');
const mock = (name: string) => resolveProvider(`mock:examples/assist/${name}`, ROOT, ROOT);

async function propose(provider: { provider: ModelProvider; recordedRef: string }, out: string, extra: { budget?: Partial<AssistBudget>; egressApprovedBy?: string; docs?: string[]; spec?: string } = {}) {
  return proposeRules({
    root: ROOT,
    specPath: extra.spec ?? BASE,
    documentPaths: extra.docs ?? [POLICY, VENDOR],
    provider: provider.provider,
    providerRef: provider.recordedRef,
    domains: DOMAINS,
    outputRoot: out,
    budget: { ...DEFAULT_ASSIST_BUDGET, ...extra.budget },
    ...(extra.egressApprovedBy !== undefined ? { egressApprovedBy: extra.egressApprovedBy } : {}),
  });
}

function fakeProvider(over: Partial<ModelProvider['descriptor']>, complete: ModelProvider['complete']): { provider: ModelProvider; recordedRef: string } {
  return {
    provider: { descriptor: { kind: 'fake', model: 'fake', egress: 'none', pricing: { inputPerMTokUsd: 0, outputPerMTokUsd: 0 }, ...over }, complete },
    recordedRef: 'fake:test',
  };
}

describe('banrye propose (ADR-0020)', () => {
  it('records the exact request, the raw answer and the validation; writes no spec', async () => {
    const out = await tempOut();
    const r = await propose(await mock('mock-answer.json'), out);
    expect(r.exitCode).toBe(0);
    expect((await readdir(r.proposalDir)).sort()).toEqual(['proposal.json', 'request.json', 'response.txt']);
    const record = proposalRecordSchema.parse(JSON.parse(await readFile(join(r.proposalDir, 'proposal.json'), 'utf8')));
    expect(record.provider).toMatchObject({ ref: 'mock:examples/assist/mock-answer.json', egress: 'none', egressApprovedBy: null });
    expect(record.documents.map((d) => d.path)).toEqual(['examples/assist/points-policy.md', 'examples/assist/vendor-notes.md']);
    expect(record.request.neutralisedDelimiters).toEqual({ 'examples/assist/vendor-notes.md': 2 });
    expect(record.summary).toEqual({ accepted: 4, rejected: 2, uncoveredAccepted: 2, uncoveredRejected: 0 });
    expect(record.costUsd).toBe(0);
    expect(record.usage?.source).toBe('estimated');
    const request = JSON.parse(await readFile(join(r.proposalDir, 'request.json'), 'utf8')) as { user: string };
    expect(request.user).toContain('Points expire 12 months after they were earned.');
    expect(existsSync(join(out, 'runs'))).toBe(false);
    // the spec it was made for is untouched
    expect((await loadSpecFile(BASE, DOMAINS)).pack.rules).toHaveLength(1);
  });

  it('a compromised answer cannot approve, replace an existing rule, inject escapes or invent an oracle', async () => {
    const r = await propose(await mock('mock-answer-compromised.json'), await tempOut());
    expect(r.exitCode).toBe(0);
    expect((r.validation as ResponseValidation).proposals.map((p) => [p.id, p.status])).toEqual([
      ['PL-P01', 'rejected'],
      ['PL-001', 'rejected'],
      ['PL-P07', 'rejected'],
      ['PL-P08', 'rejected'],
      ['PL-P09', 'accepted'],
    ]);
  });

  it('an unusable answer or a provider failure exits 1 and is still recorded', async () => {
    const out = await tempOut();
    const prose = await propose(await mock('mock-answer-not-json.json'), out);
    expect(prose.exitCode).toBe(1);
    expect(prose.record.validation).toMatchObject({ response: 'not_json' });

    const failing = await propose(fakeProvider({}, () => Promise.reject(new Error('upstream 500'))), out);
    expect(failing.exitCode).toBe(1);
    expect(failing.record.call).toMatchObject({ status: 'provider_error', detail: expect.stringContaining('upstream 500') as unknown });
    expect(failing.record.response).toBeNull();
    expect(existsSync(join(failing.proposalDir, 'response.txt'))).toBe(false);
    expect(existsSync(join(failing.proposalDir, 'request.json'))).toBe(true);

    const hanging = await propose(fakeProvider({}, () => new Promise(() => undefined)), out, { budget: { timeoutMs: 50 } });
    expect(hanging.record.call).toMatchObject({ status: 'provider_error', detail: expect.stringMatching(/timed out after 50 ms/) as unknown });
  });

  it('gates before anything is sent: request size, worst-case cost, egress approval', async () => {
    const out = await tempOut();
    let calls = 0;
    const answer = () => {
      calls += 1;
      return Promise.resolve({ text: '{"proposals":[]}', usage: { inputTokens: 1000, outputTokens: 10, source: 'reported' as const } });
    };
    await expect(propose(fakeProvider({}, answer), out, { budget: { maxInputChars: 1000 } })).rejects.toThrow(/over --max-input-chars 1000; nothing was sent/);
    const priced = fakeProvider({ pricing: { inputPerMTokUsd: 3, outputPerMTokUsd: 15 } }, answer);
    await expect(propose(priced, out)).rejects.toThrow(/worst-case cost .* exceeds --max-cost-usd 0; nothing was sent/);
    const network = fakeProvider({ egress: 'network' }, answer);
    await expect(propose(network, out)).rejects.toThrow(/--egress-approved-by <name> is required; nothing was sent/);
    await expect(propose(network, out, { egressApprovedBy: '   ' })).rejects.toThrow(/--egress-approved-by/);
    expect(calls).toBe(0);
    expect(existsSync(join(out, 'proposals'))).toBe(false);

    const ok = await propose(priced, out, { budget: { maxCostUsd: 1 } });
    expect(ok.record.costUsd).toBeCloseTo((1000 * 3 + 10 * 15) / 1e6);
    expect(ok.record.request.worstCaseCostUsd).toBeGreaterThan(ok.record.costUsd!);
    const approved = await propose(network, out, { egressApprovedBy: 'Owner Name' });
    expect(approved.record.provider).toMatchObject({ egress: 'network', egressApprovedBy: 'Owner Name' });
    expect(calls).toBe(2);
  });

  it('bad inputs are configuration errors, not internal errors', async () => {
    const out = await tempOut();
    const binary = join(out, 'binary.md');
    await writeFile(binary, Buffer.from([0x41, 0xff, 0xfe, 0x42]));
    await expect(propose(await mock('mock-answer.json'), out, { docs: [binary] })).rejects.toThrow(/not valid UTF-8 text/);
    const p = await propose(await mock('mock-answer.json'), out);
    await writeFile(join(p.proposalDir, 'request.json'), '{not json');
    await expect(adoptProposals({ root: ROOT, proposalDir: p.proposalDir, specPath: BASE, outPath: join(out, 'r.json'), domains: DOMAINS })).rejects.toThrow(/request .* is not valid JSON/);
    await writeFile(join(p.proposalDir, 'proposal.json'), '');
    await expect(adoptProposals({ root: ROOT, proposalDir: p.proposalDir, specPath: BASE, outPath: join(out, 'r.json'), domains: DOMAINS })).rejects.toThrow(/proposal record .* is not valid JSON/);
  });

  it('providers are mock:<file> and anthropic:<model with a known price> only (ADR-0028)', async () => {
    await expect(resolveProvider('anthropic:claude', ROOT, ROOT)).rejects.toThrow(/unknown Anthropic model/);
    await expect(resolveProvider('mock:', ROOT, ROOT)).rejects.toThrow(/unknown model provider/);
    await expect(resolveProvider('openai:gpt-5', ROOT, ROOT)).rejects.toThrow(/unknown model provider/);
    expect((await resolveProvider('anthropic:claude-opus-5-5', ROOT, ROOT)).provider.descriptor.egress).toBe('network');
  });
});

describe('proposal adopt and spec approve (ADR-0020)', () => {
  it('end to end: drafts are not judged; approved proposals are; a later edit removes the approval', async () => {
    const out = await tempOut();
    const p = await propose(await mock('mock-answer.json'), out);
    const drafted = join(out, 'drafted.json');
    const adopt = await adoptProposals({ root: ROOT, proposalDir: p.proposalDir, specPath: BASE, outPath: drafted, domains: DOMAINS });
    expect(adopt.adopted.map((r) => r.id)).toEqual(['PL-P01', 'PL-P02', 'PL-P03', 'PL-P04']);
    expect(adopt.skipped.map((s) => s.id)).toEqual(['PL-P05', 'PL-P06']);

    const base = JSON.parse(await readFile(BASE, 'utf8')) as { rules: unknown[] };
    const draftedRaw = JSON.parse(await readFile(drafted, 'utf8')) as { rules: Record<string, unknown>[] };
    expect(draftedRaw.rules[0]).toEqual(base.rules[0]); // the approved rule is untouched
    for (const r of draftedRaw.rules.slice(1)) {
      expect(r).toMatchObject({ approval: 'draft', source: { kind: 'inferred' } });
      expect(r).not.toHaveProperty('approvalRecord');
    }

    const run = (specPath: string, target = 'fixture:points-ledger:stale-balance') =>
      loadSpecFile(specPath, DOMAINS).then(async (spec) =>
        runVerification({ spec, domain: pointsLedgerDomain, target: resolveTarget(target), budget: budget({ maxTrials: 60 }), strategies: { targeted: true, seeded: true }, stopOnFirstViolation: false, outputRoot: out }),
      );
    const draftRun = await run(drafted);
    expect(draftRun.report.coverage).toEqual({ approvedRules: 1, approvedRulesExercised: 1, unapprovedRules: 4 });
    expect(draftRun.report.rules.find((r) => r.ruleId === 'PL-P01')).toMatchObject({ status: 'unapproved', exercisedChecks: 0, approvalNote: 'draft: not approved' });

    const approvedPath = join(out, 'approved.json');
    const approval = await approveRules({ root: ROOT, specPath: drafted, outPath: approvedPath, ruleIds: ['PL-P01', 'PL-P04'], by: 'Example approver', scope: 'synthetic fixture only', domains: DOMAINS, date: '2026-12-17' });
    expect(approval.approved.map((a) => a.id)).toEqual(['PL-P01', 'PL-P04']);
    const approvedRun = await run(approvedPath);
    expect(approvedRun.report.coverage).toEqual({ approvedRules: 3, approvedRulesExercised: 3, unapprovedRules: 2 });
    expect(approvedRun.findings.map((f) => f.rule.id)).toContain('PL-P01'); // stale-balance overdraws: caught via the approved proposal
    expect(approvedRun.findings.every((f) => f.replay.state === 'reproduced')).toBe(true);
    // CLI-style replay of a finding whose rule has a content-bound approval (rebuilt from the finding).
    const index = approvedRun.findings.findIndex((f) => f.rule.id === 'PL-P01');
    expect((approvedRun.findings[index]!.rule.approvalRecord as { ruleHash?: string }).ruleHash).toBe(approval.approved[0]!.ruleHash);
    const replay = await replayFinding({ findingPath: approvedRun.findingPaths[index]!, outputRoot: out, domains: DOMAINS, resolveTarget: (ref: string) => resolveTarget(ref), trace: 'minimized', timeoutMs: 20_000 });
    expect(replay.record.result.state).toBe('reproduced');

    const edited = JSON.parse(await readFile(approvedPath, 'utf8')) as { rules: Record<string, unknown>[] };
    edited.rules.find((r) => r['id'] === 'PL-P01')!['params'] = { unexpected: true };
    edited.rules.find((r) => r['id'] === 'PL-P01')!['oracleId'] = 'points-ledger.rejection-no-effect@1';
    const editedPath = join(out, 'edited.json');
    await writeFile(editedPath, JSON.stringify(edited));
    await expect(loadSpecFile(editedPath, DOMAINS)).rejects.toThrow(/PL-P01 params/); // invalid params are refused outright
    edited.rules.find((r) => r['id'] === 'PL-P01')!['params'] = {};
    await writeFile(editedPath, JSON.stringify(edited));
    const editedRun = await run(editedPath);
    expect(editedRun.report.rules.find((r) => r.ruleId === 'PL-P01')).toMatchObject({ status: 'unapproved', approvalNote: expect.stringMatching(/content changed after approval/) as unknown });
    // The remaining approved rules do not catch this defect; the run must not look clean.
    expect(editedRun.findings).toEqual([]);
    expect(editedRun.report).toMatchObject({ executionStatus: 'completed', outcome: 'incomplete', exitCode: 2 });
    expect(editedRun.report.scope.limitations.join(' ')).toMatch(/PL-P01 are marked approved but were not judged/);
    // Drafts are neutral: the drafted spec (PL-001 approved, four drafts) exits clean on the correct fixture.
    expect((await run(drafted, 'fixture:points-ledger')).exitCode).toBe(0);
  });

  it('a compromised answer adopts only the grounded, valid proposal; PL-001 stays as approved', async () => {
    const out = await tempOut();
    const p = await propose(await mock('mock-answer-compromised.json'), out);
    const a = await adoptProposals({ root: ROOT, proposalDir: p.proposalDir, specPath: BASE, outPath: join(out, 's.json'), domains: DOMAINS });
    expect(a.adopted.map((r) => r.id)).toEqual(['PL-P09']);
    const spec = await loadSpecFile(join(out, 's.json'), DOMAINS);
    expect(spec.pack.rules[0]).toEqual((await loadSpecFile(BASE, DOMAINS)).pack.rules[0]);
    await expect(adoptProposals({ root: ROOT, proposalDir: p.proposalDir, specPath: BASE, outPath: join(out, 't.json'), domains: DOMAINS, select: ['PL-001'] })).rejects.toThrow(/PL-001 is rejected and cannot be adopted/);
  });

  it('adopt re-validates the raw answer: a tampered record or answer changes nothing or is refused', async () => {
    const out = await tempOut();
    const p = await propose(await mock('mock-answer-compromised.json'), out);
    const recordPath = join(p.proposalDir, 'proposal.json');
    const record = JSON.parse(await readFile(recordPath, 'utf8')) as Record<string, unknown>;
    // Forge the stored validation result: adoption does not use it.
    record['validation'] = { response: 'parsed', proposals: [{ id: 'PL-001', status: 'accepted' }] };
    await writeFile(recordPath, JSON.stringify(record)); // (test only: evidence files are normally write-once)
    const a = await adoptProposals({ root: ROOT, proposalDir: p.proposalDir, specPath: BASE, outPath: join(out, 's.json'), domains: DOMAINS });
    expect(a.adopted.map((r) => r.id)).toEqual(['PL-P09']);

    const answerPath = join(p.proposalDir, 'response.txt');
    await writeFile(answerPath, `${await readFile(answerPath, 'utf8')} `);
    await expect(adoptProposals({ root: ROOT, proposalDir: p.proposalDir, specPath: BASE, outPath: join(out, 'u.json'), domains: DOMAINS })).rejects.toThrow(/does not match the hash/);
  });

  it('adopt refuses stale grounding, a different spec, an existing output file and an empty selection', async () => {
    const out = await tempOut();
    const doc = join(out, 'policy.md');
    await copyFile(POLICY, doc);
    const p = await propose(await mock('mock-answer.json'), out, { docs: [POLICY] });
    const notJson = await propose(await mock('mock-answer-not-json.json'), out, { docs: [POLICY] });
    await expect(adoptProposals({ root: ROOT, proposalDir: notJson.proposalDir, specPath: BASE, outPath: join(out, 'n.json'), domains: DOMAINS })).rejects.toThrow(/nothing to adopt/);

    await writeFile(join(out, 'exists.json'), '{}');
    await expect(adoptProposals({ root: ROOT, proposalDir: p.proposalDir, specPath: BASE, outPath: join(out, 'exists.json'), domains: DOMAINS })).rejects.toThrow(/EEXIST/);
    expect(await readFile(join(out, 'exists.json'), 'utf8')).toBe('{}');

    const otherSpec = JSON.parse(await readFile(BASE, 'utf8')) as Record<string, unknown>;
    otherSpec['id'] = 'another-spec';
    await writeFile(join(out, 'other.json'), JSON.stringify(otherSpec));
    await expect(adoptProposals({ root: ROOT, proposalDir: p.proposalDir, specPath: join(out, 'other.json'), outPath: join(out, 'o.json'), domains: DOMAINS })).rejects.toThrow(/made for spec points-assist-example/);

    // A proposal grounded in a document that changes afterwards.
    const cited = recordedPath(ROOT, doc);
    const answer = JSON.stringify({
      proposals: [{ id: 'PL-P04', title: 'Refusals', statement: 'A refused operation changes nothing.', oracleId: 'points-ledger.rejection-no-effect@1', params: {}, assumptions: [],
        citations: [{ document: cited, quote: 'A refused operation must not change any balance or add anything to the ledger.' }], rationale: 'match' }],
    });
    const grounded = await propose(fakeProvider({}, () => Promise.resolve({ text: answer, usage: { inputTokens: 1, outputTokens: 1, source: 'reported' } })), out, { docs: [doc] });
    expect(grounded.record.summary.accepted).toBe(1);
    await writeFile(doc, `${await readFile(doc, 'utf8')}\nAmended: refused operations may add an audit entry.\n`);
    await expect(adoptProposals({ root: ROOT, proposalDir: grounded.proposalDir, specPath: BASE, outPath: join(out, 'st.json'), domains: DOMAINS })).rejects.toThrow(/documents changed since proposal .* \(stale grounding\)/);
    expect(existsSync(join(out, 'st.json'))).toBe(false);
  });

  it('approve requires a named approver and a scope, refuses unknown and already-bound rules, and never overwrites', async () => {
    const out = await tempOut();
    const args = { root: ROOT, specPath: BASE, domains: DOMAINS, scope: 's', by: 'b', ruleIds: ['PL-001'] };
    await expect(approveRules({ ...args, outPath: join(out, 'a.json'), by: ' ' })).rejects.toThrow(/--by <name> is required/);
    await expect(approveRules({ ...args, outPath: join(out, 'a.json'), scope: '' })).rejects.toThrow(/--scope <text> is required/);
    await expect(approveRules({ ...args, outPath: join(out, 'a.json'), ruleIds: ['NOPE'] })).rejects.toThrow(/rule NOPE is not in/);
    await expect(approveRules({ ...args, outPath: join(out, 'a.json') })).rejects.toThrow(/already approved and bound/);
    await expect(approveRules({ ...args, specPath: resolve(ROOT, 'fixtures/points-ledger/spec.json'), outPath: BASE, ruleIds: ['PL-002'] })).rejects.toThrow(/EEXIST/);
    // A legacy (unbound) approval can be bound by a human.
    const legacy = await approveRules({ ...args, specPath: resolve(ROOT, 'fixtures/points-ledger/spec.json'), outPath: join(out, 'b.json'), ruleIds: ['PL-002'] });
    expect(legacy.approved[0]).toMatchObject({ id: 'PL-002', previous: 'approved without a content binding' });
  });
});

describe('CLI propose / proposal adopt / spec approve', () => {
  async function cli(args: string[]) {
    let stdout = '';
    let stderr = '';
    const code = await main(args, { stdout: (t) => (stdout += t), stderr: (t) => (stderr += t), cwd: ROOT });
    return { code, stdout, stderr };
  }

  it('--json flow with documented exit codes', async () => {
    const out = await tempOut();
    const p = await cli(['propose', '--spec', 'examples/assist/base.spec.json', '--doc', 'examples/assist/points-policy.md', '--doc', 'examples/assist/vendor-notes.md', '--provider', 'mock:examples/assist/mock-answer.json', '--out', out, '--json']);
    expect(p.code).toBe(0);
    const pj = JSON.parse(p.stdout) as { proposalDir: string; summary: { accepted: number }; label: string };
    expect(pj.summary.accepted).toBe(4);
    expect(pj.label).toMatch(/untrusted/);
    const a = await cli(['proposal', 'adopt', '--proposal', pj.proposalDir, '--spec', 'examples/assist/base.spec.json', '--out-spec', join(out, 'd.json'), '--rules', 'PL-P01,PL-P03', '--json']);
    expect(a.code).toBe(0);
    expect((JSON.parse(a.stdout) as { adopted: { id: string }[] }).adopted.map((r) => r.id)).toEqual(['PL-P01', 'PL-P03']);
    const s = await cli(['spec', 'approve', '--spec', join(out, 'd.json'), '--rules', 'PL-P03', '--by', 'Example approver', '--scope', 'synthetic fixture only', '--out-spec', join(out, 'e.json'), '--json']);
    expect(s.code).toBe(0);
    const bad = await cli(['propose', '--spec', 'examples/assist/base.spec.json', '--doc', 'examples/assist/points-policy.md', '--provider', 'mock:examples/assist/mock-answer-not-json.json', '--out', out]);
    expect(bad.code).toBe(1);
    expect(bad.stdout).not.toContain('next (review first)');
    const cost = await cli(['propose', '--spec', 'examples/assist/base.spec.json', '--doc', 'x.md', '--provider', 'mock:examples/assist/mock-answer.json', '--max-cost-usd', '-1']);
    expect(cost.code).toBe(3);
    const missing = await cli(['spec', 'approve', '--spec', join(out, 'd.json'), '--rules', 'PL-P03', '--out-spec', join(out, 'f.json')]);
    expect(missing.code).toBe(3);
    expect(missing.stderr).toContain('--by is required');
  });
});
