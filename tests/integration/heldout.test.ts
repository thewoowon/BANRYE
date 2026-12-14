import { describe, expect, it } from 'vitest';
import { access, readFile, readdir, writeFile } from 'node:fs/promises';
import { isAbsolute, join } from 'node:path';
import { main } from '../../src/cli/main.js';
import { ConfigError } from '../../src/core/errors.js';
import { canonicalHash } from '../../src/core/canonical-json.js';
import { createFreeze, createSeal, sealInputs, verifyHeldout } from '../../src/application/heldout.js';
import { findPackageRoot } from '../../src/application/environment.js';
import { runBenchmark } from '../../src/application/benchmark.js';
import { parseSuite } from '../../src/benchmark/suite.js';
import { rewardsDomain } from '../../src/domains/rewards/index.js';
import { heldoutEntries, resolveTarget, type TargetEntry } from '../../src/targets/registry.js';
import { DuplicateCreditService } from '../../fixtures/rewards/variants/duplicate-credit.js';
import { RewardsService } from '../../fixtures/rewards/service.js';
import { SPEC_PATH, earn, loadedSpec, tempOut } from '../helpers/fixtures.js';
import publicSuite from '../../benchmarks/suites/public.json' with { type: 'json' };

const root = findPackageRoot();
const dupWitness = publicSuite.defects.find((d) => d.target === 'fixture:rewards:duplicate-credit')!.witness;
const CLEAN_VARIANT = `import { RewardsService, type ServiceResult } from '../../service.js';
export class ProbeService extends RewardsService {
  override earn(storeId: string, accountId: string, amount: number, requestKey: string): ServiceResult {
    return super.earn(storeId, accountId, amount, requestKey);
  }
}
`;
const authorship = {
  author: 'test',
  independent: true,
  materialsRead: ['docs/rewards-domain.md'],
  attestation: 'test fixture',
};

/** A held-out submission whose variant source lives in a temp dir (the registry stays untouched). */
async function submission(opts: { variantSource?: string; suite?: Record<string, unknown> } = {}) {
  const dir = await tempOut('banrye-heldout-');
  const variantFile = join(dir, 'probe.ts');
  await writeFile(variantFile, opts.variantSource ?? CLEAN_VARIANT);
  const [base] = heldoutEntries({ probe: { service: DuplicateCreditService, file: 'fixtures/rewards/heldout/variants/probe.ts', description: 'probe' } });
  const entry: TargetEntry = { ...base!, sourceFiles: [...base!.sourceFiles.slice(0, -1), variantFile] };
  const targets = (ref: string) => (ref === entry.ref ? entry : resolveTarget(ref));
  const suite = {
    schemaVersion: 'banrye.suite/v1', id: 'heldout-test', version: '1.0.0', description: 'test', spec: SPEC_PATH,
    controls: ['fixture:rewards'], authorship,
    defects: [{ target: entry.ref, defectClass: 'idempotency', primaryRule: 'INV-002', expectedRules: ['INV-002', 'INV-003'], witness: dupWitness, provenance: 'test' }],
    ...opts.suite,
  };
  const suitePath = join(dir, 'suite.json');
  await writeFile(suitePath, JSON.stringify(suite, null, 2));
  return { dir, variantFile, suitePath, targets, entry };
}

async function sealed(opts: Parameters<typeof submission>[0] = {}) {
  const s = await submission(opts);
  const inputs = await sealInputs(root, s.suitePath, {}, s.targets);
  expect(inputs.findings).toEqual([]);
  expect(inputs.problems).toEqual([]);
  const seal = await createSeal(root, inputs);
  const freeze = await createFreeze(root, SPEC_PATH);
  const sealPath = join(s.dir, 'seal.json');
  const freezePath = join(s.dir, 'freeze.json');
  await writeFile(sealPath, JSON.stringify(seal));
  await writeFile(freezePath, JSON.stringify(freeze));
  const verify = () => verifyHeldout(root, { suitePath: s.suitePath, sealPath, freezePath, targets: s.targets });
  return { ...s, seal, freeze, sealPath, freezePath, verify };
}

