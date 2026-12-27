# 검증 기록

## 기준선

- 설치 앱의 내장 메타데이터는 0.1.153, 커밋 `3d4d37a`였고 개발 번들은 0.1.147, 커밋 `1585617`의 미커밋 변경 포함 빌드였다.
- 변경 전 `bun test test/native-session.test.ts test/workflow-harness.test.ts`에서 100개가 통과했다.

## 작업판 조회 범위

- 이전에는 작업판과 칸반 상세가 모두 명세·설계·계획·검증 문서를 읽었다. 이후 작업판은 계획·검증 문서만 읽으며, 원장 탐색·적용성 평가·지문 생성은 칸반과 공유한다. 목록 탐색 비용과 실제 시간 감소는 측정하지 않았다.
- `bun test test/dashboard.test.ts test/work-panel.test.ts`에서 30개가 통과했다. 새 사례에서 작업판과 칸반의 기준·검증 결과·지문이 일치했다.
- `npm run typecheck`가 통과했다. 공식 생성기로 구조 지도를 갱신했다.
- `node scripts/verify-chat.ts --work-panel-only`가 격리된 Electron과 모의 Native 응답으로 통과했다. 대화별 작업 연결과 재시작 복원, 고정 검증 영역, 저장 실패 표시를 확인했다. 원본은 `.www/evidence/chat-ui-qFMHdX/summary.json`에 있다.
- 실제 설치 앱의 사용자 여정, 실제 Native 환경, 지연된 조회의 탭 전환 경합, 전체 검사와 독립 검토는 이 결과로 확인되지 않았다.

## 작업판 상태와 지연 조회

- 이전에는 세션 내부 함수가 조회·스냅샷·타이머·바인딩 저장을 함께 관리했다. 이후 작업판 서비스에서 이 상태와 조회 세대를 소유하고, 세션은 대화 선택과 턴 상태를 전달한다.
- 조회를 중단시킨 상태에서 대화 B로 전환한 뒤 A의 응답을 완료한 서비스 테스트에서 A가 저장·게시되지 않았다. 이 사례는 파일 저장이 이미 시작된 경우의 원자적 취소를 입증하지 않는다.
- `bun test test/work-panel.test.ts test/native-session.test.ts test/dashboard.test.ts`에서 113개 통과. 타입 검사·구조 계약과 지도 현재성·소스 정책도 통과했다.
- 실제 Electron과 모의 Native의 `--work-panel-only`가 통과했다. 원본은 `.www/evidence/chat-ui-Fszh11/summary.json`에 있다.
- 명시적 BoxBox 검사에서 작업판 서비스, Native 세션, 작업판 테스트의 소스 정렬 지적이 보고됐다. 실제 Native와 설치 앱 검증, 전체 검사와 독립 검토는 남아 있다.

## 앱·CLI의 검증 시도 선택

- 개별 증거 판정은 이미 공통이었다. 이번 변경으로 최신 요청의 이력 범위, 기준별 최신 시도 및 동시 시작 시도의 선택도 공통화했다. 대시보드의 제한된 파일 관측과 CLI의 업무 완료 판정은 각각의 책임이다.
- 대시보드·Workflow 하네스 집중 검사 43개, 완료 실패·아키텍처 검사 23개, 타입 검사가 통과했다. 같은 시각의 실패가 통과를 가리는 경우와 후속 요청에서 그 실패가 제외되는 경우를 추가로 확인했다.
- `node scripts/verify-native-activity.ts --sidebar-judgment-live`가 실제 Electron과 실제 Codex 요청에서 통과했다. 공개 판단의 좁은 화면 표시와 새 탭 격리를 확인했다. 원본은 `.www/evidence/native-activity-OWyZLi/summary.json`에 있다. 실제 Native 작업판 경합이나 설치본 UX 전체를 다룬 실행은 아니다.
- 작성 중 먼저 실행한 전체 검사에서 구조 지도 스냅샷 비교가 실패했고, 지도 생성 후 단독 아키텍처 테스트는 통과했다. 소스를 고정한 재검사 로그는 `.www/evidence/architecture-full-check.log`에 남긴다.
- 기존 작업 트리의 사후 BoxBox 지문 검사에서 파일 변경을 탐지하면 예외로 종료한다. `test/typed-workflow.test.ts`는 이 경우 구조화된 실패를 기대해 단독 실행에서도 22개 통과·1개 실패했다. 원본은 `.www/evidence/architecture-typed-workflow.log`에 있다.

## 사후 소스 변경과 설치 앱 기준선

