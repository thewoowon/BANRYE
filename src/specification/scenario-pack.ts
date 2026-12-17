import { readFile } from 'node:fs/promises';
import { z } from 'zod';
import { canonicalHash } from '../core/canonical-json.js';
import { ConfigError, describeError } from '../core/errors.js';
import type { SpecPack } from '../core/types.js';
import type { AnyDomainPack, Scenario } from '../domains/domain-pack.js';
import { formatZodIssues } from '../oracle/registry.js';
import { identifier } from './schema.js';

/**
 * Scenario packs (ADR-0022): extra targeted scenarios, run after the domain's own. A scenario is search
 * input only: an explicit action sequence that the oracles judge like any other trial. It carries no
 * expectation and cannot affect a verdict, so it needs no approval; actions are validated against the domain
 * contract before anything runs. Packs are data, never executed.
 */
export const SCENARIO_PACK_SCHEMA = 'banrye.scenarios/v1';
export const MAX_PACK_SCENARIOS = 200;
export const MAX_SCENARIO_ACTIONS = 200;

const packScenarioSchema = z.strictObject({
  id: identifier,
  intent: z.string().min(1).max(1000),
  targetsRules: z.array(identifier).max(50),
  actions: z.array(z.unknown()).min(1).max(MAX_SCENARIO_ACTIONS),
  source: z.strictObject({ kind: z.enum(['human', 'inferred']), ref: z.string().min(1).max(500) }),
});

export const scenarioPackSchema = z.strictObject({
  schemaVersion: z.literal(SCENARIO_PACK_SCHEMA),
  id: identifier,
  domain: identifier,
  domainContractVersion: z.string().min(1).max(32),
  scenarios: z.array(packScenarioSchema).max(MAX_PACK_SCENARIOS),
});
export type ScenarioPackFile = z.infer<typeof scenarioPackSchema>;

export interface LoadedScenarioPack {
  readonly path: string;
  readonly id: string;
  readonly hash: string;
  readonly scenarios: readonly (Scenario & { readonly source: ScenarioPackFile['scenarios'][number]['source'] })[];
}

/**
 * Validates a pack against the domain (contract version, action schema, ids distinct from the domain's own
 * scenarios) and, when given, the spec (every `targetsRules` entry names a rule of the spec).
 */
export function parseScenarioPack(raw: unknown, domain: AnyDomainPack, spec?: SpecPack): Omit<LoadedScenarioPack, 'path'> {
  const parsed = scenarioPackSchema.safeParse(raw);
  if (!parsed.success) throw new ConfigError('invalid scenario pack', formatZodIssues(parsed.error));
  const pack = parsed.data;
  const issues: string[] = [];
  if (pack.domain !== domain.id || pack.domainContractVersion !== domain.contractVersion) {
    issues.push(`scenario pack targets ${pack.domain}@${pack.domainContractVersion}, the spec's domain is ${domain.id}@${domain.contractVersion}`);
  }
  const reserved = new Set(domain.targetedScenarios(domain.initialState()).map((s) => s.id));
  const ruleIds = spec ? new Set(spec.rules.map((r) => r.id)) : null;
  const seen = new Set<string>();
  const scenarios: LoadedScenarioPack['scenarios'][number][] = [];
  for (const s of pack.scenarios) {
    if (seen.has(s.id)) issues.push(`duplicate scenario id ${s.id}`);
    if (reserved.has(s.id)) issues.push(`scenario id ${s.id} is a built-in scenario of domain ${domain.id}`);
    seen.add(s.id);
    for (const r of s.targetsRules) if (ruleIds && !ruleIds.has(r)) issues.push(`scenario ${s.id}: targetsRules names ${r}, not a rule of spec ${spec!.id}`);
    const actions = s.actions.map((a, i) => {
      const action = domain.actionSchema.safeParse(a);
      if (!action.success) for (const issue of formatZodIssues(action.error)) issues.push(`scenario ${s.id} actions.${i}: ${issue}`);
      return action.success ? action.data : null;
    });
    if (actions.every((a) => a !== null)) scenarios.push({ id: s.id, intent: s.intent, targetsRules: s.targetsRules, actions, source: s.source });
  }
  if (issues.length > 0) throw new ConfigError('invalid scenario pack', issues);
  return { id: pack.id, hash: canonicalHash(raw), scenarios };
}

export async function loadScenarioPack(path: string, domain: AnyDomainPack, spec?: SpecPack): Promise<LoadedScenarioPack> {
  let raw: unknown;
  try {
    raw = JSON.parse(await readFile(path, 'utf8')) as unknown;
  } catch (error) {
    throw new ConfigError(`cannot read scenario pack ${path}: ${describeError(error)}`);
  }
  return { path, ...parseScenarioPack(raw, domain, spec) };
}