const failed = (v: { checks: { id: string; ok: boolean }[] }) => v.checks.filter((c) => !c.ok).map((c) => c.id);

describe('held-out registration', () => {
  it('composes fixture:rewards:heldout-<name> entries that run the submitted service', async () => {
    const [e] = heldoutEntries({ 'my-defect-2': { service: RewardsService, file: 'fixtures/rewards/heldout/variants/my-defect-2.ts', description: 'neutral' } });
    expect(e).toMatchObject({ ref: 'fixture:rewards:heldout-my-defect-2', variant: 'heldout-my-defect-2', domain: 'rewards', description: 'Held-out variant (sealed submission): neutral' });
    expect(e!.sourceFiles.at(-1)).toBe('fixtures/rewards/heldout/variants/my-defect-2.ts');
    const session = await e!.createAdapter().createSession(rewardsDomain.initialState(), new AbortController().signal);
    expect(await session.execute(earn('s1', 'a1', 10, 'k1'))).toMatchObject({ status: 'ok' });
    await session.close();
  });

  it.each([
    ['Bad_Name', 'fixtures/rewards/heldout/variants/x.ts'],
    ['ok', 'fixtures/rewards/variants/duplicate-credit.ts'],
    ['ok', 'fixtures/rewards/heldout/variants/../../service.ts'],
    ['ok', '/tmp/x.ts'],
  ])('rejects name %s / file %s', (name, file) => {
    expect(() => heldoutEntries({ [name]: { service: RewardsService, file, description: 'x' } })).toThrow(ConfigError);
  });

  it('the shipped held-out index is empty until an independent author submits', () => {
    expect(heldoutEntries({})).toEqual([]);
  });
});

describe('seal inputs', () => {
  it('lints each held-out variant and refuses non-independent or public suites', async () => {
    const bad = await submission({ variantSource: `${CLEAN_VARIANT}const t = Date.now();\n` });
    const inputs = await sealInputs(root, bad.suitePath, {}, bad.targets);
    expect(inputs.findings.map((f) => f.rule)).toEqual(['nondeterminism']);
    expect(inputs.files).toContain(bad.variantFile);

    const notIndependent = await submission({ suite: { authorship: { ...authorship, independent: false } } });
    expect((await sealInputs(root, notIndependent.suitePath, {}, notIndependent.targets)).problems.join()).toMatch(/independent is not true/);
    expect((await sealInputs(root, notIndependent.suitePath, { allowNonIndependent: true }, notIndependent.targets)).problems).toEqual([]);
    // The flag never relaxes the held-out-target rule, and cannot be combined with a claim of independence.
    const pubNonIndependent = await submission({ suite: { authorship: { ...authorship, independent: false }, defects: publicSuite.defects.slice(0, 1) } });
    expect((await sealInputs(root, pubNonIndependent.suitePath, { allowNonIndependent: true }, pubNonIndependent.targets)).problems.join()).toMatch(/not a held-out target/);
    const independent = await submission();
    expect((await sealInputs(root, independent.suitePath, { allowNonIndependent: true }, independent.targets)).problems.join()).toMatch(/declare one or the other/);
    const noAuthorship = await submission({ suite: { authorship: undefined } });
    expect((await sealInputs(root, noAuthorship.suitePath, { allowNonIndependent: true }, noAuthorship.targets)).problems.join()).toMatch(/authorship is missing/);

    const pub = await submission({ suite: { defects: publicSuite.defects.slice(0, 1) } });
    expect((await sealInputs(root, pub.suitePath, {}, pub.targets)).problems.join()).toMatch(/not a held-out target/);
    expect((await sealInputs(root, pub.suitePath, { allowPublic: true }, pub.targets)).problems).toEqual([]);
  });
});

