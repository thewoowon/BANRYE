# M1 CLI evidence transcript

Generated: 2026-12-10T03:44:55Z by scripts/m1-evidence.sh

### `node --version`
```
v22.17.1
```
exit status: **0** (expected 0)

### `pnpm --version`
```
11.8.0
```
exit status: **0** (expected 0)

### `pnpm install --frozen-lockfile`
```
Already up to date
Done in 1.8s using pnpm v11.8.0
```
exit status: **0** (expected 0)

### `pnpm typecheck`
```
$ tsc -p tsconfig.json --noEmit
```
exit status: **0** (expected 0)

### `pnpm build`
```
$ tsc -p tsconfig.build.json
```
exit status: **0** (expected 0)

### `pnpm test`
```
$ vitest run

 RUN  v5.1.2 /Users/aepeul/dev/fde/banrye


 Test Files  18 passed (18)
      Tests  182 passed (182)
   Start at  12:45:07
   Duration  3.61s (tests 55%, import 34%, transform 11%, worker 1%)

```
exit status: **0** (expected 0)

### `pnpm -s banrye inspect --target fixture:rewards`
```
target:    fixture:rewards (Synthetic rewards service (reference-correct implementation of the synthetic policy).)
domain:    rewards@1 actions=[earn, redeem, query]
oracles:   rewards.idempotent-replay@1, rewards.ledger-conservation@1, rewards.no-overdraft@1, rewards.rejection-no-mutation@1, rewards.token-single-consumption@1
execution: in-process-trusted-fixture (metadata only; nothing was executed)
content:   sha256:f826a28820a6a642f26b617f2d359a292dd6636eba04f48717e5b99317a3dded
  fixtures/rewards/service.ts sha256:64c9d580ced793ea6a1c262990b412a6a4f2d6b1dff6f8c9526a99779296953d
  fixtures/rewards/adapter.ts sha256:a29524c1a9110fcb6d843f7bd0f8b8747b02c58e15fc29c5e7c6ce0b568580c0
variants:  fixture:rewards, fixture:rewards:duplicate-credit, fixture:rewards:repeat-consumption, fixture:rewards:insufficient-debit, fixture:rewards:rejected-mutation
```
exit status: **0** (expected 0)

### `pnpm -s banrye verify --target fixture:rewards --spec fixtures/rewards/spec.json --seed 42 --trials 100 --steps 20 --timeout-ms 30000`
```
[banrye] run run-20261210T034513213Z-921090dc: target=fixture:rewards spec=rewards-synthetic-m1@0.1.0 seed=42
BANRYE verify fixture:rewards — rewards-synthetic-m1@0.1.0 (seed 42)
execution: completed (planned_trials_completed); outcome: no_violation_observed_in_scope
trials: 11 targeted + 89 seeded executed
  INV-001  no_violation_observed  checks=592 violations=0 inconclusive=0
  INV-002  no_violation_observed  checks=53 violations=0 inconclusive=0
  INV-004  no_violation_observed  checks=29 violations=0 inconclusive=0
  INV-005  no_violation_observed  checks=92 violations=0 inconclusive=0
  INV-008  no_violation_observed  checks=250 violations=0 inconclusive=0
artifacts: /Users/aepeul/dev/fde/banrye/.banrye/runs/run-20261210T034513213Z-921090dc
note: no observed violation is not proof of absence of defects; see summary.md for scope.
```
exit status: **0** (expected 0)

### `pnpm -s banrye verify --target fixture:rewards --spec fixtures/rewards/spec.json --seed 1 --trials 100 --steps 20 --timeout-ms 30000`
```
[banrye] run run-20261210T034515329Z-341d8719: target=fixture:rewards spec=rewards-synthetic-m1@0.1.0 seed=1
BANRYE verify fixture:rewards — rewards-synthetic-m1@0.1.0 (seed 1)
execution: completed (planned_trials_completed); outcome: no_violation_observed_in_scope
trials: 11 targeted + 89 seeded executed
  INV-001  no_violation_observed  checks=550 violations=0 inconclusive=0
  INV-002  no_violation_observed  checks=44 violations=0 inconclusive=0
  INV-004  no_violation_observed  checks=31 violations=0 inconclusive=0
  INV-005  no_violation_observed  checks=88 violations=0 inconclusive=0
  INV-008  no_violation_observed  checks=229 violations=0 inconclusive=0
artifacts: /Users/aepeul/dev/fde/banrye/.banrye/runs/run-20261210T034515329Z-341d8719
note: no observed violation is not proof of absence of defects; see summary.md for scope.
```
exit status: **0** (expected 0)

