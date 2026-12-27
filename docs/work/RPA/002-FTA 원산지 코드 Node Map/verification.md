# FTA Node Map 로컬 검증

2026-12-02 Windows 개발 체크아웃에서 확인했다.

| 확인 대상 | 관측 결과 |
| --- | --- |
| 실제 FTA원산지 | SQLite에서 Process 1개, Task 10개, Unit 38개를 조회했다. |
| WWW Electron | 전체 대시보드의 ‘FTA원산지 Node Map’에서 ‘물품내역 입력’을 선택했다. ‘수출물품 입력’에 `p1.t8.u8.items`, `u08_items()`, `task/_08_unipass_items.py` 2526–2530행이 표시됐다. |
| 소스 변경 | 임시 복사본에서 함수 위치를 옮기면 줄 번호가 갱신됐다. Unit 추가·누락·중복은 검증에 실패했고 기존 지도를 계속 조회할 수 있었다. 원본 복원 후 다시 성공했다. |
| 저장과 회귀 검사 | SQLite와 프로젝트 탭 관련 테스트 4개, 타입 검사, 빌드, 구조 계약 검사를 통과했다. |

저장된 지도는 WWW 폴더에서 `npm run node-map -- show`로 조회한다. 실제 FTA 작업 폴더와 다시 대조하려면 `npm run node-map -- check "<FTA 프로젝트 폴더>"`를 실행한다.

## 노드 지도 화면

Windows Electron에서 전체 대시보드의 FTA원산지 Node Map을 열었다. 기본 화면에 연결된 Task 카드와 미니맵을 확인했고, 전체 보기에서 Task 10개가 한 화면에 들어왔다. UNI-PASS 로그인의 접속 Unit을 선택하면 밝은 상세 패널이 열리고 코드 탭에서 실제 `def u01_open(ctx=None):`과 119–123행이 표시됐다. Escape로 패널을 닫은 뒤 기본 배율 82%로 복귀했다.

## 가독성과 소스 연결 재검증

현재 기본 배율은 100%다. Electron에서 오른쪽의 Invoice 데이터 추출을 선택하면 지도의 위치와 너비가 유지되고 상세 카드가 왼쪽에 열렸다. 제목을 끌어 위치를 바꿔도 선택한 Unit과 표시 내용이 유지됐다. 카드의 업무 설명은 Task 파일의 함수 표에서, 실행 정책은 YAML에서 읽는다. 개발 FTA의 38개 Unit 모두에서 설명과 출처 행을 확인했다.

임시 저장소에서 `p1.t8.u8.items`가 다른 함수에 연결되도록 `process.py`만 수정했다. Git 훅은 해당 줄의 오류를 기록했고 정상 지도를 유지했다. 원래 함수를 복원하면 다시 통과했다. 실제 커밋 후 함수 줄 갱신, watcher 실행 중 미커밋 저장 반영, DB 무결성도 확인했다. 사후 훅은 커밋 완료 후 실행되며 미설치 PC에는 적용되지 않는다.

## SQLite와 자동 갱신

개발 체크아웃의 저장 파일은 `data/projects.sqlite3`다. `current_node_map`에는 노드와 부모 주소가, `current_node_map_units`에는 Unit 표시명·소스 위치·영향 범위·중단·재실행 정책이 있다. 두 뷰를 읽을 때는 `ORDER BY position`을 사용한다. 마지막 검사 오류는 `node_map_runs`에 기록한다.

- 현재 PC의 FTA 저장소에는 `post-commit`, `post-merge`, `post-checkout`, `post-rewrite`를 연결했다. Git 작업이 끝나면 해당 폴더의 현재 파일을 읽어 지도를 검증한다.
- 다른 PC에서는 WWW 체크아웃에서 `npm run node-map -- install-hooks "<FTA 프로젝트 폴더>"`로 한 번 연결한다. 훅에는 해당 PC의 Node, WWW CLI, DB 위치가 들어간다. Python과 기존 woo-rpa-code 검사기가 필요하다.
- 저장만 한 편집은 WWW가 실행 중이거나 `npm run node-map -- watch "<FTA 프로젝트 폴더>"`가 실행 중이면 10초 주기로 반영한다. watcher는 Ctrl+C로 종료한다.
- 별도 임시 저장소와 빈 DB에서 실제 커밋 후 함수 줄 번호 갱신, 문법 오류 후 마지막 정상 지도 보존, 복원, 미커밋 저장 감지를 확인했다. 실제 개발 DB에는 노드 49개, 부모 관계 48개, Unit 정책 38개가 있으며 무결성 검사를 통과했다.

## 세로 배치와 화면 가장자리 이동

