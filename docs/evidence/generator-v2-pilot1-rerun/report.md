# BANRYE benchmark bench-20261214T063824310Z-c62ab7c2

> **held-out, sealed, non-independent author, re-run #1 (post-hoc).** Defects by "Claude subagent (fresh context, same model family as the engine author)", declared NOT independent of the engine author (I read only the seven files listed in materialsRead inside an isolated workspace, wrote these defects and witnesses by hand-tracing them against those files, and ran no code (no engine, compiler, test runner or interpreter) before sealing.). Seal sha256:542affa594f56bf75c0b53ad3ed411553f59a65da9b31e8056431b326ece0566 and engine freeze sha256:157d588f455aaffdcef0d82aaf772ed38bf8343acc6d74211d3e4480c0fabfeb verified before execution, so the engine was not tuned on these defects; but shared assumptions between author and engine may inflate detection. Not evidence of superiority or of blind generalization. The defects were written separately from the engine but not by an independent party; the specification, oracles, scenarios and generators are the engine author's. Defects are synthetic and in-process; results describe this suite and these bounds only, and "not detected" is never "no defect".

## Setup

- suite: rewards-heldout-llm-pilot-20261214@1.0.0 (sha256:44bad02d9e3cd7afa4532bd92cda66d9650cecceaaf792b70a98f852d949ccc2)
- spec: rewards-synthetic@0.2.0 (sha256:06155b251db8dafaf3cca93bb0a859f5e476322df5f6c89a1d7f85f2b4350b97)
- engine: banrye 0.1.0 (sha256:157d588f455aaffdcef0d82aaf772ed38bf8343acc6d74211d3e4480c0fabfeb)
- seeds: 20 (1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20)
- budget per cell: 100 trials, ≤20 steps, 30000 ms, 200 shrink attempts
- started 2026-12-14T06:38:24.310Z, duration 79.1 s; exit code 0

| comparator | description |
|---|---|
| A-targeted | BANRYE targeted scenarios only (spec-derived, no seeded search) (seed-independent: run once, reused per seed) |
| B-fastcheck | fast-check alone: fc.check over fc.array(action), same oracles/budget/seed, fc shrinking |
| B2-fc-model | fast-check model-based: fc.commands over an observation model (fresh, replay, conflict, cancel-committed, redeem-available), same oracles/budget/seed; commands written after the suite existed |
| C-banrye | BANRYE full: targeted + seeded (retry 1/5) + same-rule shrinking + replay |
| C-no-retry | ablation: C without verbatim-retry weighting |
| C-seeded-only | ablation: C without targeted scenarios |
| C-no-shrink | ablation: C without shrinking (detection identical to C by construction) |
| C-gen-v1 | ablation: C with the v1 generator (independent steps, keys k1-k3, query weight 1; the generator before ADR-0014) |
| C-seeded-v1 | ablation: C-seeded-only with the v1 generator |
| C-model | BANRYE with the model explorer: targeted + B2's model commands sampled and run by the engine + same-rule shrinking + replay (explorer swap; commands written after the suite existed) |
| C-model-only | ablation: C-model without targeted scenarios (explorer alone, BANRYE shrinking) |

Not run: D (LLM agent with tools) and E (LLM agent + BANRYE) — blocked: no model access or budget approval in scope.

## Suite validity

9/9 witnesses valid (violate the primary rule, only expected rules, nothing on the control).

No false positives on the control and no violations of undeclared rules in any cell.

## Detection (defect × seed cells)

