# Evidence format (v1)

```
.banrye/runs/<run-id>/
  manifest.json        banrye.manifest/v2 — provenance (engine version + executing code hash), budget, seed, generator, status, artifact hashes
  report.json          banrye.report/v1   — rule verdicts, counts by strategy, trials, findings index, errors
  findings/<id>.json   banrye.finding/v2  — rule, initial state, original + minimized traces, shrink log, replay
  summary.md           human-readable, informational only (not a certification)
.banrye/replays/<replay-id>/replay.json  banrye.replay/v2 — compatibility checks, integrity, result, steps
```

- Trace = explicit actions + per-step `{before, result, after, verdicts}` + violated verdict
  (`expected`, `actual`, `message`) + `observationsHash` (canonical hash of index/action/before/result/after).
- Rule counts: `satisfied`, `violated`, `inconclusive`, `notApplicable`; `exercisedChecks = satisfied + violated`.
- Hashing: see ADR-0004 and `src/core/canonical-json.ts`. Verify with `banrye audit --run <dir>`.
- Engine identity: `engine = { name, version, codeHash, codeRoot }` (ADR-0006). v1 evidence is refused.
- Stale evidence: a replay with a different engine version or engine code hash, domain contract, target content hash, oracle or
  initial-state hash is refused (`blocked`); a new run must be created instead.

## Benchmark artifacts (M2)
`<out>/benchmarks/<bench-id>/`:
- `manifest.json` — `banrye.benchmark/v1`: engine identity (version, codeHash, codeRoot), suite (path, id,
  version, canonical hash), spec (id, version, hash), domain contract, seeds, per-cell budget, comparator
  definitions, runtime, evaluation statement (exploratory/non-blind, D/E not run), exit code, and artifact
  hashes for `results.json` (canonical-json) and `report.md` (raw-bytes).
- `results.json` — `banrye.benchmark-results/v1`: witness checks, one cell per (target, comparator, seed)
  with detected/unexpected rules, trials and ms to detection, minimized trace and replay state, B's rule
  switch; aggregates (Wilson 95%) and paired comparisons (exact sign test); validity problems.
- `report.md` — human-readable report with the mandatory non-blind/exploratory caveat.
Cells are not persisted as run directories; `banrye audit` does not apply to them.