2026-12-03 실제 SQLite의 Task 10개를 읽어 Windows Electron의 격리된 지도 화면에서 확인했다. 넓은 창과 좁은 창 모두 Task가 세로 한 줄로 놓였고 Task 주소 행은 사라졌다. 첫 카드의 제목을 왼쪽 위로 끌고 가장자리에 유지하면 두 좌표가 계속 감소했다. 마우스를 놓은 뒤 전체 보기에 모든 카드가 들어왔고 미니맵도 음수 좌표를 포함했다. 화면을 다시 열었을 때 카드 좌표가 복원됐으며 배치 초기화 후에는 최초 위치와 일치했다.

## 입출력·처리 단계·결과 로그

실제 개발 FTA 38개 Unit의 상세를 생성해 배포용 SQLite에 포함했다. 격리된 Electron에서 소스 폴더를 등록하지 않고 입력·출력 카드와 입력자료 정리의 이동 실패, 결과 집계, 공통 Unit 종료를 확인했다. 복사본에서 이동 실패 문구를 수정해 지도에 반영되는지 확인했고, 다음 검사에서 Python 문법을 깨뜨린 뒤에는 오류와 함께 직전 문구가 유지됐다. 이전 형식의 지도를 다시 게시하는 클라이언트가 실행 중일 때에도 현재 상세 스냅샷이 보존되는지 검사했다.

### 입력 안내와 Task 함수 상세 검증

격리된 Electron 세션에서 저장된 지도를 열어 입력 안내 5건, 인보이스 폴더·파일명·담당 표시를 확인했다. 보관 Task를 선택해 반환 상태와 2026-2902의 WinError 32 및 이동·실패 건수를 확인했다. 설정 Task에서 처리 목록 단계로 전환하고 해당 함수의 반환 정보가 표시되는 것도 확인했다. 관련 테스트 6개와 타입 검사, 소스 검사, 빌드, 구조 검사가 통과했다.

### Task 3열 배치 검증

패키징된 Electron에서 Task 10개를 열어 한 줄에 3개씩 왼쪽부터 배치되는지, 3번에서 4번으로 내려가는 화살표가 줄 사이를 통과하는지, 입력·출력이 Task 위아래에 배치되는지 확인했다. ‘흐름 보기’로 Task 10개가 캔버스 안에 들어오는 것을 확인하고 배치 초기화 후 Task 상세, 입력 안내, 보관 로그를 다시 열었다. 관련 테스트 6개, 소스 정책, 타입 검사, 빌드, 구조 검사가 통과했다. BoxBox에서 캔버스 파일 전체의 정렬 지적 19개가 남았으며 독립 검토는 미실행이다.

### Task 화살표 경로 검증

Electron의 기본 배치에서 Task 10개를 열었다. 3→4, 6→7, 9→10 화살표는 같은 열에서 수직으로 이어졌고, 둘째 줄의 화살표는 오른쪽에서 왼쪽으로 향했다. 입출력 연결을 포함한 11개 화살표의 SVG 좌표를 확인해 Task 카드 내부를 지나는 구간이 없음을 확인했다. 흐름 보기, 배치 초기화, Task 상세도 확인했다. 관련 테스트 6개, 빌드, 타입·소스·구조 검사 통과. 독립 검토는 미실행이다.

### PR #134 CI 실패 재검증

구조 설계도는 읽은 소스의 CRLF를 LF로 변환한 뒤 해시와 근거를 생성한다. Windows 임시 경로 비교에는 실제 경로를 사용하고, 작업 소유권 검사는 파일 ID를 bigint로 비교한다. 설계도와 완료 보고서 테스트의 대기 예산을 조정했다. 로컬에서 설계도·입력 경로 8개, 하드링크·대소문자 3개, 완료 보고서 13개를 통과했다. 로컬의 전체 소유권 테스트는 심볼릭 링크 생성 권한이 없어 관련 검사 1개가 실패했다.

### #133 현재 FTA 입력의 자동 갱신과 오프라인 조회

2026-12-27 macOS에서 WWW `1585617`의 CLI를 사용했다. 실제 FTA 체크아웃의 지도 입력만 임시 폴더에 복사하고 `WWW_NODE_MAP_DB`로 별도 SQLite를 지정했다. 업무 실행과 원본 편집은 없었다.