| comparator | detected cells | rate | 95% CI (Wilson) | defects detected (any seed) | defects detected (all seeds) | control FP cells | median trials to detection | median ms to detection | median minimized length | replay reproduced |
|---|---|---|---|---|---|---|---|---|---|---|
| A-targeted | 80/180 | 44.4% | 37.4%–51.7% | 4/9 | 4/9 | 0/20 | 10.0 | 2 | 3.0 | 80/80 |
| B-fastcheck | 81/180 | 45.0% | 37.9%–52.3% | 8/9 | 2/9 | 0/20 | 20.0 | 8 | 3.0 | 81/81 |
| B2-fc-model | 73/180 | 40.6% | 33.7%–47.9% | 8/9 | 0/9 | 0/20 | 28.0 | 9 | 3.0 | 73/73 |
| C-banrye | 122/180 | 67.8% | 60.6%–74.2% | 9/9 | 4/9 | 0/20 | 17.0 | 4 | 3.0 | 122/122 |
| C-no-retry | 128/180 | 71.1% | 64.1%–77.2% | 9/9 | 5/9 | 0/20 | 17.0 | 4 | 3.0 | 128/128 |
| C-seeded-only | 82/180 | 45.6% | 38.4%–52.8% | 9/9 | 1/9 | 0/20 | 31.0 | 14 | 3.0 | 82/82 |
| C-no-shrink | 122/180 | 67.8% | 60.6%–74.2% | 9/9 | 4/9 | 0/20 | 17.0 | 4 | 3.0 | 122/122 |
| C-gen-v1 | 122/180 | 67.8% | 60.6%–74.2% | 8/9 | 5/9 | 0/20 | 17.0 | 3 | 3.0 | 122/122 |
| C-seeded-v1 | 78/180 | 43.3% | 36.3%–50.6% | 7/9 | 1/9 | 0/20 | 22.0 | 10 | 3.0 | 78/78 |
| C-model | 121/180 | 67.2% | 60.1%–73.7% | 8/9 | 4/9 | 0/20 | 17.0 | 4 | 3.0 | 121/121 |
| C-model-only | 73/180 | 40.6% | 33.7%–47.9% | 8/9 | 0/9 | 0/20 | 28.0 | 9 | 3.0 | 73/73 |

CI note: cells of different defects are not identically distributed; the pooled interval is descriptive only. Per-defect intervals below are over seeds.

## Per defect (detected seeds / seeds)

| defect | A-targeted | B-fastcheck | B2-fc-model | C-banrye | C-no-retry | C-seeded-only | C-no-shrink | C-gen-v1 | C-seeded-v1 | C-model | C-model-only |
|---|---|---|---|---|---|---|---|---|---|---|---|
| heldout-cancel-a | 0/20 | 5/20 | 8/20 | 6/20 | 10/20 | 7/20 | 6/20 | 5/20 | 5/20 | 7/20 | 8/20 |
| heldout-cancel-b | 20/20 | 0/20 | 1/20 | 20/20 | 20/20 | 1/20 | 20/20 | 20/20 | 0/20 | 20/20 | 1/20 |
| heldout-cancel-c | 20/20 | 4/20 | 19/20 | 20/20 | 20/20 | 5/20 | 20/20 | 20/20 | 3/20 | 20/20 | 19/20 |
| heldout-earn-a | 0/20 | 4/20 | 18/20 | 13/20 | 11/20 | 15/20 | 13/20 | 11/20 | 11/20 | 18/20 | 18/20 |
| heldout-idem-a | 0/20 | 8/20 | 1/20 | 2/20 | 2/20 | 3/20 | 2/20 | 6/20 | 6/20 | 0/20 | 1/20 |
| heldout-ledger-a | 0/20 | 20/20 | 15/20 | 18/20 | 20/20 | 19/20 | 18/20 | 20/20 | 20/20 | 14/20 | 15/20 |
| heldout-redeem-a | 20/20 | 18/20 | 0/20 | 20/20 | 20/20 | 8/20 | 20/20 | 20/20 | 15/20 | 20/20 | 0/20 |
| heldout-redeem-b | 0/20 | 2/20 | 2/20 | 3/20 | 5/20 | 4/20 | 3/20 | 0/20 | 0/20 | 2/20 | 2/20 |
| heldout-redeem-c | 20/20 | 20/20 | 9/20 | 20/20 | 20/20 | 20/20 | 20/20 | 20/20 | 18/20 | 20/20 | 9/20 |

## Paired comparisons (same defect, same seed)

| reference | other | pairs | both | reference only | other only | neither | exact sign test p (two-sided) |
|---|---|---|---|---|---|---|---|
| C-banrye | A-targeted | 180 | 80 | 42 | 0 | 58 | 4.55e-13 |
| C-banrye | B-fastcheck | 180 | 68 | 54 | 13 | 45 | 4.47e-7 |
| C-banrye | B2-fc-model | 180 | 59 | 63 | 14 | 44 | 1.41e-8 |
| C-banrye | C-no-retry | 180 | 110 | 12 | 18 | 40 | 0.3616 |
| C-banrye | C-seeded-only | 180 | 76 | 46 | 6 | 52 | 1.03e-8 |
| C-banrye | C-no-shrink | 180 | 122 | 0 | 0 | 58 | 1.0000 |
| C-banrye | C-gen-v1 | 180 | 108 | 14 | 14 | 44 | 1.0000 |
| C-banrye | C-seeded-v1 | 180 | 64 | 58 | 14 | 44 | 1.65e-7 |
| C-banrye | C-model | 180 | 109 | 13 | 12 | 46 | 1.0000 |
| C-banrye | C-model-only | 180 | 59 | 63 | 14 | 44 | 1.41e-8 |
| C-seeded-only | B-fastcheck | 180 | 54 | 28 | 27 | 71 | 1.0000 |
| C-seeded-only | B2-fc-model | 180 | 47 | 35 | 26 | 72 | 0.3057 |
| C-model-only | B2-fc-model | 180 | 73 | 0 | 0 | 107 | 1.0000 |
| C-model-only | C-seeded-only | 180 | 47 | 26 | 35 | 72 | 0.3057 |
| C-seeded-only | C-seeded-v1 | 180 | 54 | 28 | 24 | 74 | 0.6778 |

