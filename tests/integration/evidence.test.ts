import { describe, expect, it } from 'vitest';
import { readFile, readdir, writeFile, mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { rewardsDomain } from '../../src/domains/rewards/index.js';
import { runVerification } from '../../src/application/verify.js';
import { resolveTarget } from '../../src/targets/registry.js';
import { auditRun } from '../../src/evidence/integrity.js';
import { findingSchema, manifestSchema, reportSchema } from '../../src/evidence/schemas.js';
import { writeJsonExclusive } from '../../src/evidence/store.js';
import { canonicalHash } from '../../src/core/canonical-json.js';
import { budget, loadedSpec, tempOut } from '../helpers/fixtures.js';

async function producedRun() {
  return runVerification({
    spec: loadedSpec(),
    domain: rewardsDomain,
    target: resolveTarget('fixture:rewards:duplicate-credit'),
    budget: budget({ maxTrials: 30 }),
    strategies: { targeted: true, seeded: true },
    stopOnFirstViolation: false,
    outputRoot: await tempOut(),
  });
}
const readJson = async (p: string) => JSON.parse(await readFile(p, 'utf8')) as unknown;

describe('evidence artifacts (G11)', () => {
  it('writes schema-valid manifest, report, findings and summary with provenance', async () => {
    const outcome = await producedRun();
    const files = (await readdir(outcome.runDir)).sort();
    expect(files).toEqual(['findings', 'manifest.json', 'report.json', 'summary.md']);
    const manifest = manifestSchema.parse(await readJson(join(outcome.runDir, 'manifest.json')));
    reportSchema.parse(await readJson(join(outcome.runDir, 'report.json')));
    const finding = findingSchema.parse(await readJson(outcome.findingPaths[0]!));
    expect(manifest.engine).toEqual({ name: 'banrye', version: '0.1.0', codeHash: expect.stringMatching(/^sha256:[0-9a-f]{64}$/), codeRoot: 'src' });
    expect(finding.engine).toEqual(manifest.engine);
    expect(manifest.target).toMatchObject({ ref: 'fixture:rewards:duplicate-credit', execution: 'in-process-trusted-fixture' });
    expect(manifest.target.contentHash).toMatch(/^sha256:/);
    expect(manifest.target.sourceFiles.map((f) => f.path)).toContain('fixtures/rewards/variants/duplicate-credit.ts');
    expect(manifest.spec.hash).toMatch(/^sha256:/);
    expect(manifest.dependencies.lockHash).toMatch(/^sha256:/);
    expect(manifest.environment).toEqual({ allowlist: [], captured: {} });
    expect(manifest.initialStateHash).toBe(canonicalHash(manifest.initialState));
    expect(manifest.strategies.generator).toMatchObject({ name: 'fast-check', seed: 42 });
    expect(finding.runId).toBe(manifest.runId);
    expect(finding.original.actions.length).toBeGreaterThan(0);
    expect(finding.minimized.observationsHash).toMatch(/^sha256:/);
  });

  it('audit verifies hashes and detects tampering, removal and unlisted findings', async () => {
    const outcome = await producedRun();
    expect(await auditRun(outcome.runDir)).toMatchObject({ ok: true, issues: [] });

    // Whitespace-only reformatting does not change canonical hashes.
    const reportPath = join(outcome.runDir, 'report.json');
    const report = await readJson(reportPath);
    await writeFile(reportPath, JSON.stringify(report));
    expect((await auditRun(outcome.runDir)).ok).toBe(true);

    // Semantic tampering is detected.
    const findingPath = outcome.findingPaths[0]!;
    const finding = (await readJson(findingPath)) as { minimized: { actions: { input: { amount: number } }[] } };
    finding.minimized.actions[0]!.input.amount = 1;
    await writeFile(findingPath, JSON.stringify(finding, null, 2));
    await writeFile(join(outcome.runDir, 'findings', 'F99-extra.json'), '{}');
    const audit = await auditRun(outcome.runDir);
    expect(audit.ok).toBe(false);
    expect(audit.issues.map((i) => i.path)).toEqual(expect.arrayContaining([`findings/F01-INV-002.json`, 'findings/F99-extra.json']));
  });

  it('never silently overwrites evidence', async () => {
    const outcome = await producedRun();
    await expect(writeJsonExclusive(join(outcome.runDir, 'report.json'), { replaced: true })).rejects.toThrow(/EEXIST/);
    const dir = await tempOut();
    await mkdir(join(dir, 'x'));
    await expect(writeJsonExclusive(join(dir, 'x', 'a.json'), 1).then(() => writeJsonExclusive(join(dir, 'x', 'a.json'), 2))).rejects.toThrow(/EEXIST/);
    expect(await readJson(join(dir, 'x', 'a.json'))).toBe(1);
    // No temp files are left behind.
    expect(await readdir(join(dir, 'x'))).toEqual(['a.json']);
  });

  it('two runs produce two distinct run directories', async () => {
    const a = await producedRun();
    const b = await producedRun();
    expect(a.runDir).not.toBe(b.runDir);
  });

  it('artifacts contain no environment variables', async () => {
    process.env['BANRYE_TEST_SECRET'] = 'do-not-leak-7f3a';
    try {
      const outcome = await producedRun();
      for (const f of ['manifest.json', 'report.json', 'summary.md']) {
        expect(await readFile(join(outcome.runDir, f), 'utf8')).not.toContain('do-not-leak-7f3a');
      }
      expect(await readFile(outcome.findingPaths[0]!, 'utf8')).not.toContain('do-not-leak-7f3a');
    } finally {
      delete process.env['BANRYE_TEST_SECRET'];
    }
  });
});

describe('target log evidence (ADR-0019)', () => {
  it('a target that offers logs gets target-logs/ for its finding trials and non-clean trials, hashed and audited', async () => {
    const base = resolveTarget('fixture:rewards:duplicate-credit');
    let session = 0;
    const target = {
      ...base,
      createAdapter: () => {
        const inner = base.createAdapter();
        return {
          createSession: async (i: unknown, sig: AbortSignal) => {
            const s = await inner.createSession(i, sig);
            const n = ++session;
            return {
              observe: () => s.observe(),
              execute: (a: Parameters<typeof s.execute>[0]) => s.execute(a),
              close: () => s.close(),
              captureLog: async () => ({ source: 'test', from: 'f', to: 't', truncated: false, note: '', text: `session ${n}\n` }),
            };
          },
        };
      },
    };
    const outcome = await runVerification({
      spec: loadedSpec(),
      domain: rewardsDomain,
      target,
      budget: budget({ maxTrials: 30 }),
      strategies: { targeted: true, seeded: true },
      stopOnFirstViolation: false,
      outputRoot: await tempOut(),
    });
    expect(outcome.findings.length).toBeGreaterThan(0);
    const logs = outcome.manifest.artifacts.filter((a) => a.path.startsWith('target-logs/'));
    expect(logs.map((a) => a.path)).toContain('target-logs/index.json');
    const index = (await readJson(join(outcome.runDir, 'target-logs/index.json'))) as { entries: { label: string; file: string | null }[] };
    const labels = index.entries.map((e) => e.label);
    for (const f of outcome.findings) {
      expect(labels).toContain(`${f.findingId}.replay`);
      const origin = outcome.report.trials.list.find((t) => t.violatedRules.includes(f.rule.id));
      expect(labels).toContain(origin!.trialId);
    }
    expect(index.entries.every((e) => e.file !== null)).toBe(true);
    expect((await auditRun(outcome.runDir)).ok).toBe(true);
    expect(await readFile(join(outcome.runDir, 'summary.md'), 'utf8')).toContain('## Target logs');
  });

  it('a target without logs writes no target-logs directory', async () => {
    const outcome = await producedRun();
    expect(outcome.manifest.artifacts.some((a) => a.path.startsWith('target-logs/'))).toBe(false);
  });
});
