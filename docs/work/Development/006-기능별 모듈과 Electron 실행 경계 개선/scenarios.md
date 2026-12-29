# 실행 환경과 호환성 확인

## 검증 환경

macOS, Node 22.22.3, Bun 1.4.0, Electron. 실제 Electron 창, IPC와 로컬 stdio 자식 프로세스를 사용했다. Codex 응답은 합성 데이터이며 프로필과 프로젝트는 검증 전용이다. 사용자의 기존 대화를 열어보거나 기존 앱 데이터를 이관하지 않았다. Windows와 실제 모델 계정, OS별 IME는 이번 시나리오의 범위 밖이다.

|실행|확인 내용|결과와 로컬 근거(.www/evidence 아래)|
|---|---|---|
|node scripts/verify-sessions.ts|두 프로세스의 탭·승인·대화 격리|통과 81항목, sessions-ui-bgnne5|
|node scripts/verify-dashboard-race.ts|늦은 응답과 실패 뒤 다른 작업 상세 보존|통과 29항목, dashboard-race-ef9phc|
|node scripts/verify-chat.ts --work-verification-only|선택에 연결된 증거와 이전 시도 구분|통과 45항목, chat-ui-yW1zUd|
|node scripts/verify-chat.ts --fixture-turn-summary|앱 재시작과 두 턴의 답변·실패 요약 복원|통과 20항목, chat-ui-wBgrXr|
|node scripts/verify-chat.ts --slash-only|메뉴·키보드·마우스 선택과 실제 stdio 인자|통과 71항목, chat-ui-ZUpycw|
|node scripts/verify-home.ts --project-navigation-only|프로젝트 이동과 이전 등록 형식|통과 34항목, home-multiple-ZGrcYO|
|node scripts/verify-reports.ts|리포트 IPC·격리 HTML·초안 보존·PDF, 신규 및 이전 표시 정책|통과, reports-v3GDml 및 report-meaning-lTFbTm|
|node scripts/verify-architecture.ts|구조 지도, 상태도, 전환·탐색과 작업 증거 연결|통과 106항목, architecture-RT3F9K|

처음 여섯 화면 검사는 프로젝트 등록 모듈을 .mts로 이전한 뒤의 빌드에서 실행했다. 이후 상태도 순수 규칙 참조에 .ts를 명시해 검증 전용 빌드도 확인했다. 보고서와 구조 지도는 후속 빌드에서 확인했다. npm run build -- --verification도 통과했다.

## 계약과 보존

- 6b46f60의 세션 파일과 변경 후 main 하위 구현에서 리터럴 handle 등록명을 추출해 정렬했다. 이전과 이후 모두 37개이며 누락과 추가가 없다. 이 비교만으로 인수 호환성을 단정하지 않고 시나리오와 세션 회귀 검사로 보완했다.
- 경로와 모듈 공개 표지만 정규화해 비교한 shared, preload, rpc, projects, project-catalog, work-panel-binding, activity-ledger의 본문은 이전과 같다. DB 스키마 변경과 사용자 파일 쓰기를 도입하지 않았다.
- 기존 INDEX 추가 행을 전부 보존하고 Native 030~035와 .boxbox/config.json을 변경 전 SHA와 대조했다. 이전 Chat/005 검토의 19개 코드 링크는 해당 문서의 당시 Git 커밋에 고정했다.
- 초기 전체 검사와 일부 집중 검사가 동시에 실행돼 시간 초과가 발생했다. 이 과정의 전체 검사 결과는 기준선에서 제외했다. 별도 로컬 사본에 기준 커밋을 고정해 전체 검사를 다시 수행했다. 시간 제한과 판정 조건은 변경하지 않았다.

## 탭 종료 순서 회귀

첫 독립 검토에서 종료 코드가 설정된 시점과 파이프가 닫힌 시점이 다를 수 있다는 지적을 받았다. session-boundaries 검사에서 손자 프로세스가 stdout을 상속하는 실제 자식을 사용했다. 수정 전에는 drain → close 순서로 실패했다. 수정 후에는 종료 코드를 확인하더라도 이미 추적 중인 프로세스의 close까지 기다린다. 종료한 프로세스에 추가 종료 신호를 보내지 않는다.

