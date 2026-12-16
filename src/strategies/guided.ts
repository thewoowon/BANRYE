import fc from 'fast-check';
import type { Action, Observation } from '../core/types.js';
import { InternalError } from '../core/errors.js';
import { canonicalJson } from '../core/canonical-json.js';
import type { AnyDomainPack, NeighbourEdit } from '../domains/domain-pack.js';
import { runTrial } from '../harness/trial-runner.js';
import type { Explorer } from './explorer.js';
import { seededSource, type GeneratorDescriptor } from './seeded.js';

/**
 * Coverage-guided explorer (ADR-0017): feedback-driven stateful search.
 *
 * Every trial's validated observations are mapped to abstract features (the domain's
 * `coverageFeatures`, or a generic fallback). A trial that produces a feature not seen before
 * joins the corpus. Later trials are mostly mutations of corpus entries: domain-proposed edits
 * computed from the observed state (`neighbourActions`) plus generic edits (verbatim retry of an
 * earlier action, fresh insertion, extension, splice, deletion). The rest are fresh sequences
 * from the seeded generator.
 *
 * Same budget as any explorer (one trial per call). Deterministic for a given seed when the
 * target is deterministic; in any case every trial is recorded as the executed actions, so
 * verdicts, shrinking, replay and evidence do not depend on this explorer.
 */
export const GUIDED_WARMUP_FRACTION = 0.2;
export const GUIDED_MIN_WARMUP = 5;
export const GUIDED_FRESH_PROBABILITY = 0.2;
/** Probability that a mutation starts with domain-proposed edits (when the domain proposes any). */
export const GUIDED_NEIGHBOUR_PROBABILITY = 0.75;
/** Maximum domain edits stacked in one mutation. */
export const GUIDED_MAX_NEIGHBOUR_EDITS = 3;

/** Small deterministic PRNG (mulberry32); the explorer's only source of randomness besides fast-check sampling. */
export function prng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Generic features when a domain provides none: operation, abstracted result, whether state changed. */
export function genericFeatures(steps: readonly Observation[]): string[] {
  const abstract = (v: unknown): unknown =>
    typeof v === 'number' ? '#' : Array.isArray(v) ? v.map(abstract) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, abstract(x)])) : v;
  const out = new Set<string>();
  for (const s of steps) out.add(`${s.action.kind}|${canonicalJson(abstract(s.result))}|${canonicalJson(s.before) === canonicalJson(s.after) ? 'same' : 'changed'}`);
  return [...out].sort();
}

interface CorpusEntry {
  readonly id: number;
  readonly actions: readonly Action[];
  readonly steps: readonly Observation[];
  readonly features: readonly string[];
  picks: number;
}

export interface GuidedStats {
  readonly features: number;
  readonly corpus: number;
  readonly fresh: number;
  readonly mutated: number;
  /** Domain-proposed edits applied in mutations. */
  readonly neighbourEdits: number;
}

