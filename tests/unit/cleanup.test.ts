import { describe, expect, it } from 'vitest';
import { cleanupContainers, type CleanupDeps } from '../../src/application/cleanup.js';
import { ownerProcessState, type ManagedContainer } from '../../src/runner/docker.js';

const c = (name: string, owner: string): ManagedContainer => ({ id: `${name}-id`, name, owner, state: 'running', createdAt: '2026-12-18' });
const CONTAINERS = [
  c('banrye-p100-aa-sut-1', 'p100-aa'), // owner gone
  c('banrye-p200-bb-sut-1', 'p200-bb'), // owner alive
  c('banrye-x-sut-1', 'custom'), // owner label not recognised
  c('someone-else', 'p100-aa'), // carries the label but not the runner naming
];

function deps(removeFails: string[] = []): CleanupDeps & { removed: string[] } {
  const removed: string[] = [];
  return {
    removed,
    list: async () => CONTAINERS,
    remove: async (id) => (removeFails.includes(id) ? { ok: false, error: 'daemon said no' } : (removed.push(id), { ok: true, error: '' })),
    ownerState: (owner) => (owner === 'p100-aa' ? 'gone' : owner === 'p200-bb' ? 'alive' : 'unknown'),
  };
}

describe('banrye cleanup (ADR-0027)', () => {
  it('removes only runner-named containers whose owner process is gone; keeps live, unknown and foreign ones', async () => {
    const d = deps();
    const r = await cleanupContainers({ dryRun: false, includeLive: false }, d);
    expect(d.removed).toEqual(['banrye-p100-aa-sut-1-id']);
    expect(r.entries.map((e) => [e.name, e.action])).toEqual([
      ['banrye-p100-aa-sut-1', 'removed'],
      ['banrye-p200-bb-sut-1', 'kept'],
      ['banrye-x-sut-1', 'kept'],
      ['someone-else', 'kept'],
    ]);
    expect(r).toMatchObject({ removed: 1, kept: 3, failed: 0 });
  });

  it('--include-live also removes live and unknown owners, never a container outside the runner naming', async () => {
    const d = deps();
    await cleanupContainers({ dryRun: false, includeLive: true }, d);
    expect(d.removed).toEqual(['banrye-p100-aa-sut-1-id', 'banrye-p200-bb-sut-1-id', 'banrye-x-sut-1-id']);
  });

  it('--dry-run removes nothing and says what it would remove', async () => {
    const d = deps();
    const r = await cleanupContainers({ dryRun: true, includeLive: false }, d);
    expect(d.removed).toEqual([]);
    expect(r.entries.filter((e) => e.action === 'would_remove').map((e) => e.name)).toEqual(['banrye-p100-aa-sut-1']);
    expect(r.removed).toBe(0);
  });

  it('a failed removal is reported per container, not hidden', async () => {
    const r = await cleanupContainers({ dryRun: false, includeLive: true }, deps(['banrye-p200-bb-sut-1-id']));
    expect(r).toMatchObject({ removed: 2, failed: 1 });
    expect(r.entries.find((e) => e.action === 'failed')).toMatchObject({ name: 'banrye-p200-bb-sut-1', reason: expect.stringContaining('daemon said no') as unknown });
  });

  it('reads the owner process from the label written by the runner', () => {
    expect(ownerProcessState('p123-0a1b', (pid) => pid === 123)).toBe('alive');
    expect(ownerProcessState('p123-0a1b', () => false)).toBe('gone');
    expect(ownerProcessState('p123', () => true)).toBe('unknown');
    expect(ownerProcessState('x123-ab', () => true)).toBe('unknown');
    expect(ownerProcessState(`p${process.pid}-ab`)).toBe('alive');
  });
});