- `node src/node-map-cli.ts check <복사본>`을 두 번 실행했다. 첫 지도는 Process 1개, Task 10개, Unit 38개였고 같은 입력에서 지문과 저장 시각을 재사용했다.
- `watch`를 실행한 상태에서 복사본의 process.py에 빈 줄을 추가했다. 다음 자동 검사에서 새 지문으로 전환됐다. 구문 오류를 넣자 실패가 기록됐고 직전 지문과 49개 노드가 유지됐다. 원문을 복원하자 처음 지문으로 돌아왔다. CLI 감시와 앱의 주기 갱신은 같은 `updateFtaNodeMap`을 사용한다.
- 읽기 전용 SQLite에서 `current_node_map_units`와 `current_node_map`을 조인했다. 38개 Unit의 상위 Task와 Process, 상대 경로·함수명·시작 및 끝 행을 Python AST와 대조했다. 무결성 검사는 ok, 외래 키 위반은 0건이었다.
- `test/node-map.test.ts`와 `test/www-map-store.test.ts`에서 중복 입력과 부분 쓰기 실패, 저장 지도와 기존 FTA 버전 보존을 확인했다. 이번 시도에는 등록 프로젝트 화면에서의 재검증과 생성 중 입력 변경 재현이 포함되지 않았다. 과거 화면 관찰은 위 기록과 구분한다.

### #133 추가 수용 확인

macOS의 격리된 Electron 프로필에서 FTA 입력 복사본을 등록했다. 기존 홈 검사에서 폴더 선택 결과만 합성하고 지도 조회는 실제 앱과 IPC를 사용했다. Task 10개와 Unit 38개를 확인했다. Unit 목록의 첫 항목에서 Enter로 상세를 열어 `task/_01_setting.py` 585–587행과 `u01_setup()`을 확인했고 Escape로 닫은 뒤 같은 항목으로 초점이 돌아왔다. 연결된 복사본에 구문 오류를 넣자 자동 검사에서 직전 지도 유지 안내와 Unit 38개가 표시됐고 복원 후 오류가 사라졌다.

별도 임시 DB에서 20번째 노드 저장을 트리거로 중단했다. 실패 전 스냅샷 3개와 직전 지문이 유지됐다. Python 검사 프로세스가 시작된 직후 process.py를 바꿔 입력 변경 거부를 확인했고 49개 노드를 유지했다. 잘못된 함수명과 추가·중복 바인딩도 거부됐다. 복원 후 기존 지문으로 다시 조회했다. 실제 업무 실행이나 원본 체크아웃 변경은 없었다.

<a id="attempt-9f934f73-c138-47c9-b10e-5dfb26c2fbab"></a>
## 검증 시도 — 2026-12-27T00:40:38.139Z

- 시도 ID: `attempt-9f934f73-c138-47c9-b10e-5dfb26c2fbab`
- 실행 시각: 2026-12-27T00:40:10.606Z ~ 2026-12-27T00:40:38.139Z
- 명령과 인자: `["/opt/homebrew/Cellar/node@22/22.22.3/bin/node","scripts/verify-home.ts","--fta-map-only"]`
- 명령 결과: 정상 종료, 종료 코드 0, 신호 없음
- 검증 시도 결과: 통과
- 실행기: 실제 자식 프로세스
- 관련 기준: `AC-1`, `AC-2`, `AC-3`
- 소스 HEAD: `394ee7c79b3a09a729703039f26cb33ee08c13ee`
- 검증 입력: `docs/specs/dashboard.md`, `package.json`, `scripts/node-map-inspect.py`, `scripts/verify-home.ts`, `src`, `src/architecture.generated.json`, `test/node-map.test.ts`
- 소스 식별: `32d4aee5a55081f591ddb57f84519b1aca56a04f30417b62414f30c2fe55f06b`
- 기준 정의 식별: `a9f6f34627b917a7c255543a1621703566743525cad7c865f3ef4922fe9eefc7`
- 검증 중 소스 유지: 확인
- 검증 중 실행 환경 유지: 확인
- 출력 크기: stdout 2273바이트, stderr 563바이트
- 실행 원문: 보관하지 않음
- 한계: 선언한 입력과 기준만 검사한다. 명령 종료와 기준 연결의 적절성은 별도 검토하며 현재 적용 여부는 소스·기준·실행 환경을 다시 대조한다.

<a id="attempt-2be390cc-17d2-4430-97db-812b5941fc1a"></a>
## 검증 시도 — 2026-12-27T00:48:03.624Z

- 시도 ID: `attempt-2be390cc-17d2-4430-97db-812b5941fc1a`
- 실행 시각: 2026-12-27T00:47:16.647Z ~ 2026-12-27T00:48:03.624Z
- 명령과 인자: `["/opt/homebrew/Cellar/node@22/22.22.3/bin/node","scripts/verify-home.ts","--fta-map-only"]`
- 명령 결과: 실패, 종료 코드 1, 신호 없음
- 검증 시도 결과: 증거 불충족
- 실행기: 실제 자식 프로세스
- 관련 기준: `AC-1`, `AC-2`, `AC-3`
- 소스 HEAD: `394ee7c79b3a09a729703039f26cb33ee08c13ee`
- 검증 입력: `docs/specs/dashboard.md`, `package.json`, `scripts/node-map-inspect.py`, `scripts/verify-home.ts`, `src`, `src/architecture.generated.json`, `test/node-map.test.ts`
- 소스 식별: `b8118a2f53fe7220cf45c29a1e65a98b398e8de120b05d28c3b0061d61f91423`
- 기준 정의 식별: `a9f6f34627b917a7c255543a1621703566743525cad7c865f3ef4922fe9eefc7`
- 검증 중 소스 유지: 확인
- 검증 중 실행 환경 유지: 확인
- 출력 크기: stdout 0바이트, stderr 2897바이트
- 실행 원문: 보관하지 않음
- 한계: 선언한 입력과 기준만 검사한다. 명령 종료와 기준 연결의 적절성은 별도 검토하며 현재 적용 여부는 소스·기준·실행 환경을 다시 대조한다.