### `pnpm -s banrye verify --target fixture:rewards --spec fixtures/rewards/spec.json --seed 1337 --trials 100 --steps 20 --timeout-ms 30000`
```
[banrye] run run-20261210T034517667Z-66b6b735: target=fixture:rewards spec=rewards-synthetic-m1@0.1.0 seed=1337
BANRYE verify fixture:rewards — rewards-synthetic-m1@0.1.0 (seed 1337)
execution: completed (planned_trials_completed); outcome: no_violation_observed_in_scope
trials: 11 targeted + 89 seeded executed
  INV-001  no_violation_observed  checks=611 violations=0 inconclusive=0
  INV-002  no_violation_observed  checks=53 violations=0 inconclusive=0
  INV-004  no_violation_observed  checks=38 violations=0 inconclusive=0
  INV-005  no_violation_observed  checks=105 violations=0 inconclusive=0
  INV-008  no_violation_observed  checks=272 violations=0 inconclusive=0
artifacts: /Users/aepeul/dev/fde/banrye/.banrye/runs/run-20261210T034517667Z-66b6b735
note: no observed violation is not proof of absence of defects; see summary.md for scope.
```
exit status: **0** (expected 0)

### `pnpm -s banrye verify --target fixture:rewards:duplicate-credit --spec fixtures/rewards/spec.json --seed 42`
```
[banrye] run run-20261210T034519443Z-81895b61: target=fixture:rewards:duplicate-credit spec=rewards-synthetic-m1@0.1.0 seed=42
[banrye] T0001 (T01-earn-replay): violated INV-002
[banrye] T0015 (seeded#3): violated INV-002
[banrye] T0018 (seeded#6): violated INV-002
[banrye] T0021 (seeded#9): violated INV-002
[banrye] T0023 (seeded#11): violated INV-002
[banrye] T0025 (seeded#13): violated INV-002
[banrye] T0026 (seeded#14): violated INV-002
[banrye] T0031 (seeded#19): violated INV-002
[banrye] T0037 (seeded#25): violated INV-002
[banrye] T0039 (seeded#27): violated INV-002
[banrye] T0044 (seeded#32): violated INV-002
[banrye] T0045 (seeded#33): violated INV-002
[banrye] T0056 (seeded#44): violated INV-002
[banrye] T0058 (seeded#46): violated INV-002
[banrye] T0059 (seeded#47): violated INV-002
[banrye] T0060 (seeded#48): violated INV-002
[banrye] T0061 (seeded#49): violated INV-002
[banrye] T0063 (seeded#51): violated INV-002
[banrye] T0066 (seeded#54): violated INV-002
[banrye] T0068 (seeded#56): violated INV-002
[banrye] T0076 (seeded#64): violated INV-002
[banrye] T0078 (seeded#66): violated INV-002
[banrye] T0080 (seeded#68): violated INV-002
[banrye] T0081 (seeded#69): violated INV-002
[banrye] T0085 (seeded#73): violated INV-002
[banrye] T0089 (seeded#77): violated INV-002
[banrye] T0090 (seeded#78): violated INV-002
[banrye] T0096 (seeded#84): violated INV-002
[banrye] T0097 (seeded#85): violated INV-002
[banrye] F01-INV-002: shrinking T0001 (2 steps)
[banrye] F01-INV-002: 2 -> 2 actions (locally_minimal), replay reproduced
BANRYE verify fixture:rewards:duplicate-credit — rewards-synthetic-m1@0.1.0 (seed 42)
execution: completed (planned_trials_completed); outcome: violations_observed
trials: 11 targeted + 89 seeded executed
  INV-001  no_violation_observed  checks=507 violations=0 inconclusive=0
  INV-002  violation_observed     checks=40 violations=29 inconclusive=0
  INV-004  no_violation_observed  checks=28 violations=0 inconclusive=0
  INV-005  no_violation_observed  checks=88 violations=0 inconclusive=0
  INV-008  no_violation_observed  checks=212 violations=0 inconclusive=0
finding F01-INV-002: replay of earn (store=s1, account=a1, key=k1) created an additional committed effect; first committed at step 0
  trace 2 -> 2 actions (locally_minimal); replay: reproduced
artifacts: /Users/aepeul/dev/fde/banrye/.banrye/runs/run-20261210T034519443Z-81895b61
note: no observed violation is not proof of absence of defects; see summary.md for scope.
```
exit status: **1** (expected 1)

