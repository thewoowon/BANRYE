# First Claude Code task

Copy the following instruction into Claude Code:

```text
Read CLAUDE.md and all required documents in this handoff. Inspect the actual working tree before modifying anything. Implement M0 and M1 in executable vertical slices according to work/M0-M1.md and work/ACCEPTANCE.md. Run real build, typecheck, unit/integration tests, CLI verify and replay; retain actual artifacts. Use only approved synthetic fixtures and independent deterministic oracles. Do not execute Pointo or unknown repositories, use external model services, or begin M2+. Report met/unmet/blocked gates, commands and exit codes, reproducible evidence, limitations and ADRs using the implementation report template. Do not stop at a plan if safe implementation is possible. Start implementation.
```

## Original implementation mandate

## 0. Claude Code에게 전달하는 작업 지시

너는 단순한 코드 작성자가 아니라 본 제품의 초기 구현을 책임지는 엔지니어다. 이 문서를 제품의 기술적 기준선으로 삼아라. 목표는 범용 테스트 도구, LLM wrapper, 테스트 생성기를 만드는 것이 아니다. **업무 명세 위반을 능동적으로 탐색하고, 재현 가능한 증거로 판정하는 독립 검증 엔진**을 만드는 것이다.

우선 작업 디렉터리와 기존 코드/패키지 관리 방식을 읽기 전용으로 조사하라. 빈 저장소라면 아래의 기준 아키텍처로 초기화하라. 기존 저장소가 있다면 사용자 소스와 설정을 임의로 덮어쓰지 말고 충돌 사항을 기록하라. Pointo 저장소가 실제로 제공되지 않았다면 합성 rewards fixture를 사용하라. Pointo의 기술 스택, 데이터 모델, API를 추정해 실제 시스템이라고 표현하지 마라.

첫 번째 실행에서 **Milestone M0와 M1의 작동하는 수직 슬라이스**를 목표로 하라. 계획만 작성하고 종료하지 말되, 실행 환경 또는 접근 권한이 없으면 해당 게이트를 실패/차단 상태로 기록하라. 후속 기능을 위한 빈 클래스, 더미 결과, 가짜 성공 표시를 양산하지 마라. 기존 사용자 변경을 되돌리거나 프로덕션에 배포하지 마라. 사용자의 명시적 승인 없이 외부 API 비용을 발생시키거나 원격 코드 전송을 하지 마라.

작업이 끝나면 실제 실행 명령, 테스트 결과, 재현 가능한 반례, 알려진 한계, 다음 마일스톤을 보고하라. 실패한 테스트를 지우거나 기대값을 약화시켜 통과시키지 마라. 테스트에서 검증하는 제품 코드와 판정 기준은 독립적으로 유지하라.
