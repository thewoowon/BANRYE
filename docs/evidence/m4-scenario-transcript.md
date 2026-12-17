# M4 slice 3 evidence transcript (ADR-0022)

Generated: 2026-12-17T09:06:52Z by scripts/m4-scenario-evidence.sh, in a fresh output root `.banrye/m4-scenario-20261217T090652Z`. Mock provider only: `examples/assist/mock-scenarios.json` was written by hand by an author who knew the held-out pilot #3 results; it shows the mechanism, not model skill.

### `banrye propose --kind scenarios --spec fixtures/rewards/spec.json --provider mock:examples/assist/mock-scenarios.json --out .banrye/m4-scenario-20261217T090652Z`
```
BANRYE propose proposal-20261217T090652117Z-eb2e3be3 — spec rewards-synthetic@0.2.0, 0 document(s)
provider: mock:examples/assist/mock-scenarios.json (mock-scenario-proposer, egress none); call completed
usage: 1809 in / 890 out (estimated); cost 0 USD
answer: parsed
model output below is untrusted; accepted means it passed validation, not that it is correct.
  accepted MS-declined-cancel-retry (5 actions, targets INV-007, INV-002) — Retry a cancellation that was declined for insufficient balance, after the balance has been replenished; the retry must be judged on the new state.
  accepted MS-cancel-twice-other-key (3 actions, targets INV-007) — Cancel the same earn twice with different request keys.
  REJECTED MS-bad-action
      actions.0: kind: Invalid discriminator value. Expected 'earn' | 'redeem' | 'query' | 'cancelEarn'
  REJECTED MS-unknown-rule
      targetsRules: INV-999 is not a rule of spec rewards-synthetic
  REJECTED T16-cancel-once
      id T16-cancel-once is already a scenario of the domain or the pack
model notes: Scenarios carry no expected results; oracles judge every step.
artifacts: <root>/.banrye/m4-scenario-20261217T090652Z/proposals/proposal-20261217T090652117Z-eb2e3be3
next (review first): banrye proposal adopt --proposal <root>/.banrye/m4-scenario-20261217T090652Z/proposals/proposal-20261217T090652117Z-eb2e3be3 --spec <spec> --out-scenarios <new pack> [--into <pack>]
```
exit status: **0** (expected 0)

### `banrye proposal adopt --proposal .banrye/m4-scenario-20261217T090652Z/proposals/proposal-20261217T090652117Z-eb2e3be3 --spec fixtures/rewards/spec.json --out-spec .banrye/m4-scenario-20261217T090652Z/wrong-kind.json`
```
error: proposal proposal-20261217T090652117Z-eb2e3be3 proposes scenarios, not rules
```
exit status: **3** (expected 3)

### `banrye proposal adopt --proposal .banrye/m4-scenario-20261217T090652Z/proposals/proposal-20261217T090652117Z-eb2e3be3 --spec fixtures/rewards/spec.json --out-scenarios .banrye/m4-scenario-20261217T090652Z/pack.json`
```
adopted 2 scenario(s) from proposal-20261217T090652117Z-eb2e3be3 into pack scenarios-proposal-20261217T090652117Z-eb2e3be3 (<root>/.banrye/m4-scenario-20261217T090652Z/pack.json); 0 existing scenario(s) kept
  scenario MS-declined-cancel-retry
  scenario MS-cancel-twice-other-key
  skipped MS-bad-action: rejected: actions.0: kind: Invalid discriminator value. Expected 'earn' | 'redeem' | 'query' | 'cancelEarn'
  skipped MS-unknown-rule: rejected: targetsRules: INV-999 is not a rule of spec rewards-synthetic
  skipped T16-cancel-once: rejected: id T16-cancel-once is already a scenario of the domain or the pack
scenarios are search input; run them with `banrye verify --scenarios <pack>`. Oracles judge every step.
```
exit status: **0** (expected 0)

### `banrye verify --target fixture:rewards:heldout-p3-cancel-declined-retry --spec fixtures/rewards/spec.json --seed 1 --out .banrye/m4-scenario-20261217T090652Z`
```
[banrye] run run-20261217T090652409Z-c39aa4f1: target=fixture:rewards:heldout-p3-cancel-declined-retry spec=rewards-synthetic@0.2.0 seed=1
BANRYE verify fixture:rewards:heldout-p3-cancel-declined-retry — rewards-synthetic@0.2.0 (seed 1)
execution: completed (planned_trials_completed); outcome: no_violation_observed_in_scope
trials: 22 targeted + 78 seeded executed
  INV-001  no_violation_observed  checks=535 violations=0 inconclusive=0
  INV-002  no_violation_observed  checks=33 violations=0 inconclusive=0
  INV-003  no_violation_observed  checks=19 violations=0 inconclusive=0
  INV-004  no_violation_observed  checks=20 violations=0 inconclusive=0
  INV-005  no_violation_observed  checks=59 violations=0 inconclusive=0
  INV-006  no_violation_observed  checks=34 violations=0 inconclusive=0
  INV-007  no_violation_observed  checks=20 violations=0 inconclusive=0
  INV-008  no_violation_observed  checks=265 violations=0 inconclusive=0
artifacts: <root>/.banrye/m4-scenario-20261217T090652Z/runs/run-20261217T090652409Z-c39aa4f1
note: no observed violation is not proof of absence of defects; see summary.md for scope.
```
exit status: **0** (expected 0)