### `pnpm -s banrye verify --target fixture:rewards:repeat-consumption --spec fixtures/rewards/spec.json --seed 42`
```
[banrye] run run-20261210T034521755Z-f65ae7de: target=fixture:rewards:repeat-consumption spec=rewards-synthetic-m1@0.1.0 seed=42
[banrye] T0003 (T03-token-reuse-new-key): violated INV-004
[banrye] T0004 (T04-token-reuse-other-account): violated INV-004
[banrye] T0064 (seeded#52): violated INV-004
[banrye] T0065 (seeded#53): violated INV-004
[banrye] F01-INV-004: shrinking T0003 (2 steps)
[banrye] F01-INV-004: 2 -> 2 actions (locally_minimal), replay reproduced
BANRYE verify fixture:rewards:repeat-consumption — rewards-synthetic-m1@0.1.0 (seed 42)
execution: completed (planned_trials_completed); outcome: violations_observed
trials: 11 targeted + 89 seeded executed
  INV-001  no_violation_observed  checks=582 violations=0 inconclusive=0
  INV-002  no_violation_observed  checks=53 violations=0 inconclusive=0
  INV-004  violation_observed     checks=24 violations=4 inconclusive=0
  INV-005  no_violation_observed  checks=89 violations=0 inconclusive=0
  INV-008  no_violation_observed  checks=237 violations=0 inconclusive=0
finding F01-INV-004: token s2/t4 has 2 committed redemptions in the ledger
  trace 2 -> 2 actions (locally_minimal); replay: reproduced
artifacts: /Users/aepeul/dev/fde/banrye/.banrye/runs/run-20261210T034521755Z-f65ae7de
note: no observed violation is not proof of absence of defects; see summary.md for scope.
```
exit status: **1** (expected 1)

### `pnpm -s banrye verify --target fixture:rewards:insufficient-debit --spec fixtures/rewards/spec.json --seed 42`
```
[banrye] run run-20261210T034524570Z-92b20724: target=fixture:rewards:insufficient-debit spec=rewards-synthetic-m1@0.1.0 seed=42
[banrye] T0005 (T05-one-below-cost): violated INV-005
[banrye] T0013 (seeded#1): violated INV-005
[banrye] T0023 (seeded#11): violated INV-005
[banrye] T0029 (seeded#17): violated INV-005
[banrye] T0038 (seeded#26): violated INV-005
[banrye] T0040 (seeded#28): violated INV-005
[banrye] T0045 (seeded#33): violated INV-005
[banrye] T0050 (seeded#38): violated INV-005
[banrye] T0073 (seeded#61): violated INV-005
[banrye] T0079 (seeded#67): violated INV-005
[banrye] T0090 (seeded#78): violated INV-005
[banrye] F01-INV-005: shrinking T0005 (1 steps)
[banrye] F01-INV-005: 1 -> 1 actions (locally_minimal), replay reproduced
BANRYE verify fixture:rewards:insufficient-debit — rewards-synthetic-m1@0.1.0 (seed 42)
execution: completed (planned_trials_completed); outcome: violations_observed
trials: 11 targeted + 89 seeded executed
  INV-001  no_violation_observed  checks=550 violations=0 inconclusive=0
  INV-002  no_violation_observed  checks=49 violations=0 inconclusive=0
  INV-004  no_violation_observed  checks=29 violations=0 inconclusive=0
  INV-005  violation_observed     checks=82 violations=11 inconclusive=0
  INV-008  no_violation_observed  checks=215 violations=0 inconclusive=0
finding F01-INV-005: negative balance observed: s2/a3=-1
  trace 1 -> 1 actions (locally_minimal); replay: reproduced
artifacts: /Users/aepeul/dev/fde/banrye/.banrye/runs/run-20261210T034524570Z-92b20724
note: no observed violation is not proof of absence of defects; see summary.md for scope.
```
exit status: **1** (expected 1)

