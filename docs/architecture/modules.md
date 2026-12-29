# WWW 기능별 변경 안내

프로젝트와 배포 단위는 한 개다. 기능을 찾을 때 아래 진입 파일에서 시작해 같은 폴더의 구현을 따라간다. 표의 테스트는 저장소 루트에서 `bun test test/파일명.test.ts`로 실행한다. 화면 검증에는 먼저 `npm run build`가 필요하다.

|기능|시작 파일|상태와 변경 범위|집중 검사|
|---|---|---|---|
|app|src/app/main.ts|Electron 시작과 종료, preload와 renderer의 연결을 관리한다.|test/native-session.test.ts|
|sidebar|src/sidebar/sidebar.tsx|탐색 메뉴와 대화 목록을 표시한다.|test/workspace-sidebar.test.ts|
|verification|src/verification/use-verification.ts|TEST 요청·결과와 복귀 대상의 유효성을 확인한다. 대화 위치 저장과 출력 열기는 chat/reading에 위임한다.|test/workspace-verification.test.ts|
|monitor|src/monitor/monitoring-view.tsx|현재 탭의 활동과 요약을 표시한다. 모니터 진입·복귀와 초점 복원은 workspace/use-workspace-tab이 관리한다.|test/monitoring-view.test.tsx|
|host|src/host/main/session-host.ts|앱 수명의 세션·활동 원장·보고서 연결을 구성한다. project-host는 지도와 운영 서비스 및 초기 프로젝트를 연결한다.|test/native-session.test.ts|
|session|src/session/main/native-session.ts|탭이 native-lifecycle의 복원 수용·승인·하위 턴을 소유한다. 턴 요청 필드는 codex/main/turn-engine의 TurnStartRequest에서 정의하며 수명주기는 요청 전체를 전달한다. session-runtime은 새 연결의 시작을 통지하고 연결·실행 시계·활동 조회를 관리한다. commitConversation은 선택 확정, turn-control은 턴 요청과 중단, workspace-metadata는 진행 중인 비동기 Git 조회를 관리한다. connection은 초기화·세대, processes는 자식 종료, thread-transition은 복원 중 사건 보관, development-tools는 턴별 선언을 담당한다.|test/native-session.test.ts|
|codex|src/codex/main/rpc.ts|JSONL 요청 ID와 대기 응답, EOF. 실행 경로는 native-command, 턴 요청은 main/turn-engine이 model/native-chat의 인자로 변환한다.|test/rpc.test.ts|
|contracts|src/contracts/model/ipc.ts|계약별 모델을 연결한다. preload와 복수 영역을 조립하는 진입점은 shared.ts를 사용한다.|test/shared-contracts.test.ts|
|bridge|src/bridge/main/channels.ts|세션별 IPC 핸들러와 상태 알림. renderer/session-api가 탭별 호출을 연결한다.|test/session-boundaries.test.ts|
|chat|src/chat/model/projection.ts|model/chat-state에서 대화 선택·연결 세대와 사건 중복을 판정한다. 초안 편집은 composer/input, 읽기 위치는 reading/memory에 둔다. projection은 사건을 블록으로 투영한다. 표시용 블록 판정은 projection/blocks, 기록 갱신 판정은 projection/public-messages를 직접 사용한다. 메시지 표현은 renderer/chat-message, 명령 이름·인자는 model/commands, 실행은 commands/use-commands가 담당한다.|test/projection.test.ts|
|workspace|src/workspace/layout/workspace-app.tsx|탭 조립과 전환 후 화면·읽기 위치를 담당한다. selection/transitions는 전환 직렬화와 사건 재생, selection의 나머지 모듈은 구독·대화 상태, layout은 화면 조립, app/renderer는 창 공통 패널 설정을 관리한다.|test/workspace-verification.test.ts|
|activity|src/activity/model/native-activity.ts|세션의 자원 관측과 한도 처리는 model/resources의 ledger와 quota를 직접 사용한다. 관측 원장과 카탈로그 조회는 main, 사건 해석·Hook 수명·계획은 model, 화면은 renderer가 담당한다.|test/activity-inventory.test.ts|
|dashboard|src/dashboard/main/queries.ts|등록된 프로젝트와 요청 형식 검사, 전체·상세 조회. workspace/dashboard가 화면 조회 순서를 결정한다.|test/dashboard.test.ts|
|reports|src/reports/main/session.ts|탭별 보고서 조회 위치, 턴 수집과 내보내기. native-reports가 저장 대기열을 관리한다.|test/native-reports.test.ts|
|work-panel|src/work-panel/main/work-panel-session.ts|대화에 연결한 작업·타이머·조회 세대. verification은 읽기 전후의 대화·작업 일치를 검사한다.|test/work-panel.test.ts|
|projects|src/projects/main/projects.mts|프로젝트 목록과 세션 탭, 기기별 등록 경로와 즐겨찾기, project-catalog의 SQLite 연결.|test/projects.test.ts|
|operations|src/operations/main/operations.ts|운영 항목과 FTA 동기화. 대시보드 표현과 GitHub 입력을 소비한다.|test/operations-items.test.ts|
|node-map|src/node-map/main/node-map.ts|지도 읽기와 자원 조회, SQLite 저장, RPA 표준과 화면 탐색.|test/node-map.test.ts|
|ecosystem|src/ecosystem/renderer/ecosystem-view.tsx|코드 지도, 상태도와 개념 안내의 선택·표현.|test/ecosystem.test.ts|
|feedback|src/feedback/main/feedback-service.ts|피드백 요청과 실행 상태, 업데이트 묶음 확인.|test/feedback-service.test.ts|
|diagnostics|src/diagnostics/renderer-probe.tsx|검증 창에서 대화·활동·탐색을 관측한다. 실제 화면은 node scripts/verify-sessions.ts로 확인한다.|test/session-tabs.test.ts|
|platform|src/platform/model/test-observation.mts|앱과 검증 도구가 함께 사용하는 테스트 출력·빌드 정보·피드백 계약. 업데이트 파일 접근은 main에 둔다.|test/test-observation.test.ts|

