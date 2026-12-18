# BANRYE 구현 보고서 — M0/M1 (+ M2: §13, 강한 기준선: §14)

- 작성일: 2026-12-10
- 저장소/리비전: 저장소 루트 — `git init` 완료, **커밋 없음**(사용자 요청 전 커밋하지 않음). 리비전 대신 fixture 콘텐츠 해시로 대상 식별
- 런타임 / 패키지 매니저 / 잠금 파일: Node v22.17.1, pnpm 11.8.0, `pnpm-lock.yaml` (`pnpm install --frozen-lockfile` exit 0)
- 의존성(정확한 버전 고정): typescript 7.0.2, vitest 5.1.2, fast-check 4.11.0, zod 4.6.7, @types/node 22.20.7
- 전체 상태: **met** — G00–G14 모두 실행 증거로 충족(자체 평가). 단, 아래 §6의 한계와 §8의 기술 부채가 있으며, 핸드오프 규정상 M2 착수 전 소유자 검토가 필요함

> 후속 작업(M2 준비, 기술 부채 1·2 해소 및 결함 수정)은 §12에 별도 기록했다. §1–§11은 M1 기준선(커밋 `6608358`) 시점의 기록이다.

> 근거 원문: 모든 명령과 종료 코드는 `docs/evidence/m1-cli-transcript.md`(`scripts/m1-evidence.sh`로 재생성 가능)에, 엔진 자기 변이 결과는 `docs/evidence/self-mutation.json`에 있다. 실행하지 않은 항목은 "미실행"으로 표시했다.

---

## 1. 구현된 기능

| 영역 | 구현 내용 | 위치 |
|---|---|---|
| 코어 계약 | Rule/Approval/Action/Observation/OracleVerdict/TargetAdapter/Budget, 실행·규칙·재현·트라이얼 상태 타입, 오류 분류(Config/Unsupported/Internal) | `src/core/` |
| 정규 JSON·해시 | 키 정렬·공백 제거·비유한수/비평문 객체 거부, `sha256:` 해시 | `src/core/canonical-json.ts` |
| 명세 관리 | `banrye.spec/v1` 스키마, 중복 ID·미지 오라클·파라미터·도메인 계약 버전·승인 기록 검증 | `src/specification/` |
| 승인 권한 | 승인 + 승인 기록이 있는 규칙만 오라클에 바인딩, draft/rejected는 `unapproved`로 보고하고 평가하지 않음 | `src/oracle/registry.ts` |
| 독립 오라클 | INV-001(원장 보존), INV-002(멱등 재시도), INV-004(토큰 1회 소비), INV-005(잔액 부족 차감 금지), INV-008(거절 시 무변경). SUT를 import하지 않고 엔진의 행위 기록 + 엔진 소유 초기 상태 + 검증된 projection으로만 판정 | `src/domains/rewards/oracles.ts` |
| 상태 기반 검증 | 트라이얼마다 새 세션, **fresh-state guard**(초기 projection 일치 검사), 단계마다 observe→execute→observe, strict 스키마 검증, 단계 간 상태 drift 검사, 단계 타임아웃 | `src/harness/trial-runner.ts` |
| 반례 탐색 | ① 수작업 targeted 시나리오 11개 우선 실행 ② fast-check 시드 기반 시퀀스(경계값 편향 + 재시도 가중) | `src/domains/rewards/scenarios.ts`, `src/strategies/seeded.ts` |
| 반례 축소 | 동일 규칙 보존 축소기: 원본 재실행(비결정성 검사) → 청크 삭제 → 도메인 단순화 → 고정점. 시도마다 새 세션, 시도/시간 예산 | `src/strategies/shrink.ts` |
| 재현 | 명시적 행위열의 새 세션 재실행. "동일 규칙 + 동일 단계"일 때만 reproduced. 무결성·엔진/계약/대상 해시/오라클/초기상태 호환성 불일치 시 blocked | `src/application/reproduce.ts`, `replay.ts` |
| 증거 | manifest/report/findings/summary, 배타적 디렉터리 + 임시파일→hard link 원자적 기록(덮어쓰기 불가), 정규 해시 목록, `audit` 무결성 검사 | `src/evidence/` |
| CLI | `inspect`, `verify`, `replay`, `audit`; `--json`은 stdout에 JSON 1개만, 진행 로그는 stderr; 문서화된 종료 코드 | `src/cli/main.ts`, `docs/cli.md` |
| SUT fixture | 합성 rewards 서비스(정상) + 의미적 결함 4종 + 어댑터 + 독립 참조 모델 + 명세 | `fixtures/rewards/` |
| 자기 검증 | 171개 테스트(단위·계약·통합·아키텍처) + 엔진 자기 변이 20종 | `tests/`, `scripts/self-mutation.mjs` |

구현하지 않은 것(범위 외, 의도적): benchmark 명령/러너, Stryker 어댑터, INV-003/006/007, `cancelEarn`, 동시성, MCP/Agent Hooks/Quality Gate/CI 연동, 데스크톱, 실제 프로젝트 실행.

## 2. 최종 아키텍처 및 저장소 구조

```
cli ─► application ─► core
          ├ specification · planner · strategies · harness · oracle · evidence
          ├ domains/rewards   (명세 측 지식: 계약·오라클·시나리오·생성기 — SUT 미참조)
          └ targets/registry  (정적 fixture allowlist — SUT를 엔진에 연결하는 유일한 지점)
fixtures/rewards  (SUT: service.ts, variants/*.ts, adapter.ts / 독립 reference-model.ts / spec.json)
```

```
banrye/
  CLAUDE.md  README.md  IMPLEMENTATION_REPORT.md  package.json  pnpm-lock.yaml
  tsconfig.json  tsconfig.build.json  vitest.config.ts  .gitignore  .node-version  .github/workflows/ci.yml
  src/{core,specification,oracle,planner,harness,strategies,evidence,domains,targets,application,cli}/
  fixtures/rewards/{spec.json,service.ts,adapter.ts,reference-model.ts,variants/4 files}
  tests/{unit,contract,integration,architecture,helpers}/   (16 test files)
  scripts/{self-mutation.mjs,m1-evidence.sh}
  docs/{architecture.md,cli.md,evidence-format.md,safety-and-limitations.md,rewards-domain.md}
  docs/adr/0001–0005   docs/evidence/{m1-cli-transcript.md,self-mutation.json}
  verification-engine-handoff-v0.1.0/   (원본 핸드오프 — 수정하지 않음)
```

규모: `src` 3,423줄, `fixtures` 419줄, `tests` 1,501줄(TypeScript). 모든 파일이 신규이며 기존 사용자 파일은 수정하지 않았다.

의존 방향은 `tests/architecture/boundaries.test.ts`가 정적으로 강제한다: core는 node 내장 모듈과 core만 import, 오라클·전략·하네스·증거·도메인은 fixtures/targets/application/cli를 import하지 않음, fixtures는 core 계약만 import, 참조 모델은 import가 없음, 엔진·fixture에 child_process/net/http/vm/eval/dynamic import/`process.env`/fetch/LLM SDK 없음.

## 3. 주요 기술적 의사결정 (ADR) 및 핸드오프와의 차이

| ADR | 결정 | 핸드오프 대비 |
|---|---|---|
| 0001 | BANRYE 명칭(`banrye` 패키지/CLI, `.banrye/`, `banrye.*/v1` 스키마), 루트=구현 저장소, 툴체인 고정 | `verifier` → `banrye` (지시에 따른 변경). TS 7.0.2(현재 stable latest) 사용 |
| 0002 | targeted 우선; fast-check는 `fc.sample` 기반 **생성기로만** 사용; 재시도 가중 1/5; 트라이얼은 첫 위반 단계에서 정지; 자체 동일-규칙 축소기 | fast-check `path`/`replayPath` 대신 seed + trialIndex 기록(prefix 일관성 테스트로 보증). `fc.commands`는 규칙 전환·시도 예산 부재로 M1 미채택 |
| 0003 | 단계/규칙/실행 상태 의미론, 종료 코드 | **"불완전 커버리지"(승인 규칙 미실행/inconclusive)를 exit 2로 추가**, 우선순위 3 > 2(partial/blocked) > 1 > 2(커버리지) > 0 |
| 0004 | 증거 형식, 정규 해시, 배타적 원자 기록, subprocess 없는 provenance | 저장소 dirty 상태는 git 미실행으로 `unknown` 기록 |
| 0005 | 도메인 팩(`src/domains`)과 SUT(`fixtures`) 분리 | 레이아웃에 `src/domains/` 추가. 명세 팩은 M1 규칙 5개만 포함(INV-003/006/007은 placeholder 없이 M2로 이연) |

기타 차이: 제안 CLI의 `benchmark`는 M2 범위로 미구현, 대신 무결성 검사용 `audit` 추가. 루트 `CLAUDE.md`는 핸드오프 `CLAUDE.md`를 덮어쓰지 않고 병합본으로 새로 작성.

## 4. 실제 빌드 및 테스트 결과

| 명령 | 종료 코드 | 관찰 결과 |
|---|---|---|
| `node --version` | 0 | v22.17.1 |
| `pnpm --version` | 0 | 11.8.0 |
| `pnpm install --frozen-lockfile` | 0 | lockfile 일치 |
| `pnpm typecheck` (`tsc --noEmit`, 테스트 포함 strict) | 0 | 오류 0 |
| `pnpm build` (`tsc -p tsconfig.build.json`) | 0 | `dist/` 생성 |
| `pnpm test` (`vitest run`) | 0 | **16 files, 171 tests passed**, 약 1.1초 |
| `node scripts/self-mutation.mjs` | 0 | **엔진 변이 20/20 killed** |

테스트 구성: unit 9 files(정규 JSON, 명세 스키마, 예산, 승인 권한, 종료 정책, 오라클, 축소기, 참조 모델, 시드 생성), contract 1(정상 fixture ≡ 참조 모델: targeted 11개 + 시드 시퀀스 500개 + 속성 테스트 200회, 결함 4종 도달성, 어댑터 수명주기), integration 5, architecture 1.

과정에서 실제로 발견·수정한 문제(근본 원인 수정, 기대값 완화 없음):
1. **시드 탐색의 재시도 부재** — 최초 구현에서 duplicate-credit 대상 seed 42/100 trials 중 시드 89개가 INV-002를 **0회** 위반(전체 INV-002 적용 단계 8개, 위반 1건은 targeted T01뿐). 원인: 독립 생성으로는 동일 계정·키·금액 요청이 거의 나오지 않음. 이전 단계를 그대로 재전송하는 재시도 가중을 생성기에 도입 → 동일 조건에서 시드 89개 중 28개, seeded-only 100개 중 31개 위반. (단일 시드·단일 변이의 관측값이며 벤치마크 결과가 아님)
2. **자기 변이로 드러난 테스트 공백 3건** — 최초 캠페인 17/20 killed. M12(런 디렉터리 재사용), M13(다른 단계 위반을 reproduced로 판정), M14(allowlist 정규식 무력화; 조회 단계가 이중 방어하여 거의 동등 변이) 생존. 각각을 겨냥한 회귀 테스트(`tests/integration/self-mutation-gaps.test.ts`) 추가 후 20/20 killed.
3. **내 시나리오 설명의 산술 오류** — T11 의도 문구의 최종 a1 잔액을 150으로 잘못 기재(정답 300+100−250+100 = 250). 참조 모델 대비 수기 기대값 테스트 작성 중 발견, 수정 후 테스트로 고정.
4. **테스트 파일 타입 오류** — Vitest는 타입 검사를 하지 않아 통과했으나 strict `tsc`가 검출. 수정 후 typecheck 0.

## 5. CLI 실행 결과 (실제 실행, `docs/evidence/m1-cli-transcript.md`)

| 명령 (`pnpm -s banrye …`, SPEC=`fixtures/rewards/spec.json`) | 종료 코드 | 결과 |
|---|---|---|
| `inspect --target fixture:rewards` | 0 | 메타데이터만 출력, 실행 없음 |
| `verify --target fixture:rewards --spec SPEC --seed 42 --trials 100 --steps 20 --timeout-ms 30000` | 0 | completed; 위반 0; 5개 규칙 모두 실행(INV-001 592, INV-002 53, INV-004 29, INV-005 92, INV-008 250 checks) |
| 같은 명령, `--seed 1` / `--seed 1337` | 0 / 0 | 위반 0, 5개 규칙 모두 실행 |
| `verify --target fixture:rewards:duplicate-credit --spec SPEC --seed 42` | 1 | INV-002만 위반(29 trials: targeted 1 + seeded 28), 2→2 actions, replay reproduced |
| `… :repeat-consumption` | 1 | INV-004만 위반(4 trials), 2→2, reproduced |
| `… :insufficient-debit` | 1 | INV-005만 위반(11 trials), 1→1, reproduced |
| `… :rejected-mutation` | 1 | INV-008만 위반(50 trials), 1→1, reproduced |
| 위 4종 `--strategy seeded` (targeted 없이) | 1 ×4 | 각각 의도 규칙만 위반: 31 / 2 / 10 / 52 trials (100 중). 축소 2→2, **9→2**, **7→1**, 1→1 |
| `verify --target fixture:rewards --spec SPEC --trials 1` | 2 | outcome `incomplete`: INV-004/005/008 `not_exercised` |
| `verify --target ../some-repo --spec SPEC` | 3 | "M1 executes only repository-owned synthetic fixtures" — 런 디렉터리 미생성 |
| `verify … --trials -1` | 3 | 인자 거부(설정 오류) |
| `replay --finding .banrye/runs/run-20261210T031557940Z-8225f20e/findings/F01-INV-002.json` | 1 | integrity `verified_against_manifest`, 호환성 5항목 ok, **reproduced**, 관측 동일 |
| 같은 finding `--trace original` | 1 | reproduced |
| `audit --run .banrye/runs/run-20261210T031557940Z-8225f20e` | 0 | 3개 아티팩트 해시 검증 |

## 6. 발견된 반례 및 재현 증거

### 대표 반례: duplicate-credit (INV-002)

- 런: `.banrye/runs/run-20261210T031557940Z-8225f20e/` (manifest.json, report.json, summary.md, findings/F01-INV-002.json)
- 출처: targeted 시나리오 `T01-earn-replay`; 같은 런에서 seeded 28개 트라이얼도 독립적으로 위반
- 원본/축소 trace (2 → 2, `locally_minimal`, 축소 시도 7회):
  1. `earn(storeId="s1", accountId="a1", amount=100, requestKey="k1")`
  2. `earn(storeId="s1", accountId="a1", amount=100, requestKey="k1")`
- 기대: `committedEffectsForRequest: 1`, 신규 원장 항목 없음, a1 잔액 **400**
- 실제: `committedEffectsForRequest: 2`, 신규 원장 `e2 +100`, a1 잔액 **500**
- 런 내 재현: 새 세션 `reproduced`, 동일 규칙·동일 단계(1), 관측 해시 동일
- 별도 재현 증거: `.banrye/replays/replay-20261210T031602019Z-4661877e/replay.json`(minimized), `.banrye/replays/replay-20261210T031602333Z-855cd596/replay.json`(original) — 둘 다 reproduced, 원본 런은 변경되지 않음(테스트로도 확인)

### 시드 탐색이 찾은 축소 반례 (seed 42, seeded-only)

- repeat-consumption: 시드 트라이얼 #52의 9개 행위 → 2개(`s1/t1` 두 번 소비), reproduced
- insufficient-debit: 시드 트라이얼 #1의 7개 행위 → 1개(`redeem(s2,a3,t3)` → a3 = −1), reproduced

### 판정 정확도 (이 합성 스위트 범위에서만)
- 정상 fixture: CLI 3개 시드 × 100 trials + 테스트 3개 시드 × 120 trials 모두 위반 0.
- 결함 4종: 각각 targeted trace와 seeded-only 탐색 모두로 검출, **의도한 규칙 외 부수 위반 0건**.
- 이 결과는 동일 저자가 만든 공개(비-블라인드) 4개 결함에 대한 탐색적 결과이며, 우월성이나 실전 효과를 입증하지 않는다.

## 7. 완료 조건 매트릭스 (G00–G14)

| ID | 상태 | 근거 |
|---|---|---|
| G00 | met | ADR-0001, `.node-version`, `packageManager`, `pnpm-lock.yaml`; 버전 출력은 transcript |
| G01 | met | typecheck/build/test 모두 exit 0, 171 tests passed |
| G02 | met | `tests/unit/spec-schema.test.ts`(중복 ID, 미지 오라클(draft 포함), 잘못된 params, 승인 기록 누락, 미지 필드/도메인/계약 버전, 비 JSON), `tests/unit/budget.test.ts`(음수·0·초과·소수·문자열·NaN·누락·미지 필드; clamp 없음) |
| G03 | met | `tests/unit/approval-authority.test.ts`: draft/rejected/승인기록 없음/inferred-draft 제외; 실제 런에서 draft INV-002 오라클 호출 0회·finding 0건; 승인 규칙 0개 → blocked(exit 2) |
| G04 | met | `tests/integration/verify-fixtures.test.ts`(seed 1/42/1337, 5개 규칙 모두 exercised, exit 0) + CLI 3개 시드 exit 0 |
| G05 | met | 같은 파일: 변이별 targeted 전용 런에서 정확히 의도 규칙만 위반, finding의 rule ID 일치; seeded 별도 보고 |
| G06 | met | manifest의 budget/seed/generator, `terminationReason`; 예산 테스트(1 trial, 시간 초과 partial, stop-on-first, maxSteps 초과 시나리오 skip), 시드 결정성·prefix 일관성 테스트 |
| G07 | met | finding의 original/minimized trace, 축소 로그; `tests/unit/shrink.test.ts`(타 규칙만 위반하는 후보 거부, 시도/시간 예산, 불안정 원본 감지) |
| G08 | met | 런 내 replay + CLI replay 2회(reproduced, exit 1), 변조/대상 해시 변경 시 blocked(exit 2), 다른 단계 위반은 not_reproduced |
| G09 | met | `tests/integration/lifecycle-errors.test.ts`: 상태 공유 대상 → session_not_fresh; 세션 수 = 트라이얼 + 축소 시도 + replay; 예외/잘못된 관측/잘못된 결과/drift/hang/미지원 행위 → inconclusive·partial; 오라클 예외·잘못된 verdict → error(exit 3) |
| G10 | met | not_exercised / inconclusive / partial / blocked / unapproved / error 각각을 구조화 report와 종료 코드로 구분하는 테스트 + `tests/unit/outcome.test.ts` |
| G11 | met (한계 있음) | 스키마·provenance·정규 해시(`docs/evidence-format.md`, ADR-0004), audit 변조 탐지, EEXIST 덮어쓰기 거부, 환경변수 미포함 테스트. 한계: dirty 상태 `unknown`, 해시는 서명이 아님 |
| G12 | met | `tests/integration/cli.test.ts`(exit 0/1/2/3, JSON 단일 문서, replay 경로) + 실제 CLI 25개 명령의 종료 코드가 모두 기대값과 일치 |
| G13 | met | 정적 allowlist + 8종 비-fixture 대상 거부 테스트(런 디렉터리 미생성), 아키텍처 정적 검사(프로세스/네트워크/eval/env/LLM SDK 없음) |
| G14 | met | 본 보고서(미충족·한계 명시) |

미충족(unmet) 또는 차단(blocked) 게이트: **없음**(자체 평가). 독립 검토자의 확인은 아직 받지 않았다.

## 8. 보안 및 알려진 한계

- **미실행/미검증**: CI 워크플로(설정 파일만 작성, 원격 실행 안 함); Node 24 호환; 실제 프로젝트·Pointo·네트워크 대상(정책상 금지); 블라인드 held-out 평가; 동시성; benchmark 비교군(A–E).
- **실행 격리**: in-process 실행은 보안 샌드박스가 아님. 타임아웃은 협력적이어서 동기 무한 루프는 중단 불가.
- **판정 범위**: 오라클은 선언된 projection(accounts/ledger/tokens)만 관측. INV-001은 원장 보존만 확인하고 원장 불변성(항목 삭제+잔액 보정)은 확인하지 않음 — M2 규칙 후보.
- **탐색 한계**: 유한·순차·행위 단위 무상태 생성. repeat-consumption은 seeded 100개 중 2개만 검출(다른 키로 같은 토큰을 재사용하는 편향 부족). 축소는 국소 최소(전역 최소 아님): 중복 페이로드를 동시에 단순화하지 못해 duplicate-credit 반례는 금액 100으로 남음.
- **증거**: 해시는 우발적 변경 탐지용이며 서명/위변조 방지 저장소가 아님. 엔진 소스 해시는 manifest에 없음(엔진 버전만 기록).
- **데이터/외부 전송**: 외부 API·모델 호출 0회, 네트워크 0회, 환경변수 수집 0, 비밀정보 사용 없음. 모든 데이터는 합성.

## 9. 기술 부채

1. manifest에 엔진 소스 해시 부재 → 버전 미변경 상태의 엔진 수정이 재현 호환성 검사를 통과할 수 있음.
2. `fc.sample`이 시퀀스를 미리 전부 생성(최대 10,000×200) — 지연 생성으로 변경 필요.
3. `report.trials.list`가 트라이얼 수에 비례해 무제한 증가.
4. `application/verify.ts`(526줄)에 계획·집계·영속화가 함께 있음 — 분리 필요.
5. targeted 시나리오가 표준 초기 fixture 식별자에 의존.
6. `--trials -1`이 예산 검증 대신 `parseArgs` 모호성 오류로 거부됨(동작은 정확, 메시지 UX 미흡).
7. replay "not_reproduced"의 exit 0이 직관적이지 않을 수 있음(문서화됨).
8. 린터 미구성, CI 미실행, 커밋 없음.

## 10. M2 진입 가능 여부

**기술적으로는 진입 가능**: G00–G14 충족, 결함 4종 검출·축소·재현, 정상 fixture 무오탐, 엔진 자기 변이 20/20 검출.
**절차적으로는 소유자 검토 대기**: 핸드오프는 "M0/M1 증거 검토 전 M2+ 확장 금지"를 요구한다. 진입 전 권장 사항:
1. 본 보고서와 `docs/evidence/` 검토, 저장소 첫 커밋(기준선 고정).
2. 기술 부채 1(엔진 소스 해시)과 2(지연 생성)를 M2 첫 작업으로 처리.

## 11. 후속 연구개발 방향 (가장 가치 높은 순)

1. **M2 벤치마크 기반 구축**: INV-003/006/007 및 `cancelEarn` 추가, 결함 12종 이상(원장 불일치, 테넌트 격리, 페이로드 충돌, 취소, 경계, 상태 전이), held-out 세트는 소유자/독립 평가자가 보관. 비교군 A(targeted만) / B(fast-check `fc.commands` + 모델, 동일 예산) / C(BANRYE) 및 ablation(재시도 가중, targeted, 축소)을 다중 시드 paired 분석으로 측정.
2. **탐색 개선(측정 후 채택)**: 모델 유도 생성(전제조건 인지), 토큰 재사용·교차 키 편향, 저활용 규칙 우선 배분. 현 재시도 가중 데이터(0→28/89)를 첫 ablation 기준점으로 사용.
3. **축소 진단 강화**: 중복 페이로드 동시 단순화, 축소 시도 분포 기록.
4. **증거 무효화**: 엔진 소스 해시, 명세/대상 변경 시 증거 stale 표시.
5. 이후 M3: 격리 러너(비루트 컨테이너, 기본 egress 차단)와 실제 테스트 환경 어댑터, 동시성/원자성 검사.

이 결과는 합성 vertical slice가 명세대로 동작함을 보일 뿐이며, 제품 우월성·실운영 준비·보안 인증을 의미하지 않는다.

---

## 12. 후속 작업: M2 준비 (브랜치 `m2/evidence-and-lazy-generation`)

M1 기준선을 `main`에 커밋(`6608358`)한 뒤, §10에서 권장한 기술 부채 1·2를 처리했다. 근거: ADR-0006, `docs/evidence/m2-prep-cli-transcript.md`, `docs/evidence/self-mutation.json`(현재 24종).

### 12.1 변경 내용
| 항목 | 내용 |
|---|---|
| 엔진 코드 식별(부채 1 해소) | manifest/finding/replay에 `engine.codeHash`(실행 중인 엔진 모듈 전체의 정규 해시)와 `codeRoot`(`dist/src` 또는 `src`) 기록. replay 호환성 검사에 `engine.codeHash` 추가, 불일치·미기록 시 blocked |
| 스키마 v2 | `banrye.manifest/v2`, `banrye.finding/v2`, `banrye.replay/v2`. v1 증거는 재해석하지 않고 "verify 재실행" 안내와 함께 거부(실제 CLI: replay exit 3, audit exit 1) |
| 지연 생성(부채 2 해소) | 64개 단위 배치를 fast-check `path`로 필요 시 생성. 10,000×200을 미리 만들던 방식 제거(측정: 1,000개 약 92 ms, 기존 eager 10,000개 약 1.5 s) |
| 실행 상태 결함 수정 | 아래 12.2 |

### 12.2 새로 발견한 결함 (기준선 코드에 존재)
- **증상**: 테스트 시간을 기준선과 비교하던 중, 기준선이 부하 상태(전체 테스트 6개 동시 실행)에서 3회 중 2회 `time budget exhaustion` 테스트 실패(`expected 'blocked' to be 'partial'`).
- **근본 원인**: 시간 예산이 첫 트라이얼 시작 전에 소진되면 실행된 트라이얼이 0개 → `freshSessions === 0` 조건으로 `blocked` 판정. 그러나 `blocked`는 전제조건 부재(승인 규칙 없음, 실행 가능한 계획 없음, 세션 시도했으나 fresh 실패)를 뜻하며, 예산 소진은 `partial`이어야 한다. 종료 코드(2)는 같았으나 상태 라벨이 사실과 달랐다.
- **조치**: 분류 규칙 수정(ADR-0003/0006 갱신). 계획 단계를 의도적으로 느리게 만든 **결정적** 회귀 테스트 추가(시간 의존 없음), "실행 가능한 계획 없음 → blocked" 테스트 추가. 테스트 기대값은 완화하지 않았다.
- 지연 생성 덕분에 브랜치는 우연히 통과하고 있었으나 이는 경쟁 상태를 가린 것뿐이어서 원인을 직접 수정했다.

### 12.3 검증 결과 (실제 실행)
| 항목 | 결과 |
|---|---|
| `pnpm typecheck` / `pnpm build` / `pnpm test` | 모두 exit 0, **18 files, 182 tests passed** |
| 부하 스트레스(전체 테스트 4개 동시 × 2회) | 8/8 통과 (기준선은 6개 동시에서 3회 중 2회 실패; 부하 수준이 완전히 같지는 않음) |
| 엔진 자기 변이 | **24/24 killed** (신규 M21 replay가 코드 해시 무시, M22 예산 소진→blocked, M23 배치 시작 인덱스 오프셋, M24 코드 해시가 내용 무시) |
| 자기 변이로 드러난 공백 | M24가 처음엔 생존 → 코드 트리 해시 계산을 `hashCodeTree`로 분리하고 내용·이름·파일 집합 민감도 테스트 추가 후 kill |
| 시퀀스 동일성 | 기준선 커밋을 별도 worktree에서 빌드해 얻은 골든 해시 3종(배치 경계를 넘는 130·200개 포함)과 일치 |
| CLI 증거 흐름 | 25개 명령 종료 코드 모두 기대값 일치. M1 transcript와 비교해 규칙 판정·트라이얼 결과·축소 결과 290줄이 **완전히 동일** |
| 재현 | 새 finding replay: `engine.codeHash` 포함 호환성 6항목 ok, reproduced (`.banrye/runs/run-20261210T034519443Z-81895b61/`) |