- 사후 BoxBox 지문이 바뀌면 변경 경로를 실패 결과에 넣고 해당 관측을 제외한다. 불안정한 입력으로는 구조 지도를 생성하지 않는다. 사전 변경 차단과 비활성 모드의 공개 결과 형태를 유지했다.
- 수정 후 typed 하네스 23개, Native 재연결 테스트 47개가 통과했다. 각각 `.www/evidence/architecture-post-drift-final.log`와 단독 Bun 실행으로 확인했다. 재연결 테스트는 가짜 작업판 변수 대신 제품의 작업판 서비스를 연결한다.
- 사용자 프로필을 사용하지 않고 설치본 0.1.153과 개발 번들 0.1.147을 실행해 두 초기 화면과 WWW 진입점을 관찰했다. 화면 캡처, DOM 결과와 번들 SQLite 비교는 `.www/evidence/architecture-launch-UK50fr/`에 보존했다.
- 설치본의 번들 카탈로그에는 `fta-origin`과 `www`, 관찰한 개발 번들에는 `boxbox`와 `www`가 있었다. 카탈로그 구성 차이를 확인했으며 최종 후보의 설치본 기능 대조는 남아 있다.
- 최신 전체 검사 중 구조 지도 일치 테스트가 20초 제한을 넘겼다. 전체 검사 원본은 `.www/evidence/architecture-final-check.log`에 있다. 이 시간 초과는 구조 지도의 불일치 여부를 판정하지 못한 결과다.

## 기존 카탈로그 보존과 조회 비용 비교

- 기존 미커밋 변경은 신규 카탈로그의 기본 항목을 FTA에서 BoxBox로 바꾸며 CLI 검증도 그 구성을 기대한다. WWW 지도 롤백 테스트가 FTA 초기 항목에 기대던 부분만 수정해 테스트에 FTA를 명시적으로 등록했다. 지도·카탈로그 관련 12개가 통과했다.
- 설치본 카탈로그의 복사본을 격리된 개발 앱 프로필로 열었다. FTA와 WWW가 시작 화면에 표시됐고 프로젝트 행·현재 지도 참조·외래 키 검사 결과가 실행 전후 동일했다. 복사한 설치본 카탈로그에는 WWW 지도 참조만 있었으므로 FTA 지도 내용 보존은 별도 지도 테스트 결과를 적용한다. 원본은 `.www/evidence/architecture-catalog-retention-whadOl/summary.json`에 있다.
- 명세·설계 각각 128 KiB, 계획·검증 각각 8 KiB인 임시 작업을 대상으로, 두 경로를 번갈아 20쌍 측정했다. 기존 상세 경로의 문서 본문은 272 KiB, 작업판 전용 경로는 16 KiB였다. 중앙값은 각각 3.37 ms와 2.41 ms였다. 단일 합성 작업을 반복한 결과로 실제 사용자 전체 원장의 지연은 측정하지 않았다. 원시값은 `.www/evidence/architecture-work-panel-read-benchmark.json`에 있다.

## 갱신한 지도와 집중 검사

- 카탈로그 fixture 변경 후 저장된 지도가 현재 소스와 달랐다. 공식 생성기로 지도 `b77e02802e39`를 만든 다음 단독 구조·모드 검사에서 29개가 통과했다. 원본은 `.www/evidence/architecture-isolated-current.log`에 있다.
- 작업판·대시보드·Native 재연결·typed 하네스·지도 저장 범위의 집중 테스트 104개가 통과했다. 작업 원장에 `AC-SCENARIOS`의 실제 프로세스 결과 `attempt-2833d678-c005-41d6-abfa-42e53771b947`를 기록했다. 검사 동안 소스 지문이 유지됐다.
- 현재 후보의 전체 검사는 `.www/evidence/architecture-serial-current.log`에 기록한다. 실행 종료와 결과 확인은 남아 있다.

## 문서 영향 검토와 실행상 남은 확인

- 작업 원장에 문서 영향 검토 `documentation-dfd8c728-2132-417f-b5a2-156ac4eb1872`를 기록했다. 아키텍처 문서 갱신과 제품·개발·채팅·구조 명세의 범위 유지 판단을 현재 소스에 연결했다. 구조 JSON 변경은 별도 구조 검사로 확인한다.
- 현재 후보의 전체 검사 이후 검증 빌드, Electron 작업 검증 화면, 실제 Native 계획 연결, Workbench와 명령 카드 검사를 순차로 수행한다. 독립 검토는 필수 기준의 현재 검증 증거가 모두 기록된 뒤 실행한다.

## 순차 전체 검사와 실제 실행

