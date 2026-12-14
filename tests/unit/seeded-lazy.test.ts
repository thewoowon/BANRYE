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
    expect(canonicalEquals(generateSeededSequences(rewardsDomain, initial, seed, count, steps, { profile: 'v1' }).sequences, eagerReference(seed, count, steps))).toBe(true);
  });

  // Drift pins for the contract-v2 generator (cancelEarn added), now the v1 profile: ADR-0014
  // kept it reproducible bit for bit. The M1 pins (contract v1) were retired; see docs/adr/0007.
  it.each([
    [42, 100, 20, 'sha256:dfe468468685ba1794a10658a9bcdb99e2f97df8c2c0d5ee2c88d803469ba4b2'],
    [42, 130, 12, 'sha256:bbaa650beeb365df00c94c3baa053b1a2e9989374b9e2839becf29140a664962'],
    [1337, 200, 20, 'sha256:fc5c337408af3c46315f174f17d14b5b1faf19a3e836e697b11693fdbd5a340a'],
  ])('seed %i, %i trials, %i steps matches the pinned contract-v2 stream (v1 profile, also the default)', (seed, count, steps, golden) => {
    expect(canonicalHash(generateSeededSequences(rewardsDomain, initial, seed, count, steps, { profile: 'v1' }).sequences)).toBe(golden);
    const byDefault = generateSeededSequences(rewardsDomain, initial, seed, count, steps);
    expect(canonicalHash(byDefault.sequences)).toBe(golden);
    expect(byDefault.generator).not.toHaveProperty('profile');
  });

  /** Eager reference for the v2 profile (ADR-0014): one focus per trial. */
  function eagerReferenceV2(seed: number, count: number, maxSteps: number): Action[][] {
    const retry = fc.oneof({ weight: 4, arbitrary: fc.constant(false) }, { weight: 1, arbitrary: fc.constant(true) });
    const sequence = fc
      .nat({ max: 1023 })
      .chain((focus) => fc.array(fc.record({ fresh: rewardsDomain.actionArbitrary(initial, { focus }), retry, back: fc.nat({ max: 7 }) }), { minLength: 1, maxLength: maxSteps }));
    return fc.sample(sequence, { seed, numRuns: count }).map(resolveRetries);
  }

  it.each([
    [42, 100, 20],
    [1337, 200, 20],
  ])('v2: seed %i, %i trials, %i steps: lazy batches equal the eager stream', (seed, count, steps) => {
    const lazy = generateSeededSequences(rewardsDomain, initial, seed, count, steps, { profile: 'v2' });
    expect(lazy.generator.profile).toBe('v2');
    expect(canonicalEquals(lazy.sequences, eagerReferenceV2(seed, count, steps))).toBe(true);
  });

  it('v1 descriptors carry no profile field (older evidence stays schema-identical)', () => {
    expect(generateSeededSequences(rewardsDomain, initial, 42, 2, 5, { profile: 'v1' }).generator).not.toHaveProperty('profile');
    expect(() => generateSeededSequences(rewardsDomain, initial, 42, 2, 5, { profile: 'v3' as never })).toThrow(RangeError);
  });

  it('v2 concentrates a trial on one account, uses long-tail keys and observes more often than v1', () => {
    const stats = (profile: 'v1' | 'v2') => {
      const seqs = generateSeededSequences(rewardsDomain, initial, 7, 400, 20, { profile }).sequences.filter((s) => s.length >= 8);
      let focusShare = 0;
      let tailKeys = 0;
      let queries = 0;
      let actions = 0;
      for (const seq of seqs) {
        const counts = new Map<string, number>();
        for (const a of seq) {
          const i = a.input as Record<string, unknown>;
          const acct = `${String(i['storeId'])}/${String(i['accountId'])}`;
          counts.set(acct, (counts.get(acct) ?? 0) + 1);
          if (typeof i['requestKey'] === 'string' && !['k1', 'k2', 'k3'].includes(i['requestKey'])) tailKeys++;
          if (a.kind === 'query') queries++;
          actions++;
        }
        focusShare += Math.max(...counts.values()) / seq.length;
      }
      return { focus: focusShare / seqs.length, tail: tailKeys / actions, query: queries / actions };
    };
    const v1 = stats('v1');
    const v2 = stats('v2');
    expect(v1.tail).toBe(0);
    expect(v2.tail).toBeGreaterThan(0.05);
    expect(v2.focus).toBeGreaterThan(v1.focus + 0.2);
    expect(v2.query).toBeGreaterThan(v1.query * 2);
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
