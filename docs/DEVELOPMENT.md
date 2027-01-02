# WWW 개발

제품의 목적·범위는 [제품 기준](PRODUCT.md), 모듈 책임·데이터 흐름은 [아키텍처](ARCHITECTURE.md), 의도된 Chat 동작은 [현행 기능 명세](specs/chat.md)에서 읽는다. 이 문서는 개발 환경·실행·검사 방법과 기술 선택의 근거를 다룬다. 일반 개발 요청과 작업 재개는 [WWW 개발 역할](../agents/www/AGENT.md), 기록·권한·완료 규칙은 [공통 계약](skills/WORKFLOW.md)을 따른다.

작업 문서는 `docs/work/<영역>/<최소 3자리 번호>-<작업명>/`에 두며 UUID는 폴더명이 아니라 `work.json`의 기계 식별자다. 기존 작업은 UUID로 스캔해 실제 경로를 찾고, 사람이 보는 목록은 [작업 목차](work/INDEX.md)에서 확인한다. 세부 생성·충돌 규칙은 [공통 작업 기록 계약](skills/WORKFLOW.md)을 따른다.

## 범위와 초기 흐름

이 저장소는 기존 WWW 기능을 계승하지 않고 빈 저장소에서 시작한 Electron 데스크톱 앱이다. 현재 범위는 3열 React 화면에서 로컬 `codex app-server`의 대화·공개 설명·실행 박스·승인·중단·결과를 관찰하고 통제하는 것이다. 레이아웃은 [runkids/skillshare의 herdr/skillshare](https://github.com/runkids/skillshare/tree/main/herdr/skillshare)를 디자인 참고 자료로만 사용했고 코드는 가져오지 않았다.

첫 탭은 View Page에서 프로젝트를 선택하고, 추가 Codex 대화 탭은 현재 탭의 프로젝트에서 시작한다. 각 탭은 자체 Native 연결로 동시에 실행할 수 있으며 해당 탭이 idle일 때 최근·즐겨찾기 프로젝트로 전환할 수 있다. 다른 탭으로의 이동은 실행 중에도 가능하다. 세션별로 `initialize`/`initialized`, `thread/start`, `turn/start`, `turn/interrupt`를 수행하고 알림을 해당 화면에 투영한다. 명령 실행과 파일 변경을 표시하며, 지원하는 명령/파일 승인 요청에는 원래 JSON-RPC ID(문자열 또는 숫자)와 세션별 승인 token을 보존해 응답한다. 그 외 구조화 요청은 임의 결정을 만들지 않고 지원하지 않는 요청으로 표시한다. 계정 로그인이나 자격 증명 저장·전달은 다루지 않는다.

## 기술 결정: Electron과 TypeScript

2026-11-12 사용자 결정으로 WWW의 정식 데스크톱 기반을 **Electron + TypeScript**로 확정했다. Tauri/Rust는 제품 개발 대안으로 계속 추진하지 않으며 기존 비교 스파이크와 측정 기록은 선택 과정의 이력으로 보존한다.

- WWW는 유지자가 직접 사용하는 개인용 앱이다. 불특정 사용자를 위한 범용성을 먼저 최적화하기보다 현재 사용 목적과 직접 유지보수할 수 있는 구성을 우선한다.
- 현재 요구와 개인 사용 흐름에서는 Rust를 선택해야 할 뚜렷한 이유가 없으며, 체감 속도 차이도 언어·프레임워크 전환과 추가 유지비용을 정당화할 만큼 크지 않다고 판단했다.
- 유지자는 Rust에 대한 이해도가 낮고 TypeScript에 익숙하다. Rust를 추가하면 언어·도구체인·프로세스 연동을 이해하고 수정하는 유지비용이 늘어날 수 있으므로 익숙한 TypeScript 중심 구성을 택한다.
- 비슷한 계열의 실사용 데스크톱 앱인 VS Code의 Electron·TypeScript 중심 구조를 참고한다. [VS Code 공식 코드 구조](https://github.com/microsoft/vscode/wiki/Source-Code-Organization)는 core가 TypeScript로 구현되고 데스크톱 workbench가 Electron을 사용하며 main·browser·Node 실행 환경을 분리한다고 설명한다. WWW도 화면과 권한 있는 프로세스, 외부 실행 프로세스의 경계를 명확히 유지하는 방향을 따른다.

이 결정은 이 프로젝트와 유지자의 비용·친숙도에 대한 판단이지 Rust와 TypeScript의 일반 성능이 같거나 Electron이 모든 용도에서 더 빠르다는 주장이 아니다. 아래 비교의 번들 크기·readiness 수치와 측정 한계는 그대로 유효하다. VS Code를 참고한다는 것도 WWW가 VS Code의 전체 계층·Monaco·확장 호스트를 도입하거나 같은 UI 프레임워크를 사용한다는 뜻은 아니다.

## 실행과 구성

요구 사항은 Node.js/npm, Bun, Electron 실행 환경, PATH의 `codex` CLI다.

```sh
npm run setup
npm run check
npm start
```

macOS에서 실행 경로에 있는 `~/.local/bin/www`에 아래 두 줄을 저장하고 `chmod +x ~/.local/bin/www`를 실행하면 어느 폴더에서든 `www`로 개발 앱을 열 수 있다. 경로는 자신의 저장소 루트로 바꾼다.

```sh
#!/bin/sh
exec npm --prefix "/path/to/01_www" start -- "$@"
```

실행할 때마다 현재 소스를 빌드한다. 이미 실행 중이면 기존 창을 앞으로 가져온다. 새 코드를 실행하려면 앱을 종료한 뒤 다시 연다.

`WWW_CODEX_BIN`은 실행 파일 경로만 바꾼다. 사용자 입력으로 임의 spawn 옵션이나 환경을 받지 않는다.

macOS에서 Electron이 채팅과 자동 보고서의 Native 프로세스를 실행할 때는 기존 PATH 뒤에 `~/.local/bin`, `/opt/homebrew/bin`, `/usr/local/bin`을 보완한다. 데스크톱 기동 환경에서도 이 경로에 설치된 Codex CLI와 실행에 필요한 Node를 찾을 수 있다.

## 검증 앱 캐시와 증거 아카이브

채팅·홈 검증은 Electron 종료를 확인한 뒤 해당 실행의 격리 프로필에서 Chromium 캐시만 정리한다. 검증 중 재시작에는 같은 프로필을 쓰며, 설정·원장·스크린샷·실패 기록·하네스 영수증은 보존한다.

저장소 루트의 `node scripts/evidence-retention.ts plan`은 검사 종류·범위·검사 목록이 같은 후속 성공 실행이 있는 채팅·홈 증거의 이동 후보, 후속 실행 이름, 원본 바이트 수를 보여준다. 경과 일수는 조건에 쓰지 않는다. 최신본, 실패나 부분 실행, 작업 문서·하네스 영수증이 참조하는 실행과 영수증·요약은 현 위치에 둔다. 후보는 해당 저장소의 작업 문서와 실행 기록을 기준으로 계산한다.

이동을 실행하려면 [rclone Google Drive 원격](https://rclone.org/drive/)을 설정하고 `WWW_EVIDENCE_DRIVE`에 `drive:WWW/evidence-archive`처럼 전용 원격 폴더를 지정한다. `node scripts/evidence-retention.ts move <후보의 상대 경로>`는 원본을 해시 주소로 복사하고 원격에서 다시 읽은 SHA-256과 크기를 확인한다. 이동 영수증을 `.www/evidence/archive-index`에 기록한 뒤에만 로컬 파일을 제거한다. 같은 내용은 한 주소에 보관한다. `node scripts/evidence-retention.ts restore <원래 상대 경로>`는 이동 영수증으로 원본을 검증해 복원한다. 이미 존재하는 파일에는 덮어쓰지 않는다.

실제 Drive 왕복을 확인할 때는 접근이 승인된 테스트 전용 원격 폴더와 격리 작업 디렉터리의 합성 파일을 사용한다. 동일한 범위·검사 목록으로 통과한 실행 디렉터리 두 개를 준비한 뒤 `plan`에서 이전 파일만 후보인지 확인한다. `move` 후 원격 바이트의 SHA-256과 크기, 영수증, 로컬 파일이 이동된 상태를 확인한다. `restore` 후 같은 상대 경로의 SHA-256이 이동 전과 일치하는지 대조한다. 사용한 백엔드 종류와 rclone 버전을 결과에 기록한다.

2026-11-29에 `main`의 `2188e93`에서 rclone 1.76.0의 로컬 백엔드로 합성 파일을 이동·복원했다. 30바이트 파일의 왕복 해시가 일치했고, Home Electron의 빈 보드와 640px 다중 프로젝트 상세 검사도 통과했다. 이 환경에는 Google Drive 원격 설정이 없어 Drive 업로드·다운로드는 확인하지 못했다. [아카이브 이슈 #71](https://github.com/Woo-JongHo/www/issues/71)

## TypeScript 작성 및 하네스

구현과 검증에서 [기능별 변경 안내](architecture/modules.md)의 소유 기능·실행 환경·집중 검사를 확인한다. 새 기능과 경로 이동은 공개 선언·순환·자동화 소비처를 확인하고 `npm run check:architecture`로 생성 지도와 비교한다. 파일 이동 시 피드백 프리셋, 검증 입력과 지문, CSS 복사 원본, Tauri 비교 도구도 대조한다. 번들 출력명과 외부 진입점은 유지한다.

WWW가 소유하는 새 실행 코드·테스트·개발 도구는 TypeScript(`.ts`, `.tsx`, 명시적 ESM 확장자가 필요할 때 `.mts`)로 작성하고 실제 strict 타입 검사 대상에 포함한다. 새 `.js`·`.jsx`·`.mjs`·`.cjs`는 허용하지 않는다. 기존 JavaScript는 `source-policy.json`의 정확한 경로와 SHA로 현재 내용을 동결한다. 그 파일을 수정해야 하면 호출부·테스트와 함께 TypeScript로 이관하며, baseline 자동 갱신이나 새 JavaScript 허용으로 검사를 통과시키지 않는다. 하네스는 저작 전 동결 목록을 보관하고, `source-policy.json`을 쓰기 계획에 선언했더라도 허용 항목 추가·해시 갱신은 거부한다. 예외 제거는 선언된 파일 삭제 또는 과거 TS 실험의 실제 검사 편입에만 허용한다. 직접 관리하던 JavaScript 소스·테스트·fixture·비교 도구는 TypeScript로 이관했고 현재 legacyJavaScript 허용 목록은 비어 있다. 외부 vendor와 빌드 생성물은 이관 대상이 아니다.

소스 정책은 Git에 보이는 추적·미추적 파일을 함께 검사하고 Git이 무시하는 생성물과 `skill-library/`의 vendor 자료는 제외한다. 현행 앱·Node 소스는 실제 `strict: true`, `noEmit: true` 프로젝트의 파일 목록에 포함돼야 한다. 과거 비교 실험인 `spikes/tauri/src/bridge.ts`만 `source-policy.json`의 `archivedTypeScript`에 정확한 경로와 SHA로 동결한다. 현행 `WwwApi`의 개발·보고서 메서드를 구현하지 않은 당시 실험을 그대로 보존하는 예외이며 디렉터리 전체 제외가 아니다. 이 파일을 수정하려면 실제 타입 검사 프로젝트에 편입하고 예외를 제거한다. 새 `spikes/**/*.ts`를 포함해 새 파일이 타입 검사 `include` 밖에 있으면 실패한다. 경계 입력은 `unknown`에서 좁히고 타입 assertion으로 검사를 우회하지 않는다. 실제 `@ts-nocheck`, `@ts-ignore` 지시문과 `noCheck`, strict 하위 옵션의 명시적 해제는 허용하지 않으며 정당한 타입 negative test의 설명 있는 `@ts-expect-error`만 허용한다.

루트 `Bundler` 프로젝트는 `src`·`test`·`build.ts`·`spikes/tauri/build.ts`를, 도구용 `NodeNext` 프로젝트는 `scripts/`와 `spikes/tauri/scripts/`를 실제 strict 타입 검사한다. `allowJs`·`checkJs` 예외는 제거했고 새 JavaScript는 소스 정책이 거부한다. 기존 `.d.mts`의 독립 선언은 해당 `.ts` 구현에 흡수해 구현과 타입 정의를 함께 검사한다. 개발 도구의 모듈 경계는 `scripts/package.json`의 `type: "module"`과 `tsconfig.tools.json`의 `NodeNext`, `allowImportingTsExtensions`, `erasableSyntaxOnly` 설정이 소유한다. `scripts/*.ts`는 Node로 직접 실행하고 Bun은 기존 테스트·빌드 역할을 유지한다. 이 방식에 `.mjs` 확장자는 필요하지 않다. 실행 전 Node 버전을 확인하며 이 작업에서 확인한 런타임은 Node 22.22.3이다.

- `npm run check:source`는 `node scripts/source-policy.ts`로 소스 정책을 검사한다.
- `npm run typecheck`는 기존 타입 검사와 도구 프로젝트 검사를 함께 실행한다.
- `npm run check`는 소스 정책·타입 검사와 기존 테스트·빌드를 함께 실행한다.
- macOS에서 격리 시험의 `npm exec --offline`이 `ENOTCACHED`로 끝나면 먼저 `npm config get prefix`와 `command -v node`를 대조한다. 상속된 `npm_config_prefix`가 저장소를 가리키고 기본 설치 경로에서 Node가 확인되면 `env -u npm_config_prefix bun test test/woo-harness.test.ts -t '고정 사례 검사는 별도'`로 재현한 뒤 같은 환경에서 전체 검사를 실행한다. 전역 설정이나 오프라인 조건을 바꾸지 않는다.
- `npm test`는 `scripts/test.ts`로 테스트를 찾는다. `.mjs`에서 이관한 Node 전용 테스트 목록은 실제 `node --test`로, 기존 TS 테스트와 새 테스트는 Bun으로 실행한다. Node 전용 테스트를 추가하거나 이름을 바꾸면 같은 실행기의 목록도 갱신한다. 목록에 지정한 테스트 파일이 없으면 조용히 생략하지 않고 실패한다.
- 구현 실행의 공식 진입점은 `npm run workflow -- '<JSON>'` 또는 `node scripts/workflow.ts '<JSON>'`다. 기존 `scripts/workflow/run.ts`는 내부 실행부로 남는다.

typed 진입점은 `build` 또는 `writes`·`deletePaths` 계획이 있는 authoring 실행에서 사전·사후 검사를 수행한다. 코드 수정이 필요한 build는 변경 계획이 필수이며 새 TypeScript는 `writes`, 삭제할 기존 JavaScript·TypeScript는 `deletePaths: string[]`에 선언한다. 내부 legacy 권한 검증에는 두 목록의 합집합을 전달한다. `writes`의 JavaScript 대상과 안전하지 않은 경로는 실행 전에 거부한다. 사후에는 삭제 대상이 실제 없어졌는지와 선언하지 않은 TS·기존 JS·소스 정책·명시 프로젝트 설정 변경도 확인한다. 기존 JavaScript를 수정한 채 남기면 소스 정책 실패다.

managed TypeScript 변경으로 구조 생성물이 달라지는 단위는 `src/architecture.generated.json`도 승인 경로와 `writes`에 포함한다. 이 경우 하네스는 호스트 종료 후 신뢰한 공식 생성기로 갱신하고 구조 사후 검사를 실행한다. 검사 대상 저장소의 임의 생성기를 실행하거나 스냅샷을 손으로 수정하지 않는다. 생성물 쓰기를 선언하지 않은 실행은 기존 현재성 검사를 유지하며 오래된 스냅샷을 통과시키지 않는다. 구조 스냅샷의 정규 바이트가 같으면 생성기는 파일을 교체하지 않아 빌드 뒤에도 파일 권한과 수정 시각이 유지된다.

사전 소스 정책·타입·BoxBox 검사에서 발견한 기존 오류는 호스트의 작성 context로 전달해 수정할 수 있게 하며, 기존 오류 자체로 호스트 실행을 막지 않는다. 로컬 설정 누락, 도구 실행·JSON 파싱 실패와 안전하지 않은 쓰기 계획은 실행 전 실패한다. 사후 소스 정책·타입·BoxBox의 모드별 차단 오류는 전체 하네스의 `harness.ok: false`와 CLI exit 1로 판정한다. 사후 검사 전후의 TS·기존 JS·소스 정책·명시 프로젝트 설정 지문이 달라져도 실패한다. 실행 결과의 `executor`와 `toolExecutor`는 실제 프로세스와 주입 시험을 구분하며, 주입 시험의 성공을 실제 모델 실행으로 보고하지 않는다.

실제 저작 진입에서 쓰기 경로를 검사한 뒤 `scripts/boxbox-installation.ts`가 Bun으로 Codex의 사용자 설정을 읽는다. 활성화된 로컬 `boxbox@boxbox-plugins` 등록이 같은 설치 루트의 더 새 버전을 가리킬 때만 전환한다. 설치 번들·캐시의 런처와 runtime, CLI 해시, Node와 기존 승인 파일, 현재 구조 JSON의 출력 호환성을 검사한다. 통과하면 기존 로컬 설정의 설치 경로·CLI 해시·버전만 원자적으로 교체한다. 변경 중 충돌 또는 검증 실패 시 경고를 남기고 기존 설정으로 검사를 시도한다. 이전 설치본도 사용할 수 없으면 기존 실행 오류를 따른다.

미리보기·조회·CI·주입 도구와 수동 설치 경로는 자동 갱신 대상에서 제외한다. 플러그인을 내려받거나 승인 규칙을 바꾸지 않는다. Node 경로 또는 버전 변경은 수동 확인이 필요하다. 구조 JSON의 호환성 검사는 별도 TypeScript 정렬 승인 검사를 대체하지 않는다.

신규 작업은 [기능 분류](skills/WORKFLOW.md#작업-분류)를 따른다. issue-loop는 최상위 `area`와 `kind`를 우선하고 생략한 값은 실제 선택한 검증 설정에서 읽는다. 등록 목록이 있는 저장소는 새 작업의 분류가 불완전하면 접수를 중단한다. 기존 접수 ID의 재개는 원래 분류를 유지한다. 목록이 없는 외부 저장소에서만 생략한 값을 Workflow와 bug로 보완한다.

BoxBox 파일 읽기는 두 개씩 실행하고 입력 순서로 결과를 보존한다. 같은 파일은 guide 뒤 check를 실행한다. 타입·BoxBox·읽기 전용 구조 검사는 같은 소스에서 병렬로 실행하고 결과를 모두 받은 뒤 다음 단계로 넘어간다. 사전 파일 지문이 검사 중 바뀌면 호스트 실행을 차단한다. 승인된 구조 생성물이 필요한 사후 생성은 읽기 검사를 마친 뒤 실행한다.

작업 TEST 화면에서 실행 원문을 제공하려면 검증기의 `outputArtifactPaths`에 `.www/evidence/` 아래의 새 로그 경로를 stdout, stderr 순서로 최대 두 개 지정한다. 하나만 지정하면 stdout을 저장한다. 하네스는 검증 프로세스의 파이프에서 받은 바이트를 지정한 새 파일에 직접 저장한다. 이미 있는 파일을 덮어쓰지 않으며, 작업 기록에는 경로와 지문을 보존한다. 기존 `artifactPaths`는 실행 전부터 있던 등록 자료이며 화면에서 실행 원문과 구분한다.

정보 답변·preview·실행 없는 호출은 모델을 실행하지 않으며 검사를 위한 호출이 구현·쓰기·명령 실행 권한을 확대하지 않는다. `verify`·`review`·`read`·`complete`는 기존 core로 위임하며 authoring의 전후 검사를 모든 단계의 gate로 확대하지 않는다. 프로젝트 전체 소스 정책·타입 검사는 `npm run check`에서 별도로 강제한다. 공식 typed 진입점은 `npm run workflow`이며 low-level legacy API는 내부 구현으로 유지한다. 이 경로들은 호스트의 모든 쓰기를 차단하는 OS sandbox를 제공하지 않는다. 작업 완료의 문서 영향 검토와 독립 검토 책임은 [공통 계약](skills/WORKFLOW.md)을 유지한다.

`skipLibCheck: true`는 외부 라이브러리 선언 검사를 생략하는 기존 설정으로 유지한다. 직접 관리하던 `.d.mts`는 구현 `.ts`에 통합했다. 외부 선언 파일 본문까지 검증했다는 뜻은 아니다.

### 작업 내부 모델 배분과 실행 영수증

Astra 총괄과 Sol 구현·통합 등 역할 선택은 [모델 배분 정본](skills/MODEL_POLICY.md)을 따른다. www-dev에서 `allocation`은 분업 계획이 있을 때 필수이며 단일 실행에서는 생략할 수 있다. `taskId`, `ownerModel`, `kind`, `risk`, `model`, `reason`, `inputs`, `writePaths`, `dependencies`, `attempt`를 지정한다. 종류·위험에 비해 낮은 모델, 부모 입력·승인 밖 범위, 실행 쓰기 계획과 다른 배분, 지원하지 않는 추론 노력은 거부한다. 모델의 계정 가용성은 별도 실제 호출 결과로 판단한다.

두 번째 이후 시도는 `previousAttempt`의 실제 `eventId`·`kind`(`retry` 또는 `handoff`)·사유와 연결한다. retry에는 실패 원인을 남긴다. 검증된 선행 호스트가 실패했다면 handoff도 실패 원인을 생략할 수 없으며, 성공 인계에는 가짜 실패 원인을 요구하지 않는다. 배분의 쓰기 경로와 실제 실행 계획은 순서와 무관하게 같은 집합이어야 한다. dependency는 같은 작업의 검증한 선행 호스트 종료이며 업무 수용이 아니다. 같은 UUID의 CLI 실행은 직렬이고, 외부 협업 병렬 저작은 파일 소유를 나눠 하나의 전후 검사 범위로 묶는다.

결과의 `modelExecution`은 요청·관측 미확인 사유·executor·원본 usage·부분 집계·실패를 보존한다. 디스크 receipt와 runtime 사건의 원문 해시를 대조한다. 주입 결과를 실제 프로세스로 표시하지 않으며 기본 CLI가 저작 안내를 붙이는 동작도 실제 호스트 실행 출처를 유지한다. `docs/skills/MODEL_POLICY.md`는 도구 출처와 실제 전달 문서에 포함되고 해시를 기록하지만 `hostAcceptance: unconfirmed`를 유지한다. 토큰 절감은 같은 완료 조건의 실측 비교 전에는 주장하지 않는다.

개발 호스트는 호출마다 정본을 확인한다. 발견 링크가 이미 읽은 스킬 정본으로 해석되면 그 호출에서 읽은 내용을 재사용한다. `www-build`에서 워크플로 도구 소스를 변경하고 함께 쓰는 파일도 해당 도구·전용 테스트·구조 생성물뿐이면 데스크톱 프로필을 제외한다. 제품과 섞이거나 범위가 불명확하면 유지한다. 기본 인벤토리는 전체 목록이며 실행 영수증은 실제 선택과 전달 결과를 기록한다.

동일 실행 사건의 재호출은 요청·권한·범위를 대조한 뒤 입력을 다시 조립하지 않는다. 새 Codex 실행은 `--ephemeral`이므로 같은 작업에서도 필요한 지침을 새로 제공한다. [단계별 선택](../scripts/workflow/artifacts.ts)은 공통 계약의 권한·완료 조건과 새 절을 유지하고 다른 단계의 세부 절은 제목으로 안내한다. 예상한 제목이 빠지거나 중복되면 전문을 사용한다. 영수증의 `digest`는 원본 전체, `excerptDigest`와 `excerptBytes`는 발췌한 입력에 해당한다. 전달 여부와 모델의 실제 수용 여부는 별도로 본다.

활성 WWW 대화의 단계 실행을 모니터에 연결하려면 그 단계 선언이 반환한 `www-chat-…` ID를 기존 작업을 실행하는 공식 CLI의 `eventId`에 넣는다. 이 ID는 정확 argv나 변경 승인에 영향을 주지 않는다. CLI는 예약 사건을 기록하고, 실제 종료한 프로세스에 한해 성공·실패와 검증 시도 식별을 남긴다. 다음 실행에는 새 단계 시도 ID를 발급받는다. 대화의 영수증 조회는 같은 턴의 해당 시도에서만 유효하다.

이 계약은 개발용 역할·스킬·하네스의 내부 배분이다. 제품 Chat의 입력을 자동 분류해 모델을 선택하는 라우터는 구현되지 않았다. 여러 Codex 탭을 만드는 동작도 모델을 자동 배치하거나 관측되지 않은 토큰 절감률을 만드는 기능이 아니다.

### 개인 하네스 실험 진입점

`node scripts/woo-harness/cli.ts run --project <경로> "요청"`은 평가 파일 없이 읽기 전용으로 시작할 수 있다. 변경 요청을 격리 사본에 적용하려면 `run --allow-write`로 승인한다. 격리 사본에서 읽기 전용 Native가 문제와 검증 가능한 사례·검사를 제안하고, 별도 쓰기 호출 전에 결과와 원문·환경을 대조해 기준을 동결한다. 자동으로 제안한 쓰기 작업의 사례는 같은 입력으로 기준과 후보를 비교하며, 기준에서도 모두 통과하면 개선으로 채택하지 않는다. 사례 명령은 관찰값을 기록한 경우 종료 코드 0을 반환하고 하네스가 기대값과 대조한다. 관찰을 완료하지 못한 프로세스의 비영 종료는 실행 오류로 처리한다. 발견이 중단돼 종료 결과가 불명확하면 재호출하지 않는다. 발견과 후속 Native 호출은 같은 시간·호출 예산을 사용한다. `--tools-directory`와 `--npm-cache`로 자동 평가에도 도구와 캐시를 지정할 수 있으며 각각의 내용은 평가 동결 시 지문에 포함한다. 모델이 제안한 검사의 의미와 프로젝트 필수 검사의 충분성은 자동으로 보증되지 않는다.

기존처럼 `--evaluation` JSON의 `cases`·`checks`와 하나 이상의 `--acceptance`를 직접 전달할 수도 있다. Bun 검사에는 `expectedTestIds: ["파일::시험명"]`을 지정해 해당 통과 출력이 빠지면 채택을 막을 수 있다. 이 목록은 자동 발견되지 않으며 콘솔 출력만으로 적대적인 출력 위조를 막지는 못한다. 평가 JSON의 선택적 `environment`에는 절대경로인 `toolsDirectory`와 `npmCache`를 지정할 수 있다. 두 디렉터리의 내용을 실행 전 지문에 포함하고 캐시는 각 검사 사본에 복사해 사용한다. `status --run <ID> --json`은 기록을 바꾸지 않고 후보와 검사기·환경의 현재 적용성을 확인한다. 이전 검사기 지문이 없거나 현재 값이 달라졌으면 현재 판정은 `PENDING`, 과거 판정은 `historicalVerdict`로 분리한다. `resume --run <ID>`는 확인된 단계부터 이어간다. 저장소 경로는 `--store`로 지정할 수 있다.

검사 명령이 프로젝트 경로를 직접 참조하면 기본적으로 그 경로와 내부 심볼릭 링크의 실제 대상을 고정한다. 동결 시 없던 직접 참조 경로에 후보가 검사 파일을 추가해도 검증을 차단한다. 수정할 제품 파일은 고정된 검사기에 전달하는 인자로 사용하고 `subjectPaths`에 지정한다. 인라인 `node -e`, `bun -e`, `python -c`를 사용하거나 실행할 검사기 파일을 `verifierPaths`에 지정한다. 예를 들어 고정 검사기 `node fixtures/check.mjs src/product.mjs {case}`에서 `fixtures/check.mjs`는 `verifierPaths`, `src/product.mjs`는 `subjectPaths`다. `subjectPaths`로 실행 진입점 또는 사전 로드 파일을 지정하면 동결이 차단된다. argv에 드러나지 않는 검사기·기대값·fixture도 `verifierPaths`에 지정한다. 지정한 기존 파일과 디렉터리 내용, 디렉터리 안에 추가되는 파일을 보호한다. `test`, `scripts`, `tools`, `harness` 등 검사에 흔히 쓰이는 디렉터리와 주요 설정은 제품 대상으로 지정해도 기존 검사 변경을 차단한다. 동적 import나 명령 내부에서 간접적으로 읽는 경로는 `verifierPaths`와 필수 검사 목록을 검토할 때 확인한다. `toolsDirectory`를 지정하면 동결과 실행에서 모두 이 디렉터리를 검사 명령의 PATH 맨 앞에 둔다. `env`가 PATH를 지정하면 내부 실행 파일도 지문에 포함하고, 같은 이름의 파일이 추가될 수 있는 프로젝트 내부 검색 경로를 보호한다.

동결한 기대값과 검사기의 판정 데이터는 후보 변경으로부터 보호한다. `subjectPaths` 승인은 고정 사례의 제품 입력에 적용한다. 기존 검사에서도 파일을 참조하면 고정된 기대값과 비교하는 실제 입력임을 확인한 경로만 후보 변경을 허용한다. 기대값 파일은 정적인 경로를 사용하고 `verifierPaths`에 적는다. 경로 또는 역할을 확정할 수 없는 참조가 쓰기 후보의 판정에 영향을 주면 평가를 보류한다.

평가 명령의 제품 입력으로 사용할 파일은 `run --product-file index.html`처럼 프로젝트 상대 경로로 승인한다. 파일이 여러 개면 `--product-file`을 반복한다. 직접 평가 JSON과 자동 발견 모두 이 승인 목록을 사용한다. 등록 API는 `approvedProductPaths`에 목록을 받아 실행 기록에 저장하고 동결된 평가에 그 지문을 묶는다. `subjectPaths`의 각 파일은 승인 목록에 있고 기준과 후보의 해당 경로에 일반 파일로 존재해야 한다. 재개는 최초의 승인 목록을 재사용한다. 과거 실행은 조회할 수 있으며 현재 승인 근거가 없는 제품 경로를 사용한 결과는 적용성 확인에서 보류한다.

`npm test`와 실제 테스트를 실행하는 `npm run check` 같은 패키지 스크립트도 Bun 또는 Node의 검사 요약을 확인한다. 정적으로 확인한 순차 테스트 호출 수와 원문 로그의 요약 수를 대조한다. 종료 코드가 0이어도 요약이 누락됐거나 어느 요약의 실행 수가 0건이거나 생략된 검사가 있으면 실패로 기록한다. 셸의 분기나 반복문, 선행 검사와 대체 검사에 같은 요약이 나올 수 있는 제어 흐름은 평가 동결 단계에서 차단한다. 이 경우 각 테스트 명령을 평가 JSON의 `checks`에 직접 지정한다. 패키지 스크립트와 그 안에서 직접 호출하는 `test` 또는 이름으로 지정하는 `run` 스크립트의 전용 실행 옵션은 평가 동결과 실행 전에 거부한다. npm 워크스페이스 검사는 패키지 선언과 선택 옵션을 바탕으로 필요한 검사 요약 수를 합산한다. 워크스페이스별 요약 수를 확정할 수 없는 명령은 개별 검사로 지정한다. Bun에서 파일을 직접 실행하는 일반 검사 명령도 사용할 수 있다.

패키지 검사의 개별 종료 상태와 원문을 확인하려면 이어지는 명령을 `&&`로 연결한다. 테스트 출력 재지정, 파이프, 백그라운드 실행이나 변수가 고르는 테스트 프로그램은 평가 단계에서 거부한다. 이 경우 테스트 명령을 평가의 `checks`에 직접 지정한다. 확인된 실행보다 많거나 적은 요약은 검사 실패로 기록한다.

완료한 실행의 상태를 조회할 때, 원본의 WWW 작업 폴더 아래에서 생성 형식에 맞는 보고서 JSON·HTML만 바뀌었고 평가에 그 파일을 사용하지 않으면 기존 제품 검사 결과를 유지한다. 검사 명령이나 `verifierPaths`가 내부 심볼릭 링크를 거쳐 참조하는 보고서와 `subjectPaths`가 직접 참조하는 보고서는 일반 평가 입력으로 처리한다. 후보 자체와 다른 파일의 변경, Git HEAD와 실행 환경 변화는 이전과 같이 검사 결과의 적용성에 영향을 준다.

검사와 Native는 독립 감시 프로세스 그룹에서 실행한다. 부모가 종료돼도 시간 상한에 그룹을 종료한다. Native 감시자가 완료 영수증에 stdout·stderr의 SHA-256을 기록하고, 새 프로세스는 원문과 일치할 때 중복 호출 없이 회수한다. 평가 시작과 완료 판정 전에 최종 응답과 두 지문을 보호된 원문과 대조한다. 성공을 기록한 Native 원문이 없거나 달라지면 완료를 차단한다. 상태 조회도 저장된 두 지문을 대조한다. 지문이 없는 이전 원문과 일치 여부를 확인할 수 없는 중단은 과거 기록으로 조회할 수 있으며 재호출은 보류한다. 별도 그룹으로 이탈한 프로세스의 종료는 확인 범위 밖이다.

쓰기 허용 `EXPLORE`는 공유 정책에 따라 Terra의 독립 읽기 전용 검토를 실행한다. Codex app-server가 선택한 모델, 승인 금지와 읽기 전용 상태를 영수증으로 확인한다. 검토가 막히면 독립 비교 검사를 계속하고 후보 채택을 보류한다. 확인된 403은 같은 실행·인증 상태에서 호출을 반복하지 않는다. 다른 인증 상태에서 재개할 때는 소스·평가 환경과 기존 예산을 다시 확인한다. 검토 자식은 부모가 종료돼도 전체 시간 상한에서 종료되며, 결과를 확인할 수 없는 중단은 자동 재호출하지 않는다. 이전 Claude 검토 이력은 그때의 정책에 연결된다.

검토 입력에는 변경된 후보 텍스트와 경로별 전후 식별, 동결 평가의 전체 사례·기대값·명령을 포함한다. 실제 평가 사본과 같은 파일 범위를 비교하므로 Git이 무시한 후보 파일도 변경이 있으면 검토 대상에 넣는다. 수정·삭제·링크 교체된 일반 파일은 보호된 기준 사본에서 지문을 대조해 변경 전 텍스트를 담는다. 바이너리는 경로와 전후 지문을 검토자에게 전달하고 후보 바이너리 원문의 지문을 전체 검토 소스에도 연결한다. 직렬화한 검토 입력이 크기 한도를 넘기면 검토가 보류된다.

현재 실행 후 기준 변경, `THINK`·`BUILD`·`LOOP`는 지원하지 않는다. 실제 검증은 macOS에서 실측한 Codex sandbox 경로로 제한되며, 실제 독립 검토와 모든 인수 시험이 완료된 제품 경로는 아니다. 실험과 실패의 근거는 [작업 검증 기록](work/Workflow/026-WOO%20개인%20하네스%20첫%20버전/verification.md)에 있다.

실행 ID 등록 시 평가 입력을 함께 보존하므로 동결 전에 중단돼도 같은 입력으로 재개한다. CLI는 명시 승인이 없는 실행, VERIFY와 읽기 제한 요청에서 읽기 전용 sandbox를 사용한다. 쓰기 실행을 재개해 새 Native 호출을 시작하려면 `resume --allow-write`를 지정한다. 이미 시작된 실행의 영수증은 승인 옵션 없이 회수한다. 읽기 전용 `EXPLORE`는 독립 사례로 탐색을 마칠 수 있으며, 이때 작업 완료와 별개로 수정 후보 판정은 `PENDING`이다. 상태 조회는 Native 및 검사 원문도 다시 확인한다.

### BoxBox 작성·검증 경계

BoxBox는 제품 의존성이 아니라 작성 시 가독성 검사 도구다. 머신별 설치 경로는 Git에서 무시하는 `.www/development.local.json`의 `boxboxLauncher`, `boxboxNode`에 각각 절대경로로 둔다. 런처와 Node의 파일 실재를 확인하고 저장소 내부에 복사한 런처 대신 외부 설치본을 사용한다. BoxBox가 고정한 Node는 설치본의 `runtime.json`과 대조한다. 이 작업에서 확인한 설치본 런타임은 Node 22.22.3이다. 로컬 설정 누락이나 도구 고장은 성공으로 건너뛰지 않는다.

TypeScript·Python·strict JSON·YAML 작성은 파일별 `guide --file <파일> --authoring --json`과 `check --source --file <파일> --json`을 먼저 실행해 `columnSets`·`axisNotes`의 역할 행·열과 구문 경계를 읽고, 수정 후 같은 source check를 실행한다. 하네스는 코드 대상 `writes`의 `.ts`·`.tsx`·`.mts`·`.cts` 파일에 guide와 사전 검사 결과를 호스트 context로 전달한다. 사후 구문 오류와 도구 실행·응답 오류는 실패로 처리한다. `auto`는 호스트 훅이 직접 편집한 승인 범위의 정렬을 맡는다. 하네스는 `auto`와 `check`에서 파일 전체의 미정렬과 정렬 거부 건수를 기록하고 다음 단계로 진행한다. `align`과 `refactor`에서는 미정렬이나 정렬 거부가 남으면 하네스가 실패하고 CLI는 exit 1로 끝난다.

공식 설치 런처의 `mode off --json`은 현재 프로젝트의 BoxBox 작성을 임시 중지한다. typed 하네스는 사전·사후마다 같은 런처의 `mode --json`을 검증하고, project mode가 `off`이면 guide와 source check를 호출하지 않는다. 작성 context에는 `status: "disabled"`, `mode: "off"`와 빈 관측을, `harness.pre/post`에는 `boxboxStatus: "disabled"`, `boxboxMode: "off"`와 빈 `boxbox` 배열을 기록하며 BoxBox PASS로 해석하지 않는다. 소스 정책·strict 타입·지문·미선언 변경·구조 검사와 도구 출처 검증은 유지하고 로컬 설정·mode 조회 실패도 성공으로 바꾸지 않는다. 같은 런처에서 `mode check --json`으로 복원하면 다음 실행부터 guide와 source check가 다시 적용된다. `align`·`refactor` mode에서도 하네스는 검사만 하며 자동 정렬하지 않는다. 전역 mode는 변경하지 않는다.

`NO_GROUPS`는 검사기가 읽은 범위만 표시하며 전체 가독성 PASS 근거가 아니다. 미지원 언어는 미지원으로 보고하고 승인되지 않은 형태를 수동 공백 정렬·format·align으로 우회하지 않는다. align이나 formatter는 별도 명시 승인 없이 실행하지 않는다. 현재 승인되지 않은 BoxBox 형태는 별도 미해결 사항이며 TypeScript 전환만으로 모든 스타일 개선이 완료됐다고 쓰지 않는다. 실제 호스트가 guide·사전 검사 context를 수용했는지도 실행 근거로 확인하며 전역 자동 훅의 활성화를 주장하지 않는다.

### 제품 검사와 BoxBox 외부 도구 검사

`npm test`는 제품 테스트를 실행하며 `test/boxbox/`의 외부 도구 통합 검사는 포함하지 않는다. `test/work-json.test.ts`의 직렬화·보고서·크기 제한·보존 검사는 제품 검사에 그대로 남는다. BoxBox 승인 원본과 실제 CLI 왕복 검사는 `test/boxbox/work-json.test.ts`에 보존하며 `npm run test:boxbox`로만 명시 실행한다. 이 명령도 공식 런처의 프로젝트 mode가 `off`이면 `disabled`를 표시하고 비성공 종료하며 외부 테스트를 실행하지 않는다. 도구 오류나 알 수 없는 mode도 실패로 처리한다. 비활성화를 테스트 PASS로 세지 않는다.

`bun test`를 인자 없이 직접 실행하면 Bun 자체의 자동 탐색이 외부 도구 검사까지 찾을 수 있다. 전체 제품 검사는 `npm test`를 사용한다. Reports 공식 복합 검사는 기존 `test/work-json.test.ts` 경로와 Task에 등록된 argv를 유지하므로, 새 권한 갱신 없이 실제 실행 결과를 기존 UUID의 `verifyWork`에 기록할 수 있다. 외부 도구 검사 분리는 기능 기준·필수 GUI·독립 감사의 생략을 뜻하지 않는다.

### 제품 파일과 전송 경계

- `src/app/main.ts`: Electron 생명주기, 공유 원장·프로젝트 registry, 세션 생성·종료·IPC 라우팅
- `src/session/main/native-session.ts`: 탭별 cwd·Native child/RPC·thread/turn·승인·사건·계측·리포트 조회
- `src/session/main/session-registry.ts`: 세션 목록과 같은 프로젝트/thread의 단일 소유권 예약·해제
- `src/codex/main/rpc.ts`: 크기 제한 JSONL/JSON-RPC 전송, 요청 라우팅, EOF/오류 처리
- `src/chat/model/projection.ts`: 이벤트를 화면 블록으로 바꾸는 순수 투영
- `src/app/preload.ts`, `src/shared.ts`: context-isolated 브리지와 공유 계약
- `src/bridge/renderer/session-api.tsx`: 탭 ID에 묶인 API와 사건·리소스 구독 필터
- `src/projects/session-tabs.tsx`, `src/app/renderer.tsx`: 탭 조작과 비활성 App 유지, 탭별 React 화면 상태
- `test/`: 가짜 JSONL child transport와 이벤트 투영의 행동 테스트

전송 프레임은 연결마다 4 MiB로 제한한다. EOF나 오류가 나면 해당 세션의 대기 요청을 실패시키며, 결과가 불확실한 변경 요청을 자동 재시도하지 않는다. 탭별 이력은 Native가 제공하는 저장 턴을 페이지 순서대로 읽어 복원하며, 전환 중의 임시 사건 큐는 별도로 제한한다. main 단일 소유자가 앱 userData에 프로젝트 인덱스와 최소 리소스 관측 메타데이터를 원자 저장하며 본문·명령·출력·reasoning을 저장하지 않는다. 이 공유 저장 소유권과 탭별 Native 실행 상태는 구분한다. 저장 한도·오류·coverage와 revision은 성공 여부를 분리해 표시한다. 계약은 [Chat 명세](specs/chat.md)를 따른다.

### Codex 대화 탭의 수명과 확인

`sessions:list/create/close`와 `sessions:changed`는 main의 registry를 통해 제공한다. 새 탭은 원본 탭의 검증된 선택에서 프로젝트만 이어받고 thread·초안·출력을 복사하지 않는다. 탭의 Native child는 대화 조회나 요청이 필요할 때 시작한다. `SelectionRef.sessionId`를 세션에 라우팅한 뒤 프로젝트·선택 세대를 다시 검사하고, provider는 선택 인자가 없는 조회와 리포트 API도 탭에 묶는다. 같은 프로젝트/thread를 다른 탭이 소유하거나 재개 중이면 거부한다.

탭 전환은 실행을 중단하지 않는다. 닫을 때 backend는 실행·요청/대화 준비·미결 승인과 마지막 탭을 보호하며 frontend는 초안·실패 원문도 보호한다. 해당 child 정리 후 탭을 제거하며 다른 탭을 종료하지 않는다. 앱 종료는 모든 세션을 정리하고 공유 원장을 flush한다. 재시작 시 탭 목록·초안·활성 실행을 자동 복구하지 않는다. 최근 프로젝트와 최소 관측은 앱 데이터에서, 저장 대화는 Native 원장에서 명시적으로 다시 연다. 일반 셸/PTY는 이번 구현 범위가 아니다.

집중 검사 대상은 `bun test test/native-session.test.ts test/session-registry.test.ts test/session-tabs.test.ts`다. 빌드된 앱의 `node scripts/verify-sessions.ts`는 격리 profile·프로젝트와 `test/fixtures/sessions-app-server.ts`를 사용해 실제 Electron·IPC·독립 stdio 연결에서 탭과 동시 실행을 확인한다. 실행 기록은 `.www/evidence/sessions-ui-*`에 남긴다. 실제 Codex 모델·계정·Windows 실기와 합성 Native 검사는 구분한다. 검사 중에는 다른 빌드로 dist를 바꾸지 않는다. 이 안내를 추가한 문서 정합 패스 자체가 해당 명령의 새 통과 증거는 아니다.

## 제외한 기능과 Skills 정책

기존 TUI/PTY 탭, xterm/node-pty, 요청/REPORT/WES 7단계 체계, 기존 에픽·규칙·영수증 훅·런타임 파일과 제어판 기능은 가져오지 않았다. 이 저장소의 `AGENTS.md`가 일반적인 저장소/브랜치/dirty 확인과 변경 보존, 검증, 커밋·푸시 제한을 직접 규정하므로 `woo-entry`는 대체됐다. `woo-feature-template`과 `session-goal`은 옛 TUI 흐름, `woo-commit`·`woo-pr`은 옛 control-plane, `html-error-report`는 현재 필요가 없어 제외했다. 깨진 `woo-code-readability` 심볼릭 링크도 복사하지 않았다.

개발 단계와 보고서, 이슈 관리에 쓰는 스킬의 정본은 `skills/www/`이고 `.agents/skills/`에는 발견용 상대 심볼릭 링크만 둔다. 이것이 모든 클라이언트의 동적 호출을 보장하지는 않는다. `www-dev` 역할로 접수한 개발 요청에서는 필요한 스킬을 선택하고 사용자 명시 호출도 유지한다. 호출·권한·커밋·증거의 정본은 [공통 계약](skills/WORKFLOW.md)이다. 프로젝트 유형의 추가 검토는 [데스크톱 프로필](skills/profiles/desktop.md), 실제 요청의 합성 흐름은 [승인 대기 카드 예시](skills/examples/approval-waiting.md)를 참고한다. 미래의 `skills/rpa/`, `skills/web/`, `skills/plugin/`은 필요할 때 별도 채택하며 현재 생성하지 않는다.

첫 제품 목표와 연결 작업의 실행 순서는 [Chat 통합 실행 계획](work/Chat/001-Native%20흐름%20통제와%20가독성/tasks.md)에 모은다. 이는 준비·BoxBox·개발 하네스·Chat 구현·실제 검증·승인된 게시를 잇는 계획이며 현재 구현 완료를 뜻하지 않는다.

기존 [프로젝트 opt-in 하네스](work/Workflow/001-Skills%20실행과%20개발%20기록%20자동화/spec.md)는 `npm run workflow`로 명시 실행한다. 의도·작업 UUID·정본 Skill·승인·binding을 연결하고 GJC 비대화형 실행과 verifier 결과를 `.www/runtime/<work-id>/`에 기록한다. 전역 훅, 자동 모델 전환, 제품 Chat의 Native 주입은 활성화하지 않는다. `context` 로드는 native Skill invoke가 아니고, GJC tool interception은 advisory이므로 OS sandbox나 모든 쓰기의 hard gate를 보장하지 않는다.

새 WWW 개발 경로는 일반 요청의 접수·재개, `www-dev` 역할과 Codex 호스트, 소스·기준에 연결한 검증 증거를 잇는 작업이다. 역할 문서를 실제로 읽었는지와 요청에 맞는 다음 행동을 실제 수행했는지는 해당 Workflow·Chat 작업의 검증 기록으로 확인한다. 기존 GJC fixture 성공을 새 Codex 경로의 통과로 사용하지 않는다. 현재 인터페이스는 실행부 도움말·소스와 검증 기록을 함께 확인하며 미구현 옵션을 실행 가능한 예제로 제시하지 않는다.

## 개발 역할의 작업 인터페이스

### 사용자 여정·칸반·병렬 인계

개발 전 시나리오와 기대 결과를 기준 ID·검사 방법에 연결하는 규칙은 [작업 계약](skills/WORKFLOW.md)이 소유한다. 같은 UUID의 tasks.md와 nextAction은 칸반의 계획·현재 단계에 연결한다. 칸반은 카드 선택에서 `dashboardWork(selection, projectKey, workId)`를 통해 네 문서와 기준을 읽고, 읽기 실패·미작성·빈 문서를 구분한다. 현재 소스 적용성을 계산하는 API는 아니므로 기록된 통과를 재검증 완료로 표시하지 않는다.

개발 실행의 선택적 `decomposition.units`는 taskId, goal, inputs, writePaths, excludedPaths, dependencies, artifacts, criterionIds, verification(command/args), resultPath를 가진다. 계획 검사는 파일 소유와 미정의·순환 의존을 실행 전에 확인한다. 기존 allocation.dependencies는 호스트 정상 종료의 의미를 유지하며, 새 분해 단위의 수용 의존은 실제 실행·필수 산출물·현재 검증을 추가로 확인한다. 명령 정상 종료와 업무 수용을 같은 사건으로 읽지 않는다. 동시 저작은 하나의 명시된 부모 쓰기 범위와 파일별 단일 소유자 아래 수행하고, 소스를 동결한 뒤 공통 검사를 실행한다. 외부 협업을 감싼 주입 하네스와 실제 모델 호출은 각각 기록한다.

소유 충돌 검사는 기존 디렉터리 안의 일반 파일까지 device/inode로 대조해 다른 경로의 하드링크 소유와 겹치는지 확인한다. 대소문자는 실제 디렉터리에 별개 이름이 있는 경우와 같은 대상을 가리키는 조회 별칭을 구분한다. 심볼릭 링크·외부 대상·특수 파일·읽기 오류는 조용히 생략하지 않는다. 디렉터리 열거와 호출 전체 대상 방문은 각각 10,000개 상한이며 초과나 대소문자 판별 근거 부재는 명시 실패다. 이 검사는 읽기 전용 관찰이고 검사 후 다른 프로세스의 변경을 원자적으로 막는 잠금이 아니다. 실제 APFS 검증과 Windows·per-directory casefold 미실측은 작업 증거에서 구분한다.

입력/스크롤/Steer와 새 모니터링 메뉴의 실제 Electron 시나리오는 `scripts/verify-chat.ts`와 `scripts/verify-home.ts`가 제공한다. `--performance-only`, `--steer-only`는 제한 범위 실행이며 전체 채팅 여정이나 실제 모델 반영의 통과로 승격하지 않는다. 성능은 같은 fixture·환경의 전후 원문과 분포를 비교한다. 합성 composition은 실제 OS IME 검사가 아니다.

`node scripts/verify-native-activity.ts --observability`는 부모가 동결·빌드한 dist에서 새 WWW 스레드의 단계 선언 도구·계획 없는 Progress·미관측·탭 격리·좁은 화면·모션 축소를 실제 Electron+합성 stdio로 확인한다. 자체 빌드를 하지 않는다. 공식 schema와 실제 initialize/thread-start 등록은 별도 실측이며, 합성 tool/call 왕복과 실제 모델의 도구 선택을 구분한다. 기존 thread/resume의 단계 도구 미지원과 실제 하네스 영수증 미연결을 숨기지 않는다.

`node scripts/verify-native-activity.ts --sidebar-judgment`와 `--sidebar-judgment-live`는 `npm run build -- --verification`으로 직접 빌드한다. 이 모드는 현재 소스에서 계산한 구조도를 번들에 넣고, 추적 중인 `src/architecture.generated.json`은 갱신하지 않는다. 검증 빌드의 식별값은 앱·빌드 입력 범위에서 계산하며 산출물에 `-verification`을 표시한다. 산출물은 기존 생성 디렉터리인 `dist`에 둔다. 일반 `npm run build`는 추적 스냅샷도 동기화한다.

구현 전 검토와 도구 출처는 공식 진입점의 `artifact-context`, `artifact-review`, `artifact-status`, `tool-inventory` action으로 제공한다. 입력·판단 책임·brief/full·상태의 의미는 [산출물 검토 계약](skills/ARTIFACT_REVIEW.md)을 따른다. 예를 들어 `node scripts/workflow.ts '{"action":"tool-inventory","skill":"www-spec"}'`는 실행 없이 출처를 조회한다. 개발 단계 실행은 해당 출처와 검토 상태를 컨텍스트·결과·로컬 영수증에 보존하며 호스트 의미 수용은 미확인으로 남긴다.

현재 작업 접수·재개의 CLI는 `node scripts/workflow.ts '<JSON>'`이며 `action`으로 동작을 선택한다. 이 인터페이스가 구현돼 있다는 사실과 실제 Codex·GUI·검토 흐름의 통합 검증은 구분한다. 입력의 권한 정보는 사용자의 유효한 요청에서 정하며, 예제나 역할 선택이 실행 승인을 만들지 않는다.

### 이슈 자동 실행

피드백은 `.www/issue-loop.local.json`이 있으면 해당 설정을 사용한다. 없으면 내장 검증기가 Finder 실행은 Native, 실시간 대화와 최종 답변은 Chat, 우측 활동 패널은 Activity의 bug로 접수한다. 한 가지 증상으로 좁혀지지 않으면 검증기를 임의로 고르지 않는다.

재현 가능한 버그는 검증자 설정을 한 번 준비한 체크아웃에서 이슈 텍스트로 시작한다. `.www/issue-loop.local.json`에는 작업 입력 `inputs`, 허용할 파일 `writePaths`, 작성 과정에서 고정할 검사 파일 `verifierInputs`, 정확한 검증 명령 `verifier.command`와 `verifier.args`, 기준선의 재현 실패 코드 `verifier.baselineExitCode`를 둔다. 검증기는 시작 상태에서 해당 문제를 재현하면 지정 코드, 요구 동작과 관련 회귀가 통과하면 0을 반환하도록 준비한다. 검사 파일과 감사 정책은 이슈 쓰기 목록과 겹칠 수 없다.

```sh
npm run workflow -- '{"action":"issue-loop","direct":true,"execute":true,"area":"Chat","kind":"bug","request":"채팅 답변의 실시간 진행이 보이지 않는다. 진행 중인 답변을 표시해야 한다."}'
```

직접 실행 요청 한 번으로 기준선 검사, 공식 저작 하네스, 후보 재검증, 정책에 설정된 Terra의 읽기 전용 감사, 문서 영향 판단·저작 보고서와 기존 완료 판정을 같은 UUID에 연결한다. 감사가 적용되는 후보를 확정한 뒤 작성자 한 호출에서 문서별 판단과 결과 서술을 받는다. 필수 정본 외에 추가 문서를 함께 판단하려면 `inputs`에 파일 경로를 선언한다. 저장 직전에 감사 후보·기준·문서의 일치를 다시 확인한다. 검증이나 정상 실행된 감사가 수정 필요를 판정하면 이전 근거를 다음 작성 단계에 전달한다. 수정은 작업당 최대 세 번이다. 게시 권한은 이 진입점에서 부여하지 않는다.

같은 입력 또는 같은 `requestId`를 다시 전달하면 기존 UUID와 단계 기록을 읽는다. 체크아웃당 하나의 쓰기 실행을 소유하며, 종료한 같은 호스트의 잠금만 기존 잠금 회수 규칙으로 회수한다. 검사나 감사에서 이미 보존한 현재 결과는 다시 적용할 수 있다. 저작 중 종료되어 사후 검사 기록이 없거나 검증기나 후보가 바뀌면 `blocked`와 확인할 원인을 반환한다.

여러 이슈를 같은 저장소에서 실행하려면 접수부터 `"isolated":true`를 지정한다. 서로 다른 요청은 각각 원본 `HEAD`의 격리 체크아웃을 받고, 같은 요청은 처음의 체크아웃과 원장을 재사용한다. 결과의 `workspace`에서 후보와 보고서를 확인한다. 원본 작업 폴더의 미커밋 변경은 격리 실행의 입력에 포함하지 않는다. 새 작업 준비에 의존성 설치가 필요하면 로컬 프리셋에 `isolationSetup: {"command":"npm","args":["ci","--prefer-offline"]}`처럼 실행 파일과 인자를 지정한다. 설치는 격리 작업마다 한 번 수행한다. BoxBox를 쓰는 새 체크아웃에는 명시한 검사 모드를 전달한다. 예를 들어 `BOXBOX_MODE=check npm run workflow -- '<JSON>'`처럼 호출한다.

| `action` | 입력과 동작 |
|---|---|
| `open` | 직접 요청을 받은 `www-dev` 역할이 `requestId`, `request`, `decision`, `approval`, `inputs`로 새 작업을 등록. 기존 UUID는 `decision.workId`로 읽음. `decision.adoptLegacy: true`는 아래 명시 연결을 선택. 같은 접수 ID·요청의 중복 등록을 구분 |
| `continue-work` | 미완료 schemaVersion 2 작업에 새 직접 구현 요청을 연결. `workId`, `requestId`, `request`, `expectedRequestId`, `expectedRequestHash`, `expectedAuthorizationDigest`, `approval`, `inputs`와 `role: "www-dev"`, `direct: true`를 지정 |
| `adopt` | 현재 직접 요청·`requestId`·권한·`inputs`·`intent`를 기존 `workId`에 연결. 같은 UUID로 schema2를 사용하고 원래 레코드는 `workflow.legacyRecord`에 보존. 과거 통과를 현재 증거로 승격하지 않음 |
| `read` | `workId`의 레코드를 읽고 구조를 확인. legacy1을 새 증거로 자동 변환하지 않음 |
| `advance` | `workId`, `intent`, 필요한 `writes`·`surfaces`로 허용된 다음 단계를 기록. 완료는 별도 판정으로만 수행 |
| `inputs` | `workId`와 전체 입력 `inputs`를 갱신한다. 선택적인 `verificationScopes` 배열의 각 항목은 정확한 `argv`, `criterionIds`, `inputs`를 갖는다. `[]`로 명령별 입력을 해제한다. 과거 시도를 보존하며 `status`로 현재 적용성을 확인한다. |
| `verify` | `workId`, `command`, `args`, `criterionIds`로 해당 작업에서 허용한 실제 검사를 수행하고 검증 시도·관찰 요약·결과 연결을 기록 |
| `status` | 현재 소스·기준·필수 검토의 적용 가능성을 읽기 전용으로 판정 |
| `resume` | 같은 UUID의 현재 적용성을 재평가하고 작업 상태·다음 행동을 갱신. 과거 시도 보존 |
| `complete` | 현재 소스·기준·필수 검토를 다시 확인하고 충족한 작업만 완료 기록 |
| `document-review` | `workId`, `documents`의 문서 영향 판단을 digest에 연결해 이력에 추가. 각 문서는 `path`, `decision` (`updated` | `unchanged` | `not_applicable`), 비어 있지 않은 `reason`을 받음 |
| `lock-status` | 잠금 소유 프로세스·호스트와 현재 생존 상태를 읽고 복구 가능 여부를 확인 |
| `recover-lock` | 관찰한 소유 token을 지정해 같은 호스트의 종료된 소유자 잠금만 명시 복구 |
| `check-repository` | 전체 저장소 검사를 실제 실행하고 작업 레코드와 분리한 로컬 영수증을 보존 |
| `repository-status` | 전체 검사 이후 Git 파일·작업 기록이 달라졌는지 읽기 전용으로 확인 |

`status.repositoryConsistency`는 작업의 기능 증거와 별개의 전체 저장소 검사 상태다. 작업이 완료돼도 이후 다른 작업 기록이 바뀌면 전체 검사는 오래된 상태일 수 있다. 최종 기록 갱신 후 `check-repository`에 `command`, `args`를 지정해 다시 검사한다. 기본 명령은 현재 Node로 작업 계약 검사기를 실행한다. 상세 정책과 잠금 복구의 한계는 [공통 계약](skills/WORKFLOW.md)을 따른다.

검증·문서 영향 검토·독립 검토를 기록해도 필수 기준의 최신 검증이 누락되거나 오래되면 다음 행동은 `verify`다. 모든 필수 검증이 현재 적용 가능할 때 검증·문서 검토는 `review`로, 적용 가능한 독립 검토는 `complete`로 인계한다. 현재 검사 실패로 구현 수정이 필요한 경우의 `build` 인계는 유지한다. 단계 표시는 업무 완료 판정을 대신하지 않는다.

### 목적 감사 입력

공식 `www-dev` 검토에서 프로젝트 정책 버전 3은 최초와 후속 구현 요청을 접수 순서대로 확인한다. `request`가 유일한 접수 원문이면 그대로 사용한다. 별도 검토 지시를 받았거나 원문이 여러 개면 최상위 `reviewRequests: string[]`로 제공한다. 연속된 동일 원문은 한 번만 넣는다. 해시만으로 원문을 복원할 수 없다. 원문이 없으면 직접 요청 기록에서 회수하고, 확인할 수 없으면 검토를 보류한다. 요약이나 새 검토 지시로 대체하지 않는다.

원문은 검토자의 입력과 Git 제외 로컬 영수증에 포함된다. 공유 원장에는 기존 지문과 민감정보를 제외한 검토 결과를 남긴다. 원문은 검토 자료로만 다루며 실행·쓰기·게시 권한을 만들지 않는다. 입력 파일에 사용자 진입점과 관측 결과, 검증 근거를 포함한다. 통과 응답의 `findings`에는 각각 `목적 대조: `, `사용 경로: 상대파일:행 설명`, `검증 근거: `, `반례: `로 시작하는 독립된 한 줄을 쓴다. 경로는 실제로 전달된 파일의 비어 있지 않은 행을 가리켜야 한다. 근거가 빠진 통과는 `purpose_review_missing`으로 처리한다.

WWW 역할의 `review` 실행은 필수 기준의 현재 검증 근거가 모두 갖춰진 뒤에 Terra를 호출한다. 누락되거나 오래된 기준은 오류에 표시한다. 별도 직접 검토 권한을 지정하지 않은 호출에서 현재 적용 가능한 기존 검토가 있으면 `executed: false`와 `reviewReused`에 해당 검토 ID를 반환한다. 재사용 시 새 모델 호출·검토 기록·보고서 갱신은 발생하지 않는다.

선언한 분업의 필수 단위가 아직 수용되지 않았으면 기준 검사만 통과했더라도 구현 권한이 있는 작업은 `build`, 없는 작업은 `verify`로 인계하고 실제 미수용 사유를 남긴다. 분업이 없거나 수용된 작업에서 `complete`는 완료 판정을 준비하는 단계이며 즉시 수락됐다는 표시가 아니다. 보고서만 남았다면 보고서 계약의 저작 `report` 후 `report-complete` 순서를 따르고 최종 완료 core가 다시 판정한다.

`open.decision`은 역할이 정리한 `intent`, `area`, `title`, `kind`, `areas`, `owner`, `criteria`와 필요한 기존 `workId`를 전달한다. 각 기준은 ID·설명·필수 여부와 선택적 `requirementRefs`를 가진다. `approval`은 구현·쓰기 경로·변경 표면·허용 검증 명령·커밋·게시 범위이고, `inputs`는 검사 의존 파일·디렉터리의 저장소 상대 경로다. 사용자 원문을 단순 키워드만으로 구현 승인으로 바꾸지 않는다.

CLI의 `runDevelopmentWorkflow` 검토 경로는 선택적으로 `reviewInputPaths: string[]`를 받는다. renderer API/IPC에는 이 옵션을 추가하지 않는다. `runReview.inputPaths`는 inline으로 제공할 literal 파일 목록이다. Terra app-server 검토는 full source manifest와 source digest를 유지하면서 선택한 UTF-8 내용만 총 512KiB까지 제공한다. 지정하지 않은 CLI 호출은 full manifest의 일반 파일과 현재 작업/검증 파일을 기본 후보로 사용한다. 현재 기본 Terra 검토는 시작 전에 선택한 파일과 소스 지문을 확인한다. Terra 시작 전 cap을 넘거나 파일이 없으면 거부하므로 큰 저장소의 Terra 검토에는 명시 선택이 필요하다. Terra 선택의 빈 목록·디렉터리·경로 탈출·심볼릭 링크·비 UTF-8·다른 작업의 원장·기준은 거부한다. full source에 없는 파일은 현재 `work.json`과 같은 폴더의 `verification.md`, `spec.md` 및 해당 작업 레코드만 추가할 수 있다. 그 외 문서는 full source의 일반 파일로 일치해야 한다.

선택 receipt의 `inputSelection`은 경로별 UTF-8 bytes/hash, 합계·상한, 선택 내용이 제공되지 않은 full manifest 항목을 구분한다. 실제 명령 관측은 `appServer.readScope.commandsObserved`에 보존하며, `bundleOnly`는 명령 관측 없이 inline bytes를 제공했다는 뜻이다. 정책 3의 목적 감사에서 추가 읽기를 포함한 통과는 소스 지문 목록의 일반 파일 하나를 읽는 `cat 상대경로` 명령만 수용한다. 경로에는 문자·숫자와 `_./-`만 허용한다. 공백이 있는 파일 등은 처음부터 선택 묶음에 넣는다. 범위를 입증할 수 없는 읽기가 있으면 완료·재사용을 거부한다. 미포함 파일을 모두 읽었다고 간주하지 않는다. `validateReview`는 선택 snapshot·범위·bundle·raw prompt·현행 소스/기준/정책/직접 권한을 재대조한다. 잘못된 선택은 Terra 모델 시작 전에 거부하며 자동 재실행하지 않는다. 이전 Opus 정책에서 생성된 영수증은 해당 버전의 과거 실행으로 보존한다.

새 Terra 실행 원문은 `promptVersion: "literal-read-v1"`로 실제 전달한 읽기 안내와 결속한다. 버전이 없는 과거 원문은 알려진 두 정확한 템플릿만 재구성하고, 명시 버전의 본문 불일치·알 수 없는 버전·임의 프롬프트 변조는 거부한다. 과거 `fail`을 성공으로 바꾸지 않으며 소스·기준의 현재 적용성도 별도로 검사한다. 안내는 실제 읽기 명령 검사기가 허용하는 옵션을 따르고 `rg -A/-B/-C`로 범위를 넓히지 않는다. 문맥은 `sed -n '10,40p'` 같은 제한된 행 읽기를 사용한다.

선택한 일반 파일은 저장된 `inputSnapshot`과 현재 파일의 SHA·모드를 다시 대조한다. 현재 작업의 `spec.md`와 `verification.md`는 인라인 선택 여부와 관계없이 별도 지문으로 보존한다. 두 문서의 생성·변경·삭제·심볼릭 링크 교체를 대조하고 변경 뒤에는 옛 검토를 수용하지 않는다. 현재 작업의 `work.json` 자체는 검토 이력·완료 상태를 정상 저장할 때 바이트가 바뀌므로 이 파일 한 개만 전체 바이트 핀에서 제외하며, 기존 작업 ID·요청·권한·기준·단계·소스 결속 검사는 유지한다. 검토 뒤 선택 문서를 고쳐 놓고 보고서 작성만으로 과거 감사를 현행화하지 않는다.

문서 영향 검토의 정본과 필수 문서 범위는 [공통 계약](skills/WORKFLOW.md#문서-영향-검토)을 따른다. 아래는 항목 형식의 부분 예시이며, 실제 호출에는 필수 문서 전체와 해당 작업의 요구 참조 문서를 포함한다. 판단 기록은 `node scripts/workflow/work.ts '{"action":"document-review","workId":"work-UUID","documents":[{"path":"docs/ARCHITECTURE.md","decision":"unchanged","reason":"모듈 책임과 데이터 흐름이 유지됨"}]}'`로 남긴다. 완료 시 현재 source·criteria·문서 digest에 맞는 기록이 요구된다.

기존 schema1은 기본 읽기와 기존 직접 호출을 유지한다. 현재 요청을 `adopt` 또는 `open.decision`의 `workId`·`adoptLegacy`·`intent`로 명시 연결하면 과거 레코드 전체와 기존 검증 문서를 남긴 채 현재 결과를 `unverified`에서 다시 확인한다. 신규 접수와 입력 갱신은 `requirementRefs`가 가리키는 문서 파일도 검사 범위에 자동 포함한다.

다음은 현재 Workflow 작업의 **레코드 읽기만 수행하며 모델을 호출하지 않는** 예제다.

```sh
node scripts/workflow/work.ts '{"action":"read","workId":"work-d5528c42-2849-48bd-9a9f-d8c80bf67f07"}'
```

기존 GJC 경로의 실제 실행에는 `execute: true`, 안정적인 `eventId`, 유효한 권한, `writes`·`surfaces`, 실제 `verifier`가 필요하다. 해당 경로의 `approval.verifierCommands`는 허용한 command/args 배열의 JSON 문자열 목록이다. `run.ts`의 새 역할 분기는 같은 접수·권한·증거 계약과 연결하며 현재 소스와 작업 검증 기록으로 지원 범위를 확인한다. 실패·중복·불명확 결과를 같은 변경 명령의 자동 재실행으로 해결하지 않는다.

구현 하네스와 BoxBox 로컬 설정·실패 판정은 [TypeScript 작성 및 하네스](#typescript-작성-및-하네스)를 따른다.

런타임 세션 `done`은 작업의 `work.json` 완료가 아니다. verifier의 기준 매핑은 호출자가 지정한 검사 범위이며 최종 수용은 검증 기록과 대조한다. 원본 요청·컨텍스트·verifier argv는 사건에 남기지 않으며, Skill hash와 승인 범위·명령 hash·실제 exit를 기록한다. 상세 한계와 테스트는 해당 작업의 [재검증 기록](work/Workflow/001-Skills%20실행과%20개발%20기록%20자동화/verification.md)에 있다.

장기 제품 방향은 별도 브라우저 UI가 아닌 하나의 WWW 데스크톱 앱에서 shared React view와 로컬 Codex 실행·승인을 제공하고, 이후 GitHub의 코드·구조화 기록을 Mac mini가 지정 브랜치별로 검증·색인해 Roadmap/Node/Canvas API 보기를 제공하는 것이다. 서버 통합은 없으며 현재 로컬 저장은 Native 대화 원장과 WWW의 프로젝트·리소스 메타데이터로 구분한다. 정식 데스크톱 기반은 위 결정에 따라 Electron과 TypeScript다. push 성공과 서버의 commit 색인은 별개이며 원격 실행·소스 동기화는 범위 밖이다.

무인자 `node scripts/check-environment.ts` 또는 `npm run check:environment`는 현재 저장소의 실행파일/PATH·HEAD·Git 전체 이력/index·로컬 설정·안전한 출력과 기존 소스 정책을 읽기 전용 검사한다. `npm run check` 맨 앞에서 항상 실행하므로 루트의 새 JavaScript 설치 오염을 고비용 검사 전에 차단한다. JSON을 명시하면 기존 개별 환경 진단 계약을 사용한다.

공식 verify intent는 `environment`를 명시한 요청의 Git/toolPaths·실행파일을 실제 verifier 시작 전에 검사한다. 실패 시 verifier를 시작하지 않으며 선언이 없는 일반 비Git 검증은 기존 계약을 유지한다. top-level `env` override는 모델용이며 기존 verifier는 부모 `process.env`를 사용하므로 verify 진단도 같은 실제 환경을 검사한다. source-policy 기존 오류를 작성 context에 전달하는 build 정책은 변경하지 않는다.

## 샌드박스 한계

새 스레드와 저장 스레드 재개에는 Bypass 기본값인 `sandbox: danger-full-access`, `approvalPolicy: never`를 명시한다. 재개 시 모델 설정은 유지하지만 과거 승인·sandbox 설정은 이 기본값으로 전환한다. 이 설정은 Codex 명령의 승인 요청과 샌드박스 제한을 해제하며, 외부 서비스의 인증·별도 도구 입력까지 자동 응답하지 않는다. UI는 관찰한 요청만 표시하며 보안 경계가 아니다.

## 검증과 알려진 한계

검증은 `npm run check`로 소스 정책, 앱·도구 타입 검사, fake JSONL transport 테스트, 이벤트 투영 테스트, Bun 번들을 수행한다. 테스트는 응답/알림 라우팅, 스트리밍 완료, 숫자 승인 ID 보존, EOF 시 불확실 실패와 무재시도, 지원하지 않는 요청 표시를 다룬다. 합성 fixture 기반이라 실제 사용자 내용은 포함하지 않는다.

초기 비교에서는 주간 사용량을 소비하지 않기 위해 실제 추론을 생략했다. 이후 첫 Chat 검증에서는 인증·사용량 확인 뒤 현재 Electron 앱에서 실제 Codex의 `READY` 단문 응답을 확인했다. 승인 왕복·긴 출력·실패·중단·읽기 상태는 실제 Electron 창과 합성 app-server fixture로 별도 확인했다. 실제 Native 승인·변경 작업, Windows·한국어 IME 실기, 플랫폼 sandbox 전체는 미검증이다. [Chat 검증 기록](work/Chat/001-Native%20흐름%20통제와%20가독성/verification.md)의 증거 범위를 따른다. 이벤트는 최근 2,000개, 명령 출력은 최근 32,768 UTF-16 코드 단위만 보관하며 완전한 원본 복원을 보장하지 않는다.

## 과거 Electron과 Tauri v2 비교 스파이크

`spikes/tauri`는 제품 마이그레이션이 아니라 격리된 비교 구현이다. `src/app/renderer.tsx`, `src/chat/model/projection.ts`, `src/index.html`의 React UI·투영·스타일을 그대로 빌드하고, `src/shared.ts`의 `WwwApi`와 동일한 API를 `@tauri-apps/api` invoke/event 위에 얇게 연결한다. 기존 Electron 실행 경로는 바꾸지 않았다. Tauri 백엔드는 Node sidecar가 아니라 Rust가 직접 `codex app-server`를 spawn하고 JSONL JSON-RPC를 처리한다.

### 설정과 실행

Electron:

```sh
npm install
npm start
npm run package:electron
```

Tauri(macOS arm64):

```sh
curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs -o /tmp/rustup-init.sh
sh -n /tmp/rustup-init.sh
sh /tmp/rustup-init.sh -y --profile minimal --default-toolchain stable
npm install --prefix spikes/tauri
PATH="$HOME/.cargo/bin:$PATH" npm run tauri -- dev
npm run package:tauri
```

두 실행 경로 모두 기본적으로 PATH의 `codex`를 사용하며 `WWW_CODEX_BIN`으로 fixture나 다른 실행 파일을 지정할 수 있다. 실제 Codex 추론 없이 재현하는 검증과 번들 비교는 다음과 같다.

```sh
npm run check
npm run test:comparison
npm run package:electron
npm run package:tauri
npm run benchmark:comparison
```

`test/fixtures/fake-app-server.ts`는 두 백엔드가 공통으로 실제 stdio 프로세스 경계를 통과해 사용하는 fixture다. 스트리밍 delta, 명령 완료, 파일 이벤트, 숫자 ID `42` 승인 응답, interrupt, EOF와 존재하지 않는 CLI를 다룬다. EOF에서 대기 요청은 결과 불확실 오류가 되고 자동 재시도하지 않는다. 렌더러 투영은 기존 테스트를 그대로 공유한다. fixture는 `codex`를 실행하지 않으므로 비교 테스트가 실제 추론을 시작하지 않는다.

### 관찰 결과

2026-11-11 15:57 KST에 Darwin 25.2.0, Apple arm64, Node 22.22.3, Electron 39.8.10, Rust/Cargo 1.99.1, Tauri CLI 2.12.4에서 release 앱을 각각 한 번 만들었다. 원시 결과는 무시된 `.www/evidence/tauri-comparison.json`에 있으며 `npm run benchmark:comparison`으로 다시 생성한다.

| 항목 | Electron | Tauri v2 |
|---|---:|---:|
| unpacked `.app` 실제 파일 합계(심볼릭 링크 중복 제외) | 276,377,104 bytes | 10,916,596 bytes |
| 백엔드·브리지 구현 줄 수(단순 물리 줄) | 204 | 587 |
| WebView 비용 | Chromium을 앱에 포함 | macOS의 공유 WKWebView 사용 |

크기 차이는 관찰됐지만 동일 비용 비교는 아니다. Tauri 수치는 운영체제 WebView 바이너리를 포함하지 않고 Electron 수치는 Chromium을 포함한다. `node_modules`, Rust `target`, 소스 트리는 앱 크기에서 제외했으며 개발 의존성과 빌드 산출물 크기는 앱 번들 결과로 해석하지 않았다.

시작 시간은 프로세스 spawn 시간을 UI 준비 시간으로 오인하지 않기 위해 수치화하지 않았다. 현재 양쪽에서 “React가 렌더되고 입력 가능한 시점”을 동일하게 증명하는 계측이 없다. 메모리도 Electron renderer/GPU 전체와 WKWebView 공유 helper 전체를 신뢰성 있게 귀속하지 못해 parent RSS를 제시하지 않았다. 따라서 startup/memory 반복 횟수는 0이며 감소율을 주장하지 않는다.

이후 실제 release GUI 검증을 위해 두 브리지에 `WWW_PROBE_PATH`가 있을 때만 동작하는 probe를 추가했다. 정상 실행에서는 probe IPC/command가 비활성이고 자동 작업이나 종료가 발생하지 않는다. readiness는 **native entry에서 React mount 뒤 두 번째 `requestAnimationFrame` callback까지의 monotonic 경과 시간**이다. 이는 같은 React 조건을 재지만, 화면 paint 완료나 사용자가 실제 입력할 수 있는 시점의 보장은 아니며 user-interactive latency로 해석하면 안 된다. 그 뒤 공통 renderer probe가 실제 브리지를 통해 thread/turn을 시작하고, fake subprocess가 보낸 알림과 숫자 승인 ID `42`를 받아 `decline` 응답을 왕복한 다음 interrupt와 `interrupted` 완료 알림을 확인하고 JSON을 쓴 뒤 앱을 종료한다.

2026-11-11 KST에 위에서 만든 두 release `.app`의 실제 macOS 실행 파일을 `WWW_CODEX_BIN=test/fixtures/fake-app-server.mjs`로 직접 실행했다. 각 shell의 첫 실행은 warm-up으로 제외하고, 이후 4회는 Tauri/Electron 선행 순서를 바꿔 실행했다. build 시간은 포함하지 않았다.

| readiness 경과 시간 | Electron | Tauri v2 |
|---|---:|---:|
| warm-up(제외) | 865.826 ms | 4,254.406 ms |
| 포함한 warm runs | 1,041.638 / 715.753 / 569.335 / 304.012 ms | 1,958.724 / 1,383.708 / 1,705.227 / 1,268.513 ms |
| warm median (범위) | 642.544 ms (304.012–1,041.638) | 1,544.468 ms (1,268.513–1,958.724) |

원시 결과는 무시된 `.www/evidence/runtime-{electron,tauri}-{1..5}.json`이다. 모든 파일이 숫자 ID, 승인 왕복, `turn/completed`의 `interrupted`, 그리고 fixture 알림 목록을 기록한다. 이 제한된 한 장비 표본에서는 Electron readiness가 더 짧았지만 일반 성능 결론은 아니다. 특히 WKWebView/웹 자산과 OS page cache의 cold/warm 상태, 프로세스 스케줄링, 첫 실행 초기화가 결과에 영향을 줄 수 있다. 전체 helper를 빠짐없이 안정적으로 귀속할 방법을 이 실행에서 확보하지 못했으므로 whole-process memory는 계속 미측정이다.

### 동등성, 비용, 권고

확인한 코어 동등성은 workspace 조회/선택, thread/turn 시작, interrupt, 이벤트 replay/구독, 문자열·숫자 승인 ID 보존, 지원 승인만 응답, 4 MiB frame 제한, 최대 2,000 이벤트, EOF/error 시 pending 실패와 무재시도다. UI는 동일 소스이므로 투영과 스타일 차이는 의도적으로 없다.

587 대 204는 단순 원시 물리 줄 수일 뿐 유지보수 비용의 2.8배라는 증거가 아니다. Rust 수치에는 이 파일에 함께 둔 embedded tests, 더 세로로 펼쳐지는 `rustfmt` 형식, 명시적인 타입·오류 처리도 포함되고 두 경로의 코드 구성도 다르다. 다만 이 스파이크에서 Tauri 쪽이 Rust 소유권·스레드·동기화와 command/event 직렬화를 추가로 가진다는 정성적 차이는 있다. 반면 배포 앱은 훨씬 작았다. Rust 자체가 안전을 보장하지는 않는다. child lifecycle, 승인 ID 검증, IPC 입력 검증, uncertain mutation 무재시도 정책이 실제 안전 경계이며 두 구현 모두 계속 테스트해야 한다.

비교 당시에는 **제품을 즉시 Tauri로 전환하지 않는 것**을 권고했다. 앱 크기만이 최우선이면 Tauri의 이점이 크지만, 제한된 readiness 표본은 이 장비에서 Electron 쪽이 짧았고 코드량만으로 유지보수 비용 배수를 산정할 수는 없었다. 전체 process-tree 메모리, 실제 Codex 세션, macOS 한국어 IME 수동 입력, Windows 빌드·WebView2·샌드박스에는 추가 검증이 필요했다. 이 스파이크는 macOS arm64만 빌드했으므로 Windows 동작을 추론하거나 인증하지 않는다. 현재의 제품 선택은 위 기술 결정에 따라 Electron으로 확정했으며, 이 과거 비교가 진행 중인 셸 선택이나 Tauri 마이그레이션 계획을 뜻하지 않는다.

## Native 활동 패널 검증

채팅 오른쪽의 최소 활동 목록은 `src/activity/model/activity-sidebar.ts`의 연결 수명주기 상태와 순수 투영, `src/activity/renderer/native-activity-view.tsx`의 화면으로 구성한다. main은 app-server의 비실험 `skills/list`·`hooks/list` 응답을 cwd·필수 shape까지 검증하고 요청 세대·scope가 있는 최소 snapshot 사건으로 게시한다. `bun test test/activity-sidebar.test.ts test/native-activity.test.ts test/projection.test.ts`로 등록 순서·부분 목록·2,000건 초과 이력의 목록 유지와 실제 누락 판정·요청 세대와 thread 우선순위·한 사건의 여러 Skill 읽기·Hook tuple/run ID·완료 뒤 늦은 시작·연결 수명주기 중복·thread 격리와 기존 활동·대화 투영을 검사한다. 같은 검사에서 일반 사건 20,000개의 scalar watermark, 고유 Hook run 20,000개 전부의 정확한 반응, 오래된 동일 ID·완료 뒤 늦은 시작 억제, 64개 exact bucket의 copy-on-write 불변성을 확인한다. exact 상태는 실제 연결 세대의 고유 읽기/run ID 수만큼 필요하게 증가하며 새 transport 연결에서 회수된다.

renderer는 초기 bootstrap과 대화 전환 전에 활동 snapshot 경계를 열고, 요청 중 도착한 live 사건을 snapshot과 seq 순서로 병합한다. snapshot에 실제 포함된 사건은 pulse 없이 복원하고, snapshot에 없는 큐의 live 사건은 seq가 낮아도 새 반응으로 적용한다. 집중 검사는 snapshot보다 먼저 도착한 live, snapshot 실패, 취소된 effect 뒤 재진입, 다른 thread 전환을 실제 경계 객체와 renderer 호출 순서에서 확인한다.

`node scripts/verify-native-activity.ts`는 타입 검사·집중 검사·빌드 후 실제 Electron과 합성 Native subprocess로 Skills·Hooks 등록 목록, 새 요청 대기 중 오래된 목록 응답 억제, 대화 복원·재전환 뒤 같은 Hook run 무재생, 한 사건의 두 Skill 행 반응, 730ms 뒤 재활동으로 연장된 강조, Hook 행 반응, 고정 순서, 패널 재진입 무재생, 비공개 추론 미노출, 좁은 패널과 모션 축소를 확인한다. 명시적 `--ui-only`는 집중 검사·빌드·GUI만 실행하고 전체 타입 검사는 `not_run`으로 기록하는 별도 범위다. 전체 검사 실패를 자동으로 이 모드의 통과로 바꾸지 않는다. 검사 중 다른 빌드로 `dist`를 바꾸지 않는다. 생성 스키마나 합성 fixture의 목록 응답을 실제 설치 Native의 전체 등록 목록 검증으로 확대하지 않는다.

`bun test/verify-native-activity-live.ts`는 실제 인증과 모델 사용량을 쓰는 명시적 검사다. 임시 읽기 전용 작업 폴더에서 공개 답변·토큰·구조화된 Skill 문서 읽기·Hook 관측을 확인하고 요약만 증거 폴더에 저장한다. 일반 `bun test`에는 포함하지 않는다. 합성 시나리오의 성공과 실제 Native 표본을 구분하고, 비동기 Hook·모델별 청구 비용·모든 플랫폼 동작까지 확인했다고 확대하지 않는다.

## WWW Node Map 유지보수

시스템 구조의 실행 경계와 핵심 질문은 `src/ecosystem/model/system-map.ts`에 정의한다. 구조 ID와 파일이 실제 선언에 일치하는지 `bun test test/system-map.test.ts`로 확인한다. 개념 처리 관계는 src/ecosystem/model/ecosystem.ts의 정적 안내와 src/ecosystem/renderer/ecosystem-view.tsx의 SVG 화면으로 구성된다. 구조 변경 시 노드의 역할·근거 경로·방향 관계·후속 구분을 갱신한다. bun test test/ecosystem.test.ts로 출처 경로·관계 무결성과 검색을 확인하고, 실제 Electron에서 전환·초안 보존·노드·필터·배율을 확인한다. 정적 지도와 실시간 상태는 구분한다.

## 작업 보고서 실행과 유지보수

제목별 묶음 점검은 `node scripts/workflow.ts '{"action":"report-maintain"}'`, 실제 이전은 같은 옵션에 `"apply":true,"direct":true`를 추가한다. 병합 전 원본 JSON·HTML을 검증된 별도 사본으로 보관하고 반환한 `changes`의 원본 경로·SHA256과 entries 의미 지문·수량을 보존한다. 적용 후 전체 entry 객체·UUID 집합, 읽기 전용 재실행의 `no_changes`와 과거 UUID 읽기를 확인한다. 같은 작업·NFC 제목은 안정 파일명 한 쌍에 누적하고 앱 목록은 최신 저작 우선의 한 항목으로 표시한다. 기존 entry 의미와 원장을 보존하는 병합·중단 복원 절차는 [보고서 계약](skills/REPORTS.md), 반복 실행 지침은 [www-report](../skills/www/www-report/SKILL.md)를 따른다. 새 스킬은 `.agents/skills/www-report`의 정본 상대 링크로 발견하며 현재 세션의 자동 재로딩을 전제하지 않는다.

저자는 [작업 종료 보고서 계약](skills/REPORTS.md)에 따라 work CLI의 report action으로 서술을 저장한다. reports 서비스·sandbox iframe·독립 HTML은 같은 구조화 데이터를 사용한다. 개발 역할의 core·하네스 사건이 자동 기록을 만들며 전역 호스트 Stop 등록은 전제하지 않는다. 보고서 생성에 실패한 reportHook 결과를 검사 성공으로 숨기지 않는다.

보고서 서비스의 작업 탐색, 호스트 예외의 `requestId` 회수, Native 기존 작업 재사용은 `reports.ts`의 공통 `WORK_RECORD_JSON_LIMIT`으로 `work.json`에 8 MiB 읽기 상한을 적용한다. 개별 entry JSON 읽기·생성은 1 MiB, 단일 HTML은 2 MiB 상한을 유지한다. 누적 묶음은 JSON 16 MiB·최대 2000 entries, HTML 32 MiB로 제한하며 원장과 보고서의 정규 파일·심볼릭 링크 거부·JSON 검증 경계도 유지한다. 상한을 넘은 원장은 보고서 목록에서 경고와 함께 제외하고, 접수 ID 회수에서는 건너뛰며, Native 등록에서는 저장 실패로 거부한다. 기존 이력을 줄여 우회하지 않는다.

집중 검사 위치는 test/workflow-reports.test.ts, test/report-service.test.ts, test/workflow-work.test.ts, test/workflow-development.test.ts다. scripts/verify-reports.ts는 실제 Electron과 합성 Native로 리포트 IPC·화면 전환을 확인한다. 보고서 HTML은 좁은 화면·키보드·모션 축소·인쇄를 별도로 확인한다.

Native 자동 보고서의 집중 검사는 test/native-report-input.test.ts, test/native-reports.test.ts, test/report-judge.test.ts다. 실제 별도 subprocess 프로토콜·판단 거부·타임아웃·취소·큐·중복·재시작을 검사한다. scripts/verify-reports.ts는 실제 Electron에서 합성 Native 종료→합성 판단 subprocess→저장→sandbox iframe 표시를 확인한다. 실제 모델의 필요/생략 판단은 별도 실행 증거로 구분하며 합성 실행으로 판단 품질을 입증하지 않는다. probe에서는 자동 판단이 기본으로 꺼지고 WWW_PROBE_NATIVE_REPORTS=1일 때만 켠다. 판단 바이너리 주입은 probe 모드에서만 허용한다.

실제 모델 검사는 `bun test/verify-native-report-live.ts`로 명시 실행한다. 별도 읽기 전용 Codex 판단에 인사와 설계의 합성 공개 답변을 전달하고 각각 생략·저장 결과와 실제 생성된 보고서를 확인한다. 인증·모델 사용량을 사용하는 검사이며 일반 bun test에는 포함되지 않는다. 합성 Electron 연결 검사와 별도 검증 시도로 work.json에 연결한다.

독자용 보고서 확장은 narrative.reader를 사용한다. story와 요구별 결과·검사 내용은 실제 입력과 원장에 근거하고 누락은 null/빈 배열로 남긴다. 기존 fields와 과거 JSON/HTML은 유지한다. 파싱·저장·완료 이력·Native 큐 보존을 함께 검사한다. report-view의 raw details에만 긴 식별자·명령·당시 적용성 요약을 보존하며, 실제 자료가 잘렸을 때만 생략을 알린다. scripts/verify-reports.ts는 실제 iframe의 report-story 본문과 양수 box 높이를 확인한다. 동일 HTML의 주기 갱신은 프레임을 다시 로드하지 않고, 현재성 때문에 HTML이 바뀌면 갱신해 본문과 배너가 어긋나지 않게 한다.

## 자연스러운 진행 설명과 공개 추론 요약

`src/codex/model/native-chat.ts`의 params 함수를 main 프로세스의 `src/session/main/native-session.ts`가 실제 `thread/start`·`turn/start`에 사용한다. 스레드의 `developerInstructions`에 한국어 진행 설명 지침을 더하고 턴에서 `summary: "detailed"`를 요청한다. cwd와 text 입력 구조를 보존하고 새 대화·재개에 Bypass(`danger-full-access`·`never`)를 적용하며 baseInstructions·모델·effort·전역 설정은 바꾸지 않는다. 로컬 codex-cli 0.167.2 생성 스키마에서 해당 필드를 확인했다.

`bun test test/projection.test.ts test/native-chat.test.ts test/native-activity.test.ts test/input.test.ts test/native-report-input.test.ts`로 실제 main params 배선, 공개 요약 lifecycle·섹션·중복·snapshot·잘못된 입력·턴 격리·종료·절단과 기존 경로를 검사한다. `test/fixtures/fake-app-server.ts`는 기존 MODE에 공개 summary와 private sentinel 사건을 추가해 Electron probe에서 공개 요약 표시와 원문 미노출을 점검할 수 있게 한다. 합성 fixture·투영 검사와 실제 Native의 설명 빈도·요약 제공, 실제 DOM 확인은 구분해 기록한다. 이번 변경 자체가 새 실제 GUI·Native 검증 완료를 뜻하지 않는다.

## 오픈소스 채팅 통합 검증

Chat은 Ovis revision d505c75e26c54f31573057d1e9aa431ecc56677f의 행 상태·입력·인용 처리를 WWW에 맞게 개작한다. 코드와 라이선스 고지는 docs/third-party/ovis.md에 둔다. 전체 Herdr PTY runtime으로 이주한 것은 아니다. Markdown/GFM 의존성은 package.json과 lockfile의 고정 버전을 따른다.

집중 검사는 bun test test/chat-state.test.ts test/conversations.test.ts test/projection.test.ts test/input.test.ts다. Native thread/list/read/resume/turns/list 필드는 설치된 codex app-server generate-json-schema 결과와 대조한다. 새 프로토콜이 없으면 응답을 꾸며 완전 복원으로 표시하지 않는다.

`src/session/main/native-lifecycle.ts`는 각 `src/session/main/native-session.ts`가 사용하는 연결별 thread 준비와 대기 승인의 수명주기를 소유한다. idle 프로세스 종료 뒤에는 새 연결에서 read/resume를 마치고 다음 요청을 보내며, 실행 중이거나 전송 결과가 불확실한 변경은 자동 재전송하지 않는다. `test/native-lifecycle.test.ts`는 복원 실패·stale 응답·실제 stdio 재시작과 승인 ID 재사용·서버 해소 경계를 검사한다. 승인 token은 해당 세션에서 발급하고 세션 접두부와 함께 최상위 사건 필드로 게시하며 preload·renderer의 응답 API가 해당 카드의 token을 그대로 돌려준다.

재연결의 `conversation/reconnected`는 이력을 교체하는 scoped snapshot이다. renderer가 실제 사용하는 `src/chat/model/chat-state.ts`의 `reduceConversationEvents`로 bootstrap·대화 전환 큐·일반 수신을 함께 처리한다. transcript 교체와 활동 상태 초기화는 다른 수명주기이며 같은 연결의 대화 전환에서는 활동 중복 억제 상태를 보존한다. `test/chat-state.test.ts`와 `test/activity-sidebar.test.ts`는 오래된 marker·연결/선택 경계·낮은 seq의 새 live·과거 Hook turn 재수신을 검사한다. metadata가 모두 같은 동일 turn의 완료→시작은 새 실행과 재전송을 프로토콜만으로 구분할 수 없어 수신 lifecycle 전이를 수용한다.

`node scripts/verify-chat.ts --command-cards`는 같은 Electron 하네스에서 명령 카드·원문 전환·클립보드·폭별 레이아웃까지 실행하고 scope를 명시한 summary.json을 남긴다. 기본 실행의 후속 재연결·승인·프로젝트 시나리오는 생략하지 않고 그대로 유지하며, 제한 실행의 통과로 그 후반부를 검증했다고 쓰지 않는다.

node scripts/verify-chat.ts는 빌드된 실제 Electron을 고립 profile과 cwd에서 실행하고 외부 CDP로 저장 대화·Markdown·코드복사·인용·대화별 상태·동일 thread 후속 요청·승인·중단·앱 재시작을 조작한다. 서버는 test/fixtures/chat-ui-app-server.ts의 합성 stdio subprocess다. 성공·실패 원문과 화면은 .www/evidence/chat-ui-*에 저장하며 실제 모델·Windows·IME 실기로 확대하지 않는다. 실행 전에 npm run build를 수행하고 검사 중 다른 빌드로 dist를 바꾸지 않는다.

## Chat 표시 변경의 확인

macOS의 답변 링크 동작은 빌드 후 `node scripts/verify-chat.ts --chat-link-window-only`로 확인한다. 격리한 Electron에서 일반 클릭, 웹·로컬 HTML·PNG 별도 창, 파일 누락 안내와 원래 대화의 초안·스크롤을 대조한다.

빌드 후 `node scripts/verify-chat.ts --session-evidence-only <Bun 전체 성공 로그 경로>`로 격리한 Electron에서 405개 요청의 페이지 이동·재시작, 압축 기록 범위와 세션 전환, 전체 출력과 마지막 8줄의 TEST 표시를 대조한다. 입력은 공개해도 되는 테스트 결과만 사용한다. `--named-tests-only`는 이전 요청 선택과 신규 요청 전환을 검사한다.

하네스 작업판은 빌드 후 `node scripts/verify-chat.ts --work-panel-only`로 검사한다. 격리한 WWW 작업 공간에서 공식 검증 근거를 만든 뒤 관련 입력을 바꾼다. 실제 Electron 상세 실행 모니터의 고정 검증 영역, 대화 전환과 재시작 복원, Native 프로토콜 표본의 다음 입력에서 작업·현재 과제·지문과 읽기 실패 시 상태를 확인한다.

Chat 카드·본문·모니터 변경은 `bun test test/command-preview.test.ts test/projection.test.ts test/input.test.ts test/native-activity.test.ts`로 집중 검사한다. `node scripts/verify-chat.ts`는 별도 임시 원장과 합성 서버를 실제 Electron에 연결해 복원·입력·긴 본문·명령 카드·창 배치를 확인한다. `node scripts/verify-native-activity.ts --ui-only`는 별도 합성 서버로 Skill·Hook·턴 선택과 표시를 확인한다. 실제 Native 사건의 관측은 `bun run test/verify-native-activity-live.ts`로 분리하며 인증과 모델 사용량이 필요하다. CDP 키·composition 합성은 실제 OS 한국어 IME·Windows 실기를 대신하지 않는다.

WWW 디자인 역할의 계약은 `agents/www-design/AGENT.md`, 상태·토큰 정본 안내는 `docs/design-system.md`다. 호스트 자동 등록·활성화는 문서 존재와 별도로 검증한다.

### 복구 가능한 Native 프로토콜 경고

`transport/error`는 잘못된 JSON 한 줄의 `protocolError`로도 발생한다. `rpc.ts`는 그 줄을 경고하고 같은 연결의 후속 줄을 계속 처리하므로 이를 EOF로 해석하지 않는다. 화면은 통신 경고를 남기되 진행 중 턴·명령을 종료시키거나 새 턴의 출력을 막지 않는다. 실제 연결 종료는 `transport/closed`, 턴 종료는 해당 `turn/completed`로 구분한다. 이 경계는 projection과 native-activity의 회귀 테스트가 함께 확인한다.

## WWW 전용 흐름과 Hook 진단

`src/activity/model/www-activity.ts`의 정본 목록은 역할 둘·스킬 여섯이다. renderer가 선택 workspacePath를 활동 투영에 넘기며, 구조화 read 경로를 cwd와 함께 해당 저장소 안에서 식별한다. unknown으로 분류된 단일 리터럴 cat(여러 파일 인자 가능)은 약한 command_reference로만 보존한다. 셸 연쇄·확장·리디렉션·검색·문자열 언급은 거부한다. 읽기 명령 관측은 개별 파일 읽기나 실제 적용의 성공을 뜻하지 않는다.

집중 검사에는 `bun test test/www-activity.test.ts test/www-activity-view.test.ts test/native-activity.test.ts`를 사용한다. `scripts/verify-native-activity.ts --ui-only`의 실제 Electron probe는 WWW 역할 참조·스킬 읽기, 일반 활동의 기본 접힘, Hook의 신뢰 검토 사유를 확인한다. 합성 Hook이므로 현재 플러그인 신뢰 상태의 실제 원인은 별도 Native probe로 확인한다.

HookRunSummary의 statusMessage와 entries 중 error/warning/stop만 제한된 진단에 포함하며 context 등 지침은 표시하지 않는다. `plugin contents changed; hook approval required`는 실제 Native에서 신뢰 게이트가 실행 전에 거부한 경우로 관측됐다. 설치·enabled와 현재 내용에 대한 trust는 별도다. 전역 trust hash를 제품이 자동 변경하거나 보안 검토를 우회하지 않는다.

상세 모니터의 반복 Hook handler 상태는 `bun test test/native-activity.test.ts test/activity-sidebar.test.ts test/www-activity.test.ts`로 검사한다. 더 새로운 숫자·ISO 시작 시각, 지연 완료·복원·다른 턴·세션과 시각 없는 모호한 사건을 구분하며 최신 상태를 호출 횟수로 세지 않는다. 이 합성 사건 검사는 실제 설치 Native·GUI·플러그인 신뢰 수용과 별도다.

## 코드 설계도 생성과 검사

`node scripts/generate-architecture.ts`는 현재 WWW TypeScript의 실제 모듈 참조와 파일·행·원문·내용 해시를 `src/architecture.generated.json`에 생성한다. `--check`는 소스를 바꾸지 않고 생성 자료가 현재 소스와 일치하는지 확인한다. `npm run www-map:publish`는 기기별 개발 DB에도 지도를 발행할 때 사용한다. `npm run build`는 JSON의 현재성을 검사하고 새 배포 DB를 생성해 무결성과 지도 일치를 확인한다. 기존 개발 체크아웃은 [업데이트 전 백업 절차](specs/ecosystem.md)를 따른다. 생성 JSON을 손으로 수정하지 않는다. 구조 ID 계약·등록 검사·분석 범위와 한계는 [코드 설계도](CODE_BLUEPRINT.md)에 설명한다.

지도에 포함되는 코드 편집 후에는 `node scripts/generate-architecture.ts`, `bun test test/architecture.test.ts test/architecture-tree.test.ts test/architecture-contract.test.ts test/architecture-harness.test.ts test/ecosystem.test.ts`, `npm run typecheck`, `npm run build`를 실행한다. `node scripts/verify-architecture.ts`는 빌드된 실제 Electron에 CDP로 연결해 정본 root 직계 자식·균일 노드·질문별 담당 코드 이동·사이드바 접기와 64px 레일·지도 면적·선택 요약·명시적 상세 열기·탐색 복구·구성/의존 보기·방향별 참조 강조·대화 세션 역할/구성/담당 코드·3단계 branch/leaf 선택·요구 ID 검색·ancestor 복귀·실제 키보드·참조 근거·배율·drag·860/760px 좁은 화면을 검사하고 `.www/evidence/architecture-*`에 JSON과 PNG를 남긴다. 먼저 현재 소스 snapshot을 대조하므로 편집 후 재생성을 생략하면 실패한다. `node scripts/verify-ecosystem.ts`는 별도 생태계 안내와 기존 대화 초안·읽기 위치 보존을 확인한다. Native는 합성 fixture이며 실제 모델·계정 검증과 구분한다.

GUI 프로세스와 루프백 디버깅 포트를 허용하는 데스크톱 실행 환경이 필요하다. 포트·프로세스 권한이 제한된 자식 샌드박스에서 실패하면 해당 원문과 증거 경로를 보존하고 허용된 부모 실행 환경에서 검사를 이어간다. 정적 테스트·타입 검사만으로 Electron 시나리오를 통과했다고 기록하지 않는다.


구조 변경 시 `docs/architecture/structure.json`의 안정 ID·단일 부모와 정확한 허용 의존을 갱신한다. 파일 이동 시 책임이 같으면 ID를 유지하고 새 구현 파일은 실제 선행 JSDoc에 구조 ID와 요구 ID를 선언한다. 같은 책임의 여러 파일 등록도 허용한다. 새 요구는 `docs/specs/architecture.md` catalog에 추가하고 실제 테스트에 검증 선언을 연결한 뒤 공식 generator로 snapshot을 갱신한다. JSON을 손으로 꾸미거나 미등록 fallback을 두지 않는다.

`npm run check:architecture`와 전체 check는 계약 오류·stale 지도를 읽기 전용으로 차단한다. typed 저작 하네스도 사전 계약 관찰과 사후 실패를 연결하며 같은 invocation에서 등록 표식을 삭제해도 검사를 생략하지 않는다. 검사는 매번 신뢰된 하네스 설치 위치의 checker/generator를 별도 프로세스에서 읽고 대상 root를 명시적으로 전달한다. 저작 전 import cache나 검사 대상 저장소의 checker를 실행하지 않으며 주입 runCommand도 이 검사를 대신하지 않는다. 기존 source 정책·strict 타입·파일별 BoxBox 검사는 유지한다. 선언 연결의 존재는 테스트 실행 결과가 아니며 GUI 검증은 실제 Electron 실행 증거가 필요하다.

### 생성 snapshot의 개발용 BoxBox 설치 계약

코드 설계도 snapshot은 개발·빌드 시 설치된 BoxBox 공개 launcher의 project mode를 조회한다. OFF이면 외부 align/check 없이 결정적 JSON으로 생성하며, enabled이면 공개 CLI로 canonical 직렬화한다. 앱 runtime이나 work/report writer의 의존성이 아니다. 새 머신에서는 BoxBox 설치, 기존 프로젝트 JSON 승인 근거 복구, `.www/development.local.json` 설정이 먼저 필요하다. 모든 mode에서 설치·Node/CLI/runtime/package·기존 registry 출처를 검증한다. 설치·설정·승인 근거·mode 조회가 잘못되면 실패하며 OFF로 간주하지 않는다.

기존 `boxboxNode`·`boxboxLauncher`를 유지하고 같은 로컬 설정에 `architectureCanonical` 객체를 추가한다. `runtime`은 설치 launcher의 상위 `runtime.json`, `cli`는 그 runtime의 실제 `cli` 경로다. `cliSha256`은 그 공개 CLI 파일의 SHA-256, `version`은 설치 package.json의 버전, `nodeVersion`은 고정 Node의 `--version` 출력이다. 최초 설정은 머신 설치를 직접 확인해 명시적으로 작성한다. 경로·Node 패치·승인 SHA를 제품 소스에 고정하지 않는다. generator는 launcher/runtime 연결, runtime의 node/cli, 실제 Node 버전, package 버전과 CLI SHA를 대조한다.

`architectureCanonical.registry`에는 기존 `.boxbox/examples.jsonl`, `.boxbox/conventions.jsonl`, `.boxbox/decisions.jsonl`, `.boxbox/rules/json-scalar-fields.md` 네 파일의 전체 SHA-256만 넣는다. 새 승인 기록을 만들어 채우는 절차가 아니다. 실제 승인 변경 후에는 변경 이유와 원래 승인 증거를 확인하고 네 파일을 다시 읽어 로컬 pin을 갱신한다. TS 승인 추가도 공유 JSONL 전체 SHA를 바꾸므로 `승인 근거가 바뀌었습니다` 오류가 날 수 있다. 이 경우 JSON 승인이 새로 필요하다고 추측하거나 검증을 생략하지 않고 승인 이력과 설치·설정을 대조한다.

OFF에서 write/check는 JSON 값·속성 순서·결정성과 소스 현재성을 검증한다. 현재 snapshot의 의미와 순서가 같으면 기존 bytes를 보존하고, 달라지면 순수 generator의 2-space JSON을 생성한다. 오래된 snapshot은 check가 거부한다. 기존 snapshot은 Buffer→UTF-8→Buffer 왕복으로 원본 bytes를 확인하며 잘못된 UTF-8은 direct 생성·write·check 모두 원본을 보존하고 실패한다. 정상 U+FFFD는 보존한다. UTF-8이 유효한 BOM·잘못된 JSON은 check에서 거부하고 명시 write에서 재생성한다. 외부 형식 검사는 disabled이며 PASS가 아니다. 실설치 OFF는 테스트에서도 켜지 않으며 enabled canonical은 격리 fake CLI subprocess 회귀로 구분해 검증한다.

enabled의 write/check는 동일 논리경로 `src/architecture.generated.json`의 격리된 staging에서 공식 `align --dry-run`, `align`, 재차 `align`의 바이트 fixed point, `check --source`를 사용한다. JSON 프로젝트 승인 proof와 syntax valid, misaligned/refused 0, 값·속성 순서 보존을 모두 확인한다. check는 최종 파일을 쓰지 않고 write는 모든 검사 후 atomic rename한다. 실패·stale·도구 누락·승인 drift에서는 원본이 유지된다. 외부 프로세스의 마지막 순간 쓰기를 OS compare-and-swap으로 직렬화하지는 않으므로 검사 중 다른 저작·빌드로 snapshot을 바꾸지 않는다.

### 새 작업·보고서 JSON 최초 출력

`docs/architecture/work-output.json`의 version 1 정책은 `boxbox-scalar-columns-v1`, `docs/work/**/*.json`, 실제 답변 참조 `approvalRef`만 받는다. 정책 부재는 다른 저장소의 기존 plain JSON 출력을 유지한다. 잘못된 값·추가 필드·정책 경로의 심볼릭 링크는 저장 전에 실패한다. `approvalRef`는 결정의 참고 위치이며 런타임 승인 생성이나 승인 원본 검사 기능이 아니다.

`scripts/workflow/work-json.ts`는 새 WorkRecord revision·신규 WorkReport 의미 객체만 처음 직렬화한다. JSON.stringify를 한 번 실행한 fresh 데이터에서 native escaping·속성 순서·생략·배열 null·오류 의미를 유지하며 같은 객체의 연속 scalar 세 행 이상만 인코딩된 key의 공식 폭으로 출력한다. 런타임에 BoxBox CLI·registry·설치 설정은 필요하지 않다. 공식 CLI와의 바이트 golden은 개발 검증이다. 기존 entry의 의미와 실제 변화 없는 원장은 보존하며 read/list/dedupe는 정본 JSON을 다시 쓰지 않는다. 명시 report-maintain 병합은 원본 백업과 의미 대조 뒤 schema2 묶음으로 이전하고 누락·낡은 파생 HTML을 복구한다. work 반환의 `rawSource`는 저장 원문이며 검증 대상 snapshot인 `source`와 구분한다. 신규 보고서는 최종 padding을 포함한 JSON 1 MiB·HTML 2 MiB 검사 후 게시한다. `.www` 사건·session·Native job metadata와 구조 snapshot의 개발용 공식 CLI 생성 경로는 각자의 기존 계약을 유지한다.

### BoxBox 재발 시 질문과 실행 순서

먼저 기존 proof와 실제 답변·고정 제안의 SHA를 확인한다. 전체 파일의 `check --source`에서 SUGGEST 구조 사전조건, unsupported/REFUSE, 정확 key/file 승인 누락, 도구 오류를 나눠 기록한다. 승인된 Write 범위의 압축 멤버 등 구조 정리를 먼저 수행한 뒤 다시 검사한다. 새 승인이 필요한 경우 고정 positive/counterexample과 정확 key·파일의 기존 승인 대비 delta만 질문한다. 실제 answer 참조를 보존하고 백업·등록 후 whole-file proof가 완전한 파일에만 공식 dry-run → Align → 보존 확인 → fixed point → source check를 적용한다. NO_GROUPS는 source/native 대조로 기록하며 Align 거부를 통과로 쓰지 않는다.

이미 승인한 v1을 재질문하거나 JSON을 중복 승인하지 않는다. 같은 key의 다른 파일도 자동 확대하지 않는다. 미승인 TS shape는 원문을 유지하고 delta로 남긴다. 이 저장소 변경은 설치본·전역 Skill 배포를 뜻하지 않는다. 실제 통합 테스트는 성능 기준과 실행 budget을 구분한다. `architecture-harness.test.ts`의 canonical generator·공식 CLI 왕복은 일반 통합 사례에 60초, 기존 장기 subprocess 사례에 120초를 주며 실제 시간과 실패 원문을 함께 기록한다.


제품 검증 `bun test test/work-json.test.ts --timeout 300000`은 직렬화·정책·크기 제한·원장과 보고서 보존의 제품 테스트 12개를 실행하며 외부 BoxBox CLI를 호출하지 않는다. v1 28키·86쌍의 공개 proof, 고정 Git 승인 bytes, 격리 복사본의 dry-run·Align·재Align·source check와 pinned CLI golden 비교 4개 시나리오는 `test/boxbox/work-json.test.ts`에 보존하며 `npm run test:boxbox`로 별도 실행한다. 이 명령은 프로젝트 mode가 off이면 disabled·비성공 종료로 실행을 거부한다. 실제 외부 검사는 로컬 개발 설치가 필요하며, 기존 실패나 미실행을 제품 검사 PASS로 대체하지 않는다. v3 고정 제안·질문은 미승인 자료로 읽고 현재 source와 다른 key/file은 별도 addendum으로 남긴다.

`node scripts/verify-reports.ts`는 strict 검사 다음 제품 직렬화·보고서 테스트를 직렬로 실행하고 실패를 전파한 뒤 관련 집중 검사·빌드·Electron probe를 수행한다. 외부 BoxBox 실도구 검사는 이 경로와 semantic.log에 포함되지 않으며 별도 `npm run test:boxbox` 범위다. 현재 제품 의미 테스트의 테스트별 예산은 300초, 자식 실행 예산은 900초다. runtime fixture의 개발 설정 부재, package runtime 의존성 및 main/preload/renderer bundle의 개발 CLI 경로 부재를 확인하고 Electron child PATH에는 Node와 git만 노출한다. 기존 fixture 보고서 bytes·legacy 원장 bytes/inode/mtime·no-op 원장의 재기록 여부를 실측하며 GUI 시작 실패는 원문과 prechecks를 보존하고 미확인으로 남긴다.

## 빌드 버전과 배포

`npm start`의 main·renderer에는 같은 Git 기반 `0.1.n` 빌드 식별이 주입된다. `npm run version:info`, `npm run release:verify`, macOS arm64의 `npm run release:package`와 CI 전용 `npm run setup:ci`의 사용·설치 전제·제한은 [릴리즈 안내](RELEASING.md)를 따른다. 빌드는 구조 snapshot 생성 후 소스 digest를 잡고 `dist/build-info.json`을 남긴다. 개발 중 dirty 빌드는 허용하며 정식 패키징은 거부한다.

## Code Map 건전성 측정

- 각 개발 사본에서 `npm run health:install`로 저장소 전용 post-commit 훅을 설치한다. 다른 훅과 사용자 정의 hooksPath는 덮어쓰지 않는다. 훅은 커밋된 Git 객체만 읽어 `.www/health-history.json`을 교체한다. 검사 실패가 이미 생성된 커밋을 되돌리지는 않는다.
- `npm run health`와 개발 앱의 건전성 새로고침은 작업본도 비교한다. Git에서 무시한 미추적 파일은 제외한다. `npm run build`는 현재 HEAD에서 도달 가능한 이력을 읽고 HEAD 트리를 대조한 뒤 `dist/health-history.json`을 포함한다.
- Git 관리 디렉터리의 `www-health-cache.json`에 커밋별 점수와 기준·HEAD·작업본의 파일 분석 결과를 보관한다. 경로와 Git 객체가 같은 파일은 분석을 재사용하고, 첫 부모 이력과 표본이 같은 커밋은 점수를 재사용한다. 고정 표본의 기준점과 변경된 작업본은 다시 평가한다.
- 기준 커밋에서 한 작업이라도 표본을 평가하지 못하면 그 표본을 물려받은 커밋의 점수도 다시 계산한다. 최초 실행, 캐시 손상, 분석 코드나 TypeScript 버전 변경 시 전체 계산한다. 얕은 복제는 캐시 없이 보이는 이력만 계산한다. `npm run health -- --full`로 캐시를 읽지 않고 다시 만들 수 있다.
- 결과에는 커밋 ID, 첫 부모, 제목, 시각, 변경 경로와 집계가 담긴다. 소스 본문과 작성자 이메일은 담지 않는다. 배포본에도 커밋 제목과 경로가 포함되므로 배포 전에 공개 범위를 확인한다.
- 테스트는 `bun test test/architecture-health.test.ts test/health-view.test.tsx test/workspace-conversation-stream.test.ts`, Electron 연결은 빌드 뒤 `node scripts/verify-architecture.ts`로 확인한다.

### Work 화면과 실행 경계 확인

`bun test test/work-*.test.ts test/work-*.test.tsx test/native-session.test.ts`로 작업 조회·버전 충돌·연결·실패 재실행을 확인한다. W-24는 테스트 전용이다. 실행 확인은 별도 사용자 프로필과 격리된 작업 원장을 사용한다. 대화 연결과 결정 검토, 재실행의 네이티브 확인을 구분하고 취소 뒤 원장이 바뀌지 않았는지 확인한다. 실제 실행은 승인된 개별 Bun 또는 Node 테스트 파일만 지원한다. 단순 탐색으로 실행 권한이 부여되지 않는다.
