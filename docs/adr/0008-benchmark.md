# ADR-0008 — Benchmark subsystem: comparators, cells, validity, exit codes

- Status: accepted · Date: 2026-12-10

## Context
Handoff §12 M2 requires a benchmark runner (comparators A/B/C + ablations, paired multi-seed analysis) and a
public comparison report without unsupported superiority claims.

## Decision
1. **Placement.** Pure statistics and the suite schema in `src/benchmark/` (imports only core, node and zod;
   enforced by an architecture test). Orchestration and comparator B in `src/application/`, because they
   compose targets, verification and harness. CLI command `benchmark`.
2. **Reuse, not a second engine.** A, C and the ablations are `runVerification` with options. Two options were
   added: `seededOptions.retryWeight` (ablation) and `persist: false` (no per-cell run directory; 1,680 cells
   would otherwise write hundreds of MB). Non-persisted runs return `runDir: ''`; the CLI `verify` always
   persists.
3. **Comparator B** is fast-check used directly (`fc.check`, default array sizing, fc shrinking) with the same
   oracles via `runTrial`. The first failure (detection) and the shrunk counterexample are recorded
   separately; the counterexample is replayed once in a fresh session and a rule switch is reported.
4. **Seed-independent comparators** (A) run once per target and are reused for every seed with
   `reusedFromSeed` set, so paired analysis stays per seed without re-running deterministic work.
5. **Validity before results.** Witnesses are re-judged by the engine (primary rule, only expected rules,
   clean on the control). Control false positives and undeclared rules are validity problems.
6. **Exit codes.** 0 valid and completed; 1 validity problem; 2 some cell not completed; 3 config/internal.
   Missed detections never affect the exit code.
7. **Time to detection** is measured from progress events (wall clock, machine-dependent); trials to
   detection is deterministic and preferred for comparison. No per-trial timing was added to the report
   schema.

## Consequences
- Benchmark evidence is aggregate (`results.json`, hash-recorded in `manifest.json`); individual cells cannot be
  audited with `banrye audit`, but each detection carries its minimized trace.
- Self-mutation covers the benchmark (M29–M32).
