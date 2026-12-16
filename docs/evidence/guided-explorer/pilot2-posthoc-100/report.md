# BANRYE benchmark bench-20261216T065117663Z-c01baa8b

> **Exploratory, public-suite, non-blind evaluation** (exploratory, public suite, not blind). The specification, oracles, targeted scenarios, generator and the defects were not independently authored. Defects are synthetic and in-process. Results describe this suite and these bounds only; they are not evidence of performance on unseen defects or real systems, and "not detected" is never "no defect".

## Setup

- suite: rewards-heldout-llm-pilot2-20261214@1.0.0 (sha256:0244cb41d72bbce15ad02b87c50cc10beb2c410f325b438ff8bc639f4e15ef13)
- spec: rewards-synthetic@0.2.0 (sha256:06155b251db8dafaf3cca93bb0a859f5e476322df5f6c89a1d7f85f2b4350b97)
- engine: banrye 0.1.0 (sha256:8322b3e8d7eb582772998177521e4cffac74c7826bdb20db992bff3db03509af)
- seeds: 20 (1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20)
- budget per cell: 100 trials, ≤20 steps, 30000 ms, 200 shrink attempts
- started 2026-12-16T06:51:17.663Z, duration 124.9 s; exit code 0

| comparator | description |
|---|---|
| A-targeted | BANRYE targeted scenarios only (spec-derived, no seeded search) (seed-independent: run once, reused per seed) |
| B-fastcheck | fast-check alone: fc.check over fc.array(action), same oracles/budget/seed, fc shrinking |
| B2-fc-model | fast-check model-based: fc.commands over an observation model (fresh, replay, conflict, cancel-committed, redeem-available), same oracles/budget/seed; commands written after the suite existed |
| C-banrye | BANRYE full: targeted + seeded (retry 1/5) + same-rule shrinking + replay |
| C-no-retry | ablation: C without verbatim-retry weighting |
| C-seeded-only | ablation: C without targeted scenarios |
| C-no-shrink | ablation: C without shrinking (detection identical to C by construction) |
| C-gen-v2 | ablation: C with the v2 generator (per-trial focus account, long-tail keys, query weight 3; ADR-0014, not the default) |
| C-seeded-v2 | ablation: C-seeded-only with the v2 generator |
| C-model | BANRYE with the model explorer: targeted + B2's model commands sampled and run by the engine + same-rule shrinking + replay (explorer swap; commands written after the suite existed) |
| C-guided | BANRYE with the coverage-guided explorer (ADR-0017): targeted + feedback-driven mutation of a coverage corpus + same-rule shrinking + replay |
| C-guided-only | ablation: C-guided without targeted scenarios (guided explorer alone) |
| C-model-only | ablation: C-model without targeted scenarios (explorer alone, BANRYE shrinking) |

Not run: D (LLM agent with tools) and E (LLM agent + BANRYE) — blocked: no model access or budget approval in scope.

## Suite validity

10/10 witnesses valid (violate the primary rule, only expected rules, nothing on the control).

No false positives on the control and no violations of undeclared rules in any cell.

## Detection (defect × seed cells)

| comparator | detected cells | rate | 95% CI (Wilson) | defects detected (any seed) | defects detected (all seeds) | control FP cells | median trials to detection | median ms to detection | median minimized length | replay reproduced |
|---|---|---|---|---|---|---|---|---|---|---|
| A-targeted | 40/200 | 20.0% | 15.0%–26.1% | 2/10 | 2/10 | 0/20 | 11.0 | 3 | 3.0 | 40/40 |
| B-fastcheck | 73/200 | 36.5% | 30.1%–43.4% | 10/10 | 0/10 | 0/20 | 36.0 | 15 | 3.0 | 73/73 |
| B2-fc-model | 63/200 | 31.5% | 25.5%–38.2% | 8/10 | 0/10 | 0/20 | 30.0 | 10 | 3.0 | 63/63 |
| C-banrye | 87/200 | 43.5% | 36.8%–50.4% | 10/10 | 2/10 | 0/20 | 28.0 | 9 | 3.0 | 87/87 |
| C-no-retry | 85/200 | 42.5% | 35.9%–49.4% | 9/10 | 2/10 | 0/20 | 26.0 | 8 | 3.0 | 85/85 |
| C-seeded-only | 75/200 | 37.5% | 31.1%–44.4% | 10/10 | 0/10 | 0/20 | 41.0 | 16 | 3.0 | 75/75 |
| C-no-shrink | 87/200 | 43.5% | 36.8%–50.4% | 10/10 | 2/10 | 0/20 | 28.0 | 9 | 3.0 | 87/87 |
| C-gen-v2 | 73/200 | 36.5% | 30.1%–43.4% | 9/10 | 2/10 | 0/20 | 18.0 | 4 | 3.0 | 73/73 |
| C-seeded-v2 | 60/200 | 30.0% | 24.1%–36.7% | 9/10 | 0/10 | 0/20 | 55.0 | 22 | 3.0 | 60/60 |
| C-model | 91/200 | 45.5% | 38.7%–52.4% | 9/10 | 2/10 | 0/20 | 27.0 | 7 | 3.0 | 91/91 |
| C-guided | 101/200 | 50.5% | 43.6%–57.4% | 10/10 | 2/10 | 0/20 | 34.0 | 13 | 3.0 | 101/101 |
| C-guided-only | 86/200 | 43.0% | 36.3%–49.9% | 10/10 | 0/10 | 0/20 | 42.5 | 30 | 3.0 | 86/86 |
| C-model-only | 63/200 | 31.5% | 25.5%–38.2% | 8/10 | 0/10 | 0/20 | 30.0 | 11 | 3.0 | 63/63 |

