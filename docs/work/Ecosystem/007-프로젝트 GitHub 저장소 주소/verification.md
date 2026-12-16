# 검증 기록

<a id="attempt-9a3b62d9-e460-41cf-9b4e-6cf68c73372b"></a>
## 검증 시도 — 2026-12-02T23:41:14.185Z

- 시도 ID: `attempt-9a3b62d9-e460-41cf-9b4e-6cf68c73372b`
- 실행 시각: 2026-12-02T23:41:14.103Z ~ 2026-12-02T23:41:14.185Z
- 명령과 인자: `["/Users/jonghoPro/.bun/bin/bun","test","test/project-repository.test.ts"]`
- 명령 결과: 정상 종료, 종료 코드 0, 신호 없음
- 검증 시도 결과: 통과
- 실행기: 실제 자식 프로세스
- 관련 기준: `AC-1`, `AC-2`
- 소스 HEAD: `d1a873f7c61a276a9fb42abb2061c7cd59723502`
- 검증 입력: `build.ts`, `data/projects.sqlite3`, `docs/specs/ecosystem.md`, `package.json`, `src/architecture.generated.json`, `src/node-map-store.ts`, `src/www-map-cli.ts`, `src/www-map-store.ts`, `test/project-repository.test.ts`
- 소스 식별: `bec0697e28a2c909a25d710814902c358ed093c9c5c06d3a0c72b673eea335d8`
- 기준 정의 식별: `18ccdc50e12258577e77030a11d55fde176a7856ad3d4de3cb5faaae12928612`
- 검증 중 소스 유지: 확인
- 검증 중 실행 환경 유지: 확인
- 출력: stdout 28바이트, stderr 356바이트. 비밀 노출을 피하도록 원문을 보관하지 않음.
- 한계: 선언한 입력과 기준만 검사한다. 명령 종료와 기준 연결의 적절성은 별도 검토하며 현재 적용 여부는 소스·기준·실행 환경을 다시 대조한다.

<a id="attempt-84c52e8a-4782-40ba-bb0f-197a3337851b"></a>
## 검증 시도 — 2026-12-02T23:41:19.077Z

- 시도 ID: `attempt-84c52e8a-4782-40ba-bb0f-197a3337851b`
- 실행 시각: 2026-12-02T23:41:14.520Z ~ 2026-12-02T23:41:19.077Z
- 명령과 인자: `["/opt/homebrew/Cellar/node@22/22.22.3/lib/node_modules/npm/bin/npm-cli.js","run","build"]`
- 명령 결과: 정상 종료, 종료 코드 0, 신호 없음
- 검증 시도 결과: 통과
- 실행기: 실제 자식 프로세스
- 관련 기준: `AC-3`
- 소스 HEAD: `d1a873f7c61a276a9fb42abb2061c7cd59723502`
- 검증 입력: `build.ts`, `data/projects.sqlite3`, `docs/specs/ecosystem.md`, `package.json`, `src/architecture.generated.json`, `src/node-map-store.ts`, `src/www-map-cli.ts`, `src/www-map-store.ts`, `test/project-repository.test.ts`
- 소스 식별: `bec0697e28a2c909a25d710814902c358ed093c9c5c06d3a0c72b673eea335d8`
- 기준 정의 식별: `18ccdc50e12258577e77030a11d55fde176a7856ad3d4de3cb5faaae12928612`
- 검증 중 소스 유지: 확인
- 검증 중 실행 환경 유지: 확인
- 출력: stdout 317바이트, stderr 1216바이트. 비밀 노출을 피하도록 원문을 보관하지 않음.
- 한계: 선언한 입력과 기준만 검사한다. 명령 종료와 기준 연결의 적절성은 별도 검토하며 현재 적용 여부는 소스·기준·실행 환경을 다시 대조한다.

<a id="attempt-23b1cdef-10b2-4be6-8163-2a19c9a25c2b"></a>
## 검증 시도 — 2026-12-02T23:41:19.530Z

- 시도 ID: `attempt-23b1cdef-10b2-4be6-8163-2a19c9a25c2b`
- 실행 시각: 2026-12-02T23:41:19.408Z ~ 2026-12-02T23:41:19.530Z
- 명령과 인자: `["/opt/homebrew/Cellar/node@22/22.22.3/bin/node",".www/project-repository/verify-db.mts"]`
- 명령 결과: 정상 종료, 종료 코드 0, 신호 없음
- 검증 시도 결과: 통과
- 실행기: 실제 자식 프로세스
- 관련 기준: `AC-1`, `AC-3`
- 소스 HEAD: `d1a873f7c61a276a9fb42abb2061c7cd59723502`
- 검증 입력: `build.ts`, `data/projects.sqlite3`, `docs/specs/ecosystem.md`, `package.json`, `src/architecture.generated.json`, `src/node-map-store.ts`, `src/www-map-cli.ts`, `src/www-map-store.ts`, `test/project-repository.test.ts`
- 소스 식별: `bec0697e28a2c909a25d710814902c358ed093c9c5c06d3a0c72b673eea335d8`
- 기준 정의 식별: `18ccdc50e12258577e77030a11d55fde176a7856ad3d4de3cb5faaae12928612`
- 검증 중 소스 유지: 확인
- 검증 중 실행 환경 유지: 확인
- 검증 의존 원문: `.www/project-repository/verify-db.mts` (2333바이트, sha256 3a34c9dc76197e3fa1ba43acaa0e98b5ae3df59bab62d425dc9f055ed1fdd858), `dist/projects.sqlite3` (1167360바이트, sha256 f2bb41a7fc17fa7b228f6fbed0a1e54f1552b57dada13e97e6e0173bc2dcf7b7)
- 검증 중 원문 유지: 확인
- 출력: stdout 904바이트, stderr 611바이트. 비밀 노출을 피하도록 원문을 보관하지 않음.
- 한계: 선언한 입력과 기준만 검사한다. 명령 종료와 기준 연결의 적절성은 별도 검토하며 현재 적용 여부는 소스·기준·실행 환경을 다시 대조한다.


