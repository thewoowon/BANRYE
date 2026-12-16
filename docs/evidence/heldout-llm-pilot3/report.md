# BANRYE benchmark bench-20261216T090346567Z-da6ba67b

> **held-out, sealed, non-independent author, first run.** Defects by "Claude subagent #3 (fresh context, same model family as the engine author)", declared NOT independent of the engine author (I read only the eight files listed in materialsRead inside an isolated workspace, wrote these defects and hand-traced witnesses from them, and ran no code (no engine, compiler or tests) before handing the submission over for sealing.). Seal sha256:9db4939b5acda45cfa48307d13d5ad5c4be7cd287b708a27a696235e4860fcc0 and engine freeze sha256:8322b3e8d7eb582772998177521e4cffac74c7826bdb20db992bff3db03509af verified before execution, so the engine was not tuned on these defects; but shared assumptions between author and engine may inflate detection. Not evidence of superiority or of blind generalization. The defects were written separately from the engine but not by an independent party; the specification, oracles, scenarios and generators are the engine author's. Defects are synthetic and in-process; results describe this suite and these bounds only, and "not detected" is never "no defect".

## Setup

- suite: rewards-heldout-llm-pilot3-20261216@1.0.0 (sha256:2989870e09c4e19fe09aa2ec7ecf6cc2ef0913430cba6dacbb4203448f543d7f)
- spec: rewards-synthetic@0.2.0 (sha256:06155b251db8dafaf3cca93bb0a859f5e476322df5f6c89a1d7f85f2b4350b97)
- engine: banrye 0.1.0 (sha256:8322b3e8d7eb582772998177521e4cffac74c7826bdb20db992bff3db03509af)
- seeds: 20 (1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20)
- budget per cell: 100 trials, ≤20 steps, 30000 ms, 200 shrink attempts
- started 2026-12-16T09:03:46.567Z, duration 106.0 s; exit code 0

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

9/9 witnesses valid (violate the primary rule, only expected rules, nothing on the control).

No false positives on the control and no violations of undeclared rules in any cell.

## Detection (defect × seed cells)

| comparator | detected cells | rate | 95% CI (Wilson) | defects detected (any seed) | defects detected (all seeds) | control FP cells | median trials to detection | median ms to detection | median minimized length | replay reproduced |
|---|---|---|---|---|---|---|---|---|---|---|
| A-targeted | 80/180 | 44.4% | 37.4%–51.7% | 4/9 | 4/9 | 0/20 | 17.5 | 4 | 2.0 | 80/80 |
| B-fastcheck | 112/180 | 62.2% | 55.0%–69.0% | 8/9 | 3/9 | 0/20 | 17.0 | 7 | 3.0 | 112/112 |
| B2-fc-model | 115/180 | 63.9% | 56.6%–70.5% | 9/9 | 2/9 | 0/20 | 19.0 | 5 | 2.0 | 115/115 |
| C-banrye | 102/180 | 56.7% | 49.4%–63.7% | 8/9 | 4/9 | 0/20 | 19.0 | 4 | 2.0 | 102/102 |
| C-no-retry | 114/180 | 63.3% | 56.1%–70.0% | 8/9 | 4/9 | 0/20 | 19.0 | 5 | 2.0 | 114/114 |
| C-seeded-only | 96/180 | 53.3% | 46.1%–60.5% | 8/9 | 2/9 | 0/20 | 17.0 | 8 | 2.0 | 96/96 |
| C-no-shrink | 102/180 | 56.7% | 49.4%–63.7% | 8/9 | 4/9 | 0/20 | 19.0 | 4 | 4.0 | 102/102 |
| C-gen-v2 | 111/180 | 61.7% | 54.4%–68.5% | 9/9 | 4/9 | 0/20 | 19.0 | 4 | 2.0 | 111/111 |
| C-seeded-v2 | 110/180 | 61.1% | 53.8%–67.9% | 9/9 | 1/9 | 0/20 | 17.5 | 8 | 2.0 | 110/110 |
| C-model | 116/180 | 64.4% | 57.2%–71.1% | 9/9 | 4/9 | 0/20 | 19.0 | 5 | 2.0 | 116/116 |
| C-guided | 113/180 | 62.8% | 55.5%–69.5% | 9/9 | 4/9 | 0/20 | 19.0 | 4 | 2.0 | 113/113 |
| C-guided-only | 111/180 | 61.7% | 54.4%–68.5% | 9/9 | 2/9 | 0/20 | 26.0 | 15 | 2.0 | 111/111 |
| C-model-only | 115/180 | 63.9% | 56.6%–70.5% | 9/9 | 2/9 | 0/20 | 19.0 | 5 | 2.0 | 115/115 |

