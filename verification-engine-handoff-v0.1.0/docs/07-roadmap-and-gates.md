# Implementation roadmap & gates

Version: 0.1.0 · Original handoff section numbers retained.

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