## 기준별 관찰

- AC-1. 빈 SQLite에서 시작한 테스트와 기존 열·뷰를 재현한 DB를 각각 초기화했다. 두 실제 배포 입력에서 repository_url은 NULL을 허용하는 TEXT였다. 기존 그룹, 프로젝트 ID, 사용자 표시 이름과 정렬 순서가 이전 전후 같았고 기존 지도 포인터도 유지됐다.
- AC-2. 기본 주소를 사용자 포크 URL 또는 NULL로 변경한 뒤 초기화를 반복해 저장된 값을 비교했다. 마이그레이션 이후 주소 없이 새 프로젝트를 넣고 project_list의 NULL도 확인했다.
- AC-3. 공식 빌드를 실행한 뒤 Git에 보관하는 data/projects.sqlite3와 배포용 dist/projects.sqlite3를 읽기 전용으로 열었다. 두 파일 모두 WWW에서 `https://github.com/Woo-JongHo/www`, FTA원산지에서 `https://github.com/woo-world/GMBKOREA-FTA`가 조회됐다. 각 체크아웃의 origin과 대조했고 외래 키 위반은 없었다.

실측 명령은 `.www/project-repository/verify-db.mts`이며 영수증에서 검사 코드 및 배포 DB의 SHA-256을 확인할 수 있다.

첫 Terra 실행에서 검토자는 수정할 결함을 보고하지 않았다. 공유 core는 작업 지침을 읽을 때 사용한 홈 축약 표기 `~`를 리터럴 파일 읽기로 확인할 수 없어 영수증을 수용하지 않았다. 재검토에서 추가 로컬 파일을 읽을 때는 셸 확장이 필요 없는 실제 파일 경로를 그대로 사용한다. 첫 실행 원본은 `.www/evidence/reviews/review-1f3f2453-c180-4413-9182-295780b1154f/terra.json`에 보존했다.

다음 독립 검토 `review-55473ada-1a48-4164-a2da-ee9ddc37c1e5`는 AC-1 정렬 충돌을 지적했다. 기본 프로젝트가 누락된 기존 DB에서 사용자 행이 그룹 내 1번 순서를 사용하면 기본 프로젝트 삽입 시 UNIQUE 제약으로 이전 전체가 실패했다. 이 시점의 집중 검사에는 해당 입력이 없었다. 원본은 `.www/evidence/reviews/review-55473ada-1a48-4164-a2da-ee9ddc37c1e5/terra.json`에 보존했다.

<a id="attempt-596f4da8-351c-44ee-9c1e-9c2ebe02e514"></a>
## 검증 시도 — 2026-12-02T23:43:54.269Z

- 시도 ID: `attempt-596f4da8-351c-44ee-9c1e-9c2ebe02e514`
- 실행 시각: 2026-12-02T23:43:54.183Z ~ 2026-12-02T23:43:54.269Z
- 명령과 인자: `["/Users/jonghoPro/.bun/bin/bun","test","test/project-repository.test.ts"]`
- 명령 결과: 정상 종료, 종료 코드 0, 신호 없음
- 검증 시도 결과: 통과
- 실행기: 실제 자식 프로세스
- 관련 기준: `AC-1`, `AC-2`
- 소스 HEAD: `d1a873f7c61a276a9fb42abb2061c7cd59723502`
- 검증 입력: `build.ts`, `data/projects.sqlite3`, `docs/specs/ecosystem.md`, `package.json`, `src/architecture.generated.json`, `src/node-map-store.ts`, `src/www-map-cli.ts`, `src/www-map-store.ts`, `test/project-repository.test.ts`
- 소스 식별: `77ac992a5893777090cfe854ad8f95603f11faa7a55a64fc1e15e049971aecd9`
- 기준 정의 식별: `18ccdc50e12258577e77030a11d55fde176a7856ad3d4de3cb5faaae12928612`
- 검증 중 소스 유지: 확인
- 검증 중 실행 환경 유지: 확인
- 출력: stdout 28바이트, stderr 486바이트. 비밀 노출을 피하도록 원문을 보관하지 않음.
- 한계: 선언한 입력과 기준만 검사한다. 명령 종료와 기준 연결의 적절성은 별도 검토하며 현재 적용 여부는 소스·기준·실행 환경을 다시 대조한다.

