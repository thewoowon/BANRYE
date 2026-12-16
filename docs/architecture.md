# BANRYE architecture (M1)

```
cli ──► application ──► core contracts
          │   ├─ specification (spec pack schema, loader)      — data only
          │   ├─ planner (budget)                               — bounded, validated
          │   ├─ strategies (targeted plan, seeded generation, shrinker)
          │   ├─ harness (trial lifecycle) ──► TargetAdapter ──► SUT (fixtures/*)
          │   ├─ oracle (registry, approval authority, evaluation)
          │   └─ evidence (schemas, exclusive writes, integrity, summary)
          ├─ domains/<d> (contract, oracles, scenarios, generators)   — no SUT imports
          └─ targets/registry (static fixture allowlist)               — only SUT composition point
```

## Verify flow
1. Validate spec (schema, duplicate IDs, domain/contract version, oracle IDs, oracle params) and budget.
2. Resolve rule authority: only `approved` rules with an approval record are bound to trusted oracles.
3. Resolve the target from the static allowlist (`fixture:<name>[:<variant>]`); anything else is rejected.
4. Plan: targeted scenarios first (bounded by `maxTrials`, `maxSteps`), then seeded sequences.
5. For each trial: new session → fresh-state guard (initial projection must equal the expected projection
   of the engine-owned initial fixture) → per action: observe → execute → observe, validate the projection
   and result against strict schemas, check no drift between steps, evaluate every approved rule.
   Stop the trial at the first violating step or abnormal condition (recorded as inconclusive).
6. For each violated rule (first occurrence): shrink with same-rule acceptance, then replay the minimized
   trace in a fresh session.
7. Aggregate per-rule counts (overall and by strategy), decide execution status and exit code, persist.

## Extension seams (not implemented, by design)
- New domain: add `src/domains/<d>` implementing `DomainPack`; register in `application/domains.ts`.
- Explorers (ADR-0012, ADR-0017): `sequence` (default), `model`, `guided` (coverage-guided; optional domain hooks `coverageFeatures` / `neighbourActions`, never used to judge).
- Real targets (M3, ADR-0015): `src/runner` — approved `container:` targets run as a two-container pod (target without network + trusted adapter shim) driven over JSON Lines; only `src/runner/{docker,protocol}.ts` may spawn processes.
- MCP / agent hooks / CI quality gates: call `runVerification`/`replayFinding` or the CLI `--json` output;
  exit codes and artifact schemas are the stable contract.
- LLM assistance (M4): may propose draft rules/scenarios only; approval and verdicts stay outside the model.
