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

/**
 * Generator profile (ADR-0014): v2 = one focus per trial passed to the domain generator; v1 = independent steps.
 * The default is v1 again: on the sealed pilot #2, v2 did not improve on v1 (report §20), as ADR-0014 required.
 */
export type GeneratorProfile = 'v1' | 'v2';
export const DEFAULT_PROFILE: GeneratorProfile = 'v1';
/** Upper bound of the per-trial focus value; the domain maps it onto its entities. */
export const FOCUS_RANGE = 1024;

export interface SeededOptions {
  /** Retry weight out of (retryWeight + FRESH_WEIGHT); 0 disables verbatim retries (ablation). Default RETRY_WEIGHT. */
  readonly retryWeight?: number;
  /** Generator profile. Default DEFAULT_PROFILE ('v1', the generator used before ADR-0014, bit for bit); 'v2' is the ADR-0014 ablation. */
  readonly profile?: GeneratorProfile;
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
  readonly explorer?: 'model' | 'guided';
  /** 'v2' = per-trial focus generator (ADR-0014). Absent = v1 (all evidence before ADR-0014). */
  readonly profile?: 'v2';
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
  const profile = options.profile ?? DEFAULT_PROFILE;
  if (!Number.isInteger(retryWeight) || retryWeight < 0 || retryWeight > 100) throw new RangeError(`retryWeight must be an integer in [0, 100], got ${retryWeight}`);
  if (options.profile !== undefined && options.profile !== 'v1' && options.profile !== 'v2') throw new RangeError(`unknown generator profile ${String(options.profile)}`);
  const generator: GeneratorDescriptor = {
    name: 'fast-check',
    version: fc.__version,
    method:
      profile === 'v2'
        ? 'sample(nat(focus).chain(focus => array(step(focus))), path=batchStart); step = fresh domain action for the trial focus | verbatim retry of an earlier step'
        : 'sample(array(step), path=batchStart); step = fresh domain action | verbatim retry of an earlier step',
    seed,
    numRuns: Math.max(0, count),
    minLength: 1,
    maxLength: maxSteps,
    retryWeight: `${retryWeight}/${retryWeight + FRESH_WEIGHT}`,
    ...(profile === 'v2' ? { profile: 'v2' as const } : {}),
  };
  const total = Math.max(0, count);
  const sequences: Iterable<Action[]> = {
    *[Symbol.iterator]() {
      if (total === 0) return;
      const retry =
        retryWeight === 0
          ? fc.constant(false)
          : fc.oneof({ weight: FRESH_WEIGHT, arbitrary: fc.constant(false) }, { weight: retryWeight, arbitrary: fc.constant(true) });
      const stepWith = (fresh: fc.Arbitrary<Action>) => fc.record({ fresh, retry, back: fc.nat({ max: 7 }) });
      const sequence =
        profile === 'v2'
          ? fc
              .nat({ max: FOCUS_RANGE - 1 })
              .chain((focus) => fc.array(stepWith(domain.actionArbitrary(initial, { focus })), { minLength: 1, maxLength: maxSteps }))
          : fc.array(stepWith(domain.actionArbitrary(initial)), { minLength: 1, maxLength: maxSteps });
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
