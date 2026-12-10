# Evidence format (v1)

```
.banrye/runs/<run-id>/
  manifest.json        banrye.manifest/v1 — provenance, budget, seed, generator, status, artifact hashes
  report.json          banrye.report/v1   — rule verdicts, counts by strategy, trials, findings index, errors
  findings/<id>.json   banrye.finding/v1  — rule, initial state, original + minimized traces, shrink log, replay
  summary.md           human-readable, informational only (not a certification)
.banrye/replays/<replay-id>/replay.json  banrye.replay/v1 — compatibility checks, integrity, result, steps
```

- Trace = explicit actions + per-step `{before, result, after, verdicts}` + violated verdict
  (`expected`, `actual`, `message`) + `observationsHash` (canonical hash of index/action/before/result/after).
- Rule counts: `satisfied`, `violated`, `inconclusive`, `notApplicable`; `exercisedChecks = satisfied + violated`.
- Hashing: see ADR-0004 and `src/core/canonical-json.ts`. Verify with `banrye audit --run <dir>`.
- Stale evidence: a replay with a different engine version, domain contract, target content hash, oracle or
  initial-state hash is refused (`blocked`); a new run must be created instead.
