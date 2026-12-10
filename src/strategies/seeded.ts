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
const FRESH_WEIGHT = 4;
const RETRY_WEIGHT = 1;

export interface GeneratorDescriptor {
  readonly name: 'fast-check';
  readonly version: string;
  readonly method: string;
  readonly seed: number;
  readonly numRuns: number;
  readonly minLength: number;
  readonly maxLength: number;
  readonly retryWeight: string;
}

/**
 * Seeded stateful action sequences. fast-check is used as a deterministic,
 * biased generator; BANRYE executes, judges, shrinks and replays the sequences
 * itself so that every attempt uses a fresh session and same-rule shrinking can be
 * enforced. Replay never depends on the generator: findings store the explicit
 * action sequence.
 */
export function generateSeededSequences(
  domain: AnyDomainPack,
  initial: unknown,
  seed: number,
  count: number,
  maxSteps: number,
): { sequences: Action[][]; generator: GeneratorDescriptor } {
  const generator: GeneratorDescriptor = {
    name: 'fast-check',
    version: fc.__version,
    method: 'sample(array(step)); step = fresh domain action | verbatim retry of an earlier step',
    seed,
    numRuns: count,
    minLength: 1,
    maxLength: maxSteps,
    retryWeight: `${RETRY_WEIGHT}/${RETRY_WEIGHT + FRESH_WEIGHT}`,
  };
  if (count <= 0) return { sequences: [], generator };
  const step = fc.record({
    fresh: domain.actionArbitrary(initial),
    retry: fc.oneof({ weight: FRESH_WEIGHT, arbitrary: fc.constant(false) }, { weight: RETRY_WEIGHT, arbitrary: fc.constant(true) }),
    back: fc.nat({ max: 7 }),
  });
  const sequence = fc.array(step, { minLength: 1, maxLength: maxSteps }).map((steps) => resolveRetries(steps));
  return { sequences: fc.sample(sequence, { seed, numRuns: count }), generator };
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
