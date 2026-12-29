FAIL

최초 지적 6건 중 목록 유지, 다중 Skill 반응, 강조와 응답 형식 검사는 수정된 경로를 확인했습니다.  
하지만 대화 복원만으로 Hook 중복 방지 상태가 초기화되는 반례를 재현했고, 사건 처리 상태도 제한 없이 증가합니다.  
오래된 목록 요청은 **새 요청이 시작된 시점**부터 무효화되지 않는 경합이 남아 있습니다.  
직접 실행한 집중 회귀 90건과 타입·소스·워크플로 검사는 통과했습니다. GUI와 실제 Native는 이번에 재실행하지 않았습니다.

### 최초 지적별 판정

1. **2,000건 이후 목록 유지 — 해결 확인.** 등록 snapshot을 사건 이력과 별도로 보존합니다. 직접 실행한 회귀에서 절단 후에도 목록이 유지됐고, renderer가 이 상태를 실제 사이드바에 전달합니다. [activity-sidebar.ts](https://github.com/Woo-JongHo/www/blob/9c0f5b2094c46250a6ccde6e87238d43735a5e4f/src/activity-sidebar.ts#L393), [renderer.tsx](https://github.com/Woo-JongHo/www/blob/9c0f5b2094c46250a6ccde6e87238d43735a5e4f/src/renderer.tsx#L309)

2. **Hook 목록 우선순위·오래된 응답 — 부분 해결.** 선택된 thread 목록이 workspace 목록보다 우선하고, *이미 더 새로운 응답을 받은 뒤* 도착한 이전 응답은 거부합니다. 다만 새 요청이 시작됐지만 아직 응답하지 않은 동안에는 이전 요청의 응답이 수용됩니다. 아래 발견 사항을 참조하세요.

3. **한 사건의 여러 Skill 읽기 — 해결 확인.** 각 읽기가 별도 pulse로 유지되고 UI가 pulse들을 각각 처리합니다. 직접 집중 회귀가 통과했고, 저자의 Electron 합성 실행 기록에도 두 행 반응이 남아 있습니다. [native-activity-view.tsx](https://github.com/Woo-JongHo/www/blob/9c0f5b2094c46250a6ccde6e87238d43735a5e4f/src/native-activity-view.tsx#L58)

4. **Hook 중복·늦은 시작 및 수명주기 — 미해결.** 같은 연결에서 단순 이력 절단 후의 중복과 늦은 시작은 집중 회귀가 통과했습니다. 그러나 대화 복원이 실제 재연결처럼 중복 집합을 지우는 반례가 있습니다. 상태의 무한 증가도 확인했습니다.

5. **연속 강조와 모션 축소 — 수정 확인, GUI 재실행은 미실시.** 행의 애니메이션 이름을 교대로 바꾸고 760ms 타이머를 갱신합니다. 저자의 합성 Electron 기록은 730ms 재활동 뒤 강조와 모션 축소 시 애니메이션 제거를 보고합니다. 정적 최근 관측 스타일도 코드에 있습니다. [native-activity.css](https://github.com/Woo-JongHo/www/blob/9c0f5b2094c46250a6ccde6e87238d43735a5e4f/src/native-activity.css#L2)

6. **cwd·필수 배열·응답 형식 — 해결 확인.** 정확히 일치하는 cwd와 필수 배열·항목 형식을 검사하고, 오류·경고 또는 누락이 있으면 `complete: true`로 표시하지 않습니다. 반례 집중 테스트가 통과했습니다. [activity-sidebar.ts](https://github.com/Woo-JongHo/www/blob/9c0f5b2094c46250a6ccde6e87238d43735a5e4f/src/activity-sidebar.ts#L165)

### 발견 사항

- **중간 — 대화 복원이 같은 Hook 실행의 중복 방지를 해제합니다.** [main.ts](https://github.com/Woo-JongHo/www/blob/9c0f5b2094c46250a6ccde6e87238d43735a5e4f/src/main.ts#L265), [activity-sidebar.ts](https://github.com/Woo-JongHo/www/blob/9c0f5b2094c46250a6ccde6e87238d43735a5e4f/src/activity-sidebar.ts#L385)\
  대화를 열거나 새 대화를 만들 때 실제 연결이 유지돼도 합성 `transport/connected`를 만듭니다. 이를 처리하면 `hookRuns`가 비워집니다. 같은 thread의 run 시작·완료 → 합성 연결 사건 → 같은 run의 늦은 시작을 직접 입력하자 pulse가 `[2, 5]`로 두 번 생성됐습니다. 사용자는 이미 끝난 Hook을 새 실행으로 볼 수 있습니다. 실제 연결 세대와 화면 복원용 연결 표시를 분리하고, 같은 연결의 중복 상태를 보존해야 합니다.

- **중간 — 모든 사건의 처리 기록이 제한 없이 늘고 매 사건 복사됩니다.** [activity-sidebar.ts](https://github.com/Woo-JongHo/www/blob/9c0f5b2094c46250a6ccde6e87238d43735a5e4f/src/activity-sidebar.ts#L346), [renderer.tsx](https://github.com/Woo-JongHo/www/blob/9c0f5b2094c46250a6ccde6e87238d43735a5e4f/src/renderer.tsx#L307)\
  일반 사건 10,000개를 순차 입력하자 `processedSequences`가 10,000개로 증가했습니다. 이 집합은 연결 시에도 비워지지 않고 매 업데이트에서 복사됩니다. `seenReads`, `hookRuns`, 관측·UI 처리 집합에도 증가 경계가 없습니다. 긴 세션에서는 메모리와 처리 비용이 계속 늘어 화면 반응이 느려질 수 있습니다. 실제 연결·복원 수명과 사건 순서 보장을 이용해 불필요한 기록을 압축·정리하되, 이력 절단 뒤 중복 방지 기준은 유지해야 합니다.

- **중간 — 최신 요청이 대기 중일 때 이전 목록이 표시될 수 있습니다.** [main.ts](https://github.com/Woo-JongHo/www/blob/9c0f5b2094c46250a6ccde6e87238d43735a5e4f/src/main.ts#L172), [activity-sidebar.ts](https://github.com/Woo-JongHo/www/blob/9c0f5b2094c46250a6ccde6e87238d43735a5e4f/src/activity-sidebar.ts#L334)\
  요청 1을 보낸 뒤 요청 2를 시작하고, 요청 2의 응답 전에 요청 1이 도착하면 main은 이를 발행하고 reducer는 아직 받은 최신 응답이 없으므로 수용합니다. 요청 2가 오래 걸리거나 응답하지 않으면 사용자는 오래된 목록을 계속 볼 수 있습니다. 요청 시작 시 scope별 최신 세대를 소유하고, 발행 전 그 세대와 일치하는 응답만 받아야 합니다. 이 경합은 호출 경로와 상태 판정으로 확인했으며 Electron에서 지연 응답을 주입해 재실행하지는 않았습니다.

### 검증 범위

- **직접 통과:** 집중 회귀 90건, `npm run typecheck`, `npm run check:source`, `npm run check:workflow`, `git diff --check`, 파일을 쓰지 않는 세 진입점 번들. 변경 추적 파일과 대상 미추적 코드에서 TODO·skip·only 등 미완성 표식을 검색해 발견하지 못했습니다.
- **직접 실패:** 추가 대화 회귀를 포함한 실행은 95건 통과 후 1건이 임시 디렉터리 생성 `EPERM`으로 실패했습니다. 제품 동작 실패로 판정하지 않습니다.
- **기록 검토:** 저자의 실제 Electron+합성 Native 실행 원문과 probe는 통과를 보고합니다. 해당 검증 기록의 입력 파일 38개 digest는 현재 파일과 일치합니다. 저자의 실제 Native 목록·활동 기록은 Skill 36개, Hook 3개와 Skill 읽기 표본을 보고하지만, 보존된 목록 파일은 응답 전문이 아닌 요약입니다. 실제 Hook 알림은 0건입니다.
- **미실행:** 정식 빌드와 GUI·실제 Native·BoxBox. 정식 빌드는 `dist`를 재생성하고 GUI 하네스는 증거 및 프로필을 쓰므로 읽기 전용 조건에서 실행하지 않았습니다.

AC-1은 목록·형식은 확인했으나 요청 경합 때문에 부분 확인, AC-2는 합성·집중 범위에서 확인, **AC-3은 위 중복 반례로 실패**, AC-4는 코드와 저자 GUI 기록 범위에서 확인, AC-5는 직접 재실행 범위와 환경 제약을 남깁니다. 초안·승인·중단은 관련 집중 회귀와 코드 경로를 확인했지만 실제 GUI에서 독립 재확인하지 못했습니다.

현재 작업은 `verifying`입니다. 사용자 지정 Terra 검토 요청과 별개로 이 실행의 실제 모델 메타데이터는 관측하지 못했습니다. 기존 자동 검토 core의 모델 수용 제한과 위 제품 결함은 별개이며, 정책이나 기록을 변경하지 않았습니다. 이 판정은 게시 승인이나 모든 플랫폼의 완전 검증을 뜻하지 않습니다.
