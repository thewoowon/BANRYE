# M5 slice 1 evidence transcript (ADR-0026)

Generated: 2026-12-17T22:22:56Z by scripts/m5-ui-evidence.sh. `banrye ui --out .banrye/m5-ui-20261217T222256Z` printed:

```
BANRYE UI (127.0.0.1 only; the token in this address is the session key — do not share it):
  http://127.0.0.1:<port>/#token=<redacted>
Ctrl+C to stop.
```

## Security checks

### GET /api/status without the session token
```
{"error":"missing or wrong session token"}
```
HTTP **401** (expected 401)

### GET /api/status with a foreign Host header (DNS rebinding)
```
{"error":"unexpected Host header"}
```
HTTP **403** (expected 403)

### POST /api/plan from a foreign Origin
```
{"error":"cross-origin request refused"}
```
HTTP **403** (expected 403)

### POST /api/plan as text/plain
```
{"error":"Content-Type must be application/json"}
```
HTTP **415** (expected 415)

### POST /api/plan with a spec outside the package
```
{"error":"spec must stay inside the package root"}
```
HTTP **400** (expected 400)

### Response headers of the page
```
X-Content-Type-Options: nosniff
Referrer-Policy: no-referrer
Content-Security-Policy: default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'
X-Frame-Options: DENY
```

## Plan, run, evidence

### POST /api/plan (nothing runs)
```
{"target":{"ref":"fixture:rewards:duplicate-credit","description":"Seeded defect: earn retries bypass idempotency.","execution":"in-process-trusted-fixture","operations":null},"spec":{"id":"rewards-synthetic","version":"0.2.0","hash":"sha256:06155b251db8dafaf3cca93bb0a859f5e476322df5f6c89a1d7f85f2b4350b97"},"budget":{"seed":42,"maxTrials":100,"maxSteps":20,"maxDurationMs":30000,"maxShrinkAttempts":200},"rules":[{"ruleId":"INV-001","title":"Ledger conservation","oracleId":"rewards.ledger-conservation@1","judged":true,"reason":null},{"ruleId":"INV-002","title":"Idempotent replay","oracleId":"rewards.idempotent-replay@1","judged":true,"reason":null},{"ruleId":"INV-003","title":"Idempotency conflict","oracleId":"rewards.idempotency-conflict@1","judged":true,"reason":null},{"ruleId":"INV-004","title":"Single token consumption","oracleId":"rewards.token-single-consumption@1","judged":true,"reason":null},{"ruleId":"INV-005","title":"No overdraft","oracleId":"rewards.no-overdraft@1","judged":true,"reason":null},{"ruleId":"INV-006","title":"Store isolation","oracleId":"rewards.store-isolation@1","judged":true,"reason":null},{"ruleId":"INV-007","title":"Earn cancellation","oracleId":"rewards.cancellation@1","judged":true,"reason":null},{"ruleId":"INV-008","title":"Rejection leaves state unchanged","oracleId":"rewards.rejection-no-mutation@1","judged":true,"reason":null}],"targeted":[{"trialId":"T0001","scenarioId":"T01-earn-replay","intent":"Same scoped key + identical earn payload twi
```
HTTP **200** (expected 200)

### POST /api/jobs (start)
```
{"jobId":"e4799227","status":"running","startedAt":"2026-12-17T22:22:56.777Z","target":"fixture:rewards:duplicate-credit","spec":"rewards-synthetic@0.2.0","progress":[],"cancelRequested":false,"result":null,"error":null}
```
HTTP **202** (expected 202)

### GET /api/jobs/current (after it finished)
```
{"job":{"jobId":"e4799227","status":"finished","startedAt":"2026-12-17T22:22:56.777Z","target":"fixture:rewards:duplicate-credit","spec":"rewards-synthetic@0.2.0","progress":["run run-20261217T222256777Z-3b714389: target=fixture:rewards:duplicate-credit spec=rewards-synthetic@0.2.0 seed=42","T0001 (T01-earn-replay): violated INV-002","T0010 (T10-idempotency-conflict): violated INV-003","T0013 (T13-rejection-does-not-bind-key): violated INV-003","T0025 (seeded#1): violated INV-002","T0047 (seeded#23): violated INV-002","T0053 (seeded#29): violated INV-002","T0060 (seeded#36): violated INV-002","T0068 (seeded#44): violated INV-002","T0069 (seeded#45): violated INV-002","T0070 (seeded#46): violated INV-002","T0076 (seeded#52): violated INV-002","T0085 (seeded#61): violated INV-003","T0094 (seeded#70): violated INV-002","T0096 (seeded#72): violated INV-002","T0098 (seeded#74): violated INV-002","F01-INV-002: shrinking T0001 (2 steps)","F01-INV-002: 2 -> 2 actions (locally_minimal), replay reproduced","F02-INV-003: shrinking T0010 (2 steps)","F02-INV-003: 2 -> 2 actions (locally_minimal), replay reproduced"],"cancelRequested":false,"result":{"runId":"run-20261217T222256777Z-3b714389","runDir":"<root>/.banrye/m5-ui-20261217T222256Z/runs/run-20261217T222256777Z-3b714389","exitCode":1,"outcome":"violations_observed","executionStatus":"completed","terminationReason":"planned_trials_completed"},"error":null}}
```

