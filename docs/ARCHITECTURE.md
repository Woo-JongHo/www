# WWW 아키텍처

작업별 TEST 화면은 검증 원장의 실제 시도와 기존 기준 적용성 계산을 사용한다. Main 프로세스는 원장에 등록된 증거 파일을 대화의 작업 연결과 실행 ID에 대조하고 파일 지문을 확인한 뒤 읽기 전용 텍스트를 전달한다. 렌더러는 관측한 사례와 현재 판정의 근거 및 이전 이력을 표시한다.

## 범위와 읽는 방법

[기능별 변경 안내](architecture/modules.md)에서 각 기능의 진입점과 테스트를 찾는다. 공개 파일은 첫 JSDoc에 `@moduleApi`가 있다. 기능 사이 타입·실행 의존성은 같은 방향을 유지한다.

이 문서는 제품의 실행 구조와 WWW를 개발하는 프로세스의 연결을 설명한다. [제품 기준](PRODUCT.md)은 목적과 범위, [Chat 명세](specs/chat.md)는 의도된 동작, [공통 계약](skills/WORKFLOW.md)은 작업·권한·증거·완료 규칙을 소유한다. 코드에 존재하는 구조와 새 개발 경로의 검증 상태를 구분해서 읽는다.

## 진입 화면과 작업 보드

renderer는 프로젝트 선택 전 View Page와 선택 대상의 대시보드·대화·Node Map·리포트를 구분한다. main의 `dashboard:get`만 등록 프로젝트와 WWW 실제 경로를 정해 `dashboard.ts`의 제한된 work.json reader로 넘긴다. renderer는 `DashboardSnapshot`을 필터·표시하며 업무 원장이나 임의 파일 경로를 쓰지 않는다. View Page 조회는 Native 연결을 요구하지 않고 대화 진입에서 목록·활동을 조회한다. 같은 대상 보기 전환은 실행 컨텍스트 전환과 분리한다.

프로젝트 목록 표시와 중앙 `view`는 별도 상태다. 모니터링은 `SessionShell`이 구독한 이 창의 열린 세션 요약에서 각 프로젝트와 대화의 상태를 비교한다. 선택된 탭의 상세는 해당 대화의 기존 관측을 사용하고 세션과 선택이 일치한 뒤 상세나 승인 화면으로 이동한다. 대화·보고서·지도는 목록 탐색이나 모니터 왕복만으로 다시 만들지 않는다. 칸반 상세는 기존 `dashboard:get`에 projectKey/workId만 추가하며 main이 같은 승인 범위에서 문서를 읽는다. 같은 작업 재수집은 상세 내용을 유지하고 다른 선택의 늦은 응답은 renderer와 화면의 선택 경계에서 거부한다. 업무 상태를 조회 중 자동 변경하지 않는다.

입력은 `chat-composer.tsx`의 로컬 상태와 명시적인 초안·인용·전송 경계로 관리한다. 대화 본문과 실행 카드는 memo 경계, Working 경과 시간은 별도 작은 컴포넌트로 갱신한다. `chat-status.ts`가 실제 관측 상태에서 고정 Working 문구와 Steer 가능 조건을 판정한다. `turn/steer`는 session/selection/thread/expectedTurnId와 사용자 메시지 ID를 검사하고 같은 턴의 API 접수와 모델의 지시 반영을 구분한다. 전송 실패·접수 미확인에서 자동 새 턴이나 자동 재전송을 만들지 않는다.

Native 세션 목록의 초기 조회와 변경 알림은 현재 연결 세대, 연결 상태, 활성 턴, 승인·중단·압축 상태를 전달한다. renderer는 세션·선택·대화·연결 세대가 일치할 때 입력창과 제출 판단에 사용한다. 선택한 대화의 공개 사건은 복원된 범위 전체를 별도로 투영한다.

채팅 테마는 Electron main이 앱 프로필에 저장한다. renderer의 세션 셸이 읽은 테마를 열린 채팅 탭과 새 탭에 전달한다. 테마 저장에 성공한 뒤 공용 값이 갱신된다.

채팅 입력은 단독 슬래시 명령을 일반 전송 전에 처리한다. 모델 목록과 압축 요청은 현재 Native 세션으로 라우팅한다. 모델 선택은 탭이 유지하고 Native 세션은 압축의 접수와 해당 턴의 실제 종료를 관리한다.

`native-timing.ts`는 각 Native 세션의 요청 trace·단조 상대 시간·실패/취소 경계를 소유한다. 공유 DTO로 정제한 diagnostics/timing만 화면에 게시하고 실제 Native 사건과 앱 준비 관측을 구분한다. renderer의 수신→두 번째 animation frame은 별도 시간축이다. Agent 개요의 `agent-overview.ts`는 실제 subagent 상태·Native plan·활성 항목에 귀속되는 공개 진행 설명을 순수 투영한다. 같은 활성 턴의 `www_link_plan` 호출은 main의 `native-session.ts`가 검증하고 `dashboard.ts`의 경계에서 승인된 작업 폴더의 고정된 `tasks.md`와 요청의 SHA-256을 대조한다. renderer는 main의 스냅샷 경로·확인 시각·원문을 Native plan과 분리해 읽는다. WWW 하네스 관측에서는 `native-session.ts`의 현재 단계 시도가 실행 ID를 발급한다. 공식 CLI는 실제 프로세스 종료 뒤 `record.ts`의 작업별 런타임 원장에 영수증을 추가하고, main은 같은 활성 턴이 발급한 ID에 대해서만 읽는다. 화면은 이를 역할 선언 및 업무 수용과 구분한다.

## 제품 실행 구조

```text
사용자
  → React SessionShell / 탭별 App
  → context-isolated preload / 허용된 IPC
  → Electron main의 sessionId 라우팅
  → 탭별 native-session / JSONL·JSON-RPC 전송
  → 탭별 로컬 codex app-server
  → 응답·알림·서버 요청
  → 사건 투영
  → 대화·실행·파일·승인 화면
```

