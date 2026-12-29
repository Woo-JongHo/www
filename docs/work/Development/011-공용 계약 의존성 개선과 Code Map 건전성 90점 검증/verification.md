# 검증 기록

<a id="attempt-f823f854-651d-4054-b27f-3a2e858d67da"></a>
## 검증 시도 — 2026-12-29T10:43:57.050Z

- 시도 ID: `attempt-f823f854-651d-4054-b27f-3a2e858d67da`
- 실행 시각: 2026-12-29T10:43:48.746Z ~ 2026-12-29T10:43:57.050Z
- 명령과 인자: `["~/.hermes/node/lib/node_modules/npm/bin/npm-cli.js","run","typecheck"]`
- 명령 결과: 정상 종료, 종료 코드 0, 신호 없음
- 검증 시도 결과: 통과
- 실행기: 실제 자식 프로세스
- 관련 기준: `AC-1`
- 소스 HEAD: `6a471c74d2fef6ccfee51456a9d6500a268523cf`
- 검증 입력: `build.ts`, `docs/architecture`, `docs/specs/ecosystem.md`, `package.json`, `scripts`, `src`, `test`
- 소스 식별: `82818e5fd8aa3a2f9615e728d324a168308b319cc142b55d1d9fd51a1d3b84cc`
- 기준 정의 식별: `834af0b5fa43c13863c99168a9a7337af1243632047899d60872fe2262f19d83`
- 검증 중 소스 유지: 확인
- 검증 중 실행 환경 유지: 확인
- 출력 크기: stdout 76바이트, stderr 0바이트
- 실행 원문: 보관하지 않음
- 한계: 선언한 입력과 기준만 검사한다. 명령 종료와 기준 연결의 적절성은 별도 검토하며 현재 적용 여부는 소스·기준·실행 환경을 다시 대조한다.

<a id="attempt-0d908937-2c4f-402a-b6c3-2c376bca079d"></a>
## 검증 시도 — 2026-12-29T10:44:16.221Z

- 시도 ID: `attempt-0d908937-2c4f-402a-b6c3-2c376bca079d`
- 실행 시각: 2026-12-29T10:43:57.665Z ~ 2026-12-29T10:44:16.221Z
- 명령과 인자: `["~/.hermes/node/bin/node","scripts/verify-architecture.ts"]`
- 명령 결과: 정상 종료, 종료 코드 0, 신호 없음
- 검증 시도 결과: 통과
- 실행기: 실제 자식 프로세스
- 관련 기준: `AC-2`
- 소스 HEAD: `6a471c74d2fef6ccfee51456a9d6500a268523cf`
- 검증 입력: `build.ts`, `docs/architecture`, `docs/specs/ecosystem.md`, `package.json`, `scripts`, `src`, `test`
- 소스 식별: `82818e5fd8aa3a2f9615e728d324a168308b319cc142b55d1d9fd51a1d3b84cc`
- 기준 정의 식별: `ce8c91df215570639c17d0cb9cb83a5a1b10a0a2ac2ab7bf243b6f731f62894b`
- 검증 중 소스 유지: 확인
- 검증 중 실행 환경 유지: 확인
- 출력 크기: stdout 6164바이트, stderr 169바이트
- 실행 원문: 보관하지 않음
- 한계: 선언한 입력과 기준만 검사한다. 명령 종료와 기준 연결의 적절성은 별도 검토하며 현재 적용 여부는 소스·기준·실행 환경을 다시 대조한다.

<a id="attempt-5735460d-fd5c-45f2-8840-3c599c7d93b3"></a>
## 검증 시도 — 2026-12-29T10:44:26.358Z

- 시도 ID: `attempt-5735460d-fd5c-45f2-8840-3c599c7d93b3`
- 실행 시각: 2026-12-29T10:44:16.824Z ~ 2026-12-29T10:44:26.358Z
- 명령과 인자: `["~/.hermes/node/lib/node_modules/npm/bin/npm-cli.js","run","build"]`
- 명령 결과: 정상 종료, 종료 코드 0, 신호 없음
- 검증 시도 결과: 통과
- 실행기: 실제 자식 프로세스
- 관련 기준: `AC-3`
- 소스 HEAD: `6a471c74d2fef6ccfee51456a9d6500a268523cf`
- 검증 입력: `build.ts`, `docs/architecture`, `docs/specs/ecosystem.md`, `package.json`, `scripts`, `src`, `test`
- 소스 식별: `82818e5fd8aa3a2f9615e728d324a168308b319cc142b55d1d9fd51a1d3b84cc`
- 기준 정의 식별: `ed2299d86c721f1fd81dacd389e5895f73f27f8c39c2780ed7388c249e2757cd`
- 검증 중 소스 유지: 확인
- 검증 중 실행 환경 유지: 확인
- 출력 크기: stdout 224바이트, stderr 552바이트
- 실행 원문: 보관하지 않음
- 한계: 선언한 입력과 기준만 검사한다. 명령 종료와 기준 연결의 적절성은 별도 검토하며 현재 적용 여부는 소스·기준·실행 환경을 다시 대조한다.

## 독립 검토와 실행 검증

- TypeScript 컴파일러로 양쪽 shared.ts의 내보낸 이름과 별칭이 가리키는 선언 본문 87개를 비교했다. 모두 같았다. session.ts·dashboard.ts에서 분리한 심볼의 직접 경로는 바뀌었다. 저장소 안의 호출부는 이전했고 외부에서 이 내부 경로를 직접 쓰는 경우에는 import 수정이 필요하다.
- 별도 읽기 전용 검토에서 앱 수명과 공개 계약을 확인했다. 계약·호스트 검사 23건을 독립 실행해 모두 통과했다.
- Electron에서 구조 지도 109개, 세션 81개, 대화 전환 한도 15개 항목을 확인했다. 활동 패널과 신·구 보고서 표시 검증도 통과했다. 합성 Native 환경을 사용했다.
- 대시보드 경합 검사의 원본에서 프로젝트 목록과 렌더링 완료를 기다린 뒤 클릭하도록 했다. 기존 검증 조건은 유지했고 기본 30개, 상세 유지 29개 항목이 통과했다.
- 로컬 원문은 .www/evidence/loop90 아래 stages, public-api, dashboard, session-ui, chat-ui, full과 .www/evidence/architecture-br4kXt/result.json에 보존했다. reproduce.sh는 작업 직전 사본을 사용한다.
- BoxBox 파일 전체 정렬 제안은 남겨 두었다. 외부 검토는 소스 전송에 대한 이전 자동 승인 심사에서 차단되어 수행하지 않았다. 원장 상태는 verifying이며 커밋·푸시는 하지 않았다. 점수는 정적 구조 지표로서 실서비스 장애율을 측정하지 않는다.
- npm run check 전체 통과. Bun 1,959건과 Node 278건, 총 2,237건이 통과했다. 타입·구조·소스·워크플로 검사 및 빌드 성공. 최종 빌드에서 91.15점과 화면 검사 시점의 구조 지문을 재확인했다.
