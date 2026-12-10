# ADR-0011 — Verdict-reliability audit of every reported counterexample

- Status: accepted · Date: 2026-12-10 · Extends ADR-0008, ADR-0009

## Context
Earlier reports claimed BANRYE's value lies in verdict reliability (same-rule shrinking, fresh-session
replay, no false positives) rather than detection rate, but the benchmark did not measure it uniformly:
replay was each comparator's own logic, the rule-switch count existed for fast-check only, and BANRYE's was
recorded as `null` ("by construction"), i.e. assumed, not measured.

## Decision
After each detected defect cell, the benchmark audits the reported (minimized) counterexample itself
(`src/application/counterexample-audit.ts`), with the same `runTrial` harness and oracles for every comparator:

| check | how |
|---|---|
| deterministic | two fresh-session replays; canonical hash of status, verdict rules and all observations must match |
| reproducesExpected / onlyExpectedRules | replay violates ≥1 declared rule / no undeclared rule |
| keepsOriginalRule | replay violates a rule that the comparator's own original (unshrunk) trace violates on replay |
| cleanOnControls | the same actions violate nothing on every control |
| oneMinimal / removableSteps | one replay per single-action deletion; removal must lose the counterexample's expected rules |
| unexecutedTail / oneMinimalExecutedPrefix | actions after the step where the trial stopped; minimality once that trivial tail is dropped |

The "original" is BANRYE's finding original, B's first failing generated array, and B2's first failing
executed command sequence (newly recorded by both baselines). An earlier draft compared against the first
trial that violated *any* expected rule; for multi-rule defects BANRYE reports per-rule findings, so that
produced false "rule switches" — the definition was corrected before any result was recorded.

Non-deterministic replay and control violations of a reported counterexample are validity problems
(exit 1). The other checks are descriptive quality measures. Detection is unchanged: a 20-seed re-run gave
1,960 cells identical to the B2 evidence apart from timing and the new audit fields.

## Consequences
- Audit cost: ~2 + controls + length replays per detected cell (20-seed run 57 s vs 55 s before).
- `results.json` grows (2.7 MB for 20 seeds); size reduction remains open debt.
- Mutants M43–M48 cover determinism, control check, minimality loop, original-rule comparison, the
  validity wiring and the tail-aware minimality.
- Determinism, reproduction and control cleanliness are properties of the shared harness/oracles, so they
  cannot distinguish comparators that share them; reports say so.