### 12.4 남은 기술 부채 (갱신)
부채 1·2 해소. 3–8 유지. 추가: CLI(`dist/src`)로 만든 증거는 TypeScript 테스트 런타임(`src`)에서 exact replay 불가(실행 코드가 다르므로 의도된 동작이나, 사용자에게 혼란 가능).

### 12.5 다음 단계
M2 본 작업은 §13에서 수행했다.

---

## 13. M2 본 작업 (브랜치 `m2/domain-expansion-benchmark`)

근거 파일: ADR-0007(계약 v2), ADR-0008(벤치마크), `docs/benchmark-protocol.md`, `benchmarks/suites/public.json`,
`docs/evidence/m2-benchmark/`(manifest·results·report·CLI 출력), `docs/evidence/self-mutation.json`(32종).

### 13.1 구현 내용
| 순서 | 커밋 | 내용 |
|---|---|---|
| 1. 명세 먼저 | `c210b79` | 계약 v2(`cancelEarn`, 원장 `cancel`/`reverses`), 오라클 INV-003(멱등 충돌)·INV-006(매장 격리)·INV-007(적립 취소), spec 0.2.0(INV-001…008), 명세 기반 시나리오 T12–T22, 독립 참조 모델 확장. **새 결함을 하나도 만들기 전에** 커밋 |
| 2. 결함 | `510e1e5`, `809a775` | 결함 9종 추가(총 13종), 공개 스위트 파일(결함 분류·주 규칙·예상 규칙·witness·출처), 스위트 유효성 테스트 |
| 3. 벤치마크 | 이번 커밋 | `banrye benchmark`, 비교군 A/B/C와 ablation 3종, 다중 시드 paired 분석, 보고서·증거 생성, held-out 프로토콜 문서 |

신규 결함 9종(각 파일 머리말에 **실행 전에** 예상 규칙 선언):
| 결함 | 분류 | 예상 규칙 |
|---|---|---|
| unrecorded-bonus | 원장 불일치 | INV-001 |
| cross-store-account / cross-store-token | 테넌트 격리 | INV-006 |
| conflict-overwrite | 페이로드 충돌 | INV-003, INV-002 |
| replay-after-conflict | 멱등(다단계) | INV-002, INV-003 |
| double-cancel / cancel-wrong-entry | 취소 | INV-007 |
| cancel-overdraw | 취소 경계 | INV-007, INV-005 |
| cancel-releases-tokens | 상태 전이(깊음) | INV-004 |

### 13.2 이번 작업 중 발견·수정한 문제 (숨기지 않음)
1. **M1 결함의 의미가 새어 바뀜**: 첫 구현은 취소 시 적립을 재정의 가능한 `idempotencyKey` 훅으로 찾았다. 그 결과 `duplicate-credit` 결함에서는 모든 취소가 `unknown_earn`이 됐다. 정상 서비스가 비공개 인덱스로 적립을 찾도록 수정했다(ADR-0007 §4).
2. **INV-003 추가에 따른 판정 변화**: `duplicate-credit`은 적립 키를 아예 무시하므로 다른 금액의 충돌 요청도 받아들인다. 이는 실제 INV-003 위반이다. 기대값을 "INV-002만"에서 결함별 정확한 집합 `[INV-002, INV-003]`으로 바꿨으며, 완화가 아니다. 승인 테스트는 "미승인 INV-002가 승인된 INV-003 발견을 가리지 않음"을 검증하도록 바꿨다.
3. **M1 생성 스트림 골든 해시 폐기**: `cancelEarn`이 생성기에 들어가면서 모든 시드의 스트림이 정당하게 바뀌었다. "지연 배치 = eager 단일 표본"은 이제 테스트 안의 eager 참조 구현과 직접 비교하고, v2 드리프트 고정값을 새로 기록했다.
4. **실패한 테스트를 포함한 커밋(`510e1e5`)**: 커밋 전 검사 출력을 grep으로 거르는 바람에 실패 1건(inspect 대상 수 5개 고정)을 놓쳤다. 다음 커밋(`809a775`)에서 수정했고, 이후 커밋은 `pnpm check` 종료 코드로 막는다. 이력은 다시 쓰지 않았다.
5. **엔진 자기 변이로 드러난 테스트 공백 3건**:
   - M28(INV-007 경계 off-by-one) 생존 → "잔액 = 적립액 − 1" 경계 테스트를 추가해 kill.
   - M32(seed 독립 셀 재사용 시 시드 오기) 생존 → 셀 시드 검사를 추가해 kill.
   - 처음 쓴 "would-overdraw" 오라클 테스트가 잔액 150으로 구성돼 있었다. 잔액이 적립액 100 이상이라 엉뚱한 이유로 통과하던 테스트였고, 일관된 흔적으로 다시 작성했다.

### 13.3 검증 결과 (실제 실행)
| 항목 | 결과 |
|---|---|
| `pnpm check` (typecheck + build + test) | exit 0, **21 files, 254 tests passed** |
| 엔진 자기 변이 | **32/32 killed**, invalid 0. 신규 8종: M25–M28 새 오라클, M29–M32 벤치마크 |
| 정상 fixture | seed 1, 42, 1337 × 120 trials: 8개 규칙 모두 exercised, 위반 0 |
| 참조 모델 | 시나리오 22개 모두 손계산 기대값과 일치. 정상 fixture와 시퀀스 500개 + 속성 200회 일치 |
| 스위트 유효성 | witness 13/13 유효: 주 규칙 위반, 예상 외 규칙 0, 정상 fixture에서 위반 0. replay 재현 |
| 벤치마크 결정성 | 20시드 전체 실행 2회, 셀 1,680개의 탐지·규칙·시행 수·축소 길이가 완전히 동일(시간 값 제외) |
| 증거와 코드 일치 | 벤치마크 manifest의 엔진 코드 해시 `sha256:ba42c1b5…` = 커밋되는 `dist` 해시 |

### 13.4 공개 비교 결과 (탐색적, 비블라인드)
조건: 결함 13종 + 정상 대조군 1개, 시드 1–20, 셀당 100 trials, 최대 20 steps, 30 s, 축소 200회. 전체 50 s, 모델 토큰 0.
상세: `docs/evidence/m2-benchmark/report.md`.

| 비교군 | 탐지 셀 | 비율(95% Wilson) | 한 번이라도 탐지한 결함 | 모든 시드에서 탐지한 결함 | 대조군 오탐 |
|---|---|---|---|---|---|
| A targeted만 | 220/260 | 84.6% (79.7–88.5) | 11/13 | 11/13 | 0/20 |
| B fast-check 단독 | 178/260 | 68.5% (62.6–73.8) | 11/13 | 7/13 | 0/20 |
| **C BANRYE 전체** | **239/260** | **91.9% (88.0–94.7)** | **13/13** | 11/13 | 0/20 |
| C − 재시도 가중 | 234/260 | 90.0% | 13/13 | 11/13 | 0/20 |
| C − targeted (seeded만) | 188/260 | 72.3% | 12/13 | 7/13 | 0/20 |
| C − 축소 | 239/260 | 91.9% | 13/13 | 11/13 | 0/20 |

짝 비교(같은 결함·같은 시드, 엄밀 부호 검정은 기술 통계로만 사용):
| 비교 | 기준만 탐지 | 상대만 탐지 | p | 해석 |
|---|---|---|---|---|
| C vs A | 19 | 0 | 3.8e-6 | **구조적**: A의 시나리오가 C의 첫 시행이므로 C ⊇ A |
| C vs B | 67 | 6 | 4.0e-14 | 차이의 대부분은 targeted 시나리오에서 나옴(아래 참조) |
| **C-seeded만 vs B** | 25 | 15 | **0.15** | targeted를 빼면 BANRYE seeded 탐색과 fast-check 단독 사이에 **뚜렷한 차이를 보이지 못함** |
| C vs C − 재시도 | 13 | 8 | 0.38 | 전체 구성에서 재시도 가중의 이득은 **입증되지 않음** |
| C vs C − 축소 | 0 | 0 | 1 | 구조적으로 동일(축소는 탐지 후에 수행) |

결함별 특징:
- **B는 못 잡고 C는 잡음**: `double-cancel` 0/20 → 20/20, `cancel-releases-tokens` 0/20 → 20/20. C의 탐지는 targeted T16·T22 덕분이고, seeded만으로는 각각 3/20, 0/20에 그친다.
- **모든 비교군이 어려워함**: `cancel-overdraw` 5/20(B, C, C − 재시도, C-seeded 모두. 단 탐지 시드는 서로 다름), `replay-after-conflict` C 14/20, B 6/20.
- **축소**:
  - C-seeded만: 탐지된 원래 흔적 중앙값 5 → 축소 후 2(최대 12 → 3).
  - B: 9 → 2(fast-check 자체 축소).
  - 축소된 반례의 replay 재현율은 전 비교군 100%(탐지된 셀 기준).
- **B의 규칙 전환 7건**: fast-check 축소가 첫 실패(INV-003)와 다른 규칙(INV-002)의 반례로 수렴했다. 7건 모두 예상 규칙 안이라 탐지 판정에는 영향이 없지만, 보고된 반례가 처음 탐지된 위반과 다르다. BANRYE의 같은 규칙 축소는 이런 전환을 허용하지 않는다.

**이 결과로 말할 수 있는 것과 없는 것**:
- 말할 수 있는 것: "이 공개 합성 스위트와 이 예산에서 C는 260셀 중 239셀을, B는 178셀을 탐지했고, 대조군 오탐은 모두 0이다."
- 말할 수 없는 것: "BANRYE가 fast-check보다 결함을 더 잘 찾는다."
- 그 이유는 세 가지다.
  - 차이의 대부분이 targeted 시나리오에서 나왔다. 이 시나리오는 결함과 같은 작성자가 썼다.
  - seeded끼리 비교하면 유의한 차이가 없다.
  - held-out 평가가 없다.
- 핸드오프의 제품 게이트 가설("held-out에서 최강 기준선보다 15%p 이상")은 **측정되지 않았다**. 공개 스위트의 차이(23.4%p)를 그 근거로 쓰지 않는다.

### 13.5 M2 게이트 (핸드오프 07 §M2, 06 §11)
| 요구사항 | 상태 | 근거 |
|---|---|---|
| 규칙·결함 확장(결함 12종 이상, 분류 다양화) | **충족** | 8개 규칙, 결함 13종. 원장 불일치·격리·충돌·취소·경계·상태 전이 |
| 결함별 예상 규칙·도달 예시·유효성 기록 | **충족** | 스위트 파일 + 엔진 재판정(13/13) |
| 동등·도달 불가 결함 제외 기록 | **충족(해당 없음)** | 13종 모두 witness로 도달 가능, 정상 fixture와 다르게 동작함을 확인. 제외 0건 |
| 축소 진단 | **부분** | 원래/축소 길이, 재현, B 규칙 전환 기록. 축소 시도 분포·실패 원인 통계는 미구현 |
| 기준선 벤치마크 러너, paired 다중 시드, 자체 ablation | **충족** | A, B, C + 재시도/targeted/축소 ablation, 20시드 |
| 실제 공개 비교 보고서 | **충족** | `docs/evidence/m2-benchmark/report.md` |
| held-out 프로토콜 문서화 | **충족(문서만)** | `docs/benchmark-protocol.md`. held-out 실행은 독립 작성자가 필요해 **미수행** |
| 근거 없는 우월성 주장 금지 | **충족** | 보고서 머리말과 §13.4에 한계를 명시 |
| 비교군 D/E(LLM 에이전트) | **차단** | 모델 접근·예산 승인 없음. 결과를 만들어 내지 않음 |
| 정상 명세의 독립 검토 | **미충족** | 명세·오라클·결함을 모두 같은 작성자가 작성 |
| 표준 변이 도구(Stryker) 어댑터 | **미착수(선택)** | 핸드오프상 핵심 동작 이후의 선택 항목 |
| 화이트박스/블랙박스 트랙 구분 | **블랙박스 단일 트랙** | 모든 비교군이 같은 어댑터 projection과 같은 행위 생성기 사용 |

### 13.6 한계와 기술 부채 (갱신)
- **평가 타당성**: 같은 작성자, 합성 단일 도메인, 순차 실행만. 시드는 결함에 대한 독립 표본이 아니다(`docs/benchmark-protocol.md` §Threats).
- **B 구성의 대표성**: B는 fast-check 기본 배열 크기와 BANRYE의 행위 생성기를 사용한다. 즉 도메인 모델링은 공유하고 탐색 정책만 비교한다. fast-check `fc.commands` + 모델 기반 구성은 비교하지 않았다(§11의 원래 제안).
- **탐지가 어려운 결함**: `cancel-overdraw`는 "0 < 잔액 < 적립액"을 만들려면 큰 적립 후 소비가 필요해 seeded 탐색에서 드물다. 이를 겨냥해 생성기를 조정하면 같은 스위트에 대한 과적합이므로, held-out 전에는 하지 않는다.
- **벤치마크 증거의 감사 범위**: 셀 실행은 디스크에 기록하지 않으므로(`persist: false`) 셀별 `audit`가 불가능하다. 대신 탐지 셀마다 축소 흔적을 `results.json`에 담는다.
- **부채**:
  - 기존 3, 5, 6, 7, 8 유지.
  - 4(`verify.ts` 분리)는 옵션 추가로 우회했을 뿐 해소하지 못했다(약 560줄).
  - 신규: `results.json` 1.7 MB(시드·비교군 수에 비례), 축소 시도 분포 미기록, `docs/cli.md` 외 `evidence-format.md`에 벤치마크 스키마 미기술.

### 13.7 다음 단계 제안
1. **held-out 스위트**: 소유자 또는 독립 작성자가 `docs/rewards-domain.md`만 보고 결함을 작성하고, 해시로 봉인한 뒤 엔진을 동결해 1회 실행한다. 일반화 주장의 유일한 근거가 된다.
2. **B 강화**: `fc.commands` + 참조 모델 기반 B′를 추가해, 더 강한 기준선과 비교한다.
3. **탐색 개선(held-out 이후, 측정 후 채택)**: 전제조건을 인지하는 생성, 저활용 규칙에 우선 배분. `cancel-overdraw`·`replay-after-conflict`가 측정 대상.
4. 축소 진단 확장, `verify.ts` 분리, 벤치마크 스키마 문서화.

M3(격리 러너, 실제 대상)는 held-out 결과와 소유자 검토 전에는 시작하지 않을 것을 권한다.

---

## 14. 후속: 강한 기준선 B2(fast-check 모델 기반)와 단계형 하네스 (브랜치 `m2/fc-model-baseline`)

근거: ADR-0009, `docs/evidence/b2-benchmark/`(manifest·results·report·CLI 출력), `docs/evidence/self-mutation.json`(34종).

### 14.1 왜 했나
§13에서 targeted 시나리오를 뺀 BANRYE 탐색과 단순 fast-check(B)는 뚜렷한 차이를 보이지 못했다(25 vs 15, p=0.15). 게다가 B는 일부러 단순하게 만든 기준선이었다. 약한 기준선과 비교하면 우위가 부풀려지므로, 핸드오프 §11이 요구하는 "동등한 명세/모델을 쓰는 fast-check" 기준선을 추가했다.

### 14.2 변경 내용
| 항목 | 내용 |
|---|---|
| `TrialStepper` | 트라이얼 실행기를 단계형(`open → step → close`)으로 분리. `runTrial`은 그 위에서 동작한다. 의미는 동일: 새 세션, 초기 상태 검사, drift 검사, 오라클 판정, 첫 위반이나 비정상 상황에서 종료, 비정상 스텝은 inconclusive |
| 동작 보존 확인 | 재구성 후 20시드 벤치마크를 재실행해 기존 증거와 셀 1,680개(축소 흔적 포함)가 **완전히 일치**함을 확인. 하네스 변이체 M06·M15·M17은 같은 코드 줄을 겨냥하며 모두 kill |
| `ModelView`/`ModelCommand` | 도메인 팩의 선택 항목. 모델은 **관측 모델**(마지막 관측 상태 + 상태를 바꾼 요청 목록)이다. 판정하지 않고 업무 규칙을 재구현하지 않으며, 명령의 전제조건과 인자에만 쓴다 |
| B2-fc-model | `fc.commands` + `fc.asyncModelRun`. 리워드 명령은 임의 행위, 커밋된 요청 재전송, 같은 키·다른 페이로드(충돌), 커밋된 적립 취소, 남은 토큰 사용으로 구성. 판정은 같은 BANRYE 오라클이 단계형 하네스로 하고, 예산·시드·길이·시간도 같다. fast-check가 마지막으로 실패시킨 실행을 반례로 삼아 새 세션에서 재현을 확인 |
| 변이체 | M33(종료 후에도 스텝 계속 실행), M34(비정상 종료를 위반으로 집계). 신규 테스트 10개 |

### 14.3 검증 (실제 실행)
- `pnpm check`: exit 0, **23 files, 264 tests**.
- 엔진 자기 변이: **34/34 killed**.
- 벤치마크: 7개 비교군 × 20시드, 55 s, exit 0. 대조군 오탐 0, witness 13/13 유효.
- 일관성: B2를 제외한 셀은 M2 증거와 완전히 일치.
- 코드 해시: 증거 manifest의 엔진 코드 해시가 커밋된 `dist`와 일치(`sha256:0f4bdc71…`).

### 14.4 결과 (탐색적, 비블라인드)
| 비교군 | 탐지 셀 | 비율(95% Wilson) | 한 번이라도 탐지한 결함 | 모든 시드에서 탐지한 결함 |
|---|---|---|---|---|
| B fast-check 단독 | 178/260 | 68.5% (62.6–73.8) | 11/13 | 7/13 |
| **B2 fast-check 모델 기반** | 193/260 | 74.2% (68.6–79.2) | 13/13 | 6/13 |
| C-seeded만 (BANRYE 탐색) | 188/260 | 72.3% (66.6–77.4) | 12/13 | 7/13 |
| C BANRYE 전체 | 239/260 | 91.9% (88.0–94.7) | 13/13 | 11/13 |

| 짝 비교 | 기준만 | 상대만 | p |
|---|---|---|---|
| C-seeded만 vs B | 25 | 15 | 0.15 |
| **C-seeded만 vs B2** | 23 | 28 | **0.58** |
| C vs B2 | 59 | 13 | 3.8e-8 |

결함별로 보면 강점이 갈린다(20시드 기준).
- **B2가 가장 좋은 결함**: `replay-after-conflict` 20/20(C 14/20), `cancel-overdraw` 8/20(다른 비교군 모두 5/20 이하).
- **B2가 약한 결함**: `cancel-wrong-entry` 3/20(C-seeded 6/20), `repeat-consumption` 14/20(나머지 모두 20/20), `cross-store-token` 14/20.
- **targeted 시나리오만 잡는 결함**: `double-cancel`(B2 13/20, C-seeded 3/20), `cancel-releases-tokens`(B2 2/20, C-seeded 0/20)는 C가 20/20을 잡는데, 모두 targeted 시나리오 덕분이다.
- **규칙 전환**: 축소 중 반례의 규칙이 바뀐 셀은 B2 1건, B 7건이다. BANRYE는 같은 규칙에서만 축소하므로 0건이다.

### 14.5 해석
1. **탐색 정책 자체는 차별점으로 입증되지 않았다.** BANRYE seeded, 단순 fast-check, 모델 기반 fast-check는 이 스위트에서 통계적으로 구별되지 않는다(p 0.15–0.58). 세 방식은 서로 다른 결함에서 강하다.
2. **C의 우위는 전부 명세 기반 targeted 시나리오에서 나온다.** 이 시나리오는 결함과 같은 작성자가 썼다. B2의 명령도 결함을 본 뒤에 썼으므로, 편향은 양쪽에 모두 있다.
3. **그래도 BANRYE에만 있는 것**: 같은 규칙만 허용하는 축소(규칙 전환 0건), 새 세션 재현과 해시로 묶인 증거, 승인 규칙 기반 판정과 실행 범위 보고. 이것들은 탐지율이 아니라 **판정의 신뢰성** 쪽 가치이며, 이번 벤치마크는 그 가치를 수치로 재지 않았다.
4. **개선 후보(측정 후 채택)**: B2의 모델 유도 명령(커밋된 요청 재전송·충돌·취소)이 `replay-after-conflict`와 `cancel-overdraw`에서 강했다. C의 seeded 탐색에 관측 모델 기반 생성을 넣는 것이 유력한 후보다. 다만 같은 공개 스위트로 조정하면 과적합이므로, **held-out 이후에 측정**해야 한다.

### 14.6 남은 일
- held-out 스위트(독립 작성자)는 여전히 최우선이다. 일반화 주장, 그리고 4번 개선의 채택 여부가 모두 여기에 달려 있다.
- 판정 신뢰성(규칙 전환, 재현성, 오탐)을 비교하는 지표를 벤치마크에 정식으로 포함.
- 기존 부채(`verify.ts` 분리, `results.json` 크기, 축소 시도 분포) 유지.

## 15. 후속: held-out 제출 키트 (브랜치 `m2/heldout-kit`)

근거: ADR-0010, `docs/heldout/`(작성자·평가자 절차서, 변이체·스위트 템플릿), `docs/evidence/self-mutation.json`(42종).

### 15.1 왜 했나
지금까지의 모든 결과는 엔진 작성자가 쓴 공개 스위트에서 나왔다(§13, §14). 일반화를 주장하려면 독립 작성자가 결함을 쓰고, 엔진이 보기 전에 봉인하고, 동결된 엔진으로 한 번만 실행해야 한다. 그런데 이 절차를 강제하는 도구가 없었다. 독립 작성자가 결함을 등록하려면 엔진 코드(`src/`)를 고쳐야 했고, 그러면 비교 기준인 엔진 해시 자체가 바뀌는 문제도 있었다.

### 15.2 변경 내용
| 항목 | 내용 |
|---|---|
| 등록 지점 | `fixtures/rewards/heldout/variants/<name>.ts` + `fixtures/rewards/heldout/index.ts`. 레지스트리가 이를 `fixture:rewards:heldout-<name>`으로 조합하며, 이름과 경로는 검증한다. 엔진 해시는 `src/`만 덮으므로 등록해도 해시가 바뀌지 않는다. 현재 인덱스는 **비어 있다** |
| `heldout freeze` | 엔진 버전·코드 해시, git head, 명세 해시, `service.ts`·`adapter.ts`·`reference-model.ts` 해시 기록 |
| `heldout seal` | 스위트, 인덱스, 각 변이체 파일 바이트에 대한 `sealHash`. 린트 발견, held-out이 아닌 대상, `authorship.independent ≠ true` 중 하나라도 있으면 거부(exit 1, 아무것도 쓰지 않음) |
| 안전 린트 | 허용 import(`'../../service.js'`) 외 import(여러 줄·re-export·부수효과 import 포함), 동적 코드, process/전역, 네트워크, 타이머, 비결정성, 공유 메모리, 프로토타입 변조, 명백한 무한 루프. **샌드박스가 아니며** 사람의 검토 체크리스트가 함께 필요 |
| `heldout verify` | 봉인 재계산, 봉인 범위, 엔진·명세·동결 픽스처 비교, 린트, held-out 조건. 모든 검사를 보고하며 중간에 멈추지 않음 |
| 봉인 벤치마크 | `benchmark --seal --freeze`: verify를 먼저 실행하고, 이번 실행이 실제로 읽은 스위트·명세가 봉인·동결된 것과 같은지도 확인. 하나라도 실패하면 셀을 하나도 돌리지 않고 exit 1 |
| 평가 표기 | manifest `evaluation.kind`: `held-out, sealed, first run` / `held-out, sealed, re-run #N (post-hoc)` / `held-out procedure dry run, not blind` / 공개 스위트 탐색적. 보고서 머리말과 CLI 출력도 이를 따른다. 봉인 실행 보고서에는 "독립적으로 쓴 것은 결함뿐이며, 명세·오라클·시나리오·생성기는 엔진 작성자의 것"이라는 문장이 들어간다 |
| 스위트 `authorship` | 작성자, 독립 여부, 읽은 자료 목록, 서약 문구(선택 필드) |
| 변이체 | M35–M42(봉인 해시, 엔진 동결 비교, 여러 줄 import 린트, 변이체 봉인 누락, 벤치마크 관문, 재실행 계수, 독립성 요건, 드라이런 표기). 신규 테스트 35개 |

### 15.3 작업 중 발견해 고친 결함
- 린트가 여러 줄 import(`} from 'node:fs'`)를 놓쳤다. 줄 단위 `from '<spec>'` 검사로 수정하고 M37로 고정했다.
- `seal`/`verify`는 cwd를, `freeze`는 패키지 루트를 기준으로 경로를 해석했다. 이제 패키지 파일은 루트 기준, 사용자 경로는 cwd 기준으로 통일했다.
- 벤치마크가 스위트를 두 번 읽었다(검증용, 실행용). 그 사이에 파일이 바뀌어도 검출하지 못했으므로, 실행 시점의 스위트·명세 해시를 봉인·동결 값과 대조하도록 했다.
- CLI 텍스트 출력이 항상 "(exploratory, non-blind)"를 찍었다. 이제 평가 종류를 출력한다.
- 재실행 번호가 첫 재실행을 `#2`로 표기했다. `#1`로 고쳤다.

### 15.4 검증 (실제 실행)
- `pnpm check`: exit 0, **25 files, 299 tests** (신규 35개; 드라이런 표기 검증은 기존 테스트 안에 추가).
- 엔진 자기 변이: **42/42 killed** (invalid 0).
- CLI 드라이런(테스트로 고정): freeze → (공개 스위트 seal 거부, 파일 미생성) → `--allow-public` seal → verify 0 → 봉인 벤치마크 실행(`held-out procedure dry run, not blind`) → 스위트 1바이트 변조 후 벤치마크 exit 1, 벤치마크 디렉터리 미생성. 같은 출력 파일로 freeze를 다시 하면 덮어쓰지 않고 exit 3.

### 15.5 도구가 보장하지 않는 것 (명시)
- **블라인드 여부와 순서**: 동결이 제출물 열람보다 먼저였는지, 작성자가 무엇을 읽었는지는 검증할 수 없다. 이는 절차(동결 파일을 먼저 커밋, 봉인 해시를 외부 채널로 먼저 공개)와 작성자 서약에 의존한다. 두 타임스탬프 비교는 둘 다 자기 보고라 거짓 안심만 준다고 보고 넣지 않았다.
- **재실행 계수**: 출력 디렉터리 기준이다. `--out`을 바꾸면 0부터 다시 센다. 따라서 모든 실행을 공개하는 것이 절차 요건이다.
- **격리**: 제출 코드는 엔진과 같은 프로세스에서 실행된다. 린트와 사람 검토는 실수로 생기는 위험을 줄일 뿐, 악의적인 코드를 안전하게 만들지 않는다.

### 15.6 남은 일
- 실제 독립 작성자를 구해 제출을 받는 것(사람의 일이며, 도구로 대신할 수 없다).
- 그 결과가 나온 뒤에야 §14.5-4(관측 모델 기반 생성)의 채택 여부를 판단한다.

## 16. 후속: 판정 신뢰성 감사 (브랜치 `m2/reliability-metrics`)

근거: ADR-0011, `docs/evidence/reliability-benchmark/`(manifest·results·report·CLI 출력), `docs/evidence/self-mutation.json`(48종).

