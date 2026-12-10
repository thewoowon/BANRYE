# Independent Verification Engine — Claude Code Handoff

- Version: 0.1.0 / Implementation mandate
- Date: 2026-12-09 (KST)
- Working name: `verifier` (temporary; not a cleared brand)
- Initial target: stateful business software; first external validation candidate: Pointo
- Product ambition: AI-native independent software assurance, Korea-first
- Status: approved direction only; no existing source tree, customer demand or benchmark performance has been verified in this handoff.

## 0. Claude Code에게 전달하는 작업 지시

너는 단순한 코드 작성자가 아니라 본 제품의 초기 구현을 책임지는 엔지니어다. 이 문서를 제품의 기술적 기준선으로 삼아라. 목표는 범용 테스트 도구, LLM wrapper, 테스트 생성기를 만드는 것이 아니다. **업무 명세 위반을 능동적으로 탐색하고, 재현 가능한 증거로 판정하는 독립 검증 엔진**을 만드는 것이다.

우선 작업 디렉터리와 기존 코드/패키지 관리 방식을 읽기 전용으로 조사하라. 빈 저장소라면 아래의 기준 아키텍처로 초기화하라. 기존 저장소가 있다면 사용자 소스와 설정을 임의로 덮어쓰지 말고 충돌 사항을 기록하라. Pointo 저장소가 실제로 제공되지 않았다면 합성 rewards fixture를 사용하라. Pointo의 기술 스택, 데이터 모델, API를 추정해 실제 시스템이라고 표현하지 마라.

첫 번째 실행에서 **Milestone M0와 M1의 작동하는 수직 슬라이스**를 목표로 하라. 계획만 작성하고 종료하지 말되, 실행 환경 또는 접근 권한이 없으면 해당 게이트를 실패/차단 상태로 기록하라. 후속 기능을 위한 빈 클래스, 더미 결과, 가짜 성공 표시를 양산하지 마라. 기존 사용자 변경을 되돌리거나 프로덕션에 배포하지 마라. 사용자의 명시적 승인 없이 외부 API 비용을 발생시키거나 원격 코드 전송을 하지 마라.

작업이 끝나면 실제 실행 명령, 테스트 결과, 재현 가능한 반례, 알려진 한계, 다음 마일스톤을 보고하라. 실패한 테스트를 지우거나 기대값을 약화시켜 통과시키지 마라. 테스트에서 검증하는 제품 코드와 판정 기준은 독립적으로 유지하라.

## 1. Product thesis and competitive positioning

AI 코딩 에이전트는 구현 속도를 높인다. 그러나 구현 에이전트가 생성한 테스트의 성공만으로 업무 규칙 충족을 입증할 수 없다. 우리는 검증 목표·실행·판정·증거를 별도 관리하는 제품을 만든다.

- 장기 국내 경쟁사: 슈어소프트테크. 코드·모델·시스템 검증, 기업용 증적, 시험 서비스 역량을 연구한다. 당장 기능안전 인증/공인시험 영역에 진입하지 않는다.
- 직접 제품 비교: TestSprite, Claude Code/Codex에 전문 지침을 적용한 검증 워크플로, 기존 property/model-based testing 도구.
- 기술 참조: Antithesis, fast-check, StrykerJS. 독립 엔진이나 기존 방법의 발명을 주장하지 않는다.
- 초기 전장: QA 전담 인력이 부족한 개발팀의 주문·적립·재고·정산 등 stateful backend. 구매 의사는 미검증 가설이다.
- 경쟁 우위 가설: 동일한 검증 예산에서 더 많은 실제 결함을 찾고, 더 작은 반례로 재현하며, 변경 후 어떤 증거가 무효화되는지 추적한다.

MVP의 성공 기준은 테스트 개수나 코드 생성량이 아니다. 고정된 명세 위반에 대한 정확한 판정과 재현성이다. 검증 엔진의 초기 구현에는 LLM 호출이 필요하지 않아야 한다. LLM이 없으면 검증할 수 없는 구조는 금지한다.