<a id="attempt-f96d9900-3132-4f16-a049-d5adf436db69"></a>
## 검증 시도 — 2026-12-02T23:43:58.366Z

- 시도 ID: `attempt-f96d9900-3132-4f16-a049-d5adf436db69`
- 실행 시각: 2026-12-02T23:43:54.606Z ~ 2026-12-02T23:43:58.366Z
- 명령과 인자: `["/opt/homebrew/Cellar/node@22/22.22.3/lib/node_modules/npm/bin/npm-cli.js","run","build"]`
- 명령 결과: 정상 종료, 종료 코드 0, 신호 없음
- 검증 시도 결과: 통과
- 실행기: 실제 자식 프로세스
- 관련 기준: `AC-3`
- 소스 HEAD: `d1a873f7c61a276a9fb42abb2061c7cd59723502`
- 검증 입력: `build.ts`, `data/projects.sqlite3`, `docs/specs/ecosystem.md`, `package.json`, `src/architecture.generated.json`, `src/node-map-store.ts`, `src/www-map-cli.ts`, `src/www-map-store.ts`, `test/project-repository.test.ts`
- 소스 식별: `77ac992a5893777090cfe854ad8f95603f11faa7a55a64fc1e15e049971aecd9`
- 기준 정의 식별: `18ccdc50e12258577e77030a11d55fde176a7856ad3d4de3cb5faaae12928612`
- 검증 중 소스 유지: 확인
- 검증 중 실행 환경 유지: 확인
- 출력: stdout 317바이트, stderr 1216바이트. 비밀 노출을 피하도록 원문을 보관하지 않음.
- 한계: 선언한 입력과 기준만 검사한다. 명령 종료와 기준 연결의 적절성은 별도 검토하며 현재 적용 여부는 소스·기준·실행 환경을 다시 대조한다.

<a id="attempt-248691c8-97c0-4bd5-81e5-825f194c21ee"></a>
## 검증 시도 — 2026-12-02T23:43:58.791Z

- 시도 ID: `attempt-248691c8-97c0-4bd5-81e5-825f194c21ee`
- 실행 시각: 2026-12-02T23:43:58.678Z ~ 2026-12-02T23:43:58.791Z
- 명령과 인자: `["/opt/homebrew/Cellar/node@22/22.22.3/bin/node",".www/project-repository/verify-db.mts"]`
- 명령 결과: 정상 종료, 종료 코드 0, 신호 없음
- 검증 시도 결과: 통과
- 실행기: 실제 자식 프로세스
- 관련 기준: `AC-1`, `AC-3`
- 소스 HEAD: `d1a873f7c61a276a9fb42abb2061c7cd59723502`
- 검증 입력: `build.ts`, `data/projects.sqlite3`, `docs/specs/ecosystem.md`, `package.json`, `src/architecture.generated.json`, `src/node-map-store.ts`, `src/www-map-cli.ts`, `src/www-map-store.ts`, `test/project-repository.test.ts`
- 소스 식별: `77ac992a5893777090cfe854ad8f95603f11faa7a55a64fc1e15e049971aecd9`
- 기준 정의 식별: `18ccdc50e12258577e77030a11d55fde176a7856ad3d4de3cb5faaae12928612`
- 검증 중 소스 유지: 확인
- 검증 중 실행 환경 유지: 확인
- 검증 의존 원문: `.www/project-repository/verify-db.mts` (2333바이트, sha256 3a34c9dc76197e3fa1ba43acaa0e98b5ae3df59bab62d425dc9f055ed1fdd858), `dist/projects.sqlite3` (1630208바이트, sha256 3584675ccd2621f00d5f4c30358d2e72a2bc1c3ead041752e6c3dfe463e09348)
- 검증 중 원문 유지: 확인
- 출력: stdout 904바이트, stderr 611바이트. 비밀 노출을 피하도록 원문을 보관하지 않음.
- 한계: 선언한 입력과 기준만 검사한다. 명령 종료와 기준 연결의 적절성은 별도 검토하며 현재 적용 여부는 소스·기준·실행 환경을 다시 대조한다.


## 정렬 충돌 수정 후 재검증

사용자가 그룹의 첫 정렬 순서를 사용하고 기본 프로젝트가 없던 이전 DB와, 기본 그룹이 없고 사용자의 그룹이 첫 순서를 차지한 이전 DB를 한 사례에서 재현했다. 초기화 뒤 사용자 행의 순서는 그대로였고 누락된 기본 항목은 사용 가능한 순서에 들어갔다. 지정 주소·NULL 보존 및 기존 지도 포인터 테스트도 다시 통과했다. 최종 빌드에서 Git DB와 배포 DB를 각각 열어 주소 두 건, 열 형식과 외래 키를 재확인했다. 이 기준은 `attempt-596f4da8-351c-44ee-9c1e-9c2ebe02e514`, `attempt-f96d9900-3132-4f16-a049-d5adf436db69`, `attempt-248691c8-97c0-4bd5-81e5-825f194c21ee`의 소스와 실행 환경에 연결된다.