수정 후 두 번째 전체 검사 빌드로 verify-sessions를 다시 실행했다. 두 자식, 탭, 대화와 승인 격리 등 81개 항목이 통과했다. 로컬 증거는 sessions-ui-avseks다.

## JSON 경계와 검증 입력

두 번째 검토에서 일반 JSON 파일이 생성물로 잘못 분류되는 것을 확인했다. 임시 화면에서 package.json을 가져오는 회귀 검사가 먼저 실패했다. 수정 후에는 shared의 지도 타입과 상태도 모델의 지정 자료를 각각 구분한다. 임의 화면에서 같은 상태도 자료를 읽는 경우도 차단한다. 모듈 경계 검사 6건이 통과했다.

이전 두 전체 검사와 검토는 지문을 계산하는 경로 목록이 달랐다. work.ts는 검토 시 필수 문서를 포함한다. 세 번째 전체 검사는 기존 입력에 PRODUCT, WORKFLOW와 기능 안내·대화 명세의 명시 경로를 더해 양쪽을 일치시킨다. 이전 기록은 경과를 설명하는 데만 사용한다.

## 변경 실험

[여섯 사례 추정](comparison.md) 중 명령 등록 한 건은 별도 사본 두 개에 구현했다. 6b46f60과 개선 후 코드에서 테마를 여는 인자 없는 명령 /tint를 추가했다. 제품에는 적용하지 않았다.

|항목|이전|이후|
|---|---|---|
|직접 편집한 제품 파일|chat-state.ts, chat/composer/composer.tsx, chat/commands/use-commands.ts|chat/model/commands.ts, chat/commands/use-commands.ts|
|파일 수 실측|3|2|
|루트 strict 검사|통과|통과|
|파싱·제안식 5개 검사|통과|통과|

기존 명령 /theme는 유지하고 /tint는 인자를 거부하도록 했다. 동일한 테마 처리 분기로 연결하고 이전에는 명령 반환 타입과 파서, 입력창의 목록을, 이후에는 명령 목록을 갱신했다. 각 사본의 실제 파서와 입력창에서 추출한 제안식을 실행해 새 명령 인식, 인자 거부, /ti의 자동완성, 턴 중 숨김, 기존 명령 유지까지 확인했다. 첫 사본에 빠졌던 docs/architecture 상태도를 포함해 양쪽에서 tsc --noEmit을 다시 실행했다. 새 명령의 실제 창 조작과 별도 RPC 추가는 측정하지 않았다.

## 작업 패널의 재조회와 도구 경계

세 번째 검토의 재현에는 실제 createWorkPanelSession과 세션 채널을 사용했다. 원문을 읽는 도중 같은 작업의 갱신을 실패시켰다. 처음에는 이전 원문이 반환됐다. 수정한 뒤에는 진행 중인 요청을 거부하고, 실패 상태가 유지되는 동안 새 요청이 저장소 읽기에 도달하지 않는 것도 확인했다. 작업판·세션·화면 15건을 통과했다. 네 번째 빌드에서 세션 탭 81개(sessions-ui-b8N8hC)와 작업 검증 원문 45개(chat-ui-AHpwde)를 다시 확인했다.

네 번째 검토에서는 절대 경로가 외부 패키지로 분류되는 사례가 나왔다. 실제 파일 경로로 먼저 실패를 재현했다. 현재는 상대 경로와 패키지·내장 모듈을 구분하고 절대 경로, 파일 URL, 별칭과 상위 경로를 포함하는 잘못된 패키지 이름을 거부한다. 배포 도구가 비공개 파일을 참조하면 실패하고 공개 표지가 있을 때만 통과함을 확인했다. 모듈 경계 8건과 저장소 구조 검사가 통과했다.

## 같은 작업으로 복귀한 경우

다섯 번째 검토에서는 조회 중 패널이 실패한 뒤 다시 같은 작업으로 돌아오면 처음과 마지막 값이 같은 경우를 확인했다. 회귀 테스트는 작업을 읽는 동안 실패, 다른 작업 선택, 초기화를 각각 발생시키고 원래 객체를 다시 게시한다. 수정 전에는 이전 원문이 반환됐다. 패널의 대화·작업·상태가 바뀌거나 초기화되면 연결 세대를 변경해 이전 요청만 폐기한다. 이후 요청과 같은 연결의 정상 갱신은 허용한다.