## 2. Vocabulary and formal model

- Testing: 선택된 입력/실행에서 관찰한 결과를 판정 기준과 비교한다.
- Verification: 명시한 명세 충족 여부를 평가한다. 유한 탐색은 일반적으로 전체 상태의 증명이 아니다.
- Validation: 명세 또는 시스템이 실제 사용자의 의도를 만족하는지 평가한다.
- Assurance: 한정된 범위, 가정, 증거에 기초한 신뢰 판단을 지원한다. 인증이나 결함 부재 보증이 아니다.
- Harness: SUT(System Under Test)의 초기화, 실행, 격리, 관찰, 종료를 담당한다.
- Oracle: 기대되는 결과/상태/관계를 독립적인 규칙으로 판정한다.
- Counterexample: 승인된 명세를 위반한 것으로 관찰된 입력, 초기 상태, 행위열, 관찰 결과의 조합.

상태 전이 모델 M = (S, S0, A, delta), 업무 불변식 P: S -> Bool을 사용한다. 초기 목표는 Reach(M) 전체의 P 성립 증명이 아니라 제한된 탐색에서 ¬P(s)를 만족하는 도달 상태를 발견하는 것이다. 시간/횟수/길이/자원 예산을 명시하고, 미탐지를 안전으로 해석하지 않는다.

명세가 틀리거나 불완전할 수 있으므로 승인 여부 및 적용 범위를 별도 보관한다. 코드로부터 추론한 규칙을 해당 코드의 정답으로 자동 확정하지 않는다.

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

## 6. Contracts and data semantics

Use validated types and schemaVersion. The following are conceptual TypeScript shapes, not complete code or a commitment to a specific serialization library. Implement, test and document exact interfaces.

```ts
type Approval = 'draft' | 'approved' | 'rejected';
type Rule = {
  id: string;
  version: string;
  title: string;
  approval: Approval;
  source: { kind: 'human' | 'document' | 'inferred'; ref: string };
  oracleId: string;              // trusted registry key, never arbitrary eval
  params: Record<string, unknown>;
  assumptions: string[];
};
type Action = { kind: string; input: Record<string, unknown> };
type Observation = {
  action: Action;
  before: unknown;
  result: unknown;
  after: unknown;
};
type OracleVerdict =
  | { kind: 'satisfied_on_trace' }
  | { kind: 'violated'; expected: unknown; actual: unknown; message: string }
  | { kind: 'not_applicable'; reason: string }
  | { kind: 'inconclusive'; reason: string };
interface TargetSession {
  observe(): Promise<unknown>;
  execute(action: Action): Promise<unknown>;
  close(): Promise<void>;
}
interface TargetAdapter {
  createSession(initial: unknown, signal: AbortSignal): Promise<TargetSession>;
}
type Budget = {
  seed: number; maxTrials: number; maxSteps: number;
  maxDurationMs: number; maxShrinkAttempts: number;
};
```

Do not trust arbitrary unknown payloads. Validate per action, observation and spec parameter schema at the relevant boundary. Use AbortSignal throughout where supported; in-process cooperative cancellation is not hard isolation. Planner must stop launching new trials after limit, and the isolated runner later must enforce hard deadlines.

A run has `completed` / `partial` / `blocked` / `error` execution status, independently of rule status:

- `violation_observed`: approved oracle reported violation with recorded evidence.
- `no_violation_observed`: applicable checks executed, no violation observed under recorded bounds; never synonymous with verified-safe.
- `not_exercised`: no applicable check actually executed.
- `inconclusive`: invalid observation, unsupported action, incomplete required evidence, or failed environment prevents a conclusion.
- `unapproved`: rule not authorized for acceptance decisions.

A finding includes replay state `not_attempted` / `reproduced` / `not_reproduced` / `blocked`. Preserve the original violation evidence even if later replay fails; clearly distinguish observation from confirmed reproducible defect. Rule coverage reports denominator and number actually exercised; do not merge into a fabricated health score. Evidence with changed inputs/spec/target/runtime must be considered stale or a new run; do not overwrite history.