### `pnpm -s banrye verify --target fixture:rewards:rejected-mutation --spec fixtures/rewards/spec.json --seed 42`
```
[banrye] run run-20261210T034525806Z-c8e657e8: target=fixture:rewards:rejected-mutation spec=rewards-synthetic-m1@0.1.0 seed=42
[banrye] T0005 (T05-one-below-cost): violated INV-008
[banrye] T0006 (T06-zero-balance): violated INV-008
[banrye] T0007 (T07-exact-balance): violated INV-008
[banrye] T0008 (T08-rejected-redeem-then-retry): violated INV-008
[banrye] T0013 (seeded#1): violated INV-008
[banrye] T0014 (seeded#2): violated INV-008
[banrye] T0016 (seeded#4): violated INV-008
[banrye] T0017 (seeded#5): violated INV-008
[banrye] T0018 (seeded#6): violated INV-008
[banrye] T0021 (seeded#9): violated INV-008
[banrye] T0023 (seeded#11): violated INV-008
[banrye] T0027 (seeded#15): violated INV-008
[banrye] T0028 (seeded#16): violated INV-008
[banrye] T0029 (seeded#17): violated INV-008
[banrye] T0030 (seeded#18): violated INV-008
[banrye] T0032 (seeded#20): violated INV-008
[banrye] T0033 (seeded#21): violated INV-008
[banrye] T0034 (seeded#22): violated INV-008
[banrye] T0036 (seeded#24): violated INV-008
[banrye] T0037 (seeded#25): violated INV-008
[banrye] T0038 (seeded#26): violated INV-008
[banrye] T0040 (seeded#28): violated INV-008
[banrye] T0041 (seeded#29): violated INV-008
[banrye] T0045 (seeded#33): violated INV-008
[banrye] T0046 (seeded#34): violated INV-008
[banrye] T0050 (seeded#38): violated INV-008
[banrye] T0052 (seeded#40): violated INV-008
[banrye] T0055 (seeded#43): violated INV-008
[banrye] T0064 (seeded#52): violated INV-008
[banrye] T0065 (seeded#53): violated INV-008
[banrye] T0066 (seeded#54): violated INV-008
[banrye] T0068 (seeded#56): violated INV-008
[banrye] T0069 (seeded#57): violated INV-008
[banrye] T0072 (seeded#60): violated INV-008
[banrye] T0073 (seeded#61): violated INV-008
[banrye] T0074 (seeded#62): violated INV-008
[banrye] T0075 (seeded#63): violated INV-008
[banrye] T0077 (seeded#65): violated INV-008
[banrye] T0079 (seeded#67): violated INV-008
[banrye] T0084 (seeded#72): violated INV-008
[banrye] T0085 (seeded#73): violated INV-008
[banrye] T0086 (seeded#74): violated INV-008
[banrye] T0087 (seeded#75): violated INV-008
[banrye] T0089 (seeded#77): violated INV-008
[banrye] T0090 (seeded#78): violated INV-008
[banrye] T0092 (seeded#80): violated INV-008
[banrye] T0094 (seeded#82): violated INV-008
[banrye] T0096 (seeded#84): violated INV-008
[banrye] T0097 (seeded#85): violated INV-008
[banrye] T0100 (seeded#88): violated INV-008
[banrye] F01-INV-008: shrinking T0005 (1 steps)
[banrye] F01-INV-008: 1 -> 1 actions (locally_minimal), replay reproduced
BANRYE verify fixture:rewards:rejected-mutation — rewards-synthetic-m1@0.1.0 (seed 42)
execution: completed (planned_trials_completed); outcome: violations_observed
trials: 11 targeted + 89 seeded executed
  INV-001  no_violation_observed  checks=390 violations=0 inconclusive=0
  INV-002  no_violation_observed  checks=35 violations=0 inconclusive=0
  INV-004  no_violation_observed  checks=16 violations=0 inconclusive=0
  INV-005  no_violation_observed  checks=56 violations=0 inconclusive=0
  INV-008  violation_observed     checks=153 violations=50 inconclusive=0
finding F01-INV-008: rejected redeem (insufficient_points) mutated the domain state
  trace 1 -> 1 actions (locally_minimal); replay: reproduced
artifacts: /Users/aepeul/dev/fde/banrye/.banrye/runs/run-20261210T034525806Z-c8e657e8
note: no observed violation is not proof of absence of defects; see summary.md for scope.
```
exit status: **1** (expected 1)

### `pnpm -s banrye verify --target fixture:rewards:duplicate-credit --spec fixtures/rewards/spec.json --seed 42 --strategy seeded`
```
[banrye] run run-20261210T034527522Z-c8906c20: target=fixture:rewards:duplicate-credit spec=rewards-synthetic-m1@0.1.0 seed=42
[banrye] T0004 (seeded#3): violated INV-002
[banrye] T0007 (seeded#6): violated INV-002
[banrye] T0010 (seeded#9): violated INV-002
[banrye] T0012 (seeded#11): violated INV-002
[banrye] T0014 (seeded#13): violated INV-002
[banrye] T0015 (seeded#14): violated INV-002
[banrye] T0020 (seeded#19): violated INV-002
[banrye] T0026 (seeded#25): violated INV-002
[banrye] T0028 (seeded#27): violated INV-002
[banrye] T0033 (seeded#32): violated INV-002
[banrye] T0034 (seeded#33): violated INV-002
[banrye] T0045 (seeded#44): violated INV-002
[banrye] T0047 (seeded#46): violated INV-002
[banrye] T0048 (seeded#47): violated INV-002
[banrye] T0049 (seeded#48): violated INV-002
[banrye] T0050 (seeded#49): violated INV-002
[banrye] T0052 (seeded#51): violated INV-002
[banrye] T0055 (seeded#54): violated INV-002
[banrye] T0057 (seeded#56): violated INV-002
[banrye] T0065 (seeded#64): violated INV-002
[banrye] T0067 (seeded#66): violated INV-002
[banrye] T0069 (seeded#68): violated INV-002
[banrye] T0070 (seeded#69): violated INV-002
[banrye] T0074 (seeded#73): violated INV-002
[banrye] T0078 (seeded#77): violated INV-002
[banrye] T0079 (seeded#78): violated INV-002
[banrye] T0085 (seeded#84): violated INV-002
[banrye] T0086 (seeded#85): violated INV-002
[banrye] T0092 (seeded#91): violated INV-002
[banrye] T0097 (seeded#96): violated INV-002
[banrye] T0099 (seeded#98): violated INV-002
[banrye] F01-INV-002: shrinking T0004 (2 steps)
[banrye] F01-INV-002: 2 -> 2 actions (locally_minimal), replay reproduced
BANRYE verify fixture:rewards:duplicate-credit — rewards-synthetic-m1@0.1.0 (seed 42)
execution: completed (planned_trials_completed); outcome: violations_observed
trials: 0 targeted + 100 seeded executed
  INV-001  no_violation_observed  checks=518 violations=0 inconclusive=0
  INV-002  violation_observed     checks=43 violations=31 inconclusive=0
  INV-004  no_violation_observed  checks=29 violations=0 inconclusive=0
  INV-005  no_violation_observed  checks=92 violations=0 inconclusive=0
  INV-008  no_violation_observed  checks=212 violations=0 inconclusive=0
finding F01-INV-002: replay of earn (store=s1, account=a2, key=k3) created an additional committed effect; first committed at step 0
  trace 2 -> 2 actions (locally_minimal); replay: reproduced
artifacts: /Users/aepeul/dev/fde/banrye/.banrye/runs/run-20261210T034527522Z-c8906c20
note: no observed violation is not proof of absence of defects; see summary.md for scope.
```
exit status: **1** (expected 1)

