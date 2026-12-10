import { z } from 'zod';
import type { Budget } from '../core/types.js';
import { ConfigError } from '../core/errors.js';
import { formatZodIssues } from '../oracle/registry.js';

/**
 * Hard limits for M1. They bound in-process fixture execution; they are not a
 * security boundary. Values above the limits are rejected, not clamped, so a
 * requested budget is never silently changed.
 */
export const BUDGET_LIMITS = {
  seed: { min: 0, max: 2 ** 31 - 1 },
  maxTrials: { min: 1, max: 10_000 },
  maxSteps: { min: 1, max: 200 },
  maxDurationMs: { min: 1, max: 600_000 },
  maxShrinkAttempts: { min: 0, max: 10_000 },
} as const;

const int = (limits: { min: number; max: number }) => z.number().int().min(limits.min).max(limits.max);

const budgetSchema = z.strictObject({
  seed: int(BUDGET_LIMITS.seed),
  maxTrials: int(BUDGET_LIMITS.maxTrials),
  maxSteps: int(BUDGET_LIMITS.maxSteps),
  maxDurationMs: int(BUDGET_LIMITS.maxDurationMs),
  maxShrinkAttempts: int(BUDGET_LIMITS.maxShrinkAttempts),
});

export const DEFAULT_BUDGET: Budget = {
  seed: 42,
  maxTrials: 100,
  maxSteps: 20,
  maxDurationMs: 30_000,
  maxShrinkAttempts: 200,
};

export function validateBudget(raw: unknown): Budget {
  const parsed = budgetSchema.safeParse(raw);
  if (!parsed.success) throw new ConfigError('invalid budget', formatZodIssues(parsed.error));
  return parsed.data;
}
