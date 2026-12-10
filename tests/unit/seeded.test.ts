import { describe, expect, it } from 'vitest';
import { generateSeededSequences, resolveRetries } from '../../src/strategies/seeded.js';
import { rewardsDomain } from '../../src/domains/rewards/index.js';
import { canonicalJson } from '../../src/core/canonical-json.js';

const initial = rewardsDomain.initialState();

describe('seeded generation (G06)', () => {
  it('is deterministic for a seed and records generator provenance', () => {
    const a = generateSeededSequences(rewardsDomain, initial, 42, 25, 10);
    const b = generateSeededSequences(rewardsDomain, initial, 42, 25, 10);
    expect(canonicalJson(a.sequences)).toBe(canonicalJson(b.sequences));
    expect(a.generator).toMatchObject({ name: 'fast-check', seed: 42, numRuns: 25, maxLength: 10 });
    expect(a.generator.version).toMatch(/^\d+\.\d+\.\d+$/);
  });

  it('different seeds give different sequences', () => {
    const a = generateSeededSequences(rewardsDomain, initial, 1, 10, 10);
    const b = generateSeededSequences(rewardsDomain, initial, 2, 10, 10);
    expect(canonicalJson(a.sequences)).not.toBe(canonicalJson(b.sequences));
  });

  it('trial i is independent of numRuns (prefix-consistent), so seed + index identifies a trial', () => {
    const short = generateSeededSequences(rewardsDomain, initial, 42, 5, 10).sequences;
    const long = generateSeededSequences(rewardsDomain, initial, 42, 50, 10).sequences;
    expect(canonicalJson(long.slice(0, 5))).toBe(canonicalJson(short));
  });

  it('respects count and length bounds and every action passes the domain schema', () => {
    const { sequences } = generateSeededSequences(rewardsDomain, initial, 9, 60, 7);
    expect(sequences).toHaveLength(60);
    for (const seq of sequences) {
      expect(seq.length).toBeGreaterThanOrEqual(1);
      expect(seq.length).toBeLessThanOrEqual(7);
      for (const action of seq) expect(rewardsDomain.actionSchema.safeParse(action).success).toBe(true);
    }
    expect(generateSeededSequences(rewardsDomain, initial, 9, 0, 7).sequences).toEqual([]);
  });

  it('produces verbatim retries of earlier steps', () => {
    const { sequences } = generateSeededSequences(rewardsDomain, initial, 42, 100, 12);
    const withRetry = sequences.filter((seq) => seq.some((a, i) => seq.slice(0, i).some((b) => canonicalJson(a) === canonicalJson(b))));
    expect(withRetry.length).toBeGreaterThan(30);
  });

  it('resolveRetries copies the referenced earlier action and keeps the first step fresh', () => {
    const f = (n: number) => ({ kind: 'k', input: { n } });
    const out = resolveRetries([
      { fresh: f(1), retry: true, back: 5 },
      { fresh: f(2), retry: false, back: 0 },
      { fresh: f(3), retry: true, back: 1 },
    ]);
    expect(out.map((a) => a.input['n'])).toEqual([1, 2, 1]);
  });
});
