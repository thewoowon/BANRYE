import { describe, expect, it } from 'vitest';
import { ConfigError } from '../../src/core/errors.js';
import { BUDGET_LIMITS, DEFAULT_BUDGET, validateBudget } from '../../src/planner/budget.js';

describe('budget validation (G02, G06)', () => {
  it('accepts the default budget unchanged', () => {
    expect(validateBudget(DEFAULT_BUDGET)).toEqual(DEFAULT_BUDGET);
  });

  it.each([
    ['negative trials', { maxTrials: -1 }],
    ['zero trials', { maxTrials: 0 }],
    ['excessive trials', { maxTrials: BUDGET_LIMITS.maxTrials.max + 1 }],
    ['zero steps', { maxSteps: 0 }],
    ['excessive steps', { maxSteps: 201 }],
    ['negative duration', { maxDurationMs: -5 }],
    ['excessive duration', { maxDurationMs: 600_001 }],
    ['negative shrink attempts', { maxShrinkAttempts: -1 }],
    ['fractional seed', { seed: 1.5 }],
    ['negative seed', { seed: -1 }],
    ['seed above 31 bits', { seed: 2 ** 31 }],
    ['string trials', { maxTrials: '10' }],
    ['NaN', { maxSteps: Number.NaN }],
  ])('rejects %s (never clamps)', (_name, override) => {
    expect(() => validateBudget({ ...DEFAULT_BUDGET, ...override })).toThrow(ConfigError);
  });

  it('rejects missing and unknown fields', () => {
    const { seed: _seed, ...missing } = DEFAULT_BUDGET;
    expect(() => validateBudget(missing)).toThrow(ConfigError);
    expect(() => validateBudget({ ...DEFAULT_BUDGET, maxTokens: 5 })).toThrow(ConfigError);
  });

  it('accepts zero shrink attempts (shrinking disabled is explicit)', () => {
    expect(validateBudget({ ...DEFAULT_BUDGET, maxShrinkAttempts: 0 }).maxShrinkAttempts).toBe(0);
  });
});
