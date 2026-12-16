# BANRYE benchmark bench-20261216T090558174Z-7ac98d5e

> **held-out, sealed, non-independent author, re-run #1 (post-hoc).** Defects by "Claude subagent #3 (fresh context, same model family as the engine author)", declared NOT independent of the engine author (I read only the eight files listed in materialsRead inside an isolated workspace, wrote these defects and hand-traced witnesses from them, and ran no code (no engine, compiler or tests) before handing the submission over for sealing.). Seal sha256:9db4939b5acda45cfa48307d13d5ad5c4be7cd287b708a27a696235e4860fcc0 and engine freeze sha256:8322b3e8d7eb582772998177521e4cffac74c7826bdb20db992bff3db03509af verified before execution, so the engine was not tuned on these defects; but shared assumptions between author and engine may inflate detection. Not evidence of superiority or of blind generalization. The defects were written separately from the engine but not by an independent party; the specification, oracles, scenarios and generators are the engine author's. Defects are synthetic and in-process; results describe this suite and these bounds only, and "not detected" is never "no defect".

## Setup

- suite: rewards-heldout-llm-pilot3-20261216@1.0.0 (sha256:2989870e09c4e19fe09aa2ec7ecf6cc2ef0913430cba6dacbb4203448f543d7f)
- spec: rewards-synthetic@0.2.0 (sha256:06155b251db8dafaf3cca93bb0a859f5e476322df5f6c89a1d7f85f2b4350b97)
- engine: banrye 0.1.0 (sha256:8322b3e8d7eb582772998177521e4cffac74c7826bdb20db992bff3db03509af)
- seeds: 10 (1, 2, 3, 4, 5, 6, 7, 8, 9, 10)
- budget per cell: 1000 trials, ≤20 steps, 600000 ms, 200 shrink attempts
- started 2026-12-16T09:05:58.174Z, duration 155.3 s; exit code 0

| comparator | description |
|---|---|
| B-fastcheck | fast-check alone: fc.check over fc.array(action), same oracles/budget/seed, fc shrinking |
| C-seeded-only | ablation: C without targeted scenarios |
| C-guided-only | ablation: C-guided without targeted scenarios (guided explorer alone) |

Not run: D (LLM agent with tools) and E (LLM agent + BANRYE) — blocked: no model access or budget approval in scope.

## Suite validity

9/9 witnesses valid (violate the primary rule, only expected rules, nothing on the control).

No false positives on the control and no violations of undeclared rules in any cell.

## Detection (defect × seed cells)

| comparator | detected cells | rate | 95% CI (Wilson) | defects detected (any seed) | defects detected (all seeds) | control FP cells | median trials to detection | median ms to detection | median minimized length | replay reproduced |
|---|---|---|---|---|---|---|---|---|---|---|
| B-fastcheck | 77/90 | 85.6% | 76.8%–91.4% | 9/9 | 6/9 | 0/10 | 33.0 | 14 | 3.0 | 77/77 |
| C-seeded-only | 81/90 | 90.0% | 82.1%–94.6% | 9/9 | 7/9 | 0/10 | 41.0 | 17 | 2.0 | 81/81 |
| C-guided-only | 85/90 | 94.4% | 87.6%–97.6% | 9/9 | 6/9 | 0/10 | 46.0 | 23 | 2.0 | 85/85 |

CI note: cells of different defects are not identically distributed; the pooled interval is descriptive only. Per-defect intervals below are over seeds.

## Per defect (detected seeds / seeds)

| defect | B-fastcheck | C-seeded-only | C-guided-only |
|---|---|---|---|
| heldout-p3-earn-amount-cap | 8/10 | 10/10 | 9/10 |
| heldout-p3-cancel-global-earn-index | 10/10 | 10/10 | 10/10 |
| heldout-p3-cancel-request-lookup | 10/10 | 10/10 | 10/10 |
| heldout-p3-cancel-declined-retry | 1/10 | 3/10 | 7/10 |
| heldout-p3-redeem-conflict-release | 10/10 | 10/10 | 10/10 |
| heldout-p3-redeem-pending-reversals | 8/10 | 8/10 | 9/10 |
| heldout-p3-cancel-balance-rebuild | 10/10 | 10/10 | 10/10 |
| heldout-p3-cancel-entry-amount | 10/10 | 10/10 | 10/10 |
| heldout-p3-token-pool-recycle | 10/10 | 10/10 | 10/10 |

## Paired comparisons (same defect, same seed)

| reference | other | pairs | both | reference only | other only | neither | exact sign test p (two-sided) |
|---|---|---|---|---|---|---|---|
| C-seeded-only | B-fastcheck | 90 | 75 | 6 | 2 | 7 | 0.2891 |
| C-guided-only | C-seeded-only | 90 | 79 | 6 | 2 | 3 | 0.2891 |
| C-guided-only | B-fastcheck | 90 | 75 | 10 | 2 | 3 | 0.0386 |

Pairs are not independent (13 defects × seeds share the generator and the suite); p-values are descriptive, uncorrected for multiple comparisons, and say nothing about defects outside this suite.
Structural relations (not findings): C runs A's targeted scenarios as its first trials, so C detects everything A detects; C-no-shrink detects exactly what C detects; C's seeded trials are the first (maxTrials − targeted) trials of C-seeded-only's stream. C-seeded-only vs B-fastcheck compares search policy without targeted scenarios. C-model-only vs B2-fc-model runs the same model commands through BANRYE (lazily sampled, same-rule shrinking, BANRYE replay) instead of fast-check's runner and shrinker; with the same seed the sampled command stream has so far matched fc.check's run for run (an observation about fast-check 4, not an API guarantee), so their detections are expected to coincide and the pair isolates shrinking and verdict reliability. C-model-only vs C-seeded-only compares the two BANRYE explorers.

## Verdict reliability (benchmark-side audit of every reported counterexample)

Each detected cell's reported (minimized) counterexample is re-run by the benchmark with the same harness and oracles for every comparator: twice on the defect in fresh sessions, its original (unshrunk) trace once, once on each control, and once per single-action deletion. Counts are over detected cells.

| comparator | detected | counterexample reported | deterministic replay | reproduces an expected rule | keeps original rule | only expected rules | clean on control | 1-minimal | has unexecuted tail | 1-minimal without the tail |
|---|---|---|---|---|---|---|---|---|---|---|
| B-fastcheck | 77 | 77 | 77 | 77 | 77 | 77 | 77 | 29 | 48 | 77 |
| C-seeded-only | 81 | 81 | 81 | 81 | 81 | 81 | 81 | 81 | 0 | 81 |
| C-guided-only | 85 | 85 | 85 | 85 | 85 | 85 | 85 | 85 | 0 | 85 |

"keeps original rule" = the counterexample still violates a rule that its own original (unshrunk) trace violates on replay (no rule switch during shrinking). "has unexecuted tail" = the counterexample contains actions after the step where the trial stopped, which never run; "1-minimal without the tail" applies the trivial truncation first, so shrinkers are not penalised for it. "1-minimal" = deleting any single action no longer violates the counterexample's expected rules; it is not global minimality. A counterexample that violates a rule on a control, or replays non-deterministically, is a validity problem.

## Reading these results

- A comparator that misses a defect within these bounds has not shown the defect absent; a detection shows one concrete, replayable violation.
- C-no-shrink has the same detections as C by construction (shrinking happens after detection); it is included for minimized length and time.
- Targeted scenarios were written from the specification before the M2 defects existed, but by the same author who later wrote the defects (see suite provenance). Differences driven by A's scenarios carry that bias.
- Wall-clock times depend on the machine and load; trial counts are deterministic.