Pairs are not independent (13 defects × seeds share the generator and the suite); p-values are descriptive, uncorrected for multiple comparisons, and say nothing about defects outside this suite.
Structural relations (not findings): C runs A's targeted scenarios as its first trials, so C detects everything A detects; C-no-shrink detects exactly what C detects; C's seeded trials are the first (maxTrials − targeted) trials of C-seeded-only's stream. C-seeded-only vs B-fastcheck compares search policy without targeted scenarios. C-model-only vs B2-fc-model runs the same model commands through BANRYE (lazily sampled, same-rule shrinking, BANRYE replay) instead of fast-check's runner and shrinker; with the same seed the sampled command stream has so far matched fc.check's run for run (an observation about fast-check 4, not an API guarantee), so their detections are expected to coincide and the pair isolates shrinking and verdict reliability. C-model-only vs C-seeded-only compares the two BANRYE explorers.

## Verdict reliability (benchmark-side audit of every reported counterexample)

Each detected cell's reported (minimized) counterexample is re-run by the benchmark with the same harness and oracles for every comparator: twice on the defect in fresh sessions, its original (unshrunk) trace once, once on each control, and once per single-action deletion. Counts are over detected cells.

| comparator | detected | counterexample reported | deterministic replay | reproduces an expected rule | keeps original rule | only expected rules | clean on control | 1-minimal | has unexecuted tail | 1-minimal without the tail |
|---|---|---|---|---|---|---|---|---|---|---|
| A-targeted | 80 | 80 | 80 | 80 | 80 | 80 | 80 | 80 | 0 | 80 |
| B-fastcheck | 81 | 81 | 81 | 81 | 78 | 81 | 81 | 28 | 53 | 81 |
| B2-fc-model | 73 | 73 | 73 | 73 | 72 | 73 | 73 | 73 | 0 | 73 |
| C-banrye | 122 | 122 | 122 | 122 | 122 | 122 | 122 | 122 | 0 | 122 |
| C-no-retry | 128 | 128 | 128 | 128 | 128 | 128 | 128 | 128 | 0 | 128 |
| C-seeded-only | 82 | 82 | 82 | 82 | 82 | 82 | 82 | 82 | 0 | 82 |
| C-no-shrink | 122 | 122 | 122 | 122 | 122 | 122 | 122 | 64 | 0 | 64 |
| C-gen-v1 | 122 | 122 | 122 | 122 | 122 | 122 | 122 | 122 | 0 | 122 |
| C-seeded-v1 | 78 | 78 | 78 | 78 | 78 | 78 | 78 | 78 | 0 | 78 |
| C-model | 121 | 121 | 121 | 121 | 121 | 121 | 121 | 121 | 0 | 121 |
| C-model-only | 73 | 73 | 73 | 73 | 73 | 73 | 73 | 73 | 0 | 73 |

"keeps original rule" = the counterexample still violates a rule that its own original (unshrunk) trace violates on replay (no rule switch during shrinking). "has unexecuted tail" = the counterexample contains actions after the step where the trial stopped, which never run; "1-minimal without the tail" applies the trivial truncation first, so shrinkers are not penalised for it. "1-minimal" = deleting any single action no longer violates the counterexample's expected rules; it is not global minimality. A counterexample that violates a rule on a control, or replays non-deterministically, is a validity problem.

## Reading these results

- A comparator that misses a defect within these bounds has not shown the defect absent; a detection shows one concrete, replayable violation.
- C-no-shrink has the same detections as C by construction (shrinking happens after detection); it is included for minimized length and time.
- Targeted scenarios were written from the specification before the M2 defects existed, but by the same author who later wrote the defects (see suite provenance). Differences driven by A's scenarios carry that bias.
- Wall-clock times depend on the machine and load; trial counts are deterministic.