### GET /api/runs/run-20261217T222256777Z-3b714389 (audit, report, findings)
```
{"audit":{"runDir":"<root>/.banrye/m5-ui-20261217T222256Z/runs/run-20261217T222256777Z-3b714389","ok":true,"checkedArtifacts":4,"issues":[]},"manifest":{"schemaVersion":"banrye.manifest/v2","runId":"run-20261217T222256777Z-3b714389","engine":{"name":"banrye","version":"0.1.0","codeHash":"sha256:3a2558607d6c76db13886a9dca3c45c5ae4f5a80895d9d10448d9adfc9df682e","codeRoot":"dist/src"},"startedAt":"2026-12-17T22:22:56.777Z","finishedAt":"2026-12-17T22:22:56.888Z","target":{"ref":"fixture:rewards:duplicate-credit","id":"rewards","domain":"rewards","variant":"duplicate-credit","description":"Seeded defect: earn retries bypass idempotency.","execution":"in-process-trusted-fixture","contentHash":"sha256:3d0958077e9a80a1cbdf366eade7874d71a43e8647e4f564a51f5d6543388918","sourceFiles":[{"path":"fixtures/rewards/service.ts","sha256":"sha256:9eddab431b94911b8e4746aed466ab9f7a1e80713d4781b6c7be4d3ef762b699"},{"path":"fixtures/rewards/adapter.ts","sha256":"sha256:08f3fe72cb15fc013623931b3e5d4633037e9fe3fc5f81722d45b3ba106333ed"},{"path":"fixtures/rewards/variants/duplicate-credit.ts","sha256":"sha256:1311afc75c38a6ce3b4a36540ac8192a332aa85ca1fbcbca377190145ccef6a3"}]},"repository":{"gitHead":"f8fc9680fb6d7094669f16e47ac31d36a7bef217","dirty":"unknown","note":"git metadata is read from .git files without spawning git; dirty state is not computed. Target identity is the content hash."},"spec":{"path":"fixtures/rewards/spec.json","id":"rewards-synthetic","version":"0.2.0"
```
HTTP **200** (expected 200)

### POST /api/runs/run-20261217T222256777Z-3b714389/findings/F01-INV-002/replay
```
{"replayDir":"<root>/.banrye/m5-ui-20261217T222256Z/replays/replay-20261217T222257077Z-c073be4f","exitCode":1,"result":{"state":"reproduced","freshSession":true,"trialStatus":"stopped_on_violation","sameRuleViolated":true,"sameStepIndex":true,"observationsIdentical":true,"observationsHash":"sha256:456011eb32799db650f7f79b69eb7a34a2516fbafabd8b192d3c7c0a0aaa8d9b","detail":"INV-002 violated again at step 1; observations identical"},"compatibility":[{"field":"engine.version","recorded":"0.1.0","current":"0.1.0","match":true},{"field":"engine.codeHash","recorded":"sha256:3a2558607d6c76db13886a9dca3c45c5ae4f5a80895d9d10448d9adfc9df682e","current":"sha256:3a2558607d6c76db13886a9dca3c45c5ae4f5a80895d9d10448d9adfc9df682e","match":true},{"field":"domain.contractVersion","recorded":"rewards@2","current":"rewards@2","match":true},{"field":"target.contentHash","recorded":"sha256:3d0958077e9a80a1cbdf366eade7874d71a43e8647e4f564a51f5d6543388918","current":"sha256:3d0958077e9a80a1cbdf366eade7874d71a43e8647e4f564a51f5d6543388918","match":true},{"field":"rule.oracleId","recorded":"rewards.idempotent-replay@1","current":"rewards.idempotent-replay@1","match":true},{"field":"initialStateHash","recorded":"sha256:c61de88b6a5219a3c751bb97c9bb6d1f481b4c3a81bf1458e1fb84c033bfd940","current":"sha256:c61de88b6a5219a3c751bb97c9bb6d1f481b4c3a81bf1458e1fb84c033bfd940","match":true}]}
```
HTTP **200** (expected 200)

