# BANRYE (바녜)

**Independent Software Verification Engine** — *Trust is earned, not assumed.*

BANRYE takes its name from 반례 (counterexample). It does not claim software is correct; it actively searches
for counterexamples to approved specifications, judges them with independent deterministic oracles, shrinks
them, replays them in fresh sessions and keeps structured, hash-checked evidence.

Current milestone: **M3 in progress** (M0–M2 complete) — a *synthetic* loyalty-rewards domain (not Pointo,
not real business rules) with 8 approved rules, 13 seeded defects and an exploratory comparison benchmark,
plus an isolated container runner that verifies approved services over HTTP in any language. See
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
pnpm banrye verify --target fixture:rewards:double-cancel --spec fixtures/rewards/spec.json --explorer guided --trials 500
node scripts/self-mutation.mjs  # mutate the engine itself and check the suite kills each mutant
pnpm banrye benchmark --seeds 20 # exploratory comparison on the public defect suite (minutes)
```

`--explorer guided` (ADR-0017) is coverage-guided search: it keeps trials that reach behaviour not seen
before and mutates them using the observed state. The default explorer stays `sequence` until a fresh
held-out decides (criterion pre-registered in ADR-0017).

Exit codes and options: `docs/cli.md`. Evidence format: `docs/evidence-format.md`.

## Verifying a service (container targets, ADR-0015)

Any HTTP/JSON service that implements a domain contract can be verified, after its owner approves it.
Requires Docker. The base image must already be present locally, because builds never pull or use the network.

```bash
pnpm banrye inspect --target container:examples/rewards-http/banrye-target.json   # metadata only
pnpm banrye target approve --manifest examples/rewards-http/banrye-target.json --by "<your name>"
pnpm banrye verify --target container:examples/rewards-http/banrye-target.json --spec fixtures/rewards/spec.json
```

The service runs in a container that has:
- no network;
- a non-root user and a read-only root filesystem;
- no capabilities, mounts or environment;
- resource limits.

A trusted adapter shim shares only the service's loopback. Any change to the service or its manifest
requires a new approval. If isolation cannot be established, the run is refused. Writing a manifest:
`docs/target-protocol.md`. Limits: `docs/safety-and-limitations.md`.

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
src/targets/         static allowlist of fixtures + approved container targets (only composition point for SUTs)
src/runner/          isolated container runner: docker flags, approval, manifest, JSON Lines protocol
runner/shim/         trusted HTTP adapter shim (Python stdlib) run next to the target container
examples/            example container targets (rewards-http: correct + duplicate-credit)
src/application/     verify / replay / inspect use cases, exit policy, provenance
src/cli/             argument parsing and output
fixtures/rewards/    synthetic SUT, 4 seeded defect variants, adapter, independent reference model, spec
tests/               unit, contract, integration, architecture
docs/                architecture, ADRs, CLI, evidence format, safety and limitations
```

License: not decided (UNLICENSED). No public release.