## 전송 계약 선택

한 영역을 소비하는 코드는 src/contracts/model에서 해당 선언을 직접 가져온다. events는 사건과 전송 상태, workspace는 선택과 프로젝트 식별, session은 탭 요약과 압축 이력, chat은 입력 한도·테마·모델·목표를 소유한다. dashboard의 작업 상세와 node-map의 지도·RPA 표준, operations의 운영 명령도 각각 독립적으로 변경한다.

shared.ts는 생성 지도와 WwwApi의 연결 및 기존 이름 호환을 유지한다. preload의 단일 진입점과 여러 계약을 조립하는 화면·서비스에서는 이 경로를 사용할 수 있다. 타입 전용 계약은 런타임에 적재하지 않는다. 앱 진입점과 Native 세션의 실행 값은 contracts/model에서 필요한 계약만 가져온다.

## 연결과 대화 화면의 변경 지점

|변경할 동작|먼저 확인할 파일|집중 검사|
|---|---|---|
|초기화 중 탭 종료, 연결 재시도와 이전 자식의 알림 차단|[연결 소유자](../../src/session/main/connection.ts)|`bun test test/native-connection.test.ts test/session-boundaries.test.ts`|
|복원 중 대기열, 이전 대화의 승인 또는 새 대화의 사건|[전환 대기열](../../src/session/main/thread-transition.ts)|`bun test test/thread-transition.test.ts test/native-session.test.ts`|
|재연결 때 새 내용 표시와 활동 교체|[사건 반영](../../src/workspace/selection/conversation-stream.ts)|`bun test test/workspace-conversation-stream.test.ts`|
|구독·이력과 스크롤 위치|[구독 훅](../../src/workspace/selection/use-conversation-stream.ts)|`bun test test/chat-events.test.ts test/chat-reading.test.ts`|
|보고서 첫 열기, 화면별 유지·해제|[화면 조립](../../src/workspace/layout/workspace-surfaces.tsx)|빌드 후 `node scripts/verify-reports.ts`|

