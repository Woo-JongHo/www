# 검증 기록

<a id="attempt-63d0ac81-15f5-47b6-88e3-861390e441ff"></a>
## 검증 시도 — 2026-12-29T08:02:46.063Z

- 시도 ID: `attempt-63d0ac81-15f5-47b6-88e3-861390e441ff`
- 실행 시각: 2026-12-29T08:02:34.161Z ~ 2026-12-29T08:02:46.063Z
- 명령과 인자: `["~/.bun/bin/bun","test","test/workspace-selection.test.ts","test/native-session.test.ts","test/context-history.test.tsx"]`
- 명령 결과: 정상 종료, 종료 코드 0, 신호 없음
- 검증 시도 결과: 통과
- 실행기: 실제 자식 프로세스
- 관련 기준: `AC-1`, `AC-2`
- 소스 HEAD: `6a471c74d2fef6ccfee51456a9d6500a268523cf`
- 검증 입력: `build.ts`, `docs/ARCHITECTURE.md`, `docs/DEVELOPMENT.md`, `docs/architecture`, `package.json`, `scripts`, `src`, `test`
- 소스 식별: `f8ac54601a8e9a2a7a21d8d90419497d59b4763244f7fe5ab600ad4f50bc60d0`
- 기준 정의 식별: `6a0ed12147eff563d69305b0aca429620ffa194712b460dabfb39ec9ea27fe29`
- 검증 중 소스 유지: 확인
- 검증 중 실행 환경 유지: 확인
- 출력 크기: stdout 100바이트, stderr 15081바이트
- 실행 원문: 보관하지 않음
- 한계: 선언한 입력과 기준만 검사한다. 명령 종료와 기준 연결의 적절성은 별도 검토하며 현재 적용 여부는 소스·기준·실행 환경을 다시 대조한다.

<a id="attempt-59b5ded2-aa56-4667-9cee-2f25b5535522"></a>
## 검증 시도 — 2026-12-29T08:02:53.146Z

- 시도 ID: `attempt-59b5ded2-aa56-4667-9cee-2f25b5535522`
- 실행 시각: 2026-12-29T08:02:48.557Z ~ 2026-12-29T08:02:53.146Z
- 명령과 인자: `["~/.hermes/node/lib/node_modules/npm/bin/npm-cli.js","run","build"]`
- 명령 결과: 정상 종료, 종료 코드 0, 신호 없음
- 검증 시도 결과: 통과
- 실행기: 실제 자식 프로세스
- 관련 기준: `AC-3`
- 소스 HEAD: `6a471c74d2fef6ccfee51456a9d6500a268523cf`
- 검증 입력: `build.ts`, `docs/ARCHITECTURE.md`, `docs/DEVELOPMENT.md`, `docs/architecture`, `package.json`, `scripts`, `src`, `test`
- 소스 식별: `f8ac54601a8e9a2a7a21d8d90419497d59b4763244f7fe5ab600ad4f50bc60d0`
- 기준 정의 식별: `3e25a2825920ed0a33545c59e411d13782e8995f0a43ca8dd707079d2dedc0c2`
- 검증 중 소스 유지: 확인
- 검증 중 실행 환경 유지: 확인
- 출력 크기: stdout 189바이트, stderr 552바이트
- 실행 원문: 보관하지 않음
- 한계: 선언한 입력과 기준만 검사한다. 명령 종료와 기준 연결의 적절성은 별도 검토하며 현재 적용 여부는 소스·기준·실행 환경을 다시 대조한다.

## 보충 검사

- 구조 지도 생성 후 npm run check:architecture, npm run check:source, npm run typecheck 통과. 소스 정책 대상 TypeScript 369개. 컴파일러 두 프로젝트 모두 오류가 없었다.
- 구조 생성 모드·테스트 실행기·작성 하네스·검사 화면·전환 큐·Git 조회 6개 파일의 Bun 검사 66개 통과. 원문은 .www/evidence/clean047/tools에 있다.
- Electron 프로젝트 탐색, 세션, 활동 화면은 합성 Native로 통과했다. 시각 변환 함수의 최종 위치 조정 전 실행한 결과다. 원문은 .www/evidence/clean047/electron에 있다. 실제 계정과 Windows는 검사하지 않았다.
- 실제 BoxBox 런처에서 auto를 확인했다. 기존 파일 전체의 정렬 제안이 남고 workspace-app.tsx의 일부 규칙은 다른 파일 범위에만 승인되어 일괄 적용하지 않았다.

### 최종 위치 조정 후 Electron 재검사

합성 Native와 실제 Electron으로 네 검사를 모두 통과했다. 원문은 .www/evidence/clean047/electron-final 및 .www/evidence/clean047/overflow에 있다.

- node scripts/verify-home.ts --project-navigation-only
- node scripts/verify-sessions.ts
- node scripts/verify-native-activity.ts --ui-only
- node scripts/verify-chat.ts --transition-overflow-only

사건 2,001건을 받은 뒤 자동 재전송 없이 같은 대화를 다시 열었다. 초안이 유지됐고 사용자가 명시적으로 다시 보낸 요청만 한 번 접수됐다.

### 전체 검사와 한계

- 작업 범위 갱신 이전에 시작한 검사는 요청 ID가 달라져 원장에 수용되지 않았다. 이후 최종 소스 대상으로 검사를 새로 실행했다.
- 기본 실행 환경에서 npm run check는 격리 이슈 검사 9건이 상속된 GIT_CONFIG_COUNT를 거부했다. 저장소와 전역 설정은 그대로 두고 자식 프로세스에서만 GIT_CONFIG_COUNT와 GIT_CONFIG_KEY_0부터 9, GIT_CONFIG_VALUE_0부터 9를 제외했다. 해당 두 파일의 14건을 재검사한 뒤 같은 환경에서 npm run check 전체를 다시 실행했다.
- 최종 종료 코드 0. Bun 1,904건과 Node 278건 전부 통과. 환경·구조·소스·워크플로·타입 검사와 빌드 통과. 최종 지도 지문 2f304c43888c6a44e0eb8dc9c7935b0ff3972626556f61b0f84699f2de07a6cd. 원문은 .www/evidence/clean047/final-check, git-isolation, clean-check에 보존했다.
- 독립 읽기 전용 정적 검토에서는 전환과 입력 동작의 회귀가 발견되지 않았다. 이후 압축 시각 함수의 위치를 공용 계약으로 조정했고 auto 설명을 개발 안내에 반영했다. 공식 검토 실행은 소스와 문서의 외부 전송 승인 부재로 자동 심사에서 거부됐다. 공식 완료 판정은 보류한다.
