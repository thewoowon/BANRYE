import { describe, expect, it } from 'vitest';
import { decideExit, ruleStatusFrom } from '../../src/application/outcome.js';

describe('exit code policy (G10, G12)', () => {
  it('clean only when every approved rule was exercised without violation', () => {
    expect(decideExit('completed', ['no_violation_observed', 'no_violation_observed'])).toEqual({ exitCode: 0, outcome: 'no_violation_observed_in_scope' });
  });
  it('not exercised or inconclusive approved rules are incomplete, never clean', () => {
    expect(decideExit('completed', ['no_violation_observed', 'not_exercised']).exitCode).toBe(2);
    expect(decideExit('completed', ['inconclusive']).exitCode).toBe(2);
    expect(decideExit('completed', []).exitCode).toBe(2);
  });
  it('a rule whose approval no longer covers its content makes a run incomplete, below a violation (ADR-0020)', () => {
    expect(decideExit('completed', ['no_violation_observed'], 1)).toEqual({ exitCode: 2, outcome: 'incomplete' });
    expect(decideExit('completed', ['violation_observed'], 1)).toEqual({ exitCode: 1, outcome: 'violations_observed' });
    expect(decideExit('completed', ['no_violation_observed'], 0).exitCode).toBe(0);
  });
  it('violation beats incomplete coverage', () => {
    expect(decideExit('completed', ['violation_observed', 'not_exercised'])).toEqual({ exitCode: 1, outcome: 'violations_observed' });
  });
  it('partial/blocked beats violation; error beats everything', () => {
    expect(decideExit('partial', ['violation_observed'])).toEqual({ exitCode: 2, outcome: 'violations_observed' });
    expect(decideExit('blocked', ['no_violation_observed']).exitCode).toBe(2);
    expect(decideExit('error', ['violation_observed']).exitCode).toBe(3);
  });
  it('rule status derivation', () => {
    expect(ruleStatusFrom({ satisfied: 5, violated: 1, inconclusive: 3 })).toBe('violation_observed');
    expect(ruleStatusFrom({ satisfied: 5, violated: 0, inconclusive: 1 })).toBe('inconclusive');
    expect(ruleStatusFrom({ satisfied: 5, violated: 0, inconclusive: 0 })).toBe('no_violation_observed');
    expect(ruleStatusFrom({ satisfied: 0, violated: 0, inconclusive: 0 })).toBe('not_exercised');
  });
});
