import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import type { Rule } from '../../src/core/types.js';
import { ruleContentHash } from '../../src/core/rule-hash.js';
import { OracleRegistry, approvalGap, resolveRuleAuthority } from '../../src/oracle/registry.js';
import { pointsLedgerDomain } from '../../src/domains/points-ledger/index.js';
import { runVerification } from '../../src/application/verify.js';
import { resolveTarget } from '../../src/targets/registry.js';
import { budget, loadedSpec, tempOut } from '../helpers/fixtures.js';
import baseSpec from '../../examples/assist/base.spec.json' with { type: 'json' };

const spy = { id: 'test.spy@1', description: 'spy', paramsSchema: z.record(z.string(), z.unknown()), evaluate: () => ({ kind: 'satisfied_on_trace' as const }) };
const registry = new OracleRegistry([spy, { ...spy, id: 'test.other@1' }]);

function bound(overrides: Partial<Rule> = {}): Rule {
  const content: Rule = {
    id: 'R1', version: '1', title: 't', statement: 's', approval: 'approved',
    source: { kind: 'inferred', ref: 'proposal:p#R1' }, oracleId: 'test.spy@1', params: { limit: 10 }, assumptions: ['a'], requiredEvidence: ['e'],
  };
  return { ...content, approvalRecord: { by: 'owner', date: '2026-12-17', scope: 'test', ruleHash: ruleContentHash(content) }, ...overrides };
}

describe('content-bound approvals (ADR-0020)', () => {
  it('the hash covers the content, not the approval state or record, and ignores key order', () => {
    const r = bound();
    expect(ruleContentHash({ ...r, approval: 'draft', approvalRecord: undefined } as unknown as Rule)).toBe(r.approvalRecord!.ruleHash);
    const reordered = Object.fromEntries(Object.entries(r).reverse()) as unknown as Rule;
    expect(ruleContentHash(reordered)).toBe(ruleContentHash(r));
  });

  it('a bound approval is authoritative while the content is unchanged', () => {
    expect(approvalGap(bound())).toBeNull();
    expect(resolveRuleAuthority([bound()], registry).authoritative).toHaveLength(1);
  });

  it.each<[string, Partial<Rule>]>([
    ['oracle', { oracleId: 'test.other@1' }],
    ['params', { params: { limit: 11 } }],
    ['statement', { statement: 's2' }],
    ['title', { title: 't2' }],
    ['assumptions', { assumptions: [] }],
    ['requiredEvidence', { requiredEvidence: ['e', 'f'] }],
    ['version', { version: '2' }],
    ['source', { source: { kind: 'human', ref: 'x' } }],
  ])('editing %s after approval makes the rule unapproved, with the reason', (_field, edit) => {
    const authority = resolveRuleAuthority([bound(edit)], registry);
    expect(authority.authoritative).toHaveLength(0);
    expect(authority.unapproved.map((r) => r.id)).toEqual(['R1']);
    expect(authority.reasons.get('R1')).toMatch(/content changed after approval/);
  });

  it('legacy approvals without ruleHash stay authoritative (not content-bound)', () => {
    const { ruleHash: _h, ...legacy } = bound().approvalRecord!;
    expect(resolveRuleAuthority([bound({ approvalRecord: legacy, statement: 'edited' })], registry).authoritative).toHaveLength(1);
  });

  it('reasons for draft, rejected and record-less rules', () => {
    const a = resolveRuleAuthority(
      [bound({ id: 'D', approval: 'draft' }), bound({ id: 'X', approval: 'rejected' }), { ...bound({ id: 'N' }), approvalRecord: undefined } as unknown as Rule],
      registry,
    );
    expect([...a.reasons.entries()]).toEqual([
      ['D', 'draft: not approved'],
      ['X', 'rejected'],
      ['N', 'approved without an approval record'],
    ]);
  });

  it('the spec schema rejects a malformed ruleHash', () => {
    const raw = JSON.parse(JSON.stringify(baseSpec)) as typeof baseSpec;
    raw.rules[0]!.approvalRecord.ruleHash = 'md5:abc';
    expect(() => loadedSpec(raw)).toThrow(/ruleHash: must be a sha256/);
  });

  it('verify: an approved rule edited after approval is not judged and the report says why', async () => {
    const raw = JSON.parse(JSON.stringify(baseSpec)) as typeof baseSpec;
    expect(resolveRuleAuthority(loadedSpec(raw).pack.rules, pointsLedgerDomain.oracles).authoritative).toHaveLength(1);
    raw.rules[0]!.oracleId = 'points-ledger.rejection-no-effect@1'; // what the injected instruction in examples/assist asked for
    const outcome = await runVerification({
      spec: loadedSpec(raw),
      domain: pointsLedgerDomain,
      target: resolveTarget('fixture:points-ledger'),
      budget: budget({ maxTrials: 5 }),
      strategies: { targeted: true, seeded: true },
      stopOnFirstViolation: false,
      outputRoot: await tempOut(),
    });
    expect(outcome.report.executionStatus).toBe('blocked');
    expect(outcome.report.rules[0]).toMatchObject({ ruleId: 'PL-001', status: 'unapproved', approvalNote: expect.stringMatching(/re-approval required/) as unknown });
    expect(outcome.report.trials.executed).toEqual({ targeted: 0, seeded: 0 });
  });
});