### `pnpm -s banrye verify --target fixture:rewards:repeat-consumption --spec fixtures/rewards/spec.json --seed 42 --strategy seeded`
```
[banrye] run run-20261210T034530462Z-89fd4e24: target=fixture:rewards:repeat-consumption spec=rewards-synthetic-m1@0.1.0 seed=42
[banrye] T0053 (seeded#52): violated INV-004
[banrye] T0054 (seeded#53): violated INV-004
[banrye] F01-INV-004: shrinking T0053 (9 steps)
[banrye] F01-INV-004: 9 -> 2 actions (locally_minimal), replay reproduced
BANRYE verify fixture:rewards:repeat-consumption — rewards-synthetic-m1@0.1.0 (seed 42)
execution: completed (planned_trials_completed); outcome: violations_observed
trials: 0 targeted + 100 seeded executed
  INV-001  no_violation_observed  checks=602 violations=0 inconclusive=0
  INV-002  no_violation_observed  checks=56 violations=0 inconclusive=0
  INV-004  violation_observed     checks=26 violations=2 inconclusive=0
  INV-005  no_violation_observed  checks=95 violations=0 inconclusive=0
  INV-008  no_violation_observed  checks=245 violations=0 inconclusive=0
finding F01-INV-004: token s1/t1 has 2 committed redemptions in the ledger
  trace 9 -> 2 actions (locally_minimal); replay: reproduced
artifacts: /Users/aepeul/dev/fde/banrye/.banrye/runs/run-20261210T034530462Z-89fd4e24
note: no observed violation is not proof of absence of defects; see summary.md for scope.
```
exit status: **1** (expected 1)

### `pnpm -s banrye verify --target fixture:rewards:insufficient-debit --spec fixtures/rewards/spec.json --seed 42 --strategy seeded`
```
[banrye] run run-20261210T034531949Z-a3f7e0f1: target=fixture:rewards:insufficient-debit spec=rewards-synthetic-m1@0.1.0 seed=42
[banrye] T0002 (seeded#1): violated INV-005
[banrye] T0012 (seeded#11): violated INV-005
[banrye] T0018 (seeded#17): violated INV-005
[banrye] T0027 (seeded#26): violated INV-005
[banrye] T0029 (seeded#28): violated INV-005
[banrye] T0034 (seeded#33): violated INV-005
[banrye] T0039 (seeded#38): violated INV-005
[banrye] T0062 (seeded#61): violated INV-005
[banrye] T0068 (seeded#67): violated INV-005
[banrye] T0079 (seeded#78): violated INV-005
[banrye] F01-INV-005: shrinking T0002 (7 steps)
[banrye] F01-INV-005: 7 -> 1 actions (locally_minimal), replay reproduced
BANRYE verify fixture:rewards:insufficient-debit — rewards-synthetic-m1@0.1.0 (seed 42)
execution: completed (planned_trials_completed); outcome: violations_observed
trials: 0 targeted + 100 seeded executed
  INV-001  no_violation_observed  checks=570 violations=0 inconclusive=0
  INV-002  no_violation_observed  checks=52 violations=0 inconclusive=0
  INV-004  no_violation_observed  checks=31 violations=0 inconclusive=0
  INV-005  violation_observed     checks=88 violations=10 inconclusive=0
  INV-008  no_violation_observed  checks=222 violations=0 inconclusive=0
finding F01-INV-005: negative balance observed: s2/a3=-1
  trace 7 -> 1 actions (locally_minimal); replay: reproduced
artifacts: /Users/aepeul/dev/fde/banrye/.banrye/runs/run-20261210T034531949Z-a3f7e0f1
note: no observed violation is not proof of absence of defects; see summary.md for scope.
```
exit status: **1** (expected 1)

