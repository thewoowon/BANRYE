# ADR-0002 — Search, shrinking and replay

- Status: accepted · Date: 2026-12-10

## Decision
1. **Targeted first.** Domain-pack scenarios (hand-specified, hand-calculated expectations checked against
   the reference model) run before seeded trials and count against `maxTrials`, so random exploration
   cannot consume the whole budget. Scenarios longer than `maxSteps` are skipped and reported, never truncated.
2. **fast-check as a seeded generator, not as the runner.** `fc.sample(fc.array(step), { seed, numRuns })`.
   BANRYE executes each sequence itself in a fresh session, so oracles run after every step, evidence is
   recorded uniformly and shrinking can be constrained to the same rule. Trial `i` is prefix-consistent
   (tested), so `seed + trialIndex` identifies a trial. Findings store explicit action sequences; replay
   never depends on generator compatibility. Generation is lazy in batches using fast-check `path`
   (ADR-0006); `replayPath` is not used.
3. **Retry weighting.** 1 in 5 generated steps re-submits an earlier action verbatim. Measured motivation:
   with independent generation, seed 42 / 100 trials found 0 seeded duplicate-credit violations (INV-002
   applicable on 8 steps in total); with retries, 31 seeded trials violated INV-002.
4. **Per-trial policy:** a trial stops at its first violating step (state after a violation is not trusted
   for further judgement). Across trials exploration continues unless `--stop-on-first-violation`.
5. **Own shrinker** (`banrye.delete-simplify@1`): re-run original (nondeterminism check) → chunked deletion
   with halving chunks → per-action simplifications supplied by the domain pack → repeat to fixpoint. A
   candidate is accepted only if the *same rule* is violated; other-rule-only candidates are rejected and
   counted. Every attempt is a fresh session. Bounded by `maxShrinkAttempts` and the run deadline. Result is
   *locally* minimal, not globally minimal.
6. **Replay = reproduced** iff the same rule is violated at the same step index in a fresh session;
   byte-identical observations are reported separately.

## Alternatives
`fc.commands`/`fc.asyncModelRun` with fast-check shrinking: rejected for M1 because fast-check shrinks to
*any* failure (rule switching) unless the property is rewritten per rule, has no attempt budget, and couples
evidence to its runner. Can be added as a comparator in M2 benchmarks.

## Consequences
Generation is stateless per action (no model-guided preconditions); valid/boundary states are reached via
pools derived from the initial fixture and policy. Model-guided generation is M2 research.