| 모듈 | 책임과 소유 상태 |
|---|---|
| `src/app/main.ts` | Electron 창·단일 인스턴스, IPC 라우팅과 앱 전체 종료 |
| `src/host/main/` | project-host는 프로젝트 지도·운영·갱신을, session-host는 세션 등록·원장·저장소별 보고서 연결을 담당 |
| `src/session/main/native-session.ts` | 탭별 선택·thread/turn과 사건 순서, 기능별 요청 연결. `commitConversation`이 준비·예약 검사 뒤 프로젝트 전환·대화 복원·새 대화의 선택 세대와 대화 상태를 함께 확정하고, 대화 해제 시 이전 소유권을 회수 |
| `src/session/main/turn-control.ts` | 턴 시작·추가 지시·중단 IPC의 입력과 현재 선택 검사, 시작·추가 지시·중단 대기 상태, 추가 지시 ID 중복 차단과 작업 연결의 확정·실패·접수 불확실 처리 |
| `src/session/main/native-lifecycle.ts` | 연결·대화별 재개 준비와 턴 시작의 중복·실패 정리, 승인 요청 ID·토큰과 응답 소유권. 실제 턴 시작은 주입된 실행 엔진에 위임 |
| `src/session/main/workspace-metadata.ts` | Git 브랜치·변경 수를 비동기로 병렬 조회하고 같은 경로의 진행 중 조회를 공유. 실패한 조회는 기본값으로 처리하며, `native-session.ts`가 결과 반영 전 선택 세대를 재검사 |
| `src/session/main/connection.ts` | 프로젝트 확인, 동시 연결의 초기화 공유, RPC 소유권, 세대와 종료. 연결 교체 뒤 도착하는 이전 사건은 폐기 |
| `src/session/main/thread-transition.ts` | 복원 중 동일 연결의 이전·후보 대화별 대기열, 합산 한도, 한 번만 꺼낼 수 있는 사건 |
| `src/workspace/selection/transitions.ts` | 세션 요약의 선택 필드 `requiresReopen`이 참이고 탭·프로젝트·프로세스·선택 세대·대화가 일치할 때만 현재 대화 재선택으로 복원. 일반 재선택은 그대로 유지 |
| `src/session/main/processes.ts`, `src/bridge/main/channels.ts` | 자식 종료와 drain, IPC 호출 전후 알림 |
| `src/activity/main/inventory.ts`, `src/session/main/development-tools.ts` | 카탈로그 최신 요청과 턴별 도구 선언 |
| `src/dashboard/main/queries.ts`, `src/work-panel/main/verification.ts` | 등록된 프로젝트의 대시보드 조회, 연결된 작업의 원문 접근과 재확인 |
| `src/reports/main/session.ts` | 조회 저장소·완료 수집·내보내기와 선택별 결과 게시 |
| `src/session/main/session-registry.ts` | 세션 ID와 기본 세션, 프로젝트/thread의 단일 소유권 예약·커밋·회수 |
| `src/codex/model/native-chat.ts` | 새 스레드의 한국어 진행 설명 지침·cwd params와 새 대화·재개가 공유하는 Bypass 승인·sandbox 정책, 턴의 text 입력·detailed 공개 요약 요청 |
| `src/codex/main/turn-engine.ts` | 주입 가능한 `TurnEngine`·`TurnEngineFactory` 계약과 실제 Codex 어댑터. 시작·추가 지시 매개변수를 변환해 기존 `turn/start`·`turn/steer`·`turn/interrupt` RPC로 전달 |
| `src/codex/main/rpc.ts` | JSONL 프레임과 JSON-RPC 요청 ID, 대기 응답, EOF·오류 처리 |
| `src/app/preload.ts` | renderer에 노출하는 제한된 IPC 인터페이스 |
| `src/contracts/model/` | 선택·사건·세션·채팅·대화·활동·대시보드·지도·운영·보고서의 계약을 나누고, `ipc.ts`가 지도 스냅샷 타입을 매개변수로 받는 `WwwApi`를 정의 |
| `src/shared.ts` | 기능별 계약을 재노출해 기존 import 호환성을 유지하고, 생성된 지도 스냅샷 타입을 `WwwApi`에 연결하는 호환 진입점 |
| `src/chat/model/projection.ts` | 관찰 사건을 thread/turn/item/request에 연결하고 화면 블록·상태로 바꾸는 순수 투영 |
| `src/activity/model/native-activity.ts` | 같은 사건을 답변 턴·활동·모델 관측·누적 토큰과 안전한 턴 차분·계정 한도로 바꾸는 순수 투영 |
| `src/activity/model/activity-sidebar.ts` | 등록 Skills·Hooks snapshot과 구조화된 읽기·동기 Hook 시작을 고정 행·pulse로 바꾸고 thread/run/중복 경계를 지키는 순수 투영 |
| `src/activity/model/agent-overview.ts`, `src/activity/renderer/agent-overview-view.tsx`, `src/activity/renderer/agent-overview.css` | 현재 요청·공개 진행·계획·실제 Subagent의 투영·표현 |
| `src/activity/renderer/native-activity-view.tsx`, `src/activity/renderer/native-activity.css` | 기본 Agent 개요 배치·원장 경고와 별도 상세 모니터·카탈로그·누적 관측·모션 축소 표시 |
| `src/activity/main/activity-ledger.ts` | main 전용 최소 관측 원장, 안정 ID upsert·원자 저장·한도·오류·coverage |
| `src/projects/main/projects.mts` | realpath 기반 프로젝트 식별, 앱 데이터의 최근·즐겨찾기 인덱스 |
| `src/bridge/renderer/session-api.tsx` | 조회·리포트 API를 탭 ID에 연결하고 다른 탭의 사건·리소스를 걸러내는 React provider |
| `src/workspace/layout/session-shell.tsx` | 창마다 패널 선택과 화면 너비를 관리한다. 탭들은 같은 선택을 공유한다. |
| `src/workspace/layout/workspace-app.tsx` | 좌우 버튼에는 열림 상태와 버튼 참조, 전환 함수만 전달한다. use-workspace-tab은 탭별 표시와 패널 전환 전후의 읽기 위치 보정 및 닫기 상태, use-project-navigation은 전환 후 읽기 위치와 화면 선택, selection/transitions는 전환 직렬화와 사건 재생을 담당 |
| `src/workspace/selection/use-conversation-stream.ts` | 탭 구독과 해제, 이력·읽기 위치, 입력 시점의 최신 세션과 화면 투영 |
| `src/workspace/selection/conversation-stream.ts` | 선택과 연결 세대를 대조해 사건·활동·새 내용 알림을 함께 계산 |
| `src/workspace/layout/workspace-surfaces.tsx` | 보고서의 프로젝트별 첫 열기와 화면 유지, 지도와 RPA 화면 표시 |
| `src/projects/session-tabs.tsx` | 탭 선택·추가·닫기와 프로젝트·실행·승인·실패 표시, 키보드 이동 |
| `src/app/renderer.tsx` | SessionShell의 열린 탭과 활성 탭, 테마 및 탭별 WorkspaceApp 유지 |

renderer는 Node 기능을 직접 사용하지 않는다. 권한 있는 동작은 main의 허용된 IPC를 통한다. Native의 응답과 도구 출력은 관찰 데이터이며 권한을 확대하는 지시로 해석하지 않는다.

### 독립 세션과 동시 실행

`createNativeSession`의 closure가 탭별 상태를 소유한다. 각 탭은 자체 Native child·RPC client·workspace·thread·turn·승인 대기와 대화 사건을 가진다. 전역 선택 값을 잠깐 교체해 비동기 호출을 흉내내지 않는다. main은 선택 범위 IPC의 `SelectionRef.sessionId`로 세션을 찾고 processEpoch·workspaceKey·selectionEpoch를 해당 세션에서 검사한다. 다중 탭에서 이 선택의 세션 ID 누락은 거부하며 구형 단일 탭 선택만 main 경계에서 보완한다. 선택 인자가 없는 조회도 `SessionApiProvider`가 탭 ID를 지정한다. 사건·리소스 DTO의 sessionId를 검사한 뒤 각 App의 현재 프로젝트/thread/세대 검사도 적용한다.

