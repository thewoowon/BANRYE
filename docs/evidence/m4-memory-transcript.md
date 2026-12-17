# M4 slice 2 evidence transcript (ADR-0021)

Generated: 2026-12-17T08:16:13Z by scripts/m4-memory-evidence.sh, in a fresh output root `.banrye/m4-memory-20261217T081613Z`.

### `banrye verify --target fixture:points-ledger --spec fixtures/points-ledger/spec.json --trials 60 --out .banrye/m4-memory-20261217T081613Z`
```
[banrye] run run-20261217T081613341Z-dd91e1ef: target=fixture:points-ledger spec=points-ledger-synthetic@0.2.0 seed=42
BANRYE verify fixture:points-ledger — points-ledger-synthetic@0.2.0 (seed 42)
execution: completed (planned_trials_completed); outcome: no_violation_observed_in_scope
trials: 17 targeted + 43 seeded executed
  PL-001   no_violation_observed  checks=306 violations=0 inconclusive=0
  PL-002   no_violation_observed  checks=129 violations=0 inconclusive=0
  PL-003   no_violation_observed  checks=306 violations=0 inconclusive=0
  PL-004   no_violation_observed  checks=109 violations=0 inconclusive=0
  PL-005   no_violation_observed  checks=125 violations=0 inconclusive=0
  PL-006   no_violation_observed  checks=306 violations=0 inconclusive=0
  PL-007   no_violation_observed  checks=306 violations=0 inconclusive=0
  PL-008   no_violation_observed  checks=129 violations=0 inconclusive=0
  PL-009   no_violation_observed  checks=52 violations=0 inconclusive=0
artifacts: <root>/.banrye/m4-memory-20261217T081613Z/runs/run-20261217T081613341Z-dd91e1ef
note: no observed violation is not proof of absence of defects; see summary.md for scope.
```
exit status: **0** (expected 0)

### `banrye verify --target fixture:points-ledger:stale-balance --spec fixtures/points-ledger/spec.json --trials 60 --out .banrye/m4-memory-20261217T081613Z`
```
[banrye] run run-20261217T081613528Z-78d777fe: target=fixture:points-ledger:stale-balance spec=points-ledger-synthetic@0.2.0 seed=42
[banrye] T0002 (P02): violated PL-003
[banrye] T0014 (P14): violated PL-003, PL-009
[banrye] F01-PL-003: shrinking T0002 (2 steps)
[banrye] F01-PL-003: 2 -> 2 actions (locally_minimal), replay reproduced
[banrye] F02-PL-009: shrinking T0014 (1 steps)
[banrye] F02-PL-009: 1 -> 1 actions (attempt_budget_exhausted), replay reproduced
BANRYE verify fixture:points-ledger:stale-balance — points-ledger-synthetic@0.2.0 (seed 42)
execution: completed (planned_trials_completed); outcome: violations_observed
trials: 17 targeted + 43 seeded executed
  PL-001   no_violation_observed  checks=306 violations=0 inconclusive=0
  PL-002   no_violation_observed  checks=130 violations=0 inconclusive=0
  PL-003   violation_observed     checks=306 violations=2 inconclusive=0
  PL-004   no_violation_observed  checks=109 violations=0 inconclusive=0
  PL-005   no_violation_observed  checks=124 violations=0 inconclusive=0
  PL-006   no_violation_observed  checks=306 violations=0 inconclusive=0
  PL-007   no_violation_observed  checks=306 violations=0 inconclusive=0
  PL-008   no_violation_observed  checks=130 violations=0 inconclusive=0
  PL-009   violation_observed     checks=52 violations=1 inconclusive=0
finding F01-PL-003: negative point balance
  trace 2 -> 2 actions (locally_minimal); replay: reproduced
finding F02-PL-009: no one-at-a-time order of the 2 concurrent operations explains the results and the state (expected shows the submitted order)
  trace 1 -> 1 actions (attempt_budget_exhausted); replay: reproduced
artifacts: <root>/.banrye/m4-memory-20261217T081613Z/runs/run-20261217T081613528Z-78d777fe
note: no observed violation is not proof of absence of defects; see summary.md for scope.
```
exit status: **1** (expected 1)

### `banrye replay --finding .banrye/m4-memory-20261217T081613Z/runs/run-20261217T081613528Z-78d777fe/findings/F01-PL-003.json --out .banrye/m4-memory-20261217T081613Z`
```
BANRYE replay F01-PL-003 (run run-20261217T081613528Z-78d777fe), minimized trace
integrity: verified_against_manifest
  ok  engine.version
  ok  engine.codeHash
  ok  domain.contractVersion
  ok  target.contentHash
  ok  rule.oracleId
  ok  initialStateHash
result: reproduced — PL-003 violated again at step 1; observations identical
artifact: <root>/.banrye/m4-memory-20261217T081613Z/replays/replay-20261217T081613769Z-338c2330/replay.json
```
exit status: **1** (expected 1)

