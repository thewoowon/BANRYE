# M4 slice 6 evidence transcript (ADR-0025)

Generated: 2026-12-17T10:24:22Z by scripts/m4-rule-map-evidence.sh, in a fresh output root `.banrye/m4-rule-map-20261217T102422Z`. In-process fixtures declare no operations, so no routes appear; container targets add `(METHOD path)` after each action kind.

### `banrye verify --target fixture:rewards --spec fixtures/rewards/spec.json --out .banrye/m4-rule-map-20261217T102422Z`
```
[banrye] run run-20261217T102422240Z-a2fd80f6: target=fixture:rewards spec=rewards-synthetic@0.2.0 seed=42
BANRYE verify fixture:rewards — rewards-synthetic@0.2.0 (seed 42)
execution: completed (planned_trials_completed); outcome: no_violation_observed_in_scope
trials: 22 targeted + 78 seeded executed
  INV-001  no_violation_observed  checks=586 violations=0 inconclusive=0
  INV-002  no_violation_observed  checks=30 violations=0 inconclusive=0
  INV-003  no_violation_observed  checks=9 violations=0 inconclusive=0
  INV-004  no_violation_observed  checks=21 violations=0 inconclusive=0
  INV-005  no_violation_observed  checks=66 violations=0 inconclusive=0
  INV-006  no_violation_observed  checks=50 violations=0 inconclusive=0
  INV-007  no_violation_observed  checks=14 violations=0 inconclusive=0
  INV-008  no_violation_observed  checks=316 violations=0 inconclusive=0
artifacts: <root>/.banrye/m4-rule-map-20261217T102422Z/runs/run-20261217T102422240Z-a2fd80f6
note: no observed violation is not proof of absence of defects; see summary.md for scope.
```
exit status: **0** (expected 0)

### `banrye verify --target fixture:rewards:duplicate-credit --spec fixtures/rewards/spec.json --out .banrye/m4-rule-map-20261217T102422Z`
```
[banrye] run run-20261217T102422424Z-3f9f4cad: target=fixture:rewards:duplicate-credit spec=rewards-synthetic@0.2.0 seed=42
[banrye] T0001 (T01-earn-replay): violated INV-002
[banrye] T0010 (T10-idempotency-conflict): violated INV-003
[banrye] T0013 (T13-rejection-does-not-bind-key): violated INV-003
[banrye] T0024 (seeded#1): violated INV-002
[banrye] T0046 (seeded#23): violated INV-002
[banrye] T0052 (seeded#29): violated INV-002
[banrye] T0059 (seeded#36): violated INV-002
[banrye] T0067 (seeded#44): violated INV-002
[banrye] T0068 (seeded#45): violated INV-002
[banrye] T0069 (seeded#46): violated INV-002
[banrye] T0075 (seeded#52): violated INV-002
[banrye] T0084 (seeded#61): violated INV-003
[banrye] T0093 (seeded#70): violated INV-002
[banrye] T0095 (seeded#72): violated INV-002
[banrye] T0097 (seeded#74): violated INV-002
[banrye] T0100 (seeded#77): violated INV-002
[banrye] F01-INV-002: shrinking T0001 (2 steps)
[banrye] F01-INV-002: 2 -> 2 actions (locally_minimal), replay reproduced
[banrye] F02-INV-003: shrinking T0010 (2 steps)
[banrye] F02-INV-003: 2 -> 2 actions (locally_minimal), replay reproduced
BANRYE verify fixture:rewards:duplicate-credit — rewards-synthetic@0.2.0 (seed 42)
execution: completed (planned_trials_completed); outcome: violations_observed
trials: 22 targeted + 78 seeded executed
  INV-001  no_violation_observed  checks=518 violations=0 inconclusive=0
  INV-002  violation_observed     checks=21 violations=13 inconclusive=0
  INV-003  violation_observed     checks=5 violations=3 inconclusive=0
  INV-004  no_violation_observed  checks=17 violations=0 inconclusive=0
  INV-005  no_violation_observed  checks=59 violations=0 inconclusive=0
  INV-006  no_violation_observed  checks=44 violations=0 inconclusive=0
  INV-007  no_violation_observed  checks=12 violations=0 inconclusive=0
  INV-008  no_violation_observed  checks=282 violations=0 inconclusive=0
finding F01-INV-002: replay of earn (store=s1, account=a1, key=k1) created an additional committed effect; first committed at step 0
  trace 2 -> 2 actions (locally_minimal); replay: reproduced
finding F02-INV-003: earn with key k1 and a different payload was accepted (key bound at step 0)
  trace 2 -> 2 actions (locally_minimal); replay: reproduced
artifacts: <root>/.banrye/m4-rule-map-20261217T102422Z/runs/run-20261217T102422424Z-3f9f4cad
note: no observed violation is not proof of absence of defects; see summary.md for scope.
```
exit status: **1** (expected 1)