<a id="attempt-e7eabf42-210c-4442-99ec-fc72a8e6885a"></a>
## 검증 시도 — 2026-12-27T00:50:42.451Z

- 시도 ID: `attempt-e7eabf42-210c-4442-99ec-fc72a8e6885a`
- 실행 시각: 2026-12-27T00:50:04.252Z ~ 2026-12-27T00:50:42.451Z
- 명령과 인자: `["/opt/homebrew/Cellar/node@22/22.22.3/bin/node","scripts/verify-home.ts","--fta-map-only"]`
- 명령 결과: 정상 종료, 종료 코드 0, 신호 없음
- 검증 시도 결과: 통과
- 실행기: 실제 자식 프로세스
- 관련 기준: `AC-1`, `AC-2`, `AC-3`
- 소스 HEAD: `394ee7c79b3a09a729703039f26cb33ee08c13ee`
- 검증 입력: `docs/specs/dashboard.md`, `package.json`, `scripts/node-map-inspect.py`, `scripts/verify-home.ts`, `src`, `src/architecture.generated.json`, `test/node-map.test.ts`
- 소스 식별: `6538bead84c40b30f9911254045945f7c8ce98e98713de7a6582dae3dcce39f5`
- 기준 정의 식별: `a9f6f34627b917a7c255543a1621703566743525cad7c865f3ef4922fe9eefc7`
- 검증 중 소스 유지: 확인
- 검증 중 실행 환경 유지: 확인
- 출력 크기: stdout 2346바이트, stderr 563바이트
- 실행 원문: 보관하지 않음
- 한계: 선언한 입력과 기준만 검사한다. 명령 종료와 기준 연결의 적절성은 별도 검토하며 현재 적용 여부는 소스·기준·실행 환경을 다시 대조한다.

<a id="attempt-8610a24b-3bd6-45ad-a6fe-8d74b93fe48e"></a>
## 검증 시도 — 2026-12-27T01:00:47.069Z

- 시도 ID: `attempt-8610a24b-3bd6-45ad-a6fe-8d74b93fe48e`
- 실행 시각: 2026-12-27T01:00:10.751Z ~ 2026-12-27T01:00:47.069Z
- 명령과 인자: `["/opt/homebrew/Cellar/node@22/22.22.3/bin/node","scripts/verify-home.ts","--fta-map-only"]`
- 명령 결과: 정상 종료, 종료 코드 0, 신호 없음
- 검증 시도 결과: 통과
- 실행기: 실제 자식 프로세스
- 관련 기준: `AC-1`, `AC-2`, `AC-3`
- 소스 HEAD: `394ee7c79b3a09a729703039f26cb33ee08c13ee`
- 검증 입력: `docs/specs/dashboard.md`, `package.json`, `scripts/node-map-inspect.py`, `scripts/verify-home.ts`, `src`, `src/architecture.generated.json`, `test/node-map.test.ts`
- 소스 식별: `56097789401c420e7095e7ea64afdd7ee55e6ea0b2037c11adc3eab56428b93c`
- 기준 정의 식별: `a9f6f34627b917a7c255543a1621703566743525cad7c865f3ef4922fe9eefc7`
- 검증 중 소스 유지: 확인
- 검증 중 실행 환경 유지: 확인
- 출력 크기: stdout 2346바이트, stderr 563바이트
- 실행 원문: 보관하지 않음
- 한계: 선언한 입력과 기준만 검사한다. 명령 종료와 기준 연결의 적절성은 별도 검토하며 현재 적용 여부는 소스·기준·실행 환경을 다시 대조한다.

<a id="attempt-4931164b-5875-4efe-9871-192ed1f2edbf"></a>
## 검증 시도 — 2026-12-27T01:09:32.669Z

