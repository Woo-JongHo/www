# 검증 기록

<a id="attempt-8805ce5b-7d78-4564-becb-40eaae69279f"></a>
## 검증 시도 — 2026-12-29T08:51:30.438Z

- 시도 ID: `attempt-8805ce5b-7d78-4564-becb-40eaae69279f`
- 실행 시각: 2026-12-29T08:51:30.206Z ~ 2026-12-29T08:51:30.438Z
- 명령과 인자: `["~/.bun/bin/bun","test","test/native-activity.test.ts","test/agent-overview.test.ts"]`
- 명령 결과: 정상 종료, 종료 코드 0, 신호 없음
- 검증 시도 결과: 통과
- 실행기: 실제 자식 프로세스
- 관련 기준: `AC-1`
- 소스 HEAD: `6a471c74d2fef6ccfee51456a9d6500a268523cf`
- 검증 입력: `build.ts`, `docs/architecture`, `docs/specs/ecosystem.md`, `package.json`, `scripts`, `src`, `test`
- 소스 식별: `369b495e1797844d2107a88895632969e36e8e58106991d5c502a36d5fb62579`
- 기준 정의 식별: `3cea101a4c98aade4624aa66cb495faf89cb5ed5b2052b0bc4be1bfba9dcd254`
- 검증 중 소스 유지: 확인
- 검증 중 실행 환경 유지: 확인
- 출력 크기: stdout 28바이트, stderr 37617바이트
- 실행 원문: 보관하지 않음
- 한계: 선언한 입력과 기준만 검사한다. 명령 종료와 기준 연결의 적절성은 별도 검토하며 현재 적용 여부는 소스·기준·실행 환경을 다시 대조한다.

<a id="attempt-e7ce4db9-47d5-4ce7-af82-f2553a763dbe"></a>
## 검증 시도 — 2026-12-29T08:51:49.267Z

- 시도 ID: `attempt-e7ce4db9-47d5-4ce7-af82-f2553a763dbe`
- 실행 시각: 2026-12-29T08:51:31.182Z ~ 2026-12-29T08:51:49.267Z
- 명령과 인자: `["~/.hermes/node/bin/node","scripts/verify-architecture.ts"]`
- 명령 결과: 정상 종료, 종료 코드 0, 신호 없음
- 검증 시도 결과: 통과
- 실행기: 실제 자식 프로세스
- 관련 기준: `AC-2`
- 소스 HEAD: `6a471c74d2fef6ccfee51456a9d6500a268523cf`
- 검증 입력: `build.ts`, `docs/architecture`, `docs/specs/ecosystem.md`, `package.json`, `scripts`, `src`, `test`
- 소스 식별: `369b495e1797844d2107a88895632969e36e8e58106991d5c502a36d5fb62579`
- 기준 정의 식별: `71f7fbdad6b3a2660d841e0db42f6f0961113aad0f50e65f38ad3187bd284390`
- 검증 중 소스 유지: 확인
- 검증 중 실행 환경 유지: 확인
- 출력 크기: stdout 6164바이트, stderr 169바이트
- 실행 원문: 보관하지 않음
- 한계: 선언한 입력과 기준만 검사한다. 명령 종료와 기준 연결의 적절성은 별도 검토하며 현재 적용 여부는 소스·기준·실행 환경을 다시 대조한다.

<a id="attempt-8ffeaf35-8436-4c01-9e27-383637b895c8"></a>
## 검증 시도 — 2026-12-29T08:51:59.589Z

- 시도 ID: `attempt-8ffeaf35-8436-4c01-9e27-383637b895c8`
- 실행 시각: 2026-12-29T08:51:49.928Z ~ 2026-12-29T08:51:59.589Z
- 명령과 인자: `["~/.hermes/node/lib/node_modules/npm/bin/npm-cli.js","run","build"]`
- 명령 결과: 정상 종료, 종료 코드 0, 신호 없음
- 검증 시도 결과: 통과
- 실행기: 실제 자식 프로세스
- 관련 기준: `AC-3`
- 소스 HEAD: `6a471c74d2fef6ccfee51456a9d6500a268523cf`
- 검증 입력: `build.ts`, `docs/architecture`, `docs/specs/ecosystem.md`, `package.json`, `scripts`, `src`, `test`
- 소스 식별: `369b495e1797844d2107a88895632969e36e8e58106991d5c502a36d5fb62579`
- 기준 정의 식별: `eb889bf73d3734891611599f36152b3e2d8890e54e2769f98634a61467e0092c`
- 검증 중 소스 유지: 확인
- 검증 중 실행 환경 유지: 확인
- 출력 크기: stdout 224바이트, stderr 552바이트
- 실행 원문: 보관하지 않음
- 한계: 선언한 입력과 기준만 검사한다. 명령 종료와 기준 연결의 적절성은 별도 검토하며 현재 적용 여부는 소스·기준·실행 환경을 다시 대조한다.

## 이번 반복의 추가 검증

- 고정한 v1 누적 측정 결과와 재현 명령은 로컬 .www/evidence/health-loop 아래 cycles와 reproduce.sh에 보존했다. 최초 사본이 있는 머신에서 재현할 수 있다.
- 합성 이력 1,000개에 대해 활동 이력과 Agent 개요를 직전 사본과 각각 깊은 동등성으로 비교했다. 두 투영 모두 차이가 없었다. 실제 사용자 세션 전체를 재생한 결과는 아니다.
- 지도 73개 노드에서 이전 구현과 대상·방향·참조 순서가 동일했다. 그룹 생성에 한정해 반복 필터의 83,026회 비교를 연결 1,344개 순회로 바꿨다. 실행 시간 배수로 환산하지 않는다.
- Electron 지도 109개 확인 항목, 합성 Native 활동 화면, 새 보고서와 이전 양식의 화면 의미 검사가 통과했다. 관련 원문은 .www/evidence/architecture-dv0PRe/result.json과 health-loop의 activity-ui, reports-ui에 있다.
- 별도 읽기 전용 검토에서 변경 파일 8개를 검토하고 핵심 테스트 4개 파일의 326개 검사를 재실행했다. 실패는 없었다. BoxBox의 파일 단위 정렬 제안은 남아 있으며 일괄 포맷은 적용하지 않았다.
- 공식 외부 검토는 소스 전송 승인이 없어 실행하지 않았다. 독립 확인과 공식 완료 판정을 구별하며 원장은 verifying 상태로 둔다.
- npm run check 전체 통과. Bun 1,922건, Node 278건, 타입 검사와 빌드 성공. 빌드에서 v1 72.07점과 지도 검증 당시의 구조 지문을 재확인했다. 원문은 .www/evidence/health-loop/full에 보존했다.
