# BANRYE (바녜) — Claude Code project instructions

Trust is earned, not assumed. BANRYE is an independent software verification engine: it searches for
counterexamples (반례) to approved specifications, judges them with independent deterministic oracles,
preserves evidence and replays findings. It is not a coding agent, test generator or LLM wrapper.

This file merges `verification-engine-handoff-v0.1.0/CLAUDE.md` (preserved unmodified) with the BANRYE
project identity. The handoff's temporary name `verifier` is replaced by `banrye` everywhere (ADR-0001).

## Sources of truth
- Handoff baseline: `verification-engine-handoff-v0.1.0/` (README, START_HERE, docs/01–09, work/*). Do not edit it.
- Decisions: `docs/adr/`. Deviations from the handoff must be recorded there.
- Gates: `verification-engine-handoff-v0.1.0/work/ACCEPTANCE.md`; status in `IMPLEMENTATION_REPORT.md`.

## Non-negotiable principles
1. LLMs are replaceable reasoning resources, never the authority for a verdict. The core needs no model.
2. Implementation and verification responsibilities stay separate (oracles never import a SUT).
3. Every verdict rests on an approved rule, an independent oracle, or execution evidence.
4. "No counterexample found" is never reported as "no defect". Report bounds and coverage.
5. Verified vs unverified areas are explicit (`not_exercised`, `inconclusive`, `unapproved`, `partial`).
6. Findings are reproducible where possible (explicit action sequences, fresh-session replay).
7. BANRYE itself is a verification target (`scripts/self-mutation.mjs`, oracle tests with wrong observations).
8. No unnecessary coupling to a project, language, framework or LLM. Complexity only when proven necessary.

## Scope (current: M0 + M1)
- Execute only repository-owned synthetic fixtures (`fixture:*`) in process. This is not a sandbox.
- No unknown repositories, generated code execution, network, credentials, live Pointo or paid model calls.
- No M2+ features (benchmark runner, mutation adapter, MCP, hooks, CI gates, desktop) before M1 evidence review.
- Never weaken expectations, hide failures, or invent metrics. Failing tests get root-cause analysis.

## Engineering
- Node 22 LTS, pnpm 11, TypeScript strict (7.0.x), Vitest, fast-check, Zod. Versions pinned; lockfile committed.
- `pnpm check` = typecheck + build + test. `node scripts/self-mutation.mjs` = engine self-mutation campaign.
- Dependency direction: cli → application → core; strategies/harness/oracle/evidence/domains implement
  core contracts; only `src/targets/registry.ts` composes fixtures. Enforced by `tests/architecture`.
- Code and identifiers in English; user-facing progress and completion reports in Korean unless asked otherwise.
