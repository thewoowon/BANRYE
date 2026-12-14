# BANRYE benchmark bench-20261214T063643540Z-ee29a4bb

> **Exploratory, public-suite, non-blind evaluation** (exploratory, public suite, not blind). The specification, oracles, targeted scenarios, generator and the defects were not independently authored. Defects are synthetic and in-process. Results describe this suite and these bounds only; they are not evidence of performance on unseen defects or real systems, and "not detected" is never "no defect".

## Setup

- suite: rewards-public@0.1.0 (sha256:93fc0736ebf33ffc9f69c999dee6f67897a645434ee055a250ff28b13b708e22)
- spec: rewards-synthetic@0.2.0 (sha256:06155b251db8dafaf3cca93bb0a859f5e476322df5f6c89a1d7f85f2b4350b97)
- engine: banrye 0.1.0 (sha256:157d588f455aaffdcef0d82aaf772ed38bf8343acc6d74211d3e4480c0fabfeb)
- seeds: 20 (1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20)
- budget per cell: 100 trials, ≤20 steps, 30000 ms, 200 shrink attempts
- started 2026-12-14T06:36:43.540Z, duration 100.6 s; exit code 0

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

13/13 witnesses valid (violate the primary rule, only expected rules, nothing on the control).

No false positives on the control and no violations of undeclared rules in any cell.

## Detection (defect × seed cells)

| comparator | detected cells | rate | 95% CI (Wilson) | defects detected (any seed) | defects detected (all seeds) | control FP cells | median trials to detection | median ms to detection | median minimized length | replay reproduced |
|---|---|---|---|---|---|---|---|---|---|---|
| A-targeted | 220/260 | 84.6% | 79.7%–88.5% | 11/13 | 11/13 | 0/20 | 9.0 | 2 | 2.0 | 220/220 |
| B-fastcheck | 178/260 | 68.5% | 62.6%–73.8% | 11/13 | 7/13 | 0/20 | 7.5 | 3 | 2.0 | 178/178 |
| B2-fc-model | 193/260 | 74.2% | 68.6%–79.2% | 13/13 | 6/13 | 0/20 | 9.0 | 3 | 2.0 | 193/193 |
| C-banrye | 246/260 | 94.6% | 91.2%–96.8% | 13/13 | 12/13 | 0/20 | 9.0 | 2 | 2.0 | 246/246 |
| C-no-retry | 247/260 | 95.0% | 91.6%–97.1% | 13/13 | 11/13 | 0/20 | 9.0 | 2 | 2.0 | 247/247 |
| C-seeded-only | 207/260 | 79.6% | 74.3%–84.1% | 13/13 | 8/13 | 0/20 | 9.0 | 4 | 2.0 | 207/207 |
| C-no-shrink | 246/260 | 94.6% | 91.2%–96.8% | 13/13 | 12/13 | 0/20 | 9.0 | 2 | 3.0 | 246/246 |
| C-gen-v1 | 239/260 | 91.9% | 88.0%–94.7% | 13/13 | 11/13 | 0/20 | 9.0 | 1 | 2.0 | 239/239 |
| C-seeded-v1 | 188/260 | 72.3% | 66.6%–77.4% | 12/13 | 7/13 | 0/20 | 7.0 | 3 | 2.0 | 188/188 |
| C-model | 247/260 | 95.0% | 91.6%–97.1% | 13/13 | 12/13 | 0/20 | 9.0 | 2 | 2.0 | 247/247 |
| C-model-only | 193/260 | 74.2% | 68.6%–79.2% | 13/13 | 6/13 | 0/20 | 9.0 | 4 | 2.0 | 193/193 |

CI note: cells of different defects are not identically distributed; the pooled interval is descriptive only. Per-defect intervals below are over seeds.

## Per defect (detected seeds / seeds)

