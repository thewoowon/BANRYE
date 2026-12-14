# BANRYE benchmark bench-20261214T073224076Z-218e5ced

> **held-out, sealed, non-independent author, first run.** Defects by "Claude subagent #2 (fresh context, same model family as the engine author)", declared NOT independent of the engine author (I read only the seven files listed in materialsRead (no engine source, scenarios, generators, oracles, public defects or benchmark results), derived every witness by hand-tracing the code, and executed no code of any kind, including the engine, before sealing.). Seal sha256:7f86d83a3faabbaf2af37227168034ff20ca6ba546253b607730a0f7b388645c and engine freeze sha256:157d588f455aaffdcef0d82aaf772ed38bf8343acc6d74211d3e4480c0fabfeb verified before execution, so the engine was not tuned on these defects; but shared assumptions between author and engine may inflate detection. Not evidence of superiority or of blind generalization. The defects were written separately from the engine but not by an independent party; the specification, oracles, scenarios and generators are the engine author's. Defects are synthetic and in-process; results describe this suite and these bounds only, and "not detected" is never "no defect".

## Setup

- suite: rewards-heldout-llm-pilot2-20261214@1.0.0 (sha256:0244cb41d72bbce15ad02b87c50cc10beb2c410f325b438ff8bc639f4e15ef13)
- spec: rewards-synthetic@0.2.0 (sha256:06155b251db8dafaf3cca93bb0a859f5e476322df5f6c89a1d7f85f2b4350b97)
- engine: banrye 0.1.0 (sha256:157d588f455aaffdcef0d82aaf772ed38bf8343acc6d74211d3e4480c0fabfeb)
- seeds: 20 (1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20)
- budget per cell: 100 trials, ≤20 steps, 30000 ms, 200 shrink attempts
- started 2026-12-14T07:32:24.076Z, duration 81.2 s; exit code 0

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

10/10 witnesses valid (violate the primary rule, only expected rules, nothing on the control).

No false positives on the control and no violations of undeclared rules in any cell.

## Detection (defect × seed cells)

| comparator | detected cells | rate | 95% CI (Wilson) | defects detected (any seed) | defects detected (all seeds) | control FP cells | median trials to detection | median ms to detection | median minimized length | replay reproduced |
|---|---|---|---|---|---|---|---|---|---|---|
| A-targeted | 40/200 | 20.0% | 15.0%–26.1% | 2/10 | 2/10 | 0/20 | 11.0 | 3 | 3.0 | 40/40 |
| B-fastcheck | 74/200 | 37.0% | 30.6%–43.9% | 10/10 | 0/10 | 0/20 | 30.0 | 11 | 3.0 | 74/74 |
| B2-fc-model | 65/200 | 32.5% | 26.4%–39.3% | 8/10 | 1/10 | 0/20 | 30.0 | 9 | 3.0 | 65/65 |
| C-banrye | 80/200 | 40.0% | 33.5%–46.9% | 9/10 | 2/10 | 0/20 | 20.5 | 6 | 3.0 | 80/80 |
| C-no-retry | 91/200 | 45.5% | 38.7%–52.4% | 8/10 | 2/10 | 0/20 | 25.0 | 6 | 3.0 | 91/91 |
| C-seeded-only | 67/200 | 33.5% | 27.3%–40.3% | 9/10 | 0/10 | 0/20 | 45.0 | 19 | 3.0 | 67/67 |
| C-no-shrink | 80/200 | 40.0% | 33.5%–46.9% | 9/10 | 2/10 | 0/20 | 20.5 | 6 | 3.0 | 80/80 |
| C-gen-v1 | 90/200 | 45.0% | 38.3%–51.9% | 10/10 | 2/10 | 0/20 | 28.5 | 9 | 3.0 | 90/90 |
| C-seeded-v1 | 75/200 | 37.5% | 31.1%–44.4% | 10/10 | 0/10 | 0/20 | 39.0 | 14 | 3.0 | 75/75 |
| C-model | 93/200 | 46.5% | 39.7%–53.4% | 9/10 | 2/10 | 0/20 | 27.0 | 7 | 3.0 | 93/93 |
| C-model-only | 65/200 | 32.5% | 26.4%–39.3% | 8/10 | 1/10 | 0/20 | 30.0 | 9 | 3.0 | 65/65 |

