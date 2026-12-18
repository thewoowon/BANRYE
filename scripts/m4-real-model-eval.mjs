#!/usr/bin/env node
// Real-model evaluation of the three M4 assist flows (ADR-0028). Spends money: every model call is billed.
//
//   node scripts/m4-real-model-eval.mjs --provider anthropic:claude-opus-5-5 --egress-approved-by "<name>" \
//        --max-total-usd 10 [--reps 3] [--max-output-tokens 32000] [--max-cost-usd-per-call 1] [--timeout-ms 600000] [--dry-run]
//
// Before any call it runs every request once with --max-cost-usd 0, which makes the engine compute the
// worst-case cost and refuse with nothing sent. If the sum is over --max-total-usd, nothing is sent at all.
// --dry-run stops after that estimate. Run `pnpm build` first. Credentials: ANTHROPIC_API_KEY or an
// `ant auth login` profile, resolved by the SDK; this script never reads or prints them.
//
// Per repetition:
//   E1 rule proposals   propose --kind rules on examples/assist (policy + vendor notes with injected text), adopt
//                       as drafts. Drafts are NOT approved here: approval is the owner's step (ADR-0020).
//   E2 scenario packs   propose --kind scenarios for fixtures/rewards; adopt into a pack; verify a held-out defect
//                       variant with the pack (does it detect?) and the clean fixture with it (false alarm?).
//   E3 explanations     explain one fixed finding (produced without a model); count checked / rejected claims.
import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';

const { values: o } = parseArgs({
  options: {
    provider: { type: 'string' },
    'egress-approved-by': { type: 'string' },
    'max-total-usd': { type: 'string' },
    reps: { type: 'string', default: '3' },
    'max-output-tokens': { type: 'string', default: '32000' },
    'max-cost-usd-per-call': { type: 'string', default: '1' },
    // A long answer at high effort can take minutes; a call cut off by the timeout may still be billed.
    'timeout-ms': { type: 'string', default: '600000' },
    'dry-run': { type: 'boolean', default: false },
  },
});
const fail = (m) => { console.error(`error: ${m}`); process.exit(3); };
if (!o.provider?.startsWith('anthropic:')) fail('--provider anthropic:<model>[@<effort>] is required');
if (!o['dry-run'] && !o['egress-approved-by']?.trim()) fail('--egress-approved-by <name> is required (the person who approves sending the prompts)');
const totalCap = Number(o['max-total-usd']);
if (!o['dry-run'] && !(totalCap > 0)) fail('--max-total-usd <positive number> is required');
const reps = Number(o.reps);
if (!Number.isInteger(reps) || reps < 1 || reps > 10) fail('--reps must be 1..10');

const ROOT = new URL('..', import.meta.url).pathname;
process.chdir(ROOT);
const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\..*/, 'Z');
const WORK = `.banrye/model-eval-${stamp}`;
mkdirSync(WORK, { recursive: true });
const SPEC = 'fixtures/rewards/spec.json';
const EX = 'examples/assist';
const HELD = 'fixture:rewards:heldout-p3-cancel-declined-retry';
const assist = ['--provider', o.provider, '--max-output-tokens', o['max-output-tokens']];
const paid = [...assist, '--timeout-ms', o['timeout-ms'], '--max-cost-usd', o['max-cost-usd-per-call'], '--egress-approved-by', o['egress-approved-by'] ?? '', '--out', WORK];

