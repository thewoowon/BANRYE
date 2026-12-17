# BANRYE architecture (M1)

```
cli ──► application ──► core contracts
 │  (ui: src/ui/server.ts, local HTTP on 127.0.0.1, reached only from cli — ADR-0026)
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
- Model assistance (M4, ADR-0020): `src/assist` (pure: provider contract, prompt, answer validation) is
  reached only from `application/propose.ts`, `application/spec-review.ts` and the CLI. A model proposes
  draft rules that bind existing oracles; approval (`spec approve`, content-bound `ruleHash`) and verdicts
  stay outside it. `resolveRuleAuthority` refuses approved rules whose content changed after approval.
- Rule-to-operation evidence (M4, ADR-0025): `verify-report.ts` counts each rule's checks by action kind and
  records the targeted scenarios that exercised it; container targets declare `operations` (from the manifest), and
  `history` joins the two.
- Benchmark model cost (M4, ADR-0024): `benchmark/model-cost.ts` (pure) computes a comparator's model cost from
  the proposal records a scenario pack names; `application/benchmark.ts` reads them without importing the
  model-assistance code.
- Explanations (M4, ADR-0023): `application/explain.ts` reads a finding through `application/finding-file.ts`
  (shared with replay) and checks a model's claims against the recorded trace (`assist/explanations.ts`).
- Scenario packs (M4, ADR-0022): `specification/scenario-pack.ts` validates extra targeted scenarios (data)
  that `verify --scenarios` plans after the domain's own; models may propose them (`assist/scenarios.ts`).
- Verification memory (M4, ADR-0021): `application/history.ts` reads run directories and decides, at read
  time, whether each run and each rule's evidence is still current. Read-only; no index or database.
