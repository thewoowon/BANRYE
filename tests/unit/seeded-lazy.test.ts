import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import type { Action } from '../../src/core/types.js';
import { canonicalHash } from '../../src/core/canonical-json.js';
import { rewardsDomain } from '../../src/domains/rewards/index.js';
import { SEEDED_BATCH_SIZE, generateSeededSequences, seededSource } from '../../src/strategies/seeded.js';
import type { AnyDomainPack } from '../../src/domains/domain-pack.js';

const initial = rewardsDomain.initialState();

describe('lazy seeded generation', () => {
  // Golden hashes computed by the M1 baseline (commit 6608358, eager fc.sample) in a separate
  // worktree. They prove lazy batching regenerates exactly the sequences of earlier evidence.
  it.each([
    [42, 100, 20, 'sha256:8b28594ffd6b8259259e299be503dfac715ebcf3f6b3d5dc681a20ed8a940895'],
    [42, 130, 12, 'sha256:6861b9022638f122cd77efc0db2befdd2d20d7f5e431055497c19f4977638cb5'],
    [1337, 200, 20, 'sha256:439cc0f7148e3fc270d402935a197ad7d6dbe6785e6608d28f91a533854491b1'],
  ])('seed %i, %i trials, %i steps matches the M1 baseline stream', (seed, count, steps, golden) => {
    expect(canonicalHash(generateSeededSequences(rewardsDomain, initial, seed, count, steps).sequences)).toBe(golden);
  });

  it('yields exactly numRuns sequences across batch boundaries', () => {
    for (const count of [0, 1, SEEDED_BATCH_SIZE - 1, SEEDED_BATCH_SIZE, SEEDED_BATCH_SIZE + 1, 3 * SEEDED_BATCH_SIZE + 5]) {
      expect([...seededSource(rewardsDomain, initial, 5, count, 6).sequences]).toHaveLength(count);
    }
  });

  it('only generates the batch being consumed', () => {
    let generated = 0;
    const counting: AnyDomainPack = {
      ...rewardsDomain,
      actionArbitrary: () => fc.constant(null).map((): Action => (generated++, { kind: 'query', input: { storeId: 's1', accountId: 'a1' } })),
    };
    const source = seededSource(counting, initial, 42, 10_000, 5);
    expect(generated).toBe(0); // nothing generated at planning time
    const it = source.sequences[Symbol.iterator]();
    for (let i = 0; i < 3; i++) it.next();
    expect(generated).toBeGreaterThan(0);
    expect(generated).toBeLessThanOrEqual(SEEDED_BATCH_SIZE * 5); // one batch, not 10,000 trials
  });
});
