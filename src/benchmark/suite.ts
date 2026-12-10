import { z } from 'zod';
import { ConfigError } from '../core/errors.js';

export const SUITE_SCHEMA = 'banrye.suite/v1';

const ruleId = z.string().regex(/^[A-Z]+-[0-9]{3}$/);
const action = z.strictObject({ kind: z.string().min(1), input: z.record(z.string(), z.unknown()) });

export const suiteSchema = z.strictObject({
  schemaVersion: z.literal(SUITE_SCHEMA),
  id: z.string().min(1),
  version: z.string().min(1),
  description: z.string().min(1),
  spec: z.string().min(1),
  controls: z.array(z.string().min(1)).min(1),
  /** Who wrote the defects and from what (held-out suites). Absent = same author as the engine. */
  authorship: z
    .strictObject({
      author: z.string().min(1),
      independent: z.boolean(),
      materialsRead: z.array(z.string().min(1)).min(1),
      attestation: z.string().min(1),
    })
    .optional(),
  defects: z
    .array(
      z.strictObject({
        target: z.string().min(1),
        defectClass: z.string().min(1),
        primaryRule: ruleId,
        expectedRules: z.array(ruleId).min(1),
        witness: z.array(action).min(1),
        provenance: z.string().min(1),
        note: z.string().optional(),
      }),
    )
    .min(1),
});
export type Suite = z.infer<typeof suiteSchema>;

export function parseSuite(raw: unknown): Suite {
  const parsed = suiteSchema.safeParse(raw);
  if (!parsed.success) throw new ConfigError(`invalid benchmark suite: ${parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ')}`);
  const suite = parsed.data;
  const targets = [...suite.controls, ...suite.defects.map((d) => d.target)];
  if (new Set(targets).size !== targets.length) throw new ConfigError('benchmark suite lists a target twice');
  for (const d of suite.defects) {
    if (!d.expectedRules.includes(d.primaryRule)) throw new ConfigError(`${d.target}: primaryRule ${d.primaryRule} is not in expectedRules`);
  }
  return suite;
}
