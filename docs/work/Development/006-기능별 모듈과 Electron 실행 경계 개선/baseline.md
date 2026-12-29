# 의존성 및 탐색 실측 baseline

TS 113개 파일, 302개 간선, 순환 연결 성분 0개

JS 113개 파일, 195개 간선, 순환 연결 성분 0개

src+scripts+build TS 194개 파일, 495개 간선, 순환 연결 성분 3개
- scripts/woo-harness/review.ts, scripts/woo-harness/state.ts
- scripts/workflow/artifacts.ts, scripts/workflow/consistency.ts, scripts/workflow/decomposition.ts, scripts/workflow/documentation.ts, scripts/workflow/evidence.ts, scripts/workflow/preflight.ts, scripts/workflow/record.ts, scripts/workflow/types.ts
- scripts/workflow/report-view.ts, scripts/workflow/reports.ts, scripts/workflow/work-json.ts

src+scripts+build JS 194개 파일, 364개 간선, 순환 연결 성분 0개

공식 구조 지도 전체 153개 파일, 495개 참조, 432개 고유 간선, 순환 연결 성분 2개
- scripts/workflow/artifacts.ts, scripts/workflow/consistency.ts, scripts/workflow/decomposition.ts, scripts/workflow/documentation.ts, scripts/workflow/evidence.ts, scripts/workflow/preflight.ts, scripts/workflow/record.ts, scripts/workflow/types.ts
- scripts/workflow/report-view.ts, scripts/workflow/reports.ts, scripts/workflow/work-json.ts

공식 구조 지도 type 간선 제외 153개 파일, 309개 참조, 306개 고유 간선, 순환 연결 성분 0개

Git 6b46f608349eeb2863b0fb634c8bd69907066e53 비병합 src 변경 262개 커밋, 현 경로 기준(이전 경로 추적 안 함).

|파일|줄|직접 참조 TS/JS|직접 소비 TS/JS|변경 커밋 수|동시 변경 TS 상위 3개|
|---|---:|---:|---:|---:|---|
|src/native-session.ts|1828|22/19|1/1|26|src/renderer.tsx 17, src/shared.ts 16, src/preload.ts 12|
|src/projection.ts|934|2/2|10/6|20|src/renderer.tsx 19, src/shared.ts 14, src/main.ts 13|
|src/workspace/workspace-app.tsx|909|40/38|1/1|5|src/chat/transcript/transcript-view.tsx 2, src/chat/transcript/transcript.tsx 2, src/renderer.tsx 2|
|src/renderer-probe.tsx|852|3/2|1/1|1|src/chat-composer.tsx 1, src/chat/composer/composer-view.tsx 1, src/chat/composer/composer.tsx 1|
|src/native-activity.ts|833|2/2|5/4|12|src/native-activity-view.tsx 10, src/renderer.tsx 8, src/main.ts 7|
|src/activity-sidebar.ts|770|1/0|4/4|7|src/main.ts 6, src/native-activity-view.tsx 6, src/shared.ts 6|
|src/agent-overview.ts|747|3/3|4/2|14|src/agent-overview-view.tsx 8, src/native-activity-view.tsx 6, src/native-session.ts 6|

시나리오별 예상 수정 대상은 고정한 동작의 구현 파일이며 실제 소요량은 측정하지 않았다. 탐색량 대용치로 해당 파일과 src/ 내부 직접 참조 TS 파일 합집합의 파일 수, @architecture 종류 및 줄 수를 집계한다. 외부 도구, 의존 라이브러리, 테스트, 문서, 간접 참조, CSS, JSON 제외.

|대상|예상 수정 경로|탐색 파일|구조 노드|줄|다른 시나리오와 수정 경로가 겹치는 수|
|---|---|---:|---:|---:|---:|
|대시보드 상세 요청 필터|src/native-session.ts, src/dashboard.ts|26|17|8544|2|
|보고서 내보내기 허용 조건|src/native-session.ts|23|16|7947|2|
|메시지 표시 형식|src/chat-message.tsx|2|2|428|0|
|슬래시 명령 추가 및 자동완성|src/chat-state.ts, src/chat/commands/use-commands.ts, src/chat/composer/composer.tsx|11|5|3065|0|
|작업 패널 상세 표시|src/work-panel.ts, src/work-panel-view.tsx|3|2|656|0|
|세션 재연결 실행|src/native-session.ts|23|16|7947|2|
