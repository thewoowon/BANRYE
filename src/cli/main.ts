#!/usr/bin/env node
import { realpathSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs, type ParseArgsConfig } from 'node:util';
import { ConfigError, describeError } from '../core/errors.js';
import { DOMAINS } from '../application/domains.js';
import { engineVersion } from '../application/environment.js';
import { inspectTarget } from '../application/inspect.js';
import { EXIT } from '../application/outcome.js';
import { replayFinding } from '../application/replay.js';
import { runVerification } from '../application/verify.js';
import { auditRun } from '../evidence/integrity.js';
import { COMPARATORS, loadPackModelCost, PACK_COMPARATORS, runBenchmark } from '../application/benchmark.js';
import { createFreeze, createSeal, sealInputs, verifyHeldout } from '../application/heldout.js';
import { findPackageRoot, recordedPath } from '../application/environment.js';
import { approveTarget } from '../application/target-approval.js';
import { DEFAULT_ASSIST_BUDGET, proposeRules, resolveProvider, type AssistBudget } from '../application/propose.js';
import { explainFinding } from '../application/explain.js';
import { adoptProposals, adoptScenarios, approveRules } from '../application/spec-review.js';
import { loadScenarioPack } from '../specification/scenario-pack.js';
import { readHistory } from '../application/history.js';
import { cleanupContainers } from '../application/cleanup.js';
import { startUi } from '../ui/server.js';
import { renderKoreanReport } from '../evidence/summary-ko.js';
import { renderSummary } from '../evidence/summary.js';
import { findingSchema, manifestSchema, reportSchema, type Finding, type Manifest, type Report } from '../evidence/schemas.js';
import { writeJsonExclusive } from '../evidence/store.js';
import { parseSuite } from '../benchmark/suite.js';
import { canonicalHash } from '../core/canonical-json.js';
import { readJsonFile } from '../evidence/store.js';
import { DEFAULT_BUDGET, validateBudget } from '../planner/budget.js';
import { loadSpecFile } from '../specification/load.js';
import { listTargets, resolveTarget } from '../targets/registry.js';

export interface CliIO {
  readonly stdout: (text: string) => void;
  readonly stderr: (text: string) => void;
  readonly cwd: string;
}

const HELP = `banrye — independent software verification engine (M4)
Trust is earned, not assumed.

Usage:
  banrye inspect [--target <ref>] [--json]
  banrye verify  --target <ref> --spec <path> [options]
  banrye replay  --finding <path> [--trace minimized|original] [--timeout-ms N] [--out DIR] [--json]
  banrye audit   --run <run-dir> [--json]
  banrye target approve --manifest <banrye-target.json> --by <name> [--statement <text>] [--supersede]
  banrye heldout freeze --spec <path> --out <file>
  banrye heldout seal   --suite <path> --out <file> [--allow-public | --allow-non-independent]
  banrye heldout verify --suite <path> --seal <file> --freeze <file> [--allow-public | --allow-non-independent] [--json]
  banrye benchmark [--suite <path>] [--seeds N|a,b,c|a-b] [--comparators id,...] [--scenarios <pack> [--proposals DIR]] [budget options] [--out DIR] [--json]
  banrye propose  --spec <path> [--kind rules|scenarios] --doc <path> [--doc <path> ...] --provider <provider> [assist options] [--out DIR] [--json]
  banrye proposal adopt --proposal <dir> --spec <path> --out-spec <new path> [--rules id,...] [--json]
  banrye proposal adopt --proposal <dir> --spec <path> --out-scenarios <new path> [--into <pack>] [--scenario-ids id,...] [--json]
  banrye spec approve   --spec <path> --rules id,... --by <name> --scope <text> --out-spec <new path> [--json]
  banrye history [--out DIR] [--spec <path> --target <ref>] [--limit N] [--json]
  banrye explain  --finding <path> --provider <provider> [assist options] [--out DIR] [--json]
  banrye report  --run <run-dir> [--lang ko|en]      report for people (Korean by default); report.json stays authoritative
  banrye ui      [--port N] [--out DIR]               local UI on 127.0.0.1 (session token in the printed address)
  banrye cleanup [--dry-run] [--include-live] [--json] remove containers left by engine processes that no longer exist
  banrye --help | --version

Targets:
  fixture:rewards, fixture:rewards:<variant>   repository-owned synthetic fixtures (in process)
  container:<path to banrye-target.json>       approved target, run only in the isolated container runner
                                               (docker; no network, non-root, read-only, resource limits)

verify options:
  --seed N                 seed for seeded exploration           (default ${DEFAULT_BUDGET.seed})
  --trials N               max trials, targeted first            (default ${DEFAULT_BUDGET.maxTrials})
  --steps N                max actions per trial                 (default ${DEFAULT_BUDGET.maxSteps})
  --timeout-ms N           wall-clock budget for the run         (default ${DEFAULT_BUDGET.maxDurationMs})
  --shrink-attempts N      max shrink attempts per finding       (default ${DEFAULT_BUDGET.maxShrinkAttempts})
  --strategy S             all | targeted | seeded               (default all)
  --explorer E             sequence | model | guided: explorer for seeded trials (default sequence)
  --scenarios PACK         extra targeted scenarios (banrye.scenarios/v1), run after the domain's own
  --stop-on-first-violation  stop launching trials after the first violating trial
  --out DIR                artifact root                         (default .banrye)
  --json                   machine-readable JSON on stdout (progress goes to stderr)

Exit codes (verify):
  0 completed, all approved rules exercised, no violation observed (bounded scope only)
  1 approved-rule violation observed
  2 partial/blocked execution, or incomplete coverage (rule not exercised / inconclusive,
    or a rule marked approved whose content changed after approval)
  3 configuration or internal error
  precedence: 3 > 2 (partial/blocked) > 1 > 2 (incomplete coverage) > 0
Exit codes (replay): 1 reproduced, 0 not reproduced, 2 blocked, 3 invalid input
Exit codes (audit, report):  0 integrity verified, 1 integrity problems, 3 invalid input
Exit codes (cleanup):        0 nothing left to remove (or dry run), 1 a removal failed, 3 docker unreachable

benchmark (exploratory comparison on a repository-owned defect suite):
  --suite PATH             suite file                            (default benchmarks/suites/public.json)
  --seeds S                N (=1..N), list a,b,c or range a-b    (default 20)
  --comparators LIST       subset of ${COMPARATORS.map((c) => c.id).join(', ')} (with --scenarios also ${PACK_COMPARATORS.map((c) => c.id).join(', ')})
  --trials/--steps/--timeout-ms/--shrink-attempts apply per cell (verify defaults)
  --seal FILE --freeze FILE  held-out run: verify seal/freeze first; refuse to run if any check fails (exit 1)
  --allow-public           held-out procedure dry run on public targets (labelled not blind)
  --scenarios PACK         adds A-pack and C-pack (A-targeted / C-banrye + the pack); their model cost is read from
                           the proposal records the pack's scenarios name (ADR-0024); refused with --seal/--freeze
  --proposals DIR          where those records are                (default <out>/proposals)
  --allow-non-independent  suite author declares they are not independent of the engine author (labelled)
heldout (independent, sealed defect suites; see docs/heldout/README.md):
  freeze  record engine code hash, spec and frozen fixture files before a submission is opened
  seal    lint submitted variants and write the seal (hash commitment) to publish before any run
  verify  re-derive the seal and compare engine/spec/fixtures with the freeze
Exit codes (heldout): 0 ok, 1 check failed / lint findings (nothing sealed), 3 configuration error
model assistance (ADR-0020; a model proposes DRAFT rules only, never approvals or verdicts):
  propose          one bounded request; records request, raw answer and validation under <out>/proposals/
                   --kind scenarios: action sequences (search input only) instead of draft rules; --doc optional
  proposal adopt   re-validates the answer and appends accepted proposals as drafts to a NEW spec file
  spec approve     the human step: approves rules with a content-bound record (ruleHash) into a NEW spec file
  explain          asks for an explanation of a stored finding (ADR-0023); claims must cite recorded step values
                   and are checked against the evidence; hypotheses stay unverified; the verdict is the oracle's
  --provider mock:<file>     canned answer from a file (no egress, no cost)
  --provider anthropic:<model>[@<effort>]
                             Anthropic Messages API (ADR-0028): network egress, billed; models with known prices only;
                             credentials from ANTHROPIC_API_KEY or an 'ant auth login' profile; effort default high
  --max-input-chars N        request size limit                    (default ${DEFAULT_ASSIST_BUDGET.maxInputChars})
  --max-output-tokens N      answer limit given to the provider    (default ${DEFAULT_ASSIST_BUDGET.maxOutputTokens})
  --max-cost-usd X           refuse if the worst-case cost exceeds (default ${DEFAULT_ASSIST_BUDGET.maxCostUsd})
  --timeout-ms N             provider call timeout                 (default ${DEFAULT_ASSIST_BUDGET.timeoutMs})
  --egress-approved-by NAME  required for a provider that sends data off this machine
Exit codes (propose, explain): 0 answer parsed (proposals accepted or rejected), 1 provider error or unusable answer, 3 configuration error
Exit codes (proposal adopt, spec approve): 0 new spec written, 3 refused / configuration error
history (verification memory, ADR-0021; read-only):
  lists runs under <out>/runs, newest first, each current / stale / unverifiable against the engine code,
  target content (incl. adapter), spec, domain contract and lockfile as they are now; with --spec and
  --target, maps every rule of that spec to its latest current evidence on that target
  --limit N                runs shown in text output                (default 20; --json lists all)
Exit codes (history): 0 listed, 3 configuration error
Exit codes (benchmark): 0 completed and valid, 1 suite validity problem (invalid witness,
  control false positive or undeclared rule), 2 some cell not completed, 3 configuration or
  internal error. Missed detections are results, not failures.
`;

