import { describe, expect, it } from 'vitest';
import { cp, readFile, readdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { main } from '../../src/cli/main.js';
import { auditRun } from '../../src/evidence/integrity.js';
import { SPEC_PATH, tempOut } from '../helpers/fixtures.js';
import suite from '../../benchmarks/suites/public.json' with { type: 'json' };
import { HELDOUT_VARIANTS } from '../../fixtures/rewards/heldout/index.js';
import { POINTS_LEDGER_VARIANTS } from '../../fixtures/points-ledger/adapter.js';

async function cli(args: string[]) {
  let stdout = '';
  let stderr = '';
  const code = await main(args, { stdout: (t) => (stdout += t), stderr: (t) => (stderr += t), cwd: process.cwd() });
  return { code, stdout, stderr };
}

const fast = ['--trials', '40', '--steps', '12'];

describe('CLI verify (G12)', () => {
  it('correct fixture: exit 0, --json stdout is a single parseable JSON document', async () => {
    const out = await tempOut();
    const r = await cli(['verify', '--target', 'fixture:rewards', '--spec', SPEC_PATH, '--seed', '42', ...fast, '--out', out, '--json']);
    expect(r.code).toBe(0);
    const json = JSON.parse(r.stdout) as { exitCode: number; outcome: string; findings: unknown[] };
    expect(json).toMatchObject({ exitCode: 0, outcome: 'no_violation_observed_in_scope', findings: [] });
    expect(r.stderr).toContain('[banrye] run');
  });

  it('defective fixture: exit 1 with finding; replay via CLI reproduces (exit 1) without touching the run', async () => {
    const out = await tempOut();
    const v = await cli(['verify', '--target', 'fixture:rewards:duplicate-credit', '--spec', SPEC_PATH, ...fast, '--out', out, '--json']);
    expect(v.code).toBe(1);
    const json = JSON.parse(v.stdout) as { runDir: string; findings: { ruleId: string; path: string; minimizedLength: number }[] };
    expect(json.findings[0]).toMatchObject({ ruleId: 'INV-002', minimizedLength: 2 });
    const runManifest = JSON.parse(await readFile(join(json.runDir, 'manifest.json'), 'utf8')) as { spec: { path: string } };
    expect(runManifest.spec.path).toBe(SPEC_PATH); // root-relative: evidence never records the local directory layout

    const before = await readFile(json.findings[0]!.path, 'utf8');
    const r = await cli(['replay', '--finding', json.findings[0]!.path, '--out', out, '--json']);
    expect(r.code).toBe(1);
    const replay = JSON.parse(r.stdout) as { replayDir: string; result: { state: string }; source: { integrity: string } };
    expect(replay.result.state).toBe('reproduced');
    expect(replay.source.integrity).toBe('verified_against_manifest');
    expect(await readdir(replay.replayDir)).toEqual(['replay.json']);
    expect(await readFile(json.findings[0]!.path, 'utf8')).toBe(before);
    expect((await auditRun(json.runDir)).ok).toBe(true);

    const orig = await cli(['replay', '--finding', json.findings[0]!.path, '--trace', 'original', '--out', out, '--json']);
    expect(orig.code).toBe(1);
  });

  it('replay refuses a tampered finding or a changed target (exit 2, blocked)', async () => {
    const out = await tempOut();
    const v = await cli(['verify', '--target', 'fixture:rewards:duplicate-credit', '--spec', SPEC_PATH, ...fast, '--out', out, '--json']);
    const { runDir, findings } = JSON.parse(v.stdout) as { runDir: string; findings: { path: string }[] };

    // Copy of the run with a different recorded target hash (simulates a changed target).
    const copy = join(out, 'copied-run');
    await cp(runDir, copy, { recursive: true });
    const copiedFinding = join(copy, 'findings', 'F01-INV-002.json');
    const f = JSON.parse(await readFile(copiedFinding, 'utf8')) as { target: { contentHash: string } };
    f.target.contentHash = `sha256:${'0'.repeat(64)}`;
    await writeFile(copiedFinding, JSON.stringify(f));
    const r = await cli(['replay', '--finding', copiedFinding, '--out', out, '--json']);
    expect(r.code).toBe(2);
    const replay = JSON.parse(r.stdout) as { result: { state: string; detail: string }; source: { integrity: string } };
    expect(replay.result.state).toBe('blocked');
    expect(replay.source.integrity).toBe('mismatch');
    expect(replay.result.detail).toMatch(/target.contentHash/);
    void findings;
  });

  it('other exit codes: incomplete coverage 2, config errors 3', async () => {
    const out = await tempOut();
    expect((await cli(['verify', '--target', 'fixture:rewards', '--spec', SPEC_PATH, '--trials', '1', '--out', out])).code).toBe(2);
    expect((await cli(['verify', '--target', 'fixture:rewards', '--spec', 'does/not/exist.json', '--out', out])).code).toBe(3);
    expect((await cli(['verify', '--target', 'fixture:rewards', '--spec', SPEC_PATH, '--trials', '-5', '--out', out])).code).toBe(3);
    expect((await cli(['verify', '--target', 'fixture:rewards', '--spec', SPEC_PATH, '--trials', 'many', '--out', out])).code).toBe(3);
    expect((await cli(['verify', '--target', 'fixture:rewards', '--spec', SPEC_PATH, '--strategy', 'llm', '--out', out])).code).toBe(3);
    expect((await cli(['verify', '--spec', SPEC_PATH])).code).toBe(3);
    expect((await cli(['frobnicate'])).code).toBe(3);
    expect((await cli(['verify', '--bogus-flag'])).code).toBe(3);
    const j = await cli(['verify', '--target', 'fixture:rewards', '--spec', 'nope.json', '--json']);
    expect(JSON.parse(j.stdout)).toMatchObject({ error: { kind: 'config' }, exitCode: 3 });
  });

  it('inspect reads metadata only; audit reports integrity', async () => {
    const r = await cli(['inspect', '--target', 'fixture:rewards:duplicate-credit', '--json']);
    expect(r.code).toBe(0);
    expect(JSON.parse(r.stdout)).toMatchObject({ ref: 'fixture:rewards:duplicate-credit', execution: 'in-process-trusted-fixture', domain: { id: 'rewards' } });
    const list = await cli(['inspect', '--json']);
    const refs = (JSON.parse(list.stdout) as { targets: { ref: string }[] }).targets.map((t) => t.ref).sort();
    // rewards: correct + 13 public suite defects + every registered held-out variant (fixtures/rewards/heldout/index.ts);
    // points-ledger: the synthetic reference fixture and its seeded defects (fixtures/points-ledger/adapter.ts)
    const heldout = Object.keys(HELDOUT_VARIANTS).map((name) => `fixture:rewards:heldout-${name}`);
    const pointsLedger = Object.keys(POINTS_LEDGER_VARIANTS).map((v) => (v === 'correct' ? 'fixture:points-ledger' : `fixture:points-ledger:${v}`));
    expect(refs).toEqual([...suite.controls, ...suite.defects.map((d) => d.target), ...heldout, ...pointsLedger].sort());
    expect((await cli(['--help'])).code).toBe(0);
    expect((await cli(['--version'])).stdout.trim()).toBe('0.1.0');
    expect((await cli(['audit', '--run', '/nonexistent-banrye-run'])).code).toBe(1);
  });
});

describe('fixture-only execution (G13)', () => {
  it.each([
    ['../some-repo'],
    ['/etc'],
    ['https://example.com/api'],
    ['file:./fixtures/rewards/service.ts'],
    ['fixture:rewards/../../x'],
    ['fixture:unknown'],
    ['npm:left-pad'],
    ['fixture:rewards:correct; rm -rf /'],
  ])('rejects target %s with a config error before executing anything', async (target) => {
    const out = await tempOut();
    const r = await cli(['verify', '--target', target, '--spec', SPEC_PATH, '--out', out]);
    expect(r.code).toBe(3);
    expect(r.stderr).toMatch(/rejected|unknown fixture target/);
    expect(await readdir(out)).toEqual([]); // no run directory was created
  });
});
