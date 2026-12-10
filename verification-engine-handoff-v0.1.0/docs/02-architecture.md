# System architecture & provisional technology baseline

Version: 0.1.0 · Original handoff section numbers retained.

## 3. Architecture: stable boundaries, evolving implementation

```mermaid
flowchart TD
  A[Target project / fixture] --> D[Discovery: read-only metadata]
  D --> P[Verification Planner]
  S[Approved specification pack] --> P
  P --> C[Counterexample search]
  C --> H[Execution harness / adapter]
  H --> O[Deterministic oracle]
  S --> O
  O -->|observations and failures| C
  O --> E[Evidence and report]
  E --> R[Replay]
  E --> M[Verification memory / later]
  M -. future planning .-> P
  L[Optional LLM: proposals only] -.-> S
  L -.-> P
```

Dependency direction: CLI -> application/orchestration -> core contracts; adapters and strategies implement core contracts; fixture is not a dependency of general verification logic. No circular imports. Core may not import a model SDK, UI, Docker client, or concrete SUT.

| Module | v0.1 responsibility | Deferred capability |
|---|---|---|
| Discovery | identify target type/config/revision without executing it | AST/dependency/data-flow graphs |
| Specification | parse/version approved declarative invariant pack | LLM draft/extraction and approval UX |
| Planner | explicit bounded deterministic strategy selection | cost/risk feedback optimization |
| Search | seeded sequences, targeted scenarios, shrinking | adaptive state-space exploration |
| Harness | fresh synthetic fixture per trial, strict lifecycle | isolated real project/API execution |
| Oracle | named trusted predicate registry and structured verdict | richer relational/specification language |
| Evidence | local JSON reports and replay descriptors | durable graph and invalidation |
| Test quality | manually seeded semantic mutants | Stryker adapter and generalized mutation selection |
| Memory | append-only local run artifacts, no database required | impact graph, organization knowledge |

### Why a modular monolith

One process and one repository until there is measured need for multiple services. Avoid queues, vector DB, graph DB, agent framework, desktop app, cloud infrastructure and multi-language support in v0.1. A planner and a deterministic oracle are ordinary software, not necessarily AI agents. Use interfaces only at actual boundaries, not speculative plugin machinery.

## 4. Technology baseline (provisional ADR-001)

- Node.js supported LTS, TypeScript strict, pnpm; pin actual compatible stable versions and commit lockfile. Use existing repository conventions if compatible. Document Node runtime and package manager version. Do not install preview/beta releases without an explicit reason.
- Test: Vitest; search: fast-check (model-based/property-based, seed/path/replayPath as applicable; use installed version's docs, do not assume preview API).
- Schema: Zod or equivalent validated JSON schema; choose one. CLI: Node parseArgs or a small mature CLI library.
- Persistence: versioned JSON artifacts under `.verifier/runs/`, local only, atomic writes. Later SQLite when queries justify it.
- API adapter later: built-in fetch where suitable; isolated runner and controlled network are prerequisites for untrusted/real SUT execution.
- Mutation adapter later: StrykerJS, not a reimplementation of generic AST mutation.
- Desktop later: Tauri + React candidate; invoke the same CLI or typed local bridge. Never put verification business logic in frontend.
- License: not decided; inventory dependencies and their licenses. No public release or license commitment without owner approval.

Use dependencies only if needed. Verify actual versions locally; do not copy invented version numbers from this document.

## 5. Repository layout (target, not a demand to create all directories now)

```
verifier/
  package.json
  pnpm-lock.yaml
  tsconfig.json
  src/
    core/                 # domain types, invariants, evidence contracts
    specification/        # schema, loading, validation, registry
    planner/              # budgets, strategy selection
    strategies/           # scenario, property/model-based search
    harness/              # lifecycle and SUT adapter interface
    oracle/               # independent verdict evaluation
    evidence/             # serialize, hash, replay, report
    application/          # discover/verify/replay/benchmark use cases
    cli/                  # I/O, commands, exit codes
  fixtures/rewards/       # deliberately synthetic, correct reference SUT + mutants
    spec.json
    reference-model.ts
    adapter.ts
    variants/             # faulty implementations; evaluator-only for blind tests
  tests/                  # unit, contract, integration, regression
  benchmarks/             # runner, evaluation manifest, sealed held-out protocol
  docs/
    architecture.md
    adr/0001-baseline.md
    benchmark-protocol.md
    safety-and-limitations.md
  .verifier/              # gitignored artifacts; never commit real customer data
```

Split packages only when independently consumed or deployment boundaries require it. Include README, .gitignore, and a CI check for build/typecheck/test. If no CI permission, create configuration only, do not publish or trigger external actions without approval.