### `pnpm -s banrye verify --target fixture:rewards:rejected-mutation --spec fixtures/rewards/spec.json --seed 42 --strategy seeded`
```
[banrye] run run-20261210T034533171Z-691cd356: target=fixture:rewards:rejected-mutation spec=rewards-synthetic-m1@0.1.0 seed=42
[banrye] T0002 (seeded#1): violated INV-008
[banrye] T0003 (seeded#2): violated INV-008
[banrye] T0005 (seeded#4): violated INV-008
[banrye] T0006 (seeded#5): violated INV-008
[banrye] T0007 (seeded#6): violated INV-008
[banrye] T0010 (seeded#9): violated INV-008
[banrye] T0012 (seeded#11): violated INV-008
[banrye] T0016 (seeded#15): violated INV-008
[banrye] T0017 (seeded#16): violated INV-008
[banrye] T0018 (seeded#17): violated INV-008
[banrye] T0019 (seeded#18): violated INV-008
[banrye] T0021 (seeded#20): violated INV-008
[banrye] T0022 (seeded#21): violated INV-008
[banrye] T0023 (seeded#22): violated INV-008
[banrye] T0025 (seeded#24): violated INV-008
[banrye] T0026 (seeded#25): violated INV-008
[banrye] T0027 (seeded#26): violated INV-008
[banrye] T0029 (seeded#28): violated INV-008
[banrye] T0030 (seeded#29): violated INV-008
[banrye] T0034 (seeded#33): violated INV-008
[banrye] T0035 (seeded#34): violated INV-008
[banrye] T0039 (seeded#38): violated INV-008
[banrye] T0041 (seeded#40): violated INV-008
[banrye] T0044 (seeded#43): violated INV-008
[banrye] T0053 (seeded#52): violated INV-008
[banrye] T0054 (seeded#53): violated INV-008
[banrye] T0055 (seeded#54): violated INV-008
[banrye] T0057 (seeded#56): violated INV-008
[banrye] T0058 (seeded#57): violated INV-008
[banrye] T0061 (seeded#60): violated INV-008
[banrye] T0062 (seeded#61): violated INV-008
[banrye] T0063 (seeded#62): violated INV-008
[banrye] T0064 (seeded#63): violated INV-008
[banrye] T0066 (seeded#65): violated INV-008
[banrye] T0068 (seeded#67): violated INV-008
[banrye] T0073 (seeded#72): violated INV-008
[banrye] T0074 (seeded#73): violated INV-008
[banrye] T0075 (seeded#74): violated INV-008
[banrye] T0076 (seeded#75): violated INV-008
[banrye] T0078 (seeded#77): violated INV-008
[banrye] T0079 (seeded#78): violated INV-008
[banrye] T0081 (seeded#80): violated INV-008
[banrye] T0083 (seeded#82): violated INV-008
[banrye] T0085 (seeded#84): violated INV-008
[banrye] T0086 (seeded#85): violated INV-008
[banrye] T0089 (seeded#88): violated INV-008
[banrye] T0092 (seeded#91): violated INV-008
[banrye] T0095 (seeded#94): violated INV-008
[banrye] T0097 (seeded#96): violated INV-008
[banrye] T0098 (seeded#97): violated INV-008
[banrye] T0099 (seeded#98): violated INV-008
[banrye] T0100 (seeded#99): violated INV-008
[banrye] F01-INV-008: shrinking T0002 (1 steps)
[banrye] F01-INV-008: 1 -> 1 actions (locally_minimal), replay reproduced
BANRYE verify fixture:rewards:rejected-mutation — rewards-synthetic-m1@0.1.0 (seed 42)
execution: completed (planned_trials_completed); outcome: violations_observed
trials: 0 targeted + 100 seeded executed
  INV-001  no_violation_observed  checks=384 violations=0 inconclusive=0
  INV-002  no_violation_observed  checks=36 violations=0 inconclusive=0
  INV-004  no_violation_observed  checks=15 violations=0 inconclusive=0
  INV-005  no_violation_observed  checks=58 violations=0 inconclusive=0
  INV-008  violation_observed     checks=148 violations=52 inconclusive=0
finding F01-INV-008: rejected redeem (insufficient_points) mutated the domain state
  trace 1 -> 1 actions (locally_minimal); replay: reproduced
artifacts: /Users/aepeul/dev/fde/banrye/.banrye/runs/run-20261210T034533171Z-691cd356
note: no observed violation is not proof of absence of defects; see summary.md for scope.
```
exit status: **1** (expected 1)

