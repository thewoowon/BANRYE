# BANRYE (바녜)

**Independent Software Verification Engine** — *Trust is earned, not assumed.*

BANRYE takes its name from 반례 (counterexample). It does not claim software is correct; it actively searches
for counterexamples to approved specifications, judges them with independent deterministic oracles, shrinks
them, replays them in fresh sessions and keeps structured, hash-checked evidence.

Current state: M0–M3 gates met (M3: one real system's code, run against a local emulator with synthetic data;
its details stay outside this public repository by owner decision); M4 gate items met with a
mock model provider only; a real (Anthropic) provider is built and tested without a key, real-model runs await the owner's credential and cost cap (ADR-0028); M5 slice 1 (local UI, Korean
reports) done, business validation not started. The engine verifies a *synthetic* loyalty-rewards domain (not
Pointo, not real business rules) and a generic points-ledger domain, and approved services over HTTP in any
language through an isolated container runner. See `STATUS.md` (Korean) for the gates, what can and cannot be
claimed, and what needs an owner decision; `IMPLEMENTATION_REPORT.md` for the evidence.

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

## Draft rules from documents (M4, ADR-0020)

A model can propose draft rules from policy documents. Proposals are validated (existing oracle, valid
parameters, verbatim quotes from the documents), adopted only as drafts, and judged only after a named
person approves them. Approvals are bound to the rule's content, so a later edit makes the rule unapproved.
With the mock provider (canned answers) no model is called and no data leaves the machine. The
`anthropic:<model>` provider (ADR-0028) sends the prompt and is billed; it refuses to send without a cost cap
above the worst case and a named egress approver.

```bash
pnpm banrye propose --spec examples/assist/base.spec.json --doc examples/assist/points-policy.md \
  --doc examples/assist/vendor-notes.md --provider mock:examples/assist/mock-answer.json
pnpm banrye proposal adopt --proposal .banrye/proposals/<id> --spec examples/assist/base.spec.json --out-spec /tmp/drafted.json
pnpm banrye spec approve --spec /tmp/drafted.json --rules PL-P01 --by "<your name>" --scope "<scope>" --out-spec /tmp/approved.json
```

A model can also propose scenarios (`propose --kind scenarios`): action sequences that `verify --scenarios <pack>`
runs as extra targeted trials. They carry no expectations, so the oracles still decide every verdict.

A model can also explain a finding (`explain`): its factual claims must cite recorded step values, which the
engine checks, and its causal hypotheses are shown as unverified. The oracle's verdict stays the authority.

`banrye history --spec <spec> --target <ref>` also shows, per rule, which operations and scenarios exercised it
(container targets show the HTTP route), from the recorded checks.

Benchmarks report model cost per comparator: `benchmark --scenarios <pack>` compares runs with and without a
model-proposed pack, and the pack's model calls and tokens appear next to the detection results.

Details: `docs/model-assistance.md`.

## Which evidence is still current (M4, ADR-0021)

```bash
pnpm banrye history                                         # runs: current / stale / unverifiable, and why
pnpm banrye history --spec fixtures/points-ledger/spec.json --target fixture:points-ledger:stale-balance
```

Evidence is never edited. `history` compares what each run recorded with the engine code, target and adapter
content, spec, domain contract and lockfile as they are now. With `--spec` and `--target` it shows, for every
rule, the latest evidence that still applies to that rule's current content.

## Local UI and Korean reports (M5, ADR-0026)

```bash
pnpm banrye ui                      # prints http://127.0.0.1:<port>/#token=…; open it in a browser
pnpm banrye report --run .banrye/runs/<run-id>            # Korean report (--lang en for English)
```

Select a target and spec, read the plan, then run or cancel. You can inspect and replay findings, export the
report, and compare runs. Everything stays on this machine, on 127.0.0.1 only. Reports carry no score or
certification.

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
src/ui/              local UI server (127.0.0.1, session token; ADR-0026); page in ui/
src/assist/          model assistance (pure): provider contract, prompt, answer validation (ADR-0020)
src/application/     verify / replay / inspect / propose / spec review use cases, exit policy, provenance
src/cli/             argument parsing and output
fixtures/rewards/    synthetic SUT, 4 seeded defect variants, adapter, independent reference model, spec
tests/               unit, contract, integration, architecture
docs/                architecture, ADRs, CLI, evidence format, safety and limitations
```

License: not decided (UNLICENSED). No public release.