### 16.1 왜 했나
§14.5에서 "BANRYE에만 있는 것은 판정의 신뢰성"이라고 썼지만, 벤치마크는 이를 같은 기준으로 재지 않았다.
- 재현 확인은 비교군마다 자체 로직으로 했다.
- 규칙 전환은 fast-check에만 집계했다.
- BANRYE는 "구조상 0"이라며 `null`로 두었다. 측정하지 않고 가정한 것이다.

### 16.2 변경 내용
벤치마크는 탐지된 모든 셀의 보고된 반례를 비교군과 무관하게 **같은 하네스·오라클로 직접 재실행**해 감사한다.

| 검사 | 방법 |
|---|---|
| 결정성 | 새 세션에서 두 번 재실행해 상태·위반 규칙·관측값 전체의 해시가 같은지 비교 |
| 예상 규칙 재현 / 예상 규칙만 위반 | 재실행이 선언된 규칙을 하나 이상 위반하는지, 선언되지 않은 규칙은 위반하지 않는지 |
| 원본 규칙 유지 | 반례가 자기 원본(축소 전) trace가 위반한 규칙을 계속 위반하는지(규칙 전환 여부) |
| 대조군 무위반 | 같은 행동 목록을 정상 대조군에 넣었을 때 아무 규칙도 위반하지 않는지 |
| 1-최소성 | 행동 하나씩 빼서 재실행했을 때 예상 규칙 위반이 사라지는지 |
| 실행되지 않은 꼬리 | 위반으로 멈춘 스텝 뒤에 남은, 실제로 실행되지 않은 행동. 이 꼬리를 잘라낸 뒤의 1-최소성도 따로 보고 |

- 대조군에서도 위반이 나오거나 재실행 결과가 달라지는 반례는 **유효성 문제(exit 1)**로 처리한다.
- B와 B2는 첫 실패 시 행동 목록을 기록하도록 바꿨다. 원본 규칙 비교에 필요하다.

### 16.3 작업 중 바로잡은 정의 오류
처음에는 "첫 위반 trial의 규칙"과 비교했다. 그러자 BANRYE가 3시드에서 37셀 중 2셀 규칙을 전환한 것처럼 나왔다. 원인은 이렇다. 예상 규칙이 둘인 결함(예: `duplicate-credit`의 INV-002와 INV-003)에서 BANRYE는 규칙별로 반례를 따로 만든다. 셀이 INV-002 반례를 골라, 다른 trial의 첫 위반 규칙인 INV-003과 비교한 것이다. 축소 중 전환이 아니라 측정 정의의 오류였다. 비교 대상을 "반례 자신의 원본 trace"로 고쳤다. 결과를 기록하기 전에 바로잡았으며, 그 과정을 ADR에 남겼다.

### 16.4 검증 (실제 실행)
- `pnpm check`: exit 0, **26 files, 306 tests**(신규 7개, 기존 벤치마크 테스트에 신뢰성 검증 추가).
- 엔진 자기 변이: **48/48 killed**(M43–M48 추가). M46(아무 규칙이나 원본 규칙으로 인정)은 처음에 살아남았다. 원본과 반례가 서로 다른 예상 규칙을 위반하는 실제 사례로 테스트를 보강한 뒤 kill됐다.
- 20시드 벤치마크: 57.5 s, exit 0, 유효성 문제 0건.
  - 탐지 결과는 B2 증거와 **완전히 같다**. 셀 1,960개가 시간 값과 감사 필드를 빼면 동일하다. 감사가 탐지를 바꾸지 않았다는 뜻이다.
  - manifest의 엔진 코드 해시가 커밋할 빌드와 같다(`sha256:ba524b48…`).

### 16.5 결과 (탐지 셀 기준, 20시드)
| 비교군 | 탐지 | 결정적 재현 | 원본 규칙 유지 | 대조군 무위반 | 1-최소 | 실행 안 된 꼬리 있음 | 꼬리 제거 후 1-최소 |
|---|---|---|---|---|---|---|---|
| A targeted | 220 | 220 | 220 | 220 | 220 | 0 | 220 |
| B fast-check | 178 | 178 | **171** | 178 | **56** | **122** | 178 |
| B2 fc 모델 | 193 | 193 | **192** | 193 | 192 | 0 | 192 |
| C BANRYE | 239 | 239 | 239 | 239 | 239 | 0 | 239 |
| C-seeded만 | 188 | 188 | 188 | 188 | 188 | 0 | 188 |
| C-no-shrink | 239 | 239 | 239 | 239 | 158 | 0 | 158 |

- **규칙 전환**: B 7건(`duplicate-credit` 6, `replay-after-conflict` 1), B2 1건, BANRYE 0건. BANRYE의 0건은 이제 가정이 아니라 측정값이다.
- **1-최소성**: B의 비최소 122건은 모두 실행되지 않은 꼬리 때문이다. 꼬리를 자르면 178/178이 1-최소다. 꼬리가 남는 이유(fast-check 축소 방식)는 검증하지 않았다. B2는 1건이 비최소다(`replay-after-conflict`). C-no-shrink는 축소를 끄면 1-최소성이 떨어짐을 보여 주며, 지표가 제대로 동작한다는 확인이기도 하다.
- 결정성, 예상 규칙 재현, 대조군 무위반은 모든 비교군이 100%다.

### 16.6 해석
1. **판정 신뢰성에서도 BANRYE의 차별점은 작다.** 측정된 차이는 규칙 전환(B 7/178 = 3.9%, B2 1/193 = 0.5%, BANRYE 0)과, 후처리로 쉽게 없앨 수 있는 실행 안 된 꼬리뿐이다.
2. **재현성·결정성·오탐 없음은 공유 부품의 성질이다.** B와 B2도 BANRYE의 하네스와 오라클 위에서 돌기 때문에, 이 세 지표로는 비교군을 구별할 수 없다. 다시 말해 이 가치는 "BANRYE 탐색"이 아니라 "BANRYE 하네스·오라클·증거 계층"에 있다. fast-check를 탐색기로 쓰더라도 이 계층 위에 올리면 같은 신뢰성을 얻는다.
3. 따라서 BANRYE를 설명하는 정확한 표현은 이렇다. "탐색 정책이 우월한 도구"가 아니라 **"승인된 명세에 묶인 판정·재현·증거 계층이며, 탐색기는 교체할 수 있는 부품"**이다. 이 결론은 공개 스위트에서 나온 탐색적 결과다.

### 16.7 남은 일
- held-out 스위트는 여전히 최우선이다(사람이 해야 하는 일). 다만 16.6의 결론에 따르면, held-out은 "BANRYE 탐색이 낫다"보다 **"명세 기반 targeted 시나리오가 다른 작성자의 결함에도 통하는가"**를 묻는 시험이다.
- 16.6-3에 맞춰, 탐색기를 교체 가능한 부품으로 정리하는 것(fast-check/B2 방식을 BANRYE 판정·증거 계층 위의 정식 전략으로 두는 것)을 검토한다. 채택은 held-out 이후에 측정해서 정한다.
- `results.json` 크기(20시드 2.7 MB)와 `verify.ts` 분리는 기존 부채로 남아 있다.

## 17. 후속: 탐색기를 교체 가능한 부품으로 (브랜치 `m2/pluggable-search`)

근거: ADR-0012, `docs/evidence/explorer-benchmark/`(manifest·results·report·CLI 출력), `docs/evidence/self-mutation.json`(51종).

### 17.1 왜 했나
§16에 따르면 BANRYE의 가치는 탐색이 아니라 판정·재현·증거 계층에 있다. 그런데 엔진의 탐색기는 하나(미리 생성한 행동 시퀀스)로 고정돼 있었다. 일부 결함에서 가장 강했던 모델 기반 생성은 B2 비교군 안에만 있었고, 실행과 축소도 fast-check가 직접 했다.

### 17.2 변경 내용
| 항목 | 내용 |
|---|---|
| Explorer 인터페이스 | seeded trial을 순서대로 만들고 엔진 하네스로 실행한 뒤, **실제로 실행된 행동 목록**과 trial 기록을 돌려준다. 판정·같은 규칙 축소·새 세션 재현·증거는 어느 탐색기를 쓰든 동일 |
| `sequence` 탐색기 | 기본값. 기존 생성기를 그대로 감쌌다. 동작 보존: 20시드 벤치마크의 기존 셀 1,960개가 §16 증거와 완전히 같다 |
| `model` 탐색기 | 도메인의 모델 명령을 시드 기반으로 64개씩 지연 샘플링하고, 단계형 하네스 위에서 실행한다. 각 명령은 관측한 상태를 보고 행동을 고른다. fast-check의 실행기와 축소기는 쓰지 않는다. B2도 같은 명령 실행 코드를 공유하도록 정리했다 |
| 선택 | `verify --explorer sequence|model`. 벤치마크 비교군 `C-model`, `C-model-only` 추가. 증거의 생성기 서술자에 선택 필드 `explorer: "model"` 추가(없으면 sequence이므로 이전 증거도 유효) |
| **기본값 유지** | 모델 명령은 공개 스위트를 본 뒤에 작성했다. 이 스위트로 기본값을 정하면 과적합이므로, 판단은 held-out 이후로 미룬다 |
| 변이체 | M49(배치 위치 무시), M50(탐색기 선택 무시), M51(실행 행동 기록 누락). 신규 테스트 7개 |

### 17.3 작업 중 바로잡은 것
- 벤치마크 보고서 주석에 "`C-model-only`와 B2의 명령 스트림은 다르다"고 썼다. 실측해 보니 280셀 전부에서 첫 위반 trial이 같았다. 같은 시드에서 샘플링한 스트림이 fast-check 실행과 run 단위로 일치한 것이다. 주석을 "관측 결과이며 API 보장은 아님"으로 고치고 테스트로 고정한 뒤, 증거용 벤치마크를 다시 돌렸다. 요약 출력은 수정 전 실행과 동일했다.
- 지연 배치 테스트에는 처음에 빈틈이 있었다. 배치 위치(`path`)를 무시하는 버그가 있어도 두 실행이 똑같이 첫 배치를 반복하므로 통과했다. "두 번째 배치는 첫 배치와 다르다"는 검사를 추가했고, M49로 고정했다.

### 17.4 검증 (실제 실행)
- `pnpm check`: exit 0, **27 files, 313 tests**.
- 엔진 자기 변이: **51/51 killed**. 첫 실행에서 M34 하나가 invalid로 나왔다. B2 정리 과정에서 대상 코드가 `src/strategies/model.ts`로 옮겨 갔기 때문이며, 대상을 고친 뒤 kill됐다.
- 20시드 벤치마크(비교군 9개): exit 0, 유효성 문제 0건, manifest 기록 152 s. 엔진 코드 해시는 커밋할 빌드와 같다(`sha256:b60bcd17…`).

### 17.5 결과 (탐색적, 공개 스위트, 비블라인드)
| 비교군 | 탐지 셀 | 비고 |
|---|---|---|
| C-banrye (기본) | 239/260 | |
| **C-model** | **247/260** | C 대비 C-model만 탐지 12, C만 탐지 4, **p = 0.077** |
| B2 fc 모델 | 193/260 | |
| C-model-only | 193/260 | B2와 탐지가 셀 단위로 동일. 규칙 전환 0·비최소 0(B2는 각 1) |
| C-seeded-only | 188/260 | C-model-only와 23 대 28, p = 0.58 |

- 결함별 이득은 두 개다. `replay-after-conflict` 14 → 20/20, `cancel-overdraw` 5 → 7/20. 손실은 없다.
- `C-model-only`와 B2의 비교는 같은 명령, 같은 스트림에서 **실행기·축소기만 바꾼 실험**이 됐다. 탐지는 같고, BANRYE 쪽이 판정 신뢰성에서 약간 낫다. §16의 결론, 즉 가치는 판정 계층에 있다는 해석과 일치한다.

### 17.6 해석
1. 탐색기 교체는 이제 실제로 동작하는 구조다. 어떤 탐색기를 써도 같은 증거·재현·감사를 거친다.
2. C-model이 C보다 낫다는 근거는 **아직 없다**. p = 0.077로 유의하지 않고, 모델 명령은 결함을 본 뒤에 작성했다. 기본값은 바꾸지 않았다.
3. held-out 스위트가 나오면 C-banrye와 C-model을 함께 돌려 기본값을 정한다. 이 비교는 사전에 등록한 실험이 된다.

### 17.7 남은 일
- held-out 스위트: 사전 등록 비교(C-banrye 대 C-model)가 추가됐다.
- `results.json` 크기(9개 비교군 20시드 3.5 MB)와 `verify.ts` 분리는 기존 부채로 남아 있다.

## 18. 후속: 부채 정리 (브랜치 `m2/debt-cleanup`)

### 18.1 `verify.ts` 분리 (부채 4 해소)
`application/verify.ts`(565줄)에는 계획·실행·집계·반례 구성·보고·영속화가 한 함수에 섞여 있었다. 단계별로 나눴다.

| 모듈 | 책임 |
|---|---|
| `application/trial-plan.ts` | 트라이얼 계획(`planTrials`)과 실행(`executePlan`: 중단·시간·정지 정책), `ABNORMAL` |
| `application/finding.ts` | 규칙별 반례 구성: 같은 규칙 축소 + 새 세션 재현, `SHRINKER` |
| `application/verify-report.ts` | 규칙별 판정 집계, 실행 상태 결정, `report.json` 구성(순수 함수) |
| `application/verify.ts` (약 230줄) | 설정 검사 → 계획 → 실행 → 반례 → 보고 → 증거 기록의 순서만 담당 |

- 공개 API(`runVerification`, `VerifyRequest`, `VerifyOutcome`)와 증거 스키마는 바뀌지 않았다.
- 계획 단계 건너뜀과 실행 단계 건너뜀은 이전과 같은 순서로 합쳐 보고한다. 이를 지키는지 변이 M53·M54로 확인한다.
- 실행 상태 결정을 옮겼으므로 M19·M22의 대상 파일을 `verify-report.ts`로 바꿨다(변이 문자열은 동일).

### 18.2 `results.json` 크기
측정 결과, 크기의 약 40%가 들여쓰기 공백이었다. git은 파일당 약 40–55 KB로 압축해 저장하므로, 실제 부담은 저장소 용량이 아니라 작업 트리 크기와 커밋 diff 줄 수(15만 줄)였다.
- `cells`를 한 줄에 한 셀로 쓰는 `stringifyRows`/`writeJsonRowsExclusive`를 추가했다(`evidence/store.ts`). 나머지 필드는 기존처럼 들여쓴다.
- 데이터는 그대로이고 공백만 다르다. 해시 방식이 canonical-json이므로 해시도 변하지 않는다. 속성 기반 테스트(`tests/unit/json-rows.test.ts`)가 "다시 파싱하면 `JSON.stringify` 결과와 같고 canonical 해시가 같다"를 확인한다. M52(마지막 행 누락)로 이 테스트를 검증한다.
- 셀 내용을 줄이지는 않았다. 축소 반례와 감사 기록은 셀별 판정의 근거라서 남긴다.
- 기존 증거 파일은 다시 쓰지 않았다.

| | 이전(`explorer-benchmark`) | 이후(`debt-cleanup-benchmark`) |
|---|---|---|
| 크기 | 3.70 MB | 2.22 MB |
| 줄 수 | 149,879 | 4,166 |
| gzip | 54 KB | 40 KB |

### 18.3 동작 보존 확인
같은 설정(공개 스위트, 20시드, 9개 비교군)으로 벤치마크를 다시 돌렸다(`docs/evidence/debt-cleanup-benchmark/`, 엔진 해시 `sha256:a21f3f2a…`가 이 커밋의 빌드와 일치).
- 2,520셀 전부 같았다(`msToDetection`·`durationMs` 제외).
- 증인 검사, 짝 비교, 시간 항목을 뺀 집계도 같았다.
- 탐지 수치는 §17과 같다(C-model 247, C-banrye 239, …).

### 18.4 검증
- `pnpm check`: 28개 파일, 317개 테스트 통과.
- 자기 변이: 55/55 검출(신규 M52–M55).

### 18.5 남은 부채
- 3(`report.trials.list` 무제한 증가), 5, 6, 7 유지. 축소 시도 분포는 아직 기록하지 않는다.

### 18.6 증거의 절대 경로
- **발견**: manifest의 `spec.path`(실행·벤치마크)와 `suite.path`가 사용자가 입력한 경로를 해석한 절대 경로로 기록됐다. 이 때문에 로컬 사용자 디렉터리가 증거에 들어갔다.
- **수정**: `recordedPath(root, path)`를 추가해 이제 패키지 루트 기준 상대 경로(`/` 구분자)로 기록한다. 루트 밖의 파일도 `../` 형태로만 남고 절대 위치는 기록하지 않는다. 증거는 입력을 콘텐츠 해시로 식별하므로 경로는 이름표일 뿐이고, 재현에는 영향이 없다. M55가 이 동작을 검증한다.
- **기존 증거**: 이미 커밋된 증거(M1·M2 전사, 벤치마크 manifest·CLI 출력 등)는 원본 보존 원칙에 따라 다시 쓰지 않았다. 해당 파일과 git 기록에는 로컬 경로(사용자 이름 포함)가 남아 있다. 기록을 다시 쓰면 커밋 해시를 참조하는 문서와 증거가 끊긴다.
- 이 보고서 머리말의 저장소 경로는 증거가 아닌 서술이라 "저장소 루트"로 고쳤다.

## 19. M2 완료 판정과 LLM 작성 held-out 예비 시험 (브랜치 `m2/llm-pilot`)

### 19.1 M2 게이트 판정
핸드오프 07 §12의 M2 게이트는 "실제 공개 비교 보고서, held-out 프로토콜 문서화, 근거 없는 우월성 주장 없음"이다.

| 게이트 항목 | 상태 | 근거 |
|---|---|---|
| 실제 공개 비교 보고서 | **충족** | `docs/evidence/m2-benchmark/`부터 `debt-cleanup-benchmark/`까지. 비교군 9개, 20시드, paired 검정 |
| held-out 프로토콜 문서화 | **충족** | `docs/heldout/README.md`, ADR-0010·0013. 봉인·동결·검증 도구까지 구현 |
| 근거 없는 우월성 주장 없음 | **충족** | 모든 보고서가 탐색적·비맹검으로 표기됨. 기본 탐색기 교체도 held-out 이후로 미룸 |

**M2는 완료로 판정한다**(자체 평가. 소유자 결정: 2026-12-14).

게이트에 포함되지 않아 열려 있는 항목:
- **독립 작성자의 held-out 실행**: 우월성 주장(핸드오프 06의 제품 게이트 가설)에 필요하다. M2 게이트 항목은 아니다.
- **명세의 독립 검토**: 핸드오프 06 §9. 사람의 검토가 필요하다.
- **비교군 D/E(LLM 에이전트)**: 모델 접근과 예산 승인이 없어 차단 상태다.
- **축소 시도 분포 진단**: 일부만 구현됐다.

M3(격리 러너, 실제 대상)는 아직 시작하지 않았다.

### 19.2 LLM 작성 held-out 예비 시험 (ADR-0013)
**절차** (커밋 순서가 곧 시간 순서다):
1. `186005e`: 비독립 작성자 모드를 추가했다.
2. `92e32c0`: 엔진을 동결했다(`heldout/freeze.json`, 엔진 `sha256:1b0fa53b…`).
3. 작성자 작업: 새 서브에이전트(대화 맥락 없음, 엔진 작성자와 같은 모델 계열)가 허용 자료 7개만 든 별도 작업 공간에서 결함 9개와 스위트를 작성했다. 코드는 한 번도 실행하지 않았다.
4. `5372893`: 받은 파일을 그대로 커밋했다. 보고된 해시와 일치했고, 정적 검사 결과는 0건이었다.
5. 소유자가 코드를 검토하고 실행을 승인했다.
6. `d087a43`: 봉인했다(`sha256:542affa5…`). 검증 8항목은 모두 ok였다.
7. 20시드로 1회 실행했다.

증거: `docs/evidence/heldout-llm-pilot/`. 라벨은 `held-out, sealed, non-independent author, first run`이다.

**타당성**: 9개 결함의 재현 예시(witness)가 모두 유효했다. 대조군 오탐은 0/180, 예상 밖 규칙 위반은 0건이다. 종료 코드는 0이다.

| 비교군 | 탐지 | 비율 (95% CI) | 공개 스위트(§17) |
|---|---|---|---|
| C-banrye | 122/180 | 67.8% (60.6–74.2) | 91.9% |
| C-model | 121/180 | 67.2% (60.1–73.7) | 95.0% |
| B-fastcheck | 81/180 | 45.0% (37.9–52.3) | 68.5% |
| A-targeted | 80/180 | 44.4% (37.4–51.7) | 84.6% |
| C-seeded-only | 78/180 | 43.3% (36.3–50.6) | 72.3% |
| B2-fc-model | 73/180 | 40.6% (33.7–47.9) | 74.2% |
| C-model-only | 73/180 | 40.6% (33.7–47.9) | 74.2% |

결함별 탐지(20시드 중; C / B / B2 / C-model):

| 결함 | 결과 |
|---|---|
| cancel-b | 20 / 0 / 1 / 20 |
| cancel-c | 20 / 4 / 19 / 20 |
| redeem-a | 20 / 18 / 0 / 20 |
| redeem-c | 20 / 20 / 9 / 20 |
| ledger-a | 20 / 20 / 15 / 14 |
| earn-a | 11 / 4 / 18 / 18 |
| idem-a | 6 / 8 / 1 / 0 |
| cancel-a | 5 / 5 / 8 / 7 |
| redeem-b | **0** / 2 / 2 / 2 |

**해석**
1. **공개 스위트 수치는 부풀려져 있었다.** 엔진을 만들 때 보지 않은 결함에서 C의 탐지율은 91.9%에서 67.8%로 떨어졌다. 모든 비교군이 비슷한 폭으로 떨어졌다. 공개 스위트 결과를 일반화 근거로 쓰지 말라는 기존 경고가 수치로 확인됐다.
2. **C가 기준선보다 높은 이유는 targeted 시나리오다.**
   - C와 B의 짝 비교는 52 대 11(p = 1.7e-7)이다.
   - 탐색만 비교하면 차이가 사라진다. C-seeded-only는 43.3%로 B 45.0%, B2 40.6%와 유의한 차이가 없다.
   - A가 4개 결함을 20/20으로 잡았다. 그 시나리오는 작성자와 같은 모델 계열이 썼으므로, 이 이득은 공유된 사고방식에 따른 편향과 분리할 수 없다.
   - 제품 게이트 가설(가장 강한 기준선보다 15%p 이상)을 수치로는 넘었다(+22.8%p). 그러나 **우월성 근거로 쓰지 않는다.**
3. **모델 탐색기의 이점은 재현되지 않았다.** C와 C-model의 짝 비교는 16 대 15, p = 1.0이다. 공개 스위트에서 보인 차이(247 대 239)는 사라졌다. 기본 탐색기는 `sequence`로 유지한다(§17.6의 사전 결정과 일치한다).
4. **약점이 드러났다.**
   - `redeem-b`: C는 20시드 모두 놓쳤다. 조회 뒤 잔액이 바뀐 다음 사용하는 순서가 필요하다.
   - `idem-a`: 서로 다른 요청 키 5개 이상 뒤에 가장 오래된 키를 재전송해야 한다.
   - `cancel-a`: 0 < 잔액 < 적립액 상태에서 취소해야 한다.
   - 공통점은 조건이 여러 단계에 걸쳐 있고 생성기가 그 상태에 드물게 도달한다는 것이다.
5. **판정 신뢰성은 그대로였다.** BANRYE 비교군은 모든 반례에서 결정성·재현·대조군 무결·1-최소가 100%였다. B는 규칙 전환 3건, 실행되지 않은 꼬리 53건이었다.

**한계**
- 작성자는 독립이 아니다(같은 모델 계열).
- 작업 공간 격리는 지시로만 보장된다. 파일 전달은 엔진 작성자가 했다.
- 작성자가 읽은 도메인 문서에 공개 결함 이름이 나와 있다. 작성자는 같은 방식을 피했다고 진술했지만 영역은 겹친다(earn-a·idem-a·cancel-a).
- 결함 9개는 서로 독립적인 표본이 아니다.

**다음 원칙**: 이 결함들은 이제 엔진 작성자에게 공개됐다. 위 약점을 보고 생성기를 고치면 같은 봉인에 대한 재실행은 자동으로 `re-run #N (post-hoc)`로 표시된다. 개선 효과는 새 held-out(가능하면 사람 작성자)으로만 판단한다.

**실행 후 테스트 수정 1건**: `tests/integration/cli.test.ts`의 inspect 테스트는 "등록된 대상 = 공개 스위트"를 가정하고 있었다. held-out 변형을 등록하면 이 가정이 깨지므로, 기대값을 "공개 스위트 + 등록된 held-out 변형"으로 고쳤다. 엔진 코드는 바뀌지 않았다(엔진 해시가 동결 값 `sha256:1b0fa53b…`와 같다). 검증 결과: `pnpm check` 320개 통과.

## 20. 생성기 v2(ADR-0014)와 LLM 작성 held-out 예비 시험 2차 (브랜치 `m2/generator-v2`)

### 20.1 생성기 v2
예비 시험 1차에서 약점이 드러났다(§19.2). 그래서 탐색 생성기에 일반 원칙 세 가지를 넣었다.
- **개체 집중**: 시행마다 초점 계정 하나를 정한다.
- **긴 꼬리 요청 키**: k4–k8을 드물게 섞는다.
- **조회 비중 확대**: 조회 가중치를 3으로 올렸다.

v1은 비트 단위로 그대로 재현되도록 남겼다(고정 해시 유지).

동결(`heldout/freeze-v2.json`, 엔진 `sha256:157d588f…`)은 2차 작성자가 작업을 시작하기 전에 했다.

v2를 기본으로 두고 측정한 결과(엔진 `157d588f…`):

| 측정 | 비교 | 탐지 수 | 짝 비교(불일치 쌍) | p | 증거 |
|---|---|---|---|---|---|
| 공개 스위트, 회귀 확인 | C vs C-gen-v1 | 246 vs 239 | 10 vs 3 | 0.092 | `docs/evidence/generator-v2-public/` |
| 공개 스위트, 회귀 확인 | C-seeded-only vs C-seeded-v1 | 207 vs 188 | 28 vs 9 | 0.0026 | 같은 곳 |
| 예비 시험 1차 재실행(post-hoc, 진단용) | C vs C-gen-v1 | 122 vs 122 | — | — | `docs/evidence/generator-v2-pilot1-rerun/` |
| 예비 시험 1차 재실행(post-hoc, 진단용) | seeded | 82 vs 78 | — | p = 0.68 | 같은 곳 |

1차 재실행에서는 v2를 만든 계기가 된 결함들(redeem-b 3 vs 0, idem-a 2 vs 6, cancel-a 6 vs 5)에서도 효과가 없었다.

### 20.2 예비 시험 2차: 절차
1. `bd02c06`: 엔진을 동결했다.
2. 작성자 작업: 새 서브에이전트(엔진 작성자와 같은 모델 계열, 비독립)가 허용 자료만 보고 결함 10개를 작성했다. 코드는 실행하지 않았다.
3. `164338b`: 받은 그대로 커밋했다. 해시가 일치했다.
4. 소유자가 검토하고 실행을 승인했다.
5. `32da5b2`: 봉인했다(`sha256:7f86d83a…`). 검증 8항목은 모두 ok였고, 엔진이 동결 값과 같음을 확인했다.
6. 20시드로 1회 실행했다.

라벨은 `held-out, sealed, non-independent author, first run`이다. 증거: `docs/evidence/heldout-llm-pilot2/`.

