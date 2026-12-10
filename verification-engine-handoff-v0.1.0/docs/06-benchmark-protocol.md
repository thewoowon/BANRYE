# Benchmark protocol

Version: 0.1.0 · Original handoff section numbers retained.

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