- `npm run check`가 종료 코드 0으로 끝났다. Bun 1,850개와 Node 278개가 통과했고 일반 빌드가 완료됐다. 원본은 `.www/evidence/architecture-serial-current.log`에 있다. 아래 CSS 보정 이전 후보의 결과다.
- Electron 작업 검증 화면 검사가 통과했다. 공식 시도의 적용성, 합계만 관측한 테스트, 증거 누락, 원문 열기를 모의 Native 환경에서 확인했다. 원본은 `.www/evidence/chat-ui-FLhBFT`에 있다.
- 실제 Codex가 연결한 계획 원문과 SHA를 Electron에서 대조했고 새 탭에 계획이 보이지 않았다. 원본은 `.www/evidence/native-activity-15Xart/summary.json`에 있다.
- 실제 Codex CLI 0.180.0으로 격리 작업에서 두 턴을 완료했다. Electron을 재시작해 같은 스레드의 두 턴과 응답을 복원했고, 별도 탭의 사건에 해당 응답이 없는 것을 확인했다. 원본은 `.www/evidence/architecture-live-reopen-aTDg06/summary.json`에 있다.
- 명령 카드 검사에서 1040×680 가시 범위 판정이 실패했다. `.www/evidence/chat-ui-MS0C5A/failure.txt`의 대화 영역 top은 −0.1015625였다. Workbench 그리드 규칙을 보정한 시도는 같은 좌표에서 실패해 제거했다.
- 상위 요소를 계측한 재현에서는 대화 본문 바깥 `.session-surfaces`만 122.5px 스크롤됐다. 원본은 `.www/evidence/chat-ui-K5PJNY/failure.txt`에 있다. 바깥 탭 표면에는 스크롤 컨테이너를 만들지 않는 `overflow: clip`을 사용하고, 같은 검사에서 그 표면의 스크롤이 0인지 확인한다. 수정 후보의 재검사는 진행 중이다.
- 수정 후보에서 동일 Electron 명령 카드 검사가 통과했다. 다섯 화면 크기에서 프레임과 본문·입력의 위치, 본문 내부 스크롤, 카드의 표시와 원문 복사를 검사했다. 원본은 `.www/evidence/chat-ui-ldxDsy/summary.json`에 있다. 현재 후보의 전체 검사도 새로 시작했다.
- 현재 후보의 `npm run check`가 통과했다. Bun 1,850개와 Node 278개, 구조·원장 계약, 타입 검사, 일반 빌드를 확인했다. 결과 `attempt-0bfc6ebe-5641-47c8-be62-9fcb4bd5bcbf`는 소스 안정성과 함께 `AC-STRUCTURE`, `AC-SCENARIOS`에 기록됐다. 출력 원문은 `.www/evidence/architecture-scroll-integrated.out`과 `.www/evidence/architecture-scroll-integrated.err`에 있다.

## 독립 검토와 저장 중 선택 경합

- 스크롤 수정 후보의 Electron 검증 화면이 통과했고 `attempt-c8089656-7ec6-4d78-b981-75ae8f3278cf`에 기록됐다. 당시 세 기준과 문서 영향 검토가 모두 적용 가능했다. 현재 저장 경합 수정 전의 근거다.
- 실제 Terra 검토 `review-d3a3fadb-3609-4ab1-b16c-59cbb6262dc0`는 실패했다. 읽기 완료 후 저장 요청을 시작한 뒤 선택이 바뀌면 기존 검사는 게시만 막고 영구 바인딩 파일의 늦은 교체를 막지 못했다. 원본 영수증은 `.www/evidence/reviews/review-d3a3fadb-3609-4ab1-b16c-59cbb6262dc0/terra.json`에 있다.
- 스냅샷의 선택 가드를 파일 교체 시점까지 전달했다. 준비 파일을 닫은 뒤 가드와 파일 교체를 같은 동기 구간에서 실행한다. 이전 저장을 늦추고 같은 대화의 새 작업을 먼저 저장한 뒤 이전 요청을 풀어, 재개 시 읽는 파일에 새 연결이 유지되는지 검사한다. 수정 후보의 실제 검사 결과는 진행 중이다.
- 저장 경합 사례를 포함한 집중 테스트 136개, 타입 검사, 검증 빌드와 Electron 작업판 검사 `.www/evidence/chat-ui-BwRFv4/summary.json`이 통과했다. 수정 후보의 전체 검사, 사용자 일치 판단과 Terra 재검토는 순서대로 실행한다.
- 파일 교체 경계의 별도 실험에서 임시 파일 생성 뒤 가드가 저장을 거절했다. 원래 연결의 값과 bytes가 같았고 임시 파일도 정리됐다. 원문은 `.www/evidence/architecture-binding-commit-guard.json`에 있다.
- 저장 경합 수정 후보는 Bun 1,851개·Node 278개와 빌드, Electron 검증 화면 45개 항목을 통과했다. 그 후보의 Terra 재검토 `review-516d5909-2062-4bd8-b463-8563b34240b4`에서는 추가 지시 실패 후의 이전 연결 복원·삭제에 선택 검사가 없다는 지적이 남았다. 결과 원본은 `.www/evidence/architecture-binding-race-review.json`에 있다.
- 추가 지시 실패 경로는 선택 가드를 바인딩 복원 함수에 전달한다. 기존 연결이 있으면 파일 교체 직전, 기존 연결이 없으면 파일 삭제 직전에 확인한다. 두 경우 모두 새 작업 연결을 보존하는 회귀 검사를 추가했다. 수정 후보 검사와 Terra 재검토가 남아 있다.
- 두 복원 경로의 회귀 사례를 포함한 작업판·Native 집중 테스트 137개가 통과했다. 오래된 복원과 삭제가 거부되고 재개용 파일에는 최신 작업만 남았다. 원본은 `.www/evidence/architecture-binding-rollback-focused.log`에 있다.
- 같은 소스의 타입 검사, 검증 빌드, Electron 작업판 검사 `.www/evidence/chat-ui-FEsXVu/summary.json`이 통과했다. 전체 검사 `attempt-28c00bf1-b2a5-49b7-8435-9d4fc34b3cda`에서 Bun 1,852개와 Node 278개 및 일반 빌드가 통과했다. Electron 검증 화면 검사 `attempt-76d1e10f-a3e4-426a-95b7-52f4629fbe2b`도 현재 후보에 기록됐다. Terra 재검토 결과는 대기 중이다.
- Terra 재검토 `review-ad57164f-0e09-42fd-a603-d915e757df98`의 모델 판정은 통과했다. 다만 영수증이 고정한 `verification.md`에 진행 결과를 덧붙여, 원장은 현재 문서에 적용할 수 없는 검토로 판정했다. 소스의 검증 결과는 현재 적용 가능하다. 이 문서를 고정한 뒤 검토를 다시 실행한다.
- 문서를 고정한 검토 `review-f970a2e6-6579-44ae-9e39-a8be09b2ee81`는 실제 Native 재시작 근거가 이전 번들임을 지적했다. 현재 번들 `0.1.147-dirty · 15856179 · e05097f3564c`에서 실제 Codex CLI 0.180.0의 두 턴을 완료한 뒤 Electron을 재시작했다. 동일 스레드와 턴·응답을 복원하고 새 탭에 사건이 섞이지 않음을 관찰했다. 검사 전후 main·preload·renderer·CSS의 SHA-256은 동일했다. 원본은 `.www/evidence/architecture-final-native-reopen-eLns9m/summary.json`에 있다.
- 같은 후보에서 실제 Native 계획 연결을 재실행해 본문 SHA 대조와 다른 탭 격리를 확인했다. 원본은 `.www/evidence/native-activity-96AZiG/summary.json`에 있다.