const OPTIONS = {
  target: { type: 'string' },
  spec: { type: 'string' },
  seed: { type: 'string' },
  trials: { type: 'string' },
  steps: { type: 'string' },
  'timeout-ms': { type: 'string' },
  'shrink-attempts': { type: 'string' },
  strategy: { type: 'string' },
  explorer: { type: 'string' },
  'stop-on-first-violation': { type: 'boolean' },
  out: { type: 'string' },
  finding: { type: 'string' },
  trace: { type: 'string' },
  run: { type: 'string' },
  port: { type: 'string' },
  'dry-run': { type: 'boolean' },
  'include-live': { type: 'boolean' },
  lang: { type: 'string' },
  suite: { type: 'string' },
  seeds: { type: 'string' },
  comparators: { type: 'string' },
  seal: { type: 'string' },
  freeze: { type: 'string' },
  'allow-public': { type: 'boolean' },
  'allow-non-independent': { type: 'boolean' },
  manifest: { type: 'string' },
  by: { type: 'string' },
  statement: { type: 'string' },
  supersede: { type: 'boolean' },
  doc: { type: 'string', multiple: true },
  provider: { type: 'string' },
  'max-input-chars': { type: 'string' },
  'max-output-tokens': { type: 'string' },
  'max-cost-usd': { type: 'string' },
  'egress-approved-by': { type: 'string' },
  proposal: { type: 'string' },
  'out-spec': { type: 'string' },
  rules: { type: 'string' },
  scope: { type: 'string' },
  kind: { type: 'string' },
  'out-scenarios': { type: 'string' },
  into: { type: 'string' },
  'scenario-ids': { type: 'string' },
  scenarios: { type: 'string' },
  proposals: { type: 'string' },
  limit: { type: 'string' },
  json: { type: 'boolean' },
  help: { type: 'boolean', short: 'h' },
  version: { type: 'boolean' },
} as const satisfies ParseArgsConfig['options'];

type Values = ReturnType<typeof parseArgs<{ options: typeof OPTIONS; allowPositionals: true; strict: true }>>['values'];

function intOption(values: Values, name: keyof Values, fallback: number): number {
  const raw = values[name];
  if (raw === undefined) return fallback;
  if (typeof raw !== 'string' || !/^-?\d+$/.test(raw)) throw new ConfigError(`--${String(name)} must be an integer, got ${JSON.stringify(raw)}`);
  return Number(raw);
}

function requireOption(values: Values, name: 'target' | 'spec' | 'finding' | 'run'): string {
  const v = values[name];
  if (typeof v !== 'string' || v.length === 0) throw new ConfigError(`--${name} is required`);
  return v;
}

