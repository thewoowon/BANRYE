import { describe, expect, it } from 'vitest';
import type { Action } from '../../src/core/types.js';
import { shrinkTrace, type CandidateOutcome } from '../../src/strategies/shrink.js';

const a = (n: number): Action => ({ kind: 'op', input: { n } });

/** Synthetic target: rule R is violated at the first step where both n=3 and n=7 have occurred. */
function runFor(rule: 'R') {
  let calls = 0;
  const run = async (candidate: readonly Action[]): Promise<CandidateOutcome> => {
    calls++;
    const seen = new Set<number>();
    for (let i = 0; i < candidate.length; i++) {
      const n = candidate[i]!.input['n'] as number;
      seen.add(n);
      if (n === 99) return { kind: 'other_rule_only', rules: ['OTHER'] };
      if (seen.has(3) && seen.has(7)) return { kind: 'same_rule', violationIndex: i };
    }
    void rule;
    return { kind: 'no_violation' };
  };
  return { run, calls: () => calls };
}

describe('shrinker (G07)', () => {
  it('reduces to the two essential actions and reports local minimality', async () => {
    const { run } = runFor('R');
    const actions = [1, 2, 3, 4, 5, 6, 7, 8, 9].map(a);
    const result = await shrinkTrace({ actions, violationIndex: 6, maxAttempts: 500, deadline: Date.now() + 10_000, run, simplify: () => [] });
    expect(result.status).toBe('locally_minimal');
    expect(result.actions.map((x) => x.input['n'])).toEqual([3, 7]);
    expect(result.violationIndex).toBe(1);
    expect(result.originalLength).toBe(7); // truncated to the violating step
  });

  it('never accepts a candidate that violates only another rule', async () => {
    const { run } = runFor('R');
    // Simplification offers n=99 (violates OTHER) for every action: must be rejected.
    const result = await shrinkTrace({
      actions: [3, 7].map(a), violationIndex: 1, maxAttempts: 100, deadline: Date.now() + 10_000, run,
      simplify: (x) => (x.input['n'] === 99 ? [] : [a(99)]),
    });
    expect(result.actions.map((x) => x.input['n'])).toEqual([3, 7]);
    expect(result.rejectedOtherRuleOnly).toBeGreaterThan(0);
    expect(result.log.filter((l) => l.accepted && l.op !== 'rerun_original')).toHaveLength(0);
  });

  it('applies simplifications that preserve the violation', async () => {
    const { run } = runFor('R');
    const result = await shrinkTrace({
      actions: [30, 7].map(a), violationIndex: 1, maxAttempts: 100, deadline: Date.now() + 10_000,
      run: async (c) => {
        const mapped = c.map((x) => (x.input['n'] === 30 ? a(3) : x)); // 30 behaves like 3
        return run(mapped);
      },
      simplify: (x) => ((x.input['n'] as number) > 3 && x.input['n'] !== 7 ? [a(3)] : []),
    });
    expect(result.actions.map((x) => x.input['n'])).toEqual([3, 7]);
    expect(result.accepted).toBe(1);
  });

  it('respects the attempt budget exactly', async () => {
    const { run, calls } = runFor('R');
    const result = await shrinkTrace({ actions: [1, 2, 3, 4, 5, 6, 7].map(a), violationIndex: 6, maxAttempts: 3, deadline: Date.now() + 10_000, run, simplify: () => [] });
    expect(result.status).toBe('attempt_budget_exhausted');
    expect(result.attempts).toBe(3);
    expect(calls()).toBe(3);
  });

  it('respects the time budget', async () => {
    const { run } = runFor('R');
    const result = await shrinkTrace({ actions: [3, 7].map(a), violationIndex: 1, maxAttempts: 100, deadline: 0, run, simplify: () => [] });
    expect(result.status).toBe('time_budget_exhausted');
    expect(result.attempts).toBe(0);
  });

  it('maxAttempts=0 is not_attempted and keeps the original', async () => {
    const { run } = runFor('R');
    const result = await shrinkTrace({ actions: [1, 3, 7].map(a), violationIndex: 2, maxAttempts: 0, deadline: Date.now() + 1000, run, simplify: () => [] });
    expect(result.status).toBe('not_attempted');
    expect(result.actions).toHaveLength(3);
  });

  it('detects an unstable (nondeterministic) original and stops', async () => {
    const result = await shrinkTrace({
      actions: [3, 7].map(a), violationIndex: 1, maxAttempts: 100, deadline: Date.now() + 1000,
      run: async () => ({ kind: 'no_violation' }), simplify: () => [],
    });
    expect(result.status).toBe('unstable_original');
    expect(result.actions.map((x) => x.input['n'])).toEqual([3, 7]);
  });
});