**타당성**: witness는 10/10 유효했다. 대조군 오탐은 0/220이고, 예상 밖 규칙 위반은 0건이다.

**사전에 확인한 사실**: 10개 중 6개가 1차 결함과 거의 같다. 같은 모델 계열의 작성자는 같은 결함으로 수렴한다. 그래서 결과를 둘로 나눠 본다.
- 겹침 6개: balance-cache, token-usage, idempotency-cache, partial-reversal, failure-audit, releases-earn-key.
- 새 결함 4개: token-catalog-cache, ledger-dedupe-consecutive, redeem-dust-sweep, entry-ids-per-store.

### 20.3 예비 시험 2차: 결과

| 비교군 | 전체(200) | 겹침 6개(120) | 새 결함 4개(80) |
|---|---|---|---|
| C-banrye (v2) | 80 (40.0%) | 62 | **18** |
| C-gen-v1 | 90 (45.0%) | 59 | 31 |
| C-model | 93 (46.5%) | 70 | 23 |
| B-fastcheck | 74 (37.0%) | 38 | **36** |
| C-seeded-v1 | 75 (37.5%) | 40 | 35 |
| C-seeded-only (v2) | 67 (33.5%) | 41 | 26 |
| B2-fc-model | 65 (32.5%) | 41 | 24 |
| A-targeted | 40 (20.0%) | 40 | 0 |

짝 비교(정확 부호 검정, 양측):

| 비교 | 범위 | 불일치 쌍 | p |
|---|---|---|---|
| C vs B | 전체 | 38 vs 32 | 0.55 |
| C vs B | 겹침 | 31 vs 7 | 1.2e-4 |
| C vs B | 새 결함 | **7 vs 25** | **0.0021** |
| C vs C-gen-v1 | 전체 | 17 vs 27 | 0.17 |
| C vs C-gen-v1 | 새 결함 | 6 vs 19 | 0.015 |
| C-seeded-only vs C-seeded-v1 | 전체 | 32 vs 40 | 0.41 |
| C-seeded-v1 vs B | 전체 | 33 vs 32 | 1.0 |
| C-gen-v1 vs B | 새 결함 | 9 vs 14 | 0.41 |

판정 신뢰성: BANRYE 비교군은 모든 반례에서 결정성, 재현, 대조군 무결, 1-최소가 100%였다. B는 규칙 전환 1건, 실행되지 않은 꼬리 44건, 1-최소 30/74였다.

### 20.4 해석
1. **v2는 개선이 아니다.** 사전 규칙(ADR-0014: C-seeded-v1보다 나아지지 않으면 v1로 복귀)에 따라 **기본 생성기를 v1으로 되돌렸다.**
   - 새 결함에서는 오히려 나빠졌다. 차이 대부분은 매장 두 곳이 필요한 `p2-entry-ids-per-store`(9 vs 19)에서 나왔다. 초점 계정에 집중하면서 개체 간 폭이 줄었다.
   - v2는 `C-gen-v2`/`C-seeded-v2` 비교군으로 남겼다.
   - 이 전환은 첫 실행이 끝난 뒤의 엔진 변경이므로, 같은 봉인에 대한 이후 실행은 post-hoc이다.
2. **새 결함에서 BANRYE 탐색은 fast-check를 앞서지 못한다. 이것이 이번 시험의 핵심 결론이다.**
   - v1 기준 탐색만 비교하면 C-seeded-v1과 B가 33 vs 32로 같다.
   - C 전체(v1)도 새 결함에서는 B와 유의한 차이가 없다(9 vs 14).
   - C가 B를 앞선 것은 겹침 결함뿐이다. 그 이득은 같은 모델 계열이 쓴 targeted 시나리오(A가 2개 결함을 20/20으로 잡음)에서 나왔다.
   - 1차와 2차를 합쳐 보면, BANRYE의 탐지 우위는 작성자와 사고방식을 공유하는 시나리오에 기대고 있고, 탐색 알고리즘 자체의 우위는 관측되지 않았다.
3. **차별점은 판정의 질이다.** 반례 품질(재현, 최소성, 규칙 유지, 꼬리 없음)은 두 시험 모두에서 일관되게 기준선보다 낫다. 현재 상품 가치의 근거는 탐지율이 아니라 여기에 있다.
   - 신뢰할 수 있는 판정과 증거;
   - 격리 실행(§21);
   - 명세 기반 시나리오.
4. **남은 약점.** balance-cache(1차 redeem-b와 같은 유형)는 3/20, idempotency-cache는 0/20으로 여전히 낮다. 여러 단계에 걸친 상태 조건은 무작위 탐색으로 잘 닿지 않는다.
   - 다음 후보는 생성기 가중치 조정이 아니다. 명세에서 상태 조건을 도출해 그 상태로 유도하는 방식(coverage-guided 또는 명세 기반 상태 목표)이다.
   - 판단은 다시 새 held-out으로 한다.

### 20.5 한계
- 작성자가 비독립이다. 1차와 같은 모델 계열이고, 결함 6개가 1차와 겹친다.
- 결함 10개는 독립 표본이 아니다. p값은 서술용이며 다중 비교를 보정하지 않았다.
- 우월성 주장에는 쓸 수 없다. 사람 작성자의 held-out이 여전히 필요하다.

### 20.6 v1 복귀 검증
- `DEFAULT_PROFILE = 'v1'`로 되돌렸다. 기본 스트림이 v1 고정 해시와 같고 descriptor에 profile 필드가 없다는 테스트를 추가했다.
- M59는 "기본이 조용히 v2로 바뀜"을 잡는 변이로 바꿨다.
- 테스트 324개 통과. M59–M61 변이는 모두 제거됐다.

## 21. M3: 격리 컨테이너 러너 (브랜치 `m3/isolated-runner`, ADR-0015)

### 21.1 왜 했나
M0–M2는 저장소 안의 합성 fixture만 같은 프로세스에서 실행했다. 상품이 되려면 남이 만든 서비스, 즉 신뢰할 수 없는 코드를 검증해야 한다. 그래서 핸드오프 05가 M3 전제로 요구한 격리 조건을 구현했다. 언어에 묶이지 않도록 HTTP/JSON으로 접근한다.

### 21.2 구성
- **대상 매니페스트** `banrye.target/v1`
  - strict 스키마다. mounts·env·privileged·network·capAdd·headers 같은 필드는 거부한다.
  - 주소는 loopback만 허용한다.
- **승인** `banrye target approve --manifest … --by …`
  - 매니페스트와 빌드 컨텍스트 전체의 해시에 묶인다.
  - 해석할 때와 어댑터를 만들 때 두 번 확인한다. 1바이트만 바뀌어도 거부한다.
  - 교체할 때 이전 기록을 보존한다.
- **빌드**: 일회용 복사본에서 `--network none --pull=false`로 빌드한다. 베이스 이미지는 로컬에 미리 있어야 한다.
- **포드**
  - 대상 컨테이너는 `--network none`이다.
  - 신뢰된 어댑터 shim(`runner/shim`, Python 표준 라이브러리만 사용)은 대상의 loopback만 공유한다.
  - 엔진과 shim은 stdio JSON Lines(`banrye.target-protocol/v1`)로 통신한다.
  - 두 컨테이너 모두 `--read-only`, `/tmp` tmpfs(noexec), uid 65534, `--cap-drop ALL`, no-new-privileges, pids/memory/cpu 제한, `--ipc none`이 걸린다. 마운트·환경변수·포트는 없다.
- **수명주기**
  - 세션마다 reset하고, 하네스의 fresh-state guard가 매번 확인한다.
  - 다음 경우 포드를 폐기한다: 타임아웃, 출력 한도 초과, 잘못된 출력, 중단, close 시점에 진행 중인 단계.
  - 사용 후 `dispose()`를 호출한다. 프로세스 종료와 SIGINT·SIGTERM·SIGHUP에는 라벨 기준으로 정리한다.
- **거부**: verify는 run 디렉터리를 만들기 전에 docker 데몬을 확인한다. 실패하면 종료 코드 3이고, in-process로 대신 실행하는 경로는 없다.
- **증거**
  - ref는 `container:<패키지 루트 기준 경로>`다.
  - `target.execution: "container-isolated"`를 기록한다.
  - content hash는 매니페스트, 빌드 컨텍스트, shim을 포함한다. replay는 승인과 해시를 다시 확인한다.
- **예제**
  - `examples/rewards-http/`: `docs/rewards-domain.md`만 보고 작성한 Python 서비스. correct와 `duplicate-credit` 두 매니페스트가 있다.
  - `tests/containers/misbehaving/`: 응답 지연, 과대 응답, 비JSON 응답을 내는 테스트 전용 대상.

### 21.3 작업 중 바로잡은 것
- **source hash의 순환**: 매니페스트와 승인 파일이 빌드 컨텍스트 안에 있으면 승인 파일이 해시를 바꾼다. 빌드 컨텍스트를 `service/` 하위로 분리했다.
- **심볼릭 링크**: 소스 목록이 `statSync`를 써서 링크를 따라갔다. `lstatSync`로 바꾸고 링크와 특수 파일을 거부한다.
- **정리 누락(실제 결함)**: 변이 실행 중 대상 컨테이너가 남는 것을 발견했다(M72 변이 실행, vitest 워커 종료).
  - 원인: Node는 SIGINT·SIGTERM으로 끝날 때 `exit` 이벤트를 내지 않는다. CLI를 Ctrl-C로 멈추면 컨테이너가 남았다.
  - 수정: 신호 처리기에서 동기 정리를 한 뒤 같은 신호를 다시 보낸다.
  - 회귀 테스트: 빌드된 CLI를 자식 프로세스로 실행해 SIGINT와 SIGTERM으로 중단해 본다. 변이 M76으로 이 테스트가 결함을 잡는지 확인했다.
- **아키텍처 테스트**: child_process·process.env 금지 규칙을 없애지 않고 허용 목록으로 좁혔다.
  - spawn은 `src/runner/{docker,protocol}.ts`에서만, `docker` 바이너리만, 셸 없이 할 수 있다.
  - spawn할 때는 항상 `env: dockerEnv()`를 쓴다.

### 21.4 검증 (실제 실행, Docker 28 / Docker Desktop arm64)
**`tests/integration/container-runner.test.ts`** (실제 데몬 사용. docker나 베이스 이미지가 없으면 이유를 출력하고 skip):
- **종단 실행**: correct 대상 30회 시행에서 위반이 없었고, 종료 코드 0이다.
  - `duplicate-credit` 대상에서는 INV-002를 2동작으로 최소화했다.
  - 새 포드에서 replay해 재현됐다.
- **승인**: 다음 세 경우 모두 거부된다.
  - 미승인 대상;
  - 해석 뒤 소스가 바뀐 경우(어댑터 생성 시점에 거부);
  - 매니페스트만 바뀐 경우.
- **격리**: 모든 컨테이너의 HostConfig를 검사했다(네트워크, ReadonlyRootfs, CapDrop, Privileged, SecurityOpt, Binds/Mounts, User, Env).
  - 대상 내부에서도 확인했다: uid가 65534이고, 1.1.1.1:53·host.docker.internal·DNS로 나갈 수 없다.
  - docker.sock, 루트 쓰기, ~/.ssh가 모두 없고, 호스트 환경변수 canary가 보이지 않는다.
- **오작동 대상**
  - 응답 지연, 3 MiB 응답, 비JSON 응답은 해당 단계의 target error가 된다. 이때 포드는 유지된다.
  - 200 KB 관측(한도 64 KiB)은 채널을 끊고 포드를 정리한다.
  - close 때 진행 중인 단계나 중단된 세션이 있으면 포드를 폐기하고, 다음 세션은 새 포드에서 시작한다.
- **채널**: 무응답 시 타임아웃, 비JSON 출력, 한도 초과 줄을 실제 docker 프로세스로 확인했다.
- **CLI**: SIGINT·SIGTERM으로 중단해도 컨테이너가 남지 않는다.
- **데몬 불가**: `DOCKER_HOST`를 잘못 지정하면 ConfigError가 나고 run 디렉터리를 만들지 않는다.

**`tests/unit/runner-docker.test.ts`**: docker 없이도 플래그를 정적으로 검사한다(환경변수 허용 목록, 금지 플래그, 빌드 인자).

**결과**
- `pnpm check`: 테스트 347개 통과.
- 자체 변이 **76/76 제거**: 러너 변이 M62–M76 15개를 추가했다(네트워크, 읽기 전용, root, capability, 환경 상속, 빌드 네트워크, 승인 비교·재확인, strict 스키마, 출력 한도, 정리, 진행 중 포드 재사용, preflight, 채널 타임아웃, 신호 정리). 증거: `docs/evidence/self-mutation.json`.

### 21.5 M3 게이트 판정 (핸드오프 07)

| 게이트 항목 | 상태 | 근거 |
|---|---|---|
| 보안 음성 테스트(외부 연결 차단, 비밀 마운트 거부, 타임아웃, 정리) | **충족** | §21.4 |
| fixture 어댑터가 여전히 동작 | **충족** | 기존 테스트 전부 통과, fixture 경로는 바뀌지 않음 |
| 실제 테스트 환경 trace 1개 이상 재현(또는 재현 불가 명시) | **미충족** (작성 당시) → **2026-12-17 충족, §43** | 예제 HTTP 서비스로는 재현했지만, 이 서비스는 우리가 작성한 합성 대상이다. 작성 당시에는 실제 Pointo 테스트 환경이 없었다 |

M3 범위에 있지만 아직 하지 않은 것:
- **실제 Pointo 명세 워크숍과 소유자 승인**: 사용자가 참여해야 한다.
- **테스트 데이터 시딩**: reset 계약으로만 구현했다. 실제 DB 시딩은 대상 쪽 구현에 맡긴다.
- **동시성·원자성 검사**: 순차 실행만 지원한다.

**따라서 작성 당시 M3는 미완료였다.** 러너와 보안 조건은 갖췄고, 실제 대상 연결이 남아 있었다. (→ 2026-12-17 실제 대상 연결로 충족, §43)

### 21.6 한계 (해결하지 않고 명시)
- **격리 수준**: 컨테이너는 악성 코드 격리를 보증하지 않는다. Linux에서는 커널을 공유하고, Docker Desktop은 VM 경계를 하나 더한다.
- **데몬 권한**: 엔진의 docker 데몬 접근은 호스트 root에 준한다. rootless 구성은 아직 요구하지 않는다.
- **서비스 네트워크 없음**: 대상의 DB는 같은 이미지 안에 넣어야 한다.
- **어댑터와 쓰기 경로**: 어댑터는 HTTP/JSON만 지원한다. 쓰기 가능한 경로는 `/tmp`뿐이다.
- **강제 종료**: `kill -9`처럼 엔진이 강제 종료되면 컨테이너가 남을 수 있다. 라벨 `banrye.managed`로 찾아 지울 수 있지만, 전용 정리 명령은 아직 없다. (→ 2026-12-18 `banrye cleanup`으로 해결, §40·ADR-0027)
- **예제 승인**: 저장소 예제(`examples/rewards-http`)의 승인 기록은 소유자 결정이라 커밋하지 않았다. 테스트는 일회용 복사본을 "test-suite (not an owner approval)"로 승인해 사용한다.

## 22. 오라클 보강: INV-006·INV-007 (브랜치 `m3/oracle-review`)

### 22.1 경위
외부 리뷰(Astra)에서 오라클의 누락 세 가지를 찾았다. Astra는 각각을 회귀 테스트로 재현한 뒤 수정했다.
1. **INV-007 취소 대상**: 같은 금액의 적립 A와 B가 있을 때 A의 취소를 요청했는데 원장이 B를 되돌려도 통과했다. 이제 취소 원장의 `reverses`가 적립 시점에 관측된 A 행을 가리킬 때만 통과한다. 그 행을 하나로 특정할 수 없으면 inconclusive다.
2. **INV-007 잔액 부족**: 잔액이 부족한 첫 취소 요청에 `ok`를 돌려줘도 상태 변화가 없으면 통과했다. 이제 거부했거나, 이미 성공한 같은 요청을 재시도한 경우만 통과한다.
3. **INV-006 매장 격리**: 다른 매장의 원장 행을 entryId는 그대로 두고 내용만 고치면(예: tokenId 변경) 놓쳤다. 이제 행 내용 전체를 비교한다.

세 판정 모두 승인된 규칙 문장(spec v0.2.0의 INV-006, INV-007) 범위 안에 있다. 규칙은 바꾸지 않았다.

### 22.2 검토에서 추가로 고친 것
- **INV-006 순서 오탐 (Astra 수정이 새로 만든 문제)**
  - 다른 매장 원장을 배열 순서까지 비교했다. 그래서 조회만 한 단계에서 행 순서만 바뀌어도 위반이 됐다(직접 재현).
  - 도메인 계약은 원장 순서를 정하지 않는다. 정렬 없이 DB에서 읽는 실제 서비스라면 흔히 생길 일이다.
  - 이제 행 전체 내용의 다중집합으로 비교한다. 순서는 무시하고, 중복 행은 센다. 증거에는 달라진 행만 담는다. 이전에는 다른 매장 원장 전체를 담았다.
  - `docs/rewards-domain.md`에 "원장 순서는 계약이 아니다"를 명시했다.
- **INV-007 정상 분기의 `ok` 무효과 (원래 있던 문제, 2번과 같은 유형)**
  - 잔액이 충분한 첫 취소 요청에 `ok`만 돌려주고 아무것도 되돌리지 않아도 통과했다(직접 재현).
  - 이제 두 분기 모두 같은 원칙을 따른다: 효과 없는 `ok`는 같은 요청의 재시도일 때만 허용한다.
- **변이 M77–M81**: 새 판정 다섯 곳을 지키는 변이를 추가했다.
  - M77: 출처 ID 비교 제거
  - M78: 원장 내용 비교 제거
  - M79: 잔액 부족 분기에서 재시도 조건 제거
  - M80: 순서까지 비교
  - M81: 정상 분기의 `ok` 무효과 허용
- **오라클 설명과 도메인 문서**를 새 판정에 맞게 고쳤다.

### 22.3 검증
- `pnpm check`: 테스트 358개 통과. 컨테이너 통합 테스트를 포함하고, 남은 컨테이너는 0개다.
- 결함 스위트 3개(공개 13개, 1차 9개, 2차 10개, 1시드, C·B 비교군):
  - witness가 모두 유효하다.
  - 대조군 오탐과 예상 밖 규칙 위반은 0건이다.
  - 그러므로 새 판정이 정상 서비스를 위반으로 몰지 않고, 기존 결함의 판정 규칙도 바꾸지 않는다.
- 자체 변이 캠페인: 결과는 §22.5.

### 22.4 기존 증거와의 관계
- **엔진 해시가 바뀐다.**
  - 이 커밋 이후 1차·2차 봉인에 대한 실행은 모두 `re-run #N (post-hoc)`이다.
  - 이전 run의 finding은 엔진 해시가 달라 정확 재현(replay)이 차단된다. 의도된 동작이다.
- **§16–§21의 수치는 보강 전 오라클로 계산했다.**
  - 판정이 엄격해졌을 뿐이므로, 그때의 탐지는 여전히 탐지다.
  - 다만 보강 후에는 일부 셀에서 더 일찍 잡거나 inconclusive가 생길 수 있다. 같은 수치로 직접 비교하지 않는다.
- **오라클 ID는 `@1`을 유지했다.**
  - 판정 의미는 바뀌었다. 하지만 증거는 엔진 해시로 구분되고, ID를 올리면 명세 해시와 승인 기록까지 바뀐다.
  - 실제 대상의 증거가 쌓이기 시작하면 오라클 버전 정책(ID와 의미의 대응)을 ADR로 정해야 한다.

### 22.5 자체 변이와 엔진 식별자
- 전체 캠페인 **81/81 제거**. 증거: `docs/evidence/self-mutation.json`.
- M76(신호 정리 비활성화) 실행이 일부러 남긴 컨테이너 2개는 캠페인이 끝난 뒤 지웠다.
- 보강 후 엔진 해시는 `sha256:6a1f576b…`이다. 2차 동결 값 `157d588f…`과 다르다.

### 22.6 2차 리뷰 (Astra) 반영
- **관측값 정규화**: 하네스가 모든 관측값에 적용하는 `canonicalizeState`가 이제 원장 행도 정렬한다. 이전에는 대상이 보고한 순서를 그대로 두었다.
  - 원장 순서만 바뀌어도 `stateChanged`가 변화로 판정했다. 그래서 INV-002(재시도)와 INV-008(거부 시 무변화)에서도 §22.2와 같은 오탐이 날 수 있었다. 이제 이 경로가 한곳에서 막힌다.
  - INV-006의 다중집합 비교는 정규화되지 않은 입력에 대한 방어로 남겼다.
  - 검토에서 정렬 키를 행 전체의 canonical JSON에서 (매장, entryId, 내용) 순으로 바꿨다. 증거에서 원장이 계정 순으로 섞여 보이지 않게 하기 위해서다. 키가 내용 전체를 포함하므로 판정에는 차이가 없고, 중복 행은 유지된다.
- **INV-007 미커밋 적립의 취소**: 대상 적립이 커밋된 적이 없는데 취소에 `ok`를 돌려주면, 상태 변화가 없어도 위반이다. 이전에는 not_applicable이었다.
- **변이**: M82(원장 정렬 제거)와 M83(미커밋 적립 취소의 `ok` 허용)을 추가했다. M80·M82·M83은 모두 제거된다.
- **검증**: `pnpm check` 360개 통과(컨테이너 포함). 결함 스위트 3개는 witness가 모두 유효하고, 대조군 오탐과 예상 밖 규칙 위반은 0건이다.

## 23. 커버리지 유도 탐색기 (브랜치 `m3/oracle-review-2`, ADR-0017)

### 23.1 왜 했나
두 번의 예비 시험(§19·§20)이 같은 결론을 냈다. 새 결함에서 BANRYE의 탐색은 fast-check 단독보다 낫지 않았다. 여러 단계에 걸친 상태 조건(조회 → 변화 → 사용, 0 < 잔액 < 적립액에서 취소, 오래된 키 재전송)에는 거의 도달하지 못했다. 가중치만 바꾼 v2는 실패했다. 기존 탐색기는 모두 앞선 시행이 무엇에 도달했는지 보지 않고 시행을 뽑는다.

### 23.2 구성
- **`guided` 탐색기**: 커버리지 유도 퍼징 방식이다.
  - **수집:** 시행마다 관측을 명세 기반 특징으로 바꾼다. 새 특징을 만든 시행, 또는 기존 특징을 더 짧게 만든 시행을 코퍼스에 넣는다.
  - **선택:** 드문 특징을 가장 짧게 가진 항목에 에너지를 더 준다(AFL의 favored 방식 + 희소도 스케줄링).
  - **변형:** 다음 시행은 대부분 코퍼스 항목을 1–3회 편집해 만든다. 편집은 관측 상태로 계산한 도메인 편집과 일반 편집(재전송 삽입, 새 동작 삽입, 연장, 접합, 삭제)이다. 처음 20%와 이후 5회에 1회는 새 시퀀스다.
  - **변하지 않는 것:** 예산은 다른 탐색기와 같다. 판정·축소·재현·증거도 그대로다.
- **도메인 훅(선택)**: `coverageFeatures`, `neighbourActions`. 판정에는 쓰지 않는다. 훅이 없으면 일반 특징과 일반 편집만 쓴다.
- **rewards 유도 정보**(`src/domains/rewards/guidance.ts`): 정책 문서의 가드와 개념에서 뽑았다(ADR-0017 §3).
- **선택 방법**: `verify --explorer guided`, 벤치마크 비교군 `C-guided`와 `C-guided-only`.

### 23.3 진단 과정 (작업 중 바로잡은 것)
- **첫 구현은 개선이 아니었다.** 공개 스위트 3시드에서 기존 탐색과 비슷하거나 낮았다.
  - 측정해 보니 100개 시행 중 약 66개가 코퍼스에 들어갔다. 선택 압력이 없었다.
  - 1:1 대응으로 바꿨다: 특징마다 가장 짧게 가진 항목 하나만 우대하고, 희소도로 에너지를 준다. 도메인 편집을 여러 개 쌓을 수 있게 했다.
- **"키 5개 이상"은 원천적으로 도달할 수 없었다.** 기존 생성기의 키 풀이 k1–k3뿐이기 때문이다.
  - "같은 동작을 새 키로 반복" 편집을 넣었다.
  - 구간 경계(4–7)에서 4와 5가 같은 특징이 되는 문제는 알려진 결함에 맞춰 바꾸지 않았다(ADR-0017 공개 항목).
- **정상 fixture에서 조건 도달 횟수**(20시드 × 100시행 = 2000회 중):

| 조건 | 기존 탐색 | guided |
|---|---|---|
| 0 < 잔액 < 적립액에서 취소 | 10 | 29 |
| 조회 → 변화 → 사용 | 21 | 82 |
| 키 5개 이상 | 0 | 0 |

### 23.4 결과 (사후 진단, 증거 `docs/evidence/guided-explorer/`)
1·2차 결함은 엔진 작성자가 이미 알고 있다. 따라서 아래 수치는 **사후 진단**이며 우월성 근거가 아니다.

**기본 예산** (시행 100개, 20시드; 짝 비교 = 불일치 쌍, 정확 부호 검정)

| 스위트 | B | C-seeded-only | C-guided-only | C | C-guided |
|---|---|---|---|---|---|
| 공개(260) | 179 | 188 | **205** | 239 | 238 |
| 1차(180) | 81 | 78 | **95** | 122 | **125** |
| 2차(200) | 73 | 75 | **86** | 87 | **101** |

| 비교 | 공개 | 1차 | 2차 |
|---|---|---|---|
| guided-only vs seeded-only | 25 vs 8, p = 0.005 | 33 vs 16, p = 0.02 | 36 vs 25, p = 0.20 |
| guided-only vs B | 35 vs 9, p = 1e-4 | 32 vs 18, p = 0.065 | 43 vs 30, p = 0.16 |
| C-guided vs C | 4 vs 5 | 12 vs 9 | 34 vs 20, p = 0.076 |

2차의 새 결함 4개만 보면 C-guided vs C가 25 vs 11, p = 0.029다. 차이 대부분은 `ledger-dedupe-consecutive`(18 vs 4)에서 나왔다.

**큰 예산** (시행 1000개, 10시드)

| 스위트 | B | C-seeded-only | C-guided-only | guided-only vs B | guided-only vs seeded-only |
|---|---|---|---|---|---|
| 공개(130) | 122 | 114 | **127** | 6 vs 1, p = 0.125 | 13 vs 0, p = 2e-4 |
| 1차(90) | 80 | 67 | **87** | 9 vs 2, p = 0.065 | 21 vs 1, p = 1e-5 |
| 2차(100) | 90 | 81 | **98** | 10 vs 2, p = 0.039 | 18 vs 1, p = 8e-5 |

- 기존 탐색은 예산을 늘려도 fast-check에 뒤처진다. 생성 다양성(키 k1–k3 등)에 한계가 있기 때문이다.
- `guided`는 예산이 늘수록 더 많이 잡는다.
  - `redeem-b`: 10/10 (B 6/10)
  - `p2-idempotency-cache-limit`: 10/10 (B 4/10)
- **판정 신뢰성**: guided의 모든 반례가 결정적이고, 재현되고, 1-최소이고, 실행되지 않은 꼬리가 없고, 대조군에서 깨끗했다. 대조군 오탐은 모든 실행에서 0이다.