### GET /api/runs/run-20261217T222256777Z-3b714389/report?lang=ko (download)
```
# BANRYE 검증 보고서 — run-20261217T222256777Z-3b714389

> 위반이 관찰되지 않았다는 것은 결함이 없다는 증명이 아닙니다. 모든 결과는 기록된 대상·명세·예산 범위 안에서만 의미가 있습니다. 이 보고서는 인증서가 아니며 점수를 매기지 않습니다. 기준 기록은 `report.json`입니다.

## 증거 무결성

실행 폴더의 증거 4개가 매니페스트에 기록된 해시와 일치합니다.

## 대상과 조건

- 대상: `fixture:rewards:duplicate-credit` — Seeded defect: earn retries bypass idempotency. (내용 해시 sha256:3d0958077e9a80a1cbdf366eade7874d71a43e8647e4f564a51f5d6543388918)
- 명세: `rewards-synthetic@0.2.0` (sha256:06155b251db8dafaf3cca93bb0a859f5e476322df5f6c89a1d7f85f2b4350b97)
- 엔진: banrye 0.1.0 (코드 sha256:3a2558607d6c76db13886a9dca3c45c5ae4f5a80895d9d10448d9adfc9df682e), Node v22.17.1
- 예산: seed 42, 시행 최대 100, 시행당 행동 최대 20, 시간 30000 ms, 축소 시도 최대 200
- 시작 2026-12-17T22:22:56.777Z, 걸린 시간 111 ms

## 결과

- 실행 상태: 완료 (`completed`) — 종료 사유 `planned_trials_completed`
- 결과: **위반 관찰됨 (`violations_observed`)**, 종료 코드 1
- 승인된 규칙 8개 중 8개가 검사됨. 미승인 규칙 0개는 판정하지 않음.
- 시행: 표적 23 + 탐색 77 실행 (계획 23 + 77)

## 규칙별 결과

| 규칙 | 상태 | 판정된 검사 | 위반 (표적 / 탐색) | 판정 불가 |
|---|---
```
HTTP **200** (expected 200)

## CLI

