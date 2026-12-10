#!/usr/bin/env node
import { realpathSync } from 'node:fs';
import { resolve } from 'node:path';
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
import { DEFAULT_BUDGET, validateBudget } from '../planner/budget.js';
import { loadSpecFile } from '../specification/load.js';
import { listTargets, resolveTarget } from '../targets/registry.js';

export interface CliIO {
  readonly stdout: (text: string) => void;
  readonly stderr: (text: string) => void;
  readonly cwd: string;
}

const HELP = `banrye — independent software verification engine (M1)
Trust is earned, not assumed.

Usage:
  banrye inspect [--target <ref>] [--json]
  banrye verify  --target <ref> --spec <path> [options]
  banrye replay  --finding <path> [--trace minimized|original] [--timeout-ms N] [--out DIR] [--json]
  banrye audit   --run <run-dir> [--json]
  banrye --help | --version

Targets (M1: repository-owned synthetic fixtures only):
  fixture:rewards, fixture:rewards:<variant>

verify options:
  --seed N                 seed for seeded exploration           (default ${DEFAULT_BUDGET.seed})
  --trials N               max trials, targeted first            (default ${DEFAULT_BUDGET.maxTrials})
  --steps N                max actions per trial                 (default ${DEFAULT_BUDGET.maxSteps})
  --timeout-ms N           wall-clock budget for the run         (default ${DEFAULT_BUDGET.maxDurationMs})
  --shrink-attempts N      max shrink attempts per finding       (default ${DEFAULT_BUDGET.maxShrinkAttempts})
  --strategy S             all | targeted | seeded               (default all)
  --stop-on-first-violation  stop launching trials after the first violating trial
  --out DIR                artifact root                         (default .banrye)
  --json                   machine-readable JSON on stdout (progress goes to stderr)

Exit codes (verify):
  0 completed, all approved rules exercised, no violation observed (bounded scope only)
  1 approved-rule violation observed
  2 partial/blocked execution, or incomplete coverage (rule not exercised / inconclusive)
  3 configuration or internal error
  precedence: 3 > 2 (partial/blocked) > 1 > 2 (incomplete coverage) > 0
Exit codes (replay): 1 reproduced, 0 not reproduced, 2 blocked, 3 invalid input
Exit codes (audit):  0 integrity verified, 1 integrity problems, 3 invalid input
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
  'stop-on-first-violation': { type: 'boolean' },
  out: { type: 'string' },
  finding: { type: 'string' },
  trace: { type: 'string' },
  run: { type: 'string' },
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

async function inspectCommand(values: Values, io: CliIO, json: boolean, emitJson: (v: unknown) => void): Promise<number> {
  if (values.target === undefined) {
    const targets = listTargets().map((t) => ({ ref: t.ref, domain: t.domain, variant: t.variant, description: t.description }));
    if (json) emitJson({ targets });
    else for (const t of targets) io.stdout(`${t.ref.padEnd(36)} ${t.description}\n`);
    return 0;
  }
  const result = await inspectTarget(resolveTarget(values.target), DOMAINS, listTargets());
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
  const target = resolveTarget(requireOption(values, 'target'));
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
  const domain = DOMAINS.get(spec.pack.domain);
  if (!domain) throw new ConfigError(`unknown domain ${spec.pack.domain}`);

  const outcome = await runVerification({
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
      rules: report.rules.map((r) => ({ ruleId: r.ruleId, status: r.status, exercisedChecks: r.exercisedChecks, violations: r.counts.violated, inconclusive: r.counts.inconclusive })),
      findings: report.findings.map((f, i) => ({ ...f, path: outcome.findingPaths[i] })),
      artifacts: { manifest: `${outcome.runDir}/manifest.json`, report: `${outcome.runDir}/report.json`, summary: `${outcome.runDir}/summary.md` },
    });
  } else {
    io.stdout(`BANRYE verify ${target.ref} — ${spec.pack.id}@${spec.pack.version} (seed ${budget.seed})\n`);
    io.stdout(`execution: ${report.executionStatus} (${report.terminationReason}); outcome: ${report.outcome}\n`);
    io.stdout(`trials: ${report.trials.executed.targeted} targeted + ${report.trials.executed.seeded} seeded executed\n`);
    for (const r of report.rules) {
      io.stdout(`  ${r.ruleId.padEnd(8)} ${r.status.padEnd(22)} checks=${r.exercisedChecks} violations=${r.counts.violated} inconclusive=${r.counts.inconclusive}\n`);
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
    resolveTarget,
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