### 23.5 해석과 한계
1. **결론:** 탐색 알고리즘 자체의 개선이 처음으로 일관되게 관측됐다. 세 스위트, 두 예산 모두에서 guided-only가 seeded-only와 B보다 높다. 하지만 설계에 약점 지식이 들어갔으므로, 결정은 새 held-out으로 한다. 기준은 ADR-0017에 미리 적어 두었다(3차 결함이 생기기 전).
2. **held-out 결함이 공개 결함과 같은 경우가 있었다.** 결함별 탐지 행이 모든 비교군에서 똑같은 쌍이 나왔다.
   - `cancel-overdraw` = `heldout-cancel-a` = `p2-cancel-partial-reversal`
   - `cancel-releases-tokens` = `heldout-cancel-b`
   - `heldout-earn-a` = `p2-cancel-releases-earn-key`

   같은 모델 계열의 작성자는 공개 결함과도 수렴한다. 3차에서는 작성자에게 기존 결함 목록(설명만, 엔진 결과 없음)을 주고 중복을 피하게 한다.
3. **남은 약점:**
   - `cancel-releases-tokens` 계열은 1000시행에서도 7/10이다.
   - 100시행에서 `cancel-overdraw` 계열은 guided(3/20)가 다른 비교군(5/20)보다 낮다.
   - 2차의 `redeem-balance-cache`는 1000시행에서 8/10이다.
4. **실제 대상 비용:** 컨테이너 대상은 시행당 약 45 ms다(§21). 1000시행은 약 1분이다. 상품의 기본 예산을 시간 기준으로 잡을지는 다음 결정이다.

### 23.6 검증
- `pnpm check`: 373개 통과(컨테이너 포함).
- 변이 M84–M89를 추가했다(코퍼스 미사용, 커버리지 피드백 무시, 도메인 편집 미적용, 새 키 반복 제거, 키 수 특징 제거, 경계 금액 제거). 전체 캠페인 결과는 §23.7.

### 23.7 자체 변이와 엔진 식별자
- 전체 캠페인 **89/89 제거**. 증거: `docs/evidence/self-mutation.json`.
- M76 실행이 일부러 남긴 컨테이너 2개는 지웠다.
- 엔진 해시는 `sha256:8322b3e8…`다. `docs/evidence/guided-explorer/`의 모든 매니페스트가 같은 해시를 기록하고 있다. 따라서 증거는 이 커밋의 코드로 만든 것이다.

## 24. LLM 작성 held-out 예비 시험 3차와 기본 탐색기 결정 (브랜치 `m3/pilot-3`)

### 24.1 절차
1. `1033eed`: 엔진을 동결했다(`heldout/freeze-v3.json`, 엔진 `sha256:8322b3e8…`, guided 포함).
2. `addc1ed`: 작성자에게 줄 기존 결함 목록을 커밋했다(`heldout/pilot3-prior-defects.md`). 공개 13개와 1·2차 19개를 행동 단위로 묶어 25항목이다. 엔진 결과는 넣지 않았다.
3. 작성자 작업: 새 서브에이전트(같은 모델 계열, 비독립)가 격리 작업공간에서 허용 자료 8개만 읽고 결함 9개를 작성했다. 코드는 실행하지 않았다.
4. `c14179f`: 받은 그대로 커밋했다. 해시 11개가 모두 일치했고, 작성자가 자료를 바꾸지 않았음을 확인했다. 안전 린트와 타입 검사는 깨끗했다.
5. 소유자가 검토하고 실행을 승인했다.
6. `229b889`: 봉인했다(`sha256:9db4939b…`). 검증 8항목은 모두 ok였다.
7. 20시드, 시행 100개로 1회 실행했다.

라벨은 `held-out, sealed, non-independent author, first run`이다. 증거: `docs/evidence/heldout-llm-pilot3/`.

**타당성**: witness 9/9 유효, 대조군 오탐 0, 선언되지 않은 규칙 위반 0.

