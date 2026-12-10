import { describe, expect, it } from 'vitest';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { engineCodeIdentity } from '../../src/application/environment.js';
import { replayFinding } from '../../src/application/replay.js';
import { runVerification } from '../../src/application/verify.js';
import { DOMAINS } from '../../src/application/domains.js';
import { rewardsDomain } from '../../src/domains/rewards/index.js';
import { resolveTarget } from '../../src/targets/registry.js';
import { auditRun } from '../../src/evidence/integrity.js';
import { ConfigError } from '../../src/core/errors.js';
import { budget, loadedSpec, tempOut } from '../helpers/fixtures.js';

async function duplicateCreditRun() {
  return runVerification({
    spec: loadedSpec(),
    domain: rewardsDomain,
    target: resolveTarget('fixture:rewards:duplicate-credit'),
    budget: budget({ maxTrials: 15 }),
    strategies: { targeted: true, seeded: true },
    stopOnFirstViolation: false,
    outputRoot: await tempOut(),
  });
}

describe('engine code identity (evidence staleness)', () => {
  it('hashes the executing engine modules and is stable within a process', async () => {
    const a = await engineCodeIdentity();
    const b = await engineCodeIdentity();
    expect(a.codeHash).toMatch(/^sha256:[0-9a-f]{64}$/);
    expect(a.codeRoot).toBe('src');
    expect(a.files).toBeGreaterThan(20);
    expect(b).toEqual(a);
  });

  it('replay is blocked when the recorded engine code differs (no integrity mismatch involved)', async () => {
    const outcome = await duplicateCreditRun();
    const dir = await tempOut();
    // Standalone copy: manifest unavailable, so only the compatibility check can block it.
    await mkdir(join(dir, 'loose', 'findings'), { recursive: true });
    const copy = join(dir, 'loose', 'findings', 'F01-INV-002.json');
    const finding = JSON.parse(await readFile(outcome.findingPaths[0]!, 'utf8')) as { engine: { codeHash: string } };
    const control = join(dir, 'loose', 'findings', 'control.json');
    await writeFile(control, JSON.stringify(finding));
    finding.engine.codeHash = `sha256:${'1'.repeat(64)}`;
    await writeFile(copy, JSON.stringify(finding));

    const ok = await replayFinding({ findingPath: control, outputRoot: dir, domains: DOMAINS, resolveTarget });
    expect(ok.record.source.integrity).toBe('manifest_unavailable');
    expect(ok.record.result.state).toBe('reproduced');

    const blocked = await replayFinding({ findingPath: copy, outputRoot: dir, domains: DOMAINS, resolveTarget });
    expect(blocked.exitCode).toBe(2);
    expect(blocked.record.result.state).toBe('blocked');
    expect(blocked.record.result.detail).toMatch(/engine\.codeHash/);
    expect(blocked.record.compatibility.find((c) => c.field === 'engine.codeHash')!.match).toBe(false);
    expect(blocked.record.steps).toEqual([]); // nothing executed
  });

  it('evidence from the v1 engine generation is refused with an explanation', async () => {
    const outcome = await duplicateCreditRun();
    const dir = await tempOut();
    const finding = JSON.parse(await readFile(outcome.findingPaths[0]!, 'utf8')) as Record<string, unknown>;
    const old = join(dir, 'old.json');
    await writeFile(old, JSON.stringify({ ...finding, schemaVersion: 'banrye.finding/v1' }));
    await expect(replayFinding({ findingPath: old, outputRoot: dir, domains: DOMAINS, resolveTarget })).rejects.toThrow(ConfigError);
    await expect(replayFinding({ findingPath: old, outputRoot: dir, domains: DOMAINS, resolveTarget })).rejects.toThrow(/run verify again/);

    const manifestPath = join(outcome.runDir, 'manifest.json');
    const manifest = JSON.parse(await readFile(manifestPath, 'utf8')) as Record<string, unknown>;
    await writeFile(manifestPath, JSON.stringify({ ...manifest, schemaVersion: 'banrye.manifest/v1' }));
    const audit = await auditRun(outcome.runDir);
    expect(audit.ok).toBe(false);
    expect(audit.issues[0]!.problem).toMatch(/unsupported manifest schema banrye\.manifest\/v1/);
  });
});

describe('code tree hash sensitivity', () => {
  it('changes with file content, file name and file set; ignores other extensions and .d files', async () => {
    const { hashCodeTree } = await import('../../src/application/environment.js');
    const dir = await tempOut();
    await mkdir(join(dir, 'sub'));
    await writeFile(join(dir, 'a.ts'), 'export const a = 1;');
    await writeFile(join(dir, 'sub', 'b.ts'), 'export const b = 2;');
    const base = await hashCodeTree(dir, '.ts');
    expect(base).toMatchObject({ hash: expect.stringMatching(/^sha256:/), files: 2 });

    await writeFile(join(dir, 'notes.md'), 'ignored');
    await writeFile(join(dir, 'types.d.ts'), 'declare const x: 1;');
    expect(await hashCodeTree(dir, '.ts')).toEqual(base);

    await writeFile(join(dir, 'a.ts'), 'export const a = 2;');
    const changed = await hashCodeTree(dir, '.ts');
    expect(changed.hash).not.toBe(base.hash);
    await writeFile(join(dir, 'a.ts'), 'export const a = 1;');
    expect(await hashCodeTree(dir, '.ts')).toEqual(base);

    await writeFile(join(dir, 'c.ts'), '');
    expect((await hashCodeTree(dir, '.ts')).hash).not.toBe(base.hash);
    expect(await hashCodeTree(join(dir, 'missing'), '.ts')).toEqual({ hash: null, files: 0 });
  });
});