- 시도 ID: `attempt-4931164b-5875-4efe-9871-192ed1f2edbf`
- 실행 시각: 2026-12-27T01:08:56.929Z ~ 2026-12-27T01:09:32.669Z
- 명령과 인자: `["/opt/homebrew/Cellar/node@22/22.22.3/bin/node","scripts/verify-home.ts","--fta-map-only"]`
- 명령 결과: 정상 종료, 종료 코드 0, 신호 없음
- 검증 시도 결과: 통과
- 실행기: 실제 자식 프로세스
- 관련 기준: `AC-1`, `AC-2`, `AC-3`
- 소스 HEAD: `394ee7c79b3a09a729703039f26cb33ee08c13ee`
- 검증 입력: `docs/specs/dashboard.md`, `package.json`, `scripts/node-map-inspect.py`, `scripts/verify-home.ts`, `src`, `src/architecture.generated.json`, `test/node-map.test.ts`
- 소스 식별: `2ac7e637319c73838a4c790dd02cf61d0fcae2cfd44b78d815f16e67c2a7f726`
- 기준 정의 식별: `a9f6f34627b917a7c255543a1621703566743525cad7c865f3ef4922fe9eefc7`
- 검증 중 소스 유지: 확인
- 검증 중 실행 환경 유지: 확인
- 출력 크기: stdout 2346바이트, stderr 561바이트
- 실행 원문: 보관하지 않음
- 한계: 선언한 입력과 기준만 검사한다. 명령 종료와 기준 연결의 적절성은 별도 검토하며 현재 적용 여부는 소스·기준·실행 환경을 다시 대조한다.

<a id="attempt-1570e74d-2d32-441c-bc36-cae087b8349b"></a>
## 검증 시도 — 2026-12-27T01:12:20.918Z

- 시도 ID: `attempt-1570e74d-2d32-441c-bc36-cae087b8349b`
- 실행 시각: 2026-12-27T01:11:53.937Z ~ 2026-12-27T01:12:20.918Z
- 명령과 인자: `["/opt/homebrew/Cellar/node@22/22.22.3/bin/node","scripts/verify-home.ts","--fta-map-only"]`
- 명령 결과: 정상 종료, 종료 코드 0, 신호 없음
- 검증 시도 결과: 통과
- 실행기: 실제 자식 프로세스
- 관련 기준: `AC-1`, `AC-2`, `AC-3`
- 소스 HEAD: `394ee7c79b3a09a729703039f26cb33ee08c13ee`
- 검증 입력: `docs/specs/dashboard.md`, `package.json`, `scripts/node-map-inspect.py`, `scripts/verify-home.ts`, `src`, `src/architecture.generated.json`, `test/node-map.test.ts`
- 소스 식별: `a3db14c6f45c90bd0257d554ffca233ab8313fa24255e7d4d73d2006270b13cb`
- 기준 정의 식별: `a9f6f34627b917a7c255543a1621703566743525cad7c865f3ef4922fe9eefc7`
- 검증 중 소스 유지: 확인
- 검증 중 실행 환경 유지: 확인
- 출력 크기: stdout 2346바이트, stderr 563바이트
- 실행 원문: 보관하지 않음
- 한계: 선언한 입력과 기준만 검사한다. 명령 종료와 기준 연결의 적절성은 별도 검토하며 현재 적용 여부는 소스·기준·실행 환경을 다시 대조한다.

<a id="attempt-77615ec8-bb66-4d1a-882d-be3887f62a10"></a>
## 검증 시도 — 2026-12-27T01:14:52.353Z

- 시도 ID: `attempt-77615ec8-bb66-4d1a-882d-be3887f62a10`
- 실행 시각: 2026-12-27T01:14:25.195Z ~ 2026-12-27T01:14:52.353Z
- 명령과 인자: `["/opt/homebrew/Cellar/node@22/22.22.3/bin/node","scripts/verify-home.ts","--fta-map-only"]`
- 명령 결과: 정상 종료, 종료 코드 0, 신호 없음
- 검증 시도 결과: 통과
- 실행기: 실제 자식 프로세스
- 관련 기준: `AC-1`, `AC-2`, `AC-3`
- 소스 HEAD: `394ee7c79b3a09a729703039f26cb33ee08c13ee`
- 검증 입력: `docs/specs/dashboard.md`, `package.json`, `scripts/node-map-inspect.py`, `scripts/verify-home.ts`, `src`, `src/architecture.generated.json`, `test/node-map.test.ts`
- 소스 식별: `a880f8045073d21670e0a3de1a84345d59d89db8ef5f789f3823ebcd641ff40c`
- 기준 정의 식별: `a9f6f34627b917a7c255543a1621703566743525cad7c865f3ef4922fe9eefc7`
- 검증 중 소스 유지: 확인
- 검증 중 실행 환경 유지: 확인
- 출력 크기: stdout 2346바이트, stderr 563바이트
- 실행 원문: 보관하지 않음
- 한계: 선언한 입력과 기준만 검사한다. 명령 종료와 기준 연결의 적절성은 별도 검토하며 현재 적용 여부는 소스·기준·실행 환경을 다시 대조한다.