export function guidedExplorer(
  domain: AnyDomainPack,
  initial: unknown,
  seed: number,
  count: number,
  maxSteps: number,
): Explorer & { stats(): GuidedStats } {
  const total = Math.max(0, count);
  const warmup = Math.min(total, Math.max(GUIDED_MIN_WARMUP, Math.floor(total * GUIDED_WARMUP_FRACTION)));
  const random = prng(seed ^ 0x5eed1234);
  const freshSequences = seededSource(domain, initial, seed, total, maxSteps).sequences[Symbol.iterator]();
  const freshAction = fc.array(domain.actionArbitrary(initial), { minLength: 1, maxLength: 4 });
  let freshActionCalls = 0;
  /** Global hit count per feature (all executed trials): rarity drives scheduling. */
  const hits = new Map<string, number>();
  /** For each feature, the corpus entry that covers it with the fewest actions (AFL-style "favoured"). */
  const best = new Map<string, CorpusEntry>();
  const corpus: CorpusEntry[] = [];
  let produced = 0;
  let freshCount = 0;
  let mutatedCount = 0;
  let neighbourEditCount = 0;

  const generator: GeneratorDescriptor = {
    name: 'fast-check',
    version: fc.__version,
    method:
      'coverage-guided: fresh seeded sequences for warm-up and 1 in 5 later trials; otherwise 1-3 edits of a corpus trial (domain neighbour edits from observed state, verbatim retry, fresh insertion, extension, splice, deletion); a trial joins the corpus when it yields an unseen coverage feature',
    seed,
    numRuns: total,
    minLength: 1,
    maxLength: maxSteps,
    retryWeight: 'n/a (guided explorer)',
    explorer: 'guided',
  };

  const pickIndex = (n: number) => Math.min(n - 1, Math.floor(random() * n));
  const freshActions = (): Action[] => {
    const batch = fc.sample(freshAction, { seed: seed ^ 0x2545f491, path: String(freshActionCalls++), numRuns: 1 });
    return (batch[0] ?? []).map((a) => ({ kind: a.kind, input: { ...a.input } }));
  };
  const nextFresh = (): Action[] => {
    const step = freshSequences.next();
    if (step.done) throw new InternalError('guided explorer: seeded source exhausted');
    return step.value;
  };

  const choose = (): CorpusEntry => {
    // Energy = sum of 1/hits over the features an entry is the best (shortest) carrier of, damped by
    // how often it was picked: entries reaching rare behaviour are mutated most (deterministic roulette).
    const energy = new Map<number, number>();
    for (const [feature, entry] of best) energy.set(entry.id, (energy.get(entry.id) ?? 0) + 1 / (hits.get(feature) ?? 1));
    const weights = corpus.map((e) => (energy.get(e.id) ?? 0) / Math.sqrt(1 + e.picks));
    let r = random() * weights.reduce((x, y) => x + y, 0);
    for (let i = 0; i < corpus.length; i++) {
      r -= weights[i] as number;
      if (r <= 0) return corpus[i] as CorpusEntry;
    }
    return corpus[corpus.length - 1] as CorpusEntry;
  };

  const applyEdit = (actions: Action[], edit: NeighbourEdit): Action[] => {
    const out = [...actions];
    if (edit.kind === 'replace' && edit.index < out.length) out[edit.index] = edit.action;
    if (edit.kind === 'insert') out.splice(Math.min(edit.index, out.length), 0, edit.action);
    return out;
  };

  const mutate = (parent: CorpusEntry): Action[] => {
    let actions = [...parent.actions];
    // Domain edits refer to the parent's observed steps, so they are applied first, from the highest
    // position down so that earlier positions stay valid.
    let domainEdits = 0;
    if (domain.neighbourActions && parent.steps.length > 0 && random() < GUIDED_NEIGHBOUR_PROBABILITY) {
      const chosen: NeighbourEdit[] = [];
      const wanted = 1 + pickIndex(GUIDED_MAX_NEIGHBOUR_EDITS);
      for (let k = 0; k < wanted; k++) {
        const edits = domain.neighbourActions(initial, parent.steps, pickIndex(parent.steps.length));
        if (edits.length > 0) chosen.push(edits[pickIndex(edits.length)] as NeighbourEdit);
      }
      chosen.sort((x, y) => y.index - x.index);
      for (const e of chosen) actions = applyEdit(actions, e);
      domainEdits = chosen.length;
      neighbourEditCount += domainEdits;
    }
    const generic = domainEdits > 0 ? pickIndex(2) : 1 + pickIndex(2);
    for (let g = 0; g < generic; g++) {
      const op = pickIndex(5);
      if (op === 0 && actions.length > 0) {
        // verbatim retry of an earlier action, later in the sequence
        const from = pickIndex(actions.length);
        const source = actions[from] as Action;
        const at = from + 1 + pickIndex(actions.length - from);
        actions.splice(at, 0, { kind: source.kind, input: { ...source.input } });
      } else if (op === 1) {
        actions.splice(pickIndex(actions.length + 1), 0, ...freshActions());
      } else if (op === 2) {
        actions = [...actions.slice(0, 1 + pickIndex(Math.max(1, actions.length))), ...freshActions()];
      } else if (op === 3 && corpus.length > 1) {
        const other = corpus[pickIndex(corpus.length)] as CorpusEntry;
        const cut = 1 + pickIndex(Math.max(1, actions.length));
        actions = [...actions.slice(0, cut), ...other.actions.slice(pickIndex(Math.max(1, other.actions.length)))];
      } else if (op === 4 && actions.length > 1) {
        actions.splice(pickIndex(actions.length), 1);
      }
    }
    if (actions.length === 0) actions = freshActions();
    return actions.slice(0, maxSteps);
  };

  return {
    generator,
    stats: () => ({ features: hits.size, corpus: corpus.length, fresh: freshCount, mutated: mutatedCount, neighbourEdits: neighbourEditCount }),
    async next(harness) {
      if (produced >= total) throw new InternalError('guided explorer exhausted');
      const useFresh = produced < warmup || corpus.length === 0 || random() < GUIDED_FRESH_PROBABILITY;
      let actions: Action[];
      if (useFresh) {
        actions = nextFresh();
        freshCount++;
      } else {
        const parent = choose();
        parent.picks++;
        actions = mutate(parent);
        mutatedCount++;
      }
      produced++;
      const record = await runTrial({ ...harness, actions });
      const steps = record.steps as readonly Observation[];
      const features = domain.coverageFeatures ? domain.coverageFeatures(initial, steps) : genericFeatures(steps);
      const executed = actions.slice(0, steps.length);
      const novel = features.filter((f) => !hits.has(f));
      for (const f of features) hits.set(f, (hits.get(f) ?? 0) + 1);
      // Keep the trial if it covers something new or covers a feature with fewer actions than the current carrier.
      const shorter = features.filter((f) => (best.get(f)?.actions.length ?? Infinity) > executed.length);
      if (steps.length > 0 && (novel.length > 0 || shorter.length > 0)) {
        const entry: CorpusEntry = { id: corpus.length, actions: executed, steps, features, picks: 0 };
        corpus.push(entry);
        for (const f of shorter) best.set(f, entry);
      }
      return { actions, record };
    },
  };
}
