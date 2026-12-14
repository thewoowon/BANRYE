import { readFile } from 'node:fs/promises';
import { join, relative, resolve } from 'node:path';
import { ConfigError } from '../core/errors.js';
import { canonicalHash } from '../core/canonical-json.js';
import { parseSuite, type Suite } from '../benchmark/suite.js';
import { FREEZE_SCHEMA, SEAL_SCHEMA, freezeSchema, lintVariantSource, sealHashOf, sealSchema, type Freeze, type SafetyFinding, type Seal } from '../benchmark/heldout.js';
import { readJsonFile } from '../evidence/store.js';
import { HELDOUT_PREFIX, resolveTarget, type TargetEntry } from '../targets/registry.js';
import { engineCodeIdentity, engineVersion, fileHash, gitHead } from './environment.js';

/** Fixture files whose change after the freeze would alter every variant's behaviour. */
export const FROZEN_FIXTURE_FILES = ['fixtures/rewards/service.ts', 'fixtures/rewards/adapter.ts', 'fixtures/rewards/reference-model.ts'] as const;
export const HELDOUT_INDEX = 'fixtures/rewards/heldout/index.ts';

export interface HeldoutCheck {
  readonly id: string;
  readonly ok: boolean;
  readonly detail: string;
}

async function hashFiles(root: string, paths: readonly string[]): Promise<{ path: string; sha256: string }[]> {
  const out: { path: string; sha256: string }[] = [];
  for (const path of [...new Set(paths)].sort()) {
    const h = await fileHash(resolve(root, path));
    if (h === null) throw new ConfigError(`file not found: ${path}`);
    out.push({ path, sha256: h });
  }
  return out;
}

/** Engine identity + spec + frozen fixture files, recorded before a held-out submission is opened. */
export async function createFreeze(root: string, specPath: string): Promise<Freeze> {
  const code = await engineCodeIdentity(root);
  if (code.codeHash === null) throw new ConfigError('engine code hash unavailable; build the engine before freezing');
  const specRel = relative(root, resolve(root, specPath));
  const spec = await readJsonFile(join(root, specRel)).catch(() => {
    throw new ConfigError(`cannot read spec ${specRel}`);
  });
  return freezeSchema.parse({
    schemaVersion: FREEZE_SCHEMA,
    createdAt: new Date().toISOString(),
    engine: { name: 'banrye', version: engineVersion(root), codeHash: code.codeHash, codeRoot: code.codeRoot },
    gitHead: gitHead(root),
    spec: { path: specRel, hash: canonicalHash(spec) },
    fixtureFiles: await hashFiles(root, FROZEN_FIXTURE_FILES),
    note: 'Recorded before the held-out submission is opened. Any later change to the engine, the spec or these fixture files invalidates a held-out run (banrye heldout verify).',
  });
}

export interface SealInputs {
  readonly suite: Suite;
  readonly suiteHash: string;
  readonly suitePath: string;
  readonly files: string[];
  readonly findings: SafetyFinding[];
  readonly problems: string[];
}

/**
 * What a held-out suite may deviate from the strict protocol, each explicit and labelled in results:
 * allowPublic = rehearse on public targets (dry run); allowNonIndependent = the defect author declares
 * they are NOT independent of the engine author (e.g. an LLM of the same family; ADR-0013).
 */
export interface HeldoutPolicy {
  readonly allowPublic?: boolean;
  readonly allowNonIndependent?: boolean;
}

/** Resolves a suite's sealed file set and lints every held-out variant source. */
export async function sealInputs(root: string, suitePath: string, policy: HeldoutPolicy = {}, targets: (ref: string) => TargetEntry = resolveTarget): Promise<SealInputs> {
  const allowPublic = policy.allowPublic ?? false;
  const suiteRel = relative(root, resolve(root, suitePath));
  const raw = await readJsonFile(join(root, suiteRel)).catch(() => {
    throw new ConfigError(`cannot read suite ${suiteRel}`);
  });
  const suite = parseSuite(raw);
  const files = [suiteRel, HELDOUT_INDEX];
  const findings: SafetyFinding[] = [];
  const problems: string[] = [];
  for (const d of suite.defects) {
    const entry = targets(d.target);
    if (!entry.variant.startsWith(HELDOUT_PREFIX)) {
      if (!allowPublic) problems.push(`${d.target} is not a held-out target (fixture:rewards:${HELDOUT_PREFIX}<name>)`);
      continue;
    }
    const file = entry.sourceFiles.at(-1) as string;
    files.push(file);
    findings.push(...lintVariantSource(file, await readFile(resolve(root, file), 'utf8')));
  }
  if (!allowPublic) {
    if (!suite.authorship) problems.push('suite.authorship is missing: results would not be held-out');
    else if (!suite.authorship.independent && !policy.allowNonIndependent) {
      problems.push('suite.authorship.independent is not true: results would not be held-out (use --allow-non-independent to run as a labelled non-independent held-out)');
    } else if (suite.authorship.independent && policy.allowNonIndependent) {
      problems.push('--allow-non-independent given but suite.authorship.independent is true: declare one or the other');
    }
  }
  return { suite, suiteHash: canonicalHash(raw), suitePath: suiteRel, files, findings, problems };
}