| defect | A-targeted | B-fastcheck | B2-fc-model | C-banrye | C-no-retry | C-seeded-only | C-no-shrink | C-gen-v1 | C-seeded-v1 | C-model | C-model-only |
|---|---|---|---|---|---|---|---|---|---|---|---|
| duplicate-credit | 20/20 | 20/20 | 20/20 | 20/20 | 20/20 | 20/20 | 20/20 | 20/20 | 20/20 | 20/20 | 20/20 |
| repeat-consumption | 20/20 | 20/20 | 14/20 | 20/20 | 20/20 | 20/20 | 20/20 | 20/20 | 20/20 | 20/20 | 14/20 |
| insufficient-debit | 20/20 | 20/20 | 20/20 | 20/20 | 20/20 | 20/20 | 20/20 | 20/20 | 20/20 | 20/20 | 20/20 |
| rejected-mutation | 20/20 | 20/20 | 20/20 | 20/20 | 20/20 | 20/20 | 20/20 | 20/20 | 20/20 | 20/20 | 20/20 |
| unrecorded-bonus | 20/20 | 20/20 | 20/20 | 20/20 | 20/20 | 20/20 | 20/20 | 20/20 | 20/20 | 20/20 | 20/20 |
| cross-store-account | 20/20 | 20/20 | 19/20 | 20/20 | 20/20 | 20/20 | 20/20 | 20/20 | 20/20 | 20/20 | 19/20 |
| cross-store-token | 20/20 | 17/20 | 14/20 | 20/20 | 20/20 | 18/20 | 20/20 | 20/20 | 19/20 | 20/20 | 14/20 |
| conflict-overwrite | 20/20 | 20/20 | 20/20 | 20/20 | 20/20 | 20/20 | 20/20 | 20/20 | 20/20 | 20/20 | 20/20 |
| replay-after-conflict | 0/20 | 6/20 | 20/20 | 20/20 | 17/20 | 20/20 | 20/20 | 14/20 | 15/20 | 20/20 | 20/20 |
| double-cancel | 20/20 | 0/20 | 13/20 | 20/20 | 20/20 | 2/20 | 20/20 | 20/20 | 3/20 | 20/20 | 13/20 |
| cancel-overdraw | 0/20 | 5/20 | 8/20 | 6/20 | 10/20 | 7/20 | 6/20 | 5/20 | 5/20 | 7/20 | 8/20 |
| cancel-releases-tokens | 20/20 | 0/20 | 2/20 | 20/20 | 20/20 | 5/20 | 20/20 | 20/20 | 0/20 | 20/20 | 2/20 |
| cancel-wrong-entry | 20/20 | 10/20 | 3/20 | 20/20 | 20/20 | 15/20 | 20/20 | 20/20 | 6/20 | 20/20 | 3/20 |

## Paired comparisons (same defect, same seed)

| reference | other | pairs | both | reference only | other only | neither | exact sign test p (two-sided) |
|---|---|---|---|---|---|---|---|
| C-banrye | A-targeted | 260 | 220 | 26 | 0 | 14 | 2.98e-8 |
| C-banrye | B-fastcheck | 260 | 175 | 71 | 3 | 11 | 7.16e-18 |
| C-banrye | B2-fc-model | 260 | 188 | 58 | 5 | 9 | 1.66e-12 |
| C-banrye | C-no-retry | 260 | 239 | 7 | 8 | 6 | 1.0000 |
| C-banrye | C-seeded-only | 260 | 206 | 40 | 1 | 13 | 3.82e-11 |
| C-banrye | C-no-shrink | 260 | 246 | 0 | 0 | 14 | 1.0000 |
| C-banrye | C-gen-v1 | 260 | 236 | 10 | 3 | 11 | 0.0923 |
| C-banrye | C-seeded-v1 | 260 | 185 | 61 | 3 | 11 | 4.74e-15 |
| C-banrye | C-model | 260 | 242 | 4 | 5 | 9 | 1.0000 |
| C-banrye | C-model-only | 260 | 188 | 58 | 5 | 9 | 1.66e-12 |
| C-seeded-only | B-fastcheck | 260 | 171 | 36 | 7 | 46 | 8.96e-6 |
| C-seeded-only | B2-fc-model | 260 | 174 | 33 | 19 | 34 | 0.0704 |
| C-model-only | B2-fc-model | 260 | 193 | 0 | 0 | 67 | 1.0000 |
| C-model-only | C-seeded-only | 260 | 174 | 19 | 33 | 34 | 0.0704 |
| C-seeded-only | C-seeded-v1 | 260 | 179 | 28 | 9 | 44 | 0.0026 |

