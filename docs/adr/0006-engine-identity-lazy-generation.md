# ADR-0006 — Engine code identity, schema v2, lazy seeded generation, budget-limited status

- Status: accepted · Date: 2026-12-10 · Supersedes parts of ADR-0002/0003/0004

## Context
M1 technical debt: (1) evidence recorded only the engine *version*, so an engine change without a
version bump could pass replay compatibility checks; (2) seeded sequences were generated eagerly
(up to 10,000 × 200 actions before the first trial). While comparing test timings against the
baseline under machine load, a third defect surfaced: a run whose time budget expired before the
first trial was labelled `blocked` instead of `partial`.

## Decision
1. **Engine code identity.** `engine.codeHash` = canonical hash over (relative path, SHA-256) of every
   module of the *executing* engine (`dist/src/**/*.js` for the built CLI, `src/**/*.ts` under tests),
   computed once per process; `engine.codeRoot` records which. Fixtures are excluded (target content hash).
   Replay adds the compatibility check `engine.codeHash`; a mismatch or a missing recorded hash blocks
   exact replay. Consequence: evidence from the CLI and from the TypeScript test runtime are not
   interchangeable for exact replay — intentionally, because different code is executing.
2. **Schema v2.** `banrye.manifest/v2`, `banrye.finding/v2`, `banrye.replay/v2` (report stays v1). v1
   evidence is refused with an explicit message ("run verify again"); it is never reinterpreted.
3. **Lazy seeded generation.** Batches of 64 trials via `fc.sample(seq, { seed, path: String(start), numRuns })`.
   Proven identical to the M1 eager stream by golden hashes computed from the baseline commit (6608358)
   in a separate worktree, including counts spanning several batches. Measured: 1,000 sequences
   ≈ 92 ms; eager 10,000 ≈ 1.5 s before the first trial (now only one batch is materialized).
4. **Status classification.** `blocked` only when a prerequisite is missing: no authoritative rules, no
   executable plan, or sessions attempted and none fresh. Time exhaustion or abort — even before any
   trial — is `partial`. Exit code unchanged (2).

## Alternatives
Hashing `src/` always (misrepresents a stale `dist/`); hashing `git HEAD` (needs a clean tree and a
subprocess); per-trial `path` sampling (O(n²) RNG jumps).