### `banrye verify --target fixture:rewards:heldout-p3-cancel-declined-retry --spec fixtures/rewards/spec.json --seed 1 --scenarios .banrye/m4-scenario-20261217T090652Z/pack.json --out .banrye/m4-scenario-20261217T090652Z`
```
[banrye] run run-20261217T090652577Z-0f4d49d4: target=fixture:rewards:heldout-p3-cancel-declined-retry spec=rewards-synthetic@0.2.0 seed=1
[banrye] T0023 (MS-declined-cancel-retry): violated INV-007
[banrye] F01-INV-007: shrinking T0023 (5 steps)
[banrye] F01-INV-007: 5 -> 4 actions (locally_minimal), replay reproduced
BANRYE verify fixture:rewards:heldout-p3-cancel-declined-retry — rewards-synthetic@0.2.0 (seed 1)
execution: completed (planned_trials_completed); outcome: violations_observed
trials: 24 targeted + 76 seeded executed
  INV-001  no_violation_observed  checks=536 violations=0 inconclusive=0
  INV-002  no_violation_observed  checks=32 violations=0 inconclusive=0
  INV-003  no_violation_observed  checks=18 violations=0 inconclusive=0
  INV-004  no_violation_observed  checks=20 violations=0 inconclusive=0
  INV-005  no_violation_observed  checks=57 violations=0 inconclusive=0
  INV-006  no_violation_observed  checks=34 violations=0 inconclusive=0
  INV-007  violation_observed     checks=24 violations=1 inconclusive=0
  INV-008  no_violation_observed  checks=264 violations=0 inconclusive=0
finding F01-INV-007: cancellation of 100 with balance 0 was not rejected without effect (balance now 0)
  trace 5 -> 4 actions (locally_minimal); replay: reproduced
artifacts: <root>/.banrye/m4-scenario-20261217T090652Z/runs/run-20261217T090652577Z-0f4d49d4
note: no observed violation is not proof of absence of defects; see summary.md for scope.
```
exit status: **1** (expected 1)

### `banrye replay --finding .banrye/m4-scenario-20261217T090652Z/runs/run-20261217T090652577Z-0f4d49d4/findings/F01-INV-007.json --out .banrye/m4-scenario-20261217T090652Z`
```
BANRYE replay F01-INV-007 (run run-20261217T090652577Z-0f4d49d4), minimized trace
integrity: verified_against_manifest
  ok  engine.version
  ok  engine.codeHash
  ok  domain.contractVersion
  ok  target.contentHash
  ok  rule.oracleId
  ok  initialStateHash
result: reproduced — INV-007 violated again at step 3; observations identical
artifact: <root>/.banrye/m4-scenario-20261217T090652Z/replays/replay-20261217T090652775Z-826435b4/replay.json
```
exit status: **1** (expected 1)

### `banrye verify --target fixture:rewards --spec fixtures/rewards/spec.json --seed 1 --scenarios .banrye/m4-scenario-20261217T090652Z/pack.json --out .banrye/m4-scenario-20261217T090652Z`
```
[banrye] run run-20261217T090652859Z-a1112bff: target=fixture:rewards spec=rewards-synthetic@0.2.0 seed=1
BANRYE verify fixture:rewards — rewards-synthetic@0.2.0 (seed 1)
execution: completed (planned_trials_completed); outcome: no_violation_observed_in_scope
trials: 24 targeted + 76 seeded executed
  INV-001  no_violation_observed  checks=536 violations=0 inconclusive=0
  INV-002  no_violation_observed  checks=32 violations=0 inconclusive=0
  INV-003  no_violation_observed  checks=18 violations=0 inconclusive=0
  INV-004  no_violation_observed  checks=20 violations=0 inconclusive=0
  INV-005  no_violation_observed  checks=57 violations=0 inconclusive=0
  INV-006  no_violation_observed  checks=34 violations=0 inconclusive=0
  INV-007  no_violation_observed  checks=24 violations=0 inconclusive=0
  INV-008  no_violation_observed  checks=264 violations=0 inconclusive=0
artifacts: <root>/.banrye/m4-scenario-20261217T090652Z/runs/run-20261217T090652859Z-a1112bff
note: no observed violation is not proof of absence of defects; see summary.md for scope.
```
exit status: **0** (expected 0)

### manifest excerpt: `scenarioPack` of the run with the pack
```json
{
  "path": ".banrye/m4-scenario-20261217T090652Z/pack.json",
  "id": "scenarios-proposal-20261217T090652117Z-eb2e3be3",
  "hash": "sha256:2ebef6118cf0a3df324ba2b43ff04d0fd14d8e32c9597ccf741ecdcfd36c3294",
  "scenarios": 2
}
```