Pairs are not independent (13 defects × seeds share the generator and the suite); p-values are descriptive, uncorrected for multiple comparisons, and say nothing about defects outside this suite.
Structural relations (not findings): C runs A's targeted scenarios as its first trials, so C detects everything A detects; C-no-shrink detects exactly what C detects; C's seeded trials are the first (maxTrials − targeted) trials of C-seeded-only's stream. C-seeded-only vs B-fastcheck compares search policy without targeted scenarios. C-model-only vs B2-fc-model runs the same model commands through BANRYE (lazily sampled, same-rule shrinking, BANRYE replay) instead of fast-check's runner and shrinker; with the same seed the sampled command stream has so far matched fc.check's run for run (an observation about fast-check 4, not an API guarantee), so their detections are expected to coincide and the pair isolates shrinking and verdict reliability. C-model-only vs C-seeded-only compares the two BANRYE explorers.

## Verdict reliability (benchmark-side audit of every reported counterexample)

Each detected cell's reported (minimized) counterexample is re-run by the benchmark with the same harness and oracles for every comparator: twice on the defect in fresh sessions, its original (unshrunk) trace once, once on each control, and once per single-action deletion. Counts are over detected cells.

| comparator | detected | counterexample reported | deterministic replay | reproduces an expected rule | keeps original rule | only expected rules | clean on control | 1-minimal | has unexecuted tail | 1-minimal without the tail |
|---|---|---|---|---|---|---|---|---|---|---|
| A-targeted | 220 | 220 | 220 | 220 | 220 | 220 | 220 | 220 | 0 | 220 |
| B-fastcheck | 178 | 178 | 178 | 178 | 171 | 178 | 178 | 56 | 122 | 178 |
| B2-fc-model | 193 | 193 | 193 | 193 | 192 | 193 | 193 | 192 | 0 | 192 |
| C-banrye | 246 | 246 | 246 | 246 | 246 | 246 | 246 | 246 | 0 | 246 |
| C-no-retry | 247 | 247 | 247 | 247 | 247 | 247 | 247 | 247 | 0 | 247 |
| C-seeded-only | 207 | 207 | 207 | 207 | 207 | 207 | 207 | 207 | 0 | 207 |
| C-no-shrink | 246 | 246 | 246 | 246 | 246 | 246 | 246 | 158 | 0 | 158 |
| C-gen-v1 | 239 | 239 | 239 | 239 | 239 | 239 | 239 | 239 | 0 | 239 |
| C-seeded-v1 | 188 | 188 | 188 | 188 | 188 | 188 | 188 | 188 | 0 | 188 |
| C-model | 247 | 247 | 247 | 247 | 247 | 247 | 247 | 247 | 0 | 247 |
| C-model-only | 193 | 193 | 193 | 193 | 193 | 193 | 193 | 193 | 0 | 193 |

"keeps original rule" = the counterexample still violates a rule that its own original (unshrunk) trace violates on replay (no rule switch during shrinking). "has unexecuted tail" = the counterexample contains actions after the step where the trial stopped, which never run; "1-minimal without the tail" applies the trivial truncation first, so shrinkers are not penalised for it. "1-minimal" = deleting any single action no longer violates the counterexample's expected rules; it is not global minimality. A counterexample that violates a rule on a control, or replays non-deterministically, is a validity problem.

## Reading these results

- A comparator that misses a defect within these bounds has not shown the defect absent; a detection shows one concrete, replayable violation.
- C-no-shrink has the same detections as C by construction (shrinking happens after detection); it is included for minimized length and time.
- Targeted scenarios were written from the specification before the M2 defects existed, but by the same author who later wrote the defects (see suite provenance). Differences driven by A's scenarios carry that bias.
- Wall-clock times depend on the machine and load; trial counts are deterministic.