<a id="attempt-2833d678-c005-41d6-abfa-42e53771b947"></a>
## 검증 시도 — 2026-12-27T13:12:17.242Z

- 시도 ID: `attempt-2833d678-c005-41d6-abfa-42e53771b947`
- 실행 시각: 2026-12-27T13:12:10.228Z ~ 2026-12-27T13:12:17.242Z
- 명령과 인자: `["/Users/jonghoPro/.bun/bin/bun","test","test/work-panel.test.ts","test/dashboard.test.ts","test/native-lifecycle.test.ts","test/typed-workflow.test.ts","test/www-map-store.test.ts"]`
- 명령 결과: 정상 종료, 종료 코드 0, 신호 없음
- 검증 시도 결과: 통과
- 실행기: 실제 자식 프로세스
- 관련 기준: `AC-SCENARIOS`
- 소스 HEAD: `158561791393aa52ae7658ff73387d9cf993e7a5`
- 검증 입력: `agents/www/review-policy.json`, `build.ts`, `docs/ARCHITECTURE.md`, `docs/architecture`, `docs/specs/architecture.md`, `package-lock.json`, `package.json`, `scripts`, `source-policy.json`, `src`, `test`, `tsconfig.json`, `tsconfig.tools.json`
- 소스 식별: `bf35e42ae69b1c6abbe182fe5251b79c8a3c1f5b020be79bc81c42a4ab0b7429`
- 기준 정의 식별: `7332d678523745727a38535306e83d3dc86145b3b02901085747254837d48ecb`
- 검증 중 소스 유지: 확인
- 검증 중 실행 환경 유지: 확인
- 출력 크기: stdout 331바이트, stderr 11697바이트
- 실행 원문: `.www/evidence/architecture-focused-current.out` (331바이트, sha256 eef444b0f4bd8eac6c3c5e3cf7a52ca42b12ac37ccbf4372c67ab040e4cf908b), `.www/evidence/architecture-focused-current.err` (11697바이트, sha256 4cf825b5502ad1a081bbf9328705fd5b0f517490054022bc563a581707dd66a8)
- 한계: 선언한 입력과 기준만 검사한다. 명령 종료와 기준 연결의 적절성은 별도 검토하며 현재 적용 여부는 소스·기준·실행 환경을 다시 대조한다.

<a id="attempt-5eed4839-6872-477a-8ad3-79abb9e11bfd"></a>
## 검증 시도 — 2026-12-27T13:15:51.429Z