describe('heldout verify', () => {
  it('passes on an untouched submission and engine', async () => {
    const s = await sealed();
    const v = await s.verify();
    expect(failed(v)).toEqual([]);
    expect(v.checks.map((c) => c.id)).toEqual(['seal.integrity', 'seal.matches', 'seal.covers-all-files', 'freeze.engine', 'freeze.spec', 'freeze.fixtures', 'safety.lint', 'suite.heldout']);
    expect(s.seal.files.map((f) => f.path)).toContain(s.variantFile);
  });

  it('detects a one-byte change to a sealed variant or to the suite', async () => {
    const s = await sealed();
    await writeFile(s.variantFile, `${CLEAN_VARIANT} `);
    expect(failed(await s.verify())).toEqual(['seal.matches']);

    const t = await sealed();
    const suite = JSON.parse(await readFile(t.suitePath, 'utf8')) as { description: string };
    await writeFile(t.suitePath, JSON.stringify({ ...suite, description: 'test.' }));
    expect(failed(await t.verify())).toEqual(['seal.matches']);
  });

  it('detects an engine, spec or frozen-fixture change since the freeze', async () => {
    const zero = `sha256:${'0'.repeat(64)}`;
    for (const [mutate, expected] of [
      [(f: Record<string, any>) => (f.engine.codeHash = zero), 'freeze.engine'],
      [(f: Record<string, any>) => (f.spec.hash = zero), 'freeze.spec'],
      [(f: Record<string, any>) => (f.fixtureFiles[0].sha256 = zero), 'freeze.fixtures'],
    ] as const) {
      const s = await sealed();
      const freeze = JSON.parse(JSON.stringify(s.freeze)) as Record<string, any>;
      mutate(freeze);
      await writeFile(s.freezePath, JSON.stringify(freeze));
      expect(failed(await s.verify())).toEqual([expected]);
    }
  });

  it('detects a suite that uses another spec than the frozen one (paths compared after normalisation)', async () => {
    expect(failed(await (await sealed({ suite: { spec: './benchmarks/../fixtures/rewards/spec.json' } })).verify())).toEqual([]);
    expect(failed(await (await sealed({ suite: { spec: 'fixtures/rewards/other-spec.json' } })).verify())).toEqual(['freeze.spec']);
  });

  it('detects a tampered seal: edited hash, or a seal that omits a file', async () => {
    const s = await sealed();
    await writeFile(s.sealPath, JSON.stringify({ ...s.seal, sealHash: `sha256:${'1'.repeat(64)}` }));
    expect(failed(await s.verify())).toEqual(['seal.integrity', 'seal.matches']);

    const t = await sealed();
    const files = t.seal.files.filter((f) => f.path !== t.variantFile);
    const { sealHashOf } = await import('../../src/benchmark/heldout.js');
    await writeFile(t.sealPath, JSON.stringify({ ...t.seal, files, sealHash: sealHashOf(t.seal.suite.hash, files) }));
    expect(failed(await t.verify())).toEqual(['seal.matches', 'seal.covers-all-files']);
  });
});

