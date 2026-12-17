import type { Budget } from '../core/types.js';
import { ConfigError } from '../core/errors.js';
import type { AnyDomainPack } from '../domains/domain-pack.js';
import { resolveRuleAuthority } from '../oracle/registry.js';
import type { LoadedSpec } from '../specification/load.js';
import type { LoadedScenarioPack } from '../specification/scenario-pack.js';
import type { TargetEntry } from '../targets/registry.js';
import { planTrials } from './trial-plan.js';

/**
 * What a verify run would do, before anything executes (ADR-0026, "see plan/scope"): which rules are judged
 * (and why the others are not), which targeted scenarios fit the budget, how many seeded trials follow, and
 * how the target executes. Nothing is executed and nothing is written.
 */
export interface PlanPreview {
  readonly target: { readonly ref: string; readonly description: string; readonly execution: string; readonly operations: Readonly<Record<string, string>> | null };
  readonly spec: { readonly id: string; readonly version: string; readonly hash: string };
  readonly budget: Budget;
  readonly rules: readonly { readonly ruleId: string; readonly title: string; readonly oracleId: string; readonly judged: boolean; readonly reason: string | null }[];
  readonly targeted: readonly { readonly trialId: string; readonly scenarioId: string; readonly intent: string; readonly actions: number; readonly fromPack: boolean }[];
  readonly skipped: readonly { readonly scenarioId: string | null; readonly count: number; readonly reason: string }[];
  readonly seededTrials: number;
  readonly notes: readonly string[];
}

export function previewPlan(args: {
  spec: LoadedSpec;
  domain: AnyDomainPack;
  target: TargetEntry;
  budget: Budget;
  strategies: { targeted: boolean; seeded: boolean };
  scenarioPack?: LoadedScenarioPack;
}): PlanPreview {
  const { spec, domain, target, budget } = args;
  if (spec.pack.domain !== domain.id) throw new ConfigError(`spec domain ${spec.pack.domain} does not match domain pack ${domain.id}`);
  if (target.domain !== domain.id) throw new ConfigError(`target ${target.ref} belongs to domain ${target.domain}, spec is for ${domain.id}`);
  if (!args.strategies.targeted && !args.strategies.seeded) throw new ConfigError('at least one strategy (targeted, seeded) must be enabled');
  const authority = resolveRuleAuthority(spec.pack.rules, domain.oracles);
  const judged = new Set(authority.authoritative.map((a) => a.rule.id));
  const plan = planTrials({ domain, initial: domain.initialState(), budget, strategies: args.strategies, explorerKind: 'sequence', ...(args.scenarioPack ? { extraScenarios: args.scenarioPack.scenarios } : {}) });
  const packIds = new Set(args.scenarioPack?.scenarios.map((s) => s.id) ?? []);
  const notes = [
    'No observed violation is not proof of absence of defects; results hold only for this target, spec and budget.',
    target.execution === 'container-isolated'
      ? 'The target runs in the isolated container runner (no network, read-only, resource limits).'
      : 'The target is a repository-owned synthetic fixture executed in process (not a sandbox).',
  ];
  if (authority.authoritative.length === 0) notes.push('No rule is approved: the run would be blocked.');
  return {
    target: { ref: target.ref, description: target.description, execution: target.execution ?? 'in-process-trusted-fixture', operations: target.operations ?? null },
    spec: { id: spec.pack.id, version: spec.pack.version, hash: spec.hash },
    budget,
    rules: spec.pack.rules.map((r) => ({ ruleId: r.id, title: r.title, oracleId: r.oracleId, judged: judged.has(r.id), reason: judged.has(r.id) ? null : (authority.reasons.get(r.id) ?? `approval: ${r.approval}`) })),
    targeted: plan.planned
      .filter((p) => p.strategy === 'targeted')
      .map((p) => ({ trialId: p.trialId, scenarioId: p.scenarioId ?? '', intent: p.intent ?? '', actions: p.actions?.length ?? 0, fromPack: packIds.has(p.scenarioId ?? '') })),
    skipped: plan.skipped,
    seededTrials: plan.planned.length - plan.plannedTargeted,
    notes,
  };
}
