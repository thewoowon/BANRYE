import { createHash } from 'node:crypto';

/**
 * Canonical JSON serialization used for every integrity hash in BANRYE.
 *
 * Rules (a strict subset of RFC 8785 / JCS sufficient for BANRYE artifacts):
 * 1. Objects: keys sorted by UTF-16 code unit order (JS default sort); no whitespace.
 *    Properties whose value is `undefined` are omitted (as JSON.stringify does).
 * 2. Arrays: order preserved; `undefined` elements are rejected.
 * 3. Strings: JSON.stringify escaping.
 * 4. Numbers: must be finite; serialized with JSON.stringify. BANRYE artifacts only
 *    contain safe integers and finite numbers; -0 is normalized to 0.
 * 5. Booleans and null as JSON literals.
 * 6. Anything else (bigint, function, symbol, non-finite numbers, non-plain objects
 *    such as Map/Date) is rejected with an error rather than silently coerced.
 *
 * The hash is SHA-256 over the UTF-8 bytes of the canonical string, hex encoded.
 * Files on disk are pretty-printed for humans; hashes are computed over the
 * canonical form of the parsed content, so whitespace never changes a hash.
 */
export function canonicalJson(value: unknown): string {
  return serialize(value, '$');
}

function serialize(value: unknown, path: string): string {
  if (value === null) return 'null';
  switch (typeof value) {
    case 'boolean':
      return value ? 'true' : 'false';
    case 'string':
      return JSON.stringify(value);
    case 'number': {
      if (!Number.isFinite(value)) throw new TypeError(`canonicalJson: non-finite number at ${path}`);
      return JSON.stringify(Object.is(value, -0) ? 0 : value);
    }
    case 'object': {
      if (Array.isArray(value)) {
        const parts = value.map((item, i) => {
          if (item === undefined) throw new TypeError(`canonicalJson: undefined array element at ${path}[${i}]`);
          return serialize(item, `${path}[${i}]`);
        });
        return `[${parts.join(',')}]`;
      }
      const proto = Object.getPrototypeOf(value) as unknown;
      if (proto !== Object.prototype && proto !== null) {
        throw new TypeError(`canonicalJson: non-plain object at ${path}`);
      }
      const record = value as Record<string, unknown>;
      const keys = Object.keys(record).sort();
      const parts: string[] = [];
      for (const key of keys) {
        const v = record[key];
        if (v === undefined) continue;
        parts.push(`${JSON.stringify(key)}:${serialize(v, `${path}.${key}`)}`);
      }
      return `{${parts.join(',')}}`;
    }
    default:
      throw new TypeError(`canonicalJson: unsupported ${typeof value} at ${path}`);
  }
}

export function sha256Hex(data: string | Uint8Array): string {
  return createHash('sha256').update(data).digest('hex');
}

/** SHA-256 of the canonical JSON form. Prefixed to make the algorithm explicit in artifacts. */
export function canonicalHash(value: unknown): string {
  return `sha256:${sha256Hex(canonicalJson(value))}`;
}

/** Deep structural equality via canonical form. */
export function canonicalEquals(a: unknown, b: unknown): boolean {
  return canonicalJson(a) === canonicalJson(b);
}
