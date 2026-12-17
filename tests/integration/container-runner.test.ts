import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { spawn, spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { readFileSync, statSync } from 'node:fs';
import { cp, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { ConfigError } from '../../src/core/errors.js';
import { DOMAINS } from '../../src/application/domains.js';
import { findPackageRoot } from '../../src/application/environment.js';
import { runVerification } from '../../src/application/verify.js';
import { replayFinding } from '../../src/application/replay.js';
import { approveTarget } from '../../src/application/target-approval.js';
import { resolveTarget, type TargetEntry } from '../../src/targets/registry.js';
import { targetManifestSchema } from '../../src/runner/manifest.js';
import { DEFAULT_LIMITS, hardenedRunArgs, ownedContainers, removeContainer, removeOwnedContainers, requireIsolation } from '../../src/runner/docker.js';
import { ProtocolChannel } from '../../src/runner/protocol.js';
import type { Action, TargetAdapter } from '../../src/core/types.js';
import { budget, loadedSpec, tempOut } from '../helpers/fixtures.js';

/**
 * M3 isolated runner (ADR-0015) against a real Docker daemon. These tests execute only
 * repository-owned targets (examples/rewards-http, tests/containers/misbehaving) from a
 * disposable copy under .banrye/ (git-ignored), approved for the duration of the test.
 */
const BASE_IMAGE = 'python@sha256:5e2bdb1b0d542d5039cffb8181c65930093949194a65c365dfb1b0fe13a4fa5b';
const dockerProbe = spawnSync('docker', ['version', '--format', '{{.Server.Version}}'], { encoding: 'utf8', timeout: 20_000 });
const baseProbe = spawnSync('docker', ['image', 'inspect', '--format', '{{.Id}}', BASE_IMAGE], { encoding: 'utf8', timeout: 20_000 });
const DOCKER_READY = dockerProbe.status === 0 && baseProbe.status === 0;
const SKIP_REASON = dockerProbe.status !== 0 ? 'docker daemon unavailable' : 'pinned base image not present locally (builds never pull)';
if (!DOCKER_READY) console.warn(`[container-runner] skipping docker-backed tests: ${SKIP_REASON}`);

const root = findPackageRoot();
const APPROVER = 'test-suite (automated, disposable copy; not an owner approval)';

describe('target manifest (no docker needed)', () => {
  const base = JSON.parse(readFileSync(join(root, 'examples/rewards-http/banrye-target.json'), 'utf8')) as Record<string, unknown>;

  it('accepts the example manifest', () => {
    expect(targetManifestSchema.safeParse(base).success).toBe(true);
  });

  it.each([
    ['mounts', { mounts: [{ source: '/', target: '/host' }] }],
    ['env', { env: { AWS_SECRET_ACCESS_KEY: 'x' } }],
    ['privileged', { privileged: true }],
    ['network', { network: 'host' }],
    ['capAdd', { capAdd: ['SYS_ADMIN'] }],
  ])('rejects a manifest that tries to add %s', (_name, extra) => {
    expect(targetManifestSchema.safeParse({ ...base, ...extra }).success).toBe(false);
  });

  it('rejects a non-loopback adapter base URL and unknown adapter fields', () => {
    const adapter = base.adapter as Record<string, unknown>;
    expect(targetManifestSchema.safeParse({ ...base, adapter: { ...adapter, baseUrl: 'http://10.0.0.5:8080' } }).success).toBe(false);
    expect(targetManifestSchema.safeParse({ ...base, adapter: { ...adapter, headers: { Authorization: 'x' } } }).success).toBe(false);
  });

  it('rejects other ref forms and absolute container paths without executing anything', () => {
    expect(() => resolveTarget('/usr/bin/env')).toThrow(ConfigError);
    expect(() => resolveTarget('container:/etc/banrye-target.json', { root })).toThrow(/relative to the package root/);
  });
});

describe.skipIf(!DOCKER_READY)('isolated container runner (docker)', () => {
  const workRel = `.banrye/test-targets/${randomBytes(4).toString('hex')}`;
  const work = join(root, workRel);
  const ref = (path: string) => `container:${workRel}/${path}`;
  const spec = loadedSpec();
  const domain = DOMAINS.get('rewards')!;

  beforeAll(async () => {
    await mkdir(work, { recursive: true });
    await mkdir(join(work, 'rewards-http'));
    for (const f of ['banrye-target.json', 'banrye-target.duplicate-credit.json']) await cp(join(root, 'examples/rewards-http', f), join(work, 'rewards-http', f));
    await cp(join(root, 'examples/rewards-http/service'), join(work, 'rewards-http/service'), { recursive: true });
    await cp(join(root, 'tests/containers/misbehaving'), join(work, 'misbehaving'), { recursive: true });
    for (const m of ['rewards-http/banrye-target.json', 'rewards-http/banrye-target.duplicate-credit.json', 'misbehaving/banrye-target.json']) {
      await approveTarget({ root, manifestPath: join(work, m), approvedBy: APPROVER });
    }
  }, 60_000);

  afterAll(async () => {
    // Remove whatever this worker started even if the code under test failed to (e.g. under a self-mutation
    // mutant that skips teardown): assertions report leaks, cleanup must not depend on the code being tested.
    await removeOwnedContainers();
    await rm(work, { recursive: true, force: true });
  });

  async function expectNoContainersLeft(): Promise<void> {
    expect(await ownedContainers()).toEqual([]);
  }

  it('correct target: bounded run completes with no violation; evidence records container-isolated execution', async () => {
    const out = await tempOut();
    const target = resolveTarget(ref('rewards-http/banrye-target.json'), { root });
    const outcome = await runVerification({
      spec,
      domain,
      target,
      budget: budget({ maxTrials: 30, maxSteps: 10, maxDurationMs: 120_000 }),
      strategies: { targeted: true, seeded: true },
      stopOnFirstViolation: false,
      outputRoot: out,
    });
    expect(outcome.exitCode).toBe(0);
    expect(outcome.report.executionStatus).toBe('completed');
    expect(outcome.manifest.target.execution).toBe('container-isolated');
    expect(outcome.report.scope.limitations[0]).toMatch(/isolated container runner/);
    expect(outcome.report.scope.limitations.join(' ')).not.toMatch(/in-process/);
    expect(outcome.manifest.target.contentHash).toMatch(/^sha256:/);
    expect(outcome.manifest.target.sourceFiles.map((f) => f.path)).toEqual(
      expect.arrayContaining([`${workRel}/rewards-http/banrye-target.json`, `${workRel}/rewards-http/service/server.py`, 'runner/shim/http_shim.py']),
    );
    await expectNoContainersLeft();
  }, 300_000);

  it('defective target: finding minimized, then reproduced by replay in a fresh pod', async () => {
    const out = await tempOut();
    const target = resolveTarget(ref('rewards-http/banrye-target.duplicate-credit.json'), { root });
    const outcome = await runVerification({
      spec,
      domain,
      target,
      budget: budget({ maxTrials: 30, maxSteps: 10, maxDurationMs: 120_000 }),
      strategies: { targeted: true, seeded: true },
      stopOnFirstViolation: false,
      outputRoot: out,
    });
    expect(outcome.exitCode).toBe(1);
    const inv2 = outcome.findings.find((f) => f.rule.id === 'INV-002');
    expect(inv2).toBeDefined();
    expect(inv2!.minimized.actions).toHaveLength(2);
    expect(inv2!.replay.state).toBe('reproduced');
    await expectNoContainersLeft();

    const path = outcome.findingPaths[outcome.findings.indexOf(inv2!)]!;
    const replay = await replayFinding({ findingPath: path, outputRoot: out, domains: DOMAINS, resolveTarget: (r) => resolveTarget(r, { root }) });
    expect(replay.record.result.state).toBe('reproduced');
    // Container runs keep target logs next to the evidence (ADR-0019): finding trials and the replay.
    expect((await readdir(join(replay.replayDir, 'target-logs'))).sort()).toEqual([`${inv2!.findingId}.replay.log`, 'index.json']);
    expect(outcome.manifest.artifacts.map((a) => a.path)).toContain(`target-logs/${inv2!.findingId}.replay.log`);
    expect(replay.exitCode).toBe(1);
    await expectNoContainersLeft();
  }, 300_000);

  it('refuses unapproved and changed targets before anything runs', async () => {
    const copy = join(work, 'changed');
    await cp(join(work, 'rewards-http'), copy, { recursive: true });
    for (const f of await readdir(copy)) if (f.endsWith('.approval.json')) await rm(join(copy, f));
    expect(() => resolveTarget(ref('changed/banrye-target.json'), { root })).toThrow(/not approved/);

    await approveTarget({ root, manifestPath: join(copy, 'banrye-target.json'), approvedBy: APPROVER });
    const entry = resolveTarget(ref('changed/banrye-target.json'), { root });
    // Source changes after approval (and after resolution): execution is refused at adapter creation.
    const server = join(copy, 'service/server.py');
    await writeFile(server, `${await readFile(server, 'utf8')}\n# changed\n`);
    expect(() => entry.createAdapter()).toThrow(/changed since approval/);
    expect(() => resolveTarget(ref('changed/banrye-target.json'), { root })).toThrow(/changed since approval/);
    // A manifest change is a source change too.
    await approveTarget({ root, manifestPath: join(copy, 'banrye-target.json'), approvedBy: APPROVER, supersede: true });
    const manifest = JSON.parse(await readFile(join(copy, 'banrye-target.json'), 'utf8')) as { command?: string[] };
    manifest.command = ['python', '-u', '/app/server.py', '--variant', 'duplicate-credit'];
    await writeFile(join(copy, 'banrye-target.json'), JSON.stringify(manifest));
    expect(() => resolveTarget(ref('changed/banrye-target.json'), { root })).toThrow(/changed since approval/);
    await expectNoContainersLeft();
  });

  it('containers are hardened: no network, non-root, read-only, no capabilities, no mounts, no inherited env', async () => {
    const canary = `BANRYE_HOST_CANARY_${randomBytes(4).toString('hex')}`;
    process.env[canary] = 'host-secret';
    const adapter = resolveTarget(ref('rewards-http/banrye-target.json'), { root }).createAdapter();
    try {
      const session = await adapter.createSession(domain.initialState(), new AbortController().signal);
      const ids = await ownedContainers();
      expect(ids).toHaveLength(2);
      const inspect = JSON.parse(spawnSync('docker', ['inspect', ...ids], { encoding: 'utf8' }).stdout) as {
        Id: string;
        Name: string;
        Config: { User: string; Env: string[] };
        HostConfig: { NetworkMode: string; ReadonlyRootfs: boolean; CapDrop: string[]; CapAdd: string[] | null; Privileged: boolean; SecurityOpt: string[]; PidsLimit: number; Memory: number; IpcMode: string; Binds: string[] | null };
        Mounts: unknown[];
      }[];
      const sut = inspect.find((c) => c.Name.includes('-sut-'))!;
      const shim = inspect.find((c) => c.Name.includes('-shim-'))!;
      expect(sut.HostConfig.NetworkMode).toBe('none');
      expect(shim.HostConfig.NetworkMode).toBe(`container:${sut.Id}`); // docker records the joined container by id
      for (const c of inspect) {
        expect(c.Config.User).toBe('65534:65534');
        expect(c.HostConfig.ReadonlyRootfs).toBe(true);
        expect(c.HostConfig.CapDrop).toEqual(['ALL']);
        expect(c.HostConfig.CapAdd ?? []).toEqual([]);
        expect(c.HostConfig.Privileged).toBe(false);
        expect(c.HostConfig.SecurityOpt).toContain('no-new-privileges');
        expect(c.HostConfig.PidsLimit).toBeGreaterThan(0);
        expect(c.HostConfig.Memory).toBeGreaterThan(0);
        expect(c.HostConfig.IpcMode).toBe('none');
        expect(c.HostConfig.Binds ?? []).toEqual([]);
        expect(c.Mounts).toEqual([]);
        expect(c.Config.Env.some((e) => e.includes(canary) || e.includes('host-secret'))).toBe(false);
      }

      // Probe from inside the running target container (as its configured user).
      const probe = [
        'import json, os, socket',
        'def tcp(host, port):',
        '    s = socket.socket(); s.settimeout(2)',
        '    try:',
        '        s.connect((host, port)); return "connected"',
        '    except Exception as e:',
        '        return type(e).__name__',
        'def writable(p):',
        '    try:',
        '        open(p, "w").write("x"); return True',
        '    except Exception:',
        '        return False',
        'try:',
        '    dns = socket.gethostbyname("example.com")',
        'except Exception as e:',
        '    dns = type(e).__name__',
        'print(json.dumps({"uid": os.getuid(), "egress": tcp("1.1.1.1", 53), "host": tcp("host.docker.internal", 2375), "dns": dns,',
        '  "dockerSock": os.path.exists("/var/run/docker.sock"), "rootWritable": writable("/app/x"), "tmpWritable": writable("/tmp/x"),',
        `  "canary": ${JSON.stringify(canary)} in os.environ, "home": os.path.exists(os.path.expanduser("~/.ssh"))}))`,
      ].join('\n');
      const r = spawnSync('docker', ['exec', sut.Name.replace(/^\//, ''), 'python', '-c', probe], { encoding: 'utf8', timeout: 30_000 });
      expect(r.status, r.stderr).toBe(0);
      const facts = JSON.parse(r.stdout) as Record<string, unknown>;
      expect(facts.uid).toBe(65534);
      expect(facts.egress).not.toBe('connected');
      expect(facts.host).not.toBe('connected');
      expect(facts.dns).not.toMatch(/^\d+\.\d+\.\d+\.\d+$/);
      expect(facts).toMatchObject({ dockerSock: false, rootWritable: false, tmpWritable: true, canary: false, home: false });

      await session.close();
    } finally {
      delete process.env[canary];
      await adapter.dispose?.();
    }
    await expectNoContainersLeft();
  }, 180_000);

  it('misbehaving target: hang, flood and non-JSON become target errors; an oversized observation kills the channel and the pod', async () => {
    const adapter: TargetAdapter = resolveTarget(ref('misbehaving/banrye-target.json'), { root }).createAdapter();
    try {
      const session = await adapter.createSession(domain.initialState(), new AbortController().signal);
      const act = (kind: string, input: Record<string, unknown>) => session.execute({ kind, input } as unknown as Action);

      const started = Date.now();
      await expect(act('earn', { storeId: 's1', accountId: 'a1', amount: 1, requestKey: 'k1' })).rejects.toThrow(/target error: .*timed out/i);
      expect(Date.now() - started).toBeLessThan(10_000);
      await expect(act('redeem', { storeId: 's1', accountId: 'a1', tokenId: 't1', requestKey: 'k2' })).rejects.toThrow(/exceeds/);
      await expect(act('cancelEarn', { storeId: 's1', accountId: 'a1', requestKey: 'k1' })).rejects.toThrow(/target error/);
      await expect(act('query', { storeId: 's1', accountId: 'a1' })).resolves.toMatchObject({ status: 'rejected' });
      expect(await ownedContainers()).toHaveLength(2); // target errors alone do not discard the pod

      // Its own output is captured for the session (ADR-0019), stdout and stderr merged in order.
      const live = await session.captureLog!(15_000);
      expect(live?.text).toMatch(/ err misbehaving: earn will hang\n(.*\n)*.* out misbehaving: cancel-earn answers html\n/);
      expect(live?.text).not.toContain('oversized state');
      expect(live?.truncated).toBe(false);

      await expect(session.observe()).rejects.toThrow(/exceeds 65536 bytes/);
      // The pod is already gone; the log read just before teardown is still available.
      const preserved = await session.captureLog!(15_000);
      expect(preserved?.text).toContain('misbehaving: earn will hang');
      expect(preserved?.text).toContain('err misbehaving: oversized state'); // written after the live read: proves the last read before teardown
      await session.close();
      await expectNoContainersLeft();
    } finally {
      await adapter.dispose?.();
    }
    await expectNoContainersLeft();
  }, 180_000);

  it('a step still running at close (harness gave up) or an aborted session discards the pod; the next session gets a fresh one', async () => {
    const adapter: TargetAdapter = resolveTarget(ref('misbehaving/banrye-target.json'), { root }).createAdapter();
    try {
      const first = await adapter.createSession(domain.initialState(), new AbortController().signal);
      const before = await ownedContainers();
      expect(before).toHaveLength(2);
      const hanging = first.execute({ kind: 'earn', input: { storeId: 's1', accountId: 'a1', amount: 1, requestKey: 'k1' } } as unknown as Action);
      hanging.catch(() => undefined);
      await first.close();
      await expect(hanging).rejects.toThrow();
      await expectNoContainersLeft();

      const controller = new AbortController();
      await adapter.createSession(domain.initialState(), controller.signal);
      const second = await ownedContainers();
      expect(second).toHaveLength(2);
      expect(second.some((id) => before.includes(id))).toBe(false);
      controller.abort();
      await expect.poll(() => ownedContainers(), { timeout: 30_000, interval: 250 }).toEqual([]);
    } finally {
      await adapter.dispose?.();
    }
  }, 180_000);

  describe('protocol channel bounds (real docker process)', () => {
    function channel(code: string, maxLineBytes = 4096): { ch: ProtocolChannel; name: string } {
      const name = `banrye-chtest-${randomBytes(4).toString('hex')}`;
      const ch = new ProtocolChannel(['run', '--interactive', '--rm', '--pull', 'never', ...hardenedRunArgs(name, DEFAULT_LIMITS, 'none'), BASE_IMAGE, 'python', '-c', code], maxLineBytes);
      return { ch, name };
    }

    it('no response within the timeout: request rejected, channel unusable', async () => {
      const { ch, name } = channel('import time\ntime.sleep(120)');
      await expect(ch.request('hello', {}, 3_000)).rejects.toThrow(/no response to hello within 3000 ms/);
      expect(ch.usable).toBe(false);
      await removeContainer(name);
    }, 60_000);

    it('non-JSON output and oversized lines break the channel', async () => {
      const bad = channel('import sys\nsys.stdin.readline()\nprint("<html>not json</html>", flush=True)\nimport time\ntime.sleep(60)');
      await expect(bad.ch.request('hello', {}, 30_000)).rejects.toThrow(/not JSON/);
      expect(bad.ch.usable).toBe(false);
      const big = channel('import sys\nsys.stdin.readline()\nsys.stdout.write("x" * 100000)\nsys.stdout.flush()\nimport time\ntime.sleep(60)');
      await expect(big.ch.request('hello', {}, 30_000)).rejects.toThrow(/exceeds 4096 bytes/);
      expect(big.ch.usable).toBe(false);
      await Promise.all([removeContainer(bad.name), removeContainer(big.name)]);
    }, 90_000);
  });

  // The CLI process itself (built output): interrupting a run must not leave containers behind.
  const cliJs = join(root, 'dist/src/cli/main.js');
  const distFresh = (() => {
    try {
      return statSync(cliJs).isFile() && statSync(join(root, 'dist/src/runner/docker.js')).mtimeMs >= statSync(join(root, 'src/runner/docker.ts')).mtimeMs;
    } catch {
      return false;
    }
  })();
  if (!distFresh) console.warn('[container-runner] skipping CLI signal test: dist/ missing or older than src/runner (run pnpm build; pnpm check does)');

  it.skipIf(!distFresh).each(['SIGINT', 'SIGTERM'] as const)('CLI interrupted by %s mid-run: no containers left', async (signal) => {
    const out = await tempOut();
    const child = spawn(process.execPath, [cliJs, 'verify', '--target', ref('rewards-http/banrye-target.json'), '--spec', 'fixtures/rewards/spec.json', '--trials', '10000', '--steps', '50', '--timeout-ms', '600000', '--out', out], {
      cwd: root,
      stdio: 'ignore',
    });
    const exited = new Promise<NodeJS.Signals | number | null>((resolve) => child.on('exit', (code, sig) => resolve(sig ?? code)));
    const mine = () => spawnSync('docker', ['ps', '--all', '--quiet', '--filter', `name=banrye-p${child.pid}-`], { encoding: 'utf8' }).stdout.trim().split('\n').filter(Boolean);
    try {
      await expect.poll(mine, { timeout: 60_000, interval: 250 }).toHaveLength(2);
      child.kill(signal);
      expect(await exited).toBe(signal);
      expect(mine()).toEqual([]);
    } finally {
      // The child has its own owner token: remove its containers here, whatever the assertions found.
      if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
      const left = mine();
      if (left.length > 0) spawnSync('docker', ['rm', '--force', ...left], { encoding: 'utf8' });
    }
  }, 120_000);

  it('daemon unreachable: refuses to execute (no in-process fallback) before creating any run directory', async () => {
    const saved = process.env.DOCKER_HOST;
    const savedContext = process.env.DOCKER_CONTEXT;
    process.env.DOCKER_HOST = 'unix:///nonexistent/banrye-test.sock';
    delete process.env.DOCKER_CONTEXT;
    try {
      await expect(requireIsolation()).rejects.toThrow(/isolation prerequisites not met; refusing to execute the target/);
      const out = await tempOut();
      const target: TargetEntry = resolveTarget(ref('rewards-http/banrye-target.json'), { root });
      await expect(
        runVerification({ spec, domain, target, budget: budget(), strategies: { targeted: true, seeded: true }, stopOnFirstViolation: false, outputRoot: out }),
      ).rejects.toThrow(ConfigError);
      expect(await readdir(out)).toEqual([]);
    } finally {
      if (saved === undefined) delete process.env.DOCKER_HOST;
      else process.env.DOCKER_HOST = saved;
      if (savedContext !== undefined) process.env.DOCKER_CONTEXT = savedContext;
    }
  }, 60_000);
});