- 시도 ID: `attempt-5eed4839-6872-477a-8ad3-79abb9e11bfd`
- 실행 시각: 2026-12-27T13:15:44.894Z ~ 2026-12-27T13:15:51.429Z
- 명령과 인자: `["/opt/homebrew/Cellar/node@22/22.22.3/bin/node","scripts/check-architecture.ts"]`
- 명령 결과: 정상 종료, 종료 코드 0, 신호 없음
- 검증 시도 결과: 통과
- 실행기: 실제 자식 프로세스
- 관련 기준: `AC-STRUCTURE`
- 소스 HEAD: `158561791393aa52ae7658ff73387d9cf993e7a5`
- 검증 입력: `agents/www/review-policy.json`, `build.ts`, `docs/ARCHITECTURE.md`, `docs/architecture`, `docs/specs/architecture.md`, `package-lock.json`, `package.json`, `scripts`, `source-policy.json`, `src`, `test`, `tsconfig.json`, `tsconfig.tools.json`
- 소스 식별: `bf35e42ae69b1c6abbe182fe5251b79c8a3c1f5b020be79bc81c42a4ab0b7429`
- 기준 정의 식별: `7a8f6cc14a414d7bcc7e6f3d1f4cb257269721f1ced6fbcea4aa1997a91c7e9f`
- 검증 중 소스 유지: 확인
- 검증 중 실행 환경 유지: 확인
- 검증 의존 원문: `.www/evidence/architecture-isolated-current.log` (3417바이트, sha256 d4985e273ca9a3f80fb5cda56437a4c2c5e3b9649971483a35c93a16156212e0), `.www/evidence/architecture-work-panel-read-benchmark.json` (1369바이트, sha256 610f8314b4db620058b39a3e7bdfdc5e02a1b5800e63e2d3b2748ff7aa9d4137)
- 검증 중 원문 유지: 확인
- 출력 크기: stdout 107바이트, stderr 0바이트
- 실행 원문: 보관하지 않음
- 한계: 선언한 입력과 기준만 검사한다. 명령 종료와 기준 연결의 적절성은 별도 검토하며 현재 적용 여부는 소스·기준·실행 환경을 다시 대조한다.

<a id="attempt-0bfc6ebe-5641-47c8-be62-9fcb4bd5bcbf"></a>
## 검증 시도 — 2026-12-27T13:28:17.187Z

- 시도 ID: `attempt-0bfc6ebe-5641-47c8-be62-9fcb4bd5bcbf`
- 실행 시각: 2026-12-27T13:22:26.131Z ~ 2026-12-27T13:28:17.187Z
- 명령과 인자: `["/opt/homebrew/Cellar/node@22/22.22.3/lib/node_modules/npm/bin/npm-cli.js","run","check"]`
- 명령 결과: 정상 종료, 종료 코드 0, 신호 없음
- 검증 시도 결과: 통과
- 실행기: 실제 자식 프로세스
- 관련 기준: `AC-SCENARIOS`, `AC-STRUCTURE`
- 소스 HEAD: `158561791393aa52ae7658ff73387d9cf993e7a5`
- 검증 입력: `agents/www/review-policy.json`, `build.ts`, `docs/ARCHITECTURE.md`, `docs/architecture`, `docs/specs/architecture.md`, `package-lock.json`, `package.json`, `scripts`, `source-policy.json`, `src`, `test`, `tsconfig.json`, `tsconfig.tools.json`
- 소스 식별: `0b7499ac0808d327c50827a1a46aad46d15f0453db0bda2c3a37ba0ab0ec700c`
- 기준 정의 식별: `6f21c5064fe4bf73c0196f2ffdc869ad2651951d339706447e13bf827249c62b`
- 검증 중 소스 유지: 확인
- 검증 중 실행 환경 유지: 확인
- 출력 크기: stdout 80052바이트, stderr 207576바이트
- 실행 원문: `.www/evidence/architecture-scroll-integrated.out` (80052바이트, sha256 acadcbcd3332d7b62fa0b20c1fba3731e2a00d640030d074534ad938f7f9dcee), `.www/evidence/architecture-scroll-integrated.err` (207576바이트, sha256 0487cca9d418b260d7dd78b7b233bc7b94949d49327b5e40b97b5bbbe5a93a4f)
- 한계: 선언한 입력과 기준만 검사한다. 명령 종료와 기준 연결의 적절성은 별도 검토하며 현재 적용 여부는 소스·기준·실행 환경을 다시 대조한다.

<a id="attempt-c8089656-7ec6-4d78-b981-75ae8f3278cf"></a>
## 검증 시도 — 2026-12-27T13:28:45.315Z