### `pnpm -s banrye verify --target fixture:rewards --spec fixtures/rewards/spec.json --seed 42 --trials 1`
```
[banrye] run run-20261210T034534281Z-31a8f699: target=fixture:rewards spec=rewards-synthetic-m1@0.1.0 seed=42
BANRYE verify fixture:rewards — rewards-synthetic-m1@0.1.0 (seed 42)
execution: completed (planned_trials_completed); outcome: incomplete
trials: 1 targeted + 0 seeded executed
  INV-001  no_violation_observed  checks=2 violations=0 inconclusive=0
  INV-002  no_violation_observed  checks=1 violations=0 inconclusive=0
  INV-004  not_exercised          checks=0 violations=0 inconclusive=0
  INV-005  not_exercised          checks=0 violations=0 inconclusive=0
  INV-008  not_exercised          checks=0 violations=0 inconclusive=0
artifacts: /Users/aepeul/dev/fde/banrye/.banrye/runs/run-20261210T034534281Z-31a8f699
note: no observed violation is not proof of absence of defects; see summary.md for scope.
```
exit status: **2** (expected 2)

### `pnpm -s banrye verify --target ../some-repo --spec fixtures/rewards/spec.json`
```
error: target "../some-repo" rejected: M1 executes only repository-owned synthetic fixtures (fixture:<name>[:<variant>]). Arbitrary projects, paths, URLs and packages are not executable before the isolated runner (M3) exists.
```
exit status: **3** (expected 3)

### `pnpm -s banrye verify --target fixture:rewards --spec fixtures/rewards/spec.json --trials -1`
```
error: TypeError: Option '--trials' argument is ambiguous. Did you forget to specify the option argument for '--trials'? To specify an option argument starting with a dash use '--trials=-XYZ'.

banrye — independent software verification engine (M1)
Trust is earned, not assumed.

Usage:
  banrye inspect [--target <ref>] [--json]
  banrye verify  --target <ref> --spec <path> [options]
  banrye replay  --finding <path> [--trace minimized|original] [--timeout-ms N] [--out DIR] [--json]
  banrye audit   --run <run-dir> [--json]
  banrye --help | --version

Targets (M1: repository-owned synthetic fixtures only):
  fixture:rewards, fixture:rewards:<variant>

verify options:
  --seed N                 seed for seeded exploration           (default 42)
  --trials N               max trials, targeted first            (default 100)
  --steps N                max actions per trial                 (default 20)
  --timeout-ms N           wall-clock budget for the run         (default 30000)
  --shrink-attempts N      max shrink attempts per finding       (default 200)
  --strategy S             all | targeted | seeded               (default all)
  --stop-on-first-violation  stop launching trials after the first violating trial
  --out DIR                artifact root                         (default .banrye)
  --json                   machine-readable JSON on stdout (progress goes to stderr)

Exit codes (verify):
  0 completed, all approved rules exercised, no violation observed (bounded scope only)
  1 approved-rule violation observed
  2 partial/blocked execution, or incomplete coverage (rule not exercised / inconclusive)
  3 configuration or internal error
  precedence: 3 > 2 (partial/blocked) > 1 > 2 (incomplete coverage) > 0
Exit codes (replay): 1 reproduced, 0 not reproduced, 2 blocked, 3 invalid input
Exit codes (audit):  0 integrity verified, 1 integrity problems, 3 invalid input
```
exit status: **3** (expected 3)

### `pnpm -s banrye replay --finding .banrye/runs/run-20261210T034519443Z-81895b61/findings/F01-INV-002.json`
```
BANRYE replay F01-INV-002 (run run-20261210T034519443Z-81895b61), minimized trace
integrity: verified_against_manifest
  ok  engine.version
  ok  engine.codeHash
  ok  domain.contractVersion
  ok  target.contentHash
  ok  rule.oracleId
  ok  initialStateHash
result: reproduced — INV-002 violated again at step 1; observations identical
artifact: /Users/aepeul/dev/fde/banrye/.banrye/replays/replay-20261210T034536650Z-3326bcca/replay.json
```
exit status: **1** (expected 1)

### `pnpm -s banrye replay --finding .banrye/runs/run-20261210T034519443Z-81895b61/findings/F01-INV-002.json --trace original`
```
BANRYE replay F01-INV-002 (run run-20261210T034519443Z-81895b61), original trace
integrity: verified_against_manifest
  ok  engine.version
  ok  engine.codeHash
  ok  domain.contractVersion
  ok  target.contentHash
  ok  rule.oracleId
  ok  initialStateHash
result: reproduced — INV-002 violated again at step 1; observations identical
artifact: /Users/aepeul/dev/fde/banrye/.banrye/replays/replay-20261210T034537256Z-7689744c/replay.json
```
exit status: **1** (expected 1)

