import { describe, expect, it } from 'vitest';
import { exactSignTest, median, wilson } from '../../src/benchmark/stats.js';
import { parseSuite } from '../../src/benchmark/suite.js';
import { parseSeeds } from '../../src/cli/main.js';
import { ConfigError } from '../../src/core/errors.js';
import suiteJson from '../../benchmarks/suites/public.json' with { type: 'json' };

const clone = () => JSON.parse(JSON.stringify(suiteJson)) as typeof suiteJson;

describe('benchmark statistics (hand-calculated)', () => {
  it('Wilson 95% interval', () => {
    const half = wilson(5, 10);
    expect(half.low).toBeCloseTo(0.2366, 4);
    expect(half.high).toBeCloseTo(0.7634, 4);
    // 0/n: upper = z²/(n+z²) = 3.8415/13.8415
    expect(wilson(0, 10)).toEqual({ low: 0, high: expect.closeTo(0.27753, 4) });
    expect(wilson(10, 10).low).toBeCloseTo(0.72247, 4);
    expect(wilson(10, 10).high).toBe(1);
    expect(wilson(0, 0)).toEqual({ low: 0, high: 1 });
    expect(() => wilson(3, 2)).toThrow(RangeError);
  });
  it('exact two-sided sign test on discordant pairs', () => {
    expect(exactSignTest(7, 0)).toBeCloseTo(2 / 128, 12);
    expect(exactSignTest(0, 5)).toBeCloseTo(2 / 32, 12);
    expect(exactSignTest(10, 2)).toBeCloseTo((2 * (1 + 12 + 66)) / 4096, 12);
    expect(exactSignTest(1, 1)).toBe(1);
    expect(exactSignTest(0, 0)).toBe(1);
    expect(exactSignTest(3, 9)).toBeCloseTo(exactSignTest(9, 3), 12);
  });
  it('median', () => {
    expect(median([3, 1, 2])).toBe(2);
    expect(median([4, 1, 2, 3])).toBe(2.5);
    expect(median([])).toBeNull();
  });
});

describe('benchmark suite schema', () => {
  it('accepts the shipped public suite', () => {
    expect(parseSuite(clone()).defects).toHaveLength(13);
  });
  it('rejects a primary rule outside expectedRules, duplicate targets and unknown fields', () => {
    const a = clone();
    a.defects[0]!.primaryRule = 'INV-005';
    expect(() => parseSuite(a)).toThrow(/primaryRule INV-005 is not in expectedRules/);
    const b = clone();
    b.defects.push({ ...b.defects[0]! });
    expect(() => parseSuite(b)).toThrow(/lists a target twice/);
    expect(() => parseSuite({ ...clone(), extra: 1 })).toThrow(ConfigError);
    expect(() => parseSuite({ ...clone(), schemaVersion: 'banrye.suite/v0' })).toThrow(ConfigError);
  });
});

describe('--seeds parsing', () => {
  it('accepts N, ranges and lists', () => {
    expect(parseSeeds(undefined)).toHaveLength(20);
    expect(parseSeeds('3')).toEqual([1, 2, 3]);
    expect(parseSeeds('5-7')).toEqual([5, 6, 7]);
    expect(parseSeeds('1,9,42')).toEqual([1, 9, 42]);
  });
  it('rejects malformed, empty, duplicate or out-of-range seeds', () => {
    for (const bad of ['x', '7-5', '1,1', '0', '1,-2', '3000000000,1']) expect(() => parseSeeds(bad), bad).toThrow(ConfigError);
  });
});
