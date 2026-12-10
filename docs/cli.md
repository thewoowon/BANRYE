# BANRYE CLI

```
banrye inspect [--target <ref>] [--json]
banrye verify  --target <ref> --spec <path> [--seed N] [--trials N] [--steps N] [--timeout-ms N]
               [--shrink-attempts N] [--strategy all|targeted|seeded] [--stop-on-first-violation]
               [--out DIR] [--json]
banrye replay  --finding <path> [--trace minimized|original] [--timeout-ms N] [--out DIR] [--json]
banrye audit   --run <run-dir> [--json]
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

verify precedence: 3 > 2 (partial/blocked) > 1 > 2 (incomplete coverage) > 0. A partial run with a
violation exits 2 and still writes its findings. A violation exit code on a deliberately defective fixture
is the expected outcome, not a build failure.

## Targets (M1)
`fixture:rewards` (correct) and `fixture:rewards:{duplicate-credit,repeat-consumption,insufficient-debit,rejected-mutation}`.
Paths, URLs, packages and repositories are rejected before anything is created or executed.
