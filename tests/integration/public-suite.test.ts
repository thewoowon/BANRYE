import { describe, expect, it } from 'vitest';
import type { Action } from '../../src/core/types.js';
import type { AnyDomainPack } from '../../src/domains/domain-pack.js';
import { rewardsDomain } from '../../src/domains/rewards/index.js';
import { runVerification } from '../../src/application/verify.js';
import { resolveTarget } from '../../src/targets/registry.js';
import { budget, loadedSpec, tempOut } from '../helpers/fixtures.js';
import suite from '../../benchmarks/suites/public.json' with { type: 'json' };

/**
 * Suite validity (independent of any search strategy): each hand-derived witness,
 * judged by the engine's own oracles, violates the defect's primary rule and only
 * rules declared in expectedRules; on the correct fixture it violates nothing.
 */
function witnessOnly(actions: Action[]): AnyDomainPack {
  return { ...rewardsDomain, targetedScenarios: () => [{ id: 'W-witness', intent: 'suite witness', targetsRules: [], actions }] };
}

async function runWitness(ref: string, actions: Action[]) {
  return runVerification({
    spec: loadedSpec(),
    domain: witnessOnly(actions),
    target: resolveTarget(ref),
    budget: budget({ maxTrials: 1 }),
    strategies: { targeted: true, seeded: false },
    stopOnFirstViolation: false,
    outputRoot: await tempOut(),
  });
}

const violated = (o: Awaited<ReturnType<typeof runWitness>>) =>
  o.report.rules.filter((r) => r.status === 'violation_observed').map((r) => r.ruleId);

describe('public suite validity', () => {
  it('declares 13 defects over registered targets, each with a primary rule inside its expected rules', () => {
    expect(suite.defects).toHaveLength(13);
    expect(new Set(suite.defects.map((d) => d.target)).size).toBe(13);
    for (const d of suite.defects) {
      expect(() => resolveTarget(d.target)).not.toThrow();
      expect(d.expectedRules).toContain(d.primaryRule);
    }
    expect(suite.controls).toEqual(['fixture:rewards']);
  });

  for (const d of suite.defects) {
    it(`${d.target}: witness violates ${d.primaryRule} (only expected rules); clean on correct`, async () => {
      const onDefect = await runWitness(d.target, d.witness as Action[]);
      const rules = violated(onDefect);
      expect(rules).toContain(d.primaryRule);
      for (const r of rules) expect(d.expectedRules, `unexpected ${r}`).toContain(r);
      expect(onDefect.findings[0]!.replay.state).toBe('reproduced');

      const onCorrect = await runWitness('fixture:rewards', d.witness as Action[]);
      expect(violated(onCorrect)).toEqual([]);
      expect(onCorrect.report.executionStatus).toBe('completed');
    });
  }
});