새 탭은 현재 프로젝트에서 시작하며 Native는 실제 대화 목록 조회·요청이 필요할 때 지연 연결한다. 종료 중인 원본 세션의 복제는 거부한다. 여러 탭은 서로 다른 thread를 동시에 실행할 수 있다. `session-registry.ts`가 같은 workspaceKey/threadId의 재개를 예약하고 성공 시 소유권을 확정하므로 같은 대화를 두 탭에서 중복 실행하지 않는다. 새 대화·프로젝트 전환·탭 제거 때 이전 소유권을 회수한다.

SessionShell은 비활성 App을 마운트한 채 숨긴다. 탭 선택만으로 child·실행·초안·읽기 상태를 제거하지 않는다. backend는 실행·요청/대화 준비·승인 대기가 있는 탭과 마지막 탭의 닫기를 거부한다. frontend는 미전송 초안·실패 원문의 닫기도 막는다. 승인 token에는 세션 접두부를 붙이고 원래 JSON-RPC ID와 함께 해당 세션의 lifecycle에 응답하여 다른 탭의 승인·중단을 처리하지 않는다. 닫기는 해당 세션의 child와 수집 중 작업을 정리한 뒤 registry에서 제거한다. main은 앱 종료와 기본 창 닫기 전에 모든 세션의 Native 실행·하위 작업·대기 승인을 확인하고 하나의 종료 확인창을 관리한다. 종료 확인을 받은 뒤에는 모든 세션을 정리하고 공유 원장을 flush하며 저장 미확정 종료를 기록한다.

열린 탭 목록·활성 탭·초안·읽기 상태는 현재 앱 메모리다. 재시작 시 새 기본 세션의 View Page에서 시작하며 자동 실행 복구·자동 재전송은 없다. 프로젝트 인덱스·최소 리소스 원장은 복원하고, 저장된 대화 본문은 Native 원장을 명시적으로 다시 열어 읽는다. 일반 셸/PTY는 추가하지 않았다.

### 프로젝트와 리소스 원장의 소유권

격리 userData를 설정한 뒤 `app.requestSingleInstanceLock()`을 획득한 main만 창·세션·원장을 시작하고 종료 flush를 수행한다. 프로젝트 registry와 activity ledger는 main의 공유 단일 소유자이며 Native 실행 상태의 단일 전역 선택을 뜻하지 않는다. 각 native-session이 관측을 정규화하고 session/workspace/thread/선택 세대를 검사한다. renderer는 제한된 DTO만 조회하며 저장 경로·관측 목록·revision을 쓰는 IPC는 없다. workspaceKey는 실제 경로의 SHA256이고 대소문자를 임의 통합하지 않는다. Native subprocess cwd·대화·초안은 탭에, 영속 리소스는 프로젝트/thread에 귀속한다.

원장은 userData의 `activity-v1/<workspaceKey>/<hash(threadId)>.json`에 최소 메타데이터만 원자 저장한다. 본문·명령·출력·reasoning은 제외한다. 안정 관측 ID로 live/복원을 병합하며 seq/연결 세대는 영속 ID가 아니다. revision과 durableRevision, 저장 상태와 누락 범위를 분리한다. 손상·저장 실패·용량 한도·dirty 종료를 완전한 성공으로 승격하지 않는다. 실제 Native Hook의 반복 핸들러 ID는 호출별 ID가 아니므로 횟수 미제공과 `unstable-id`로 처리한다.

프로젝트 전환은 해당 탭 안에서 실제 경로·등록·flush 준비 후 동기 커밋 직전에 선택 세대·실행·전송·미결 승인을 다시 검사한다. 거절하면 기존 선택과 승인을 보존한다. 성공하면 그 탭의 과거 client/목록/복원 응답이 새 프로젝트를 갱신하지 못하도록 무효화한다. 다른 탭의 선택과 실행은 유지한다.

미등록 구조화 문서 읽기는 main이 command cwd와 경로를 정규화한 뒤 SHA256 identity를 공급한다. renderer 공유 정규화기는 Node crypto나 원문 경로 저장을 소유하지 않는다. 서로 다른 문서는 표시 이름이 같아도 합치지 않으며 안전한 식별값 부재는 명시 gap이다. flush는 전체 열린 scope의 clean과 실제 failedScopes 복사본을 반환한다. 전환 응답은 실패한 workspace/thread만 읽기 전용 진단으로 전달하고 별도 상태 경고에 보존한다. 현재 선택을 실패 대상으로 추정하거나 새 scope의 원장 DTO와 섞거나 새 목록 갱신으로 지우지 않는다.

## 요청·사건·실패 흐름

기본 사이드바는 `agent-overview.ts`가 현재 요청에 투영한 공개 할 일·판단과 실제 Subagent를 읽는다. main이 검증한 공개 Todo는 선택적인 하위 목록 한 단계까지 전달된다. 원장 DTO는 기본바의 누락·저장 실패 경고에만 쓰고 누적 리소스·Hook·전체 카탈로그는 상세 모니터에서 표시한다. 다음 목록·pulse 계약은 그 상세 모니터 카탈로그에 적용하며 누적 관측 원장과 구별한다. renderer가 제한된 IPC로 목록 새로고침을 요청하면 main은 같은 app-server 연결에서 `skills/list`와 `hooks/list`를 독립 호출하고 cwd·필수 배열·항목 shape를 검증한 최소 메타데이터를 `activity/skillsListed`·`activity/hooksListed` 사건으로 게시한다. `skills/changed`는 Skills 재조회 신호이며 스레드 시작 뒤에는 선택 환경을 포함한 Hook 목록을 다시 읽는다. workspace·thread별 최신 요청 세대는 요청을 시작할 때 main이 교체하고 응답 게시 전에 다시 대조하므로, 새 요청이 대기하거나 실패한 동안에도 이전 응답을 수용하지 않는다. 선택 thread 목록은 workspace 목록보다 우선한다. 한 목록의 실패가 다른 목록을 숨기지 않고 부분 응답은 전체 목록으로 표현하지 않는다.

새 app-server 연결 시도마다 연결 세대가 증가한다. 초기화가 성공해야 transport/connected를 발행한다. 대화 복원·새 대화는 `transport/status`로 현재 표시 상태와 같은 연결 세대를 전달하므로 채팅 투영의 연결 표시는 유지하면서 사이드바의 연결 수명주기 중복 방지를 지우지 않는다. 사이드바는 단조 증가 AppEvent seq를 scalar high-water mark로 압축한다. Skill 읽기와 Hook run key는 연결 세대별 실제 문자열 집합으로 정확히 보존하며, 해시는 고정 64개 bucket을 고르는 용도로만 쓴다. reducer update마다 wrapper와 bucket 배열을 한 번 복사하고 변경된 bucket의 `Set`만 copy-on-write하므로 이전 React state를 변경하지 않으면서 전체 집합 복사를 피한다. 이 필수 상태는 연결 세대의 고유 key 수에 비례해 증가하고 실제 새 연결에서만 회수한다. 관측·pulse·thread 목록 cache는 각각 512·512·32개로 제한한다.

