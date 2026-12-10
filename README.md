# BANRYE (바녜)

**Independent Software Verification Engine** — *Trust is earned, not assumed.*

BANRYE takes its name from 반례 (counterexample). It does not claim software is correct; it actively searches
for counterexamples to approved specifications, judges them with independent deterministic oracles, shrinks
them, replays them in fresh sessions and keeps structured, hash-checked evidence.

Current milestone: **M2** (on top of M0 + M1) — a *synthetic* loyalty-rewards fixture (not Pointo, not real
business rules) with 8 approved rules, 13 seeded defects and an exploratory comparison benchmark. See
`IMPLEMENTATION_REPORT.md` for gate status and evidence.

## Quick start

```bash
pnpm install --frozen-lockfile
pnpm check                      # typecheck + build + tests
pnpm banrye inspect             # list executable targets (repository-owned fixtures only)
pnpm banrye verify --target fixture:rewards --spec fixtures/rewards/spec.json --seed 42 --trials 100 --steps 20 --timeout-ms 30000
pnpm banrye verify --target fixture:rewards:duplicate-credit --spec fixtures/rewards/spec.json --seed 42
pnpm banrye replay --finding .banrye/runs/<run-id>/findings/F01-INV-002.json
pnpm banrye audit --run .banrye/runs/<run-id>
node scripts/self-mutation.mjs  # mutate the engine itself and check the suite kills each mutant
pnpm banrye benchmark --seeds 20 # exploratory comparison on the public defect suite (minutes)
```

Exit codes and options: `docs/cli.md`. Evidence format: `docs/evidence-format.md`.

## What a run means

- `violation_observed` — an approved rule's oracle reported a violation; a finding with original and
  minimized traces and a fresh-session replay result is written.
- `no_violation_observed` — the rule was exercised within the recorded bounds and nothing was observed.
  **This is not a proof of correctness.**
- `not_exercised`, `inconclusive`, `unapproved` and `partial`/`blocked` runs are always reported as such
  and never produce exit code 0.

## Layout

```
src/core/            contracts, error taxonomy, canonical JSON hashing (no dependencies)
src/specification/   spec pack schema + loader (data only, never executed)
src/oracle/          trusted oracle registry, approval authority, step evaluation
src/planner/         budget validation
src/harness/         trial lifecycle: fresh session, fresh-state guard, timeouts, validation
src/strategies/      seeded generation (fast-check), same-rule shrinker
src/evidence/        artifact schemas, exclusive atomic writes, integrity audit, summary
src/domains/         domain packs: observation contract, oracles, scenarios, generators
src/targets/         static allowlist of executable fixtures (only composition point for SUTs)
src/application/     verify / replay / inspect use cases, exit policy, provenance
src/cli/             argument parsing and output
fixtures/rewards/    synthetic SUT, 4 seeded defect variants, adapter, independent reference model, spec
tests/               unit, contract, integration, architecture
docs/                architecture, ADRs, CLI, evidence format, safety and limitations
```

License: not decided (UNLICENSED). No public release.
