import { describe, expect, it } from 'vitest';
import { buildArgs, dockerEnv, hardenedRunArgs, MANAGED_LABEL, OWNER_TOKEN } from '../../src/runner/docker.js';

/** Static checks of the isolation flags (ADR-0015); they hold even where no docker daemon is available. */
describe('runner docker arguments', () => {
  const limits = { memoryMb: 128, cpus: 0.5, pids: 32, tmpfsMb: 8 };

  it('dockerEnv passes only the daemon-connection allowlist', () => {
    const env = dockerEnv({ PATH: '/bin', HOME: '/h', DOCKER_HOST: 'unix:///d.sock', AWS_SECRET_ACCESS_KEY: 's', GITHUB_TOKEN: 't', SSH_AUTH_SOCK: '/a' });
    expect(env).toEqual({ PATH: '/bin', HOME: '/h', DOCKER_HOST: 'unix:///d.sock' });
  });

  it('every container is hardened and labelled', () => {
    const args = hardenedRunArgs('n', limits, 'none');
    const pairs = new Map<string, string[]>();
    for (let i = 0; i < args.length; i++) {
      const a = args[i]!;
      if (a.startsWith('--') && args[i + 1] !== undefined && !args[i + 1]!.startsWith('--')) {
        pairs.set(a, [...(pairs.get(a) ?? []), args[i + 1]!]);
        i++;
      } else pairs.set(a, [...(pairs.get(a) ?? []), '']);
    }
    expect(pairs.get('--network')).toEqual(['none']);
    expect(pairs.has('--read-only')).toBe(true);
    expect(pairs.get('--user')).toEqual(['65534:65534']);
    expect(pairs.get('--cap-drop')).toEqual(['ALL']);
    expect(pairs.get('--security-opt')).toEqual(['no-new-privileges']);
    expect(pairs.get('--ipc')).toEqual(['none']);
    expect(pairs.get('--pids-limit')).toEqual(['32']);
    expect(pairs.get('--memory')).toEqual(['128m']);
    expect(pairs.get('--memory-swap')).toEqual(['128m']);
    expect(pairs.get('--cpus')).toEqual(['0.5']);
    expect(pairs.get('--tmpfs')).toEqual(['/tmp:rw,noexec,nosuid,size=8m']);
    expect(pairs.get('--label')).toEqual([`${MANAGED_LABEL}=${OWNER_TOKEN}`]);
    for (const forbidden of ['-e', '--env', '--env-file', '-v', '--volume', '--mount', '--privileged', '--cap-add', '--device', '-p', '--publish', '--pid', '--userns']) {
      expect(args).not.toContain(forbidden);
    }
    expect(hardenedRunArgs('n', limits, { container: 'sut' })).toContain('container:sut');
  });

  it('image builds never use the network or pull', () => {
    const args = buildArgs('/ctx', '/ctx/Dockerfile', 'tag');
    expect(args.slice(0, 4)).toEqual(['build', '--network', 'none', '--pull=false']);
    expect(args).not.toContain('--build-arg');
  });
});
