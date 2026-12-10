import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { canonicalHash, canonicalJson } from '../../src/core/canonical-json.js';

describe('canonical JSON (G11)', () => {
  it('sorts keys recursively and drops whitespace', () => {
    expect(canonicalJson({ b: 1, a: { d: [1, { z: true, y: null }], c: 'x' } })).toBe('{"a":{"c":"x","d":[1,{"y":null,"z":true}]},"b":1}');
  });

  it('is independent of key insertion order and pretty-printing', () => {
    const a = { x: 1, y: [1, 2], z: { p: 'q' } };
    const b = JSON.parse(JSON.stringify({ z: { p: 'q' }, y: [1, 2], x: 1 }, null, 4)) as unknown;
    expect(canonicalHash(a)).toBe(canonicalHash(b));
  });

  it('normalizes -0 and omits undefined object properties', () => {
    expect(canonicalJson({ a: -0, b: undefined })).toBe('{"a":0}');
  });

  it.each([
    ['NaN', Number.NaN],
    ['Infinity', Number.POSITIVE_INFINITY],
    ['bigint', 1n],
    ['Map', new Map()],
    ['Date', new Date(0)],
    ['undefined array element', [1, undefined]],
    ['function', () => 1],
  ])('rejects %s instead of coercing', (_name, value) => {
    expect(() => canonicalJson(value)).toThrow(TypeError);
  });

  it('property: parse(canonical(x)) re-canonicalizes identically (idempotent)', () => {
    fc.assert(
      fc.property(fc.jsonValue(), (value) => {
        const once = canonicalJson(value);
        expect(canonicalJson(JSON.parse(once))).toBe(once);
      }),
      { seed: 7, numRuns: 300 },
    );
  });

  it('hash format is explicit', () => {
    expect(canonicalHash({})).toMatch(/^sha256:[0-9a-f]{64}$/);
  });
});