CI note: cells of different defects are not identically distributed; the pooled interval is descriptive only. Per-defect intervals below are over seeds.

## Per defect (detected seeds / seeds)

| defect | A-targeted | B-fastcheck | B2-fc-model | C-banrye | C-no-retry | C-seeded-only | C-no-shrink | C-gen-v1 | C-seeded-v1 | C-model | C-model-only |
|---|---|---|---|---|---|---|---|---|---|---|---|
| heldout-p2-redeem-balance-cache | 0/20 | 4/20 | 7/20 | 3/20 | 5/20 | 4/20 | 3/20 | 2/20 | 3/20 | 5/20 | 7/20 |
| heldout-p2-token-usage-per-account | 20/20 | 18/20 | 0/20 | 20/20 | 20/20 | 8/20 | 20/20 | 20/20 | 15/20 | 20/20 | 0/20 |
| heldout-p2-token-catalog-cache | 0/20 | 5/20 | 1/20 | 1/20 | 0/20 | 3/20 | 1/20 | 5/20 | 7/20 | 1/20 | 1/20 |
| heldout-p2-cancel-releases-earn-key | 0/20 | 4/20 | 18/20 | 13/20 | 11/20 | 15/20 | 13/20 | 11/20 | 11/20 | 18/20 | 18/20 |
| heldout-p2-idempotency-cache-limit | 0/20 | 1/20 | 0/20 | 0/20 | 0/20 | 0/20 | 0/20 | 1/20 | 1/20 | 0/20 | 0/20 |
| heldout-p2-cancel-partial-reversal | 0/20 | 5/20 | 8/20 | 6/20 | 10/20 | 7/20 | 6/20 | 5/20 | 5/20 | 7/20 | 8/20 |
| heldout-p2-cancel-failure-audit | 20/20 | 6/20 | 8/20 | 20/20 | 20/20 | 7/20 | 20/20 | 20/20 | 5/20 | 20/20 | 8/20 |
| heldout-p2-ledger-dedupe-consecutive | 0/20 | 7/20 | 1/20 | 3/20 | 7/20 | 5/20 | 3/20 | 4/20 | 5/20 | 1/20 | 1/20 |
| heldout-p2-redeem-dust-sweep | 0/20 | 5/20 | 2/20 | 5/20 | 4/20 | 6/20 | 5/20 | 3/20 | 4/20 | 2/20 | 2/20 |
| heldout-p2-entry-ids-per-store | 0/20 | 19/20 | 20/20 | 9/20 | 14/20 | 12/20 | 9/20 | 19/20 | 19/20 | 19/20 | 20/20 |

## Paired comparisons (same defect, same seed)

| reference | other | pairs | both | reference only | other only | neither | exact sign test p (two-sided) |
|---|---|---|---|---|---|---|---|
| C-banrye | A-targeted | 200 | 40 | 40 | 0 | 120 | 1.82e-12 |
| C-banrye | B-fastcheck | 200 | 42 | 38 | 32 | 88 | 0.5504 |
| C-banrye | B2-fc-model | 200 | 36 | 44 | 29 | 91 | 0.1006 |
| C-banrye | C-no-retry | 200 | 59 | 21 | 32 | 88 | 0.1690 |
| C-banrye | C-seeded-only | 200 | 55 | 25 | 12 | 108 | 0.0470 |
| C-banrye | C-no-shrink | 200 | 80 | 0 | 0 | 120 | 1.0000 |
| C-banrye | C-gen-v1 | 200 | 63 | 17 | 27 | 93 | 0.1742 |
| C-banrye | C-seeded-v1 | 200 | 43 | 37 | 32 | 88 | 0.6305 |
| C-banrye | C-model | 200 | 66 | 14 | 27 | 93 | 0.0596 |
| C-banrye | C-model-only | 200 | 36 | 44 | 29 | 91 | 0.1006 |
| C-seeded-only | B-fastcheck | 200 | 32 | 35 | 42 | 91 | 0.4944 |
| C-seeded-only | B2-fc-model | 200 | 37 | 30 | 28 | 105 | 0.8957 |
| C-model-only | B2-fc-model | 200 | 65 | 0 | 0 | 135 | 1.0000 |
| C-model-only | C-seeded-only | 200 | 37 | 28 | 30 | 105 | 0.8957 |
| C-seeded-only | C-seeded-v1 | 200 | 35 | 32 | 40 | 93 | 0.4096 |

