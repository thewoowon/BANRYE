# ADR-0017 — Coverage-guided explorer

- Status: accepted (available; the default stays `sequence` until the pre-registered held-out decision below) · Date: 2026-12-16 · Extends ADR-0012; follows ADR-0014 (generator v2 reverted)
- ADR-0016 is reserved for the oracle versioning policy.

## Context
Two LLM-authored held-out pilots (report §19 and §20) found the same weakness. BANRYE's seeded search was
no better than fast-check alone on defects it had not seen:
- pilot #2, novel defects: C-seeded-v1 vs B, 33 vs 32 discordant cells;
- defects that need a multi-step state condition were rarely or never reached: a read, then a balance
  change, then a spend; a cancel when 0 < balance < earn amount; a retry of an old key after several new
  keys.

Generator v2 (ADR-0014) re-weighted independent sampling and did not help. The same is true of every
explorer we had: each one sampled trials without looking at what earlier trials reached.

Structurally, the v1 request-key pool is k1–k3. A condition that needs five or more distinct keys was
therefore unreachable by any amount of sampling.

## Decision
1. **`guided` explorer** (`src/strategies/guided.ts`) is feedback-driven stateful search, as used in
   coverage-guided fuzzing.
   - **Features.** After every trial, the validated observations are mapped to abstract features.
   - **Corpus.** A trial joins the corpus when it covers an unseen feature, or covers a feature with fewer
     actions than the current carrier.
   - **Scheduling.** Each corpus entry gets energy equal to the sum of `1/hits` over the features it is the
     shortest carrier of, damped by `sqrt(1 + picks)`. Entries that reach rare behaviour are therefore
     mutated most (AFL "favoured" plus rarity scheduling).
   - **Trial mix.**
     - Warm-up: the first 20% of trials (at least 5) are fresh sequences from the default seeded generator.
     - After warm-up, 1 trial in 5 is still a fresh sequence.
     - Every other trial is 1–3 edits of a corpus entry.
   - **Edits.** Two sources:
     - domain-proposed edits computed from the observed state, applied first, at most 3, highest position
       first;
     - generic edits: verbatim retry of an earlier action, fresh insertion, extension, splice, deletion.
   - **Budget and determinism.** Same budget as every explorer: one trial per call. Deterministic for a seed
     on a deterministic target (mulberry32 PRNG plus fast-check sampling). Trials are recorded as the
     executed actions, so verdicts, shrinking, replay and evidence are unchanged.
2. **Optional domain hooks** (`DomainPack.coverageFeatures`, `DomainPack.neighbourActions`). They are never
   used to judge. Without them the explorer falls back to generic features: operation, result with numbers
   abstracted, and whether state changed. It also uses only generic edits.
3. **Rewards guidance** (`src/domains/rewards/guidance.ts`) is derived from the written policy:
   - **Features:**
     - outcome of each operation;
     - balance band relative to the operation's amount at the guards (zero / below / equal / above / far);
     - idempotency scope state;
     - keys bound per scope family and replay age, in fuzzing hit-count buckets 0, 1, 2, 3, 4–7, 8–15, 16+;
     - 3-step operation paths on the same account;
     - cross-store / unknown references;
     - token status;
     - effect shape;
     - whether a query's balance matches the observed state.
   - **Edits:**
     - a fresh request key, in place or as a repeat of the operation;
     - the same operation on another account used in the trial;
     - earn amounts that bring the observed balance to a token cost −1 / 0 / +1;
     - another token of the store;
     - a cancel that targets another committed earn;
     - a later cancel of a committed earn;
     - a query of the same account just before or after the operation.
4. **Selection.**
   - `verify --explorer guided`.
   - Benchmark comparators `C-guided` (targeted + guided) and `C-guided-only`, paired with
     `C-seeded-only`, `B-fastcheck` and C.
   - Evidence: the generator descriptor carries `explorer: "guided"`.

## Disclosure (bias)
The guidance was designed after the pilot #1 and #2 results were known to the engine author. Some
principles plainly address the weaknesses those pilots exposed: fresh keys and replay age, observation
around operations, cancels after spending. Every pilot #1/#2 number for this explorer is therefore post-hoc
and diagnostic only.

We decided against one adjustment. The hit-count buckets make 4 and 5 bound keys the same feature, while
one known defect needs 5. We kept the standard buckets rather than fit them to that defect.

## Pre-registered default decision (written before pilot #3 exists)
Pilot #3 is a fresh, sealed held-out suite. It is authored after a new engine freeze that includes this
explorer, with defects that the author is asked not to duplicate from the listed earlier ones. It is a
first run: 20 seeds, default budget of 100 trials and ≤20 steps.
- **`guided` becomes the default** if both hold:
  - C-guided-only detects more cells than C-seeded-only, with a paired two-sided exact sign test p < 0.05;
  - C-guided-only detects at least as many cells as B-fastcheck.
- **Otherwise** the default stays `sequence`, and `guided` remains an option.
- **Secondary, reported regardless:** 10 seeds at 1000 trials for B-fastcheck, C-seeded-only and
  C-guided-only.

## Consequences
- Mutants M84–M89 guard the corpus, the coverage feedback, the domain edits and the rewards guidance
  (repeat with a fresh key, the key-count feature, guard-boundary amounts).
- **Known limit.** The explorer needs observations of every step, which the harness already takes. With a
  nondeterministic target the corpus, and therefore later trials, can differ between runs of the same
  seed. Findings stay exactly replayable because they store explicit actions.
