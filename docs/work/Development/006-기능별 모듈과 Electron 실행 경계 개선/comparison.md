# 변경 비용과 의존성 비교

[변경 전](baseline.md)과 [변경 후](after.md)는 같은 기준 커밋 6b46f60의 이력을 사용한다. 본문은 시간 측정이나 실제 개발자 수를 뜻하지 않는다. 파일 이동표는 [경로 대조표](paths.md)에 있다.

## 디렉터리와 실행 흐름

```text
이전 src/   루트 파일 88개 + chat/, workspace/, fonts/
이후 src/   main.ts, preload.ts, renderer.tsx, shared.ts, index.html
            node-map-cli.ts, www-map-cli.ts, architecture.generated.json
            session/ codex/ bridge/ projects/ platform/
            chat/ workspace/ activity/ diagnostics/
            dashboard/ operations/ work-panel/ reports/
            node-map/ ecosystem/ feedback/ fonts/
            기능별 main/ model/ renderer/ 중 필요한 위치만 생성
```

이전에는 main → 탭 세션 → 대시보드·보고서·검증 원문·개발 선언을 모두 세션 본체가 처리했다. [변경 전 다이어그램과 판단 근거](design.md)를 참조한다.

```mermaid
flowchart LR
  W[탭 화면] --> P[preload 허용 목록]
  P --> M[Electron main]
  M --> S[세션 선택과 전환]
  S --> C[프로세스와 RPC]
  S --> A[활동 카탈로그 세대]
  S --> R[보고서 수집과 조회]
  S --> D[프로젝트 조회]
  S --> V[작업판 검증 원문]
  V --> D
  S --> T[개발 도구 선언]
  T --> D
  C --> N[Codex app-server]
  W --> H[대화 투영과 입력]
  H --> B[활동 관측 모델]
```

화살표는 호출·의존 방향이다. 응답과 사건은 탭·선택·턴을 대조해 원래 소비자에게 귀속한다. 영속화 형식과 채널명은 유지했다. 카탈로그는 요청 세대를, 작업판은 현재 작업과 조회 타이머를, 보고서는 수집기와 조회 위치를 직접 소유한다.

## 측정 방법과 한계

- 기준 소스는 git 6b46f60이다. src와 scripts 아래 TypeScript 및 build.ts에서 지역 import, export, 동적 import, import type과 require의 해석 가능한 대상을 모아 파일 쌍을 중복 제거했다. 타입까지 포함한 그래프와 TypeScript 변환 후 남은 참조를 따로 계산했다. 공식 지도는 구조 추적 대상만 포함하므로 scripts 전체를 집계한 수치와 다르다.
- 여섯 과제의 변경 지점은 추정이다. 해당 파일과 그 파일이 직접 참조하는 src 파일의 합집합 크기·구조 ID 종류·소스 줄 수는 실측이다. 줄 수는 읽을 가능성이 있는 범위의 대용치다. 실제 토큰·소요 시간·생산성 향상률은 측정하지 않았다. 테스트·도구·문서와 간접 참조는 제외했다. 충돌은 여섯 예상 수정 집합 중 같은 파일을 건드릴 다른 시나리오 수다.
- [세부 실측](after.md)의 명령 행은 과거와 같은 검색식으로 자동완성 소비자까지 포함한다. 지금은 목록과 인자 허용 정책이 model/commands.ts에 있으므로 일반 명령 등록에서 composer.tsx는 읽기 대상으로 두고 수정 예상은 두 곳이다. 메시지 형식과 패널 표시 변경의 탐색 비용은 사실상 유지됐다.
- 제품 내부 타입 포함 간선은 302 → 392개로 증가했다. 모듈을 나누면서 생긴 내부 참조도 집계한다. 전체 파일 그래프의 순환 성분은 3 → 0개이며 제품의 실행 순환은 전후 0개다. dashboard와 reports 조회 변경은 세션 전체에서 분리됐다. 재연결은 여전히 세션 본체와 복원·승인 상태를 함께 이해해야 한다.

|변경 사례|탐색 파일|예상 수정 파일|구조 ID|탐색 줄|다른 과제와 충돌|관련 없는 의존의 변화와 집중 검사|
|---|---:|---:|---:|---:|---:|---|
|대시보드 상세 필터 추가|26→8|2→2|17→4|8544→1991|2→0|보고서·턴 처리 제외. dashboard, session-boundaries|
|보고서 내보내기 조건 변경|23→6|1→1|16→5|7947→1306|2→0|프로젝트 조회·명령 제외. report-service, session-boundaries|
|메시지 표시 변경|2→2|1→1|2→2|428→414|0→0|기존 독립 유지. projection, projection-boundaries와 Electron 대화 복원|
|명령 등록과 자동완성|11→11|3→2|5→5|3065→2334|0→0|workspace 훅 구현에 대한 타입 역참조 제거. command-catalog, chat-commands|
|작업 패널 상세 표시|3→3|2→2|2→2|656→659|0→0|기존 읽기 경계 유지. work-panel, workspace-verification|
|세션 재연결 변경|23→23|1→1|16→12|7947→6098|2→0|보고서 내부·활동 조회 정책 제외. native-session, native-lifecycle, rpc|

검사는 test/ 아래의 같은 이름 .test.ts로 실행한다. 추가 시나리오가 새 IPC 채널, 저장 스키마, 대화 상태 변경까지 요구하면 공유 계약과 기존 소비자도 변경 범위에 포함해야 한다. [명령 추가 실험](scenarios.md)에서는 테마 명령을 하나 추가해 제품 파일 수정 3개와 2개를 확인했다. 다른 기능의 예상 수정 수와 충돌은 실측하지 않았다.
