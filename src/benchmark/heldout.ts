import { z } from 'zod';
import { canonicalHash } from '../core/canonical-json.js';

/**
 * Held-out evaluation support: static safety lint for submitted variant sources,
 * the seal (hash commitment published by the author before the engine runs) and
 * the freeze (engine identity recorded before the submission is opened).
 *
 * The lint is a review aid, NOT a sandbox: submitted code still runs in-process and
 * must also be reviewed by a person (docs/heldout/README.md checklist).
 */
export const SEAL_SCHEMA = 'banrye.heldout-seal/v1';
export const FREEZE_SCHEMA = 'banrye.heldout-freeze/v1';

export interface SafetyFinding {
  readonly file: string;
  readonly line: number;
  readonly rule: string;
  readonly text: string;
}

/** Import specifiers a held-out variant may use. */
export const ALLOWED_VARIANT_IMPORTS: readonly string[] = ['../../service.js'];

const FORBIDDEN: readonly { rule: string; pattern: RegExp }[] = [
  { rule: 'dynamic-code', pattern: /\beval\s*\(|new\s+Function\s*\(|\bimport\s*\(|\brequire\s*\(/ },
  { rule: 'process-or-global', pattern: /\bprocess\b|\bglobalThis\b|\bglobal\s*\.|\bwindow\b/ },
  { rule: 'network-or-io', pattern: /\bfetch\s*\(|\bXMLHttpRequest\b|\bWebSocket\b/ },
  { rule: 'timers', pattern: /\bset(Timeout|Interval|Immediate)\s*\(|\bqueueMicrotask\s*\(/ },
  { rule: 'nondeterminism', pattern: /\bMath\.random\b|\bDate\b|\bperformance\b|\bcrypto\b/ },
  { rule: 'shared-memory', pattern: /\bSharedArrayBuffer\b|\bAtomics\b|\bWebAssembly\b/ },
  { rule: 'prototype-tampering', pattern: /\.prototype\b|__proto__|Object\.(setPrototypeOf|defineProperty)\b/ },
  { rule: 'unbounded-loop', pattern: /while\s*\(\s*true\s*\)|for\s*\(\s*;\s*;\s*\)/ },
];

/** Line-level lint of one submitted variant source. Comments are not exempt (keeps the rule simple and strict). */
export function lintVariantSource(file: string, text: string): SafetyFinding[] {
  const findings: SafetyFinding[] = [];
  const lines = text.split('\n');
  lines.forEach((raw, i) => {
    const line = raw.trim();
    // Any `from '<spec>'` (also the closing line of a multi-line import/export) and bare `import '<spec>'`.
    const specifiers = [...line.matchAll(/\bfrom\s*['"]([^'"]+)['"]/g), ...line.matchAll(/\bimport\s*['"]([^'"]+)['"]/g)].map((m) => m[1] as string);
    for (const spec of specifiers) {
      if (!ALLOWED_VARIANT_IMPORTS.includes(spec)) {
        findings.push({ file, line: i + 1, rule: 'import', text: `import of "${spec}" (allowed: ${ALLOWED_VARIANT_IMPORTS.join(', ')})` });
      }
    }
    for (const { rule, pattern } of FORBIDDEN) {
      if (pattern.test(line)) findings.push({ file, line: i + 1, rule, text: line.slice(0, 160) });
    }
  });
  return findings;
}

const hashString = z.string().regex(/^sha256:[0-9a-f]{64}$/);
const fileHash = z.strictObject({ path: z.string().min(1), sha256: hashString });

export const sealSchema = z.strictObject({
  schemaVersion: z.literal(SEAL_SCHEMA),
  createdAt: z.string().min(1),
  suite: z.strictObject({ path: z.string().min(1), id: z.string().min(1), version: z.string().min(1), hash: hashString }),
  files: z.array(fileHash).min(1),
  sealHash: hashString,
  note: z.string(),
});
export type Seal = z.infer<typeof sealSchema>;

export const freezeSchema = z.strictObject({
  schemaVersion: z.literal(FREEZE_SCHEMA),
  createdAt: z.string().min(1),
  engine: z.strictObject({ name: z.literal('banrye'), version: z.string().min(1), codeHash: hashString, codeRoot: z.string().min(1) }),
  gitHead: z.string().nullable(),
  spec: z.strictObject({ path: z.string().min(1), hash: hashString }),
  fixtureFiles: z.array(fileHash).min(1),
  note: z.string(),
});
export type Freeze = z.infer<typeof freezeSchema>;

/** The seal hash commits to the suite content and every listed file (order-independent). */
export function sealHashOf(suiteHash: string, files: readonly { path: string; sha256: string }[]): string {
  const sorted = [...files].sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  return canonicalHash({ schema: SEAL_SCHEMA, suiteHash, files: sorted });
}