## 7. First specification pack: synthetic loyalty rewards

This is a synthetic, manually specified system. It is NOT the Pointo source or its actual requirements. The pack is approved for the fixture by its explicit test contract only; real business approval is separate. Use integer points, safe bounded values, and deterministic ID generation. A minimal fixture uses two stores and two accounts per store; keep operations bounded for shrinkability.

Operations: `earn`, `redeem`, `cancelEarn` (if supported), `query`; model rejected actions explicitly. A request key has store/account/operation scope; define same-key same-payload replay and same-key different-payload conflict. Define reward lifecycle independently of balance and transaction journal. Do not invent a cancellation policy for real Pointo.

| ID | Approved synthetic rule | Required evidence |
|---|---|---|
| INV-001 | balance = opening balance + signed committed ledger entries | before/after balance, committed ledger |
| INV-002 | same scoped idempotency key + identical payload creates at most one committed effect | 2+ executions, ledger IDs and state |
| INV-003 | same scoped key + different payload must reject without state mutation | inputs, rejection, state diff |
| INV-004 | a reward token can be consumed at most once | token state and committed redemption history |
| INV-005 | insufficient points cannot create a debit or negative balance | rejected request and observed state |
| INV-006 | cross-store access cannot mutate another store's account | both stores' observations |
| INV-007 | an earning transaction may be cancelled at most once; reject if reversal would overdraw (synthetic policy) | source transaction, reversals, balance |
| INV-008 | rejected operation leaves domain state unchanged (exclude incidental logs/counters explicitly) | canonical before/after projection |

Implement a small reference state machine separately from the SUT; do not import SUT transition logic into oracle/model. Avoid duplicating production control flow. Use explicit state projections, ledger conservation checks, and hand-calculated example traces as independent oracles. Use a fresh state for each trial and each shrinking attempt. Any skipped precondition is not an exercised rule.

M1 only needs INV-001, INV-002, INV-004, INV-005, INV-008 plus four semantic defects and a correct fixture. M2 expands the remaining rules. Concurrency is NOT part of M1; do not report parallel double-spend coverage from sequential tests.

## 8. Counterexample search strategy

First implement a transparent fixed strategy, then improve it with measured evidence.

1. Deterministic targeted boundary scenarios (zero, exact balance, above balance, duplicate keys/rewards, invalid identifiers). Ensure a minimal budget cannot be consumed entirely by random exploration.
2. Seeded stateful action sequences using fast-check. Weight duplicate/retry, interleaved users and boundary actions; include invalid operations so rejection paths are exercised. Record generator/version/config, seed, path, replayPath when available.
3. Evaluate independently approved predicates after every applicable action. Preserve raw result and canonical state projection; stop on a violation or continue according to explicit policy.
4. Shrink the failing sequence while retaining the same rule violation; use fast-check's supported shrinking and/or explicit bounded deletion. Never switch the target finding silently. Store original and minimized traces, trial budget, shrink attempts and outcome.
5. Replay minimized trace in a fresh session. Mark reproducibility separately. A nonreproduced failure is not automatically a false positive.

Later adaptive research: prioritize under-exercised rules, historically failing state transitions, rare operation combinations, and changed requirements. Compare against fixed targeted + seeded baseline with the same budget. Do not call an unmeasured heuristic intelligent or proprietary breakthrough.

Concurrency roadmap: controlled schedule for in-process instrumented async code; real external DB/HTTP races use repeated stress trials and recorded barrier/request timing. fast-check scheduler controls only instrumented scheduling, not arbitrary OS/DB timing. Record reproducibility limitations. For fault injection add explicit failpoints with expected atomic rollback/retry semantics, not real production outages.

## 9. Evidence protocol and CLI UX

Each run writes an immutable-by-convention artifact directory, uniquely identified; artifact integrity hashes are not signatures or tamper-proof audit storage. Minimum:

- `manifest.json`: schemaVersion, run ID, engine version, target revision/content hash, dirty state, spec hash/version, adapter/strategy version, runtime/dependency lock hash where available, budget, seed, execution status, timestamps, environment allowlist (no secrets).
- `report.json`: rule-level verdict, applicability/exercised counts, findings, expected/actual, unmet rules, termination reason, timing and errors.
- `findings/<id>.json`: rule ID/version, initial fixture snapshot, ordered actions, sanitized observations, original/minimized trace, reproduction metadata and replay result.
- optional `summary.md`: human-readable report with scope and limitations; not a certification.

Hash canonical JSON or documented canonical serialization, not arbitrary pretty-print order. Replay should accept exact explicit action sequences, independently of generator-version compatibility. On mismatched target/spec/runtime, reject exact replay or label comparative rerun and create new evidence. Persist errors and timeouts; never convert them into success. No customer PII or raw env vars in logs.

Proposed CLI commands (implement exact help and docs; syntax can change via recorded ADR):

```
pnpm verifier inspect --target fixture:rewards
pnpm verifier verify --target fixture:rewards --spec fixtures/rewards/spec.json --seed 42 --trials 100 --steps 20 --timeout-ms 30000
pnpm verifier verify --target fixture:rewards:duplicate-credit --spec fixtures/rewards/spec.json --seed 42
pnpm verifier replay --finding .verifier/runs/<id>/findings/<finding-id>.json
pnpm verifier benchmark --suite public --seed 42
```

`inspect` reads metadata only. Do not offer arbitrary repository execution in M1. CLI output is concise, Korean or English report rendering later; machine output `--json` must not mix progress logs with JSON. Suggested stable exit codes: 0 completed without observed violations (explicitly scoped); 1 observed approved-rule violation; 2 partial/inconclusive or blocked; 3 config/internal error. Define precedence for mixed results (config/internal error > partial/blocked > violation > clean completion, and always include findings). Benchmark command has its own documented exit semantics; intentionally buggy variants are not infrastructure failures.

## 10. Execution security (non-negotiable)

M0/M1 execute only repository-owned, reviewed synthetic fixture code in process. This is NOT a security sandbox. No arbitrary user repository import, dynamic generated-code evaluation, shell commands derived from LLM outputs, or real service network access.

M3 before real SUT execution: explicit user target approval and isolated disposable workspace. Use non-root container/VM where available, read-only source mount or disposable copy, isolated writable scratch/output, no host Docker socket, no privileged container, no production credentials, no home-directory or SSH mounts, no implicit environment inheritance, default-deny outbound network, explicit isolated service network only when necessary. Enforce process/resource/time limits, filesystem restrictions, output bounds and cleanup. Build/dependency install is also untrusted execution; require approval and controlled sources/cache. Refuse execution when isolation prerequisites cannot be enforced. Container isolation reduces risk; it does not certify hostile code as safe.

Real Pointo: only synthetic/test data and isolated project copy/test database. Verify environment configuration, endpoint allowlist and reset behavior before running. Never point destructive or load-generating tests at production, even if a URL is technically reachable. Do not commit secrets, logs containing sensitive data, or original customer fixtures. Model providers later require explicit allowlist, disclosure, opt-in and context minimization. Local-first does not automatically mean air-gapped.

## 11. Benchmark: prove the hypothesis, not the demo

### Data

- Correct reference fixture(s) and separate defective variants. Start with four hand-seeded semantic defects in M1: duplicate credit, repeat reward consumption (fund sufficient), insufficient-balance debit, rejected-operation mutation. M2 targets at least 12 across ledger mismatch, tenant isolation, conflicting idempotency payload, cancellation, boundary, state transition defects. Add externally sourced/independently authored defects when feasible. Avoid trivial always-crash mutants as primary evidence.
- Public development suite vs held-out suite. Held-out variants and labels must not be available to tested agents/engine developers during tuning; owner or independent evaluator controls them. If no independent party yet, mark current evaluation exploratory, not blind. Do not put hidden bug labels in visible file paths/prompts. Deduplicate equivalent and unreachable mutants with documented exclusions. Do not treat synthetic mutants as proven real-world defects.
- For each variant record expected violated rule(s), reachability example, and validity. Correct variants have independently reviewed spec and example checks.