export async function main(argv: readonly string[], io: CliIO): Promise<number> {
  let values: Values;
  let positionals: string[];
  try {
    ({ values, positionals } = parseArgs({ args: [...argv], options: OPTIONS, allowPositionals: true, strict: true }));
  } catch (error) {
    io.stderr(`error: ${describeError(error)}\n\n${HELP}`);
    return EXIT.ERROR;
  }
  const json = values.json === true;
  const emitJson = (value: unknown) => io.stdout(`${JSON.stringify(value, null, 2)}\n`);
  const progress = (line: string) => io.stderr(`[banrye] ${line}\n`);

  if (values.version) {
    io.stdout(`${engineVersion()}\n`);
    return 0;
  }
  const command = positionals[0];
  if (values.help || command === undefined || command === 'help') {
    io.stdout(HELP);
    return command === undefined && !values.help ? EXIT.ERROR : 0;
  }

  try {
    switch (command) {
      case 'inspect':
        return await inspectCommand(values, io, json, emitJson);
      case 'verify':
        return await verifyCommand(values, io, json, emitJson, progress);
      case 'replay':
        return await replayCommand(values, io, json, emitJson);
      case 'audit':
        return await auditCommand(values, io, json, emitJson);
      case 'benchmark':
        return await benchmarkCommand(values, io, json, emitJson, progress);
      case 'heldout':
        return await heldoutCommand(positionals[1], values, io, json, emitJson);
      case 'target':
        return await targetCommand(positionals[1], values, io, json, emitJson);
      case 'propose':
        return await proposeCommand(values, io, json, emitJson);
      case 'proposal':
        return await proposalCommand(positionals[1], values, io, json, emitJson);
      case 'spec':
        return await specCommand(positionals[1], values, io, json, emitJson);
      case 'history':
        return await historyCommand(values, io, json, emitJson);
      case 'explain':
        return await explainCommand(values, io, json, emitJson);
      case 'report':
        return await reportCommand(values, io);
      case 'ui':
        return await uiCommand(values, io);
      case 'cleanup':
        return await cleanupCommand(values, io, json, emitJson);
      default:
        throw new ConfigError(`unknown command "${command}"`);
    }
  } catch (error) {
    const isConfig = error instanceof ConfigError;
    const message = isConfig ? error.message : `internal error: ${describeError(error)}`;
    if (json) emitJson({ error: { kind: isConfig ? 'config' : 'internal', message }, exitCode: EXIT.ERROR });
    else io.stderr(`error: ${message}\n`);
    return EXIT.ERROR;
  }
}

function stringOption(values: Values, name: 'provider' | 'proposal' | 'out-spec' | 'by' | 'scope' | 'rules'): string {
  const v = values[name];
  if (typeof v !== 'string' || v.trim().length === 0) throw new ConfigError(`--${name} is required`);
  return v;
}

function idList(raw: string): string[] {
  const ids = raw.split(',').map((s) => s.trim()).filter((s) => s.length > 0);
  if (ids.length === 0) throw new ConfigError('--rules needs at least one rule id');
  return ids;
}

function assistBudget(values: Values): AssistBudget {
  const rawCost = values['max-cost-usd'];
  if (rawCost !== undefined && !/^\d+(\.\d+)?$/.test(rawCost)) throw new ConfigError(`--max-cost-usd must be a non-negative number, got ${JSON.stringify(rawCost)}`);
  return {
    maxInputChars: intOption(values, 'max-input-chars', DEFAULT_ASSIST_BUDGET.maxInputChars),
    maxOutputTokens: intOption(values, 'max-output-tokens', DEFAULT_ASSIST_BUDGET.maxOutputTokens),
    maxCostUsd: rawCost === undefined ? DEFAULT_ASSIST_BUDGET.maxCostUsd : Number(rawCost),
    timeoutMs: intOption(values, 'timeout-ms', DEFAULT_ASSIST_BUDGET.timeoutMs),
  };
}

async function explainCommand(values: Values, io: CliIO, json: boolean, emitJson: (v: unknown) => void): Promise<number> {
  const root = findPackageRoot();
  const { provider, recordedRef } = await resolveProvider(stringOption(values, 'provider'), io.cwd, root);
  const outcome = await explainFinding({
    root,
    findingPath: resolve(io.cwd, requireOption(values, 'finding')),
    provider,
    providerRef: recordedRef,
    domains: DOMAINS,
    outputRoot: resolve(io.cwd, values.out ?? '.banrye'),
    budget: assistBudget(values),
    ...(values['egress-approved-by'] !== undefined ? { egressApprovedBy: values['egress-approved-by'] } : {}),
  });
  const { record, validation } = outcome;
  if (json) {
    emitJson({ exitCode: outcome.exitCode, explanationDir: outcome.explanationDir, explanationId: record.explanationId, label: record.label, finding: record.finding, verdict: record.verdict, provider: record.provider, call: record.call, usage: record.usage, costUsd: record.costUsd, summary: record.summary, validation });
    return outcome.exitCode;
  }
  const f = record.finding;
  io.stdout(`BANRYE explain ${record.explanationId} — finding ${f.findingId} (run ${f.runId}, ${f.target})\n`);
  io.stdout(`finding integrity: ${f.integrity}\n`);
  io.stdout(`verdict (authoritative, oracle ${record.verdict.oracleId}): ${record.verdict.ruleId} violated at step ${record.verdict.violationStepIndex}: ${record.verdict.message}\n`);
  io.stdout(`provider: ${record.provider.ref} (${record.provider.model}, egress ${record.provider.egress}); call ${record.call.status}${record.call.detail ? `: ${record.call.detail}` : ''}\n`);
  io.stdout(`usage: ${record.usage ? `${record.usage.inputTokens} in / ${record.usage.outputTokens} out (${record.usage.source})` : 'none'}; cost ${record.costUsd ?? 0} USD\n`);
  if (record.request.neutralisedDelimiters > 0) io.stdout(`note: ${record.request.neutralisedDelimiters} delimiter-like sequence(s) in the evidence neutralised\n`);
  io.stdout(`answer: ${validation.response}${validation.detail ? ` (${validation.detail})` : ''}\n`);
  io.stdout(`model explanation below is untrusted and changes no verdict. "checked" means every cited value is in the recorded evidence, not that the sentence follows from it; hypotheses are never checked.\n`);
  if (validation.summary) io.stdout(`  summary (unverified): ${validation.summary}\n`);
  for (const c of validation.claims) {
    io.stdout(`  claim ${c.index} [${c.status === 'checked' ? 'checked' : 'REJECTED'}]${c.claim ? ` ${c.claim.statement}` : ''}\n`);
    if (c.status === 'checked' && c.claim) for (const e of c.claim.evidence) io.stdout(`      step ${e.step} ${e.pointer} = ${JSON.stringify(e.value)}\n`);
    for (const r of c.reasons) io.stdout(`      ${r}\n`);
  }
  for (const h of validation.hypotheses) {
    io.stdout(`  hypothesis ${h.index} [${h.status === 'unverified' ? 'unverified' : 'REJECTED'}]${h.hypothesis ? ` ${h.hypothesis.statement} (based on claims ${h.hypothesis.basedOn.join(', ')})` : ''}\n`);
    for (const r of h.reasons) io.stdout(`      ${r}\n`);
  }
  for (const c of validation.suggestedChecks) io.stdout(`  suggested check (unverified): ${c}\n`);
  io.stdout(`artifacts: ${outcome.explanationDir}\n`);
  return outcome.exitCode;
}

