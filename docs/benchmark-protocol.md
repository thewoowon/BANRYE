# Benchmark protocol (M2)

Status: the public-suite evaluation in this repository is **exploratory and not blind**. This document says
what is measured, what is not, and how a held-out evaluation must be run before any claim about defects
the author did not write.

## What is compared
| id | what runs | why |
|---|---|---|
| A-targeted | BANRYE targeted scenarios only | value of spec-derived scenarios on their own |
| B-fastcheck | `fc.check(fc.asyncProperty(fc.array(action, {1..maxSteps}), …))`, fast-check shrinking | a competent property-based-testing baseline without BANRYE's search policy |
| B2-fc-model | `fc.commands` + `fc.asyncModelRun` over an observation model (last observed state + committed requests) with domain commands: fresh action, replay committed, conflicting payload, cancel a committed earn, redeem an available token | the strongest conventional property-based setup we could write; verdicts still from BANRYE oracles via the step-wise harness |
| C-banrye | targeted + seeded (retry 1/5) + same-rule shrinking + fresh replay | the engine as shipped |
| C-no-retry | C with retry weight 0 | ablation of verbatim-retry weighting |
| C-seeded-only | C without targeted scenarios | ablation of targeted scenarios |
| C-no-shrink | C with 0 shrink attempts | shrinking cost/benefit (detection identical by construction) |
| C-model | targeted + the **model explorer** (B2's commands, sampled lazily and run by the engine) + same-rule shrinking + replay | explorer swap behind the same verdict/evidence layer (ADR-0012); not the default |
| C-model-only | C-model without targeted scenarios | the model explorer alone; vs B2 isolates BANRYE's runner/shrinker from fast-check's (same command stream observed) |
| C-guided | targeted + the **coverage-guided explorer** (ADR-0017) + same-rule shrinking + replay | feedback-driven search behind the same verdict/evidence layer; not the default (pre-registered held-out decision) |
| C-guided-only | C-guided without targeted scenarios | the guided explorer alone; paired with C-seeded-only and B-fastcheck |
| C-gen-v2 | C with the v2 generator (ADR-0014; default until pilot #2, then reverted) | effect of the v2 generator (entity locality, long-tail keys, interleaved observations) with targeted scenarios |
| C-seeded-v2 | C-seeded-only with the v2 generator | effect of the v2 generator on search alone (paired with C-seeded-only) |

Evidence produced while v2 was the default (`generator-v2-public`, `generator-v2-pilot1-rerun`,
`heldout-llm-pilot2`) has the mirror-image comparators `C-gen-v1`/`C-seeded-v1`, and there C/C-seeded-only
ran v2.
| A-pack, C-pack | A-targeted / C-banrye + a scenario pack (`--scenarios`, ADR-0024), run after the domain's targeted scenarios | what (model-)proposed scenarios add; their model cost is reported next to the detection |
| D, E | LLM agent with tools; LLM agent + BANRYE | **not run** — no model access or budget approval in scope |

Fairness rules: every comparator gets the same specification and oracles, the same initial fixture, the same
trial budget per cell (B: `numRuns = maxTrials`), the same maximum sequence length, the same seed and the
same time limit. B uses the same domain action arbitrary as C but with fast-check's default array sizing,
no targeted scenarios and no retry weighting — what a practitioner would write first. B stops at its first
failure (fast-check semantics); C continues and may report several rules. A detection is a violation of a
rule in the defect's declared `expectedRules`; any other violated rule is recorded as *unexpected* and is a
suite validity problem, as is any violation on a control.

## What is measured
Per cell (target × comparator × seed): detected, detected/unexpected rules, trials and wall-clock ms to
the first detection, minimized length and replay state of the detecting finding, B's rule switch during
shrinking. Aggregates: detection rate with a Wilson 95% interval (descriptive: cells of different defects
are not identically distributed), defects detected in any/all seeds, control false positives, and paired
(same defect, same seed) comparisons against C with an exact two-sided sign test on discordant pairs
(descriptive, uncorrected for multiple comparisons).

**Model cost (ADR-0024).** Every comparator reports its model calls, input and output tokens (provider-reported
or engine-estimated), cost in USD and the wall time of those calls. Deterministic comparators report zero model
tokens; their compute cost is the per-cell wall time. A-pack and C-pack pay for the proposal records their pack's
scenarios name, once: the pack is made before the benchmark and reused by every cell, so this cost is not part of
any cell's wall time. Following handoff 06, token budgets are not equated across comparators. A missing record
refuses the run instead of reporting zero. A pack is refused in held-out runs, because it is not part of the
freeze and could be made after the sealed defects were seen.

**Verdict reliability (ADR-0011).** Every detected cell's reported counterexample is audited by the
benchmark itself, with the same harness and oracles for every comparator (comparators' own replay logic is
not trusted): two fresh-session replays on the defect (deterministic?), replay of the original unshrunk
trace (does the counterexample keep one of its rules — no rule switch?), replay on every control (does it
discriminate?), declared-rules-only, and one replay per single-action deletion (1-minimal? never-executed
tail?). A counterexample that violates on a control or replays non-deterministically is a validity problem
(exit 1). Because B and B2 run on BANRYE's harness and oracles, determinism, control cleanliness and
reproduction are properties of that shared component, not of a comparator's search; only rule switches and
minimality differ by comparator.

## Threats to validity of the public suite
1. **Same author.** Spec, oracles, targeted scenarios, generator and all 13 defects were written by one
   author (the implementing agent). The M2 scenarios were committed before the M2 defects
   (commit c210b79 → 510e1e5), but the defects were designed with the scenarios in view, which can bias in
   either direction (defects chosen to be catchable or to evade). This is disclosed, not corrected.
2. **Synthetic and small.** One in-process domain, 13 single-defect variants, sequential traces only.
3. **B2 commands were written after the suite existed**, by the same author, with the defect classes in
   view (replay, conflict, cancellation). This can bias the comparison in B2's favour, mirroring the bias
   of C's targeted scenarios. The same bias applies to C-model and C-model-only, which use these commands;
   whether the model explorer should become the default is therefore decided only on a held-out suite.
4. **Generator shared.** B and C use the same action arbitrary, so B is not independent of BANRYE's domain
   modelling; the comparison isolates search policy, not domain modelling.
5. **Seeds are not independent samples of defects.** More seeds narrow per-defect uncertainty, not
   uncertainty about other defects.
6. **No tuning after measurement** is allowed on this suite without recording it: any change to the
   generator, scenarios or oracles after a benchmark run must be listed in the next report.

## Held-out protocol (required before any generalisation claim)
Tooling and step-by-step procedure: `docs/heldout/README.md` (ADR-0010).
1. The evaluator freezes the engine **before** the submission is shared (`banrye heldout freeze`; commit the
   freeze file). Engine code, spec, generator, scenarios, oracles and the frozen fixture files may not change
   until results are recorded — `heldout verify` and the sealed benchmark refuse otherwise.
2. A second party writes defects against `docs/rewards-domain.md`, the spec and `service.ts` only, without
   access to targeted scenarios, generators, model commands, public defects or prior results, registers them
   under `fixtures/rewards/heldout/`, declares expected rules and a witness per defect, records authorship and
   materials read, and seals (`banrye heldout seal`). The seal hash is published out-of-band **before** any run.
3. The evaluator reviews the submitted code by hand (lint is not a sandbox), then runs
   `banrye benchmark --suite <held-out.json> --seal <seal> --freeze <freeze> --seeds 20` once and publishes
   manifest, results and report unedited, including invalid witnesses and misses.
4. Only then may the engine be changed; any later run with the same seal is labelled
   `held-out, sealed, re-run #N (post-hoc)` automatically.
5. D/E (LLM-agent) baselines require explicit model/budget approval and a fixed prompt/tool protocol
   recorded before the run.

Not mechanically verifiable: that the freeze preceded the submission being seen, and what the author read.
Those rest on the order of events and the attestation; reports say so.

Until a held-out run exists, results support statements of the form "on this public synthetic suite, under
these bounds, comparator X detected k of n cells", not "BANRYE finds more defects than Y".