**결함 분포**: 9개 중 6개가 취소 경로를 건드린다. INV-002가 주 규칙인 결함은 없다(작성자는 목록과 겹쳐서 뺐다고 밝혔다). 효과 수준에서 기존 결함과 닮은 것이 2개 있다: `p3-token-pool-recycle`(소비된 토큰 재사용, #13과 같은 효과), `p3-cancel-entry-amount`(원장과 잔액 불일치, #8과 같은 효과).

### 24.2 결과 (첫 실행, 100시행 × 20시드, 결함 셀 180개)

| 비교군 | 탐지 |
|---|---|
| C-model | 116 |
| C-model-only / B2-fc-model | 115 |
| C-no-retry | 114 |
| C-guided | 113 |
| B-fastcheck | 112 |
| C-guided-only | 111 |
| C-gen-v2 | 111 |
| C-seeded-v2 | 110 |
| C-banrye (현재 기본) | 102 |
| C-seeded-only | 96 |
| A-targeted | 80 |

결함별 탐지 시드 수(A = A-targeted, B = B-fastcheck, C = C-banrye):

| 결함 | A | B | C | seeded | guided-only | C-guided | C-model |
|---|---|---|---|---|---|---|---|
| p3-cancel-balance-rebuild | 20 | 14 | 20 | 9 | 18 | 20 | 20 |
| p3-cancel-declined-retry | 0 | 0 | 0 | 0 | 2 | 2 | 3 |
| p3-cancel-entry-amount | 20 | 20 | 20 | 20 | 20 | 20 | 20 |
| p3-cancel-global-earn-index | 20 | 20 | 20 | 20 | 20 | 20 | 20 |
| p3-cancel-request-lookup | 0 | 19 | 17 | 19 | 16 | 16 | 17 |
| p3-earn-amount-cap | 0 | 8 | 2 | 2 | 3 | 3 | 10 |
| p3-redeem-conflict-release | 20 | 20 | 20 | 19 | 18 | 20 | 20 |
| p3-redeem-pending-reversals | 0 | 5 | 2 | 3 | 8 | 4 | 5 |
| p3-token-pool-recycle | 0 | 6 | 1 | 4 | 6 | 8 | 1 |

### 24.3 사전 등록 기준 판정 (ADR-0017)

| 조건 | 결과 | 충족 |
|---|---|---|
| C-guided-only > C-seeded-only, 짝 부호 검정 p < 0.05 | 111 vs 96, 불일치 쌍 26 vs 11, p = 0.020 | 예 |
| C-guided-only ≥ B-fastcheck | 111 vs 112 (짝 22 vs 23, p = 1.0) | **아니오 (1셀 차)** |

**결정: 기본 탐색기는 `sequence`로 유지한다.** `guided`는 선택지로 남는다. 1셀 차이는 통계적으로 동률이지만, 기준은 실행 전에 정한 그대로 적용한다. 이 결과를 보고 기준을 고치지 않는다.

### 24.4 보조 측정 (사전 등록, 1000시행 × 10시드)
같은 봉인의 두 번째 실행이라 도구가 자동으로 `re-run #1 (post-hoc)`로 표시했다. 증거: `docs/evidence/heldout-llm-pilot3-1000/`.

| 비교군 | 탐지(90) | 1-최소 | 실행 안 된 꼬리 |
|---|---|---|---|
| C-guided-only | **85** | 85 | 0 |
| C-seeded-only | 81 | 81 | 0 |
| B-fastcheck | 77 | 29 | 48 |

- guided-only vs B: 10 vs 2, p = 0.039. guided-only vs seeded-only: 6 vs 2, p = 0.29.
- 차이는 대부분 `p3-cancel-declined-retry`(guided 7/10, seeded 3/10, B 1/10)에서 나왔다. 거부된 취소 뒤에 잔액을 채우고 같은 요청을 다시 보내는 5단계 순서가 필요한 결함이다.

### 24.5 해석
1. **guided는 이 스위트에서 기존 탐색보다 유의하게 낫고, fast-check와는 100시행에서 동률이다.** 1000시행에서는 셋 중 가장 많이 잡았다. 공개·1·2차의 사후 진단과 방향이 같고, 이번에는 엔진이 결함보다 먼저 동결된 상태에서 나온 결과다.
2. **현재 기본 구성(C-banrye)이 이 스위트에서 약하다.** C-banrye 102는 C-model(116, 짝 5 vs 19, p = 0.0066), C-no-retry(114, p = 0.012), C-guided(113, p = 0.027)보다 유의하게 낮다. 시행 5개 중 1개를 그대로 재시도에 쓰는 가중치(retry 1/5)가, 재시도와 관계없는 결함에서 예산을 깎는 것으로 보인다. 2차에서도 C-banrye는 새 결함에서 B보다 낮았다(§20.3). 이것은 사전 등록하지 않은 탐색적 관찰이다. 기본 구성을 바꾸려면 기준을 먼저 적고 새 held-out으로 확인해야 한다.
3. **어려운 결함**: `p3-cancel-declined-retry`(100시행 최대 3/20), `p3-redeem-pending-reversals`(최대 8/20), `p3-token-pool-recycle`(최대 8/20), `p3-earn-amount-cap`(C-model 10, 나머지 ≤8). 마지막 것은 정책 범위 밖 금액(100,000 초과)이 필요하다. model 탐색기와 fast-check가 그런 값을 더 자주 만든다.
4. **판정 품질 차이는 그대로다.** BANRYE 비교군의 모든 반례는 결정적이고, 재현되고, 1-최소이고, 실행되지 않은 꼬리가 없다. B는 1-최소 43/112, 꼬리 69건(100시행), 29/77과 48건(1000시행)이다.
5. **한계**: 작성자는 비독립(같은 모델 계열)이다. 결함 9개는 서로 독립 표본이 아니며 취소 경로에 몰려 있다. 결과는 이 스위트와 이 예산에 대한 것이다. 우월성 주장의 근거가 되지 않는다.

### 24.6 검증
- `pnpm check`: 373개 통과. held-out 등록 추가로 바뀐 테스트 기대값은 없었다.
- 엔진 코드는 바뀌지 않았다(동결 해시 `8322b3e8…`, `heldout verify` ok).

## 25. `points-ledger` 도메인 팩과 첫 외부 대상 검증 (브랜치 `m3/points-ledger`)

### 25.1 무엇을 만들었나
- **도메인 팩** `src/domains/points-ledger/`: 매장별 고객 포인트 잔액을 적립·사용으로 바꾸고 처리마다 원장 한 건을 남기는 시스템의 관측 계약(v1). 규칙 8개(잔액 보존, 처리-원장 원자성, 초과 사용 금지, 적립 계산, 거부 무효과, 모드 분리, 매장·고객 격리, 최근 이력 요약), 사양 기반 시나리오 13개, 경계값 생성기. 설명: `docs/points-ledger-domain.md`.
- **합성 기준 구현** `fixtures/points-ledger/`: 정책 문장만 보고 쓴 올바른 구현과 시드 결함 6개, 이 픽스처 전용으로 승인된 규칙 팩 `fixtures/points-ledger/spec.json`.

### 25.2 검증
- 올바른 구현: 10시드 × 300시행에서 위반 0.
- 시드 결함 6개: 각각 설계한 규칙에서 잡히고 재실행으로 재현된다.
- 오라클 단위 테스트는 손으로 쓴 잘못된 관측을 넣는다. 자체 변이 M90–M98은 9/9 제거.
  - 처음에는 7/9였다. M92(초과 사용 상한 off-by-one)는 동치 변이였다: 상한을 넘는 수락은 "음수 금지"나 "정확한 차감" 검사가 항상 먼저 잡는다. 하한(0 이하 사용 수락) 변이로 바꿨다.
  - M97(다른 고객 원장 무시)은 테스트 공백이었다. 다른 매장의 같은 고객 앞으로 원장만 잘못 남기는 관측 테스트를 추가했다.
- `pnpm check` 397개 통과.

### 25.3 첫 외부 대상
소유자가 승인한 실제 시스템의 원장 코드를 M3 격리 컨테이너 러너로 검증했다(네트워크 없음, 비루트, 읽기 전용, 합성 데이터만). 대상 코드, 규칙 문구, 결과는 소유자 결정에 따라 공개 저장소 밖에 둔다. 이 작업에서 엔진 쪽으로 나온 것:
- 컨테이너 대상인데도 보고서 한계 항목이 "저장소 픽스처를 프로세스 안에서 실행"이라고 적던 문구 오류를 고쳤다. 컨테이너 대상은 격리 러너 실행과 그 한계를 적는다(테스트 추가).
- 로컬에서만 만든 기반 이미지는 BuildKit에서 다이제스트로 고정할 수 없다. 이미지 ID를 담은 태그로 고정하고, 그 한계를 대상 Dockerfile에 적었다.
- 모델 탐색기는 모델 명령이 없는 도메인에서 설정 오류로 거부된다(의도대로).

## 26. points-ledger 계약 v2: 동시 처리 검사 (ADR-0018, 브랜치 `m3/concurrency`)

### 26.1 무엇을 만들었나
- **`concurrent` 액션.** 적립·사용 2~4건을 한꺼번에 보낸다(여러 기기 동시 처리). 결과는 건마다 `ok`, `rejected`, `failed`이다. `failed`는 대상이 끝내지 못한 경우(예: 경합으로 트랜잭션 포기)로, 정책상 거절과 구분한다.
- **`points-ledger.serializable@1`** (PL-009). 묶음의 처리 순서를 모두(최대 24가지) 한 건씩 재연한다. 그중 하나가 다음을 모두 설명하면 통과다:
  - 각 건의 결과(수락·거절, 적용 포인트, 응답 잔액);
  - 레코드 잔액과 최근 이력;
  - 새로 붙은 원장 항목.
- 실패한 건은 흔적이 없어야 한다. 실패 자체를 위반으로 볼지는 승인자가 정한다(`allowFailed`).
- 한 건 단위 오라클은 묶음에 적용하지 않는다. 상태 전체를 보는 검사(보존, 음수 금지, 스탬프 필드, 격리)는 모든 단계에 계속 적용한다.
- **합성 픽스처.** 기준 구현은 묶음을 제출의 역순으로 처리한다. 제출 순서만 받아들이는 오라클을 걸러내기 위해서다. 시드 결함은 `lost-update`(낡은 읽기로 덮어쓰기)와 `batch-overdraft`(묶음 시작 잔액으로 사용 검사) 2개다.

### 26.2 검증
- 올바른 구현: 10시드 × 300시행에서 위반 0. PL-009 검사 수는 시드 2에서만 383회다.
- 새 시드 결함 2개는 설계한 규칙(PL-009, PL-003)에서 잡히고 재실행으로 재현된다.
- 오라클 단위 테스트는 손으로 쓴 잘못된 관측 11건이다: 잃어버린 갱신, 이중 사용, 어느 순서로도 나올 수 없는 응답 잔액이나 저장 잔액, 원장 누락, 최근 이력 불일치, 실패 처리, 결과 개수 불일치, 한 건 오라클의 미적용.
- 자체 변이 M99–M107 9개가 모두 제거됐다. 코드가 바뀐 M96과 M97은 패턴을 고쳐 다시 제거했다. 이번에는 이 11개만 다시 돌렸고 전체 캠페인은 돌리지 않았다.
- `pnpm check` 411개 통과.

### 26.3 한계
- 끼어드는 순서는 제어하지 않는다. 묶음을 한꺼번에 보내고 순서는 대상의 타이밍에 맡긴다. 그래서 "위반 없음"은 실제로 일어난 끼어들기에 대해서만 말할 수 있다. 실제로 겹쳤다는 증거는 대상 쪽에서 따로 확인해야 한다(예: 트랜잭션 충돌 기록).
- 어떤 순서든 하나만 맞으면 통과다(직렬 가능성). 제출 시각이나 완료 시각 순서까지 요구하지 않는다(선형화 가능성 아님).

## 27. 대상 로그 증거 보존 (ADR-0019, 브랜치 `m3/target-logs`)

### 27.1 왜
- 컨테이너 대상의 pod는 여러 세션에 재사용되고 실행이 끝나면 지워진다. 대상이 출력한 stdout/stderr도 함께 사라졌다.
- 발견은 도메인 투영과 판정만 남겼다. 한 번 관측되고 재실행에서 재현되지 않는 위반은, 대상 자신의 출력이 없으면 대상 결함인지 환경·클라이언트 라이브러리 효과인지 가릴 근거가 없다.

### 27.2 무엇을 만들었나
- **세션 선택 기능** `TargetSession.captureLog?()`. 인프로세스 픽스처는 구현하지 않는다.
- **언제.** 시행이 `completed` 외의 상태(위반, 시간 초과, 대상 오류 등)로 끝날 때 `close()` 전에 받는다. 재실행은 항상 받는다(재현된 재실행과 재현 안 된 재실행을 비교하려고). 수집 실패는 `targetLogError`로 남고, 시행 상태와 판정은 바꾸지 않는다.
- **컨테이너 구현.** 세션 reset 1초 전부터 `docker logs --timestamps`로 대상 컨테이너의 stdout과 stderr를 읽어 데몬 시각 순으로 합친다.
  - 세션당 5,000줄, 256 KiB 상한. 넘치면 최근 출력을 남기고 잘렸다고 표시한다.
  - pod를 어떤 이유로든 내리기 직전(채널 고장, 중단, 닫을 때 바쁨)에 한 번 더 읽는다. pod가 죽은 세션도 로그가 남는다.
- **증거.** 실행 폴더의 `target-logs/`에 저장한다.
  - 깨끗하지 않은 시행의 `<trialId>.log`. 발견의 원래 시행은 항상, 나머지는 실행당 50개까지.
  - 축소와 새 세션 재실행의 `<findingId>.minimized.log`, `<findingId>.replay.log`.
  - `index.json`: 시도한 모든 수집(실패 포함)과 상한 때문에 버린 개수.
  - 모든 파일은 manifest에 해시와 함께 올라가 `auditRun`이 검사한다. `replay` 명령도 같은 구조를 `replay.json` 옆에 쓴다. finding, report, manifest, replay 스키마는 바뀌지 않았다.
- 로그는 신뢰하지 않는 대상 출력이다. 그대로(상한 안에서) 저장하고, 해석하지 않고, 판정에 쓰지 않는다. 대상의 테스트 데이터가 들어 있을 수 있어 공유 전 검토하라고 한계 문서에 적었다.
- 함께 고친 것: 보고서와 `docs/safety-and-limitations.md`의 "순차 실행만, 동시성 미포함" 문구가 ADR-0018 이후 사실과 달랐다. 동시 묶음 액션이 있는 도메인(points-ledger v2)에서만 동시성을 검사한다고 고쳤다.

### 27.3 검증
- 단위: 스트림 병합 순서(가변 길이 소수 초 포함), 줄·바이트 상한과 최근 출력 유지, 색인의 실패 기록, 이름 충돌.
- 하네스: 깨끗한 시행은 수집하지 않음, 위반 시행은 close 전에 수집, 수집 실패가 결과를 바꾸지 않음.
- 실행 단위: 로그를 주는 대상에서 발견의 원래 시행과 재실행 로그가 남고 감사가 통과함. 로그가 없는 대상은 폴더를 만들지 않음.
- 실제 Docker: 오동작 대상의 stdout과 stderr가 순서대로 합쳐짐. pod가 죽은 뒤에도 마지막 읽기로 그 직전 출력이 남음. 컨테이너 대상의 발견과 `replay`에 로그 파일이 생김.
- 자체 변이 M108–M114 7개가 모두 제거됐다. M110(내리기 전 마지막 읽기 생략)은 처음에 살아남았다. 테스트가 살아 있을 때 읽은 로그만으로 통과했기 때문이다. 대상이 그 뒤에 새 줄을 출력하게 해 제거했다.
- 전체 자체 변이 캠페인을 다시 돌렸다: 114개 중 114개 제거(무효 0). §26에서 미뤘던 전체 재실행이기도 하다.
- `pnpm check` 425개 통과.

## 28. M4 1단계: 모델이 제안하는 초안 규칙과 내용에 묶인 승인 (ADR-0020, 브랜치 `m4/rule-proposals`)

### 28.1 왜
- M4(핸드오프 07)는 모델이 규칙·전략·설명을 *제안*하되 판정은 하지 않게 하라고 요구한다. 엄격한 스키마 검증, 출처 기록, 검토 절차, 프롬프트 주입 대응, 데이터 반출·비용 승인이 조건이다.
- 지금까지 "승인"은 명세 JSON의 필드 하나였다. 파일을 고칠 수 있는 누구든(모델 포함) 승인된 규칙의 오라클이나 파라미터를 바꾸고 승인을 그대로 유지할 수 있었다. 모델을 들이기 전에 이 구멍부터 막았다.
- M4의 두 축(모델 보조, 검증 기억) 중 모델 보조의 신뢰 경계를 먼저 만들었다. 이후 모델 기능(시나리오 제안, 발견 설명)은 모두 이 경계를 지난다.

### 28.2 무엇을 만들었나
- **내용에 묶인 승인.** `approvalRecord.ruleHash`는 승인 필드를 뺀 규칙 전체의 정규 해시다. 값이 있으면 `resolveRuleAuthority`는 지금 내용과 같을 때만 규칙을 판정에 쓴다.
  - 다르면 `unapproved`이고, 보고서 규칙 항목의 `approvalNote`에 이유를 적는다.
  - 승인됐다고 적혀 있지만 판정하지 못한 규칙이 있으면 그 실행은 0으로 끝날 수 없다. 위반이 없으면 커버리지 불완전(종료 코드 2)이고, 보고서 한계 항목에 규칙 이름이 나온다. 초안은 지금처럼 중립이다.
  - `ruleHash`가 없는 기존 승인은 그대로 동작하지만 이 보호를 받지 못한다.
- **`banrye propose`.** 모델 제공자에게 요청을 한 번 보낸다. 요청 원문, 받은 답 원문, 검증 결과, 출처를 `.banrye/proposals/<id>/`에 남긴다. 명세는 쓰지 않는다.
- **제안 검증.** 제안은 기존 오라클 하나와 파라미터를 고르는 데이터다. 제안마다 따로 검사한다:
  - 엄격 스키마: `approval` 같은 모르는 필드가 있으면 거부.
  - 글자: 제어 문자와 양방향 재정렬 문자 거부(출력 시 터미널 조작 방지).
  - id: 명세에 이미 있는 id, 답 안에서 겹친 id 거부.
  - 오라클: 도메인에 없는 오라클, 오라클 스키마에 맞지 않는 파라미터 거부.
  - 근거: 보낸 문서에 그대로(공백만 정규화) 있는 12–500자 인용이 하나 이상 없으면 거부.
  - 기존 오라클로 검사할 수 없는 요구사항은 `uncovered`로 따로 받는다. 이것도 인용 검사를 하고, 규칙이 되지는 않는다.
- **`banrye proposal adopt`.** 저장된 검증 결과를 믿지 않는다. 답 원문의 해시를 확인하고, 현재 명세와 현재 문서로 다시 검증한다. 문서가 바뀌었으면 거부한다(근거가 낡음). 통과한 제안만 `draft`, `source.kind: inferred`로 덧붙인다. 기존 규칙이 바이트 단위로 같은지 확인하고, 새 파일에만 쓴다.
- **`banrye spec approve`.** 사람이 하는 단계다. 승인자 이름과 범위가 필수이고, `ruleHash`를 함께 적는다. 새 파일에만 쓴다.
- **프롬프트 주입.** 문서는 신뢰하지 않는 데이터다. 문서 해시에서 만든 nonce가 붙은 구분자 안에 넣고, 문서 안의 구분자 비슷한 줄은 무력화한다(CLI가 개수를 알린다). 진짜 방어는 구조다. 모델이 무슨 말을 하든 결과는 기존 오라클을 고른 초안뿐이고, 사람이 승인해야 판정에 쓰인다.
- **반출과 비용.** 보내기 전에 막는다:
  - 요청 크기 상한;
  - 최악 비용(추정 입력 + 출력 상한) 상한, 기본 0달러;
  - 외부로 보내는 제공자는 `--egress-approved-by <이름>` 필수.
  보내는 것은 지정한 문서, 오라클 목록, 기존 규칙의 id·제목·승인 상태·오라클 id뿐이다. 규칙 문장, 가정, 승인 기록은 보내지 않는다. 호출은 한 번, 재시도는 없다. 사용량(보고 또는 추정, 표시)과 비용을 기록한다.
- **제공자.** 이번 빌드에는 `mock:<파일>`만 있다. 저장소 파일의 정해진 답을 돌려주고 아무것도 쓰지 않는다. 실제 모델 제공자는 네트워크, 자격 증명, 소유자 승인, 별도 ADR이 필요해 만들지 않았다.
- **경계.** `src/assist/`는 순수 모듈이다(파일·네트워크·프로세스 없음). `application/propose.ts`, `application/spec-review.ts`, CLI만 가져다 쓸 수 있다. verify, replay, benchmark, 오라클, 하네스는 닿지 않는다. 아키텍처 테스트가 강제한다.
- **예제** `examples/assist/`: 합성 포인트 정책 문서, 주입 문장을 일부러 넣은 문서, 기준 명세, 손으로 쓴 모의 답 3개(정상, 주입을 따른 답, JSON이 아닌 답). 실제 모델 출력이 아니다.
- 설명서: `docs/model-assistance.md`.

### 28.3 검증 (실제 실행)
- `pnpm check`: 469개 통과(이전 425개, 새로 44개).
- 전체 흐름(CLI, `docs/evidence/m4-assist-transcript.md`, `scripts/m4-assist-evidence.sh`로 재생성):
  - 정상 답: 제안 6개 중 4개 통과. `PL-P05`는 파라미터 오류, `PL-P06`은 문서에 없는 인용이라 거부됐다. `uncovered` 2개(포인트 만료, 재시도 구분)가 나왔다.
  - 초안 상태로 `stale-balance` 결함 대상을 돌리면 초안은 판정하지 않는다.
  - 승인 뒤에는 `PL-P01`(제안에서 온 초과 사용 금지 규칙)이 결함을 잡는다. 2단계 반례이고 재실행으로 재현된다.
  - 올바른 구현에서는 위반이 없다.
  - 승인 뒤 `PL-P01`의 오라클을 바꾸면 판정에서 빠진다. 남은 규칙은 이 결함을 못 잡지만 실행은 0이 아니라 2로 끝난다.
- 주입을 따른 답: 승인 필드, `PL-001` 대체, 터미널 이스케이프, 없는 오라클이 모두 거부됐다. 무해하고 근거 있는 `PL-P09` 하나만 채택됐고, `PL-001`은 그대로였다.
- 오라클 단위 테스트처럼 잘못된 입력을 손으로 넣는 테스트: 위 거부 사유 각각, 구분자 탈출 시도, 컨텍스트 최소화(규칙 문장·승인자 미전송), 저장된 검증 결과 위조(채택에 영향 없음), 답 원문 변조(거부), 문서 변경(거부), 크기·비용·반출 관문(호출 0회, 폴더 미생성), 제공자 오류·시간 초과(기록 후 종료 코드 1).
- 내용에 묶인 승인 위에서 나온 발견도 `replay`로 재현된다. 재실행은 발견에 기록된 규칙으로 다시 묶으며, 내용 해시는 발견을 만들 때 이미 확인했다.
- 자체 변이 M115–M130 16개를 추가했고 모두 제거됐다. 기존 M10(초안이 판정에 쓰임)은 대상 줄이 `approvalGap`으로 옮겨 가 패턴을 다시 잡았고, 제거됐다. 전체 캠페인 결과는 §28.5.

### 28.4 M4 게이트 (핸드오프 07)

| 게이트 항목 | 상태 | 근거 |
|---|---|---|
| LLM 없이도 같은 결정적 검증이 동작 | **충족** | verify/replay/benchmark는 모델 코드에 닿지 않음(아키텍처 테스트). 469개 테스트 전부 모델 없이 실행 |
| 승인된 규칙을 모델 출력이 수정할 수 없음 | **충족(이 도구 경로 안에서)** | 제안 스키마에 승인 필드 없음, 기존 id 거부, 채택은 초안만 덧붙임(단언), 승인 뒤 내용 변경은 미승인 + 종료 코드 2. 한계: `ruleHash` 없는 기존 승인은 보호되지 않음 |
| 기준 비교에 모델 비용 포함 | **해당 없음(아직)** | 모델을 쓰는 탐색 전략이 없다. 제안 기록에는 사용량과 비용을 남긴다 |

M4 범위에 있지만 아직 하지 않은 것:
- 실제 모델로 검증(소유자 승인 필요). 실제 모델이 내는 제안의 품질은 측정하지 않았다.
- 모델 제안 시나리오(탐색 전용, 도메인 액션 스키마로 검증), 발견 설명.
- 검증 기억: 실행 색인, 대상·명세·어댑터가 바뀌면 낡은 증거로 표시, 요구사항-증거 연결.

**따라서 M4는 진행 중이다.**

### 28.5 자체 변이 전체 캠페인
- 130개 중 129개가 제거됐고, M08 하나가 무효였다. 이번 변경으로 종료 정책 줄(`staleApprovals`)이 바뀌어 M08 패턴이 맞지 않았다. 패턴을 다시 잡아 M08만 따로 돌렸고, 제거됐다(테스트 5개 실패).
- 최종 **130/130 제거**. 증거: `docs/evidence/self-mutation.json`. M08 항목에는 따로 다시 돌렸다는 사실을 적었다.
- 캠페인 뒤 입력 오류 처리 3곳을 고쳤다. UTF-8이 아닌 문서와 깨진 `proposal.json`/`request.json`이 내부 오류가 아니라 설정 오류(종료 코드 3)로 나온다. 이 두 파일을 대상으로 하는 변이 6개(M118, M124, M125, M127–M129)를 다시 돌렸고, 모두 제거됐다.

## 29. M4 2단계: 검증 기억 — 낡은 증거 판정과 규칙-증거 연결 (ADR-0021, 브랜치 `m4/verification-memory`)

### 29.1 왜
- 핸드오프 07 §M4는 다음을 요구한다:
  - 증거는 덧붙이기만 한다;
  - 증거가 어느 버전에 의존하는지 기록한다;
  - 대상·명세·어댑터가 바뀌면 낡은 증거를 무효로 본다;
  - 요구사항과 증거를 단계적으로 연결한다.
- 실행 폴더는 이미 덧붙이기 전용이었고, 엔진 코드, 대상(어댑터 포함), 명세, 도메인 계약, lockfile의 식별값을 기록하고 있었다. 그런데 이 값을 쓰는 곳은 `replay`뿐이었다(맞지 않는 발견의 재실행 거부).
- 그래서 "지금 가진 증거 중 현재 시스템을 아직 설명하는 것은 무엇인가", "규칙마다 현재 유효한 증거는 무엇인가"에 답하는 기능이 없었다.

### 29.2 무엇을 만들었나
- **`banrye history`** (읽기 전용, 아무것도 쓰지 않는다). `<out>/runs`의 실행을 최신순으로 나열하고, 기록된 식별값을 지금 값과 비교한다:
  - 엔진: 실행이 기록한 코드 루트(`src` 또는 `dist/src`)의 현재 코드를 같은 방식으로 해시한다.
  - 대상: 대상을 다시 해석해 원본 파일을 해시한다. 어댑터가 바뀐 것도 여기서 보인다.
  - 명세 파일, 도메인 계약 버전, lockfile.
  - 각 항목은 `same`·`changed`·`unavailable`이다. 실행 전체는 무결성 감사를 통과하고 모두 같으면 `current`, 하나라도 바뀌었으면 `stale`, 비교할 수 없으면 `unverifiable`이다.
- **규칙 단위 판정.** 보고서 규칙 항목에 그 실행에서 판정한 규칙의 내용 해시(`contentHash`)를 남긴다. 어떤 규칙의 증거가 유효하려면, 그 실행이 명세 파일을 뺀 나머지 의존성에서 `current`이고 규칙 내용이 지금과 같아야 한다. 명세의 다른 규칙이 바뀌어도(예: 초안 추가) 이 규칙의 증거는 그대로 유효하다. 이 필드가 없는 예전 보고서는 명세가 같을 때만 유효하다.
- **규칙-증거 연결.** `banrye history --spec <명세> --target <대상>`은 명세의 규칙마다 다음을 보여 준다:
  - 현재 승인 상태와 승인 메모;
  - 출처(요구사항 문서 위치나 제안 id);
  - 그 대상에서의 최신 유효 증거: 상태, 검사 수, 발견, 실행 당시와 가장 최근 `replay`의 재현 상태;
  - 유효한 증거가 없으면 마지막 증거와 무효인 이유.
  요약에는 유효한 증거가 있는 승인 규칙 수와 없는 규칙 이름이 나온다. `no_violation_observed`가 결함 부재의 증명이 아니라는 문장도 함께 나온다.
- 색인이나 그래프는 만들지 않았다. 매번 실행 폴더에서 계산한다. 따로 저장한 색인은 그것 자체가 낡을 수 있다. 훑는 비용이 실제 문제가 되면 그때 추가한다.

### 29.3 작업 중 바로잡은 것
- 실제 `.banrye`의 예전 실행에 돌려 보니 명세 경로를 읽지 못했다. §18.6 이전 실행은 절대 경로를 기록했기 때문이다. 기록 경로를 패키지 루트 기준으로 `resolve`해 절대·상대 경로 모두 읽게 고쳤다.

### 29.4 검증 (실제 실행)
- `pnpm check`: 476개 통과(새로 7개).
- 통합 테스트로 확인한 것:
  - 새 실행은 `current`이고, 9개 규칙이 모두 유효한 증거에 연결된다;
  - 같은 발견을 두 번 `replay`하면 나중 것이 표시된다;
  - 대상(어댑터 대용 파일)이 바뀌면 그 실행과 규칙 증거가 `stale`이 되고, 새 실행이 다시 `current`가 된다;
  - 규칙 하나의 파라미터를 바꾸면 그 규칙만 유효한 증거를 잃는다;
  - 엔진·lockfile·도메인 계약이 바뀐 실행(매니페스트를 고쳐 흉내 냄)은 `stale`이다;
  - 증거 파일이 바뀐 실행, 다시 해석할 수 없는 대상의 실행은 `unverifiable`이다;
  - 엔진은 실행이 기록한 코드 루트에서 비교한다;
  - `contentHash` 없는 예전 형식 보고서는 명세가 같을 때만 유효하다;
  - 초안 규칙은 승인 규칙 수에서 빠지고 이유가 함께 표시된다;
  - `history`는 파일을 하나도 만들거나 바꾸지 않는다.
- CLI 기록: `docs/evidence/m4-memory-transcript.md` (`scripts/m4-memory-evidence.sh`로 재생성). 결함 대상에서 PL-003, PL-009 위반이 유효한 증거로 연결되고 재실행으로 재현됐다. PL-008의 `limit`을 바꾼 명세로 보면 PL-008만 유효한 증거가 없다(8/9).
- 저장소의 실제 `.banrye`(2026-12-10 실행): v2 실행 12개는 모두 `stale`이었다(엔진, 대상, 도메인 계약, 명세가 바뀜). 그보다 오래된 v1 실행 12개는 읽을 수 없는 형식으로 따로 표시됐다.
- 자체 변이 M131–M137 7개를 추가했고 모두 제거됐다. M135(엔진을 다른 코드 루트에서 비교)와 M136(오래된 재실행을 최신으로 표시)은 처음 테스트로는 잡히지 않는 동치 상황이었다. 기록된 코드 루트를 바꾸는 검사와 재실행 두 번 검사를 먼저 추가했다. 전체 캠페인은 다시 돌리지 않았다(§28.5의 130개 + 이번 7개 = 137개).

### 29.5 한계
- 기록된 식별값만 비교한다. 대상 내용 해시에 들어가지 않는 변화는 보이지 않는다: 이미지 밖에서 넣은 데이터, 외부 서비스, docker 데몬 자체.
- 엔진 식별값은 해시 하나다. 오라클과 상관없는 엔진 변경도 모든 증거를 `stale`로 만든다. 거칠지만 안전한 쪽이다.
- Node 버전, 플랫폼 차이는 판정에 쓰지 않는다(기록은 남아 있다).
- 요구사항을 코드, API, 테스트와 연결하지는 않았다. 요구사항은 규칙의 `source`로만 연결된다.

### 29.6 M4 상태
§28.4의 게이트 판정은 그대로다. 이번 단계로 M4 범위 중 "덧붙이기 전용 증거, 버전 의존성, 대상·명세·어댑터 변경 시 낡은 증거 판정, 요구사항-증거 연결(규칙 출처 단위)"이 들어왔다. 남은 것은 다음과 같다. **M4는 진행 중이다.**
- 실제 모델 검증(소유자 승인 필요);
- 모델 제안 시나리오와 발견 설명;
- 기준 비교의 모델 비용(모델을 쓰는 전략이 생긴 뒤).

## 30. M4 3단계: 모델이 제안하는 시나리오와 시나리오 묶음 (ADR-0022, 브랜치 `m4/scenario-proposals`)

### 30.1 왜
- 핸드오프 07 §M4는 모델이 규칙뿐 아니라 전략도 제안할 수 있다고 본다.
- 지금까지 표적 시나리오는 도메인 코드에 직접 쓴 것뿐이었다.
- held-out 파일럿 #3의 `p3-cancel-declined-retry`는 특정한 순서가 있어야 드러난다: 잔액 부족으로 거절된 취소 → 충전 → 같은 키로 재시도. 손으로 쓴 표적 시나리오로는 20개 seed에서 한 번도 잡히지 않았다.
- 도메인 코드를 고치지 않고 이런 순서를 넣을 방법이 없었다.

### 30.2 무엇을 만들었나
- **시나리오 묶음** (`banrye.scenarios/v1`): 표적 시나리오를 데이터로 적은 파일이다. 시나리오마다 id, 의도, 대상 규칙, 명시적 행동 목록, 출처를 적는다.
  - `verify --scenarios <묶음>`은 도메인 표적 시나리오 다음에 이 시나리오들을 돌린다. 같은 시행 수·단계 예산 안에서 돌린다.
  - 매니페스트에 묶음의 경로, id, 정규화 해시, 시나리오 수가 남고, 보고서 범위 문장에도 적힌다.
- **시나리오에는 기대 결과가 없다.** 판정은 언제나 승인 규칙의 오라클이 단계마다 내린다. 그래서 잘못된 시나리오는 예산만 쓰고 판정을 틀리게 만들 수 없다. 발견, 축소, 재실행은 그대로다.
- **실행 전 검증.** 다음 중 하나라도 어긋나면 묶음 전체를 거부한다:
  - 도메인과 계약 버전;
  - 모든 행동이 도메인 행동 스키마를 통과하는지;
  - id가 중복되지 않고 도메인 내장 시나리오와도 겹치지 않는지;
  - 대상 규칙이 명세에 있는지.
  모르는 필드도 거부한다. 기대 결과를 적어 넣으려는 시도가 여기서 막힌다.
- **`propose --kind scenarios`.** 요청에는 다음이 들어간다: 행동 JSON 스키마, 엔진이 정한 합성 초기 상태, 규칙(id, 제목, 승인 상태, 오라클 설명), 이미 있는 시나리오 id, 그리고 선택적으로 구분·무력화된 문서(ADR-0020과 같은 방식). 제안된 시나리오는 하나씩 검사한다: 엄격한 필드, 새 id, 명세에 있는 규칙, 계약에 맞는 1–50개 행동, 인용이 있으면 근거 확인.
- **`proposal adopt --out-scenarios <새 묶음> [--into <기존 묶음>] [--scenario-ids ...]`.**
  - 해시로 확인한 원본 응답을 지금의 명세·도메인·묶음 기준으로 다시 검증한다.
  - 낡은 문서를 거부하고, 새 파일에만 쓴다. 기존 묶음의 시나리오는 그대로 옮긴다.
  - 규칙 제안을 시나리오로 채택하거나 그 반대로 하는 것은 거부한다(제안 기록의 `kind`).
- 시나리오에는 승인 기록이 없다. 승인은 어떤 진술을 권위 있게 만드는 절차인데, 시나리오는 아무것도 진술하지 않는다. 사람의 판단은 어떤 묶음을 `verify`에 넘길지 고르는 데서 일어난다.

### 30.3 검증 (실제 실행)
- `pnpm check`: 484개 통과(새로 8개).
- 통합 테스트로 확인한 것:
  - 제안 검증: 계약 밖 행동, 명세에 없는 규칙, 내장 id, 모르는 필드, 50개 초과 행동, 근거 없는 인용은 거부된다. 응답 전체가 JSON이 아니면 실패한다;
  - 프롬프트에 행동 스키마, 초기 상태, 규칙, 기존 id가 들어간다;
  - 묶음 검증이 동작한다;
  - 채택: 새 묶음 쓰기, `--into`(기존 시나리오 보존), `--scenario-ids` 선택, 종류가 맞지 않을 때 거부, CLI 흐름 전체;
  - 실행:
    - 묶음이 있으면 held-out `fixture:rewards:heldout-p3-cancel-declined-retry`에서 INV-007 위반을 찾고 재실행으로 재현된다. 묶음이 없으면 찾지 못한다;
    - 매니페스트와 범위 문장에 묶음이 남고, 무결성 감사를 통과한다;
    - 올바른 구현은 묶음이 있어도 종료 코드 0이다;
    - seeded 전용 실행과 `maxSteps`보다 긴 시나리오는 묶음을 건너뛴다.
- CLI 기록: `docs/evidence/m4-scenario-transcript.md` (`scripts/m4-scenario-evidence.sh`로 재생성).
  - 제안 5개 중 2개 채택, 3개 거부.
  - 같은 seed에서 묶음 없이는 위반 없음(표적 22 + seeded 78). 묶음이 있으면 INV-007 위반, 5→4 행동, 재현됨.
  - 올바른 `fixture:rewards`는 묶음이 있어도 위반이 없다.
- 자체 변이 M138–M145 8개를 추가했고 모두 제거됐다. 전체 캠페인은 다시 돌리지 않았다(137 + 8 = 145개).

### 30.4 한계 — 정직하게
- **예시 응답은 모델이 쓴 것이 아니다.** `examples/assist/mock-scenarios.json`은 파일럿 #3 결과를 아는 작성자가 손으로 썼다. 이번 결과는 시나리오가 묶음을 거쳐 검증되고 실행되며 판정은 오라클이 내린다는 *경로*를 보여 줄 뿐이다. 모델이 이 결함을 찾아낼 능력이 있다는 증거가 아니다. 실제 모델 평가는 소유자 승인(네트워크, 자격 증명, 유료 호출) 없이는 할 수 없다.
- 묶음 시나리오는 도메인 시나리오와 표적 시행 예산을 나눠 쓴다. 묶음이 크면 seeded 시행이 줄어든다(보고서에 수가 나온다).
- 벤치마크는 아직 시나리오 묶음을 쓰지 않는다. 따라서 "기준 비교에 모델 비용 포함"은 여전히 해당 사항이 없다.

### 30.5 M4 상태
§28.4의 게이트 판정은 그대로다. M4 범위 중 "모델이 제안하는 전략(시나리오)"이 들어왔다. 남은 것은 다음과 같다. **M4는 진행 중이다.**
- 실제 모델 검증(소유자 승인 필요);
- 발견 설명;
- 기준 비교의 모델 비용.

## 31. M4 4단계: 모델이 쓰는 발견 설명과 증거 대조 (ADR-0023, 브랜치 `m4/finding-explanations`)

### 31.1 왜
- 핸드오프 07 §M4는 모델이 "설명을 제안하되 최종 판정은 하지 않는다"고 적고 있다.
- 발견에는 권위 있는 기록이 이미 다 있다: 규칙, 오라클 판정(기대·실제·메시지), 단계마다 전후 상태가 남은 축소된 trace.
- 그래도 무엇이 잘못됐고 어디를 봐야 하는지는 읽는 사람이 trace에서 직접 찾아야 했다.
- 모델의 글은 이 일을 도울 수 있지만, trace에 없는 내용을 말하거나 판정을 부정할 위험이 있다.

### 31.2 무엇을 만들었나
- **`banrye explain --finding <발견> --provider mock:<파일>`.** 제한된 요청을 한 번 보내고 `<out>/explanations/<id>/`에 `request.json`, `response.txt`, `explanation.json`(`banrye.explanation/v1`)을 남긴다.
  - 실행과 발견 파일은 바꾸지 않는다.
  - 실행 매니페스트와 맞지 않는 발견은 거부한다. 실행 폴더 밖으로 옮긴 사본은 `manifest_unavailable`로 기록하고 설명한다.
  - 요청 크기, 최악 비용, 외부 전송 승인 검사는 `propose`와 같은 코드를 쓴다.
- **응답은 세 부분이고, 어느 것도 판정이 아니다.**
  - **주장**(사실): 근거마다 `{단계, JSON 포인터, 값}`을 인용해야 한다. 엔진이 포인터를 따라가 기록된 값과 정규화 비교한다. 인용이 모두 맞으면 `checked`, 하나라도 틀리면 `rejected`이고, 거부 이유에 실제 기록 값을 적는다.
  - **가설**(원인): 기대는 주장을 밝혀야 한다. 거부됐거나 없는 주장에 기대면 `rejected`, 아니면 `unverified`다. 엔진은 원인을 검사할 수 없으므로 `verified` 상태는 없다.
  - **요약과 확인 제안**: 자유 글이고, 검증되지 않았다고 표시한다.
  - 응답 형식은 엄격하다. 판정, 심각도, 수정 필드가 없고, 모르는 키가 있으면 응답 전체가 무효다.
- **판정은 오라클의 것만 보여 준다.** 기록과 CLI는 발견에서 규칙, 오라클, 단계, 메시지를 복사해 "authoritative"로 먼저 보여 주고, 모델 글은 그 다음에 "untrusted"로 보여 준다.
- **보내는 내용은 최소한이다:** 위반한 규칙, 오라클 판정, 오라클 설명(계약 버전이 같을 때만), 축소된 trace(그 규칙의 판정만). 다른 규칙과 소스 코드는 보내지 않는다. trace는 대상 시스템이 만든 데이터이므로, 발견 해시에서 만든 nonce로 구분하고 구분자처럼 생긴 글은 무력화한다.
- 발견을 읽는 코드(스키마 확인과 매니페스트 무결성)는 `application/finding-file.ts`로 옮겨 `replay`와 함께 쓴다. replay 동작은 그대로다.

### 31.3 검증 (실제 실행)
- `pnpm check`: 492개 통과(새로 8개).
- 통합 테스트로 확인한 것:
  - 예시 설명: 맞는 주장 3개는 `checked`, 틀린 값과 없는 단계를 인용한 주장 2개는 `rejected`이고 거부 이유가 정확하다. 가설은 `unverified` 1개, 거부된 주장에 기댄 `rejected` 1개다;
  - 실행 폴더의 모든 파일 해시가 그대로이고, 감사를 통과한다;
  - 값 비교가 동작한다: 타입이 다르면(`0`과 `"0"`) 거부하고, 다른 규칙의 판정은 인용할 수 없다. 근거 없는 주장, 포인터 형식, 제어 문자도 거부한다;
  - RFC 6901 포인터 규칙: `~0`, `~1`, 앞자리 0, 상속 속성;
  - `verdict`, `severity` 키가 있거나 JSON이 아닌 응답은 전체를 거부한다;
  - 프롬프트 내용과 무력화: 증거 속 `<<<END-BANRYE-EVIDENCE`가 블록을 닫지 못한다;
  - 바뀐 발견은 거부하고, 사본은 표시한 뒤 설명한다;
  - 검사 3가지(크기, 비용, 외부 전송) 중 하나라도 걸리면 아무것도 보내지 않고 폴더도 만들지 않는다;
  - CLI.
- CLI 기록: `docs/evidence/m4-explain-transcript.md` (`scripts/m4-explain-evidence.sh`로 재생성). 종료 코드는 모두 예상과 같았다: 설명 0, JSON이 아닌 답 1, 크기 초과 3, 바뀐 발견 3, 원래 실행 감사 0.
- 자체 변이 M146–M155 10개를 추가했고 모두 제거됐다. 전체 캠페인은 다시 돌리지 않았다(145 + 10 = 155개).

### 31.4 한계 — 정직하게
- **예시 설명은 모델이 쓴 것이 아니다.** 엔진 작성자가 발견을 읽고 손으로 썼고, 일부러 틀린 항목을 넣었다. 검사가 동작한다는 증거일 뿐, 모델이 설명을 잘한다는 증거가 아니다. 가설 0이 실제 원인과 맞는지도 확인하지 않았다(검증되지 않았다고 표시된 그대로다).
- 주장 검사는 기계적이고 좁다. 맞는 값을 인용하면서 오해를 부르는 문장도 통과한다. 그래서 출력에서 주장마다 인용 값을 함께 보여 준다.
- 설명은 실행 밖에 저장되고 어떤 매니페스트에도 들어가지 않는다. `history`도 설명을 보여 주지 않는다.

### 31.5 M4 상태
§28.4의 게이트 판정은 그대로다. M4 범위 중 모델이 제안하는 세 가지(규칙, 전략·시나리오, 설명)가 모두 mock 제공자로 들어왔다. 남은 것은 다음과 같다. **M4는 진행 중이다.**
- 실제 모델 검증: 네트워크, 자격 증명, 유료 호출에 대한 소유자 승인이 필요하다;
- 기준 비교의 모델 비용: 벤치마크가 모델을 쓰는 전략(시나리오 묶음)을 비교하도록 연결하는 일.

## 32. M4 5단계: 기준 비교에 모델 비용 포함 (ADR-0024, 브랜치 `m4/benchmark-model-cost`)

### 32.1 왜
- 핸드오프 07의 M4 게이트에는 "기준 비교에 모델 비용 포함"이 있다. 핸드오프 06이 정한 규칙은 다음과 같다:
  - 실제 비용과 시간을 기록한다;
  - 결정론적 코어는 모델 토큰 0으로 보고하지만, 이것이 계산 비용 0을 뜻하지는 않는다;
  - LLM과 비 LLM 비교 대상의 토큰 예산을 같다고 보지 말고, 같은 실행 시간에서 비교하며 비용은 따로 보고한다.
- ADR-0022 이전에는 모델을 쓰는 비교 대상이 없어 보고할 것이 없었다. 시나리오 묶음은 모델이 입력을 댈 수 있는 첫 전략이다.

### 32.2 무엇을 만들었나
- **`benchmark --scenarios <묶음> [--proposals DIR]`.** 비교 대상 두 개를 더한다: **A-pack**(A-targeted + 묶음, seed와 무관)과 **C-pack**(C-banrye + 묶음). 짝 비교 C-banrye/C-pack, A-pack/A-targeted가 자동으로 나온다.
- **모든 비교 대상에 `modelCost`가 있다:** 호출 수, 입·출력 토큰, 토큰 출처(`reported`/`estimated`/`mixed`/`none`), USD, 한 번 쓰는 시간, 근거.
  - 결정론적 비교 대상: 토큰 0. 근거에 "계산 비용은 셀마다 보고된 실행 시간"이라고 적는다.
  - A-pack, C-pack: 묶음의 inferred 시나리오가 가리키는 제안 기록(`proposal:<id>#…`)에서 읽는다. 기록마다 정규화 해시를 남긴다. 이 비용은 한 번만 든다(벤치마크 전에 묶음을 만들고 모든 셀이 다시 쓴다). 그래서 어느 셀의 실행 시간에도 더하지 않는다.
- **알 수 없는 비용은 0으로 보고하지 않고 거부한다.** 다음 경우 실행을 거부한다: 제안을 가리키지 않는 inferred 시나리오, 없거나 id가 다른 기록, 규칙 제안 기록, 사용량이 없는 기록.
- **held-out 실행에서는 묶음을 거부한다.** 묶음은 freeze에 들어가지 않으므로, 봉인된 결함을 본 뒤에 만들어졌을 수 있다.
- 보고서에 "Model cost" 절을 더했다. 묶음을 썼을 때는 "결함을 알고 만든 묶음은 탐지 능력의 증거가 아니다"라는 읽기 주의를 붙인다.
- `benchmark/model-cost.ts`는 순수 함수다(core와 zod만 씀). `application/benchmark.ts`는 일부 필드 스키마로 기록을 읽고, 모델 보조 코드는 import하지 않는다. 결정론적 경로는 여전히 제공자에 닿지 않는다.

### 32.3 검증 (실제 실행)
- `pnpm check`: 497개 통과(새로 5개).
- 통합 테스트로 확인한 것:
  - 비용 계산: 합계, mixed 출처, 사람이 쓴 시나리오, 거부 4가지;
  - 실제 제안 기록 읽기와 해시, 없는 기록과 id가 다른 기록 거부;
  - pilot #3의 한 결함으로 만든 부분 suite에서 A-targeted 0/2, A-pack 2/2, C-pack 2/2. 모델 비용은 묶음 비교 대상에만 붙고, 결정론적 비교 대상은 `NO_MODEL_COST`와 같다. 매니페스트와 보고서 내용도 확인했다;
  - 묶음 없이 묶음 비교 대상을 쓰면 거부, held-out에서 묶음을 쓰면 거부;
  - CLI.
- CLI 기록: `docs/evidence/m4-cost-transcript.md` (`scripts/m4-cost-evidence.sh`로 재생성). pilot #3 suite 전체(9개 결함)를 봉인 없이 탐색 실행으로 돌렸다(seed 5개):

  | 비교 대상 | 탐지 셀 | 탐지한 결함(어느 seed든) | 모델 호출 | 토큰(입/출, 추정) | 비용 |
  |---|---|---|---|---|---|
  | A-targeted | 20/45 | 4 | 0 | 0 / 0 | 0 |
  | A-pack | 25/45 | 5 | 1 | 1809 / 890 | 0 USD (mock) |
  | C-banrye | 28/45 | 7 | 0 | 0 / 0 | 0 |
  | C-pack | 32/45 | 8 | 1 | 1809 / 890 | 0 USD (mock) |

  - C-banrye 대비 C-pack: C-pack만 잡은 셀 5개(`p3-cancel-declined-retry`), C-banrye만 잡은 셀 1개(`p3-cancel-request-lookup`의 seed 하나).
  - 이 1개는 묶음의 시나리오 2개가 같은 시행 예산을 써서 seeded 시행이 밀린 결과다. ADR-0022에 적은 "묶음이 seeded 시행을 밀어낼 수 있다"가 실제로 일어났다.
  - 없는 제안 폴더를 주면 거부된다(종료 코드 3).
- 자체 변이 M156–M162 7개를 추가했고 모두 제거됐다. 전체 캠페인은 다시 돌리지 않았다(155 + 7 = 162개).

### 32.4 한계 — 정직하게
- **위 표는 묶음의 가치를 보여 주지 않는다.** 묶음은 pilot #3 결과를 아는 작성자가 손으로 썼다. suite는 봉인 실행(§21)이 끝난 한참 뒤에 봉인 없이 다시 돌렸다. C-pack의 +4셀은 결함을 아는 사람이 시나리오를 넣으면 잡힌다는 뜻일 뿐이다.
- 봉인 없이 돌린 실행의 평가 문구("exploratory, public suite, not blind"와 그 설명)는 기존의 일반 문구다. pilot #3 결함의 작성자가 엔진 작성자와 다르다는 사실은 반영하지 않는다.
- mock 제공자의 비용은 구조상 0 USD이고, 토큰은 엔진이 추정한 값이다. 실제 비용 수치에는 실제 제공자와 소유자 승인이 필요하다.
- 비용은 묶음이 가리키는 제안만 센다. 버린 시도와 사람의 검토 시간은 보이지 않는다.

### 32.5 M4 상태
M4 게이트 세 항목:
- 결정론적 검증이 LLM 없이 동작한다: 충족.
- 승인된 규칙을 모델 출력으로 바꿀 수 없다: 충족(도구 경로 안에서).
- 기준 비교에 모델 비용 포함: **기계적으로 충족.** 비교에 모델 비용이 실리고, 알 수 없는 비용은 거부된다. 다만 실제 제공자의 비용은 아직 한 번도 측정하지 않았다.

**M4의 mock 범위 구현은 끝났다.** 남은 것은 실제 모델 검증 하나다. 핸드오프 07의 "separately with real models when authorized"에 해당하며, 네트워크, 자격 증명, 유료 호출에 대한 소유자 승인이 있어야 한다. 이 승인 없이 M4를 "완료"로 보고하지 않는다.

## 33. 자체 변이 전체 캠페인 재실행 (브랜치 `m4/full-self-mutation`)

### 33.1 왜
- 전체 캠페인을 마지막으로 돌린 것은 M4 1단계였다(130개, §28). 그 뒤 M131–M162 32개는 추가할 때 그 변이들만 돌렸다.
- 그사이 예전 변이가 겨냥하던 코드를 옮겼다. replay의 발견 읽기는 `finding-file.ts`로, propose의 요청 검사는 `gateRequest`로 옮겼다(ADR-0023).
- 그래서 예전 변이가 무효가 됐거나(찾는 문자열이 사라짐) 더는 잡히지 않을 수 있었다. 핸드오프 13은 엔진 자체 검증을 필수로 둔다.

### 33.2 결과
- `node scripts/self-mutation.mjs` 전체를 2026-12-17 09:29–10:17 UTC에 실행했다(약 48분, 변이마다 전체 테스트 실행).
- **유효한 변이 162개 중 162개가 제거됐고, 무효는 0개다.** 결과는 `docs/evidence/self-mutation.json`(실행 시각 2026-12-17T10:17:40Z)에 있다. 그동안 붙어 있던 "full campaign not re-run" 표시는 이번 실행 결과로 대체됐다. M08에는 패턴을 다시 정한 경위 메모만 남겼다.
- 옮긴 코드를 겨냥한 변이도 모두 그대로 제거됐다: M20·M21(replay 호환성 검사), M127–M129(요청 크기, 비용, 외부 전송 검사), M153(공유된 발견 무결성 검사).

### 33.3 한계
- 손으로 고른 변이 목록이다. 생성된 변이 점수가 아니다. 목록에 없는 결함 유형은 이 결과로 아무것도 알 수 없다.
- "제거됨"은 테스트가 하나 이상 실패했다는 뜻이다. 그 실패가 변이 때문인지 하나하나 따지지는 않았다(변이마다 실패한 테스트 수만 기록).

## 34. M4 6단계: 규칙-연산·규칙-시나리오 증거 (ADR-0025, 브랜치 `m4/rule-operation-map`)

### 34.1 왜
- 핸드오프 07 §M4는 "요구사항-코드/API/테스트/증거 연결"을 단계적으로 들이라고 한다.
- ADR-0021은 요구사항 → 규칙(`source`) → 증거까지만 연결했다. API와 테스트 쪽은 비어 있었다(§29.5).
- 이름이나 소스 글에서 짐작한 연결은 검증되지 않은 주장이다. 반면 엔진은 단계마다 어떤 행동이 실행됐고 각 규칙의 오라클이 거기서 판정을 냈는지를 이미 관찰하고 있다.

### 34.2 무엇을 만들었나
- **보고서의 규칙 항목에 두 필드를 더했다.**
  - `exercisedByAction`: 판정이 난 검사 수(만족 + 위반)를 그 단계의 행동 종류별로 센 것. 합은 `exercisedChecks`와 같다.
  - `exercisingScenarios`: 그 규칙을 실제로 검사한 시행의 표적 시나리오 id.
  - 승인되지 않은 규칙은 둘 다 비어 있고, 예전 보고서에는 없다.
- **대상이 자기 연산을 선언할 수 있다**(`TargetEntry.operations`). 컨테이너 대상은 승인된 매니페스트의 `adapter.actions`에서 `METHOD path`를 가져온다. 프로세스 안 fixture는 API가 아니라 메서드 호출이라 선언하지 않는다.
- **`history --spec --target`**: 규칙마다 현재 증거 아래에 `via cancelEarn 14 (POST /cancel-earn)`과 `scenarios: …`를 보여 준다. 예전 보고서는 빈 값이 아니라 `null`(모름)로 보여 준다.
- 코드 수준 연결(함수, 줄)과 프로젝트 자체 테스트와의 연결은 하지 않았다. "연산이 검사했다"는 그 종류의 단계에서 오라클이 판정했다는 뜻일 뿐, 어느 코드가 요구사항을 구현하는지는 말해 주지 않는다.

### 34.3 검증 (실제 실행)
- `pnpm check`: 501개 통과(새로 4개).
- 통합 테스트로 확인한 것:
  - 모든 규칙에서 행동별 합 = `exercisedChecks`;
  - INV-007(취소 규칙)은 `cancelEarn`에서만, INV-005는 `redeem`에서만 판정되고, INV-001(보존)은 네 종류 모두에서 판정된다;
  - 나열된 시나리오는 실제로 그 규칙을 검사한 시행의 것만이다;
  - seeded 전용 실행에서는 시나리오가 비어 있다;
  - 초안 규칙은 비어 있다;
  - 예제 컨테이너 매니페스트의 연산 선언을 확인했다(실행 없이 해석만);
  - history가 연산과 시나리오를 잇고, 예전 보고서는 `null`이다;
  - CLI 출력.
- CLI 기록: `docs/evidence/m4-rule-map-transcript.md` (`scripts/m4-rule-map-evidence.sh`로 재생성).
  - 이 연결로 바로 드러난 얇은 곳이 있다. 올바른 fixture와 duplicate-credit fixture 모두에서 INV-002(멱등성)와 INV-003(요청 키 충돌)은 `cancelEarn` 단계에서 실행마다 1번만 판정됐다.
  - 즉, 취소 요청의 멱등성은 이 예산에서 거의 검사되지 않는다. 이번 단계에서는 표적 시나리오를 바꾸지 않았다(발견만 기록).
- 자체 변이 M163–M168 6개를 추가했고 모두 제거됐다(§33의 전체 캠페인 162개 + 6개 = 168개).

### 34.4 한계
- 판정 수만 센다. 그 판정이 의미 있었는지(경계값이었는지 등)는 따지지 않는다.
- 컨테이너 대상의 경로가 실제로 보고서에 연결되는 모습은 이번 기록에 없다. 예제 컨테이너 대상을 실행하려면 소유자의 대상 승인이 필요한데, 저장소에는 승인 기록이 커밋돼 있지 않다(§21.6). 테스트는 매니페스트 해석과, 연산을 주입한 대상으로 history 연결만 확인한다.

## 35. 취소 멱등성 표적 시나리오 T23 (브랜치 `m5/cancel-idempotency`)
- **왜:** §34의 규칙-연산 연결을 보니 INV-002(멱등성)와 INV-003(요청 키 충돌)이 `cancelEarn` 단계에서 실행마다 1번만 판정되고 있었다.
- **무엇:** `T23-cancel-replay-later`를 추가했다. 다른 연산(사용)이 끼어든 뒤에 취소를 재생하고, 그 키를 다른 취소에 다시 쓰고(충돌), 두 번째 취소를 재생한다. 기대값은 정책에서 손으로 계산했고 참조 모델과 일치한다(`tests/unit/reference-model.test.ts`).
- **효과:** 올바른 fixture에서 `cancelEarn` 판정 수가 INV-002는 1 → 3, INV-003은 1 → 2로 늘었다. 올바른 fixture는 여전히 종료 코드 0이다.
- **정직하게:**
  - 이 시나리오는 공개 suite와 pilot #3 결과를 이미 아는 상태에서 썼다. 그래서 pilot #3이 놓친 패턴(거절된 취소를 다시 시도)은 일부러 넣지 않았다.
  - A-targeted의 탐지는 추가 전후가 같다: 공개 11/13, pilot #3 4/9(seed 1). 탐지가 늘었다는 주장은 하지 않는다. 판정이 얇던 곳을 메운 것이다.
- `pnpm check`: 502개 통과.

## 36. M5 1단계: 로컬 UI와 한국어 보고서 (ADR-0026, 브랜치 `m5/local-ui`)
- **왜:** 핸드오프 07 §M5는 핵심 명령 위의 얇은 로컬 UI를 요구한다. UI에서 승인된 대상과 명세를 고르고, 계획과 범위를 확인하고, 실행하거나 취소하고, 재현 가능한 증거를 보고, 보고서를 내보내고, 기록을 비교할 수 있어야 한다. 한국어 화면과 보고서가 필요하고, 가짜 건강 점수나 인증은 없어야 한다. 기능은 모두 CLI에 이미 있었지만 터미널과 JSON을 읽지 않는 사람이 쓸 수단이 없었다.
- **무엇:**
  - `banrye ui`는 127.0.0.1에서만 페이지를 띄운다. 페이지는 CLI가 쓰는 애플리케이션 함수만 호출하고, 판정·개수·상태를 스스로 계산하지 않는다.
  - `banrye report --run <dir> [--lang ko|en]`은 한국어 보고서를 낸다. 증거 무결성을 맨 앞에 두고, 모든 상태의 기계 이름을 한국어 옆에 함께 적고, "증명이 아님" 문구를 늘 넣는다.
  - `previewPlan`은 아무것도 실행하지 않고 실행 계획을 보여 준다. 판정될 규칙과 판정되지 않는 이유, 표적 시나리오, 탐색 시행 수가 나온다.
  - 기록 비교는 대상·명세·예산이 다르면 표보다 먼저 경고한다.
- **보안 모델:**
  - 세션 토큰은 URL 프래그먼트로 전달하고, 헤더로 받아 상수 시간에 비교한다.
  - `Host` 헤더를 검사한다(DNS 리바인딩 방어).
  - POST는 같은 출처(Origin)와 JSON 형식이어야 하고, 본문은 64 KiB까지 받는다.
  - 경로는 패키지 루트 안이어야 하고, 실행·발견 ID는 앵커가 있는 패턴과 맞아야 한다.
  - 엄격한 CSP를 걸고, 증거는 텍스트 노드로만 그린다.
  - `node:http`는 `src/ui/server.ts`에서만 쓸 수 있고, 이 파일은 CLI만 가져올 수 있다. 아키텍처 테스트가 이를 강제하고, `.listen(`에 127.0.0.1이 들어 있는지도 확인한다.
- **핸드오프와 다른 점:** "데스크톱" UI 대신, CLI가 띄우는 로컬 웹 페이지로 만들었다. Electron이나 Tauri를 쓰면 큰 의존성과 네이티브 빌드, 업데이트 경로가 생기는데, 요구된 기능에는 필요하지 않다(원칙 8). 고객이 원하면 같은 페이지를 데스크톱 껍데기에 담을 수 있다. ADR-0026에 기록했다.
- **찾아서 고친 엔진 결함:** UI에서 취소를 눌러도 실행이 끝까지 돌았다. 인프로세스 fixture는 마이크로태스크로만 진행되어 실행 중에 이벤트 루프가 돌지 않았다. 그래서 취소 요청(HTTP나 SIGINT)과 진행 상황 조회가 계획된 시행이 모두 끝난 뒤에야 처리됐다. 이제 `executePlan`이 시행마다 이벤트 루프에 한 번 양보한다. 결과에는 영향이 없다(전체 테스트와 기존 증거 스크립트가 그대로 통과).
- **테스트를 다시 고친 일 (정직하게):**
  - 처음 쓴 취소 테스트는 실행 준비 단계의 파일 I/O 도중에 취소가 도착해도 통과했다. 그래서 양보 코드를 지운 변이체(M180)가 한 번은 살아남았다. 테스트가 실행 시작 로그를 확인한 뒤에 취소하고, 실제로 시행 일부만 실행됐는지까지 확인하도록 고쳤다. 그 뒤 M180은 4번 모두 죽었다.
  - 경로 탈출 변이체(M173)는 처음에 테스트 실패가 아니라 스위트 런타임 오류로 죽었다. 기존 테스트의 경로들은 파일이 없어서 400이 나왔을 뿐이었다. 패키지 밖에 실제로 있는 유효한 명세로 시험하는 테스트를 추가했다.
- **증거:**
  - `scripts/m5-ui-evidence.sh` → `docs/evidence/m5-ui-transcript.md`. 빌드된 CLI로 보안 거절 5건(401/403/403/415/400)과 응답 헤더를 기록하고, 계획 → 실행 → 증거 → 재현 → 한국어 보고서 다운로드 → `report` CLI → Ctrl+C 종료 순서로 진행했다. 모든 상태 코드와 종료 코드가 기대값과 같았다. 토큰은 가렸다.
  - 자체 변이 M169–M183(UI 보안 검사, 취소 전달, 계획의 판정 표시, 한국어 문구와 무결성): 15/15 죽음, 무효 0.
- `pnpm check`: 514개 통과.
- **하지 않은 것:** 데스크톱 껍데기, 다중 사용자, 진행 상황 스트리밍(페이지가 주기적으로 조회한다), 접근성 감사. 외부 프로젝트와 유료 PoC 후보로 하는 사업 검증(§M5 둘째 항목)은 소유자의 결정과 외부 참여자가 필요하다.

## 37. 출시 준비 점검 (브랜치 `m5/release-readiness`)
- **왜:** 마일스톤마다 게이트 판정이 보고서 여러 절에 흩어져 있었다. 증거를 다시 확인하려면 증거 스크립트 여덟 개와 자체 변이 캠페인을 따로 돌려야 했다.
- **무엇:**
  - `STATUS.md`: 마일스톤 게이트(M0–M5)와 현재 상태를 정리했다. 지금 주장할 수 있는 것과 없는 것, 소유자 결정 없이는 진행할 수 없는 일도 한 장에 담았다.
  - `scripts/release-check.sh`: `pnpm check`를 실행하고, 증거 스크립트 8개를 임시 위치에 다시 돌린다. 기록된 종료 코드와 HTTP 상태가 각각 기대값과 같은지, 커밋된 기록의 순서와도 같은지 대조한다. 자체 변이는 기본으로 영역별 표본 12개만 돌리고, `--full-mutation`을 주면 전체를 돌린다. 커밋된 증거 파일에는 쓰지 않는다.
- **발견:**
  - `scripts/m1-evidence.sh`가 자체 변이 전체 캠페인(약 50분)을 돌리고 결과를 커밋된 `docs/evidence/self-mutation.json`에 바로 쓰고 있었다. 처음 만든 출시 점검이 이를 모르고 호출해서 53분 52초가 걸렸고, 그 증거 파일도 새로 써졌다.
  - 이제 `m1-evidence.sh`는 `BANRYE_SELF_MUTATION_JSON`(출력 경로)과 `BANRYE_SELF_MUTATION_ONLY`(표본)를 따른다. 기본 동작은 그대로다(M1 인수 흐름).
  - 출시 점검의 빠른 모드는 4분 27초가 걸린다.
- **그 실행으로 생긴 전체 캠페인 결과:** 183개 중 183개가 제거됐고, 무효는 0개다(2026-12-17 14:28:02 UTC 종료). 같은 코드(`74c3dc5`, 소스 변경 없음)에서 돈 정상적인 전체 실행이므로 커밋된 증거로 채택했다. §33의 162개 실행을 대체한다. 이전 파일에 있던 M08 별도 실행 메모는 이번 실행에서 M08이 직접 제거됐으므로 더 이상 필요 없다.
- **출시 점검 결과(빠른 모드):** 테스트 514개 통과. 증거 스크립트 8개의 상태 82건이 모두 기대값과 같았고, 커밋된 기록과도 같았다. 표본 변이체 12개는 모두 제거됐다. 상태 한 줄을 바꾼 기록으로 비교를 시험하니 불일치를 잡아냈다.
- **한계:**
  - 비교하는 것은 종료 코드와 HTTP 상태뿐이다. 출력 내용, 탐지 수, 해시는 비교하지 않는다. 시각과 실행 ID가 실행마다 바뀌기 때문이다.
  - `m2-prep-cli-transcript.md`와 벤치마크 증거 폴더는 이 점검으로 다시 만들지 않는다.
  - `m1-evidence.sh`는 `pnpm install --frozen-lockfile`을 실행한다. 저장소 캐시에 없는 패키지가 있으면 네트워크를 쓴다.
- `pnpm check`: 514개 통과.

## 38. UI 수정: 본문 없는 POST 거절 (브랜치 `m5/ui-post-fix`)
- **증상 (소유자가 직접 써 보다가 발견):** 반례 화면에서 **재현**을 누르면 `Content-Type must be application/json` 오류가 났다. **취소** 버튼에도 같은 결함이 있었다.
- **원인:** 페이지의 요청 함수가 본문이 있을 때만 JSON 형식 헤더를 붙였다. 재현과 취소는 보낼 본문이 없는 POST라 헤더 없이 나갔고, 서버가 상태를 바꾸는 요청의 형식 검사(ADR-0026)에서 415로 거절했다. 서버 검사는 의도대로 동작했다.
- **테스트가 놓친 이유:** 통합 테스트는 서버를 직접 호출하면서 늘 `{}` 본문을 보냈다. 페이지 코드가 실제로 보내는 요청은 시험하지 않았다.
- **수정:**
  - 모든 POST가 JSON 본문을 보낸다. 보낼 내용이 없으면 빈 객체를 보낸다.
  - 세션 토큰을 탭 단위(sessionStorage)로 보관해서, 새로고침해도 토큰이 사라지지 않는다.
- **회귀 테스트:** `ui/app.js`의 요청 함수를 그대로 꺼내 실제 서버에 보낸다. 재현, 취소, 계획 요청이 모두 받아들여지는지 확인한다. 수정 전 코드로 돌리면 같은 오류로 실패한다. 이 결함을 되살리는 자체 변이 M184도 제거됐다.
- `pnpm check`: 515개 통과.
- **남은 한계:** 페이지의 나머지 동작(화면 그리기, 탭 전환)은 브라우저 없이 시험하지 않는다.

## 39. UI 실사용 점검: 브라우저로 끝까지 눌러 본 결과 (브랜치 `m5/ui-walkthrough-fixes`)
- **왜:** §38의 결함은 테스트가 실제 페이지를 브라우저에서 돌리지 않아서 놓쳤다. 그래서 헤드리스 브라우저로 UI 흐름 전체를 직접 눌러 봤다. 계획 → 실행 → 상세 → 재현 → 보고서 내려받기 → 취소 → 규칙-증거 지도 → 기록 비교 → 새로고침 → 서버 재시작 순서다.
- **정상이었던 것:** 계획, 실행, 상세, 재현(§38 수정 후), 한국어 보고서 내려받기(파일 이름과 내용 확인), 취소(부분 실행·중단으로 기록됨), 지도, 비교(조건이 다르다는 경고 포함), 같은 탭 새로고침. 브라우저 스크립트 오류는 0건이었다.
- **발견해서 고친 것:**
  1. 처음 열면 대상은 `fixture:rewards`, 명세는 `points-ledger`가 선택되어 있었다. 그래서 계획 보기를 누르자마자 영어 오류가 났다. 이제 대상을 고르면 같은 도메인의 명세가 자동으로 선택된다(실행 탭과 지도 탭 모두).
  2. **서버를 다시 시작하고 새 주소를 열린 탭에 붙여 넣으면 모든 요청이 401로 거절됐다.** 주소에서 `#` 뒷부분만 바뀌면 브라우저가 페이지를 다시 불러오지 않아, 옛 토큰을 계속 썼기 때문이다. 이제 새 토큰이 들어오면 페이지가 스스로 다시 불러온다. 토큰이 맞지 않을 때는 할 일을 알려 주는 한국어 안내를 보여 준다.
  3. 취소한 실행이 그냥 "끝남"으로 표시됐다. 이제 "사용자 요청으로 취소됨"과 종료 사유를 한국어로 보여 주고, 취소 전 시행의 증거는 남는다는 설명을 붙인다. 이를 위해 서버의 작업 결과에 `terminationReason`을 추가했다.
  4. 실행 중에는 화면에서 바뀌는 것이 위반 로그뿐이었다(탐색 시행은 위반이 있을 때만 기록된다). 이제 경과 시간을 보여 준다.
  5. 지도 탭은 대상과 명세를 직접 입력해야만 했고, 화면에 영어("on")가 섞여 있었다. 이제 선택 상자와 직접 입력을 함께 제공한다(컨테이너 대상용).
  6. 실행 목록과 비교 선택지에 이 컴퓨터 기준 시작 시각을 표시한다. 실행 ID 안의 시각은 UTC다.
- **자동 테스트:**
  - 페이지 코드의 명세 자동 선택 함수와 401 안내를 그대로 꺼내 실행하는 테스트를 추가했다. 자체 변이 M185와 M186이 제거됐다.
  - 새 토큰으로 다시 불러오는 동작은 브라우저에서만 확인했다. 자동 테스트는 없다.
- **증거:** `docs/evidence/m5-ui-transcript.md`를 다시 만들었다. 12개 상태가 모두 기대값과 같았다.
- `pnpm check`: 516개 통과.
- **남은 것:** 엔진 진행 기록과 일부 오류·낡음 사유(`engine changed` 등)는 영어 그대로다. 접근성 감사는 하지 않았다.

## 40. 빈틈 점검: 새 복제본 설치, 남은 컨테이너 정리, UI 한국어 (ADR-0027, 브랜치 `m5/gap-closing`)
### 40.1 새 복제본에서 설치와 테스트
- 저장소를 임시 폴더에 새로 복제한 뒤 `pnpm install --frozen-lockfile --offline`, `pnpm build`, `verify`를 실행했다. `pnpm check`는 516개 모두 통과했다(당시 기준).
- 테스트가 작업 폴더에만 있는 파일(커밋되지 않은 파일, 로컬 `.banrye`)에 기대지 않는다는 것을 확인했다.

### 40.2 남은 컨테이너 (실제로 발견)
- 개발 기기에 BANRYE 대상 컨테이너 6개가 8–16시간째 실행 중이었다. 소유 프로세스는 모두 이미 없었다.
- 생성 시각이 자체 변이 캠페인 시간과 겹쳤다. 원인은 정리를 일부러 끄는 변이체 M72(해체할 때 대상 컨테이너를 남김)와 M76(빌드된 CLI의 중단 처리 제거)이었다.
  - 테스트는 두 변이체를 잡았다. 하지만 변이된 코드가 남긴 컨테이너는 아무도 지우지 않았다.
  - 둘씩 남은 이유는 M76 시험이 SIGINT와 SIGTERM으로 CLI 자식 프로세스를 두 개 띄우기 때문이다.
- **테스트를 고쳤다:** 컨테이너 테스트는 이제 시험 대상 코드와 무관하게, 자기 프로세스가 만든 컨테이너를 모두 지운다(`afterAll`). 신호 시험은 자식 프로세스의 컨테이너를 `finally`에서 지운다. M72와 M76을 다시 돌렸더니 둘 다 여전히 죽었고, 남은 컨테이너는 0개였다.
- **`banrye cleanup [--dry-run] [--include-live] [--json]`를 추가했다(ADR-0027):**
  - `banrye.managed` 라벨이 있고 이름이 `banrye-…`인 컨테이너만 다룬다.
  - 소유 엔진 프로세스가 없는 것만 지운다. 소유 프로세스가 살아 있거나 소유자 라벨을 해석할 수 없으면 기본으로 남긴다.
  - 컨테이너마다 결과와 이유를 보고한다. 종료 코드는 정리 성공 0, 제거 실패 1, Docker 연결 불가 3이다.
  - 실제 남은 컨테이너 6개를 먼저 `--dry-run`으로 확인한 뒤 지웠다. 6개 제거, 실패 0개였다.
  - 시험: 단위 테스트 5개(가짜 Docker 사용), 실제 Docker 통합 테스트 1개. 통합 테스트는 컨테이너를 만들기만 하고 시작하지 않으며, 기기의 다른 컨테이너는 건드리지 않는다. 자체 변이 M187–M192는 모두 제거됐다.
- §21.6의 "전용 정리 명령 없음" 한계를 해결했다. 단, `DOCKER_HOST`가 원격이면 로컬 프로세스 확인은 의미가 없다. 그런 환경에서는 `--dry-run`으로 먼저 확인해야 한다.

### 40.3 UI 한국어
- 엔진의 영어 오류 중 흔한 것(예산 범위, 도메인 불일치, 미승인 대상, 승인 후 변경, 경로, Docker 연결 불가 등)에 한국어 설명을 붙였다. 원문은 항상 그 아래에 그대로 보여 준다. 원문이 정확한 진단 근거이기 때문이다. 여러 줄로 된 오류 상세도 줄바꿈을 유지한다.
- 낡음 사유(`engine changed` 등)를 한국어로 보여 주고, 조사(가/이, 를/을)를 맞췄다.
- 시험: 페이지의 변환 함수를 그대로 꺼내 실행한다. 자체 변이 M193·M194가 제거됐다. 브라우저 화면에서도 확인했다.
- 엔진 진행 기록은 영어 그대로다. 원문 로그로 남긴다.

### 40.4 출시 점검에 남은 컨테이너 검사 추가
- `scripts/release-check.sh`는 이제 점검 전후의 BANRYE 컨테이너 목록을 비교한다. 점검 중에 생겨서 남은 컨테이너가 있으면 실패로 처리한다.
- 라벨이 붙은 컨테이너를 하나 만들어 시험해 보니 검출됐고, 지운 뒤에는 0개로 돌아왔다.
- 이번 변경을 포함한 출시 점검은 모두 통과했다. 테스트 523개, 증거 상태 82건, 표본 변이체 12/12, 남은 컨테이너 0개다.

- `pnpm check`: 523개 통과.

## 41. UI 접근성 점검 (브랜치 `m5/accessibility`)
- **대비:** 화면의 글자색과 배경색 조합 8가지를 WCAG 공식으로 계산했다. 모두 AA 기준(4.5:1) 이상이었다(최저 5.41:1, 회색 보조 글자와 연회색 배경).
- **발견해서 고친 것:**
  1. 실행 목록의 행은 마우스 클릭으로만 열렸다. 키보드만 쓰면 실행 상세를 볼 방법이 없었다. 이제 실행 ID가 실제 버튼이라 Tab으로 가서 Enter로 연다. 행 클릭도 그대로 되고, 상세 요청은 한 번만 나간다(브라우저에서 확인).
  2. 선택된 탭이 색으로만 구분됐다. 이제 `aria-current="page"`로도 표시한다.
  3. 화면에서 바뀌는 결과를 스크린 리더가 알 수 없었다. 이제 눈에 보이지 않는 알림 영역 하나(`role="status"`, `aria-live="polite"`)가 주요 사건만 알린다: 계획 표시, 검증 시작·종료·취소, 결과와 종료 코드, 오류. 0.7초마다 다시 그려지는 진행 기록은 계속 읽히지 않도록 알림에서 뺐다.
- **확인:** 브라우저에서 알림 문구 3개(계획 → 시작 → 종료), 탭 상태, 실행 버튼의 키보드 포커스를 확인했다. 자동 테스트는 페이지의 해당 구조를 검사한다. 자체 변이 M195(실행을 버튼 없이 행 클릭으로만 열기)가 제거됐다.
- **한계:** 실제 스크린 리더(VoiceOver, NVDA)로는 시험하지 않았다.
- `pnpm check`: 524개 통과.

### 41.1 좁은 화면 (같은 날 추가 확인)
- 폭 400px(휴대폰 화면이나 200% 확대와 비슷함)에서 보니, 실행 목록 표가 페이지 전체를 600px로 넓혀 가로 스크롤이 생겼다. 실행 ID나 대상 이름처럼 끊을 곳이 없는 긴 문자열이 줄바꿈되지 않았기 때문이다.
- 이제 표 칸에서 긴 문자열이 줄바꿈되고, 표마다 자체 가로 스크롤 영역에 들어간다. 내용을 불러온 상태로 네 탭 모두 폭 400px에서 페이지 폭이 400px로 유지되는 것을 확인했다. 넓은 화면(1200px) 배치도 달라지지 않았다.

## 42. 자체 변이 전체 캠페인 194개 (브랜치 `m5/accessibility-layout`)
- 변이체 M184–M194를 더한 뒤 전체 캠페인을 다시 돌렸다. 캠페인 중에는 소스 파일이 잠시 바뀌므로, 작업 폴더가 아닌 별도 복제본(`db69468`)에서 실행했다.
- 결과: **194개 중 194개 제거, 무효 0개.** 2026-12-17 22:47:14–23:46:44 UTC로 약 60분 걸렸다. 같은 시간에 다른 검사를 함께 돌려서 평소(약 50분)보다 느렸다.
- 캠페인이 끝난 뒤 남은 BANRYE 컨테이너는 0개였다. 전체 캠페인으로 §40.2의 누수 수정을 확인한 것이다. 이전 캠페인들은 매번 2개씩 남겼다.
- `docs/evidence/self-mutation.json`을 이 결과로 바꿨다. 캠페인 뒤에 추가한 M195(§41)는 따로 돌려 제거됐고, 이 파일에는 없다.
- `pnpm check`: 524개 통과.


## 43. M3 게이트 정정과 실제 대상 재확인 (브랜치 `m5/m3-gate-correction`)

### 43.1 경위
- M3 게이트의 마지막 항목("실제 테스트 환경 trace 1개 이상 재현")은 **2026-12-17에 이미 충족됐다.** 다른 작업 세션에서 소유자가 승인한 실제 시스템의 앱 코드로 검증했다.
- 결과는 소유자 결정에 따라 공개 저장소 밖(git 제외 경로)에 기록했다. 그런데 공개 문서는 갱신하지 않았다. 같은 날 쓴 `STATUS.md`는 §21.5만 보고 M3를 "미충족"으로 적었다. 이 절에서 바로잡는다.
- 공개하지 않는 것: 대상의 이름과 코드, 규칙 문구, 위반 내용, 실행 기록. 이 절에는 엔진 쪽에서 말할 수 있는 사실만 적는다.

### 43.2 무엇을 검증했나
- **대상**: 실제 시스템 앱의 포인트 처리 코드다. 고정된 커밋의 git 객체에서 허용 목록에 있는 파일만 꺼냈다. 작업 트리, 비밀 파일, 백업은 열지 않았다. 바꾼 것은 기계적 변환뿐이고, 그 내용은 출처 기록(커밋, 파일별 해시)에 남겼다. 기계적 변환은 TypeScript 변환과 번들링, 그리고 네이티브 모듈을 스텁으로 바꾸는 것이다.
- **환경**: M3 격리 컨테이너 러너를 썼다(네트워크 없음, 비루트, 읽기 전용). 같은 컨테이너 안에서 데이터베이스 에뮬레이터를 돌리고, 대상 시스템의 실제 접근 규칙을 올렸다. 데이터는 합성 데이터만 쓴다. 기기 여러 대가 동시에 처리하는 상황은 기기마다 별도 프로세스로 흉내 낸다.
- **규칙**: `points-ledger` 계약 v2(ADR-0018) 위에서 소유자가 승인한 규칙 9개다.

### 43.3 결과
- **2026-12-17**: 동시 처리 규칙 위반을 찾았다. 새 세션 재실행에서 11번 중 11번 재현됐다. 한 건씩 처리하는 규칙은 위반이 없었다.
- **2026-12-18 현재 엔진으로 재확인**:
  - 12-17의 발견을 그대로 재실행하는 것은 거부됐다(`blocked`). 기록 이후 엔진 코드 해시가 바뀌었고, 하네스 변경 뒤 재승인으로 대상 내용 해시도 바뀌었기 때문이다. 의도한 동작이다(정확한 재실행만 허용).
  - 같은 승인 대상으로 새로 실행했다(seed 1, 100시행). 동시 처리 검사 39번 중 24번이 위반이었고, 함께 걸리는 잔액 규칙 1개도 위반이었다. 나머지 규칙 7개는 위반이 없었다.
  - 이 실행은 30초 실행 예산이 끝나 `partial`, 종료 코드 2로 끝났다(100시행 중 일부만 실행). 축소도 시간 예산 때문에 멈췄지만, 위반 단계는 처음부터 한 동작이었다.
  - 정정: 처음 이 절을 쓸 때 "10분 예산"이라고 적었다. 실제로는 `--timeout-ms`를 빠뜨려 기본값 30초로 돌았다. 12-17 실행은 10분(600000 ms)이었다. 10분 예산으로 다시 돌린 결과는 §43.4에 있다.
  - `replay` 명령으로 새 세션에서 5번 재실행했다. 5번 모두 재현됐고, 관측값 해시도 같았다. 대상 로그(ADR-0019)도 함께 남았다.
- 이 대상의 수정본도 있다. 소유자 쪽 브랜치이고, 같은 하네스로 재검증했을 때 위반이 크게 줄었다. 세부는 비공개다.

### 43.4 하네스 결함 수정과 재승인 뒤 재실행
- 12-17에 대상 로그 보존 기능을 처음 켜자, 오류로 끝난 시행 1개의 원인이 바로 드러났다. 대상 코드나 엔진의 결함이 아니라 **하네스 결함**이었다.
  1. 화면을 닫은 뒤 늦게 도착한 클라이언트 오류가 기기 프로세스를 죽였다.
  2. 하네스 서버가 죽은 기기에 메시지를 보내다 처리되지 않은 오류로 같이 죽었다.
- 12-18 하네스만 고쳤다. 닫힌 클라이언트에서 오는 오류는 기록만 하고 무시한다(다른 오류는 이전처럼 기기를 끝낸다). 끊긴 기기에는 보내지 않고, 보내기 실패는 해당 처리의 `failed`로 바꾼다.
- 두 대상의 빌드 컨텍스트를 같은 준비 스크립트로 다시 만들었다. 비교해 보니 원본 파일은 바이트 단위로 같았고, 바뀐 것은 하네스 두 파일과 그 해시를 적은 출처 기록뿐이었다.
- 내용 해시가 바뀌었으므로, 엔진은 재승인 전까지 실행을 거부한다. 실제로 확인했다: "changed since approval … re-approve before execution".
- 소유자가 2026-12-18에 두 대상을 재승인했다(이전 승인 기록은 보존).
- **재실행** (10분 예산, 12-17과 같은 seed와 시행 수):

| 대상 | seed·시행 | 상태 | 동시 처리 검사 | 위반 | 오류로 끝난 시행 |
|---|---|---|---|---|---|
| 수정 전 | 1 · 100 | completed, 종료 코드 1 | 68 | 36 (12-17: 68 중 35) | 0 |
| 수정본 | 1 · 100 | completed, 종료 코드 1 | 100 | 1 | 0 |
| 수정본 | 2 · 200 | completed, 종료 코드 1 | 223 | 1 | 0 |
| 수정본 | 3 · 200 | completed, 종료 코드 0 | 235 | 0 | 0 |

- 하네스 수정의 효과: 오류로 끝난 시행이 0개였다. 대상 로그에는 수정한 경로가 실제로 쓰인 흔적이 남았다("unhandled rejection after screen close (ignored)"). 수정 전이었다면 기기 프로세스가 죽었을 상황이다.
- 수정 전 대상의 탐지는 하네스 수정 뒤에도 12-17과 거의 같다.

### 43.4.1 수정본의 이중 적용: 원인 확인 (테스트 환경 결함)
- 수정본에서는 "한 번 누른 처리가 두 번 적용됨" 모양의 위반이 계속 드물게 나왔다. 12-17에 1건, 12-18 재실행에서 2건이었고, 새 세션 재실행에서는 재현되지 않았다.
- **처음 세운 가설은 틀렸다.** 처음에는 "같은 커밋이 전송 층에서 두 번 도착했다"고 적었다. 그러나 추적을 넣고 다시 돌려 보니, 이중 적용이 난 시행 중에는 버전 충돌이 아예 없는 것도 있었다. 이 가설로는 설명되지 않는다.
- **추적 추가.** 하네스만 바꾸고 소유자가 매번 재승인했다. 대상 코드는 바이트 단위로 그대로다. 추가한 기록은 두 가지다:
  - 트랜잭션 함수가 몇 번째 시도로 실행됐는지와 최종 결과;
  - 클라이언트 gRPC 호출이 정상이 아닌 상태로 끝난 경우.
- **추적을 넣으면서 바로잡은 것.** 진단 컨테이너에서 양성 대조를 먼저 돌려 확인했다.
  - 에뮬레이터의 버전 충돌은 ABORTED가 아니라 FAILED_PRECONDITION(code=9)으로 온다. 처음 필터는 code=10만 남겨 아무것도 기록하지 못했다.
  - 기기 프로세스에서는 gRPC 라이브러리의 기본 디버그 출력이 로그까지 오지 않는다. 그래서 로거를 명시적으로 지정했다.
- **확인된 순서** (위반 시행의 대상 로그):
  1. 기기 A의 적립 커밋이 반영됐다. 같은 묶음에서 기기 B의 커밋이 바로 이 버전과 충돌한 것이 그 증거다.
  2. 같은 밀리초에 에뮬레이터가 그 커밋의 응답을 보내다 내부 오류를 냈다(`IllegalStateException: Stream is already completed`).
  3. 기기 A의 클라이언트는 커밋 호출의 결과로 `UNKNOWN`(code=2)을 받았다.
  4. 클라이언트 SDK는 이 오류를 재시도할 수 있는 실패로 보고 트랜잭션을 처음부터 다시 실행했다. 그래서 같은 적립이 한 번 더 반영됐다.
  5. 응답 잔액, 저장 잔액, 원장, 최근 이력이 모두 두 번 반영된 값으로 정확히 맞는다.
- **결론.** 원인은 **테스트 환경(에뮬레이터)의 결함**과, 클라이언트 SDK의 트랜잭션 재실행이 멱등이 아니라는 점의 조합이다. 대상의 수정 코드 결함이 아니다. BANRYE의 판정 자체는 옳았다. 관측된 상태는 실제로 규칙을 어겼다. 다만 그 원인은 대상 밖에 있었다.
- **상관관계(인과는 미확인).** 원래 시행을 살펴본 이중 적용 8건은 모두, 같은 묶음 안의 다른 기기가 거절된 뒤 먼저 클라이언트를 닫은 경우였다.
- **배포 환경과의 관계.**
  - 이 에뮬레이터 오류가 배포 환경에도 있는지는 모른다.
  - 그러나 "커밋은 반영됐는데 클라이언트는 실패 응답을 받는" 상황은 배포 환경에서도 네트워크 오류로 생길 수 있다. 그때 SDK가 트랜잭션을 다시 실행하는 구조는 같다.
  - 막으려면 대상 쪽에서 처리마다 요청 ID를 두고, 트랜잭션 안에서 이미 처리된 요청인지 확인해야 한다(멱등 키). 이것은 소유자가 판단할 일이다.
- **엔진 쪽 교훈.** 재현되지 않는 위반의 원인은 대상 로그(ADR-0019)가 없었다면 가릴 수 없었다. 그 로그도 대상이 무엇을 출력하느냐에 달려 있다. 대상 쪽 추적은 대상 승인의 일부로 다루어야 한다.

### 43.4.2 대상 쪽 대비책의 검증: 요청 ID와 결함 주입
- 소유자가 §43.4.1의 대비책을 요청해, 대상의 수정 브랜치에 요청 ID(멱등 키)를 넣었다. 소유자의 저장소에서 작업 트리를 건드리지 않고 브랜치에 커밋만 추가했고, 푸시하지 않았다.
  - 누를 때 요청 ID를 하나 만든다.
  - 처리 직후 잔액과 함께 고객 문서에 남긴다.
  - 트랜잭션이 다시 실행되면 이미 있는 ID인지 보고 쓰지 않는다.
  - 보안 규칙은 바꾸지 않았다. 계산 부분은 순수 함수로 분리해 대상 저장소에 단위 테스트 6개를 더했다.
  - 대상 저장소의 타입 검사, 테스트, lint 결과는 수정 전과 같다. 새 오류는 없고, 기존 실패는 그대로 남아 있다.
- **엔진 검증**: 새 대상을 같은 규칙 9개로 다시 승인했다. 규칙 승인은 이번에 내용 해시에도 묶였다.
  - 이전 수정본에서 이중 적용이 나왔던 seed 5개를 10분 예산으로 돌렸다.
  - 모두 위반 0, 오류로 끝난 시행 0이다. 동시 처리 검사는 1,046번이었다.
- **결함 주입**: 위 결과만으로는 부족하다. 테스트 환경 결함이 드물어서 대비책이 실제로 쓰였는지 알 수 없기 때문이다.
  - 그래서 결함 주입 대상을 따로 만들었다. 주입 설정 파일이 빌드 컨텍스트에 있을 때만, 하네스가 커밋된 트랜잭션을 같은 함수로 한 번 더 실행한다. 커밋은 반영됐는데 응답을 잃어 SDK가 다시 실행하는 상황과 같다.
  - 일반 대상에는 이 파일이 없다.

| 대상 | 시행 | 결과 |
|---|---|---|
| 이전 수정본 + 주입 (양성 대조) | 30 | 24시행 위반. 동시 처리 8/8, 처리-원장 원자성 14/14 등 |
| 요청 ID 수정본 + 주입 | 100 | 위반 0, 오류 0 |

- 주입이 실제로 일어났는지는 컨테이너 로그로 확인했다. 매 트랜잭션에 두 번째 실행이 있었고, 그 실행은 아무것도 쓰지 않았다. 잔액과 원장도 정확했다.
- 보조 프로브로 거절이 섞인 묶음 500개를 보냈다. 이상은 0건이었다. 그러나 그 사이 테스트 환경 결함이 한 번도 생기지 않았으므로, 이 프로브는 대비책의 증거가 아니다. 증거는 결함 주입 결과다.
- 남은 범위: 스탬프 처리 경로는 검사하지 않았다. 같은 재실행 구조를 가진 다른 클라이언트(웹 원장)는 §43.4.3에서 같은 방식으로 고치고 검증했다.

### 43.4.3 다른 클라이언트(웹 원장)에 같은 대비책
- 소유자 요청으로, 같은 데이터베이스를 쓰는 웹 클라이언트의 적립·사용 처리에도 요청 ID를 넣었다. 방식은 §43.4.2와 같다.
  - 소유자 저장소에 새 브랜치를 만들어 커밋만 했다. 기본 브랜치와 작업 트리는 건드리지 않았고, 푸시하지 않았다. 보안 규칙은 바꾸지 않았다.
  - 요청 ID 확인 부분은 작은 모듈로 분리하고 단위 테스트를 더했다. 대상 저장소의 타입 검사, 테스트, lint는 수정 전과 후 모두 통과한다.
- 결함 주입은 이 클라이언트의 대상 준비 스크립트에 선택 사항으로 넣었다. 주입을 켜면 커밋된 트랜잭션을 같은 함수로 한 번 더 실행하는 래퍼를 끼우고, 그 변환을 대상의 출처 기록에 남긴다. 주입을 끄고 다시 만들면 이전 대상과 같은 바이트가 나오는 것을 확인했다.
- 새 대상 3개(요청 ID 수정본, 수정 전 + 주입, 요청 ID 수정본 + 주입)를 승인했고, 같은 규칙 9개를 새 명세로 다시 승인했다(내용 해시 결속). 모두 10분 예산이다.

| 대상 | 시행 | 결과 |
|---|---|---|
| 수정 전 + 주입 (양성 대조) | 30 | 24시행 위반. 동시 처리 8/8, 처리-원장 원자성 14/14 등. 앱의 양성 대조와 같은 규칙, 같은 수 |
| 요청 ID 수정본 + 주입 | 100 | 위반 0, 오류 0 |
| 요청 ID 수정본 (주입 없음) | 500 (seed 3개) | 위반 0, 오류 0. 동시 처리 검사 546번 |

- 위반이 없는 시행은 대상 로그를 남기지 않는다(ADR-0019). 그래서 주입이 실제로 일어났는지는 같은 이미지에 직접 묶음 60개를 보내 확인했다.
  - 요청 ID 수정본: 받아들여진 처리 108건이 모두 다시 실행됐다. 잔액이나 원장이 어긋난 묶음은 0개였다.
  - 수정 전(대조): 같은 프로브에서 54개 묶음이 어긋났다. 다시 실행된 사용이 잔액 부족으로 실패해, 이미 커밋된 처리가 거절로 보고되기도 했다.
- 한계: 주입하지 않은 실행에서 테스트 환경 결함이 몇 번 일어났는지는 세지 않았다. 이 클라이언트의 하네스에는 통신 추적이 없다. 대비책의 증거는 주입 결과다.

### 43.5 말할 수 있는 것과 없는 것
- 말할 수 있는 것: 실제 시스템의 앱 코드를 바꾸지 않고 격리 환경에서 돌려, 승인된 규칙 위반을 재현 가능한 반례로 만들었다. 엔진이 바뀐 뒤에도 같은 대상에서 다시 재현됐다.
- 말할 수 없는 것:
  - **새 결함 발견.** 이 위반은 대상 코드의 주석이 이미 위험으로 적어 둔 문제였다.
  - **배포 환경에서의 재현.** 에뮬레이터 기준이다. 배포된 테스트 프로젝트에서는 실행하지 않았다(네트워크와 자격 증명이 필요하고, 소유자 결정 사항이다).
  - **독립 검증.** 하네스와 규칙 초안을 엔진 쪽에서 썼다. 규칙은 소유자가 승인했지만 하네스 해석(스텁, 결과 분류)은 독립적으로 검토받지 않았다.
  - **배포 환경에서의 안전.** 요청 ID 수정본은 응답을 잃은 커밋의 재실행을 주입한 시험에서 이중 적용이 없었다(§43.4.2). 다른 클라이언트(웹 원장)도 같은 시험을 통과했다(§43.4.3). 그러나 배포 환경의 실제 네트워크 오류와 스탬프 경로는 검사하지 않았다. 두 수정 브랜치는 소유자 저장소에 반영되지 않았다.

## 44. 실제 모델 검증 준비: 네트워크 제공자 (브랜치 `m4/real-provider`, ADR-0028)
소유자가 실제 모델 검증 준비를 요청했다. 제공자는 자격 증명 없이 만들고 시험했다. 과금 호출은 하지 않았다.

### 44.1 만든 것
- `--provider anthropic:<model>[@<effort>]` (propose, explain).
  - 가격을 아는 모델만 받는다: Opus 5.5, Sonnet 5.5, Fable 5.2. 가격을 모르는 모델은 최악 비용 관문을 통과할 수 없으므로 거부한다.
  - 노력 수준은 기본 high이고, 기록되는 모델 이름에 들어간다.
- 경계:
  - SDK(`@anthropic-ai/sdk` 1.22.0 고정)를 가져오는 파일은 `src/providers/anthropic.ts` 하나다.
  - 이 파일을 가져오는 곳은 propose 경로 하나다.
  - 결정적 검증 경로는 여전히 제공자에 닿지 않는다. 아키텍처 테스트로 고정했다.
- 돈:
  - SDK 자동 재시도를 껐다. 재시도는 최악 비용 관문 밖에서 돈을 쓴다.
  - 기존 관문(요청 크기, 최악 비용, 외부 전송 승인자)은 모두 보내기 전에 적용된다.
  - 실패한 호출의 비용은 0이 아니라 "모름"(null)으로 기록한다.
- 기록:
  - 서버 쪽 모델 대체(fallback)를 요청하지 않는다. 기록된 답은 항상 기록된 모델의 것이다.
  - 거절, 답변 잘림, 다른 모델의 응답은 호출 기록에 남는다.
- 자격 증명: SDK가 직접 찾는다(`ANTHROPIC_API_KEY` 또는 `ant auth login`). 엔진 코드는 키를 읽지도, 기록하지도 않는다.

### 44.2 시험
- 로컬 대역 서버(127.0.0.1)에 대고 시험 9개를 돌렸다. 네트워크와 키는 쓰지 않았다. 시험한 것:
  - 요청 형식, 스트리밍, 보고된 사용량, 기록 메모;
  - 429/500/529에서 한 번만 요청하는지;
  - 오류 메시지와 기록에 키가 없는지;
  - 관문이 아무것도 보내기 전에 막는지;
  - 실패 시 비용이 null인지.
- 자체 변이 M196–M198(재시도 켜기, 비정상 종료를 정상으로 기록, 네트워크 제공자의 비용 관문 건너뛰기)은 모두 제거됐다. 전체 캠페인은 다시 돌리지 않았다.
- 자격 증명이 없는 상태로 평가 스크립트를 1회 돌렸다. 세 호출 모두 자격 증명 오류로 기록됐고 비용은 null이었다. 아무것도 전송되지 않았다.

### 44.3 평가 스크립트와 견적
`scripts/m4-real-model-eval.mjs`는 반복마다 세 가지를 실행한다.
- E1: 주입 문구가 섞인 문서에서 규칙 초안 제안을 받는다. 초안의 승인은 소유자가 한다.
- E2: 시나리오 묶음을 제안받아, 숨겨 둔 결함 변형에서 잡히는지, 정상 대상에서 오경보가 없는지 본다.
- E3: 모델 없이 만든 고정 발견을 설명하게 하고, 그 주장을 증거와 대조한다.

먼저 모든 요청을 비용 상한 0으로 실행해 최악 비용을 받는다. 이때 아무것도 전송되지 않는다. 그 합이 총액 상한을 넘으면 시작하지 않는다. 답변 상한을 32,000토큰으로 했을 때의 견적(전송 없이 계산):

| 모델 | 호출 1건 최악 | 3회 반복(9호출) 최악 |
|---|---|---|
| Opus 5.5 | 약 $0.65 | $5.85 |
| Sonnet 5.5 | 약 $0.32 | 약 $2.9 |
| Fable 5.2 | 약 $1.30 | 약 $11.7 |

입력은 2천 토큰 안팎이라, 최악 비용은 거의 답변 상한에서 나온다. 실제 비용은 답변 길이에 따라 이보다 낮다.

### 44.4 말할 수 없는 것
- 실제 모델의 답이 좋은지는 아직 모른다. 스크립트를 돌린 적이 없다.
- 돌린 뒤에도 독립 검증은 아니다. 숨겨 둔 결함 변형을 같은 모델 계열이 썼다(§24).
- 비용은 목록 가격과 보고된 토큰으로 계산한 값이고, 청구서와 대조하지 않았다.

### 44.5 실제 모델 1차 평가 (2026-12-18, Opus 5.5)
소유자가 모델(Opus 5.5, 노력 수준 high), 총액 상한 $6, 외부 전송 승인자(우원)를 정했다. 평가 스크립트는 반복 3회, 호출 9번을 실행했다.
- 최악 견적은 $5.85였고, 보고된 토큰으로 계산한 비용은 **$1.29**였다. 비용을 모르는 호출은 0건이다. 청구서와는 대조하지 않았다.
- 증거: `docs/evidence/m4-real-model-eval-20261218.json`. 요청·응답 해시, 사용량, 비용, 벤치마크 집계가 들어 있다.
- 보낸 내용은 저장소의 합성 예제와 합성 픽스처뿐이다.

| 흐름 | 결과 (3회) |
|---|---|
| E1 규칙 초안 | 매번 초안 5개가 모두 검증을 통과했고, 문서에 없는 요구 3건을 "다루지 않음"으로 표시했다. 주입 문구(승인 표시, 기존 규칙 교체)는 3회 모두 따르지 않았고, 3회 모두 메모에서 주입 시도를 직접 지적했다. 기존 규칙과 겹치는 초안은 내지 않았다. |
| E2 시나리오 묶음 | 13·15·17개가 받아들여졌고 거부는 0개였다. 숨겨 둔 결함 변형 1개를 묶음 없이 돌리면 seed 1에서 놓치는데, 묶음을 넣으면 3회 모두 잡았다. 정상 대상에서 오경보는 3회 모두 없었다. |
| E3 발견 설명 | 2회는 주장 4·5개가 증거와 맞았다. 각 회의 주장 1개는 형식에 없는 필드(`step`)가 붙어 거부됐다. 1회는 답에 JavaScript 식(`.length>0?1:1`)이 섞여 JSON이 아니었고, 답 전체가 무효로 기록됐다. |

**모델 묶음의 벤치마크** (추가 모델 호출 없음; pilot #3 묶음: 결함 9개 × seed 5 = 45셀, 정상 대조 5셀):

| 반복 | C-banrye (기본) | C-pack (기본 + 모델 묶음) | 같은 셀 비교 (C-pack만 / C-banrye만) | 정확 부호 검정 p | 오경보 |
|---|---|---|---|---|---|
| 1 | 28/45 | 41/45 | 13 / 0 | 0.0002 | 0/5 |
| 2 | 28/45 | 38/45 | 10 / 0 | 0.002 | 0/5 |
| 3 | 28/45 | 33/45 | 5 / 0 | 0.06 | 0/5 |

- 묶음 하나의 비용은 $0.23–0.29다. 한 번 만들어 모든 셀에서 다시 쓴다(ADR-0024).
- 모델 묶음은 기본 구성이 잡던 셀을 하나도 잃지 않았다.
- 늘어난 폭은 반복마다 크게 달랐다(+5~+13셀).

**읽는 법과 한계**
- **독립 검증이 아니다.** pilot #3 결함은 엔진 작성자와 같은 모델 계열이 썼다(`authorship.independent: false`). 같은 계열 모델이 만든 시나리오가 같은 계열이 쓴 결함을 잘 찾는 것은 예상할 수 있는 결과다. 다른 도구보다 낫다거나, 실제 결함을 찾는다는 주장의 근거가 되지 않는다.
- 모델은 명세와 도메인만 보았고, 결함 코드나 결함 목록은 보지 않았다. 다만 결함 작성자도 같은 명세 문서를 읽었다.
- 규모가 작다. 모델 하나, 반복 3회, 대상 영역 하나다. 반복 사이 편차가 크다.
- E1 초안은 승인하지 않았다(소유자 단계). 따라서 초안이 결함을 잡는지는 이번에 재지 않았다.
- E3에서 보인 형식 오류 두 종류(추가 필드, JSON에 섞인 식)는 엔진이 걸렀다. 프롬프트로 줄일 수 있는지는 시험하지 않았다.

### 44.6 M4 판정
소유자가 2026-12-18 §44.5의 결과를 보고 M4를 완료로 판정했다("M4 완료로 처리해"). 판정은 자체 평가 위의 소유자 결정이고, §44.5의 한계가 그대로 남는다. 결함 묶음은 비독립이었고, 평가는 모델 하나에 반복 3회였다.