<a id="attempt-4c2f4feb-39c0-40a5-84ee-d7850737f725"></a>
## 검증 시도 — 2026-12-27T01:17:09.411Z

- 시도 ID: `attempt-4c2f4feb-39c0-40a5-84ee-d7850737f725`
- 실행 시각: 2026-12-27T01:16:42.293Z ~ 2026-12-27T01:17:09.411Z
- 명령과 인자: `["/opt/homebrew/Cellar/node@22/22.22.3/bin/node","scripts/verify-home.ts","--fta-map-only"]`
- 명령 결과: 정상 종료, 종료 코드 0, 신호 없음
- 검증 시도 결과: 통과
- 실행기: 실제 자식 프로세스
- 관련 기준: `AC-1`, `AC-2`, `AC-3`
- 소스 HEAD: `394ee7c79b3a09a729703039f26cb33ee08c13ee`
- 검증 입력: `docs/specs/dashboard.md`, `package.json`, `scripts/node-map-inspect.py`, `scripts/verify-home.ts`, `src`, `src/architecture.generated.json`, `test/node-map.test.ts`
- 소스 식별: `9cfeebe88c12ac8cc1a59b483acb7c74744f99607aea226ed6edbc8e0d1f6b3f`
- 기준 정의 식별: `a9f6f34627b917a7c255543a1621703566743525cad7c865f3ef4922fe9eefc7`
- 검증 중 소스 유지: 확인
- 검증 중 실행 환경 유지: 확인
- 출력 크기: stdout 2346바이트, stderr 563바이트
- 실행 원문: 보관하지 않음
- 한계: 선언한 입력과 기준만 검사한다. 명령 종료와 기준 연결의 적절성은 별도 검토하며 현재 적용 여부는 소스·기준·실행 환경을 다시 대조한다.

<a id="attempt-8b6b2463-8eb8-456a-b275-e67fea5b28c1"></a>
## 검증 시도 — 2026-12-27T01:19:23.936Z

- 시도 ID: `attempt-8b6b2463-8eb8-456a-b275-e67fea5b28c1`
- 실행 시각: 2026-12-27T01:18:56.721Z ~ 2026-12-27T01:19:23.936Z
- 명령과 인자: `["/opt/homebrew/Cellar/node@22/22.22.3/bin/node","scripts/verify-home.ts","--fta-map-only"]`
- 명령 결과: 정상 종료, 종료 코드 0, 신호 없음
- 검증 시도 결과: 통과
- 실행기: 실제 자식 프로세스
- 관련 기준: `AC-1`, `AC-2`, `AC-3`
- 소스 HEAD: `394ee7c79b3a09a729703039f26cb33ee08c13ee`
- 검증 입력: `docs/specs/dashboard.md`, `package.json`, `scripts/node-map-inspect.py`, `scripts/verify-home.ts`, `src`, `src/architecture.generated.json`, `test/node-map.test.ts`
- 소스 식별: `8299eab51e86f670ede2923fd7b083f6855f254fe0e0e2953faf956caf7dcdd3`
- 기준 정의 식별: `a9f6f34627b917a7c255543a1621703566743525cad7c865f3ef4922fe9eefc7`
- 검증 중 소스 유지: 확인
- 검증 중 실행 환경 유지: 확인
- 출력 크기: stdout 2346바이트, stderr 563바이트
- 실행 원문: 보관하지 않음
- 한계: 선언한 입력과 기준만 검사한다. 명령 종료와 기준 연결의 적절성은 별도 검토하며 현재 적용 여부는 소스·기준·실행 환경을 다시 대조한다.

<a id="attempt-9a3d08d3-1e6c-4d41-b705-72cd81a22136"></a>
## 검증 시도 — 2026-12-27T01:23:32.973Z

- 시도 ID: `attempt-9a3d08d3-1e6c-4d41-b705-72cd81a22136`
- 실행 시각: 2026-12-27T01:23:03.399Z ~ 2026-12-27T01:23:32.973Z
- 명령과 인자: `["/opt/homebrew/Cellar/node@22/22.22.3/bin/node","scripts/verify-home.ts","--fta-map-only"]`
- 명령 결과: 정상 종료, 종료 코드 0, 신호 없음
- 검증 시도 결과: 통과
- 실행기: 실제 자식 프로세스
- 관련 기준: `AC-1`, `AC-2`, `AC-3`
- 소스 HEAD: `394ee7c79b3a09a729703039f26cb33ee08c13ee`
- 검증 입력: `docs/specs/dashboard.md`, `package.json`, `scripts/node-map-inspect.py`, `scripts/verify-home.ts`, `src`, `src/architecture.generated.json`, `test/node-map.test.ts`
- 소스 식별: `72e9d07cb9df9e9275d95854896b254c2e04fbc2828193608baf5a18a17b8263`
- 기준 정의 식별: `a9f6f34627b917a7c255543a1621703566743525cad7c865f3ef4922fe9eefc7`
- 검증 중 소스 유지: 확인
- 검증 중 실행 환경 유지: 확인
- 출력 크기: stdout 2346바이트, stderr 563바이트
- 실행 원문: 보관하지 않음
- 한계: 선언한 입력과 기준만 검사한다. 명령 종료와 기준 연결의 적절성은 별도 검토하며 현재 적용 여부는 소스·기준·실행 환경을 다시 대조한다.