- 시도 ID: `attempt-c8089656-7ec6-4d78-b981-75ae8f3278cf`
- 실행 시각: 2026-12-27T13:28:19.857Z ~ 2026-12-27T13:28:45.315Z
- 명령과 인자: `["/opt/homebrew/Cellar/node@22/22.22.3/bin/node","scripts/verify-chat.ts","--work-verification-only"]`
- 명령 결과: 정상 종료, 종료 코드 0, 신호 없음
- 검증 시도 결과: 통과
- 실행기: 실제 자식 프로세스
- 관련 기준: `AC-PARITY`
- 소스 HEAD: `158561791393aa52ae7658ff73387d9cf993e7a5`
- 검증 입력: `agents/www/review-policy.json`, `build.ts`, `docs/ARCHITECTURE.md`, `docs/architecture`, `docs/specs/architecture.md`, `package-lock.json`, `package.json`, `scripts`, `source-policy.json`, `src`, `test`, `tsconfig.json`, `tsconfig.tools.json`
- 소스 식별: `0b7499ac0808d327c50827a1a46aad46d15f0453db0bda2c3a37ba0ab0ec700c`
- 기준 정의 식별: `6b85812328a2c7a26ef2775788ac262eb2721f9b1d31c625c8a4242146841284`
- 검증 중 소스 유지: 확인
- 검증 중 실행 환경 유지: 확인
- 검증 의존 원문: `.www/evidence/architecture-catalog-retention-whadOl/summary.json` (926바이트, sha256 7dd273fc0ad8162fc066d96fbec18afbaaa6eeef30687f9909fd4992eb9298e8), `.www/evidence/architecture-live-reopen-aTDg06/summary.json` (920바이트, sha256 dc1e7c3d2cee3ca81a0e4f9ee2d8d65383a927d0d3b33ed9136e9ff4435c22c3), `.www/evidence/chat-ui-ldxDsy/summary.json` (63696바이트, sha256 76e06bb85d618e196b55782c5677f9273cfb6e74d74a6e61621415942d47e9df), `.www/evidence/native-activity-15Xart/summary.json` (665바이트, sha256 a86a4d16a2361912d86f7729261f4622660be6fef30b3b580ac548a95f009c3e)
- 검증 중 원문 유지: 확인
- 출력 크기: stdout 2640바이트, stderr 169바이트
- 실행 원문: `.www/evidence/architecture-parity-final.out` (2640바이트, sha256 1f0d3701ed65bb8a4339c590046afd094f98a6de50e0f55d29106237b4802b0f), `.www/evidence/architecture-parity-final.err` (169바이트, sha256 7369bb0f3347cd247528ca0170b7bec69e4daf0a2d8a3c134278125eeb7aaa78)
- 한계: 선언한 입력과 기준만 검사한다. 명령 종료와 기준 연결의 적절성은 별도 검토하며 현재 적용 여부는 소스·기준·실행 환경을 다시 대조한다.

<a id="attempt-79bfed2d-2164-4a21-afb0-a2df0874c21f"></a>
## 검증 시도 — 2026-12-27T13:37:44.069Z

- 시도 ID: `attempt-79bfed2d-2164-4a21-afb0-a2df0874c21f`
- 실행 시각: 2026-12-27T13:32:09.287Z ~ 2026-12-27T13:37:44.069Z
- 명령과 인자: `["/opt/homebrew/Cellar/node@22/22.22.3/lib/node_modules/npm/bin/npm-cli.js","run","check"]`
- 명령 결과: 정상 종료, 종료 코드 0, 신호 없음
- 검증 시도 결과: 통과
- 실행기: 실제 자식 프로세스
- 관련 기준: `AC-SCENARIOS`, `AC-STRUCTURE`
- 소스 HEAD: `158561791393aa52ae7658ff73387d9cf993e7a5`
- 검증 입력: `agents/www/review-policy.json`, `build.ts`, `docs/ARCHITECTURE.md`, `docs/architecture`, `docs/specs/architecture.md`, `package-lock.json`, `package.json`, `scripts`, `source-policy.json`, `src`, `test`, `tsconfig.json`, `tsconfig.tools.json`
- 소스 식별: `a44118400ef75cc70a95616eddc8f72168c7eb7c272b6a6fb8c29dbf8ee2146c`
- 기준 정의 식별: `6f21c5064fe4bf73c0196f2ffdc869ad2651951d339706447e13bf827249c62b`
- 검증 중 소스 유지: 확인
- 검증 중 실행 환경 유지: 확인
- 출력 크기: stdout 80020바이트, stderr 207633바이트
- 실행 원문: `.www/evidence/architecture-binding-race-integration.out` (80020바이트, sha256 1738547a6ea9e6d61b721c0c314e360b4bf1f206e2d668b1186788d8723ce341), `.www/evidence/architecture-binding-race-integration.err` (207633바이트, sha256 d2adee1c70c141e972890fb307f8b04cfc72fac5c37dfc4e8ddd168af5f12a53)
- 한계: 선언한 입력과 기준만 검사한다. 명령 종료와 기준 연결의 적절성은 별도 검토하며 현재 적용 여부는 소스·기준·실행 환경을 다시 대조한다.

<a id="attempt-5a070ac5-733f-4518-959a-437e5d59a51d"></a>
## 검증 시도 — 2026-12-27T13:38:08.094Z

