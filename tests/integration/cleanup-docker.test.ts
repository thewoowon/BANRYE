import { afterAll, describe, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { cleanupContainers } from '../../src/application/cleanup.js';
import { MANAGED_LABEL, docker, listManagedContainers, ownerProcessState } from '../../src/runner/docker.js';

/**
 * `banrye cleanup` against a real Docker daemon (ADR-0027). Containers are only created (`docker create`), never
 * started, from the pinned base image the runner tests use. The listing is the real one, narrowed to this test's
 * own containers so other containers on the machine (including real leftovers) are not touched by the test.
 */
const BASE_IMAGE = 'python@sha256:5e2bdb1b0d542d5039cffb8181c65930093949194a65c365dfb1b0fe13a4fa5b';
const dockerOk = spawnSync('docker', ['version', '--format', '{{.Server.Version}}'], { encoding: 'utf8', timeout: 20_000 }).status === 0;
const imageOk = dockerOk && spawnSync('docker', ['image', 'inspect', BASE_IMAGE], { encoding: 'utf8', timeout: 20_000 }).status === 0;
if (!imageOk) console.warn('[cleanup-docker] skipping: docker daemon or pinned base image unavailable');

const tag = randomBytes(4).toString('hex');
const deadPid = spawnSync(process.execPath, ['-e', '']).pid; // exited before the test runs
const created: string[] = [];
function create(name: string, owner: string | null): void {
  const args = ['create', '--name', name, ...(owner === null ? [] : ['--label', `${MANAGED_LABEL}=${owner}`]), '--network', 'none', BASE_IMAGE, 'true'];
  const r = spawnSync('docker', args, { encoding: 'utf8', timeout: 60_000 });
  if (r.status !== 0) throw new Error(`docker create failed: ${r.stderr}`);
  created.push(name);
}

describe.skipIf(!imageOk)('banrye cleanup against docker (ADR-0027)', () => {
  afterAll(() => {
    spawnSync('docker', ['rm', '--force', ...created], { encoding: 'utf8', timeout: 60_000 });
  });

  it('removes a leftover of a dead engine process; keeps a live owner, a foreign name and unlabelled containers', async () => {
    const orphan = `banrye-p${deadPid}-${tag}-sut-orphan`;
    const live = `banrye-p${process.pid}-${tag}-sut-live`;
    const foreign = `cleanup-test-${tag}-foreign`;
    const unlabelled = `banrye-p${deadPid}-${tag}-unlabelled`;
    create(orphan, `p${deadPid}-${tag}`);
    create(live, `p${process.pid}-${tag}`);
    create(foreign, `p${deadPid}-${tag}`);
    create(unlabelled, null);
    expect(ownerProcessState(`p${deadPid}-${tag}`)).toBe('gone');

    const mine = async () => (await listManagedContainers()).filter((c) => c.name.includes(tag));
    expect((await mine()).map((c) => c.name).sort()).toEqual([foreign, live, orphan].sort()); // unlabelled is never listed

    const dry = await cleanupContainers({ dryRun: true, includeLive: false }, { list: mine, remove: async () => { throw new Error('dry run must not remove'); }, ownerState: ownerProcessState });
    expect(dry.entries.filter((e) => e.action === 'would_remove').map((e) => e.name)).toEqual([orphan]);

    const r = await cleanupContainers({ dryRun: false, includeLive: false }, {
      list: mine,
      remove: async (id) => {
        const d = await docker(['rm', '--force', id], 30_000);
        return { ok: d.code === 0, error: d.stderr };
      },
      ownerState: ownerProcessState,
    });
    expect(r).toMatchObject({ removed: 1, failed: 0, kept: 2 });
    const left = spawnSync('docker', ['ps', '--all', '--format', '{{.Names}}', '--filter', `name=${tag}`], { encoding: 'utf8' }).stdout.split('\n').filter(Boolean).sort();
    expect(left).toEqual([foreign, live, unlabelled].sort());
  }, 120_000);
});
