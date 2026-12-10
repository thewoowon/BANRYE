import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { lintVariantSource, sealHashOf } from '../../src/benchmark/heldout.js';

const rules = (src: string) => lintVariantSource('v.ts', src).map((f) => f.rule);
const header = "import { RewardsService } from '../../service.js';\n";

describe('held-out variant lint (review aid, not a sandbox)', () => {
  it('the published variant template is clean', () => {
    expect(lintVariantSource('template', readFileSync('docs/heldout/variant-template.ts.txt', 'utf8'))).toEqual([]);
  });

  it('flags imports other than ../../service.js, including multi-line, re-export and side-effect imports', () => {
    expect(rules("import { readFileSync } from 'node:fs';")).toEqual(['import']);
    expect(rules("import {\n  readFileSync,\n} from 'node:fs';")).toEqual(['import']);
    expect(rules("export * from '../../adapter.js';")).toEqual(['import']);
    expect(rules("import 'node:child_process';")).toEqual(['import']);
    expect(rules("import { X } from '../../service.js'; import { Y } from 'node:os';")).toEqual(['import']);
    expect(rules(header)).toEqual([]);
  });

  it.each([
    ['dynamic-code', 'const f = eval("1");'],
    ['dynamic-code', 'const g = new Function("return 1");'],
    ['dynamic-code', "const m = await import('node:fs');"],
    ['dynamic-code', "const r = require('fs');"],
    ['process-or-global', 'const e = process.env.X;'],
    ['process-or-global', 'globalThis.x = 1;'],
    ['network-or-io', "fetch('http://example.invalid');"],
    ['timers', 'setTimeout(() => {}, 0);'],
    ['timers', 'queueMicrotask(() => {});'],
    ['nondeterminism', 'const r = Math.random();'],
    ['nondeterminism', 'const t = Date.now();'],
    ['shared-memory', 'new SharedArrayBuffer(8);'],
    ['prototype-tampering', 'Array.prototype.push = () => 0;'],
    ['prototype-tampering', 'Object.defineProperty(a, "b", {});'],
    ['unbounded-loop', 'while (true) {}'],
    ['unbounded-loop', 'for (;;) {}'],
  ])('flags %s: %s', (rule, line) => {
    expect(rules(header + line)).toContain(rule);
  });

  it('reports the 1-based line of each finding', () => {
    expect(lintVariantSource('v.ts', `${header}\nconst t = Date.now();`)[0]).toMatchObject({ file: 'v.ts', line: 3, rule: 'nondeterminism' });
  });
});

describe('seal hash', () => {
  const h = (c: string) => `sha256:${c.repeat(64)}`;
  const files = [
    { path: 'b.ts', sha256: h('1') },
    { path: 'a.json', sha256: h('2') },
  ];
  it('is order-independent over files', () => {
    expect(sealHashOf(h('0'), files)).toBe(sealHashOf(h('0'), [...files].reverse()));
  });
  it('changes with the suite hash, any file hash, any path, or an added file', () => {
    const base = sealHashOf(h('0'), files);
    expect(sealHashOf(h('9'), files)).not.toBe(base);
    expect(sealHashOf(h('0'), [{ ...files[0]!, sha256: h('3') }, files[1]!])).not.toBe(base);
    expect(sealHashOf(h('0'), [{ ...files[0]!, path: 'c.ts' }, files[1]!])).not.toBe(base);
    expect(sealHashOf(h('0'), [...files, { path: 'x.ts', sha256: h('4') }])).not.toBe(base);
  });
});