- 시도 ID: `attempt-5a070ac5-733f-4518-959a-437e5d59a51d`
- 실행 시각: 2026-12-27T13:37:44.995Z ~ 2026-12-27T13:38:08.094Z
- 명령과 인자: `["/opt/homebrew/Cellar/node@22/22.22.3/bin/node","scripts/verify-chat.ts","--work-verification-only"]`
- 명령 결과: 정상 종료, 종료 코드 0, 신호 없음
- 검증 시도 결과: 통과
- 실행기: 실제 자식 프로세스
- 관련 기준: `AC-PARITY`
- 소스 HEAD: `158561791393aa52ae7658ff73387d9cf993e7a5`
- 검증 입력: `agents/www/review-policy.json`, `build.ts`, `docs/ARCHITECTURE.md`, `docs/architecture`, `docs/specs/architecture.md`, `package-lock.json`, `package.json`, `scripts`, `source-policy.json`, `src`, `test`, `tsconfig.json`, `tsconfig.tools.json`
- 소스 식별: `a44118400ef75cc70a95616eddc8f72168c7eb7c272b6a6fb8c29dbf8ee2146c`
- 기준 정의 식별: `6b85812328a2c7a26ef2775788ac262eb2721f9b1d31c625c8a4242146841284`
- 검증 중 소스 유지: 확인
- 검증 중 실행 환경 유지: 확인
- 검증 의존 원문: `.www/evidence/architecture-binding-race-electron.log` (5793바이트, sha256 7765d31b263ca90fc9b459f96877d17348a6a69efa3ef0805591d434895b348d), `.www/evidence/architecture-live-reopen-aTDg06/summary.json` (920바이트, sha256 dc1e7c3d2cee3ca81a0e4f9ee2d8d65383a927d0d3b33ed9136e9ff4435c22c3), `.www/evidence/chat-ui-ldxDsy/summary.json` (63696바이트, sha256 76e06bb85d618e196b55782c5677f9273cfb6e74d74a6e61621415942d47e9df), `.www/evidence/native-activity-15Xart/summary.json` (665바이트, sha256 a86a4d16a2361912d86f7729261f4622660be6fef30b3b580ac548a95f009c3e)
- 검증 중 원문 유지: 확인
- 출력 크기: stdout 2640바이트, stderr 169바이트
- 실행 원문: `.www/evidence/architecture-binding-race-parity.out` (2640바이트, sha256 3bc2867dc421fa4e03ebe770b72addebfdda168a4d18287519230f53d64eb704), `.www/evidence/architecture-binding-race-parity.err` (169바이트, sha256 5b833cf830700f259dd7278e935bcbdc531061c82e3098669cdbbaf9c8f50640)
- 한계: 선언한 입력과 기준만 검사한다. 명령 종료와 기준 연결의 적절성은 별도 검토하며 현재 적용 여부는 소스·기준·실행 환경을 다시 대조한다.

<a id="attempt-28c00bf1-b2a5-49b7-8435-9d4fc34b3cda"></a>
## 검증 시도 — 2026-12-27T13:47:54.582Z

- 시도 ID: `attempt-28c00bf1-b2a5-49b7-8435-9d4fc34b3cda`
- 실행 시각: 2026-12-27T13:42:04.215Z ~ 2026-12-27T13:47:54.582Z
- 명령과 인자: `["/opt/homebrew/Cellar/node@22/22.22.3/lib/node_modules/npm/bin/npm-cli.js","run","check"]`
- 명령 결과: 정상 종료, 종료 코드 0, 신호 없음
- 검증 시도 결과: 통과
- 실행기: 실제 자식 프로세스
- 관련 기준: `AC-SCENARIOS`, `AC-STRUCTURE`
- 소스 HEAD: `158561791393aa52ae7658ff73387d9cf993e7a5`
- 검증 입력: `agents/www/review-policy.json`, `build.ts`, `docs/ARCHITECTURE.md`, `docs/architecture`, `docs/specs/architecture.md`, `package-lock.json`, `package.json`, `scripts`, `source-policy.json`, `src`, `test`, `tsconfig.json`, `tsconfig.tools.json`
- 소스 식별: `d0e8c27e5dd2356819325520e9e1426e9f0705f1c086154affa903b55f0ae191`
- 기준 정의 식별: `6f21c5064fe4bf73c0196f2ffdc869ad2651951d339706447e13bf827249c62b`
- 검증 중 소스 유지: 확인
- 검증 중 실행 환경 유지: 확인
- 출력 크기: stdout 80021바이트, stderr 207741바이트
- 실행 원문: `.www/evidence/architecture-binding-rollback-integration.out` (80021바이트, sha256 a691a747dbda0d4d07ae4a2037fb56c644865679a16965e787d2d844e38e7d8f), `.www/evidence/architecture-binding-rollback-integration.err` (207741바이트, sha256 72f422dd2e62219b4ffe4b90b8c0b16c99283757df6bfd1bf61ebc60333764c5)
- 한계: 선언한 입력과 기준만 검사한다. 명령 종료와 기준 연결의 적절성은 별도 검토하며 현재 적용 여부는 소스·기준·실행 환경을 다시 대조한다.

<a id="attempt-76d1e10f-a3e4-426a-95b7-52f4629fbe2b"></a>
## 검증 시도 — 2026-12-27T13:48:20.062Z