<a id="attempt-1299e84e-08ee-4f1e-a754-7a3e72e90fa2"></a>
## 검증 시도 — 2026-12-27T01:29:46.353Z

- 시도 ID: `attempt-1299e84e-08ee-4f1e-a754-7a3e72e90fa2`
- 실행 시각: 2026-12-27T01:29:03.369Z ~ 2026-12-27T01:29:46.353Z
- 명령과 인자: `["/opt/homebrew/Cellar/node@22/22.22.3/bin/node","scripts/verify-home.ts","--fta-map-only"]`
- 명령 결과: 정상 종료, 종료 코드 0, 신호 없음
- 검증 시도 결과: 통과
- 실행기: 실제 자식 프로세스
- 관련 기준: `AC-1`, `AC-2`, `AC-3`
- 소스 HEAD: `394ee7c79b3a09a729703039f26cb33ee08c13ee`
- 검증 입력: `docs/specs/dashboard.md`, `package.json`, `scripts/node-map-inspect.py`, `scripts/verify-home.ts`, `src`, `src/architecture.generated.json`, `test/node-map.test.ts`
- 소스 식별: `0f20d5c96badd6b9b713b06b31f5f1bf554c77c29d1c38de7dbbaf15e3e05ff7`
- 기준 정의 식별: `a9f6f34627b917a7c255543a1621703566743525cad7c865f3ef4922fe9eefc7`
- 검증 중 소스 유지: 확인
- 검증 중 실행 환경 유지: 확인
- 출력 크기: stdout 2346바이트, stderr 563바이트
- 실행 원문: 보관하지 않음
- 한계: 선언한 입력과 기준만 검사한다. 명령 종료와 기준 연결의 적절성은 별도 검토하며 현재 적용 여부는 소스·기준·실행 환경을 다시 대조한다.

<a id="attempt-182f5767-d8b4-4fb0-8fae-81890db0f8b0"></a>
## 검증 시도 — 2026-12-27T01:39:36.237Z

- 시도 ID: `attempt-182f5767-d8b4-4fb0-8fae-81890db0f8b0`
- 실행 시각: 2026-12-27T01:39:35.504Z ~ 2026-12-27T01:39:36.237Z
- 명령과 인자: `["/opt/homebrew/Cellar/node@22/22.22.3/bin/node","scripts/verify-home.ts","--fta-map-only"]`
- 명령 결과: 실패, 종료 코드 1, 신호 없음
- 검증 시도 결과: 증거 불충족
- 실행기: 실제 자식 프로세스
- 관련 기준: `AC-1`, `AC-2`, `AC-3`
- 소스 HEAD: `0aa52a8c7545a090d3e00fcca1ee23c2bd5c8559`
- 검증 입력: `docs/specs/dashboard.md`, `package.json`, `scripts/node-map-inspect.py`, `scripts/verify-home.ts`, `src`, `src/architecture.generated.json`, `test/node-map.test.ts`
- 소스 식별: `0bccd8c9fc256692ed421645ba6e86a35b1eb38c7256c3c9770b01ac3606e86a`
- 기준 정의 식별: `a9f6f34627b917a7c255543a1621703566743525cad7c865f3ef4922fe9eefc7`
- 검증 중 소스 유지: 확인
- 검증 중 실행 환경 유지: 확인
- 출력 크기: stdout 0바이트, stderr 1200바이트
- 실행 원문: 보관하지 않음
- 한계: 선언한 입력과 기준만 검사한다. 명령 종료와 기준 연결의 적절성은 별도 검토하며 현재 적용 여부는 소스·기준·실행 환경을 다시 대조한다.

<a id="attempt-84952e65-3770-42f0-9112-de7da2497c85"></a>
## 검증 시도 — 2026-12-27T01:40:26.702Z