### `banrye history --out .banrye/m4-rule-map-20261217T102422Z --spec fixtures/rewards/spec.json --target fixture:rewards`
```
BANRYE history .banrye/m4-rule-map-20261217T102422Z: 2 run(s) — 2 current, 0 stale, 0 unverifiable
  run-20261217T102422424Z-3f9f4cad fixture:rewards:duplicate-credit rewards-synthetic@0.2.0 exit 1 current
  run-20261217T102422240Z-a2fd80f6 fixture:rewards rewards-synthetic@0.2.0 exit 0 current

evidence for rewards-synthetic@0.2.0 on fixture:rewards:
  INV-001  approved   current: no_violation_observed (586 checks) run-20261217T102422240Z-a2fd80f6
             via cancelEarn 135, earn 200, query 60, redeem 191
             scenarios: T01-earn-replay, T02-redeem-replay, T03-token-reuse-new-key, T04-token-reuse-other-account, T05-one-below-cost, T06-zero-balance, T07-exact-balance, T08-rejected-redeem-then-retry, … +14
  INV-002  approved   current: no_violation_observed (30 checks) run-20261217T102422240Z-a2fd80f6
             via cancelEarn 1, earn 20, redeem 9
             scenarios: T01-earn-replay, T02-redeem-replay, T17-cancel-replay-and-conflict
  INV-003  approved   current: no_violation_observed (9 checks) run-20261217T102422240Z-a2fd80f6
             via cancelEarn 1, earn 7, redeem 1
             scenarios: T10-idempotency-conflict, T12-conflict-redeem, T13-rejection-does-not-bind-key, T17-cancel-replay-and-conflict
  INV-004  approved   current: no_violation_observed (21 checks) run-20261217T102422240Z-a2fd80f6
             via redeem 21
             scenarios: T02-redeem-replay, T03-token-reuse-new-key, T04-token-reuse-other-account, T22-cancel-keeps-token-consumed
  INV-005  approved   current: no_violation_observed (66 checks) run-20261217T102422240Z-a2fd80f6
             via redeem 66
             scenarios: T05-one-below-cost, T06-zero-balance, T07-exact-balance, T08-rejected-redeem-then-retry, T12-conflict-redeem
  INV-006  approved   current: no_violation_observed (50 checks) run-20261217T102422240Z-a2fd80f6
             via cancelEarn 5, earn 18, query 3, redeem 24
             scenarios: T09-invalid-inputs, T14-cross-store-account, T15-cross-store-token, T21-cancel-unknown-earn
  INV-007  approved   current: no_violation_observed (14 checks) run-20261217T102422240Z-a2fd80f6
             via cancelEarn 14
             scenarios: T16-cancel-once, T17-cancel-replay-and-conflict, T18-cancel-would-overdraw, T19-cancel-exact-balance, T20-cancel-reverses-referenced-earn, T22-cancel-keeps-token-consumed
  INV-008  approved   current: no_violation_observed (316 checks) run-20261217T102422240Z-a2fd80f6
             via cancelEarn 125, earn 59, query 10, redeem 122
             scenarios: T03-token-reuse-new-key, T04-token-reuse-other-account, T05-one-below-cost, T06-zero-balance, T07-exact-balance, T08-rejected-redeem-then-retry, T09-invalid-inputs, T10-idempotency-conflict, … +10
approved rules with current evidence: 8 / 8
note: Current evidence is what the latest current run observed within its recorded bounds. no_violation_observed is not proof of absence of defects. Rule evidence ignores changes to other rules of the spec; it requires the same engine code, target content (including the adapter), domain contract, lockfile and rule content.
note: "via" lists the action kinds (and the target's operations) at the steps where the rule's oracle reached a verdict: which operations exercised the rule, not which code implements it.
```
exit status: **0** (expected 0)

