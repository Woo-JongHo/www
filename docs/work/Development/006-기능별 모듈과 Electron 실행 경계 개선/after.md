# 의존성 및 탐색 실측 after

TS 143개 파일, 392개 간선, 순환 연결 성분 0개

JS 143개 파일, 246개 간선, 순환 연결 성분 0개

src+scripts+build TS 229개 파일, 592개 간선, 순환 연결 성분 0개

src+scripts+build JS 229개 파일, 419개 간선, 순환 연결 성분 0개

공식 구조 지도 전체 188개 파일, 605개 참조, 528개 고유 간선, 순환 연결 성분 0개

공식 구조 지도 type 간선 제외 188개 파일, 369개 참조, 360개 고유 간선, 순환 연결 성분 0개

Git 6b46f608349eeb2863b0fb634c8bd69907066e53 비병합 src 변경 262개 커밋, 현 경로 기준(이전 경로 추적 안 함).

|파일|줄|직접 참조 TS/JS|직접 소비 TS/JS|변경 커밋 수|동시 변경 TS 상위 3개|
|---|---:|---:|---:|---:|---|
|src/session/main/native-session.ts|1578|22/19|1/1|26|src/renderer.tsx 17, src/shared.ts 16, src/preload.ts 12|
|src/chat/model/projection.ts|268|5/5|12/6|20|src/renderer.tsx 19, src/shared.ts 14, src/main.ts 13|
|src/workspace/workspace-app.tsx|669|40/38|1/1|5|src/chat/transcript/transcript-view.tsx 2, src/chat/transcript/transcript.tsx 2, src/renderer.tsx 2|
|src/diagnostics/renderer-probe.tsx|170|5/4|1/1|1|src/chat-composer.tsx 1, src/chat/composer/composer-view.tsx 1, src/chat/composer/composer.tsx 1|
|src/activity/model/native-activity.ts|528|5/5|8/5|12|src/native-activity-view.tsx 10, src/renderer.tsx 8, src/main.ts 7|
|src/activity/model/activity-sidebar.ts|349|4/3|4/4|7|src/main.ts 6, src/native-activity-view.tsx 6, src/shared.ts 6|
|src/activity/model/agent-overview.ts|290|7/6|4/2|14|src/agent-overview-view.tsx 8, src/native-activity-view.tsx 6, src/native-session.ts 6|

시나리오별 예상 수정 대상은 고정한 동작의 구현 파일이며 실제 소요량은 측정하지 않았다. 탐색량 대용치로 해당 파일과 src/ 내부 직접 참조 TS 파일 합집합의 파일 수, @architecture 종류 및 줄 수를 집계한다. 외부 도구, 의존 라이브러리, 테스트, 문서, 간접 참조, CSS, JSON 제외.

|대상|예상 수정 경로|탐색 파일|구조 노드|줄|다른 시나리오와 수정 경로가 겹치는 수|
|---|---|---:|---:|---:|---:|
|대시보드 상세 요청 필터|src/dashboard/main/queries.ts, src/dashboard/main/dashboard.ts|8|4|1991|0|
|보고서 내보내기 허용 조건|src/reports/main/session.ts|6|5|1306|0|
|메시지 표시 형식|src/chat/renderer/chat-message.tsx|2|2|414|0|
|슬래시 명령 추가 및 자동완성|src/chat/commands/use-commands.ts, src/chat/composer/composer.tsx, src/chat/model/commands.ts|11|5|2334|0|
|작업 패널 상세 표시|src/work-panel/model/work-panel.ts, src/work-panel/renderer/work-panel-view.tsx|3|2|659|0|
|세션 재연결 실행|src/session/main/native-session.ts|23|12|6098|0|