### `banrye history --out .banrye/m4-memory-20261217T081613Z`
```
BANRYE history .banrye/m4-memory-20261217T081613Z: 2 run(s) — 2 current, 0 stale, 0 unverifiable
  run-20261217T081613528Z-78d777fe fixture:points-ledger:stale-balance points-ledger-synthetic@0.2.0 exit 1 current
  run-20261217T081613341Z-dd91e1ef fixture:points-ledger points-ledger-synthetic@0.2.0 exit 0 current
```
exit status: **0** (expected 0)

### `banrye history --out .banrye/m4-memory-20261217T081613Z --spec fixtures/points-ledger/spec.json --target fixture:points-ledger:stale-balance`
```
BANRYE history .banrye/m4-memory-20261217T081613Z: 2 run(s) — 2 current, 0 stale, 0 unverifiable
  run-20261217T081613528Z-78d777fe fixture:points-ledger:stale-balance points-ledger-synthetic@0.2.0 exit 1 current
  run-20261217T081613341Z-dd91e1ef fixture:points-ledger points-ledger-synthetic@0.2.0 exit 0 current

evidence for points-ledger-synthetic@0.2.0 on fixture:points-ledger:stale-balance:
  PL-001   approved   current: no_violation_observed (306 checks) run-20261217T081613528Z-78d777fe
  PL-002   approved   current: no_violation_observed (130 checks) run-20261217T081613528Z-78d777fe
  PL-003   approved   current: violation_observed (306 checks) run-20261217T081613528Z-78d777fe F01-PL-003 replay reproduced
  PL-004   approved   current: no_violation_observed (109 checks) run-20261217T081613528Z-78d777fe
  PL-005   approved   current: no_violation_observed (124 checks) run-20261217T081613528Z-78d777fe
  PL-006   approved   current: no_violation_observed (306 checks) run-20261217T081613528Z-78d777fe
  PL-007   approved   current: no_violation_observed (306 checks) run-20261217T081613528Z-78d777fe
  PL-008   approved   current: no_violation_observed (130 checks) run-20261217T081613528Z-78d777fe
  PL-009   approved   current: violation_observed (52 checks) run-20261217T081613528Z-78d777fe F02-PL-009 replay reproduced
approved rules with current evidence: 9 / 9; current violations: PL-003, PL-009
note: Current evidence is what the latest current run observed within its recorded bounds. no_violation_observed is not proof of absence of defects. Rule evidence ignores changes to other rules of the spec; it requires the same engine code, target content (including the adapter), domain contract, lockfile and rule content.
```
exit status: **0** (expected 0)

(`spec-pl008-limit5.json`: the same spec with PL-008's `limit` changed from 10 to 5)

### `banrye history --out .banrye/m4-memory-20261217T081613Z --spec .banrye/m4-memory-20261217T081613Z/spec-pl008-limit5.json --target fixture:points-ledger:stale-balance`
```
BANRYE history .banrye/m4-memory-20261217T081613Z: 2 run(s) — 2 current, 0 stale, 0 unverifiable
  run-20261217T081613528Z-78d777fe fixture:points-ledger:stale-balance points-ledger-synthetic@0.2.0 exit 1 current
  run-20261217T081613341Z-dd91e1ef fixture:points-ledger points-ledger-synthetic@0.2.0 exit 0 current

evidence for points-ledger-synthetic@0.2.0 on fixture:points-ledger:stale-balance:
  PL-001   approved   current: no_violation_observed (306 checks) run-20261217T081613528Z-78d777fe
  PL-002   approved   current: no_violation_observed (130 checks) run-20261217T081613528Z-78d777fe
  PL-003   approved   current: violation_observed (306 checks) run-20261217T081613528Z-78d777fe F01-PL-003 replay reproduced
  PL-004   approved   current: no_violation_observed (109 checks) run-20261217T081613528Z-78d777fe
  PL-005   approved   current: no_violation_observed (124 checks) run-20261217T081613528Z-78d777fe
  PL-006   approved   current: no_violation_observed (306 checks) run-20261217T081613528Z-78d777fe
  PL-007   approved   current: no_violation_observed (306 checks) run-20261217T081613528Z-78d777fe
  PL-008   approved   no current evidence; latest: no_violation_observed (130 checks) run-20261217T081613528Z-78d777fe — stale: rule content changed since the run
  PL-009   approved   current: violation_observed (52 checks) run-20261217T081613528Z-78d777fe F02-PL-009 replay reproduced
approved rules with current evidence: 8 / 9; current violations: PL-003, PL-009
note: Current evidence is what the latest current run observed within its recorded bounds. no_violation_observed is not proof of absence of defects. Rule evidence ignores changes to other rules of the spec; it requires the same engine code, target content (including the adapter), domain contract, lockfile and rule content.
```
exit status: **0** (expected 0)

### `banrye history --out .banrye/m4-memory-20261217T081613Z --spec fixtures/points-ledger/spec.json`
```
error: the rule evidence map needs both --spec <path> and --target <ref>
```
exit status: **3** (expected 3)

