# 검증 기록

- 집중 렌더 검사 `bun test test/chat-state.test.ts`: 48개 통과. `npm run typecheck`, `npm run check:source`, `npm run build -- --verification`도 통과했다.
- `node scripts/verify-chat.ts --named-tests-only`: 실제 Electron과 합성 Native에서 특정 과거 요청의 관측 결과, 승인 분할 중복 방지, 대화 전환 및 복귀를 확인했다. 직접 실행 증거: `.www/evidence/chat-ui-1SIic6/summary.json`. 공식 작업에도 `TURN-TEST`, `TURN-TEST-RETURN`을 연결했다.
- `node scripts/verify-chat.ts --work-verification-only`: 실제 Electron에서 현재 근거와 과거 이력 분리를 확인했다. 직접 실행 증거: `.www/evidence/chat-ui-zs1aDG/summary.json`. 공식 작업에도 `WORK-EVIDENCE-UNCHANGED`를 연결했다.
- 저작 하네스는 최종적으로 `exit 1`이다. 현행 BoxBox `check` 모드에서 변경한 TypeScript 파일 6개에 미정렬이 있다. 동일 설치본과 추적 중인 규칙으로 분리한 HEAD 기준선과 현행 소스를 비교한 미정렬 그룹은 `verify-chat.ts` 57→59, `transcript-view.tsx` 2→3, `transcript.tsx` 1→1, `workspace-app.tsx` 10→11, `chat-state.test.ts` 1→4, `chat-ui-app-server.ts` 20→20이다. 기능 검사 통과와 저작 하네스 통과를 구분한다.
- 실제 모델의 대화 응답 생성이나 Windows·OS IME는 이 검사 범위가 아니다.

<a id="attempt-52535470-bde0-4027-bc63-1c5226a0cb87"></a>
## 공식 요청별 테스트 검사

`node scripts/verify-chat.ts --named-tests-only` 종료 코드 0. `TURN-TEST`, `TURN-TEST-RETURN` 통과. 검사 대상 소스, 실행 환경, 시도 기록은 `work.json`의 같은 실행 ID에서 확인한다.

<a id="attempt-de43a859-f4dd-4b68-91e0-e811616cd11d"></a>
## 공식 작업 검증 회귀 검사

`node scripts/verify-chat.ts --work-verification-only` 종료 코드 0. `WORK-EVIDENCE-UNCHANGED` 통과. 검사 대상 소스, 실행 환경, 시도 기록은 `work.json`의 같은 실행 ID에서 확인한다.

<a id="attempt-3bc8e8e5-bffe-422f-a4b1-46dd25e315ea"></a>
## 검증 시도 — 2026-12-26T19:48:56.441Z

- 시도 ID: `attempt-3bc8e8e5-bffe-422f-a4b1-46dd25e315ea`
- 실행 시각: 2026-12-26T19:48:46.086Z ~ 2026-12-26T19:48:56.441Z
- 명령과 인자: `["/opt/homebrew/Cellar/node@22/22.22.3/bin/node","scripts/verify-chat.ts","--named-tests-only"]`
- 명령 결과: 정상 종료, 종료 코드 0, 신호 없음
- 검증 시도 결과: 통과
- 실행기: 실제 자식 프로세스
- 관련 기준: `TURN-TEST`, `TURN-TEST-RETURN`
- 소스 HEAD: `dafc2b986a9ecbc072ddc51ba13a071b5a687e24`
- 검증 입력: `build.ts`, `docs/ARCHITECTURE.md`, `docs/DEVELOPMENT.md`, `docs/PRODUCT.md`, `docs/skills/WORKFLOW.md`, `docs/specs/chat.md`, `package.json`, `scripts/verify-chat.ts`, `src`, `test/chat-state.test.ts`, `test/fixtures`, `tsconfig.json`, `tsconfig.tools.json`
- 소스 식별: `c16a867af80bc5a650853ae259cade975a045bfa61f2f6b403d82849220fe80e`
- 기준 정의 식별: `52fba065babafd552aec43e2fda9fe6e6ed53af3d530ceccdd8dbb4bc992160e`
- 검증 중 소스 유지: 확인
- 검증 중 실행 환경 유지: 확인
- 출력 크기: stdout 2394바이트, stderr 169바이트
- 실행 원문: 보관하지 않음
- 한계: 선언한 입력과 기준만 검사한다. 명령 종료와 기준 연결의 적절성은 별도 검토하며 현재 적용 여부는 소스·기준·실행 환경을 다시 대조한다.

<a id="attempt-9b5e3757-0054-4cf8-b6dd-a0cad64e39af"></a>
## 검증 시도 — 2026-12-26T19:49:33.571Z

- 시도 ID: `attempt-9b5e3757-0054-4cf8-b6dd-a0cad64e39af`
- 실행 시각: 2026-12-26T19:49:04.957Z ~ 2026-12-26T19:49:33.571Z
- 명령과 인자: `["/opt/homebrew/Cellar/node@22/22.22.3/bin/node","scripts/verify-chat.ts","--work-verification-only"]`
- 명령 결과: 정상 종료, 종료 코드 0, 신호 없음
- 검증 시도 결과: 통과
- 실행기: 실제 자식 프로세스
- 관련 기준: `WORK-EVIDENCE-UNCHANGED`
- 소스 HEAD: `dafc2b986a9ecbc072ddc51ba13a071b5a687e24`
- 검증 입력: `build.ts`, `docs/ARCHITECTURE.md`, `docs/DEVELOPMENT.md`, `docs/PRODUCT.md`, `docs/skills/WORKFLOW.md`, `docs/specs/chat.md`, `package.json`, `scripts/verify-chat.ts`, `src`, `test/chat-state.test.ts`, `test/fixtures`, `tsconfig.json`, `tsconfig.tools.json`
- 소스 식별: `c16a867af80bc5a650853ae259cade975a045bfa61f2f6b403d82849220fe80e`
- 기준 정의 식별: `fb89cbf6ac0c23ab9b7d5f8cd1a26797e4c7708d6ab80d236ff004b62325db2c`
- 검증 중 소스 유지: 확인
- 검증 중 실행 환경 유지: 확인
- 출력 크기: stdout 2640바이트, stderr 169바이트
- 실행 원문: 보관하지 않음
- 한계: 선언한 입력과 기준만 검사한다. 명령 종료와 기준 연결의 적절성은 별도 검토하며 현재 적용 여부는 소스·기준·실행 환경을 다시 대조한다.