### Comparators

A. Deterministic targeted cases only.
B. fast-check alone, equivalent spec/model and budget (strong non-LLM baseline).
C. Own engine with combined strategies; ablate targeting/shrinking/planning separately as applicable.
D. Claude Code/Codex with standard instructions; E. same agent + strong verification prompt and same allowed tools. Optional competing products only where real trials are available and comparable.

Comparisons use identical accessible spec, target interface, initial state, scenario bounds and environment. Separate white-box from black-box tracks. Give agent baselines same model/version, tool access, wall-clock/token/cost budget and multiple independent repetitions when comparing agent-assisted systems. Record actual cost and time; deterministic no-LLM core reports zero model tokens, not zero compute cost. Do not assert equal token budgets when comparing non-LLM vs LLM; compare matched wall-time and report cost separately. Freeze versions/config before holdout. Agent trials are future work until actual access/budget approval; never fabricate results.

### Metrics

Primary: unique confirmed defects detected / eligible known defects; per-variant and per-rule detection, with counts and uncertainty. Separately: clean variants incorrectly flagged / clean variants evaluated; precision of adjudicated findings; inconclusive and timeout counts; false negatives over eligible defects. Record duplicate findings separately. Replay success = reproduced / attempted replays; also record unattempted and blocked. Rule exercise rate = approved applicable rules exercised / approved applicable rules in target scope. Report how applicability was decided. Time to first defect, trials, steps, wall-clock, cost, original/minimized length, reproducibility across repeated seeds. Report raw data and distributions; no fake precision from tiny samples.

Mutation score for standard mutants: killed / eligible valid non-equivalent mutants; report surviving, invalid, timeout and excluded counts explicitly and define timeout policy. Do not conflate semantic seeded defect detection with Stryker's mutation score.

Initial product gate hypothesis (not a measured claim): held-out defect detection at least 15 percentage points higher than strongest comparable baseline OR similar detection with at least 30% lower wall time/cost on matched scope; no material clean-variant regression; reproducibility at least 95% on sufficient attempted deterministic replays. Report confidence intervals or raw n for small suites; do not declare superiority based on 4 variants. If gate fails, inspect planner/search/assumptions and revise or pivot. A tiny smoke-test gate below is for implementation correctness, not market competitiveness.

## 12. Milestones and acceptance gates

### M0 — foundation
- Inspect repository, create ADR/README, lock toolchain, strict types and package scripts.
- Implement schema and rule registry plus explicit budget validation. Unit tests: invalid input, unknown oracle, draft rule excluded, duplicate IDs, negative/excessive budget, malformed observation.
- Gate: install/build/typecheck/unit tests run successfully (or report actual blocker); no external model account needed.

### M1 — first end-to-end proof (first Claude Code task)
- Implement trusted fixture adapter, independent oracle, scenario + seeded stateful exploration, artifact reporting, replay and CLI.
- Correct fixture: applicable checks exercised, zero observed approved-rule violations for fixed smoke seeds. Faulty fixtures: each of the four specific semantic mutants detected by at least one independently specified targeted trace; seeded search evaluation separately reported.
- End-to-end demo: `verify` reports duplicate-credit finding, expected/actual ledger effect, minimal trace (ideally two calls; if not minimized, report actual), and fresh replay reproduces it. Correct fixture does not get flagged.
- Test fresh-state reset, deterministic seed/explicit replay, invalid spec, no applicable rule, budget exhaustion/partial, oracle error and report integrity. Ensure no misleading 'all passed' for non-exercised rules. Test CLI exit codes.
- Gate: build/typecheck/test and real CLI commands executed; output artifacts exist; replay verified; known limitations visible. Do not mark M1 complete if any mandatory gate fails.

