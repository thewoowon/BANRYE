import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { stringifyRows } from '../../src/evidence/store.js';
import { canonicalHash } from '../../src/core/canonical-json.js';

const ROWS = new Set(['cells']);

describe('stringifyRows (row-per-line JSON for large evidence tables)', () => {
  it('parses back to exactly the value JSON.stringify would produce, so canonical hashes are unchanged', () => {
    fc.assert(
      fc.property(
        fc.dictionary(fc.string(), fc.jsonValue()),
        fc.array(fc.jsonValue()),
        (rest, cells) => {
          const value = { ...rest, cells };
          const text = stringifyRows(value, ROWS);
          const reference = JSON.parse(JSON.stringify(value)) as unknown;
          expect(JSON.parse(text)).toEqual(reference);
          expect(canonicalHash(JSON.parse(text))).toBe(canonicalHash(reference));
        },
      ),
    );
  });

  it('writes each row on its own line, in order, and leaves other fields indented', () => {
    const value = { schemaVersion: 'x/v1', cells: [{ a: 1, b: [1, 2] }, { a: 2, b: null }, null], aggregates: { k: [1] } };
    const lines = stringifyRows(value, ROWS).split('\n');
    expect(lines).toContain('    {"a":1,"b":[1,2]},');
    expect(lines).toContain('    {"a":2,"b":null},');
    expect(lines).toContain('    null');
    expect(lines.indexOf('    {"a":1,"b":[1,2]},')).toBeLessThan(lines.indexOf('    {"a":2,"b":null},'));
    expect(lines).toContain('  "aggregates": {');
    expect(stringifyRows(value, ROWS).endsWith('}\n')).toBe(true);
  });

  it('drops undefined fields and honours toJSON like JSON.stringify', () => {
    const value = { a: undefined, when: new Date(0), cells: [{ x: undefined, y: 1 }] };
    expect(JSON.parse(stringifyRows(value, ROWS))).toEqual({ when: '1970-01-01T00:00:00.000Z', cells: [{ y: 1 }] });
  });

  it('handles empty objects and empty row arrays', () => {
    expect(JSON.parse(stringifyRows({}, ROWS))).toEqual({});
    expect(JSON.parse(stringifyRows({ cells: [] }, ROWS))).toEqual({ cells: [] });
  });
});