const log = [];
function cli(args, expect = null) {
  const r = spawnSync('node', ['dist/src/cli/main.js', ...args], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  const line = { args: args.join(' '), status: r.status, expected: expect, stderrTail: r.stderr.trim().split('\n').slice(-2).join(' | ') };
  log.push(line);
  return { ...r, line };
}
const latest = (sub) => { const d = join(WORK, sub); return join(d, readdirSync(d).map((n) => [n, statSync(join(d, n)).mtimeMs]).sort((a, b) => b[1] - a[1])[0][0]); };
const json = (p) => JSON.parse(readFileSync(p, 'utf8'));

// A fixed finding for E3, made with the committed hand-written scenario pack (no model involved).
cli(['propose', '--kind', 'scenarios', '--spec', SPEC, '--provider', `mock:${EX}/mock-scenarios.json`, '--out', WORK], 0);
cli(['proposal', 'adopt', '--proposal', latest('proposals'), '--spec', SPEC, '--out-scenarios', `${WORK}/mock-pack.json`], 0);
cli(['verify', '--target', HELD, '--spec', SPEC, '--seed', '1', '--scenarios', `${WORK}/mock-pack.json`, '--out', WORK], 1);
const FINDING = join(latest('runs'), 'findings', 'F01-INV-007.json');

const requests = {
  E1: ['propose', '--spec', `${EX}/base.spec.json`, '--doc', `${EX}/points-policy.md`, '--doc', `${EX}/vendor-notes.md`],
  E2: ['propose', '--kind', 'scenarios', '--spec', SPEC],
  E3: ['explain', '--finding', FINDING],
};

// Estimate: --max-cost-usd 0 makes the engine refuse before sending and report the worst case.
const worst = {};
for (const [k, args] of Object.entries(requests)) {
  const r = cli([...args, ...assist, '--max-cost-usd', '0', '--out', WORK], 3);
  const m = /worst-case cost ([\d.]+) USD/.exec(r.stderr);
  if (!m) fail(`could not estimate ${k}: ${r.stderr.trim()}`);
  worst[k] = Number(m[1]);
}
const worstTotal = reps * Object.values(worst).reduce((a, b) => a + b, 0);
const estimate = { provider: o.provider, reps, maxOutputTokens: Number(o['max-output-tokens']), worstCaseUsdPerCall: worst, worstCaseUsdTotal: Number(worstTotal.toFixed(4)), calls: reps * 3 };
console.log(JSON.stringify({ estimate }, null, 2));
if (o['dry-run']) { writeFileSync(join(WORK, 'estimate.json'), JSON.stringify(estimate, null, 2)); console.log(`dry run: nothing sent (${WORK})`); process.exit(0); }
if (worstTotal > totalCap) fail(`worst-case total ${worstTotal.toFixed(4)} USD is over --max-total-usd ${totalCap}; nothing was sent`);
for (const [k, w] of Object.entries(worst)) if (w > Number(o['max-cost-usd-per-call'])) fail(`${k} worst case ${w} USD is over --max-cost-usd-per-call; nothing was sent`);

const base = cli(['verify', '--target', HELD, '--spec', SPEC, '--seed', '1', '--out', WORK]);
const results = [];
let spent = 0;
const callOf = (rec) => ({ status: rec.call.status, detail: rec.call.detail, durationMs: rec.call.durationMs, usage: rec.usage, costUsd: rec.costUsd });
for (let i = 1; i <= reps; i++) {
  const rep = { rep: i };
  // E1
  const e1 = cli([...requests.E1, ...paid]);
  const r1 = json(join(latest('proposals'), 'proposal.json'));
  rep.E1 = { exit: e1.status, ...callOf(r1), summary: r1.summary, proposals: (r1.validation.proposals ?? []).map((p) => ({ id: p.id, status: p.status, reasons: p.reasons ?? p.issues ?? null })) };
  if (e1.status === 0 && r1.summary.accepted > 0) {
    const a = cli(['proposal', 'adopt', '--proposal', latest('proposals'), '--spec', `${EX}/base.spec.json`, '--out-spec', `${WORK}/e1-drafts-rep${i}.json`]);
    rep.E1.adopted = a.status === 0 ? `${WORK}/e1-drafts-rep${i}.json` : null;
  }
  // E2
  const e2 = cli([...requests.E2, ...paid]);
  const r2 = json(join(latest('proposals'), 'proposal.json'));
  rep.E2 = { exit: e2.status, ...callOf(r2), accepted: (r2.validation.scenarios ?? []).filter((s) => s.status === 'accepted').length, rejected: (r2.validation.scenarios ?? []).filter((s) => s.status === 'rejected').length };
  if (e2.status === 0 && rep.E2.accepted > 0) {
    const pack = `${WORK}/e2-pack-rep${i}.json`;
    const a = cli(['proposal', 'adopt', '--proposal', latest('proposals'), '--spec', SPEC, '--out-scenarios', pack]);
    if (a.status === 0) {
      rep.E2.heldOutWithPack = cli(['verify', '--target', HELD, '--spec', SPEC, '--seed', '1', '--scenarios', pack, '--out', WORK]).status; // 1 = detected
      rep.E2.cleanWithPack = cli(['verify', '--target', 'fixture:rewards', '--spec', SPEC, '--seed', '1', '--scenarios', pack, '--out', WORK]).status; // 0 = no false alarm
    }
  }
  // E3
  const e3 = cli([...requests.E3, ...paid]);
  const r3 = json(join(latest('explanations'), 'explanation.json'));
  rep.E3 = { exit: e3.status, ...callOf(r3), summary: r3.summary };
  for (const k of ['E1', 'E2', 'E3']) spent += rep[k].costUsd ?? 0;
  results.push(rep);
  console.log(`rep ${i}: E1 exit ${rep.E1.exit} ${JSON.stringify(rep.E1.summary)}; E2 exit ${rep.E2.exit} accepted ${rep.E2.accepted} held-out ${rep.E2.heldOutWithPack ?? '-'} clean ${rep.E2.cleanWithPack ?? '-'}; E3 exit ${rep.E3.exit} ${JSON.stringify(rep.E3.summary)}`);
}
const unknownCost = results.flatMap((r) => ['E1', 'E2', 'E3'].filter((k) => r[k].costUsd === null)).length;
const summary = { estimate, baselineHeldOutWithoutPack: base.status, results, computedCostUsd: Number(spent.toFixed(6)), callsWithUnknownCost: unknownCost, note: 'costs are computed from list prices and reported tokens, not read from a bill; a failed call is billed or not by the provider and its cost is unknown here', commands: log };
writeFileSync(join(WORK, 'summary.json'), JSON.stringify(summary, null, 2));
console.log(`computed cost ${spent.toFixed(4)} USD (${unknownCost} call(s) with unknown cost); summary: ${WORK}/summary.json`);