### `banrye report --run .banrye/m5-ui-20261217T222256Z/runs/run-20261217T222256777Z-3b714389`
```
# BANRYE 검증 보고서 — run-20261217T222256777Z-3b714389

> 위반이 관찰되지 않았다는 것은 결함이 없다는 증명이 아닙니다. 모든 결과는 기록된 대상·명세·예산 범위 안에서만 의미가 있습니다. 이 보고서는 인증서가 아니며 점수를 매기지 않습니다. 기준 기록은 `report.json`입니다.

## 증거 무결성

실행 폴더의 증거 4개가 매니페스트에 기록된 해시와 일치합니다.

## 대상과 조건

- 대상: `fixture:rewards:duplicate-credit` — Seeded defect: earn retries bypass idempotency. (내용 해시 sha256:3d0958077e9a80a1cbdf366eade7874d71a43e8647e4f564a51f5d6543388918)
- 명세: `rewards-synthetic@0.2.0` (sha256:06155b251db8dafaf3cca93bb0a859f5e476322df5f6c89a1d7f85f2b4350b97)
- 엔진: banrye 0.1.0 (코드 sha256:3a2558607d6c76db13886a9dca3c45c5ae4f5a80895d9d10448d9adfc9df682e), Node v22.17.1
- 예산: seed 42, 시행 최대 100, 시행당 행동 최대 20, 시간 30000 ms, 축소 시도 최대 200
- 시작 2026-12-17T22:22:56.777Z, 걸린 시간 111 ms

## 결과

- 실행 상태: 완료 (`completed`) — 종료 사유 `planned_trials_completed`
- 결과: **위반 관찰됨 (`violations_observed`)**, 종료 코드 1
- 승인된 규칙 8개 중 8개가 검사됨. 미승인 규칙 0개는 판정하지 않음.
- 시행: 표적 23 + 탐색 77 실행 (계획 23 + 77)

## 규칙별 결과

| 규칙 | 상태 | 판정된 검사 | 위반 (표적 / 탐색) | 판정 불가 |
|---|---|---|---|---|
| INV-001 Ledger conservation | 범위 내 위반 미관찰 (`no_violation_observed`) | 524 | 0 / 0 | 0 |
| INV-002 Idempotent replay | 위반 관찰됨 (`violation_observed`) | 22 | 1 / 11 | 0 |
| INV-003 Idempotency conflict | 위반 관찰됨 (`violation_observed`) | 6 | 2 / 1 | 0 |
| INV-004 Single token consumption | 범위 내 위반 미관찰 (`no_violation_observed`) | 17 | 0 / 0 | 0 |
| INV-005 No overdraft | 범위 내 위반 미관찰 (`no_violation_observed`) | 59 | 0 / 0 | 0 |
| INV-006 Store isolation | 범위 내 위반 미관찰 (`no_violation_observed`) | 44 | 0 / 0 | 0 |
| INV-007 Earn cancellation | 범위 내 위반 미관찰 (`no_violation_observed`) | 17 | 0 / 0 | 0 |
| INV-008 Rejection leaves state unchanged | 범위 내 위반 미관찰 (`no_violation_observed`) | 283 | 0 / 0 | 0 |

## 발견 (반례)

### F01-INV-002 — INV-002 Idempotent replay

- 판정 (오라클 `rewards.idempotent-replay@1`): replay of earn (store=s1, account=a1, key=k1) created an additional committed effect; first committed at step 0
- 출처: 표적 시나리오 T01-earn-replay
- 축소: 2 → 2 행동 (`locally_minimal`)
- 새 세션 재실행: **재현됨 (`reproduced`)**
- 축소된 반례:
  0. `earn(storeId="s1", accountId="a1", amount=100, requestKey="k1")`
  1. `earn(storeId="s1", accountId="a1", amount=100, requestKey="k1")`
- 기대:
```json
{
  "effect": "none (idempotent replay)",
  "committedEffectsForRequest": 1,
  "newLedgerEntries": [],
  "balance": 400
}
```
- 실제:
```json
{
  "committedEffectsForRequest": 2,
  "newLedgerEntries": [
    {
      "entryId": "e2",
      "storeId": "s1",
      "accountId": "a1",
      "kind": "earn",
      "amount": 100,
      "tokenId": null,
      "reverses": null
    }
  ],
  "balance": 500,
  "stateDiff": {
    "accounts": [
      {
        "storeId": "s1",
        "accountId": "a1",
        "before": 400,
        "after": 500
      }
    ],
    "ledgerAdded": [
      {
        "entryId": "e2",
        "storeId": "s1",
        "accountId": "a1",
        "kind": "earn",
        "amount": 100,
        "tokenId": null,
        "reverses": null
      }
    ],
    "ledgerRemoved": [],
    "tokens": []
  }
}
```

### F02-INV-003 — INV-003 Idempotency conflict

- 판정 (오라클 `rewards.idempotency-conflict@1`): earn with key k1 and a different payload was accepted (key bound at step 0)
- 출처: 표적 시나리오 T10-idempotency-conflict
- 축소: 2 → 2 행동 (`locally_minimal`)
- 새 세션 재실행: **재현됨 (`reproduced`)**
- 축소된 반례:
  0. `earn(storeId="s1", accountId="a1", amount=1, requestKey="k1")`
  1. `earn(storeId="s1", accountId="a1", amount=3, requestKey="k1")`
- 기대:
```json
{
  "result": "rejected",
  "stateDiff": "none",
  "boundPayload": {
    "accountId": "a1",
    "amount": 1,
    "storeId": "s1"
  },
  "boundAtStep": 0
}
```
- 실제:
```json
{
  "result": {
    "status": "ok",
    "entryId": "e2",
    "replayed": false
  },
  "stateDiff": {
    "accounts": [
      {
        "storeId": "s1",
        "accountId": "a1",
        "before": 301,
        "after": 304
      }
    ],
    "ledgerAdded": [
      {
        "entryId": "e2",
        "storeId": "s1",
        "accountId": "a1",
        "kind": "earn",
        "amount": 3,
        "tokenId": null,
        "reverses": null
      }
    ],
    "ledgerRemoved": [],
    "tokens": []
  }
}
```

## 범위 (원문)

Bounded exploration of fixture:rewards:duplicate-credit against rewards-synthetic@0.2.0: 100 trial(s) executed (23 targeted, 77 seeded, seed 42), at most 20 steps each, sequential, single process. No observed violation means none was observed within these bounds; it is not evidence that the target is free of defects.

## 한계 (원문)

- Synthetic, repository-owned fixture executed in-process; this is not a security sandbox.
- Trials run one at a time. Concurrency is exercised only through concurrent batch actions where the domain contract defines them (points-ledger v2: at most 4 operations per batch, judged by the serializable oracle); other races are not covered.
- Only approved rules in this specification pack are judged; unapproved rules are listed but not evaluated.
- Minimized traces are locally minimal (single-deletion / listed simplifications), not globally minimal.
- Oracles judge the domain projection reported by the adapter; state outside the projection is not observed.
```
exit status: **0** (expected 0)

### Ctrl+C (SIGINT) to `banrye ui`

exit status: **0** (expected 0)

