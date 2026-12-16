import type { Action } from '../core/types.js';
import { InternalError } from '../core/errors.js';
import { runTrial, type TrialRecord, type TrialSetup } from '../harness/trial-runner.js';
import type { GeneratorDescriptor, SeededSource } from './seeded.js';

/**
 * Exploration component of a verification run: produces and executes the seeded
 * (non-targeted) trials, in order, each in a fresh session through the engine's harness.
 * Explorers are replaceable: verdicts, shrinking, replay and evidence do not depend on
 * which explorer produced a trial, because every trial is recorded as the explicit
 * action sequence that was actually executed.
 */
export interface Explorer {
  readonly generator: GeneratorDescriptor;
  /** Executes the next exploration trial; `actions` are the actions actually submitted. */
  next(harness: TrialSetup): Promise<{ readonly actions: readonly Action[]; readonly record: TrialRecord }>;
}

export type ExplorerKind = 'sequence' | 'model' | 'guided';

/** Pre-generated sequences (the default seeded generator), executed with `runTrial`. */
export function sequenceExplorer(source: SeededSource): Explorer {
  const iterator = source.sequences[Symbol.iterator]();
  return {
    generator: source.generator,
    async next(harness) {
      const step = iterator.next();
      if (step.done) throw new InternalError('seeded source exhausted');
      const actions = step.value;
      return { actions, record: await runTrial({ ...harness, actions }) };
    },
  };
}
