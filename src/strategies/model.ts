import fc from 'fast-check';
import type { Action } from '../core/types.js';
import { InternalError } from '../core/errors.js';
import { canonicalEquals } from '../core/canonical-json.js';
import type { AnyDomainPack, ModelCommand } from '../domains/domain-pack.js';
import { TrialStepper, type TrialRecord, type TrialSetup } from '../harness/trial-runner.js';
import type { Explorer } from './explorer.js';
import type { GeneratorDescriptor } from './seeded.js';

/** Observation model: last observed state + requests that changed state. Never judges. */
export interface FcModel {
  state: unknown;
  committed: Action[];
  ended: boolean;
}
export interface FcReal {
  readonly stepper: TrialStepper;
  readonly executed: Action[];
}
export class ViolationObserved extends Error {
  constructor(readonly rules: readonly string[]) {
    super(`violated ${rules.join(', ')}`);
  }
}

/** Adapts a domain ModelCommand to fast-check's async command protocol over a TrialStepper. */
export class StepCommand implements fc.AsyncCommand<FcModel, FcReal> {
  constructor(private readonly command: ModelCommand) {}
  check(m: Readonly<FcModel>): boolean {
    return !m.ended && this.command.check({ state: m.state, committed: m.committed });
  }
  async run(m: FcModel, r: FcReal): Promise<void> {
    const action = this.command.toAction({ state: m.state, committed: m.committed });
    r.executed.push(action);
    const record = await r.stepper.step(action);
    if (record && record.before !== null && record.after !== null && !canonicalEquals(record.before, record.after)) m.committed.push(action);
    m.state = r.stepper.currentState;
    const terminal = r.stepper.terminal;
    if (terminal) {
      m.ended = true;
      if (terminal.status === 'stopped_on_violation') throw new ViolationObserved(terminal.violatedRules);
    }
  }
  toString(): string {
    return this.command.label;
  }
}

/** Runs one command sequence in a fresh session; returns the actions actually executed and the trial record. */
export async function runCommands(
  setup: TrialSetup,
  commands: Iterable<fc.AsyncCommand<FcModel, FcReal>>,
): Promise<{ actions: Action[]; record: TrialRecord; violation: readonly string[] | null }> {
  const stepper = await TrialStepper.open(setup);
  const real: FcReal = { stepper, executed: [] };
  let violation: readonly string[] | null = null;
  try {
    await fc.asyncModelRun(() => ({ model: { state: stepper.currentState, committed: [], ended: stepper.terminal !== null }, real }), commands);
  } catch (error) {
    if (!(error instanceof ViolationObserved)) {
      await stepper.close();
      throw error;
    }
    violation = error.rules;
  }
  return { actions: real.executed, record: await stepper.close(), violation };
}

export const MODEL_BATCH_SIZE = 64;

/**
 * Model-based explorer: command sequences from the domain's `modelCommands` are sampled
 * deterministically (fast-check `sample(commands(...), path=batchStart)`, lazily in batches)
 * and run step-wise, each command choosing its action from the observed state. BANRYE
 * executes, judges, shrinks (same rule) and replays the executed action sequence itself;
 * fast-check's own runner and shrinker are not used.
 */
export function modelExplorer(domain: AnyDomainPack, initial: unknown, seed: number, count: number, maxSteps: number): Explorer {
  if (!domain.modelCommands) throw new InternalError(`domain ${domain.id} provides no model commands`);
  const arbs = domain.modelCommands(initial).map((arb) => arb.map((c: ModelCommand) => new StepCommand(c)));
  const total = Math.max(0, count);
  const generator: GeneratorDescriptor = {
    name: 'fast-check',
    version: fc.__version,
    method: 'sample(commands(domain.modelCommands), path=batchStart); each command picks its action from the observed state (asyncModelRun over the engine harness)',
    seed,
    numRuns: total,
    minLength: 0,
    maxLength: maxSteps,
    retryWeight: 'n/a (model explorer)',
    explorer: 'model',
  };
  const sequences = {
    *[Symbol.iterator]() {
      const commands = fc.commands(arbs, { maxCommands: maxSteps });
      for (let start = 0; start < total; start += MODEL_BATCH_SIZE) {
        const size = Math.min(MODEL_BATCH_SIZE, total - start);
        yield* fc.sample(commands, { seed, path: String(start), numRuns: size });
      }
    },
  };
  const iterator = sequences[Symbol.iterator]();
  return {
    generator,
    async next(harness) {
      const step = iterator.next();
      if (step.done) throw new InternalError('model explorer exhausted');
      const { actions, record } = await runCommands(harness, step.value);
      return { actions, record };
    },
  };
}
