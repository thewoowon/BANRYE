# Independent Verification Engine — Implementation Handoff

**Version:** 0.1.0 | **Packaged:** 2026-12-10 KST | **Working name:** verifier (temporary)

AI가 만든 소프트웨어를 독립적으로 검증하는 엔진. 초기 목표는 승인된 업무 불변식 위반을 찾고, 반례를 축소하고, 결정론적으로 판정하며, 증거와 재현 경로를 남기는 것이다.

## 시작 방법

1. ZIP을 비어 있는 작업 디렉터리에 풀거나 기존 저장소에 충돌 없이 복사한다. 기존 `CLAUDE.md`가 있다면 덮어쓰지 않고 지침을 병합한다.
2. 해당 디렉터리에서 Claude Code를 실행한다.
3. `START_HERE.md`의 작업 프롬프트를 전달한다. `CLAUDE.md`는 지속적인 프로젝트 규칙이다.
4. M0/M1을 구현하고 실제 명령과 증거를 통해 완료 게이트를 평가한다.

## 문서 지도

| 파일 | 역할 |
|---|---|
| `CLAUDE.md` | 지속 지침 및 우선순위 |
| `START_HERE.md` | 최초 작업 프롬프트 |
| `docs/01-product-strategy.md` | 제품 정의, 경쟁 전략, 이론 |
| `docs/02-architecture.md` | 전체 아키텍처, 기술 스택, 저장소 구조 |
| `docs/03-domain-contracts.md` | 타입, 명세, 상태 판정, rewards 규칙 |
| `docs/04-verification-engine.md` | 반례 탐색, 증거, 재현, CLI |
| `docs/05-execution-security.md` | 격리, 데이터 전송, 운영 환경 금지 |
| `docs/06-benchmark-protocol.md` | 비교군, 지표, 실험 설계 |
| `docs/07-roadmap-and-gates.md` | M0~M5, 단계별 완료 조건 |
| `docs/08-completion-report.md` | 실제 구현 결과 보고 양식 |
| `docs/09-references.md` | 기술·경쟁 자료 |
| `work/M0-M1.md` | 첫 작업 단위 및 실행 체크리스트 |
| `work/ACCEPTANCE.md` | 합격 기준과 증거 매핑 |
| `work/DECISIONS.md` | 잠정 결정과 유보 사항 |
| `templates/IMPLEMENTATION_REPORT.md` | 구현 결과 기록 템플릿 |
| `archive/original-handoff.md` | 이전 339줄 원본 보존 (참조용) |

## 범위와 상태

이 패키지는 구현 지침과 설계 문서이며 실행 가능한 엔진 소스가 아니다. M0/M1에서는 합성 rewards fixture만 실행한다. Pointo 저장소, 운영 데이터, 실제 경쟁사 성능, 고객 수요는 검증하지 않았다. 기술 스택과 가격/시장 가설은 잠정적이다. 신규 규칙이나 세부 구현 결정은 ADR에 기록한다.

우선순위: 안전 및 사용자 권한 → 승인된 명세/증거 원칙 → M0/M1 완료 조건 → 잠정 기술 선택. `archive`는 기존 원본의 보존본이며 별도의 추가 요구사항이 아니다. 문서 충돌은 조용히 덮지 말고 기록하고 가장 보수적인 해석을 택한다.