async function proposeCommand(values: Values, io: CliIO, json: boolean, emitJson: (v: unknown) => void): Promise<number> {
  const root = findPackageRoot();
  const { provider, recordedRef } = await resolveProvider(stringOption(values, 'provider'), io.cwd, root);
  const kind = values.kind ?? 'rules';
  if (kind !== 'rules' && kind !== 'scenarios') throw new ConfigError('--kind must be rules or scenarios');
  const outcome = await proposeRules({
    root,
    specPath: resolve(io.cwd, requireOption(values, 'spec')),
    documentPaths: (values.doc ?? []).map((d) => resolve(io.cwd, d)),
    provider,
    providerRef: recordedRef,
    domains: DOMAINS,
    outputRoot: resolve(io.cwd, values.out ?? '.banrye'),
    budget: assistBudget(values),
    ...(values['egress-approved-by'] !== undefined ? { egressApprovedBy: values['egress-approved-by'] } : {}),
    kind,
  });
  const { record, validation } = outcome;
  if (json) {
    emitJson({ exitCode: outcome.exitCode, proposalDir: outcome.proposalDir, proposalId: record.proposalId, label: record.label, provider: record.provider, call: record.call, usage: record.usage, costUsd: record.costUsd, summary: record.summary, validation });
    return outcome.exitCode;
  }
  io.stdout(`BANRYE propose ${record.proposalId} — spec ${record.spec.id}@${record.spec.version}, ${record.documents.length} document(s)\n`);
  io.stdout(`provider: ${record.provider.ref} (${record.provider.model}, egress ${record.provider.egress}); call ${record.call.status}${record.call.detail ? `: ${record.call.detail}` : ''}\n`);
  io.stdout(`usage: ${record.usage ? `${record.usage.inputTokens} in / ${record.usage.outputTokens} out (${record.usage.source})` : 'none'}; cost ${record.costUsd ?? 0} USD\n`);
  for (const [path, n] of Object.entries(record.request.neutralisedDelimiters)) io.stdout(`note: ${n} delimiter-like sequence(s) in ${path} neutralised\n`);
  io.stdout(`answer: ${validation.response}${validation.detail ? ` (${validation.detail})` : ''}\n`);
  io.stdout(`model output below is untrusted; accepted means it passed validation, not that it is correct.\n`);
  if ('scenarios' in validation) {
    for (const s of validation.scenarios) {
      io.stdout(`  ${s.status === 'accepted' ? 'accepted' : 'REJECTED'} ${s.id ?? `#${s.index}`}${s.scenario ? ` (${s.scenario.actions.length} actions, targets ${s.scenario.targetsRules.join(', ')}) — ${s.scenario.intent}` : ''}\n`);
      for (const r of s.reasons) io.stdout(`      ${r}\n`);
    }
  } else {
    for (const p of validation.proposals) {
      io.stdout(`  ${p.status === 'accepted' ? 'accepted' : 'REJECTED'} ${p.id ?? `#${p.index}`}${p.proposal ? ` ${p.proposal.oracleId} — ${p.proposal.title}` : ''}\n`);
      for (const r of p.reasons) io.stdout(`      ${r}\n`);
    }
    for (const u of validation.uncovered) {
      io.stdout(`  uncovered ${u.status === 'accepted' ? '' : '(REJECTED) '}${u.item ? `${u.item.document}: ${u.item.reason}` : `#${u.index}`}\n`);
      for (const r of u.reasons) io.stdout(`      ${r}\n`);
    }
  }
  if (validation.notes) io.stdout(`model notes: ${validation.notes}\n`);
  io.stdout(`artifacts: ${outcome.proposalDir}\n`);
  if (record.summary.accepted > 0) {
    io.stdout(
      kind === 'scenarios'
        ? `next (review first): banrye proposal adopt --proposal ${outcome.proposalDir} --spec <spec> --out-scenarios <new pack> [--into <pack>]\n`
        : `next (review first): banrye proposal adopt --proposal ${outcome.proposalDir} --spec <spec> --out-spec <new spec>\n`,
    );
  }
  return outcome.exitCode;
}

async function proposalCommand(sub: string | undefined, values: Values, io: CliIO, json: boolean, emitJson: (v: unknown) => void): Promise<number> {
  if (sub !== 'adopt') throw new ConfigError('usage: banrye proposal adopt --proposal <dir> --spec <path> (--out-spec <new path> [--rules id,...] | --out-scenarios <new path> [--into <pack>] [--scenario-ids id,...])');
  if (values['out-scenarios'] !== undefined) {
    const s = await adoptScenarios({
      root: findPackageRoot(),
      proposalDir: resolve(io.cwd, stringOption(values, 'proposal')),
      specPath: resolve(io.cwd, requireOption(values, 'spec')),
      outPath: resolve(io.cwd, values['out-scenarios']),
      domains: DOMAINS,
      ...(values.into !== undefined ? { into: resolve(io.cwd, values.into) } : {}),
      ...(values['scenario-ids'] !== undefined ? { select: idList(values['scenario-ids']) } : {}),
    });
    if (json) emitJson({ exitCode: 0, ...s });
    else {
      io.stdout(`adopted ${s.adopted.length} scenario(s) from ${s.proposalId} into pack ${s.packId} (${s.outPath}); ${s.kept} existing scenario(s) kept\n`);
      for (const id of s.adopted) io.stdout(`  scenario ${id}\n`);
      for (const k of s.skipped) io.stdout(`  skipped ${k.id ?? '?'}: ${k.reason}\n`);
      io.stdout('scenarios are search input; run them with `banrye verify --scenarios <pack>`. Oracles judge every step.\n');
    }
    return 0;
  }
  const outcome = await adoptProposals({
    root: findPackageRoot(),
    proposalDir: resolve(io.cwd, stringOption(values, 'proposal')),
    specPath: resolve(io.cwd, requireOption(values, 'spec')),
    outPath: resolve(io.cwd, stringOption(values, 'out-spec')),
    domains: DOMAINS,
    ...(values.rules !== undefined ? { select: idList(values.rules) } : {}),
  });
  if (json) emitJson({ exitCode: 0, ...outcome });
  else {
    io.stdout(`adopted ${outcome.adopted.length} draft rule(s) from ${outcome.proposalId} into ${outcome.outPath}\n`);
    for (const r of outcome.adopted) io.stdout(`  draft ${r.id} ${r.oracleId} — ${r.title}\n`);
    for (const s of outcome.skipped) io.stdout(`  skipped ${s.id ?? '?'}: ${s.reason}\n`);
    if (outcome.specChangedSinceProposal) io.stdout('note: the spec changed since the proposal was made; proposals were re-validated against the current spec\n');
    io.stdout('drafts are never judged; a named person approves them with `banrye spec approve`.\n');
  }
  return 0;
}

async function specCommand(sub: string | undefined, values: Values, io: CliIO, json: boolean, emitJson: (v: unknown) => void): Promise<number> {
  if (sub !== 'approve') throw new ConfigError('usage: banrye spec approve --spec <path> --rules id,... --by <name> --scope <text> --out-spec <new path>');
  const outcome = await approveRules({
    root: findPackageRoot(),
    specPath: resolve(io.cwd, requireOption(values, 'spec')),
    outPath: resolve(io.cwd, stringOption(values, 'out-spec')),
    ruleIds: idList(stringOption(values, 'rules')),
    by: stringOption(values, 'by'),
    scope: stringOption(values, 'scope'),
    domains: DOMAINS,
  });
  if (json) emitJson({ exitCode: 0, ...outcome });
  else {
    io.stdout(`approved ${outcome.approved.length} rule(s) into ${outcome.outPath}\n`);
    for (const a of outcome.approved) io.stdout(`  ${a.id} (was: ${a.previous}; source ${a.source.kind} ${a.source.ref}) bound to ${a.ruleHash}\n`);
    io.stdout('any later edit of an approved rule makes it unapproved until it is approved again.\n');
  }
  return 0;
}

async function historyCommand(values: Values, io: CliIO, json: boolean, emitJson: (v: unknown) => void): Promise<number> {
  const root = findPackageRoot();
  const limit = intOption(values, 'limit', 20);
  if (limit < 1) throw new ConfigError('--limit must be at least 1');
  const history = await readHistory({
    root,
    outputRoot: resolve(io.cwd, values.out ?? '.banrye'),
    domains: DOMAINS,
    resolveTarget: (ref: string) => resolveTarget(ref, { root, requireApproval: false }),
    ...(values.spec !== undefined ? { specPath: resolve(io.cwd, values.spec) } : {}),
    ...(values.target !== undefined ? { target: targetRef(values.target, io.cwd) } : {}),
  });
  if (json) {
    emitJson({ exitCode: 0, ...history });
    return 0;
  }
  const s = history.summary;
  io.stdout(`BANRYE history ${history.outputRoot}: ${s.runs} run(s) — ${s.current} current, ${s.stale} stale, ${s.unverifiable} unverifiable\n`);
  for (const r of history.runs.slice(0, limit)) {
    io.stdout(`  ${r.runId} ${r.target} ${r.spec.id}@${r.spec.version} exit ${r.exitCode} ${r.freshness}${r.reasons.length > 0 ? `: ${r.reasons.join(', ')}` : ''}\n`);
  }
  if (history.runs.length > limit) io.stdout(`  … ${history.runs.length - limit} older run(s) (--limit, --json)\n`);
  for (const u of history.unreadable) io.stdout(`  unreadable ${u.runDir}: ${u.problem}\n`);
  const e = history.evidence;
  if (e) {
    io.stdout(`\nevidence for ${e.spec.id}@${e.spec.version} on ${e.target}:\n`);
    const line = (ev: NonNullable<(typeof e.rules)[number]['current']>) =>
      `${ev.status} (${ev.exercisedChecks} checks) ${ev.runId}${ev.findings.map((f) => ` ${f.findingId} replay ${f.latestReplay?.state ?? f.replayAtRun}`).join('')}`;
    for (const r of e.rules) {
      const head = `  ${r.ruleId.padEnd(8)} ${r.authority.padEnd(10)}`;
      if (r.current) {
        io.stdout(`${head} current: ${line(r.current)}\n`);
        const via = r.current.exercisedBy;
        if (via && via.length > 0) io.stdout(`             via ${via.map((v) => `${v.action} ${v.checks}${v.operation ? ` (${v.operation})` : ''}`).join(', ')}\n`);
        const sc = r.current.scenarios;
        if (sc && sc.length > 0) io.stdout(`             scenarios: ${sc.slice(0, 8).join(', ')}${sc.length > 8 ? `, … +${sc.length - 8}` : ''}\n`);
      } else io.stdout(`${head} no current evidence${r.latest ? `; latest: ${line(r.latest)} — ${r.latest.freshness}: ${r.latest.reasons.join(', ')}` : ''}\n`);
      if (r.approvalNote) io.stdout(`             (${r.approvalNote})\n`);
    }
    io.stdout(`approved rules with current evidence: ${e.summary.withCurrentEvidence} / ${e.summary.approvedRules}`);
    if (e.summary.currentViolations.length > 0) io.stdout(`; current violations: ${e.summary.currentViolations.join(', ')}`);
    io.stdout(`\nnote: ${e.note}\n`);
    if (e.rules.some((r) => r.current?.exercisedBy)) io.stdout('note: "via" lists the action kinds (and the target\'s operations) at the steps where the rule\'s oracle reached a verdict: which operations exercised the rule, not which code implements it.\n');
  }
  return 0;
}

/** `container:<path>` given relative to the current directory is recorded relative to the package root. */
function targetRef(raw: string, cwd: string): string {
  if (!raw.startsWith('container:')) return raw;
  return `container:${recordedPath(findPackageRoot(), resolve(cwd, raw.slice('container:'.length)))}`;
}

async function targetCommand(sub: string | undefined, values: Values, io: CliIO, json: boolean, emitJson: (v: unknown) => void): Promise<number> {
  if (sub !== 'approve') throw new ConfigError('usage: banrye target approve --manifest <path> --by <name> [--statement <text>] [--supersede]');
  const manifest = values.manifest;
  if (typeof manifest !== 'string' || manifest.length === 0) throw new ConfigError('--manifest <path> is required');
  const r = await approveTarget({
    root: findPackageRoot(),
    manifestPath: resolve(io.cwd, manifest),
    approvedBy: values.by ?? '',
    ...(values.statement !== undefined ? { statement: values.statement } : {}),
    ...(values.supersede === true ? { supersede: true } : {}),
  });
  if (json) emitJson({ exitCode: 0, path: r.path, approval: r.approval, superseded: r.superseded });
  else {
    io.stdout(`approval written: ${r.path}\n`);
    io.stdout(`target ${r.approval.manifest} source ${r.approval.sourceHash}\napproved by ${r.approval.approvedBy}: ${r.approval.statement}\n`);
    if (r.superseded) io.stdout(`previous approval kept as ${r.superseded}\n`);
  }
  return 0;
}

async function inspectCommand(values: Values, io: CliIO, json: boolean, emitJson: (v: unknown) => void): Promise<number> {
  if (values.target === undefined) {
    const targets = listTargets().map((t) => ({ ref: t.ref, domain: t.domain, variant: t.variant, description: t.description }));
    if (json) emitJson({ targets });
    else for (const t of targets) io.stdout(`${t.ref.padEnd(36)} ${t.description}\n`);
    return 0;
  }
  const result = await inspectTarget(resolveTarget(targetRef(values.target, io.cwd), { root: findPackageRoot(), requireApproval: false }), DOMAINS, listTargets());
  if (json) emitJson(result);
  else {
    io.stdout(`target:    ${result.ref} (${result.description})\n`);
    io.stdout(`domain:    ${result.domain.id}@${result.domain.contractVersion} actions=[${result.domain.actions.join(', ')}]\n`);
    io.stdout(`oracles:   ${result.domain.oracles.join(', ')}\n`);
    io.stdout(`execution: ${result.execution} (metadata only; nothing was executed)\n`);
    io.stdout(`content:   ${result.contentHash ?? 'unavailable'}\n`);
    for (const f of result.sourceFiles) io.stdout(`  ${f.path} ${f.sha256 ?? 'missing'}\n`);
    io.stdout(`variants:  ${result.knownVariants.join(', ')}\n`);
  }
  return 0;
}

async function verifyCommand(
  values: Values,
  io: CliIO,
  json: boolean,
  emitJson: (v: unknown) => void,
  progress: (line: string) => void,
): Promise<number> {
  const target = resolveTarget(targetRef(requireOption(values, 'target'), io.cwd), { root: findPackageRoot() });
  const spec = await loadSpecFile(resolve(io.cwd, requireOption(values, 'spec')), DOMAINS);
  const budget = validateBudget({
    seed: intOption(values, 'seed', DEFAULT_BUDGET.seed),
    maxTrials: intOption(values, 'trials', DEFAULT_BUDGET.maxTrials),
    maxSteps: intOption(values, 'steps', DEFAULT_BUDGET.maxSteps),
    maxDurationMs: intOption(values, 'timeout-ms', DEFAULT_BUDGET.maxDurationMs),
    maxShrinkAttempts: intOption(values, 'shrink-attempts', DEFAULT_BUDGET.maxShrinkAttempts),
  });
  const strategy = values.strategy ?? 'all';
  if (!['all', 'targeted', 'seeded'].includes(strategy)) throw new ConfigError(`--strategy must be all, targeted or seeded`);
  const explorer = values.explorer ?? 'sequence';
  if (explorer !== 'sequence' && explorer !== 'model' && explorer !== 'guided') throw new ConfigError('--explorer must be sequence, model or guided');
  const domain = DOMAINS.get(spec.pack.domain);
  if (!domain) throw new ConfigError(`unknown domain ${spec.pack.domain}`);
  const scenarioPack = values.scenarios !== undefined ? await loadScenarioPack(resolve(io.cwd, values.scenarios), domain, spec.pack) : undefined;

  const outcome = await runVerification({
    ...(scenarioPack ? { scenarioPack } : {}),
    explorer,
    spec,
    domain,
    target,
    budget,
    strategies: { targeted: strategy !== 'seeded', seeded: strategy !== 'targeted' },
    stopOnFirstViolation: values['stop-on-first-violation'] === true,
    outputRoot: resolve(io.cwd, values.out ?? '.banrye'),
    progress,
  });
  const { report } = outcome;
  if (json) {
    emitJson({
      runId: outcome.runId,
      runDir: outcome.runDir,
      exitCode: outcome.exitCode,
      executionStatus: report.executionStatus,
      terminationReason: report.terminationReason,
      outcome: report.outcome,
      coverage: report.coverage,
      rules: report.rules.map((r) => ({ ruleId: r.ruleId, status: r.status, exercisedChecks: r.exercisedChecks, violations: r.counts.violated, inconclusive: r.counts.inconclusive, ...(r.approvalNote !== undefined ? { approvalNote: r.approvalNote } : {}) })),
      findings: report.findings.map((f, i) => ({ ...f, path: outcome.findingPaths[i] })),
      artifacts: { manifest: `${outcome.runDir}/manifest.json`, report: `${outcome.runDir}/report.json`, summary: `${outcome.runDir}/summary.md` },
    });
  } else {
    io.stdout(`BANRYE verify ${target.ref} — ${spec.pack.id}@${spec.pack.version} (seed ${budget.seed})\n`);
    io.stdout(`execution: ${report.executionStatus} (${report.terminationReason}); outcome: ${report.outcome}\n`);
    io.stdout(`trials: ${report.trials.executed.targeted} targeted + ${report.trials.executed.seeded} seeded executed\n`);
    for (const r of report.rules) {
      io.stdout(`  ${r.ruleId.padEnd(8)} ${r.status.padEnd(22)} checks=${r.exercisedChecks} violations=${r.counts.violated} inconclusive=${r.counts.inconclusive}${r.approvalNote !== undefined ? ` (${r.approvalNote})` : ''}\n`);
    }
    for (const f of outcome.findings) {
      io.stdout(`finding ${f.findingId}: ${f.minimized.verdict.message}\n`);
      io.stdout(`  trace ${f.shrink.originalLength} -> ${f.shrink.minimizedLength} actions (${f.shrink.status}); replay: ${f.replay.state}\n`);
    }
    io.stdout(`artifacts: ${outcome.runDir}\n`);
    io.stdout(`note: no observed violation is not proof of absence of defects; see summary.md for scope.\n`);
  }
  return outcome.exitCode;
}

async function replayCommand(values: Values, io: CliIO, json: boolean, emitJson: (v: unknown) => void): Promise<number> {
  const trace = values.trace ?? 'minimized';
  if (trace !== 'minimized' && trace !== 'original') throw new ConfigError('--trace must be minimized or original');
  const outcome = await replayFinding({
    findingPath: resolve(io.cwd, requireOption(values, 'finding')),
    outputRoot: resolve(io.cwd, values.out ?? '.banrye'),
    domains: DOMAINS,
    resolveTarget: (ref: string) => resolveTarget(ref, { root: findPackageRoot() }),
    trace,
    timeoutMs: intOption(values, 'timeout-ms', DEFAULT_BUDGET.maxDurationMs),
  });
  const { record } = outcome;
  if (json) emitJson({ replayDir: outcome.replayDir, exitCode: outcome.exitCode, source: record.source, compatibility: record.compatibility, result: record.result });
  else {
    io.stdout(`BANRYE replay ${record.source.findingId} (run ${record.source.runId}), ${record.replayedTrace} trace\n`);
    io.stdout(`integrity: ${record.source.integrity}\n`);
    for (const c of record.compatibility) io.stdout(`  ${c.match ? 'ok ' : 'MISMATCH'} ${c.field}\n`);
    io.stdout(`result: ${record.result.state} — ${record.result.detail}\n`);
    io.stdout(`artifact: ${outcome.replayDir}/replay.json\n`);
  }
  return outcome.exitCode;
}

async function auditCommand(values: Values, io: CliIO, json: boolean, emitJson: (v: unknown) => void): Promise<number> {
  const result = await auditRun(resolve(io.cwd, requireOption(values, 'run')));
  if (json) emitJson(result);
  else {
    io.stdout(`audit ${result.runDir}: ${result.ok ? 'integrity verified' : 'PROBLEMS FOUND'} (${result.checkedArtifacts} artifacts hashed)\n`);
    for (const issue of result.issues) io.stdout(`  ${issue.path}: ${issue.problem}\n`);
  }
  return result.ok ? 0 : 1;
}

/** `banrye report --run <dir> [--lang ko|en]` (ADR-0026): the run's report for people; report.json stays authoritative. */
async function reportCommand(values: Values, io: CliIO): Promise<number> {
  const runDir = resolve(io.cwd, requireOption(values, 'run'));
  const lang = values.lang ?? 'ko';
  if (lang !== 'ko' && lang !== 'en') throw new ConfigError('--lang must be ko or en');
  const audit = await auditRun(runDir);
  let manifest: Manifest;
  let report: Report;
  const findings: Finding[] = [];
  try {
    manifest = manifestSchema.parse(await readJsonFile(join(runDir, 'manifest.json')));
    report = reportSchema.parse(await readJsonFile(join(runDir, 'report.json')));
    for (const f of report.findings) findings.push(findingSchema.parse(await readJsonFile(join(runDir, f.path))));
  } catch (error) {
    throw new ConfigError(`cannot read run ${runDir}: ${describeError(error)}`);
  }
  io.stdout(lang === 'ko' ? renderKoreanReport(manifest, report, findings, audit) : renderSummary(manifest, report, findings));
  return audit.ok ? 0 : 1;
}

/** `banrye ui [--port N] [--out DIR]` (ADR-0026): local UI on 127.0.0.1 until interrupted. */
/** `banrye cleanup` (ADR-0027): containers left by engine processes that no longer exist. */
async function cleanupCommand(values: Values, io: CliIO, json: boolean, emitJson: (v: unknown) => void): Promise<number> {
  const result = await cleanupContainers({ dryRun: values['dry-run'] === true, includeLive: values['include-live'] === true });
  const code = result.failed > 0 ? 1 : 0;
  if (json) {
    emitJson({ command: 'cleanup', exitCode: code, ...result });
    return code;
  }
  if (result.entries.length === 0) {
    io.stdout('No BANRYE containers found (label banrye.managed).\n');
    return code;
  }
  for (const e of result.entries) io.stdout(`${e.action.padEnd(12)} ${e.name} (${e.id.slice(0, 12)}, ${e.state}, owner ${e.owner}: ${e.ownerProcess}) — ${e.reason}\n`);
  const verb = result.dryRun ? 'would remove' : 'removed';
  const count = result.dryRun ? result.entries.filter((e) => e.action === 'would_remove').length : result.removed;
  io.stdout(`${verb} ${count}, kept ${result.kept}, failed ${result.failed}${result.dryRun ? ' (dry run: nothing removed)' : ''}\n`);
  return code;
}

async function uiCommand(values: Values, io: CliIO): Promise<number> {
  const port = values.port === undefined ? 0 : Number(values.port);
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw new ConfigError('--port must be an integer in 0..65535');
  const ui = await startUi({ root: findPackageRoot(), outputRoot: resolve(io.cwd, values.out ?? '.banrye'), domains: DOMAINS, resolveTarget, port });
  io.stdout(`BANRYE UI (127.0.0.1 only; the token in this address is the session key — do not share it):\n  ${ui.url}\nCtrl+C to stop.\n`);
  await new Promise<void>((done) => {
    process.once('SIGINT', done);
    process.once('SIGTERM', done);
  });
  await ui.close();
  return 0;
}

function isEntryPoint(): boolean {
  const entry = process.argv[1];
  if (!entry) return false;
  try {
    return realpathSync(entry) === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
}

if (isEntryPoint()) {
  const code = await main(process.argv.slice(2), {
    stdout: (t) => process.stdout.write(t),
    stderr: (t) => process.stderr.write(t),
    cwd: process.cwd(),
  });
  process.exitCode = code;
}

export function parseSeeds(raw: string | undefined): number[] {
  const text = raw ?? '20';
  let seeds: number[];
  if (/^\d+$/.test(text)) seeds = Array.from({ length: Number(text) }, (_, i) => i + 1);
  else if (/^\d+-\d+$/.test(text)) {
    const [a, b] = text.split('-').map(Number) as [number, number];
    if (b < a) throw new ConfigError(`--seeds range ${text} is empty`);
    seeds = Array.from({ length: b - a + 1 }, (_, i) => a + i);
  } else if (/^\d+(,\d+)+$/.test(text)) seeds = text.split(',').map(Number);
  else throw new ConfigError(`--seeds must be N, a,b,c or a-b, got ${JSON.stringify(text)}`);
  if (seeds.length === 0 || seeds.length > 1000) throw new ConfigError('--seeds must select between 1 and 1000 seeds');
  if (new Set(seeds).size !== seeds.length) throw new ConfigError('--seeds must be distinct');
  for (const s of seeds) validateBudget({ ...DEFAULT_BUDGET, seed: s });
  return seeds;
}

async function benchmarkCommand(
  values: Values,
  io: CliIO,
  json: boolean,
  emitJson: (v: unknown) => void,
  progress: (line: string) => void,
): Promise<number> {
  const suitePath = values.suite ?? 'benchmarks/suites/public.json';
  const suiteFile = resolve(io.cwd, suitePath);
  let raw: unknown;
  try {
    raw = await readJsonFile(suiteFile);
  } catch (error) {
    throw new ConfigError(`cannot read suite ${suiteFile}: ${describeError(error)}`);
  }
  const suite = parseSuite(raw);
  const spec = await loadSpecFile(resolve(io.cwd, suite.spec), DOMAINS);
  const domain = DOMAINS.get(spec.pack.domain);
  if (!domain) throw new ConfigError(`unknown domain ${spec.pack.domain}`);
  const { seed: _seed, ...budget } = validateBudget({
    seed: DEFAULT_BUDGET.seed,
    maxTrials: intOption(values, 'trials', DEFAULT_BUDGET.maxTrials),
    maxSteps: intOption(values, 'steps', DEFAULT_BUDGET.maxSteps),
    maxDurationMs: intOption(values, 'timeout-ms', DEFAULT_BUDGET.maxDurationMs),
    maxShrinkAttempts: intOption(values, 'shrink-attempts', DEFAULT_BUDGET.maxShrinkAttempts),
  });
  let scenarioPack: Parameters<typeof runBenchmark>[0]['scenarioPack'];
  if (values.scenarios !== undefined) {
    const pack = await loadScenarioPack(resolve(io.cwd, values.scenarios), domain, spec.pack);
    const proposalsDir = resolve(io.cwd, values.proposals ?? join(values.out ?? '.banrye', 'proposals'));
    scenarioPack = { pack, modelCost: await loadPackModelCost(pack, proposalsDir) };
  } else if (values.proposals !== undefined) throw new ConfigError('--proposals applies only with --scenarios');
  const comparators = values.comparators
    ? values.comparators.split(',').map((c) => c.trim())
    : [...COMPARATORS, ...(scenarioPack ? PACK_COMPARATORS : [])].map((c) => c.id);
  let heldout: Parameters<typeof runBenchmark>[0]['heldout'];
  if (values.seal !== undefined || values.freeze !== undefined) {
    if (values.seal === undefined || values.freeze === undefined) throw new ConfigError('--seal and --freeze must be given together');
    const verification = await verifyHeldout(findPackageRoot(), {
      suitePath: suiteFile,
      sealPath: resolve(io.cwd, values.seal),
      freezePath: resolve(io.cwd, values.freeze),
      allowPublic: values['allow-public'] === true,
      allowNonIndependent: values['allow-non-independent'] === true,
    });
    // The suite and spec this run actually loaded must be the sealed / frozen ones (no re-read in between).
    verification.checks.push(
      { id: 'run.suite-is-sealed', ok: canonicalHash(raw) === verification.seal.suite.hash, detail: 'suite loaded for this run equals the sealed suite' },
      { id: 'run.spec-is-frozen', ok: spec.hash === verification.freeze.spec.hash, detail: 'spec loaded for this run equals the frozen spec' },
    );
    if (!verification.checks.every((c) => c.ok)) {
      const failed = verification.checks.filter((c) => !c.ok);
      if (json) emitJson({ exitCode: 1, refused: 'held-out verification failed; benchmark not run', checks: verification.checks });
      else for (const c of failed) io.stderr(`held-out check failed: ${c.id}: ${c.detail}\n`);
      return 1;
    }
    heldout = { sealHash: verification.seal.sealHash, freezeCodeHash: verification.freeze.engine.codeHash, checks: verification.checks, dryRun: values['allow-public'] === true, authorIndependent: verification.suite.authorship?.independent === true };
  }
  const outcome = await runBenchmark({
    suite,
    suitePath: suiteFile,
    suiteHash: canonicalHash(raw),
    spec,
    domain,
    seeds: parseSeeds(values.seeds),
    budget,
    comparators,
    outputRoot: resolve(io.cwd, values.out ?? '.banrye'),
    progress,
    ...(heldout ? { heldout } : {}),
    ...(scenarioPack ? { scenarioPack } : {}),
  });
  const { results } = outcome;
  if (json) {
    emitJson({ benchmarkId: outcome.benchmarkId, dir: outcome.dir, exitCode: outcome.exitCode, aggregates: results.aggregates.map(({ perDefect: _p, ...a }) => a), paired: results.paired, validityProblems: results.validityProblems });
  } else {
    io.stdout(`BANRYE benchmark ${outcome.benchmarkId} (${outcome.evaluation.kind})\n`);
    for (const a of results.aggregates) {
      const m = a.modelCost;
      const cost = m.calls === 0 ? 'no model calls' : `model ${m.calls} call(s), ${m.inputTokens} in / ${m.outputTokens} out (${m.usageSource}), ${m.costUsd.toFixed(4)} USD one-time`;
      io.stdout(`  ${a.comparator.padEnd(14)} detected ${String(a.detectedCells).padStart(4)}/${a.defectCells} cells, ${a.defectsDetectedAnySeed} defects (any seed), control FP ${a.controlFalsePositiveCells}; ${cost}\n`);
    }
    for (const p of results.paired) io.stdout(`  ${p.reference} vs ${p.other}: reference-only ${p.referenceOnly}, other-only ${p.otherOnly}, p=${p.exactSignTestP.toPrecision(3)}\n`);
    for (const v of results.validityProblems) io.stdout(`  VALIDITY: ${v}\n`);
    io.stdout(`report: ${outcome.dir}/report.md\n`);
  }
  return outcome.exitCode;
}

async function heldoutCommand(sub: string | undefined, values: Values, io: CliIO, json: boolean, emitJson: (v: unknown) => void): Promise<number> {
  // Package files (fixtures, held-out index, engine) live under the package root; user paths are relative to cwd.
  const root = findPackageRoot();
  const userPath = (name: string): string => {
    const v = values[name as keyof Values];
    if (typeof v !== 'string' || v.length === 0) throw new ConfigError(`--${name} is required`);
    return resolve(io.cwd, v);
  };
  const outPath = () => {
    if (typeof values.out !== 'string' || values.out.length === 0) throw new ConfigError('--out <file> is required (files are never overwritten)');
    return resolve(io.cwd, values.out);
  };
  switch (sub) {
    case 'freeze': {
      const freeze = await createFreeze(root, userPath('spec'));
      const path = outPath();
      await writeJsonExclusive(path, freeze);
      if (json) emitJson({ exitCode: 0, path, freeze });
      else io.stdout(`freeze written: ${path}\nengine ${freeze.engine.codeHash}\nspec ${freeze.spec.hash}\n`);
      return 0;
    }
    case 'seal': {
      const inputs = await sealInputs(root, userPath('suite'), { allowPublic: values['allow-public'] === true, allowNonIndependent: values['allow-non-independent'] === true });
      if (inputs.findings.length > 0 || inputs.problems.length > 0) {
        if (json) emitJson({ exitCode: 1, sealed: false, findings: inputs.findings, problems: inputs.problems });
        else {
          for (const f of inputs.findings) io.stderr(`lint ${f.file}:${f.line} [${f.rule}] ${f.text}\n`);
          for (const p of inputs.problems) io.stderr(`problem: ${p}\n`);
          io.stderr('nothing sealed\n');
        }
        return 1;
      }
      const seal = await createSeal(root, inputs);
      const path = outPath();
      await writeJsonExclusive(path, seal);
      if (json) emitJson({ exitCode: 0, path, sealHash: seal.sealHash, files: seal.files });
      else io.stdout(`seal written: ${path}\nsealHash ${seal.sealHash}  <- publish this before any run\n`);
      return 0;
    }
    case 'verify': {
      const v = await verifyHeldout(root, { suitePath: userPath('suite'), sealPath: userPath('seal'), freezePath: userPath('freeze'), allowPublic: values['allow-public'] === true, allowNonIndependent: values['allow-non-independent'] === true });
      const code = v.ok ? 0 : 1;
      if (json) emitJson({ exitCode: code, ok: v.ok, sealHash: v.seal.sealHash, checks: v.checks });
      else for (const c of v.checks) io.stdout(`${c.ok ? 'ok  ' : 'FAIL'} ${c.id.padEnd(22)} ${c.detail}\n`);
      return code;
    }
    default:
      throw new ConfigError('usage: banrye heldout freeze|seal|verify (see --help)');
  }
}