전환 한도 초과 후 현재 대화 복원은 빌드 후 `node scripts/verify-chat.ts --transition-overflow-only`로 검증한다. 실제 Electron과 합성 Native를 사용하며 재선택 시 초안 유지와 수동 전송 횟수까지 확인한다.

연결 재시도와 복원 정책을 함께 수정하면 native-session의 선택, native-lifecycle의 승인·턴 준비, conversations의 저장 이력 처리까지 확인한다. 새 기능에서 RPC나 DOM 상태를 직접 보관하지 않는다.

## 새 기능을 넣는 순서

분리 전후에 한 기능의 호출 경로와 함께 수정할 파일, 전달하는 상태, 독립적으로 검증할 동작을 비교한다. 화면 상태를 그대로 전달하는 단일 호출부의 연결 코드는 화면에 둔다. 전환 직렬화, 전송 직전 승인·중단 재확인, Git 조회처럼 자체 규칙과 회귀 검사가 있는 책임은 분리해 유지한다.

1. 기존 기능의 변경 사유라면 해당 폴더부터 살핀다. 새로운 소유 상태와 변경 주기를 가진 기능만 `src/<기능>/`으로 추가한다. 표에 담당자 대신 진입 파일과 실제 테스트를 기록한다. 한 사람이 상태·계약을 바꾸는 동안 다른 작업자는 내부 구현이나 UI를 독립적으로 변경할 수 있다.
2. 권한 있는 파일·프로세스 접근은 `main/`, 화면과 React 훅은 `renderer/`, 순수 계산·타입은 `model/`에 둔다. chat의 UI, workspace, diagnostics, sidebar, verification, monitor와 projects의 목록·탭은 화면 전용이다. app의 main, preload, renderer 및 루트의 shared와 두 지도 CLI가 진입점이다. 화면은 preload의 허용 API만 쓴다.
3. 다른 기능에서 필요한 파일만 첫 JSDoc에 `@moduleApi`를 표시한다. 공개 범위는 그 파일의 export다. 구현을 모두 재노출하지 않는다. 같은 기능의 내부 파일은 기본 비공개다. 새 상태는 탭·대화·턴·요청 중 가장 짧은 소유 범위에 두고 이전 세대 응답을 폐기한다. 여러 소비자가 실제 공유하는 전송 계약만 shared에 추가한다.
4. 구조 ID와 허용 의존성은 [구조 계약](structure.json), 요구는 [기능 목록](../specs/architecture.md)에 연결한다. `@architecture`, `@implements`, `@verifies`를 유지한다. 새 IPC가 필요하면 shared → preload → main 라우팅과 입력 검증을 대조한다. 프로세스가 다른 코드는 타입도 공개 계약을 통해 참조한다.
5. `node scripts/generate-architecture.ts`로 생성한 지도와 `npm run check:architecture`로 실제 참조를 비교한다. 파일·기능 순환, 실행 환경 위반과 비공개 접근은 실패한다. 화면과 CLI가 함께 쓰는 순수 완료 규칙은 scripts/workflow/statechart-guards.ts에서 검증한다. 지도 밖 scripts까지 포함한 파일 순환도 검사한다. 최종 통합은 `npm run check`로 확인한다.

## 저장소 경계

- 제품 소스·자산은 src, 테스트와 대역은 test에 둔다. 빌드는 build.ts, 설치·패키징·배포·검증은 scripts, 개발 원장·증거·검토는 scripts/workflow가 담당한다. 개발 도구가 쓰는 공개 앱 모델도 파일 순환 검사를 받는다.
- agents는 역할과 검토 정책, skills는 자체 스킬의 정본, .agents/skills는 발견용 링크다. skill-library/upstream은 외부 자료다. 경로를 옮길 때는 링크와 피드백 프리셋도 대조한다.
- docs/specs는 현행 요구, docs/architecture는 구조, docs/work는 시점별 작업 기록이다. 과거 보고서와 BoxBox 승인 원문은 당시 경로를 유지한다.
- spikes/tauri는 동결 실험, investigation.cany·capture·inbox는 조사 자료다. node_modules와 dist는 재생성 가능하다. data의 SQLite와 .www의 로컬 작업 상태, 사용자 프로필은 빌드 출력처럼 정리하지 않는다.
