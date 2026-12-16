# BANRYE benchmark bench-20261216T065322725Z-c9cbb655

> **Exploratory, public-suite, non-blind evaluation** (exploratory, public suite, not blind). The specification, oracles, targeted scenarios, generator and the defects were not independently authored. Defects are synthetic and in-process. Results describe this suite and these bounds only; they are not evidence of performance on unseen defects or real systems, and "not detected" is never "no defect".

## Setup

- suite: rewards-heldout-llm-pilot2-20261214@1.0.0 (sha256:0244cb41d72bbce15ad02b87c50cc10beb2c410f325b438ff8bc639f4e15ef13)
- spec: rewards-synthetic@0.2.0 (sha256:06155b251db8dafaf3cca93bb0a859f5e476322df5f6c89a1d7f85f2b4350b97)
- engine: banrye 0.1.0 (sha256:8322b3e8d7eb582772998177521e4cffac74c7826bdb20db992bff3db03509af)
- seeds: 10 (1, 2, 3, 4, 5, 6, 7, 8, 9, 10)
- budget per cell: 1000 trials, ≤20 steps, 600000 ms, 200 shrink attempts
- started 2026-12-16T06:53:22.725Z, duration 181.2 s; exit code 0

| comparator | description |
|---|---|
| B-fastcheck | fast-check alone: fc.check over fc.array(action), same oracles/budget/seed, fc shrinking |
| C-seeded-only | ablation: C without targeted scenarios |
| C-guided-only | ablation: C-guided without targeted scenarios (guided explorer alone) |

Not run: D (LLM agent with tools) and E (LLM agent + BANRYE) — blocked: no model access or budget approval in scope.

## Suite validity

10/10 witnesses valid (violate the primary rule, only expected rules, nothing on the control).

No false positives on the control and no violations of undeclared rules in any cell.

## Detection (defect × seed cells)

| comparator | detected cells | rate | 95% CI (Wilson) | defects detected (any seed) | defects detected (all seeds) | control FP cells | median trials to detection | median ms to detection | median minimized length | replay reproduced |
|---|---|---|---|---|---|---|---|---|---|---|
| B-fastcheck | 90/100 | 90.0% | 82.6%–94.5% | 10/10 | 7/10 | 0/10 | 172.5 | 73 | 3.0 | 90/90 |
| C-seeded-only | 81/100 | 81.0% | 72.2%–87.5% | 10/10 | 4/10 | 0/10 | 116.0 | 54 | 3.0 | 81/81 |
| C-guided-only | 98/100 | 98.0% | 93.0%–99.4% | 10/10 | 9/10 | 0/10 | 204.5 | 114 | 3.0 | 98/98 |

CI note: cells of different defects are not identically distributed; the pooled interval is descriptive only. Per-defect intervals below are over seeds.

## Per defect (detected seeds / seeds)

| defect | B-fastcheck | C-seeded-only | C-guided-only |
|---|---|---|---|
| heldout-p2-redeem-balance-cache | 8/10 | 6/10 | 8/10 |
| heldout-p2-token-usage-per-account | 10/10 | 10/10 | 10/10 |
| heldout-p2-token-catalog-cache | 8/10 | 10/10 | 10/10 |
| heldout-p2-cancel-releases-earn-key | 10/10 | 10/10 | 10/10 |
| heldout-p2-idempotency-cache-limit | 4/10 | 1/10 | 10/10 |
| heldout-p2-cancel-partial-reversal | 10/10 | 9/10 | 10/10 |
| heldout-p2-cancel-failure-audit | 10/10 | 9/10 | 10/10 |
| heldout-p2-ledger-dedupe-consecutive | 10/10 | 7/10 | 10/10 |
| heldout-p2-redeem-dust-sweep | 10/10 | 9/10 | 10/10 |
| heldout-p2-entry-ids-per-store | 10/10 | 10/10 | 10/10 |

## Paired comparisons (same defect, same seed)

| reference | other | pairs | both | reference only | other only | neither | exact sign test p (two-sided) |
|---|---|---|---|---|---|---|---|
| C-seeded-only | B-fastcheck | 100 | 78 | 3 | 12 | 7 | 0.0352 |
| C-guided-only | C-seeded-only | 100 | 80 | 18 | 1 | 1 | 7.63e-5 |
| C-guided-only | B-fastcheck | 100 | 88 | 10 | 2 | 0 | 0.0386 |

Pairs are not independent (13 defects × seeds share the generator and the suite); p-values are descriptive, uncorrected for multiple comparisons, and say nothing about defects outside this suite.
Structural relations (not findings): C runs A's targeted scenarios as its first trials, so C detects everything A detects; C-no-shrink detects exactly what C detects; C's seeded trials are the first (maxTrials − targeted) trials of C-seeded-only's stream. C-seeded-only vs B-fastcheck compares search policy without targeted scenarios. C-model-only vs B2-fc-model runs the same model commands through BANRYE (lazily sampled, same-rule shrinking, BANRYE replay) instead of fast-check's runner and shrinker; with the same seed the sampled command stream has so far matched fc.check's run for run (an observation about fast-check 4, not an API guarantee), so their detections are expected to coincide and the pair isolates shrinking and verdict reliability. C-model-only vs C-seeded-only compares the two BANRYE explorers.

## Verdict reliability (benchmark-side audit of every reported counterexample)

Each detected cell's reported (minimized) counterexample is re-run by the benchmark with the same harness and oracles for every comparator: twice on the defect in fresh sessions, its original (unshrunk) trace once, once on each control, and once per single-action deletion. Counts are over detected cells.

| comparator | detected | counterexample reported | deterministic replay | reproduces an expected rule | keeps original rule | only expected rules | clean on control | 1-minimal | has unexecuted tail | 1-minimal without the tail |
|---|---|---|---|---|---|---|---|---|---|---|
| B-fastcheck | 90 | 90 | 90 | 90 | 88 | 90 | 90 | 34 | 56 | 90 |
| C-seeded-only | 81 | 81 | 81 | 81 | 81 | 81 | 81 | 81 | 0 | 81 |
| C-guided-only | 98 | 98 | 98 | 98 | 98 | 98 | 98 | 98 | 0 | 98 |

"keeps original rule" = the counterexample still violates a rule that its own original (unshrunk) trace violates on replay (no rule switch during shrinking). "has unexecuted tail" = the counterexample contains actions after the step where the trial stopped, which never run; "1-minimal without the tail" applies the trivial truncation first, so shrinkers are not penalised for it. "1-minimal" = deleting any single action no longer violates the counterexample's expected rules; it is not global minimality. A counterexample that violates a rule on a control, or replays non-deterministically, is a validity problem.

## Reading these results

- A comparator that misses a defect within these bounds has not shown the defect absent; a detection shows one concrete, replayable violation.
- C-no-shrink has the same detections as C by construction (shrinking happens after detection); it is included for minimized length and time.
- Targeted scenarios were written from the specification before the M2 defects existed, but by the same author who later wrote the defects (see suite provenance). Differences driven by A's scenarios carry that bias.
- Wall-clock times depend on the machine and load; trial counts are deterministic.