CI note: cells of different defects are not identically distributed; the pooled interval is descriptive only. Per-defect intervals below are over seeds.

## Per defect (detected seeds / seeds)

| defect | A-targeted | B-fastcheck | B2-fc-model | C-banrye | C-no-retry | C-seeded-only | C-no-shrink | C-gen-v2 | C-seeded-v2 | C-model | C-guided | C-guided-only | C-model-only |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| heldout-p2-redeem-balance-cache | 0/20 | 4/20 | 7/20 | 2/20 | 6/20 | 3/20 | 2/20 | 3/20 | 4/20 | 5/20 | 3/20 | 7/20 | 7/20 |
| heldout-p2-token-usage-per-account | 20/20 | 18/20 | 0/20 | 20/20 | 20/20 | 15/20 | 20/20 | 20/20 | 8/20 | 20/20 | 20/20 | 14/20 | 0/20 |
| heldout-p2-token-catalog-cache | 0/20 | 5/20 | 1/20 | 5/20 | 4/20 | 7/20 | 5/20 | 1/20 | 3/20 | 1/20 | 4/20 | 6/20 | 1/20 |
| heldout-p2-cancel-releases-earn-key | 0/20 | 4/20 | 18/20 | 11/20 | 4/20 | 11/20 | 11/20 | 13/20 | 15/20 | 18/20 | 10/20 | 11/20 | 18/20 |
| heldout-p2-idempotency-cache-limit | 0/20 | 1/20 | 0/20 | 1/20 | 0/20 | 1/20 | 1/20 | 0/20 | 0/20 | 0/20 | 3/20 | 2/20 | 0/20 |
| heldout-p2-cancel-partial-reversal | 0/20 | 5/20 | 8/20 | 5/20 | 5/20 | 5/20 | 5/20 | 6/20 | 7/20 | 7/20 | 3/20 | 5/20 | 8/20 |
| heldout-p2-cancel-failure-audit | 20/20 | 6/20 | 8/20 | 20/20 | 20/20 | 5/20 | 20/20 | 20/20 | 7/20 | 20/20 | 20/20 | 5/20 | 8/20 |
| heldout-p2-ledger-dedupe-consecutive | 0/20 | 7/20 | 1/20 | 4/20 | 3/20 | 5/20 | 4/20 | 3/20 | 5/20 | 1/20 | 18/20 | 16/20 | 1/20 |
| heldout-p2-redeem-dust-sweep | 0/20 | 5/20 | 2/20 | 3/20 | 6/20 | 4/20 | 3/20 | 5/20 | 6/20 | 2/20 | 4/20 | 2/20 | 2/20 |
| heldout-p2-entry-ids-per-store | 0/20 | 18/20 | 18/20 | 16/20 | 17/20 | 19/20 | 16/20 | 2/20 | 5/20 | 17/20 | 16/20 | 18/20 | 18/20 |

## Paired comparisons (same defect, same seed)

| reference | other | pairs | both | reference only | other only | neither | exact sign test p (two-sided) |
|---|---|---|---|---|---|---|---|
| C-banrye | A-targeted | 200 | 40 | 47 | 0 | 113 | 1.42e-14 |
| C-banrye | B-fastcheck | 200 | 48 | 39 | 25 | 88 | 0.1034 |
| C-banrye | B2-fc-model | 200 | 37 | 50 | 26 | 87 | 0.0079 |
| C-banrye | C-no-retry | 200 | 65 | 22 | 20 | 93 | 0.8776 |
| C-banrye | C-seeded-only | 200 | 67 | 20 | 8 | 105 | 0.0357 |
| C-banrye | C-no-shrink | 200 | 87 | 0 | 0 | 113 | 1.0000 |
| C-banrye | C-gen-v2 | 200 | 57 | 30 | 16 | 97 | 0.0541 |
| C-banrye | C-seeded-v2 | 200 | 35 | 52 | 25 | 88 | 0.0028 |
| C-banrye | C-model | 200 | 68 | 19 | 23 | 90 | 0.6440 |
| C-banrye | C-guided | 200 | 67 | 20 | 34 | 79 | 0.0759 |
| C-banrye | C-guided-only | 200 | 53 | 34 | 33 | 80 | 1.0000 |
| C-banrye | C-model-only | 200 | 37 | 50 | 26 | 87 | 0.0079 |
| C-seeded-only | B-fastcheck | 200 | 41 | 34 | 32 | 93 | 0.9022 |
| C-seeded-only | B2-fc-model | 200 | 33 | 42 | 30 | 95 | 0.1945 |
| C-model-only | B2-fc-model | 200 | 63 | 0 | 0 | 137 | 1.0000 |
| C-model-only | C-seeded-only | 200 | 33 | 30 | 42 | 95 | 0.1945 |
| C-seeded-only | C-seeded-v2 | 200 | 28 | 47 | 32 | 93 | 0.1147 |
| C-guided-only | C-seeded-only | 200 | 50 | 36 | 25 | 89 | 0.2000 |
| C-guided-only | B-fastcheck | 200 | 43 | 43 | 30 | 84 | 0.1597 |
| C-guided | B-fastcheck | 200 | 50 | 51 | 23 | 76 | 0.0015 |