CI note: cells of different defects are not identically distributed; the pooled interval is descriptive only. Per-defect intervals below are over seeds.

## Per defect (detected seeds / seeds)

| defect | A-targeted | B-fastcheck | B2-fc-model | C-banrye | C-no-retry | C-seeded-only | C-no-shrink | C-gen-v2 | C-seeded-v2 | C-model | C-guided | C-guided-only | C-model-only |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| heldout-p3-earn-amount-cap | 0/20 | 8/20 | 11/20 | 2/20 | 4/20 | 2/20 | 2/20 | 4/20 | 4/20 | 10/20 | 3/20 | 3/20 | 11/20 |
| heldout-p3-cancel-global-earn-index | 20/20 | 20/20 | 18/20 | 20/20 | 20/20 | 20/20 | 20/20 | 20/20 | 19/20 | 20/20 | 20/20 | 20/20 | 18/20 |
| heldout-p3-cancel-request-lookup | 0/20 | 19/20 | 17/20 | 17/20 | 19/20 | 19/20 | 17/20 | 16/20 | 18/20 | 17/20 | 16/20 | 16/20 | 17/20 |
| heldout-p3-cancel-declined-retry | 0/20 | 0/20 | 4/20 | 0/20 | 0/20 | 0/20 | 0/20 | 1/20 | 1/20 | 3/20 | 2/20 | 2/20 | 4/20 |
| heldout-p3-redeem-conflict-release | 20/20 | 20/20 | 20/20 | 20/20 | 20/20 | 19/20 | 20/20 | 20/20 | 18/20 | 20/20 | 20/20 | 18/20 | 20/20 |
| heldout-p3-redeem-pending-reversals | 0/20 | 5/20 | 8/20 | 2/20 | 6/20 | 3/20 | 2/20 | 8/20 | 9/20 | 5/20 | 4/20 | 8/20 | 8/20 |
| heldout-p3-cancel-balance-rebuild | 20/20 | 14/20 | 16/20 | 20/20 | 20/20 | 9/20 | 20/20 | 20/20 | 16/20 | 20/20 | 20/20 | 18/20 | 16/20 |
| heldout-p3-cancel-entry-amount | 20/20 | 20/20 | 20/20 | 20/20 | 20/20 | 20/20 | 20/20 | 20/20 | 20/20 | 20/20 | 20/20 | 20/20 | 20/20 |
| heldout-p3-token-pool-recycle | 0/20 | 6/20 | 1/20 | 1/20 | 5/20 | 4/20 | 1/20 | 2/20 | 5/20 | 1/20 | 8/20 | 6/20 | 1/20 |

## Paired comparisons (same defect, same seed)

| reference | other | pairs | both | reference only | other only | neither | exact sign test p (two-sided) |
|---|---|---|---|---|---|---|---|
| C-banrye | A-targeted | 180 | 80 | 22 | 0 | 78 | 4.77e-7 |
| C-banrye | B-fastcheck | 180 | 93 | 9 | 19 | 59 | 0.0872 |
| C-banrye | B2-fc-model | 180 | 91 | 11 | 24 | 54 | 0.0410 |
| C-banrye | C-no-retry | 180 | 98 | 4 | 16 | 62 | 0.0118 |
| C-banrye | C-seeded-only | 180 | 90 | 12 | 6 | 72 | 0.2379 |
| C-banrye | C-no-shrink | 180 | 102 | 0 | 0 | 78 | 1.0000 |
| C-banrye | C-gen-v2 | 180 | 95 | 7 | 16 | 62 | 0.0931 |
| C-banrye | C-seeded-v2 | 180 | 90 | 12 | 20 | 58 | 0.2153 |
| C-banrye | C-model | 180 | 97 | 5 | 19 | 59 | 0.0066 |
| C-banrye | C-guided | 180 | 97 | 5 | 16 | 62 | 0.0266 |
| C-banrye | C-guided-only | 180 | 93 | 9 | 18 | 60 | 0.1221 |
| C-banrye | C-model-only | 180 | 91 | 11 | 24 | 54 | 0.0410 |
| C-seeded-only | B-fastcheck | 180 | 87 | 9 | 25 | 59 | 0.0090 |
| C-seeded-only | B2-fc-model | 180 | 82 | 14 | 33 | 51 | 0.0079 |
| C-model-only | B2-fc-model | 180 | 115 | 0 | 0 | 65 | 1.0000 |
| C-model-only | C-seeded-only | 180 | 82 | 33 | 14 | 51 | 0.0079 |
| C-seeded-only | C-seeded-v2 | 180 | 84 | 12 | 26 | 58 | 0.0336 |
| C-guided-only | C-seeded-only | 180 | 85 | 26 | 11 | 58 | 0.0201 |
| C-guided-only | B-fastcheck | 180 | 89 | 22 | 23 | 46 | 1.0000 |
| C-guided | B-fastcheck | 180 | 93 | 20 | 19 | 48 | 1.0000 |