### `banrye history --out .banrye/m4-rule-map-20261217T102422Z --spec fixtures/rewards/spec.json --target fixture:rewards:duplicate-credit`
```
BANRYE history .banrye/m4-rule-map-20261217T102422Z: 2 run(s) — 2 current, 0 stale, 0 unverifiable
  run-20261217T102422424Z-3f9f4cad fixture:rewards:duplicate-credit rewards-synthetic@0.2.0 exit 1 current
  run-20261217T102422240Z-a2fd80f6 fixture:rewards rewards-synthetic@0.2.0 exit 0 current

evidence for rewards-synthetic@0.2.0 on fixture:rewards:duplicate-credit:
  INV-001  approved   current: no_violation_observed (518 checks) run-20261217T102422424Z-3f9f4cad
             via cancelEarn 126, earn 175, query 54, redeem 163
             scenarios: T01-earn-replay, T02-redeem-replay, T03-token-reuse-new-key, T04-token-reuse-other-account, T05-one-below-cost, T06-zero-balance, T07-exact-balance, T08-rejected-redeem-then-retry, … +14
  INV-002  approved   current: violation_observed (21 checks) run-20261217T102422424Z-3f9f4cad F01-INV-002 replay reproduced
             via cancelEarn 1, earn 13, redeem 7
             scenarios: T01-earn-replay, T02-redeem-replay, T17-cancel-replay-and-conflict
  INV-003  approved   current: violation_observed (5 checks) run-20261217T102422424Z-3f9f4cad F02-INV-003 replay reproduced
             via cancelEarn 1, earn 3, redeem 1
             scenarios: T10-idempotency-conflict, T12-conflict-redeem, T13-rejection-does-not-bind-key, T17-cancel-replay-and-conflict
  INV-004  approved   current: no_violation_observed (17 checks) run-20261217T102422424Z-3f9f4cad
             via redeem 17
             scenarios: T02-redeem-replay, T03-token-reuse-new-key, T04-token-reuse-other-account, T22-cancel-keeps-token-consumed
  INV-005  approved   current: no_violation_observed (59 checks) run-20261217T102422424Z-3f9f4cad
             via redeem 59
             scenarios: T05-one-below-cost, T06-zero-balance, T07-exact-balance, T08-rejected-redeem-then-retry, T12-conflict-redeem
  INV-006  approved   current: no_violation_observed (44 checks) run-20261217T102422424Z-3f9f4cad
             via cancelEarn 4, earn 17, query 3, redeem 20
             scenarios: T09-invalid-inputs, T14-cross-store-account, T15-cross-store-token, T21-cancel-unknown-earn
  INV-007  approved   current: no_violation_observed (12 checks) run-20261217T102422424Z-3f9f4cad
             via cancelEarn 12
             scenarios: T16-cancel-once, T17-cancel-replay-and-conflict, T18-cancel-would-overdraw, T19-cancel-exact-balance, T20-cancel-reverses-referenced-earn, T22-cancel-keeps-token-consumed
  INV-008  approved   current: no_violation_observed (282 checks) run-20261217T102422424Z-3f9f4cad
             via cancelEarn 118, earn 49, query 10, redeem 105
             scenarios: T03-token-reuse-new-key, T04-token-reuse-other-account, T05-one-below-cost, T06-zero-balance, T07-exact-balance, T08-rejected-redeem-then-retry, T09-invalid-inputs, T12-conflict-redeem, … +9
approved rules with current evidence: 8 / 8; current violations: INV-002, INV-003
note: Current evidence is what the latest current run observed within its recorded bounds. no_violation_observed is not proof of absence of defects. Rule evidence ignores changes to other rules of the spec; it requires the same engine code, target content (including the adapter), domain contract, lockfile and rule content.
note: "via" lists the action kinds (and the target's operations) at the steps where the rule's oracle reached a verdict: which operations exercised the rule, not which code implements it.
```
exit status: **0** (expected 0)