등록 목록과 새 활동은 다른 입력이다. 최신 목록 snapshot은 대화의 AppEvent 이력과 독립한 renderer 상태로 유지한다. Skill은 등록 path와 구조화된 `commandActions.read`의 `SKILL.md` path가 일치할 때 읽기 시작에서 반응하며 한 commandActions의 여러 읽기를 각각 보존한다. Hook은 event name·source path·display order·handler type의 단일 일치와 run ID를 사용하며 시작에서만 반응한다. 읽기와 run 중복 억제는 연결 수명주기 상태라 이력 절단으로 풀리지 않고 완료 뒤 늦은 시작도 막으며, 새 `transport/connected`에서만 초기화한다. renderer는 bootstrap·대화 전환마다 snapshot 경계를 시작하고 그동안의 live 사건을 큐에 둔다. snapshot과 큐를 seq로 병합하고 snapshot에 실제 포함된 사건은 복원으로, 큐에만 있는 live 사건은 snapshot 최대 seq보다 낮아도 새 pulse로 적용한다. 실패 때도 큐를 현재 thread에 배출한다. 경계 token은 취소된 StrictMode effect나 이전 전환 응답이 새 경계를 drain하지 못하게 한다. reducer는 일반 사건 watermark보다 오래된 catalog·transport 사건도 요청/연결 세대와 별도 lifecycle watermark가 최신일 때 안전하게 수용하되 최신 catalog나 연결 상태를 역행시키지 않는다. 매핑이 없거나 불명확하면 감지 행으로 분리하고 기존 행을 추정해 켜지 않는다.

`agent-overview.ts`의 현재 계획·활성 항목별 공개 진행 설명은 기본 개요에 표시한다. `native-activity.ts`의 답변 턴·계획·스레드 모델·사용량은 상세 모니터에서 표시한다. tokenUsage.total은 스레드 누적 snapshot이고 last는 최근 모델 요청의 사용량이다. 새 스레드 영점 또는 안전한 이전 턴 누적값을 확보했을 때만 턴 차분을 제공하며 기준 누락·감소·절단·늦은 이전 턴 갱신으로 정합성이 깨지면 미제공으로 둔다. 모델 설정과 model/rerouted 관측, 턴 토큰과 계정 quota bucket은 서로 다른 상태다. 비공개 reasoning 본문과 Hook 내부 출력은 활동 상태로 복제하지 않는다. 실제 화면 검증·감사 상태는 해당 작업 증거를 따른다.

대화 투영은 공개 commentary·계획과 reasoning의 공개 summary를 시간순 explanation으로 표시한다. 요약 상태는 thread/turn/item별 Map과 섹션 index로 분리하며 빈 섹션 알림으로 희소 배열을 만들지 않는다. seq 중복을 억제하고 완료 summary snapshot으로 대체하며 턴 종료·EOF 뒤 델타는 다시 열지 않는다. 원문 reasoning content·textDelta·analysis는 제외한다. 요약은 앞 32,768 UTF-16 코드 단위로 제한하고 renderer가 절단 안내와 출처별 접근성 이름을 제공한다. 본문 앞의 고정 출처 라벨은 붙이지 않는다. 자동 보고서의 최종 answer 선택 경로는 유지한다.

main은 Native와 초기화한 뒤 스레드·턴 시작, 턴 중단, 지원되는 승인 응답을 전달한다. 문자열·숫자 JSON-RPC ID를 보존하고, 승인 응답 시도는 main에서 중복을 구분한다. 요청 전달 결과가 불명확하면 변경 명령을 자동 재전송하지 않는다.

전송 연결, 요청 전송·접수, 턴 실행·종료, 중단 요청·접수·최종 결과, 승인 응답은 별도 상태로 다룬다. Native loop 종료나 명령 종료 코드 0을 업무 수용으로 승격하지 않는다. EOF 이후 대기 요청은 불확실한 실패로 끝내고 실행 중 사건은 관측 가능한 범위에서 결과 미확인으로 표시한다.

