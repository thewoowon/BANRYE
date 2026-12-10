# BANRYE CLI

```
banrye inspect [--target <ref>] [--json]
banrye verify  --target <ref> --spec <path> [--seed N] [--trials N] [--steps N] [--timeout-ms N]
               [--shrink-attempts N] [--strategy all|targeted|seeded] [--stop-on-first-violation]
               [--out DIR] [--json]
banrye replay  --finding <path> [--trace minimized|original] [--timeout-ms N] [--out DIR] [--json]
banrye audit   --run <run-dir> [--json]
banrye benchmark [--suite <path>] [--seeds N|a,b,c|a-b] [--comparators id,...]
                 [--trials N] [--steps N] [--timeout-ms N] [--shrink-attempts N] [--out DIR] [--json]
```

Run via `pnpm banrye …` (after `pnpm build`) or `node dist/src/cli/main.js …`.

| Option | Default | Limits (rejected, never clamped) |
|---|---|---|
| `--seed` | 42 | 0 … 2^31−1 |
| `--trials` | 100 | 1 … 10000 (targeted scenarios count first) |
| `--steps` | 20 | 1 … 200 |
| `--timeout-ms` | 30000 | 1 … 600000 (cooperative; in-process code cannot be preempted) |
| `--shrink-attempts` | 200 | 0 … 10000 per finding |

`--json` prints exactly one JSON document on stdout; progress lines go to stderr.

## Exit codes
| Command | 0 | 1 | 2 | 3 |
|---|---|---|---|---|
| verify | completed, all approved rules exercised, no violation observed (bounded) | approved-rule violation | partial/blocked, or incomplete coverage | config/internal error |
| replay | executed, not reproduced | reproduced | blocked (integrity/compatibility/inconclusive) | invalid finding |
| audit | integrity verified | problems found | — | invalid input |
| benchmark | all cells completed, suite valid | suite validity problem (invalid witness, control false positive, undeclared rule) | some cell not completed | config/internal error |

benchmark: missed detections are results, not failures, and never change the exit code. Budget options
apply per cell; `--seeds` defaults to 20 (seeds 1..20); comparators default to all of `A-targeted`,
`B-fastcheck`, `B2-fc-model`, `C-banrye`, `C-no-retry`, `C-seeded-only`, `C-no-shrink`. Output:
`<out>/benchmarks/<bench-id>/{manifest.json, results.json, report.md}`. Cell runs are executed with
`persist: false` (no per-cell run directory); every detected cell records its minimized trace in
`results.json`, so it can be re-run with `verify`-equivalent inputs. See `docs/benchmark-protocol.md`.

verify precedence: 3 > 2 (partial/blocked) > 1 > 2 (incomplete coverage) > 0. A partial run with a
violation exits 2 and still writes its findings. A violation exit code on a deliberately defective fixture
is the expected outcome, not a build failure.

## Targets
`fixture:rewards` (correct) and 13 seeded defects `fixture:rewards:<variant>` listed in
`benchmarks/suites/public.json` (4 from M1, 9 from M2); `banrye inspect` lists them.
Paths, URLs, packages and repositories are rejected before anything is created or executed.