### M2 — technical advantage
- Expand rules/variants, model reference and search heuristics. Add shrinking diagnostics, baseline benchmark runner, paired multi-seed analysis, own-engine ablations.
- Add standard mutation tool adapter only after core works. Ensure it cannot run untrusted project code until M3 controls are in place; repository-owned fixture only beforehand.
- Gate: actual public comparison report; held-out protocol documented; no unsupported superiority claims.

### M3 — real project integration
- Implement approved isolated runner, typed HTTP/local target adapter, test data seeding/reset, target inspection, real Pointo specification workshop and user approval. No live data. Add concurrency/atomicity checks with proper observability.
- Gate: security negative tests (blocked egress, denied secret mounts, timeout, cleanup), fixture adapter still works, at least one real test-environment trace reproducible or explicit nonreproducibility reported.

### M4 — AI augmentation and verification memory
- Optional model provider proposes structured rules/strategies and explanations, never final verdicts; strict schema validation, provenance, review workflow, prompt injection handling (repository docs treated as untrusted data), explicit data egress and budget approval. Validate with a mock provider and separately with real models when authorized.
- Append-only evidence, version dependencies, stale-evidence invalidation on target/spec/adapter change; graph representation only when useful. Introduce requirement-to-code/API/test/evidence mapping incrementally.
- Gate: same deterministic verification works without LLM; approved rules cannot be edited by model output; baseline comparisons include model costs.

### M5 — product surface and business validation
- Thin local desktop UI over core commands: select approved target/spec, see plan/scope, run/cancel, view reproducible evidence, export report, compare history. Korean UX and reports. No fake health score or certifications.
- Trial with independent external test projects and potential paid PoC customers. Collect evidence of real defect discoveries, onboarding/support effort, and willingness to pay.
- Java/Spring, eGov, Oracle/Tibero, offline deployment and enterprise management only after observed customer need. No blanket legacy compatibility claims.

## 13. Engineering cadence and decision discipline

Move in small shippable vertical slices. Every change must close a loop: requirement -> implementation -> test -> executable evidence -> known limitation. One demonstrable capability at a time. No premature services, dashboards or broad feature checklists. Track scope in a simple backlog; each entry has hypothesis, acceptance test and owner decision. Pin and document runtime, tool versions, inputs and random seed. Any discovered critical flaw becomes a regression test. Self-verification is mandatory: validate schemas, oracle behavior with deliberately wrong observations, adapter lifecycle, replay and benchmark integrity; never let product's own output serve as the sole proof of its correctness.

## 14. First-turn completion report format

1. Repository state and selected stack/ADR; decisions and assumptions.
2. Files added/changed and short architecture explanation.
3. Commands actually run and exit statuses; exact test counts if known.
4. Example real report + actual replay result and artifact paths.
5. M0/M1 gate table: met / unmet / blocked, with evidence.
6. Security limitations, unverified assumptions and any deviations.
7. Next highest-value step; do not implement future milestones merely to inflate completeness.

Do not report a test as passed unless actually run. If tools or installation are unavailable, state exactly what was not executed. Do not claim customer readiness or superiority from synthetic smoke tests.

## 15. Reference material (review before relevant implementation)

- Suresofttech Code Verification: https://www.suresofttech.com/product/code_verification.php
- Suresofttech company scope: https://www.suresofttech.com/company/company.php
- Suresofttech corrected H1 2026 disclosure (2026-10-07 mirror): https://samara.kr/disclosure/20261007000029
- fast-check model based testing: https://fast-check.dev/docs/advanced/model-based-testing/ (page may describe preview release; use installed stable API)
- fast-check advanced / race conditions: https://fast-check.dev/docs/advanced
- StrykerJS introduction: https://stryker-mutator.io/docs/stryker-js/introduction/
- Docker rootless security: https://docs.docker.com/engine/security/rootless/
- TestSprite: https://www.testsprite.com/
- Antithesis: https://antithesis.com/

## Final mandate

We do not build an AI that declares software healthy. We build an independent engine that searches for counterexamples to explicit claims about software behavior, preserves the evidence, and states what remains unknown. First make one small claim verifiable end to end, then make verification faster, deeper and more useful. Start M0 and M1 now.
