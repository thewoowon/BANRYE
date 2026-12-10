import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import type { Rule } from '../../src/core/types.js';
import { OracleRegistry, resolveRuleAuthority } from '../../src/oracle/registry.js';
import { rewardsDomain } from '../../src/domains/rewards/index.js';
import { runVerification } from '../../src/application/verify.js';
import { budget, cloneSpec, loadedSpec, tempOut } from '../helpers/fixtures.js';
import { resolveTarget } from '../../src/targets/registry.js';

const spy = { id: 'test.spy@1', description: 'spy', paramsSchema: z.strictObject({}), evaluate: vi.fn(() => ({ kind: 'violated' as const, expected: 1, actual: 2, message: 'spy' })) };

function rule(overrides: Partial<Rule>): Rule {
  return {
    id: 'R1', version: '1', title: 't', statement: 's', approval: 'approved',
    approvalRecord: { by: 'owner', date: '2026-12-10', scope: 'test' },
    source: { kind: 'human', ref: 'test' }, oracleId: 'test.spy@1', params: {}, assumptions: [], requiredEvidence: [],
    ...overrides,
  };
}

describe('approval authority (G03)', () => {
  const registry = new OracleRegistry([spy]);

  it('binds only approved rules with an approval record', () => {
    const authority = resolveRuleAuthority(
      [
        rule({ id: 'A' }),
        rule({ id: 'D', approval: 'draft' }),
        rule({ id: 'X', approval: 'rejected' }),
        { ...rule({ id: 'N' }), approvalRecord: undefined } as unknown as Rule,
        rule({ id: 'I', source: { kind: 'inferred', ref: 'code' }, approval: 'draft' }),
      ],
      registry,
    );
    expect(authority.authoritative.map((a) => a.rule.id)).toEqual(['A']);
    expect(authority.unapproved.map((r) => r.id)).toEqual(['D', 'X', 'N', 'I']);
  });

  it('duplicate oracle registration is rejected', () => {
    expect(() => new OracleRegistry([spy, spy])).toThrow(/duplicate oracle id/);
  });

  it('draft/rejected rules are never evaluated during a run and are reported unapproved', async () => {
    const spec = cloneSpec();
    // Make INV-002 a draft and INV-005 rejected; run against a variant that violates INV-002.
    const specRule = (id: string) => spec.rules.find((r) => r.id === id) as Record<string, unknown>;
    const r2 = specRule('INV-002');
    r2['approval'] = 'draft';
    delete r2['approvalRecord'];
    specRule('INV-005')['approval'] = 'rejected';
    const evaluate = vi.spyOn(rewardsDomain.oracles.get('rewards.idempotent-replay@1')!, 'evaluate');
    const outcome = await runVerification({
      spec: loadedSpec(spec),
      domain: rewardsDomain,
      target: resolveTarget('fixture:rewards:duplicate-credit'),
      budget: budget({ maxTrials: 30 }),
      strategies: { targeted: true, seeded: true },
      stopOnFirstViolation: false,
      outputRoot: await tempOut(),
    });
    expect(evaluate).not.toHaveBeenCalled();
    evaluate.mockRestore();
    const byId = Object.fromEntries(outcome.report.rules.map((r) => [r.ruleId, r]));
    expect(byId['INV-002']!.status).toBe('unapproved');
    expect(byId['INV-005']!.status).toBe('unapproved');
    expect(byId['INV-002']!.exercisedChecks).toBe(0);
    expect(outcome.report.coverage).toEqual({ approvedRules: 6, approvedRulesExercised: 6, unapprovedRules: 2 });
    // The duplicate credit (replay) cannot be reported through the unapproved INV-002; the same
    // defect's conflicting-payload acceptance is still reported through the approved INV-003.
    expect(outcome.findings.map((f) => f.rule.id)).toEqual(['INV-003']);
    expect(outcome.exitCode).toBe(1);
  });

  it('a spec with no approved rules is blocked, not clean', async () => {
    const spec = cloneSpec();
    for (const r of spec.rules as Record<string, unknown>[]) {
      r['approval'] = 'draft';
      delete r['approvalRecord'];
    }
    const outcome = await runVerification({
      spec: loadedSpec(spec),
      domain: rewardsDomain,
      target: resolveTarget('fixture:rewards'),
      budget: budget(),
      strategies: { targeted: true, seeded: true },
      stopOnFirstViolation: false,
      outputRoot: await tempOut(),
    });
    expect(outcome.report.executionStatus).toBe('blocked');
    expect(outcome.report.terminationReason).toBe('no_authoritative_rules');
    expect(outcome.report.trials.executed).toEqual({ targeted: 0, seeded: 0 });
    expect(outcome.exitCode).toBe(2);
  });
});