Pairs are not independent (13 defects × seeds share the generator and the suite); p-values are descriptive, uncorrected for multiple comparisons, and say nothing about defects outside this suite.
Structural relations (not findings): C runs A's targeted scenarios as its first trials, so C detects everything A detects; C-no-shrink detects exactly what C detects; C's seeded trials are the first (maxTrials − targeted) trials of C-seeded-only's stream. C-seeded-only vs B-fastcheck compares search policy without targeted scenarios. C-model-only vs B2-fc-model runs the same model commands through BANRYE (lazily sampled, same-rule shrinking, BANRYE replay) instead of fast-check's runner and shrinker; with the same seed the sampled command stream has so far matched fc.check's run for run (an observation about fast-check 4, not an API guarantee), so their detections are expected to coincide and the pair isolates shrinking and verdict reliability. C-model-only vs C-seeded-only compares the two BANRYE explorers.

## Verdict reliability (benchmark-side audit of every reported counterexample)

Each detected cell's reported (minimized) counterexample is re-run by the benchmark with the same harness and oracles for every comparator: twice on the defect in fresh sessions, its original (unshrunk) trace once, once on each control, and once per single-action deletion. Counts are over detected cells.

| comparator | detected | counterexample reported | deterministic replay | reproduces an expected rule | keeps original rule | only expected rules | clean on control | 1-minimal | has unexecuted tail | 1-minimal without the tail |
|---|---|---|---|---|---|---|---|---|---|---|
| A-targeted | 40 | 40 | 40 | 40 | 40 | 40 | 40 | 40 | 0 | 40 |
| B-fastcheck | 74 | 74 | 74 | 74 | 73 | 74 | 74 | 30 | 44 | 74 |
| B2-fc-model | 65 | 65 | 65 | 65 | 64 | 65 | 65 | 65 | 0 | 65 |
| C-banrye | 80 | 80 | 80 | 80 | 80 | 80 | 80 | 80 | 0 | 80 |
| C-no-retry | 91 | 91 | 91 | 91 | 91 | 91 | 91 | 91 | 0 | 91 |
| C-seeded-only | 67 | 67 | 67 | 67 | 67 | 67 | 67 | 67 | 0 | 67 |
| C-no-shrink | 80 | 80 | 80 | 80 | 80 | 80 | 80 | 42 | 0 | 42 |
| C-gen-v1 | 90 | 90 | 90 | 90 | 90 | 90 | 90 | 90 | 0 | 90 |
| C-seeded-v1 | 75 | 75 | 75 | 75 | 75 | 75 | 75 | 75 | 0 | 75 |
| C-model | 93 | 93 | 93 | 93 | 93 | 93 | 93 | 93 | 0 | 93 |
| C-model-only | 65 | 65 | 65 | 65 | 65 | 65 | 65 | 65 | 0 | 65 |

"keeps original rule" = the counterexample still violates a rule that its own original (unshrunk) trace violates on replay (no rule switch during shrinking). "has unexecuted tail" = the counterexample contains actions after the step where the trial stopped, which never run; "1-minimal without the tail" applies the trivial truncation first, so shrinkers are not penalised for it. "1-minimal" = deleting any single action no longer violates the counterexample's expected rules; it is not global minimality. A counterexample that violates a rule on a control, or replays non-deterministically, is a validity problem.

## Reading these results

- A comparator that misses a defect within these bounds has not shown the defect absent; a detection shows one concrete, replayable violation.
- C-no-shrink has the same detections as C by construction (shrinking happens after detection); it is included for minimized length and time.
- Targeted scenarios were written from the specification before the M2 defects existed, but by the same author who later wrote the defects (see suite provenance). Differences driven by A's scenarios carry that bias.
- Wall-clock times depend on the machine and load; trial counts are deterministic.