describe('evaluation statement', () => {
  const budget = { maxTrials: 10, maxSteps: 8, maxDurationMs: 20_000, maxShrinkAttempts: 50 };
  it('labels a sealed independent run "first run", then every later run with the same seal "re-run (post-hoc)"', async () => {
    const raw = { ...JSON.parse(JSON.stringify(publicSuite)), authorship, defects: publicSuite.defects.slice(0, 1) };
    const out = await tempOut();
    const heldout = { sealHash: `sha256:${'a'.repeat(64)}`, freezeCodeHash: `sha256:${'b'.repeat(64)}`, checks: [], dryRun: false, authorIndependent: true };
    const run = () => runBenchmark({ suite: parseSuite(raw), suiteHash: canonicalHash(raw), suitePath: '(test)', spec: loadedSpec(), domain: rewardsDomain, seeds: [1], budget, comparators: ['A-targeted'], outputRoot: out, heldout });
    const first = await run();
    expect(first.evaluation.kind).toBe('held-out, sealed, first run');
    const report = await readFile(join(first.dir, 'report.md'), 'utf8');
    expect(report).toMatch(/\*\*held-out, sealed, first run\.\*\*/);
    expect(report).toMatch(/Only the defects were written independently/);
    const second = await run();
    expect(second.evaluation.kind).toBe('held-out, sealed, re-run #1 (post-hoc)');
    const manifest = JSON.parse(await readFile(join(second.dir, 'manifest.json'), 'utf8')) as { heldout: { priorRunsWithSameSeal: number }; authorship: unknown };
    expect(manifest.heldout.priorRunsWithSameSeal).toBe(1);
    expect(manifest.authorship).toEqual(authorship);
    // A different seal starts its own count.
    const other = await runBenchmark({ suite: parseSuite(raw), suiteHash: canonicalHash(raw), suitePath: '(test)', spec: loadedSpec(), domain: rewardsDomain, seeds: [1], budget, comparators: ['A-targeted'], outputRoot: out, heldout: { ...heldout, sealHash: `sha256:${'c'.repeat(64)}` } });
    expect(other.evaluation.kind).toBe('held-out, sealed, first run');
    // A dry run stays a dry run even if the suite claims independent authorship.
    const dry = await runBenchmark({ suite: parseSuite(raw), suiteHash: canonicalHash(raw), suitePath: '(test)', spec: loadedSpec(), domain: rewardsDomain, seeds: [1], budget, comparators: ['A-targeted'], outputRoot: out, heldout: { ...heldout, sealHash: `sha256:${'d'.repeat(64)}`, dryRun: true } });
    expect(dry.evaluation.kind).toBe('held-out procedure dry run, not blind');
  });

  it('labels a non-independent author explicitly and never as an independent held-out run (ADR-0013)', async () => {
    const llm = { author: 'LLM subagent', independent: false, materialsRead: ['docs/rewards-domain.md'], attestation: 'same model family as the engine author' };
    const raw = { ...JSON.parse(JSON.stringify(publicSuite)), authorship: llm, defects: publicSuite.defects.slice(0, 1) };
    const out = await tempOut();
    const heldout = { sealHash: `sha256:${'e'.repeat(64)}`, freezeCodeHash: `sha256:${'b'.repeat(64)}`, checks: [], dryRun: false, authorIndependent: false };
    const run = () => runBenchmark({ suite: parseSuite(raw), suiteHash: canonicalHash(raw), suitePath: '(test)', spec: loadedSpec(), domain: rewardsDomain, seeds: [1], budget, comparators: ['A-targeted'], outputRoot: out, heldout });
    const first = await run();
    expect(first.evaluation.kind).toBe('held-out, sealed, non-independent author, first run');
    expect(first.evaluation.note).toMatch(/NOT independent/);
    const report = await readFile(join(first.dir, 'report.md'), 'utf8');
    expect(report).toMatch(/not by an independent party/);
    expect(report).not.toMatch(/Only the defects were written independently/);
    expect((await run()).evaluation.kind).toBe('held-out, sealed, non-independent author, re-run #1 (post-hoc)');
    // A suite that claims independence but was verified as non-independent is still labelled non-independent.
    const claimed = { ...raw, authorship: { ...llm, independent: true } };
    const mixed = await runBenchmark({ suite: parseSuite(claimed), suiteHash: canonicalHash(claimed), suitePath: '(test)', spec: loadedSpec(), domain: rewardsDomain, seeds: [1], budget, comparators: ['A-targeted'], outputRoot: out, heldout: { ...heldout, sealHash: `sha256:${'f'.repeat(64)}` } });
    expect(mixed.evaluation.kind).toMatch(/non-independent author/);
  });
});

async function cli(args: string[]) {
  let stdout = '';
  let stderr = '';
  const code = await main(args, { stdout: (t) => (stdout += t), stderr: (t) => (stderr += t), cwd: process.cwd() });
  return { code, stdout, stderr };
}

