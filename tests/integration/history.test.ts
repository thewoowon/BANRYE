import { describe, expect, it } from 'vitest';
import { readFile, readdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { DOMAINS } from '../../src/application/domains.js';
import { findPackageRoot, recordedPath } from '../../src/application/environment.js';
import { readHistory } from '../../src/application/history.js';
import { replayFinding } from '../../src/application/replay.js';
import { runVerification } from '../../src/application/verify.js';
import { pointsLedgerDomain } from '../../src/domains/points-ledger/index.js';
import { hashJsonArtifact } from '../../src/evidence/integrity.js';
import { loadSpecFile } from '../../src/specification/load.js';
import { resolveTarget, type TargetEntry } from '../../src/targets/registry.js';
import { main } from '../../src/cli/main.js';
import { budget, tempOut } from '../helpers/fixtures.js';

const ROOT = findPackageRoot();
const SPEC = join(ROOT, 'fixtures/points-ledger/spec.json');
const DEFECT = 'fixture:points-ledger:stale-balance';

/** A fixture target whose identity includes an extra file the test can change (stands in for an edited target or adapter). */
async function changeableTarget(dir: string): Promise<{ entry: TargetEntry; marker: string }> {
  const marker = join(dir, 'target-version.txt');
  await writeFile(marker, 'v1');
  const base = resolveTarget(DEFECT);
  return { entry: { ...base, sourceFiles: [...base.sourceFiles, recordedPath(ROOT, marker)] }, marker };
}

async function verify(out: string, target: TargetEntry, specPath = SPEC) {
  return runVerification({
    spec: await loadSpecFile(specPath, DOMAINS),
    domain: pointsLedgerDomain,
    target,
    budget: budget({ maxTrials: 30 }),
    strategies: { targeted: true, seeded: true },
    stopOnFirstViolation: false,
    outputRoot: out,
  });
}

function history(out: string, extra: { specPath?: string; target?: string; resolve?: (ref: string) => TargetEntry } = {}) {
  return readHistory({
    root: ROOT,
    outputRoot: out,
    domains: DOMAINS,
    resolveTarget: extra.resolve ?? ((ref) => resolveTarget(ref, { root: ROOT, requireApproval: false })),
    ...(extra.specPath !== undefined ? { specPath: extra.specPath } : {}),
    ...(extra.target !== undefined ? { target: extra.target } : {}),
  });
}

/** Rewrites a JSON artifact of a run and re-records its hash, so the run still passes its integrity audit. */
async function rewriteArtifact(runDir: string, file: string, edit: (v: Record<string, unknown>) => void) {
  const path = join(runDir, file);
  const value = JSON.parse(await readFile(path, 'utf8')) as Record<string, unknown>;
  edit(value);
  await writeFile(path, JSON.stringify(value));
  const manifestPath = join(runDir, 'manifest.json');
  const manifest = JSON.parse(await readFile(manifestPath, 'utf8')) as { artifacts: { path: string; sha256: string }[] };
  manifest.artifacts.find((a) => a.path === file)!.sha256 = await hashJsonArtifact(path);
  await writeFile(manifestPath, JSON.stringify(manifest));
}

async function editManifest(runDir: string, edit: (m: Record<string, any>) => void) {
  const path = join(runDir, 'manifest.json');
  const m = JSON.parse(await readFile(path, 'utf8')) as Record<string, any>;
  edit(m);
  await writeFile(path, JSON.stringify(m));
}

describe('verification memory (ADR-0021)', () => {
  it('fresh runs are current; every rule maps to its latest current evidence, with findings and later replays', async () => {
    const out = await tempOut();
    const { entry } = await changeableTarget(out);
    const run = await verify(out, entry);
    const finding = run.findings.find((f) => f.rule.id === 'PL-003')!;
    const replayOnce = () => replayFinding({ findingPath: run.findingPaths[run.findings.indexOf(finding)]!, outputRoot: out, domains: DOMAINS, resolveTarget: () => entry, trace: 'minimized', timeoutMs: 20_000 });
    await replayOnce();
    const replay = await replayOnce(); // the latest of several replays is shown
    expect(replay.record.result.state).toBe('reproduced');

    const before = (await readdir(out, { recursive: true })).sort();
    const h = await history(out, { specPath: SPEC, target: DEFECT, resolve: () => entry });
    expect((await readdir(out, { recursive: true })).sort()).toEqual(before); // read-only
    expect(h.summary).toEqual({ runs: 1, current: 1, stale: 0, unverifiable: 0 });
    expect(h.runs[0]!.dependencies.map((d) => [d.name, d.state])).toEqual([
      ['engine', 'same'],
      ['target', 'same'],
      ['spec', 'same'],
      ['domain-contract', 'same'],
      ['lockfile', 'same'],
    ]);
    const pl003 = h.evidence!.rules.find((r) => r.ruleId === 'PL-003')!;
    expect(pl003.current).toMatchObject({ runId: run.runId, status: 'violation_observed', freshness: 'current' });
    expect(pl003.current!.findings[0]).toMatchObject({ findingId: finding.findingId, replayAtRun: 'reproduced', latestReplay: { state: 'reproduced', replayId: replay.record.replayId } });
    expect(h.evidence!.summary).toMatchObject({ approvedRules: 9, withCurrentEvidence: 9, withoutCurrentEvidence: [] });
    expect(h.evidence!.summary.currentViolations).toContain('PL-003');
    expect(h.evidence!.note).toMatch(/not proof of absence of defects/);
  });

  it('a target (or adapter) change makes its runs and their rule evidence stale; a newer run becomes current', async () => {
    const out = await tempOut();
    const { entry, marker } = await changeableTarget(out);
    const first = await verify(out, entry);
    await writeFile(marker, 'v2');
    let h = await history(out, { specPath: SPEC, target: DEFECT, resolve: () => entry });
    expect(h.runs[0]).toMatchObject({ freshness: 'stale', reasons: ['target changed'] });
    const pl001 = h.evidence!.rules.find((r) => r.ruleId === 'PL-001')!;
    expect(pl001.current).toBeNull();
    expect(pl001.latest).toMatchObject({ runId: first.runId, freshness: 'stale', reasons: ['target changed'] });
    expect(h.evidence!.summary.withCurrentEvidence).toBe(0);

    const second = await verify(out, entry);
    h = await history(out, { specPath: SPEC, target: DEFECT, resolve: () => entry });
    expect(h.runs.map((r) => [r.runId, r.freshness])).toEqual([
      [second.runId, 'current'],
      [first.runId, 'stale'],
    ]);
    expect(h.evidence!.rules.find((r) => r.ruleId === 'PL-001')).toMatchObject({ current: { runId: second.runId }, latest: null });
  });

  it('per-rule freshness: changing one rule leaves the other rules evidence current (the run itself is stale on spec)', async () => {
    const out = await tempOut();
    const { entry } = await changeableTarget(out);
    await verify(out, entry);
    const spec = JSON.parse(await readFile(SPEC, 'utf8')) as { rules: { id: string; params: Record<string, unknown> }[] };
    spec.rules.find((r) => r.id === 'PL-008')!.params['limit'] = 5;
    const edited = join(out, 'spec-edited.json');
    await writeFile(edited, JSON.stringify(spec));
    const h = await history(out, { specPath: edited, target: DEFECT, resolve: () => entry });
    expect(h.runs[0]!.freshness).toBe('current'); // the run's own spec file is unchanged
    const byId = Object.fromEntries(h.evidence!.rules.map((r) => [r.ruleId, r]));
    expect(byId['PL-008']!.current).toBeNull();
    expect(byId['PL-008']!.latest!.reasons).toEqual(['rule content changed since the run']);
    expect(byId['PL-001']!.current).not.toBeNull();
    expect(h.evidence!.summary.withoutCurrentEvidence).toEqual(['PL-008']);
  });

  it('engine, lockfile and domain-contract changes, integrity problems and unresolvable targets are reported', async () => {
    const out = await tempOut();
    const { entry } = await changeableTarget(out);
    const runs = [await verify(out, entry), await verify(out, entry), await verify(out, entry), await verify(out, entry), await verify(out, entry)];
    const fake = `sha256:${'0'.repeat(64)}`;
    // Simulate runs made by another engine build, with another lockfile, under another contract version.
    await editManifest(runs[0]!.runDir, (m) => (m['engine'].codeHash = fake));
    await editManifest(runs[1]!.runDir, (m) => (m['dependencies'].lockHash = fake));
    await editManifest(runs[2]!.runDir, (m) => (m['domain'].contractVersion = '1'));
    await writeFile(join(runs[3]!.runDir, 'summary.md'), 'edited'); // evidence changed after the run (report still readable)
    const h = await history(out, { resolve: (ref) => (runs.some((r) => r.manifest.target.ref === ref) ? entry : resolveTarget(ref)) });
    const byRun = Object.fromEntries(h.runs.map((r) => [r.runId, r]));
    expect(byRun[runs[0]!.runId]).toMatchObject({ freshness: 'stale', reasons: ['engine changed'] });
    expect(byRun[runs[1]!.runId]).toMatchObject({ freshness: 'stale', reasons: ['lockfile changed'] });
    expect(byRun[runs[2]!.runId]).toMatchObject({ freshness: 'stale', reasons: ['domain-contract changed'] });
    expect(byRun[runs[3]!.runId]).toMatchObject({ freshness: 'unverifiable', integrity: { ok: false } });
    expect(byRun[runs[4]!.runId]!.freshness).toBe('current');

    // The engine is compared at the code root the run recorded (src for tests, dist/src for the CLI).
    await editManifest(runs[4]!.runDir, (m) => (m['engine'].codeRoot = 'dist/src'));
    const otherRoot = (await history(out, { resolve: () => entry })).runs.find((r) => r.runId === runs[4]!.runId)!;
    expect(otherRoot.dependencies[0]).toMatchObject({ name: 'engine', note: 'code root dist/src' });
    expect(otherRoot.dependencies[0]!.state).not.toBe('same');

    const gone = await history(out, { resolve: () => { throw new Error('manifest deleted'); } });
    expect(gone.runs.every((r) => r.freshness !== 'current')).toBe(true);
    expect(gone.runs.find((r) => r.runId === runs[4]!.runId)!.reasons).toContainEqual(expect.stringMatching(/^target not comparable \(target no longer resolvable: Error: manifest deleted\)/));
  });

  it('runs that predate per-rule hashes: current only while the spec is the same', async () => {
    const out = await tempOut();
    const { entry } = await changeableTarget(out);
    const run = await verify(out, entry);
    await rewriteArtifact(run.runDir, 'report.json', (r) => {
      for (const rule of r['rules'] as Record<string, unknown>[]) delete rule['contentHash'];
    });
    const same = await history(out, { specPath: SPEC, target: DEFECT, resolve: () => entry });
    expect(same.runs[0]!.integrity.ok).toBe(true);
    expect(same.evidence!.summary.withCurrentEvidence).toBe(9);

    const spec = JSON.parse(await readFile(SPEC, 'utf8')) as { version: string };
    spec.version = '9.9.9';
    await writeFile(join(out, 's.json'), JSON.stringify(spec));
    const differs = await history(out, { specPath: join(out, 's.json'), target: DEFECT, resolve: () => entry });
    expect(differs.evidence!.summary.withCurrentEvidence).toBe(0);
    expect(differs.evidence!.rules[0]!.latest).toMatchObject({ freshness: 'unverifiable', reasons: [expect.stringMatching(/predates ADR-0021/) as unknown] });
  });

  it('only approved rules count; unapproved rules are listed with their reason', async () => {
    const out = await tempOut();
    const { entry } = await changeableTarget(out);
    await verify(out, entry);
    const spec = JSON.parse(await readFile(SPEC, 'utf8')) as { rules: Record<string, unknown>[] };
    spec.rules[0]!['approval'] = 'draft';
    delete spec.rules[0]!['approvalRecord'];
    await writeFile(join(out, 'd.json'), JSON.stringify(spec));
    const h = await history(out, { specPath: join(out, 'd.json'), target: DEFECT, resolve: () => entry });
    expect(h.evidence!.rules[0]).toMatchObject({ ruleId: 'PL-001', authority: 'unapproved', approvalNote: 'draft: not approved' });
    expect(h.evidence!.summary.approvedRules).toBe(8);
  });

  it('CLI: history needs both --spec and --target for the evidence map; empty output roots list nothing', async () => {
    const io = () => {
      const o = { stdout: '', stderr: '' };
      return { o, io: { stdout: (t: string) => (o.stdout += t), stderr: (t: string) => (o.stderr += t), cwd: ROOT } };
    };
    const a = io();
    expect(await main(['history', '--out', await tempOut(), '--spec', 'fixtures/points-ledger/spec.json'], a.io)).toBe(3);
    expect(a.o.stderr).toMatch(/needs both --spec <path> and --target <ref>/);
    const b = io();
    expect(await main(['history', '--out', await tempOut(), '--json'], b.io)).toBe(0);
    expect(JSON.parse(b.o.stdout)).toMatchObject({ schemaVersion: 'banrye.history/v1', summary: { runs: 0 }, evidence: null });
    const c = io();
    expect(await main(['history', '--limit', '0'], c.io)).toBe(3);
  });
});
