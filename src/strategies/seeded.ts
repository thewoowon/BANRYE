import fc from 'fast-check';
import type { Action } from '../core/types.js';
import type { AnyDomainPack } from '../domains/domain-pack.js';

/**
 * Fraction of generated steps (in weight units out of RETRY_WEIGHT + FRESH_WEIGHT)
 * that re-submit an earlier action of the same sequence verbatim. Independent
 * generation almost never repeats an identical request (same account, key and
 * payload), which leaves retry/idempotency behaviour under-exercised; measured on
 * the duplicate-credit fixture before this was introduced: 0 of 89 seeded trials
 * produced an identical retry (see IMPLEMENTATION_REPORT.md).
 */
export const FRESH_WEIGHT = 4;
export const RETRY_WEIGHT = 1;

export interface SeededOptions {
  /** Retry weight out of (retryWeight + FRESH_WEIGHT); 0 disables verbatim retries (ablation). Default RETRY_WEIGHT. */
  readonly retryWeight?: number;
}

export interface GeneratorDescriptor {
  readonly name: 'fast-check';
  readonly version: string;
  readonly method: string;
  readonly seed: number;
  readonly numRuns: number;
  readonly minLength: number;
  readonly maxLength: number;
  readonly retryWeight: string;
  /** Absent = the default sequence explorer (older evidence has no such field). */
  readonly explorer?: 'model';
}

/** Trials generated per fast-check call; generation is lazy across batches. */
export const SEEDED_BATCH_SIZE = 64;

export interface SeededSource {
  readonly generator: GeneratorDescriptor;
  /** Yields exactly `numRuns` sequences in trial order; batches are generated on demand. */
  readonly sequences: Iterable<Action[]>;
}

/**
 * Seeded stateful action sequences. fast-check is used as a deterministic,
 * biased generator; BANRYE executes, judges, shrinks and replays the sequences
 * itself so that every attempt uses a fresh session and same-rule shrinking can be
 * enforced. Replay never depends on the generator: findings store the explicit
 * action sequence.
 *
 * Generation is lazy: batch k is produced with `fc.sample(..., { path: String(k * B), numRuns: B })`,
 * which yields exactly runs kB..kB+B-1 of the stream `fc.sample(..., { numRuns })` would
 * produce (verified by tests), so trial i for a seed is identical whether generated
 * eagerly, lazily or with a different numRuns. Only the next batch is held in memory.
 */
export function seededSource(
  domain: AnyDomainPack,
  initial: unknown,
  seed: number,
  count: number,
  maxSteps: number,
  options: SeededOptions = {},
): SeededSource {
  const retryWeight = options.retryWeight ?? RETRY_WEIGHT;
  if (!Number.isInteger(retryWeight) || retryWeight < 0 || retryWeight > 100) throw new RangeError(`retryWeight must be an integer in [0, 100], got ${retryWeight}`);
  const generator: GeneratorDescriptor = {
    name: 'fast-check',
    version: fc.__version,
    method: 'sample(array(step), path=batchStart); step = fresh domain action | verbatim retry of an earlier step',
    seed,
    numRuns: Math.max(0, count),
    minLength: 1,
    maxLength: maxSteps,
    retryWeight: `${retryWeight}/${retryWeight + FRESH_WEIGHT}`,
  };
  const total = Math.max(0, count);
  const sequences: Iterable<Action[]> = {
    *[Symbol.iterator]() {
      if (total === 0) return;
      const step = fc.record({
        fresh: domain.actionArbitrary(initial),
        retry:
          retryWeight === 0
            ? fc.constant(false)
            : fc.oneof({ weight: FRESH_WEIGHT, arbitrary: fc.constant(false) }, { weight: retryWeight, arbitrary: fc.constant(true) }),
        back: fc.nat({ max: 7 }),
      });
      const sequence = fc.array(step, { minLength: 1, maxLength: maxSteps });
      for (let start = 0; start < total; start += SEEDED_BATCH_SIZE) {
        const size = Math.min(SEEDED_BATCH_SIZE, total - start);
        const batch = fc.sample(sequence, { seed, path: String(start), numRuns: size });
        for (const steps of batch) yield resolveRetries(steps);
      }
    },
  };
  return { generator, sequences };
}

/** Eager convenience wrapper (tests, small counts). */
export function generateSeededSequences(
  domain: AnyDomainPack,
  initial: unknown,
  seed: number,
  count: number,
  maxSteps: number,
  options: SeededOptions = {},
): { sequences: Action[][]; generator: GeneratorDescriptor } {
  const source = seededSource(domain, initial, seed, count, maxSteps, options);
  return { sequences: [...source.sequences], generator: source.generator };
}

/** A retry at position i copies the action at i-1-(back mod i); the first step is always fresh. */
export function resolveRetries(steps: readonly { fresh: Action; retry: boolean; back: number }[]): Action[] {
  const out: Action[] = [];
  steps.forEach((s, i) => {
    if (s.retry && i > 0) {
      const source = out[i - 1 - (s.back % i)] as Action;
      out.push({ kind: source.kind, input: { ...source.input } });
    } else {
      out.push(s.fresh);
    }
  });
  return out;
}