- 시도 ID: `attempt-76d1e10f-a3e4-426a-95b7-52f4629fbe2b`
- 실행 시각: 2026-12-27T13:47:55.923Z ~ 2026-12-27T13:48:20.062Z
- 명령과 인자: `["/opt/homebrew/Cellar/node@22/22.22.3/bin/node","scripts/verify-chat.ts","--work-verification-only"]`
- 명령 결과: 정상 종료, 종료 코드 0, 신호 없음
- 검증 시도 결과: 통과
- 실행기: 실제 자식 프로세스
- 관련 기준: `AC-PARITY`
- 소스 HEAD: `158561791393aa52ae7658ff73387d9cf993e7a5`
- 검증 입력: `agents/www/review-policy.json`, `build.ts`, `docs/ARCHITECTURE.md`, `docs/architecture`, `docs/specs/architecture.md`, `package-lock.json`, `package.json`, `scripts`, `source-policy.json`, `src`, `test`, `tsconfig.json`, `tsconfig.tools.json`
- 소스 식별: `d0e8c27e5dd2356819325520e9e1426e9f0705f1c086154affa903b55f0ae191`
- 기준 정의 식별: `6b85812328a2c7a26ef2775788ac262eb2721f9b1d31c625c8a4242146841284`
- 검증 중 소스 유지: 확인
- 검증 중 실행 환경 유지: 확인
- 검증 의존 원문: `.www/evidence/architecture-binding-rollback-electron.log` (5793바이트, sha256 71f47d8197d8473c614d73f0038acf8617bca2afe24fa8d13d201c0e31252932), `.www/evidence/architecture-live-reopen-aTDg06/summary.json` (920바이트, sha256 dc1e7c3d2cee3ca81a0e4f9ee2d8d65383a927d0d3b33ed9136e9ff4435c22c3), `.www/evidence/chat-ui-ldxDsy/summary.json` (63696바이트, sha256 76e06bb85d618e196b55782c5677f9273cfb6e74d74a6e61621415942d47e9df), `.www/evidence/native-activity-15Xart/summary.json` (665바이트, sha256 a86a4d16a2361912d86f7729261f4622660be6fef30b3b580ac548a95f009c3e)
- 검증 중 원문 유지: 확인
- 출력 크기: stdout 2640바이트, stderr 169바이트
- 실행 원문: `.www/evidence/architecture-binding-rollback-parity.out` (2640바이트, sha256 58147ca52a79a47aca2c24a7b67eac1b2e8994eb3b21e9e8f4edaf53eea82681), `.www/evidence/architecture-binding-rollback-parity.err` (169바이트, sha256 3af92d9f954c2fb08cad828c9e4b8313b09dda672cf888ca030d6852d196ffda)
- 한계: 선언한 입력과 기준만 검사한다. 명령 종료와 기준 연결의 적절성은 별도 검토하며 현재 적용 여부는 소스·기준·실행 환경을 다시 대조한다.

<a id="attempt-c84ab275-26c0-46ce-be1f-60583b21f749"></a>
## 검증 시도 — 2026-12-27T13:54:16.113Z

- 시도 ID: `attempt-c84ab275-26c0-46ce-be1f-60583b21f749`
- 실행 시각: 2026-12-27T13:53:52.123Z ~ 2026-12-27T13:54:16.113Z
- 명령과 인자: `["/opt/homebrew/Cellar/node@22/22.22.3/bin/node","scripts/verify-chat.ts","--work-verification-only"]`
- 명령 결과: 정상 종료, 종료 코드 0, 신호 없음
- 검증 시도 결과: 통과
- 실행기: 실제 자식 프로세스
- 관련 기준: `AC-PARITY`
- 소스 HEAD: `158561791393aa52ae7658ff73387d9cf993e7a5`
- 검증 입력: `agents/www/review-policy.json`, `build.ts`, `docs/ARCHITECTURE.md`, `docs/architecture`, `docs/specs/architecture.md`, `package-lock.json`, `package.json`, `scripts`, `source-policy.json`, `src`, `test`, `tsconfig.json`, `tsconfig.tools.json`
- 소스 식별: `d0e8c27e5dd2356819325520e9e1426e9f0705f1c086154affa903b55f0ae191`
- 기준 정의 식별: `6b85812328a2c7a26ef2775788ac262eb2721f9b1d31c625c8a4242146841284`
- 검증 중 소스 유지: 확인
- 검증 중 실행 환경 유지: 확인
- 검증 의존 원문: `.www/evidence/architecture-final-native-reopen-eLns9m/summary.json` (1279바이트, sha256 59ae07db3a5e220368a55e64d7f0abc20a7fcafc0211911350e8165fc1ba81c4), `.www/evidence/chat-ui-FEsXVu/summary.json` (6338바이트, sha256 73306671d1324dd972ecbfd33eece9ac816248bfb7f1deb609c55fb9d648f240), `.www/evidence/chat-ui-ldxDsy/summary.json` (63696바이트, sha256 76e06bb85d618e196b55782c5677f9273cfb6e74d74a6e61621415942d47e9df), `.www/evidence/native-activity-96AZiG/summary.json` (665바이트, sha256 6c2f2fd80169efae1b73bfa7538c2ce5f64f494765a48eb722cdb120b586d230)
- 검증 중 원문 유지: 확인
- 출력 크기: stdout 2640바이트, stderr 169바이트
- 실행 원문: `.www/evidence/architecture-final-native-parity.out` (2640바이트, sha256 dd6ba8d0b426ae82504badcb947a6fa9ccc4cfccd0f99f1499c6511796750df4), `.www/evidence/architecture-final-native-parity.err` (169바이트, sha256 e2f9a9a28c662f54f533484d23a052503622f819469ad39be80b5a3720d2f165)
- 한계: 선언한 입력과 기준만 검사한다. 명령 종료와 기준 연결의 적절성은 별도 검토하며 현재 적용 여부는 소스·기준·실행 환경을 다시 대조한다.