열린 대화의 실시간 사건은 탭별로 최대 2,000건을 보관하고 명령·변경 출력에는 별도의 보관 제한을 적용한다. 저장된 대화를 열 때 thread/turns/list로 최신 20턴을 읽는다. 이전 이력 요청은 선택·연결을 확인한 뒤 nextCursor로 조회한다. 화면에는 이전 한 페이지와 최신 구간만 함께 표시하고 겹친 턴은 최신 구간을 우선한다. 페이지 조회는 실시간 수신을 보류하지 않는다. 실시간 사건을 잠시 보관하는 전환 큐와 저장 대화의 조회 범위는 독립적이다. seq·연결 세대는 탭 내부 순서이며 서로 다른 탭의 전역 시계로 쓰지 않는다. 절단과 미제공을 표시하며 확보하지 않은 원본을 복원 가능하다고 약속하지 않는다. 장기 보관·공유 원본과 서버 색인은 [후속 제품 방향](PRODUCT.md#후속-방향)이다.

## 개발 프로세스 구조

`scripts/workflow/artifacts.ts`는 명세 품질·명세/설계/작업 정합성 검토의 입력·근거 위치·문서/기준 지문·현재성과 도구 정본/발견 경로 조회를 소유한다. `work.ts`는 기존 잠금 안에서 선택 검토 이력을 저장하고 공식 진입점은 준비·기록·상태·출처 조회를 노출한다. `run.ts`는 실제 제공한 정본과 검토 상태를 호스트 컨텍스트 및 영수증에 연결한다. 의미 판단·호스트 수용·실제 검증·업무 완료는 각각 구분한다. 세부 계약은 [산출물 검토](skills/ARTIFACT_REVIEW.md)가 소유한다.

```text
사용자 요청 / 작업 재개
  → WWW 개발 역할의 요청·맥락·권한 판단
  → 기존 작업 식별 또는 최소 신규 등록
  → 필요한 스킬 선택
  → 저작 단계이면 typed 진입점의 작성 계획·소스 정책·타입·BoxBox 사전 검사
  → 개발 호스트에서 실행
  → 저작 단계의 사후 검사와 검사 중 소스·설정 지문 유지 확인
  → 검증 시도의 소스·기준·결과 연결
  → 현행 정본의 문서 영향 검토 기록
  → 현재 증거·문서 검토·최종 감사의 적용 가능성 확인
  → 현행 문서·작업 상태 갱신과 다음 행동 인계
```

에이전트가 자연어 요청의 의미와 필요한 단계를 판단한다. 코드가 작업 식별·허용 경로·기준 정의·실행 결과·증거 연결의 형식을 확인한다. 역할과 스킬마다 별도 프로세스를 의무 생성하지 않는다.

| 위치 | 책임 |
|---|---|
| `AGENTS.md` | 저장소 규율과 WWW 개발 역할을 읽는 진입 조건 |
| `agents/www/AGENT.md` | 요청 분류, 맥락 선택, 접수·재개, 스킬 선택, 권한 승계, 실패·완료 인계 판단 |
| `skills/www/` | 명세·설계·구현·진단·검증·커밋 각 단계의 수행 절차 |
| `docs/skills/templates/` | 사람이 읽는 산출물의 항목과 표현 |
| `scripts/workflow/` | 작업 접수·기록, 단계 선택 확인, 실행 전 조건, 호스트 연결, 증거 적용성 확인 |

현재 새 개발 경로의 구현·실측 상태는 [작업 목차](work/INDEX.md)의 해당 Workflow 작업과 검증 기록에서 확인한다. 역할 파일이나 어댑터 파일이 존재한다는 사실만으로 호스트 수용을 완료로 판단하지 않는다.

현재 구현의 책임 분리는 다음과 같다. 단계의 의미는 역할이 결정하고 코드 모듈은 아래 인터페이스를 통해 연결 조건을 확인한다.

| 모듈 | 책임 |
|---|---|
| `scripts/workflow.ts` | 공식 저작 진입점, 쓰기·삭제 계획과 전후 소스/타입/BoxBox 검사를 기존 실행부에 연결 |
| `scripts/source-policy.ts` | 새 JavaScript 금지, legacy·과거 실험 해시 동결, strict 프로젝트 범위와 타입 우회 지시문 확인 |
| `work.ts` | 신규 접수·기존 UUID 조회, 상태·다음 행동, 실제 검증 연결, 현재 적용성·재개·완료 판단 |
| `issue-loop.ts`, `issue-workspace.ts` | 이슈의 재현·저작·재검증·감사·보고를 기존 완료 판정에 연결하고 요청별 격리 체크아웃과 재개 위치를 보존 |
| `route.ts` | 직접 선택과 역할 선택, 요청·작업 상태·권한에 맞는 단계 확인 |
| `preflight.ts` | 실행 시작 전 저장소·브랜치·HEAD·전체 dirty 내용과 경로·변경 표면 확인 |
| `evidence.ts` | 구현 후 검사 입력·기준·실행 환경 식별, 실제 검사와 현재 증거 적용성 |
| `documentation.ts` | 필수 현행 문서 범위·검토 판단의 형식과 소스·기준·문서 지문 적용성 확인 |
| `review.ts` | 프로젝트 정책 읽기, 검토 모델 선택·오류 분류·결과의 현재 적용성 확인 |
| `run.ts`, `adapters/` | 선택한 단계와 호스트·검사 실행을 연결 |
| `model-allocation.ts` | 개발 내부 단위의 종류·위험·모델·범위·의존·이전 시도 연결 검증 |
| `record.ts` | 로컬 runtime 사건의 순서·멱등성·재생과 실행 상태 |
| `types.ts` | 작업·기준·권한과 현행·과거 작업의 공용 TypeScript 계약 |
| `scripts/test.ts` | 이관한 Node 테스트와 기존 Bun 테스트를 각 실행기로 연결 |

새 schema2 작업은 작업 상태와 AC 정의·결과 외에 `workflow`에서 역할·접수 식별·요청 해시·권한·검사 입력·다음 행동·검증 및 검토 시도를 연결한다. 구체 필드 의미는 [공통 계약](skills/WORKFLOW.md#workjson-규칙), CLI는 [개발 안내](DEVELOPMENT.md#개발-역할의-작업-인터페이스)가 소유한다.

내부 모델 배분은 개발 역할·스킬·하네스의 기능이다. 배분된 요청 모델·실제 실행 결과·관측 불가 사유·사용량 근거를 구분하고 제품 Chat의 요청을 자동 분류하거나 Native 모델을 자동 전환하지 않는다. 탭의 동시 실행도 모델 자동 라우터가 아니다.

## 작업과 검증의 저장 경계

| 자료 | 소유 정보 |
|---|---|
| 작업의 `work.json` | UUID, 상태, 수용 기준 정의·결과, 현행 기능 요구 참조와 증거 연결 |
| 작업의 `spec.md` | 이번 변경의 배경·목표·포함/제외 범위·시나리오와 수용 기준 ID |
| 작업의 `design.md`, `tasks.md` | 필요한 설계와 구현 단위·다음 행동 |
| 작업의 `verification.md` | 각 시도의 명령·관찰·한계와 정제한 증거 요약 |
| `.www/runtime/` | 로컬 실행 사건과 재생 가능한 실행 상태 |
| `.www/evidence/` | Git에 넣지 않는 민감 원본과 큰 실행 자료 |

실행 상태의 종료와 작업 수용 완료를 구분한다. 로컬 runtime 파일이 없어도 공유 작업 기록에서 목표·현재 기준·기존 권한의 근거·미완료·다음 행동을 찾아야 한다. 실행 이력만으로 새로운 권한을 만들지 않는다.

문서 영향 검토도 공유 완료 core가 확인한다. 최종 감사의 소스 식별에는 검사 입력과 검토 대상 정본을 함께 넣는다. 따라서 검사 입력 밖의 정본이 바뀌면 문서 검토·최종 감사를 다시 적용해야 하지만 무관한 제품 검사 증거는 보존할 수 있다. 의미 판단과 형식 검사의 경계는 [문서 영향 검토 계약](skills/WORKFLOW.md#문서-영향-검토)을 따른다.

검증 시도는 구현 후 검사 대상 코드·테스트·설정과 기준 정의를 식별한다. 실행 전 세션 binding은 다른 작업 트리에서의 오실행을 확인하는 자료이며, 검증 시점의 소스 식별을 대신하지 않는다. 관련 변경 후 증거의 적용성을 다시 판단하고 과거 시도는 보존한다. 세부 계약은 [검증 증거의 적용성](skills/WORKFLOW.md#검증-증거의-적용성)을 따른다.

## 기존 실행부와 새 호스트 연결

기존 개발 하네스는 GJC 비대화형 CLI에 스킬 본문을 context로 전달하는 opt-in 경로다. native Skill invoke나 OS sandbox, 모든 쓰기의 hard gate를 제공한다고 보지 않는다. 기존 경로를 유지하면서 WWW 개발 역할에 맞춘 접수·재개·증거 연결과 Codex 호스트 경로를 정비한다.

Codex 경로의 역할 로딩·일반 요청·같은 작업의 재개는 실제 호스트에서 검증해야 한다. fixture subprocess 검증은 계약과 실패 경로의 증거이고 실제 모델의 행동과 구분한다. 관측할 수 없는 모델·호스트 메타데이터는 미확인으로 남긴다.

## 교차검증과 훅의 책임

공통 계약이 검토 조건·미실행 처리, WWW 개발 역할이 검토 준비·실행·원문 회수, 검토 어댑터가 공유 정책에 따른 읽기 전용 호출, 완료 판단이 증거·필수 검토 충족을 맡는다. 정확한 모델·대체 조건은 `agents/www/review-policy.json`, 실행과 판정은 `scripts/workflow/review.ts`가 소유한다. 앱과 CLI는 같은 파일과 core를 사용한다.

앱은 권한 있는 프로세스에서 배포된 정책을 읽고 renderer에 제한된 결과만 노출한다. renderer가 임의 정책 경로나 모델·대체 조건을 주입하는 구조로 만들지 않는다. 적용 범위는 WWW 개발 역할이며 모든 제품 Chat 요청을 자동 감사하는 기능과 구분한다. 패키징 때 정책 파일과 core의 실재·로딩을 확인하고 실행 결과가 완료 판단에 수용되는지 검증해야 한다.

현재 연결은 개발 역할이 이행하는 절차이며 자동 훅의 설치·발화를 전제하지 않는다. 훅을 추후 연결하면 트리거 역할만 맡기고 실제 호스트의 결과 수용을 별도로 확인한다. 책임과 미실행 규칙은 [공통 계약](skills/WORKFLOW.md#독립-검토의-책임)을 따른다.

모듈 책임·상태 소유·프로세스·외부 연결이 달라질 때 이 문서를 갱신한다. 실행 환경과 명령은 [개발 안내](DEVELOPMENT.md), 개별 변경의 판단과 과거 소스 검증은 작업 기록에서 찾는다.

## Node Map과 코드 설계도

사이드바의 Node Map은 기존 `ecosystem` 경로를 사용한다. `src/ecosystem/model/system-map.ts`에서 정의한 실행 경계와 핵심 질문을 배포된 지도에 대조한다. `system-map.tsx`는 선택한 질문의 답과 관련 노드, 연결 가능한 파일을 보여 준다. 담당 코드 보기는 기능·책임 지도의 기존 구조 ID 탐색을 사용한다. 비용과 성공률을 반영한 자동 최적화는 향후 설계 후보로 구분한다.

구조 정본은 docs/architecture/structure.json의 안정 ID·단일 부모·정확한 allowedDependencies, 요구 정본은 docs/specs/architecture.md catalog다. scripts/architecture-contract.ts는 관리 TypeScript 전체의 실제 선행 JSDoc 구조/구현 선언과 실제 테스트의 검증 선언을 검사한다. 같은 구조 ID를 여러 구현 파일이 공유할 수 있으며 경로는 위치 근거다. 부모·자식도 명시 허용이 없으면 의존을 거부한다. 등록 검사는 의미상 요구 충족이나 테스트 통과를 증명하지 않는다.

scripts/generate-architecture.ts는 계약과 TypeScript compiler API의 실제 참조·행·원문·해시를 함께 생성한다. `npm run www-map:publish`는 진단 JSON을 생성하고 기기별 개발 DB에 발행한다. build.ts는 계약과 JSON의 현재성을 검사하고 기본 프로젝트와 WWW 구조도로 새 배포용 SQLite를 만든다. SQLite의 무결성과 외래 키, 복원한 지도와 JSON의 일치를 검사한다. scripts/check-architecture.ts와 전체 check는 재생성 없이 현재성을 검사한다. 실제 typed 저작 하네스의 사전 context와 사후 실패에도 연결된다.

src/ecosystem/model/architecture-tree.ts는 structure의 rootId/nodes/requirements/declarations/tests에서 직계 자식·ancestor·breadcrumb·전역 검색·직접 근거·하위 포함 근거·현재 단계 의존 집계를 순수 계산한다. 균일 노드 배치와 간선별 출발/도착 통로도 같은 모델이 소유한다. src/ecosystem/model/architecture.ts의 기존 파일 참조 API·배치는 유지하며 두 파일은 arch.blueprint.layout 책임을 공유한다. src/ecosystem/renderer/ecosystem-view.tsx와 src/ecosystem/renderer/ecosystem.css는 arch.www부터 branch마다 직계 자식으로 내려가고 leaf의 명세/구현/검증 선언을 표시한다. 검색과 외부 참조 선택은 대상 부모 경로와 선택을 함께 맞춘다. 실제 import는 직계 자식 책임 ID로 축약하며 내부 공유 책임을 별도 경계로 그리지 않는다. 구성 보기와 코드 의존 보기를 분리하고 runtime/mixed/type를 구분한다. 범위 밖 참조는 상세에서 방향·대상별로 묶어 읽는다. 선택은 지도 아래 역할 요약을 갱신하고 명시적인 자세히 보기로 상세를 연다. 상세는 정본 역할 설명·하위 구성·담당 코드를 먼저 제공하고 직접 명세·구현·검증 선언을 접힘 근거에 보존한다. 생태계 화면이 탐색 열림을 소유하고 CSS는 보이는 지도에서만 화면 전환 rail로 접는다. renderer는 접근 가능한 화면 전환 이름과 기존 프로젝트·대화 DOM을 유지한다.

src/ecosystem/model/ecosystem.ts의 정적 노드·방향 관계·후속 방향은 별도 생태계 안내에 보존한다. renderer는 대화 DOM을 유지한 채 화면을 전환하며 기존 IPC 권한과 Native 실행 경로를 확장하지 않는다. 이 지도는 실시간 실행 그래프나 서버 색인 결과가 아니다. 구조 변경 시 [코드 설계도](CODE_BLUEPRINT.md), 생성 자료와 [생태계 명세](specs/ecosystem.md)를 함께 검토한다.

## 작업 보고서 저장과 보기

scripts/workflow/reports.ts는 같은 작업·NFC 제목별 묶음 JSON·독립 HTML, 안전한 읽기·목록·현재성 비교를 맡는다. schema2 entries의 각 schema1 기록은 UUID·내용·근거를 보존하고 신규 사건을 같은 파일에 누적한다. report-names.ts의 안정 제목 파일명은 저장과 내보내기가 공유한다. JSON 원자 교체를 정본 commit으로 삼고 HTML은 복구 가능한 파생 보기다. report-lifecycle.ts의 검증·검토·완료 훅과 공식 typed 하네스의 종료 훅이 실제 기록을 생성한다. 저작 서술은 report action에서 입력하고 자동 투영과 구분한다.

src/reports/main/reports-service.ts가 선택 저장소와 report ID만 사용해 읽으며 앱 목록은 같은 작업·제목의 최신 저작 기록을 우선한 한 항목으로 투영한다. core의 flat entry 목록은 완료 평가와 과거 UUID 조회에 유지한다. main의 제한된 reports IPC가 서비스와 저장 대화상자를 소유하며 renderer는 sandbox iframe으로 같은 제목의 누적 기록을 포함한 파생 HTML을 표시한다. 읽기 폴더 선택은 진행 중 Native 작업 폴더를 바꾸지 않는다. 보고서 생성 실패와 핵심 작업 기록 저장은 별도 결과다. 업무 완료 조건과 연결 범위는 [보고서 계약](skills/REPORTS.md)이 소유한다.

Native 자동 보고서는 src/reports/main/native-report-input.ts의 공개 사건 수집 → src/reports/main/native-reports.ts의 프로젝트별 중복 억제·직렬 큐 → src/reports/main/report-judge.ts의 별도 읽기 전용 Codex subprocess → 구조화 보고서 저장으로 연결된다. main이 수명주기와 취소를 소유하며 renderer는 상태·이유·토글·재시도를 제공한다. 원문 재시도 입력은 메모리에만 보관하고 디스크에는 상태 메타데이터만 남긴다. Native 종료는 신규 작업의 수용·검증 결과를 만들지 않는다.

보고서의 선택적인 narrative.reader는 독자용 이야기·요구와 결과·검사 시나리오·주요 결정·목적 있는 자료·해소 행동을 보존한다. 파서는 scripts/workflow/reports.ts가 소유하고 수동 저작·Native 판단·큐가 같은 타입을 보존한다. scripts/workflow/report-view.ts는 안전한 정적 HTML을 생성하며 구형 JSON의 재배치는 원본을 수정하지 않는다. 보고서 현재성과 저장된 검증 이력의 현재 적용성을 같은 판정으로 설명하지 않는다.

## 오픈소스 채팅과 저장 대화 연결

src/session/main/conversations.ts는 Native thread/list·read·resume·turns/list 응답을 검증하고 공개 이력을 AppEvent snapshot으로 변환한다. Native가 대화 저장의 원본이며 WWW는 새 메시지 DB를 만들지 않는다. main은 현재 선택·진행 중 턴·승인·전환 guard를 소유하고 preload는 제한된 목록·선택·신규·외부 링크 IPC만 노출한다.

답변의 별도 창 열기는 기본 창의 main 프레임과 현재 대화 선택을 확인하는 `link:open-window` IPC를 사용한다. `src/app/main/chat-link-window.ts`가 웹 주소와 로컬 산출물의 범위·유형을 검사한다. 별도 창은 애플리케이션 preload가 없는 샌드박스와 별도 브라우저 세션을 사용하며 로컬 산출물은 독립 문서로 전달한다.

renderer는 thread/cwd별 초안·읽기 위치·따라가기와 logical row 상태를 소유한다. 명시적 대화 선택은 전환 세대와 사건 seq로 복원 snapshot·전환 중 도착한 live 사건을 병합하며 historical은 liveEvents에서 제외한다. 자동 재연결에서 main은 연결·선택·thread에 묶인 전환 큐로 read/resume 중 RPC 메시지를 보류하고, 복원 snapshot과 `conversation/reconnected` marker 다음에 한 번 배출한다. 큐는 2,000건·4 MiB로 제한하며 한도 초과는 명시 실패다. terminal snapshot의 같은 turn/item에 속한 늦은 started/delta는 내용과 관계없이 억제해 완료 상태를 다시 열지 않는다. 공개 완료 내용이 다른 authoritative `item/completed`, 새 turn/item과 실제 요청 ID가 있는 승인은 보존한다. 배출 중 실행·승인·중단 대기가 확인되면 새 prompt와 turn/start를 보내지 않는다. renderer는 marker 이전의 임의 사건을 받아들이도록 넓히지 않는다. 현재 `sameWorkspace`는 POSIX 절대경로를 검사하므로 Windows 드라이브·UNC 경로의 대화 재개는 지원이 입증되지 않았다. src/chat/renderer/chat-row-state.tsx와 chat-state.ts는 Ovis의 행 상태·입력·인용 코드를 개작하고 chat-message.tsx는 react-markdown/GFM을 실제 메시지에 연결한다. 출처·고정 revision·변형은 docs/third-party/ovis.md가 소유한다.

복원은 기존 publish의 실시간 자동보고 경로를 항목마다 재호출하지 않는다. 원문 reasoning·과거 승인 요청은 복원 대상이 아니다. 완전한 snapshot marker와 실제 이력 절단을 구분하며 사용자 전송 결과 불확실을 자동 재전송으로 해결하지 않는다. 재개 시 저장된 모델 설정을 보존하고 승인·sandbox 정책은 기존 WWW Native Bypass 정책인 `never`·`danger-full-access`로 전환한다.

## Chat 표시 컴포넌트와 디자인 역할

하네스 작업판은 main에서 선택한 WWW 작업 공간과 Native 대화의 연결을 로컬에 저장한다. 칸반 상세와 작업 원장 탐색·증거 적용성 판정을 공유하며, 작업판 조회는 명세 상태와 본문도 지문 계산에 포함하고 계획과 검증 문서만 반환한다. 같은 작업판 스냅샷을 상세 실행 모니터와 Native 턴 시작·추가 지시에 전달한다. 범위가 확인된 상태만 추가 컨텍스트로 넘기며, 별도 대화의 연결과 공개 이벤트를 격리한다. 검증 영역은 상세 모니터의 스크롤 바깥에 둔다.

Work의 화면 상태는 세션별 workspace가 유지한다. dashboard의 작업 상세와 프로젝트 목록은 같은 검증 판정을 재사용한다. 선택 세대와 대화 연결을 확인하고 상세 응답의 프로젝트와 작업 ID가 다르면 표시하지 않는다. 프로젝트 목록은 문서와 실행 이력을 전송하지 않는다. 메인 프로세스가 결정 이력을 .www/work-decisions 아래 작업별로 보존한다. 원장 지문과 기대 버전을 확인하고 잠금 안에서 임시 파일을 교체한다. 결정 이력 읽기가 실패하면 검증 적용성도 미평가로 남긴다. 재실행은 work-panel의 메인 처리기가 현재 연결과 명령 권한을 확인하고 기존 검증 실행부에 위임한다.

작업판의 검증 근거 요약은 `src/work-panel/model/work-panel.ts`가 소유한다. 대시보드가 판정한 현재성과 사유를 기준별로 묶고 [작업 재개 요약 규칙](specs/chat.md#CHAT-OBSERVE-01)의 순서와 길이 제한을 적용한다. 원장의 순서와 화면 표시는 유지한다. 세션은 이 요약을 턴 시작과 추가 지시에 공통으로 사용하고 Native 어댑터는 사용자 입력과 구분한 `untrusted` 자료로 보낸다.

`src/work-panel/main/work-panel-session.ts`가 각 세션의 작업판 스냅샷, 조회 세대, 갱신 타이머와 바인딩 저장을 소유한다. Native 세션은 작업 폴더·스레드 선택의 유효성, 실행 중 여부, 추가 지시 접수와 사건 게시를 연결한다. 프로젝트·대화가 교체되거나 세션이 종료되면 작업판 조회 세대를 무효화한다. 조회 후 저장 시작 전과 저장 후 게시 전에 현재 선택을 확인한다. 바인딩 파일의 최종 교체와 추가 지시 실패 후 복원·삭제는 선택 유효성 확인과 같은 동기 구간에서 처리한다.

검증 기준별 최신 시도 선택과 적용성 평가는 `scripts/workflow/evidence.ts`가 소유하고 CLI와 대시보드가 공유한다. 화면은 제한된 읽기 관측을 제공하고 미평가 사유를 표시한다. 전체 업무의 완료 판정과 다음 행동은 Workflow 원장이 소유한다.

`src/chat/renderer/command-card.tsx`는 투영의 명령 상태와 관측 시각을 읽고 펼침을 기존 대화별 행 메모리에 보존한다. `src/chat/model/command-preview.ts`가 원문 토큰을 보존하는 제한된 JSON 표시 정렬·구문 토큰·검토 출력 보고값 식별을 소유하며 원본 보관 한도는 `projection.ts`가 계속 소유한다. 카드의 원문 전환·복사는 수신 문자열을 사용하고 JSON 표시는 저장·투영 상태를 변경하지 않는다. `renderer.tsx`는 모니터 접힘과 본문 크기 변경 시 따라가기를 연결한다. `native-activity.ts`는 최신 작업과 과거 선택을 위한 사건 투영·연결·마지막 활동을 제공하고 뷰는 공개 과정과 실시간 상태를 구분한다.

[WWW 디자인 역할](../agents/www-design/AGENT.md)은 디자인 산출물·상태 규칙·개발 인계를 맡는 계약이다. 기존 `www-design` 단계 스킬과 다른 역할이며 파일 존재만으로 호스트 자동 등록을 뜻하지 않는다. 제품 Native의 모델·권한을 변경하지 않는다. 토큰과 컴포넌트 규칙은 [디자인 시스템](design-system.md)에 기록한다.

`src/activity/model/www-activity.ts`는 WWW 정본 역할·스킬 목록과 선택 저장소 범위의 경로 식별, 확장 없는 리터럴 cat 참조 식별을 소유한다. native-activity는 근거를 `wwwArtifact`와 source로 보존하고 renderer가 workspacePath를 전달한다. 뷰는 전용 흐름과 범용 Native 진단을 분리하며 실제 적용을 추론하지 않는다.

새 작업 revision·신규 보고서의 최초 JSON 출력 책임은 `arch.development.records.serialization`의 `scripts/workflow/work-json.ts`에 둔다. type-only 도메인 참조로 runtime 순환을 피하고 파일·기존 JSON text를 받는 formatter API는 제공하지 않는다. Node 파일시스템 정책 로드는 `preflight.ts`가 고정 `docs/architecture/work-output.json`에서 수행하며 실제 저장·잠금·외부 변경 검사·atomic publication은 기존 work/report/Native writer가 소유한다. 사건 저장 모듈 `record.ts`와 `.www` 메타데이터의 책임은 유지한다.

## 실행 버전과 릴리즈 경계

`scripts/release.ts`가 기준 커밋부터 first-parent 버전·저장소 소스 digest를 계산한다. `build.ts`는 공식 구조 확인 후 동일한 식별 객체를 main·renderer와 dist metadata에 주입한다. `src/platform/model/build-info.ts`는 주입 상수를 공유하고 Electron 제목과 renderer의 버전 표시가 이를 사용한다. 실행 중 작업 폴더의 Git 상태를 실행 바이너리의 버전으로 오인하지 않는다.

릴리즈 CLI는 깨끗한 소스의 검증 전후 식별과 번들 metadata를 대조하고, 번들만 격리해 Electron arm64 앱·zip·manifest·SHA256SUMS를 만든다. GitHub Actions는 main artifact 전달과 태그 Release 게시를 나눈다. BoxBox는 CI/개발 생성 경계에만 있으며 배포 runtime에는 넣지 않는다. 설치 전제·서명과 공증의 한계는 [릴리즈 안내](RELEASING.md)에 있다.

## 채팅 피드백과 원격 수정

Electron main은 직접 입력에 연결된 피드백 작업과 로컬 적용 승인을 앱 데이터에 보존한다. renderer는 고정 IPC로 상태·HTML 열기·후보 확인을 전달한다. 등록한 SSH 대상은 격리된 구현 및 검증 단계와 GitHub CI를 실행한다. 같은 후보의 report·manifest·ZIP만 로컬 앱 데이터로 복사한다. 검증된 쉘 업데이트는 기존 설치를 보관하고 대기 중인 실행이나 입력이 없는 때 수행한다.

### Code Map 건전성 v1

`scripts/health-history.ts`가 Git 객체와 첫 부모 기준 변경 목록을 읽고 파일 경로·객체 ID별 분석 결과를 재사용한다. 과거 코드를 실행하지 않는다. `scripts/architecture-health.ts`가 src와 test의 ts, tsx, mts 소스에서 선언 파일을 제외하고 TypeScript 구문 트리를 분석한다. 상대 경로의 정적 import와 재수출은 타입까지 포함한다. 외부 패키지, 동적 호출, IPC 실행 흐름은 집계 밖이다. 기존 지도 IPC는 WWW 창에서만 건전성 기록을 읽으며 개발 앱의 명시적 새로고침은 고정된 분석 명령 하나를 실행한다. 구조도 SQLite와 건전성 기록은 별도로 읽는다.

항목 점수는 배점 × 기준량 / (기준량 + 위험 합계)로 계산하고 소수점 둘째 자리까지 반올림한 뒤 합산한다. 기준량은 해당 항목의 점수가 절반이 되는 위험량이다. 임계값과 기준량은 이 프로젝트의 추적용 가정이다. 과거 74점은 정성 평가였으며 변환하거나 보정하지 않았다. 산식 또는 집계가 달라지면 버전을 바꾸고 과거 커밋도 같은 버전으로 다시 계산한다.

| 항목 | 배점 | 위험 합계 | 기준량 |
|---|---:|---|---:|
| 응집도 | 12 | 파일별로 참조하는 다른 기능 폴더 3개 초과분 | 30 |
| 결합도 | 15 | 파일별 직접 의존 대상 10개 초과분 | 100 |
| 변경 용이성 | 15 | 파일별 직접 참조자 6개 초과분 | 240 |
| 복잡도 | 10 | 파일별 최대 분기 수 15개 초과분. 블록 본문 함수와 바깥 영역의 if·조건식·case·반복·catch 집계 | 250 |
| 중복성 | 8 | 3문장 이상, 120자 이상인 완전히 같은 함수 블록의 중복 그룹 내 본문 수 | 30 |
| 경계 명확성 | 10 | 서로 다른 기능 폴더 사이의 비공개 파일 의존 수 | 8 |
| 상태 관리 | 10 | 파일별 useState·useReducer·useRef 호출 8개 초과분 | 50 |
| 테스트 용이성 | 8 | test에서 직접 참조하지 않는 제품 파일 수 | 160 |
| 장애 격리 | 7 | 정적 의존 순환에 속한 파일 수 | 8 |
| 확장성 | 5 | 파일별 export 선언 12개 초과분. 명시적 재수출은 이름별 집계 | 160 |

간접 검증과 실제 변경 비용은 별도로 검토한다. 파일을 쪼개거나 테스트에 무의미한 참조를 추가해 점수를 올리지 않는다. 변화가 있는 항목에서 이전과 현재의 상위 파일, 실제 변경 경로와 회귀 검사를 함께 확인한다.
