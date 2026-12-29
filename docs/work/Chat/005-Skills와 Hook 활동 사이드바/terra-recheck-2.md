FAIL

이전 세 지적 중 동일 연결의 복원 처리와 요청 세대 검사는 코드 경로에서 보완됐습니다.  
상태 크기도 제한됐지만, 새 Hook 실행을 중복으로 오인해 반응하지 않는 반례를 직접 재현했습니다.  
또 실시간 사건과 snapshot의 처리 순서가 엇갈리면 snapshot의 목록이 누락됩니다.  
집중 회귀 100건과 타입·소스·워크플로 검사는 통과했으며, 현재 소스의 Electron GUI는 직접 재시도했으나 `SIGABRT`로 실행되지 않았습니다.

### 이전 지적 3건

1. **연결과 대화 복원 분리 — 해당 반례 해결.** 실제 연결 성공에서만 세대를 올리고, 새 대화·복원은 같은 세대의 `transport/status`를 사용합니다. 시작·완료 후 같은 세대 복원, 일반 사건 20,000건, 같은 run의 늦은 시작을 입력했을 때 pulse는 최초 `[2]`만 남았습니다. 다만 아래 snapshot 순서 경계는 별도로 남아 있습니다. [main.ts](https://github.com/Woo-JongHo/www/blob/9c0f5b2094c46250a6ccde6e87238d43735a5e4f/src/main.ts#L115), [activity-sidebar.ts](https://github.com/Woo-JongHo/www/blob/9c0f5b2094c46250a6ccde6e87238d43735a5e4f/src/activity-sidebar.ts#L448)

2. **무한 증가 — 크기는 해결, 새 활동 정확성은 미해결.** 일반 사건 20,000건은 약 21ms에 처리됐고 순번은 scalar 하나, dedupe 필터는 128KiB였습니다. 서로 다른 Hook 20,000건은 약 190ms에 처리됐으며 pulse는 최대 512개로 유지됐습니다. 그러나 이 중 새 실행 한 건이 필터 충돌로 누락됐습니다. 고유 활동마다 필터 128KiB를 복사한다는 비용도 남습니다. 이 수치는 해당 Bun 합성 실행의 측정값입니다.

3. **요청 시작 시 이전 응답 무효화 — 코드 경로에서 해결.** main이 cwd와 요청 범위별 최신 세대를 시작 시 저장하고, 성공과 실패 모두 발행 전에 검사합니다. thread 목록은 workspace 목록보다 우선합니다. 지연·실패 fixture는 준비돼 있으나 이번 Electron 실행이 실패해 실제 IPC 시나리오는 독립 재실행하지 못했습니다. [main.ts](https://github.com/Woo-JongHo/www/blob/9c0f5b2094c46250a6ccde6e87238d43735a5e4f/src/main.ts#L171)

### 추가 발견

- **중간 — 서로 다른 새 Hook 실행이 중복으로 오인돼 반응하지 않습니다.** [activity-sidebar.ts](https://github.com/Woo-JongHo/www/blob/9c0f5b2094c46250a6ccde6e87238d43735a5e4f/src/activity-sidebar.ts#L373)\
  동일 연결·thread에서 `run-0`부터 `run-19999`까지 서로 다른 동기 Hook 시작을 순서대로 넣고 투영을 확인했습니다. `run-19789`에서 새 pulse가 생성되지 않았고, 필터 삽입도 19,999건에 그쳤습니다. 사용자는 실제 새 활동을 놓칩니다. 새 명세는 충돌에 따른 누락을 인정하지만, 이번 검토는 사용자의 “새 활동마다 반응” 기준을 완화할 권한이 없습니다. 중복과 새 실행을 구별할 수 있는 상태 관리 방식을 사용하고, 장기 세션의 정확성·자원 경계를 함께 검증해야 합니다.

- **중간 — snapshot보다 나중 사건을 먼저 처리하면 snapshot이 버려집니다.** [renderer.tsx](https://github.com/Woo-JongHo/www/blob/9c0f5b2094c46250a6ccde6e87238d43735a5e4f/src/renderer.tsx#L340), [activity-sidebar.ts](https://github.com/Woo-JongHo/www/blob/9c0f5b2094c46250a6ccde6e87238d43735a5e4f/src/activity-sidebar.ts#L443)\
  `seq: 3` 실시간 사건을 먼저 처리한 뒤 연결 `seq: 1`과 완전한 Skills 목록 `seq: 2`가 든 snapshot을 전달하자 목록은 빈 상태이고 연결 세대는 `null`로 남았습니다. renderer는 실시간 구독과 snapshot 요청을 별도로 처리하고, 대화 전환 중에도 실시간 활동 상태를 먼저 갱신합니다. 두 전달이 이 순서로 엇갈리면 등록 목록 또는 연결 상태가 누락될 수 있습니다. **재현은 reducer 입력과 실제 호출 경로 대조 범위**이며, 이번에 Electron IPC 순서를 주입하지는 못했습니다. snapshot과 실시간 사건을 순서대로 병합한 뒤 watermark를 적용하는 경계가 필요합니다.

최초 6건 중 목록 snapshot 보존, 다중 Skill pulse, 엄격한 응답 검사, CSS 연속 강조와 모션 축소 처리는 관련 코드와 집중 회귀에서 퇴행을 발견하지 못했습니다. 다만 현재 소스의 실제 화면 반응과 최초 목록의 IPC 경합은 위 한계 때문에 GUI 통과로 판정하지 않습니다. 초안·승인·중단·대화 복원 관련 집중 테스트는 통과했습니다.

### 실행과 증거

- **직접 통과:** 집중 테스트 100건, `npm run typecheck`, `check:source`, `check:workflow`, `git diff --check`. 세 진입점의 쓰기 없는 번들은 성공했고 기존 `dist`의 각 번들과 일치했습니다. 변경 파일의 TODO·skip·only 등 명백한 미완성 표식은 발견하지 못했습니다.
- **직접 실패:** 일치 확인한 기존 번들과 임시 프로필로 Electron 합성 GUI를 실행했으나 `SIGABRT`, probe 결과 없음. 제품 결함으로 단정하지 않습니다.
- **저자 기록 대조:** 집중 검사·정식 빌드·전체 `npm run check` 통과 기록은 source `6fd60adb7e9e00f2f734411374d2b603f66cbbe080e5ccce59e8cbbb3e2f3ad1`에 연결돼 있으며, 기록된 파일 38개의 digest가 현재 파일과 일치합니다. 같은 소스의 저자 GUI와 실제 Native 시도는 각각 `SIGABRT`, SQLite 초기화 실패로 기록돼 있습니다. 실제 Native는 이번에 재실행하지 않았습니다.
- **미실행:** 정식 빌드 재실행, 실제 Native, BoxBox. 저자는 BoxBox 안전 거부를 미해결로 기록했습니다.

기준 digest는 `7103ab06faf91896f58778fdca459186c17070f990ed3da4bf41bef1db52a42d`입니다. 현재 workflow 상태의 source digest `799d27e352ac02f1c7a19a915c8f7767dd4c854c63c3d400b851ba2782700ad3`은 저자 검증 입력보다 문서 입력을 더 포함하므로 `6fd60adb…`와 범위가 다릅니다. AC-2는 새 활동 누락 반례가 있고, AC-1은 snapshot 경합 확인이 필요합니다. AC-4·5의 실제 GUI 근거도 현재 소스에서 미충족입니다.

요청된 모델은 Terra이나 실제 모델 메타데이터는 관측하지 못했습니다. 자동 core의 Opus 수용 조건은 제품 결함과 별개이며 정책·기록을 변경하지 않았습니다. 이 판정은 게시나 모든 플랫폼의 완전 검증을 뜻하지 않습니다.