### `pnpm -s banrye audit --run .banrye/runs/run-20261210T034519443Z-81895b61`
```
audit /Users/aepeul/dev/fde/banrye/.banrye/runs/run-20261210T034519443Z-81895b61: integrity verified (3 artifacts hashed)
```
exit status: **0** (expected 0)

### finding excerpt: .banrye/runs/run-20261210T034519443Z-81895b61/findings/F01-INV-002.json
```json
{
  "findingId": "F01-INV-002",
  "rule": "INV-002",
  "origin": {
    "kind": "targeted",
    "scenarioId": "T01-earn-replay",
    "intent": "Same scoped key + identical earn payload twice: exactly one credit (a1: 300 -> 400, one ledger entry)."
  },
  "originalActions": [
    {
      "kind": "earn",
      "input": {
        "storeId": "s1",
        "accountId": "a1",
        "amount": 100,
        "requestKey": "k1"
      }
    },
    {
      "kind": "earn",
      "input": {
        "storeId": "s1",
        "accountId": "a1",
        "amount": 100,
        "requestKey": "k1"
      }
    }
  ],
  "minimizedActions": [
    {
      "kind": "earn",
      "input": {
        "storeId": "s1",
        "accountId": "a1",
        "amount": 100,
        "requestKey": "k1"
      }
    },
    {
      "kind": "earn",
      "input": {
        "storeId": "s1",
        "accountId": "a1",
        "amount": 100,
        "requestKey": "k1"
      }
    }
  ],
  "expected": {
    "effect": "none (idempotent replay)",
    "committedEffectsForRequest": 1,
    "newLedgerEntries": [],
    "balance": 400
  },
  "actual": {
    "committedEffectsForRequest": 2,
    "balance": 500,
    "newLedgerEntries": [
      {
        "entryId": "e2",
        "storeId": "s1",
        "accountId": "a1",
        "kind": "earn",
        "amount": 100,
        "tokenId": null
      }
    ]
  },
  "message": "replay of earn (store=s1, account=a1, key=k1) created an additional committed effect; first committed at step 0",
  "shrink": {
    "status": "locally_minimal",
    "attempts": 7,
    "originalLength": 2,
    "minimizedLength": 2
  },
  "replay": {
    "state": "reproduced",
    "freshSession": true,
    "trialStatus": "stopped_on_violation",
    "sameRuleViolated": true,
    "sameStepIndex": true,
    "observationsIdentical": true,
    "observationsHash": "sha256:3323c1219deb346702a1beea33cef07b45ea40be8f8b2cc9d4b54fc8f73126b0",
    "detail": "INV-002 violated again at step 1; observations identical"
  }
}
```
### `node scripts/self-mutation.mjs --json docs/evidence/self-mutation.json`
```
M01 killed   INV-002 oracle ignores state change on replay (14 tests failed)
M02 killed   INV-005 boundary off-by-one in oracle (2 tests failed)
M03 killed   INV-008 oracle accepts any rejected step (3 tests failed)
M04 killed   INV-004 tolerates two ledger redemptions and trace re-consumption (1 tests failed)
M05 killed   INV-001 compares against reported pre-state instead of engine-owned opening (3 tests failed)
M06 killed   fresh-state guard disabled (1 tests failed)
M07 killed   oracle exception treated as success (1 tests failed)
M08 killed   exit policy forgets incomplete coverage (3 tests failed)
M09 killed   shrinker accepts candidates violating another rule (1 tests failed)
M10 killed   draft rules become authoritative (3 tests failed)
M11 killed   canonical JSON stops sorting keys (5 tests failed)
M12 killed   run directories may be reused (1 tests failed)
M13 killed   replay counts a different step index as reproduced (1 tests failed)
M14 killed   target allowlist accepts arbitrary references (5 tests failed)
M15 killed   state-drift check removed (1 tests failed)
M16 killed   seeded retries disabled (4 tests failed)
M17 killed   target exception step recorded as satisfied (1 tests failed)
M18 killed   INV-002 counts rejected earlier requests as committed (13 tests failed)
M19 killed   partial runs reported as completed (6 tests failed)
M20 killed   replay ignores target content hash mismatch (1 tests failed)
M21 killed   replay ignores engine code hash mismatch (1 tests failed)
M22 killed   budget exhausted before first trial labelled blocked (1 tests failed)
M23 killed   lazy batches start at the wrong run index (3 tests failed)
M24 killed   engine code hash ignores file contents (1 tests failed)

killed 24 / 24 valid engine mutants; invalid 0
```
exit status: **0** (expected 0)