- 시도 ID: `attempt-84952e65-3770-42f0-9112-de7da2497c85`
- 실행 시각: 2026-12-27T01:40:26.456Z ~ 2026-12-27T01:40:26.702Z
- 명령과 인자: `["/opt/homebrew/Cellar/node@22/22.22.3/bin/node","scripts/verify-home.ts","--fta-map-only"]`
- 명령 결과: 실패, 종료 코드 1, 신호 없음
- 검증 시도 결과: 증거 불충족
- 실행기: 실제 자식 프로세스
- 관련 기준: `AC-1`, `AC-2`, `AC-3`
- 소스 HEAD: `0aa52a8c7545a090d3e00fcca1ee23c2bd5c8559`
- 검증 입력: `docs/specs/dashboard.md`, `package.json`, `scripts/node-map-inspect.py`, `scripts/verify-home.ts`, `src`, `src/architecture.generated.json`, `test/node-map.test.ts`
- 소스 식별: `cbea17c52814ee2f08aa30376b2db55fcafbb9a460c31274b6904424435b9c83`
- 기준 정의 식별: `a9f6f34627b917a7c255543a1621703566743525cad7c865f3ef4922fe9eefc7`
- 검증 중 소스 유지: 확인
- 검증 중 실행 환경 유지: 확인
- 출력 크기: stdout 0바이트, stderr 1200바이트
- 실행 원문: 보관하지 않음
- 한계: 선언한 입력과 기준만 검사한다. 명령 종료와 기준 연결의 적절성은 별도 검토하며 현재 적용 여부는 소스·기준·실행 환경을 다시 대조한다.

<a id="attempt-9c5d9d7c-06d2-4de6-9546-8fe66efe278f"></a>
## 검증 시도 — 2026-12-27T01:42:35.337Z

- 시도 ID: `attempt-9c5d9d7c-06d2-4de6-9546-8fe66efe278f`
- 실행 시각: 2026-12-27T01:41:58.701Z ~ 2026-12-27T01:42:35.337Z
- 명령과 인자: `["/opt/homebrew/Cellar/node@22/22.22.3/bin/node","scripts/verify-home.ts","--fta-map-only"]`
- 명령 결과: 정상 종료, 종료 코드 0, 신호 없음
- 검증 시도 결과: 통과
- 실행기: 실제 자식 프로세스
- 관련 기준: `AC-1`, `AC-2`, `AC-3`
- 소스 HEAD: `0aa52a8c7545a090d3e00fcca1ee23c2bd5c8559`
- 검증 입력: `docs/specs/dashboard.md`, `package.json`, `scripts/node-map-inspect.py`, `scripts/verify-home.ts`, `src`, `src/architecture.generated.json`, `test/node-map.test.ts`
- 소스 식별: `cbea17c52814ee2f08aa30376b2db55fcafbb9a460c31274b6904424435b9c83`
- 기준 정의 식별: `a9f6f34627b917a7c255543a1621703566743525cad7c865f3ef4922fe9eefc7`
- 검증 중 소스 유지: 확인
- 검증 중 실행 환경 유지: 확인
- 출력 크기: stdout 2355바이트, stderr 581바이트
- 실행 원문: 보관하지 않음
- 한계: 선언한 입력과 기준만 검사한다. 명령 종료와 기준 연결의 적절성은 별도 검토하며 현재 적용 여부는 소스·기준·실행 환경을 다시 대조한다.

<a id="attempt-5744bb01-72d6-4c12-8e49-16731032a2a5"></a>
## 검증 시도 — 2026-12-27T01:53:56.867Z

- 시도 ID: `attempt-5744bb01-72d6-4c12-8e49-16731032a2a5`
- 실행 시각: 2026-12-27T01:53:17.173Z ~ 2026-12-27T01:53:56.867Z
- 명령과 인자: `["/opt/homebrew/Cellar/node@22/22.22.3/bin/node","scripts/verify-home.ts","--fta-map-only"]`
- 명령 결과: 정상 종료, 종료 코드 0, 신호 없음
- 검증 시도 결과: 통과
- 실행기: 실제 자식 프로세스
- 관련 기준: `AC-1`, `AC-2`, `AC-3`
- 소스 HEAD: `60551912c622c35f57053b09b3414446438116f2`
- 검증 입력: `docs/specs/dashboard.md`, `package.json`, `scripts/node-map-inspect.py`, `scripts/verify-home.ts`, `src`, `src/architecture.generated.json`, `test/node-map.test.ts`
- 소스 식별: `cbea17c52814ee2f08aa30376b2db55fcafbb9a460c31274b6904424435b9c83`
- 기준 정의 식별: `a9f6f34627b917a7c255543a1621703566743525cad7c865f3ef4922fe9eefc7`
- 검증 중 소스 유지: 확인
- 검증 중 실행 환경 유지: 확인
- 출력 크기: stdout 2355바이트, stderr 581바이트
- 실행 원문: 보관하지 않음
- 한계: 선언한 입력과 기준만 검사한다. 명령 종료와 기준 연결의 적절성은 별도 검토하며 현재 적용 여부는 소스·기준·실행 환경을 다시 대조한다.
