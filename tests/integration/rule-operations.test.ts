import { describe, expect, it } from 'vitest';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { DOMAINS } from '../../src/application/domains.js';
import { findPackageRoot } from '../../src/application/environment.js';
import { readHistory } from '../../src/application/history.js';
import { runVerification } from '../../src/application/verify.js';
import { rewardsDomain } from '../../src/domains/rewards/index.js';
import { hashJsonArtifact } from '../../src/evidence/integrity.js';
import { loadSpecFile } from '../../src/specification/load.js';
import { resolveTarget, type TargetEntry } from '../../src/targets/registry.js';
import { main } from '../../src/cli/main.js';
import { budget, tempOut } from '../helpers/fixtures.js';

const ROOT = findPackageRoot();
const SPEC = join(ROOT, 'fixtures/rewards/spec.json');

async function verify(out: string, strategies = { targeted: true, seeded: true }, specPath = SPEC) {
  return runVerification({ spec: await loadSpecFile(specPath, DOMAINS), domain: rewardsDomain, target: resolveTarget('fixture:rewards'), budget: budget({ maxTrials: 40 }), strategies, stopOnFirstViolation: false, outputRoot: out });
}

describe('rule-to-operation and rule-to-scenario evidence (ADR-0025)', () => {
  it('records, per rule, the action kinds at the steps where it reached a verdict and the targeted scenarios that exercised it', async () => {
    const { report } = await verify(await tempOut());
    const rule = (id: string) => report.rules.find((r) => r.ruleId === id)!;
    for (const r of report.rules) {
      expect(Object.values(r.exercisedByAction!).reduce((a, b) => a + b, 0)).toBe(r.exercisedChecks);
    }
    expect(Object.keys(rule('INV-007').exercisedByAction!)).toEqual(['cancelEarn']); // a cancellation rule is judged on cancellations only
    expect(Object.keys(rule('INV-005').exercisedByAction!)).toEqual(['redeem']);
    expect(Object.keys(rule('INV-001').exercisedByAction!)).toEqual(['cancelEarn', 'earn', 'query', 'redeem']); // conservation: after every operation
    expect(rule('INV-007').exercisingScenarios).toContain('T16-cancel-once');
    const exercisingTrials = new Set(report.trials.list.filter((t) => t.scenarioId !== null).map((t) => t.scenarioId));
    for (const r of report.rules) for (const s of r.exercisingScenarios!) expect(exercisingTrials.has(s)).toBe(true);
    expect(rule('INV-005').exercisingScenarios).not.toContain('T16-cancel-once'); // only trials that exercised the rule

    const seeded = await verify(await tempOut(), { targeted: false, seeded: true });
    const s7 = seeded.report.rules.find((r) => r.ruleId === 'INV-001')!;
    expect(s7.exercisingScenarios).toEqual([]);
    expect(s7.exercisedChecks).toBeGreaterThan(0);
  });

  it('an unapproved rule records nothing', async () => {
    const dir = await tempOut();
    const raw = JSON.parse(await readFile(SPEC, 'utf8')) as { rules: { id: string; approval: string; approvalRecord?: unknown }[] };
    const r7 = raw.rules.find((r) => r.id === 'INV-007')!;
    r7.approval = 'draft';
    delete r7.approvalRecord;
    await writeFile(join(dir, 'spec.json'), JSON.stringify(raw));
    const { report } = await verify(await tempOut(), { targeted: true, seeded: false }, join(dir, 'spec.json'));
    expect(report.rules.find((r) => r.ruleId === 'INV-007')).toMatchObject({ status: 'unapproved', exercisedByAction: {}, exercisingScenarios: [] });
  });

  it('container targets declare their operation per action kind; in-process fixtures declare none', () => {
    const container = resolveTarget('container:examples/rewards-http/banrye-target.json', { root: ROOT, requireApproval: false });
    expect(container.operations).toEqual({ earn: 'POST /earn', redeem: 'POST /redeem', cancelEarn: 'POST /cancel-earn', query: 'GET /accounts/{storeId}/{accountId}' });
    expect(resolveTarget('fixture:rewards').operations).toBeUndefined();
  });

  it('history maps each rule to the operations and scenarios that exercised it; older reports say so', async () => {
    const out = await tempOut();
    const run = await verify(out);
    const withOps = (ref: string): TargetEntry => ({ ...resolveTarget(ref), operations: { cancelEarn: 'POST /cancel-earn' } });
    const h = await readHistory({ root: ROOT, outputRoot: out, domains: DOMAINS, resolveTarget: withOps, specPath: SPEC, target: 'fixture:rewards' });
    const inv7 = h.evidence!.rules.find((r) => r.ruleId === 'INV-007')!.current!;
    expect(inv7.exercisedBy).toEqual([{ action: 'cancelEarn', checks: run.report.rules.find((r) => r.ruleId === 'INV-007')!.exercisedChecks, operation: 'POST /cancel-earn' }]);
    expect(inv7.scenarios).toContain('T16-cancel-once');
    const inv1 = h.evidence!.rules.find((r) => r.ruleId === 'INV-001')!.current!;
    expect(inv1.exercisedBy!.find((v) => v.action === 'earn')!.operation).toBeNull(); // not declared by this target

    // A report written before ADR-0025 (fields absent, integrity re-recorded): the map says it does not know.
    const path = join(run.runDir, 'report.json');
    const report = JSON.parse(await readFile(path, 'utf8')) as { rules: Record<string, unknown>[] };
    for (const r of report.rules) {
      delete r['exercisedByAction'];
      delete r['exercisingScenarios'];
    }
    await writeFile(path, JSON.stringify(report));
    const manifestPath = join(run.runDir, 'manifest.json');
    const manifest = JSON.parse(await readFile(manifestPath, 'utf8')) as { artifacts: { path: string; sha256: string }[] };
    manifest.artifacts.find((a) => a.path === 'report.json')!.sha256 = await hashJsonArtifact(path);
    await writeFile(manifestPath, JSON.stringify(manifest));
    const old = await readHistory({ root: ROOT, outputRoot: out, domains: DOMAINS, resolveTarget: (ref) => resolveTarget(ref), specPath: SPEC, target: 'fixture:rewards' });
    expect(old.evidence!.rules.find((r) => r.ruleId === 'INV-007')!.current).toMatchObject({ exercisedBy: null, scenarios: null });

    let stdout = '';
    await verify(out);
    expect(await main(['history', '--out', out, '--spec', 'fixtures/rewards/spec.json', '--target', 'fixture:rewards'], { stdout: (t) => (stdout += t), stderr: () => undefined, cwd: ROOT })).toBe(0);
    expect(stdout).toMatch(/INV-007 .*\n {13}via cancelEarn \d+\n {13}scenarios: .*T16-cancel-once/);
    expect(stdout).toMatch(/note: "via" lists the action kinds/);
  });
});
