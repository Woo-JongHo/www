FAIL

독립 검토에서 등록 목록 소실, Hook 목록 경합, 활동 반응 누락과 중복 반응 결함을 확인했습니다.  
집중 회귀 76건과 소스 정책은 통과했지만, 전체 타입 검사는 의존성 누락으로 실패했습니다.  
실제 Native는 권한 오류로 시작하지 못했고, Electron GUI와 BoxBox도 현재 환경에서 확인하지 못했습니다.  
이번 판정은 사이드바 검토 결과이며 제품 전체 수용이나 작업 완료 판정이 아닙니다.

### 발견 사항

1. **높음 — 사건 2,000개 이후 등록 목록이 사라집니다.** [activity-sidebar.ts:67](https://github.com/Woo-JongHo/www/blob/9c0f5b2094c46250a6ccde6e87238d43735a5e4f/src/activity-sidebar.ts)\
   등록 목록도 제한된 사건 배열에서 다시 구성합니다. 합성 검사에서 등록 Skill이 있던 상태에 다른 사건 2,000개를 추가하자 목록이 비고 `skillsComplete`가 `false`가 됐습니다. 긴 대화에서는 실제로 등록된 미사용 항목이 화면에서 사라집니다. 최신 목록 snapshot을 사건 이력과 별도로 보존하고, 절단 후에도 유지되는지 검사해야 합니다.

2. **높음 — 늦게 도착한 작업공간 Hook 목록이 스레드 목록을 덮습니다.** [activity-sidebar.ts:90](https://github.com/Woo-JongHo/www/blob/9c0f5b2094c46250a6ccde6e87238d43735a5e4f/src/activity-sidebar.ts)\
   선택 스레드의 목록을 받은 뒤 `threadId: null`인 작업공간 목록이 도착하면 마지막 snapshot을 채택합니다. 합성 입력에서 `thread-specific` 행이 `workspace` 행으로 바뀌는 것을 확인했습니다. 실제 목록 요청은 비동기로 겹칠 수 있어 선택 환경의 Hook이 빠지거나 다른 목록이 표시될 수 있습니다. 선택 스레드 전용 응답의 우선순위와 요청 세대를 분리해야 합니다.

3. **중간 — 한 사건의 여러 Skill 읽기 중 마지막 행만 반응합니다.** [native-activity-view.tsx:56](https://github.com/Woo-JongHo/www/blob/9c0f5b2094c46250a6ccde6e87238d43735a5e4f/src/native-activity-view.tsx)\
   하나의 `commandActions`에 두 `SKILL.md` 읽기를 넣으면 투영은 같은 `seq`의 pulse 두 개를 생성하지만, UI의 `Map`이 하나만 남깁니다. 앞선 Skill의 읽기 표시가 누락됩니다. 사건 번호별 pulse를 배열로 처리하고 여러 행이 동시에 반응하는 사례를 추가해야 합니다.

4. **중간 — 이력 절단 뒤 같은 Hook 실행이 다시 반응합니다.** [activity-sidebar.ts:155](https://github.com/Woo-JongHo/www/blob/9c0f5b2094c46250a6ccde6e87238d43735a5e4f/src/activity-sidebar.ts)\
   run ID 중복 집합을 매번 최근 2,000개 사건에서만 만듭니다. 시작 사건이 범위 밖으로 밀린 뒤 같은 run ID의 시작을 다시 넣자 새 pulse가 생성됐습니다. 오래 지속된 세션에서 중복 수신을 새 호출로 오인할 수 있습니다. 실행 식별 상태를 이력 절단과 독립적으로 유지하거나, 중복 여부가 불확실한 범위를 명시적으로 처리해야 합니다.

5. **중간 — 빠른 연속 호출의 강조가 충분히 연장되지 않습니다.** [native-activity-view.tsx:65](https://github.com/Woo-JongHo/www/blob/9c0f5b2094c46250a6ccde6e87238d43735a5e4f/src/native-activity-view.tsx), [native-activity.css:2](https://github.com/Woo-JongHo/www/blob/9c0f5b2094c46250a6ccde6e87238d43735a5e4f/src/native-activity.css)\
   같은 행이 이미 `is-reacting`인 동안 새 활동이 오면 타이머만 연장되고 CSS 애니메이션은 다시 시작하지 않습니다. 특히 애니메이션 종료 약 720ms와 상태 제거 760ms 사이의 새 활동은 배경 강조 없이 지나갈 수 있습니다. 새 pulse에 맞춰 강조를 재시작하거나 시각적 강조 자체가 연장되도록 조정하고 GUI에서 확인해야 합니다.

6. **중간 — 잘못된 목록 응답을 완전한 빈 목록으로 표시할 수 있습니다.** [main.ts:140](https://github.com/Woo-JongHo/www/blob/9c0f5b2094c46250a6ccde6e87238d43735a5e4f/src/main.ts)
   일치하는 `cwd`가 없으면 첫 항목을 사용하고, `skills`·`hooks`·`errors` 배열이 없으면 빈 배열로 대체하면서 `complete: true`가 될 수 있습니다. 다른 작업공간의 목록 또는 불완전한 응답을 현재 전체 목록으로 오인할 수 있습니다. 필수 배열과 응답 범위를 검증하고 불일치 시 불완전 목록으로 표시해야 합니다.

### 검사 결과

**직접 통과:** 집중 테스트 76건, `npm run check:source`, `npm run check:workflow`, `git diff --check`. 읽기 전용 조건에 맞춰 세 진입점의 Bun 번들을 `write: false`로 실행했고 모두 성공했습니다. 독립 검토에서 현재 환경과 경계 사례를 확인하기 위해 과거 집중 검사와 타입 검사를 다시 실행했습니다.

**직접 실패:** `npm run typecheck`는 비어 있는 `@types/bun`, `@types/node` 때문에 `TS2688`로 실패했습니다. `codex app-server`는 초기화 전에 `Operation not permitted`로 종료됐습니다.

**미실행:** 정식 `npm run build`는 기존 `dist`를 삭제·재생성하므로 실행하지 않았습니다. Electron 실행 파일이 없어 실제 GUI 검사를 하지 못했습니다. BoxBox 로컬 설정과 검증된 런타임도 없어 후검사를 하지 못했습니다. 변경 파일에서 TODO, skip/only 및 명백한 미구현 표식을 검색한 결과는 없었지만, 이 검색만으로 모든 빈 구현을 증명할 수는 없습니다.

이 머신의 기존 생성 스키마에서는 `skills/list`, `hooks/list`와 관련 알림 및 응답 필드를 확인했습니다. 실제 app-server 응답과 등록 항목 매핑은 관측하지 못했습니다.

### 수용 기준별 범위

- **AC-1: 실패.** 합성 목록·관측 목록 투영은 일부 확인했으나 목록 소실, 응답 검증 및 Hook 목록 경합 결함이 있습니다. 실제 Native 목록은 미확인입니다.
- **AC-2: 부분 확인.** 이름 언급과 임의 명령 문자열의 오탐 방지, 구조화 읽기와 Hook 시작의 투영 테스트는 통과했습니다. 여러 읽기가 한 사건에 포함될 때 UI 반응 누락이 있습니다.
- **AC-3: 실패.** 단일 매핑, 짧은 이력의 중복·늦은 시작·다른 스레드 격리는 테스트로 확인했습니다. 이력 절단 이후 중복 억제는 실패했고 실제 GUI의 재진입·복원은 미확인입니다.
- **AC-4: 부분 확인.** 코드에 고정 순서, 연결 상태, 약 0.7초 스타일과 모션 축소 처리가 있습니다. 연속 활동의 강조 결함이 있으며 실제 화면의 식별성과 모션 축소는 미확인입니다.
- **AC-5: 미충족.** 집중 투영 회귀와 쓰기 없는 번들은 통과했으나 전체 타입 검사, 정식 빌드, Electron GUI, 실제 Native 표본과 BoxBox는 완료되지 않았습니다. 초안·승인·중단의 실제 GUI 보존도 확인하지 못했습니다.

요청된 검토 모델은 Terra이나, 이 실행에서 **실제 모델 메타데이터는 관측하지 못했습니다**. 공유 검토 core는 검증된 Opus 사용량 소진이 있을 때만 Terra를 대체 검토자로 수용하도록 구현돼 있어, 이번 사용자 지정 예외를 자동 수용할 수 없습니다. 기존 Opus 인증 실패 기록과 작업 레코드는 변경하지 않았습니다.