Pairs are not independent (13 defects × seeds share the generator and the suite); p-values are descriptive, uncorrected for multiple comparisons, and say nothing about defects outside this suite.
Structural relations (not findings): C runs A's targeted scenarios as its first trials, so C detects everything A detects; C-no-shrink detects exactly what C detects; C's seeded trials are the first (maxTrials − targeted) trials of C-seeded-only's stream. C-seeded-only vs B-fastcheck compares search policy without targeted scenarios. C-model-only vs B2-fc-model runs the same model commands through BANRYE (lazily sampled, same-rule shrinking, BANRYE replay) instead of fast-check's runner and shrinker; with the same seed the sampled command stream has so far matched fc.check's run for run (an observation about fast-check 4, not an API guarantee), so their detections are expected to coincide and the pair isolates shrinking and verdict reliability. C-model-only vs C-seeded-only compares the two BANRYE explorers.

## Verdict reliability (benchmark-side audit of every reported counterexample)

Each detected cell's reported (minimized) counterexample is re-run by the benchmark with the same harness and oracles for every comparator: twice on the defect in fresh sessions, its original (unshrunk) trace once, once on each control, and once per single-action deletion. Counts are over detected cells.

| comparator | detected | counterexample reported | deterministic replay | reproduces an expected rule | keeps original rule | only expected rules | clean on control | 1-minimal | has unexecuted tail | 1-minimal without the tail |
|---|---|---|---|---|---|---|---|---|---|---|
| A-targeted | 80 | 80 | 80 | 80 | 80 | 80 | 80 | 80 | 0 | 80 |
| B-fastcheck | 112 | 112 | 112 | 112 | 112 | 112 | 112 | 43 | 69 | 112 |
| B2-fc-model | 115 | 115 | 115 | 115 | 114 | 115 | 115 | 108 | 0 | 108 |
| C-banrye | 102 | 102 | 102 | 102 | 102 | 102 | 102 | 102 | 0 | 102 |
| C-no-retry | 114 | 114 | 114 | 114 | 114 | 114 | 114 | 114 | 0 | 114 |
| C-seeded-only | 96 | 96 | 96 | 96 | 96 | 96 | 96 | 96 | 0 | 96 |
| C-no-shrink | 102 | 102 | 102 | 102 | 102 | 102 | 102 | 61 | 0 | 61 |
| C-gen-v2 | 111 | 111 | 111 | 111 | 111 | 111 | 111 | 111 | 0 | 111 |
| C-seeded-v2 | 110 | 110 | 110 | 110 | 110 | 110 | 110 | 110 | 0 | 110 |
| C-model | 116 | 116 | 116 | 116 | 116 | 116 | 116 | 116 | 0 | 116 |
| C-guided | 113 | 113 | 113 | 113 | 113 | 113 | 113 | 113 | 0 | 113 |
| C-guided-only | 111 | 111 | 111 | 111 | 111 | 111 | 111 | 111 | 0 | 111 |
| C-model-only | 115 | 115 | 115 | 115 | 115 | 115 | 115 | 115 | 0 | 115 |

"keeps original rule" = the counterexample still violates a rule that its own original (unshrunk) trace violates on replay (no rule switch during shrinking). "has unexecuted tail" = the counterexample contains actions after the step where the trial stopped, which never run; "1-minimal without the tail" applies the trivial truncation first, so shrinkers are not penalised for it. "1-minimal" = deleting any single action no longer violates the counterexample's expected rules; it is not global minimality. A counterexample that violates a rule on a control, or replays non-deterministically, is a validity problem.

## Reading these results

- A comparator that misses a defect within these bounds has not shown the defect absent; a detection shows one concrete, replayable violation.
- C-no-shrink has the same detections as C by construction (shrinking happens after detection); it is included for minimized length and time.
- Targeted scenarios were written from the specification before the M2 defects existed, but by the same author who later wrote the defects (see suite provenance). Differences driven by A's scenarios carry that bias.
- Wall-clock times depend on the machine and load; trial counts are deterministic.
