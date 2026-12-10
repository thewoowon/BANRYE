import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import type { Action } from '../../src/core/types.js';
import { canonicalEquals, canonicalHash } from '../../src/core/canonical-json.js';
import { rewardsDomain } from '../../src/domains/rewards/index.js';
import { SEEDED_BATCH_SIZE, generateSeededSequences, resolveRetries, seededSource } from '../../src/strategies/seeded.js';
import type { AnyDomainPack } from '../../src/domains/domain-pack.js';

const initial = rewardsDomain.initialState();

describe('lazy seeded generation', () => {
  /**
   * Eager reference: one fc.sample over the whole run count, exactly as the M1 baseline
   * (commit 6608358) generated sequences before lazy batching. Lazy batching must
   * reproduce this stream trial for trial.
   */
  function eagerReference(seed: number, count: number, maxSteps: number): Action[][] {
    const step = fc.record({
      fresh: rewardsDomain.actionArbitrary(initial),
      retry: fc.oneof({ weight: 4, arbitrary: fc.constant(false) }, { weight: 1, arbitrary: fc.constant(true) }),
      back: fc.nat({ max: 7 }),
    });
    return fc.sample(fc.array(step, { minLength: 1, maxLength: maxSteps }), { seed, numRuns: count }).map(resolveRetries);
  }

  it.each([
    [42, 100, 20],
    [42, 130, 12],
    [1337, 200, 20],
  ])('seed %i, %i trials, %i steps: lazy batches equal the eager single-sample stream', (seed, count, steps) => {
    expect(canonicalEquals(generateSeededSequences(rewardsDomain, initial, seed, count, steps).sequences, eagerReference(seed, count, steps))).toBe(true);
  });

  // Drift pins for the contract-v2 generator (cancelEarn added). The M1 pins
  // (contract v1) were retired with the contract bump; see docs/adr/0007.
  it.each([
    [42, 100, 20, 'sha256:dfe468468685ba1794a10658a9bcdb99e2f97df8c2c0d5ee2c88d803469ba4b2'],
    [42, 130, 12, 'sha256:bbaa650beeb365df00c94c3baa053b1a2e9989374b9e2839becf29140a664962'],
    [1337, 200, 20, 'sha256:fc5c337408af3c46315f174f17d14b5b1faf19a3e836e697b11693fdbd5a340a'],
  ])('seed %i, %i trials, %i steps matches the pinned contract-v2 stream', (seed, count, steps, golden) => {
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