describe('CLI held-out procedure (dry run on public targets)', () => {
  it('freeze -> seal -> verify -> sealed benchmark; refuses after tampering; never overwrites', async () => {
    const dir = await tempOut('banrye-heldout-cli-');
    const suitePath = join(dir, 'suite.json');
    const raw = { ...JSON.parse(JSON.stringify(publicSuite)), defects: publicSuite.defects.filter((d) => d.target === 'fixture:rewards:duplicate-credit') };
    await writeFile(suitePath, JSON.stringify(raw, null, 2));
    const freeze = join(dir, 'freeze.json');
    const seal = join(dir, 'seal.json');

    expect((await cli(['heldout', 'freeze', '--spec', SPEC_PATH, '--out', freeze])).code).toBe(0);
    expect((await cli(['heldout', 'freeze', '--spec', SPEC_PATH, '--out', freeze])).code).toBe(3); // exclusive write

    // Public, non-independent suite: refused without --allow-public, nothing written.
    const refused = await cli(['heldout', 'seal', '--suite', suitePath, '--out', seal]);
    expect(refused.code).toBe(1);
    expect(refused.stderr).toMatch(/not a held-out target/);
    await expect(access(seal)).rejects.toThrow();

    const s = await cli(['heldout', 'seal', '--suite', suitePath, '--out', seal, '--allow-public', '--json']);
    expect(s.code).toBe(0);
    const { sealHash } = JSON.parse(s.stdout) as { sealHash: string };

    const v = await cli(['heldout', 'verify', '--suite', suitePath, '--seal', seal, '--freeze', freeze, '--allow-public', '--json']);
    expect(v.code).toBe(0);
    expect(JSON.parse(v.stdout)).toMatchObject({ ok: true, sealHash });
    expect((await cli(['heldout', 'verify', '--suite', suitePath, '--seal', seal, '--freeze', freeze])).code).toBe(1); // without --allow-public

    const out = join(dir, 'out');
    const bench = ['benchmark', '--suite', suitePath, '--seal', seal, '--freeze', freeze, '--allow-public', '--seeds', '1', '--trials', '10', '--steps', '8', '--comparators', 'A-targeted', '--out', out];
    const b = await cli([...bench, '--json']);
    expect(b.code).toBe(0);
    const { dir: benchDir } = JSON.parse(b.stdout) as { dir: string };
    const manifest = JSON.parse(await readFile(join(benchDir, 'manifest.json'), 'utf8')) as { evaluation: { kind: string }; heldout: { sealHash: string; dryRun: boolean; priorRunsWithSameSeal: number; checks: { id: string }[] } };
    expect(manifest.evaluation.kind).toBe('held-out procedure dry run, not blind');
    expect(manifest.heldout).toMatchObject({ sealHash, dryRun: true, priorRunsWithSameSeal: 0 });
    expect(manifest.heldout.checks.map((c) => c.id)).toContain('run.suite-is-sealed');
    const recorded = JSON.parse(await readFile(join(benchDir, 'manifest.json'), 'utf8')) as { suite: { path: string }; spec: { path: string } };
    expect(recorded.spec.path).toBe('fixtures/rewards/spec.json');
    expect(isAbsolute(recorded.suite.path)).toBe(false); // suite lives outside the root: recorded relative, not absolute
    expect(recorded.suite.path.endsWith('/suite.json') || recorded.suite.path === 'suite.json').toBe(true);
    const text = await cli(bench);
    expect(text.stdout).toMatch(/\(held-out procedure dry run, not blind\)/);

    // Tamper with the sealed suite: the benchmark refuses before running anything.
    await writeFile(suitePath, JSON.stringify({ ...raw, description: `${raw.description} ` }));
    const before = await readdir(join(out, 'benchmarks'));
    const t = await cli(bench);
    expect(t.code).toBe(1);
    expect(t.stderr).toMatch(/held-out check failed: seal\.matches/);
    expect(await readdir(join(out, 'benchmarks'))).toEqual(before);

    expect((await cli(['benchmark', '--suite', suitePath, '--seal', seal])).code).toBe(3); // --freeze missing
  });
});