Pairs are not independent (13 defects × seeds share the generator and the suite); p-values are descriptive, uncorrected for multiple comparisons, and say nothing about defects outside this suite.
Structural relations (not findings): C runs A's targeted scenarios as its first trials, so C detects everything A detects; C-no-shrink detects exactly what C detects; C's seeded trials are the first (maxTrials − targeted) trials of C-seeded-only's stream. C-seeded-only vs B-fastcheck compares search policy without targeted scenarios. C-model-only vs B2-fc-model runs the same model commands through BANRYE (lazily sampled, same-rule shrinking, BANRYE replay) instead of fast-check's runner and shrinker; with the same seed the sampled command stream has so far matched fc.check's run for run (an observation about fast-check 4, not an API guarantee), so their detections are expected to coincide and the pair isolates shrinking and verdict reliability. C-model-only vs C-seeded-only compares the two BANRYE explorers.

## Verdict reliability (benchmark-side audit of every reported counterexample)

Each detected cell's reported (minimized) counterexample is re-run by the benchmark with the same harness and oracles for every comparator: twice on the defect in fresh sessions, its original (unshrunk) trace once, once on each control, and once per single-action deletion. Counts are over detected cells.

| comparator | detected | counterexample reported | deterministic replay | reproduces an expected rule | keeps original rule | only expected rules | clean on control | 1-minimal | has unexecuted tail | 1-minimal without the tail |
|---|---|---|---|---|---|---|---|---|---|---|
| A-targeted | 40 | 40 | 40 | 40 | 40 | 40 | 40 | 40 | 0 | 40 |
| B-fastcheck | 73 | 73 | 73 | 73 | 72 | 73 | 73 | 26 | 47 | 73 |
| B2-fc-model | 63 | 63 | 63 | 63 | 62 | 63 | 63 | 63 | 0 | 63 |
| C-banrye | 87 | 87 | 87 | 87 | 87 | 87 | 87 | 87 | 0 | 87 |
| C-no-retry | 85 | 85 | 85 | 85 | 85 | 85 | 85 | 85 | 0 | 85 |
| C-seeded-only | 75 | 75 | 75 | 75 | 75 | 75 | 75 | 75 | 0 | 75 |
| C-no-shrink | 87 | 87 | 87 | 87 | 87 | 87 | 87 | 44 | 0 | 44 |
| C-gen-v2 | 73 | 73 | 73 | 73 | 73 | 73 | 73 | 73 | 0 | 73 |
| C-seeded-v2 | 60 | 60 | 60 | 60 | 60 | 60 | 60 | 60 | 0 | 60 |
| C-model | 91 | 91 | 91 | 91 | 91 | 91 | 91 | 91 | 0 | 91 |
| C-guided | 101 | 101 | 101 | 101 | 101 | 101 | 101 | 101 | 0 | 101 |
| C-guided-only | 86 | 86 | 86 | 86 | 86 | 86 | 86 | 86 | 0 | 86 |
| C-model-only | 63 | 63 | 63 | 63 | 63 | 63 | 63 | 63 | 0 | 63 |

"keeps original rule" = the counterexample still violates a rule that its own original (unshrunk) trace violates on replay (no rule switch during shrinking). "has unexecuted tail" = the counterexample contains actions after the step where the trial stopped, which never run; "1-minimal without the tail" applies the trivial truncation first, so shrinkers are not penalised for it. "1-minimal" = deleting any single action no longer violates the counterexample's expected rules; it is not global minimality. A counterexample that violates a rule on a control, or replays non-deterministically, is a validity problem.

## Reading these results

- A comparator that misses a defect within these bounds has not shown the defect absent; a detection shows one concrete, replayable violation.
- C-no-shrink has the same detections as C by construction (shrinking happens after detection); it is included for minimized length and time.
- Targeted scenarios were written from the specification before the M2 defects existed, but by the same author who later wrote the defects (see suite provenance). Differences driven by A's scenarios carry that bias.
- Wall-clock times depend on the machine and load; trial counts are deterministic.