export async function createSeal(root: string, inputs: SealInputs): Promise<Seal> {
  const files = await hashFiles(root, inputs.files);
  return sealSchema.parse({
    schemaVersion: SEAL_SCHEMA,
    createdAt: new Date().toISOString(),
    suite: { path: inputs.suitePath, id: inputs.suite.id, version: inputs.suite.version, hash: inputs.suiteHash },
    files,
    sealHash: sealHashOf(inputs.suiteHash, files),
    note: 'Publish sealHash before anyone runs the engine on this suite. Any byte change to the suite, the held-out index or a variant changes it.',
  });
}

/** Re-derives the seal and compares engine/spec/fixtures with the freeze. Never throws on mismatch: every check is reported. */
export async function verifyHeldout(
  root: string,
  args: { suitePath: string; sealPath: string; freezePath: string; allowPublic?: boolean; allowNonIndependent?: boolean; targets?: (ref: string) => TargetEntry },
): Promise<{ ok: boolean; checks: HeldoutCheck[]; seal: Seal; freeze: Freeze; suite: Suite }> {
  const seal = sealSchema.parse(await readJsonFile(resolve(root, args.sealPath)).catch((e: unknown) => {
    throw new ConfigError(`cannot read seal: ${String(e)}`);
  }));
  const freeze = freezeSchema.parse(await readJsonFile(resolve(root, args.freezePath)).catch((e: unknown) => {
    throw new ConfigError(`cannot read freeze: ${String(e)}`);
  }));
  const policy: HeldoutPolicy = { allowPublic: args.allowPublic ?? false, allowNonIndependent: args.allowNonIndependent ?? false };
  const inputs = await sealInputs(root, args.suitePath, policy, args.targets);
  const checks: HeldoutCheck[] = [];
  const add = (id: string, ok: boolean, detail: string) => checks.push({ id, ok, detail });

  add('seal.integrity', seal.sealHash === sealHashOf(seal.suite.hash, seal.files), 'seal file is internally consistent');
  let current: { path: string; sha256: string }[] = [];
  try {
    current = await hashFiles(root, inputs.files);
  } catch (error) {
    add('seal.files-present', false, String(error));
  }
  const recomputed = sealHashOf(inputs.suiteHash, current);
  add('seal.matches', recomputed === seal.sealHash, recomputed === seal.sealHash ? `sealHash ${seal.sealHash}` : `recomputed ${recomputed} != sealed ${seal.sealHash}`);
  const sealedPaths = new Set(seal.files.map((f) => f.path));
  const missing = inputs.files.filter((f) => !sealedPaths.has(f));
  add('seal.covers-all-files', missing.length === 0, missing.length === 0 ? `${seal.files.length} files` : `not sealed: ${missing.join(', ')}`);

  const code = await engineCodeIdentity(root);
  add('freeze.engine', code.codeHash === freeze.engine.codeHash, code.codeHash === freeze.engine.codeHash ? `engine ${code.codeHash}` : `engine changed since freeze: ${code.codeHash} != ${freeze.engine.codeHash}`);
  const specHash = canonicalHash(await readJsonFile(join(root, freeze.spec.path)));
  // Suite spec paths are package-root relative (as in benchmarks/suites/public.json).
  const sameSpec = relative(root, resolve(root, inputs.suite.spec)) === freeze.spec.path;
  add('freeze.spec', specHash === freeze.spec.hash && sameSpec, `spec ${freeze.spec.path} ${specHash === freeze.spec.hash ? 'unchanged' : 'changed'}${sameSpec ? '' : `; suite uses ${inputs.suite.spec}`}`);
  const fixtures = await hashFiles(root, freeze.fixtureFiles.map((f) => f.path));
  const changed = fixtures.filter((f) => freeze.fixtureFiles.find((x) => x.path === f.path)?.sha256 !== f.sha256).map((f) => f.path);
  add('freeze.fixtures', changed.length === 0, changed.length === 0 ? 'frozen fixture files unchanged' : `changed since freeze: ${changed.join(', ')}`);

  add('safety.lint', inputs.findings.length === 0, inputs.findings.length === 0 ? 'no findings (lint only; human review still required)' : inputs.findings.map((f) => `${f.file}:${f.line} ${f.rule}`).join('; '));
  const accepted = args.allowPublic
    ? 'public targets allowed (dry run)'
    : args.allowNonIndependent
      ? 'all defects are held-out targets; author declares they are NOT independent of the engine author'
      : 'all defects are held-out targets; author attests independence';
  add('suite.heldout', inputs.problems.length === 0, inputs.problems.length === 0 ? accepted : inputs.problems.join('; '));
  return { ok: checks.every((c) => c.ok), checks, seal, freeze, suite: inputs.suite };
}
