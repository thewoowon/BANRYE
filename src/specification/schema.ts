import { z } from 'zod';
import type { SpecPack } from '../core/types.js';
import { ConfigError } from '../core/errors.js';
import { formatZodIssues } from '../oracle/registry.js';
import type { AnyDomainPack } from '../domains/domain-pack.js';

export const SPEC_SCHEMA_VERSION = 'banrye.spec/v1';

export const identifier = z
  .string()
  .min(1)
  .max(64)
  .regex(/^[A-Za-z0-9][A-Za-z0-9._-]*$/, 'must be an identifier ([A-Za-z0-9._-], starting alphanumeric)');

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}(T[\d:.]+(Z|[+-]\d{2}:\d{2})?)?$/, 'must be an ISO-8601 date');

const ruleSchema = z
  .strictObject({
    id: identifier,
    version: z.string().min(1).max(32),
    title: z.string().min(1).max(200),
    statement: z.string().min(1).max(2000),
    approval: z.enum(['draft', 'approved', 'rejected']),
    approvalRecord: z
      .strictObject({
        by: z.string().min(1).max(200),
        date: isoDate,
        scope: z.string().min(1).max(500),
        ruleHash: z.string().regex(/^sha256:[0-9a-f]{64}$/, 'must be a sha256: content hash').optional(),
      })
      .optional(),
    source: z.strictObject({ kind: z.enum(['human', 'document', 'inferred']), ref: z.string().min(1).max(500) }),
    oracleId: z.string().min(1).max(128),
    params: z.record(z.string(), z.unknown()),
    assumptions: z.array(z.string().min(1).max(1000)).max(50),
    requiredEvidence: z.array(z.string().min(1).max(500)).max(50),
  })
  .superRefine((rule, ctx) => {
    if (rule.approval === 'approved' && rule.approvalRecord === undefined) {
      ctx.addIssue({ code: 'custom', path: ['approvalRecord'], message: 'approved rules require an approvalRecord' });
    }
  });

const specPackSchema = z.strictObject({
  schemaVersion: z.literal(SPEC_SCHEMA_VERSION),
  id: identifier,
  version: z.string().min(1).max(32),
  title: z.string().min(1).max(200),
  domain: identifier,
  domainContractVersion: z.string().min(1).max(32),
  approvalScope: z.string().min(1).max(1000),
  rules: z.array(ruleSchema).min(1).max(500),
});

/**
 * Parse and validate a specification pack against the structural schema and
 * the registry of domain packs. Rejects (ConfigError):
 * - structurally invalid packs, unknown fields, wrong schemaVersion;
 * - duplicate rule IDs;
 * - unknown domain or contract-version mismatch;
 * - unknown oracle IDs (for every rule, including drafts) and invalid oracle params.
 * Approval is *not* decided here; see `resolveRuleAuthority`.
 */
export function parseSpecPack(raw: unknown, domains: ReadonlyMap<string, AnyDomainPack>): SpecPack {
  const parsed = specPackSchema.safeParse(raw);
  if (!parsed.success) throw new ConfigError('invalid specification pack', formatZodIssues(parsed.error));
  const pack = parsed.data;
  const issues: string[] = [];

  const seen = new Set<string>();
  for (const rule of pack.rules) {
    if (seen.has(rule.id)) issues.push(`duplicate rule id: ${rule.id}`);
    seen.add(rule.id);
  }

  const domain = domains.get(pack.domain);
  if (!domain) {
    issues.push(`unknown domain: ${pack.domain}`);
  } else {
    if (domain.contractVersion !== pack.domainContractVersion) {
      issues.push(
        `domain contract version mismatch: spec targets ${pack.domain}@${pack.domainContractVersion}, engine provides @${domain.contractVersion}`,
      );
    }
    for (const rule of pack.rules) {
      const oracle = domain.oracles.get(rule.oracleId);
      if (!oracle) {
        issues.push(`rule ${rule.id}: unknown oracle ${rule.oracleId} (registry: ${domain.oracles.ids().join(', ')})`);
        continue;
      }
      const params = oracle.paramsSchema.safeParse(rule.params);
      if (!params.success) {
        for (const issue of formatZodIssues(params.error)) issues.push(`rule ${rule.id} params: ${issue}`);
      }
    }
  }

  if (issues.length > 0) throw new ConfigError('invalid specification pack', issues);
  return pack as SpecPack;
}
