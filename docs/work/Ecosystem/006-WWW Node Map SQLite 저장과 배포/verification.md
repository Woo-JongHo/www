# 검증 기록

<a id="attempt-0794a084-3219-4069-8f4f-2fae26febced"></a>
## 검증 시도 — 2026-12-02T13:21:56.110Z

- 시도 ID: `attempt-0794a084-3219-4069-8f4f-2fae26febced`
- 실행 시각: 2026-12-02T13:21:53.860Z ~ 2026-12-02T13:21:56.110Z
- 명령과 인자: `["/Users/jonghoPro/.bun/bin/bun","test","test/www-map-store.test.ts","test/www-map-cli.test.ts"]`
- 명령 결과: 정상 종료, 종료 코드 0, 신호 없음
- 검증 시도 결과: 통과
- 실행기: 실제 자식 프로세스
- 관련 기준: `AC-1`, `AC-2`
- 소스 HEAD: `d1a873f7c61a276a9fb42abb2061c7cd59723502`
- 검증 입력: `build.ts`, `data/projects.sqlite3`, `docs/architecture`, `docs/specs/ecosystem.md`, `package.json`, `scripts`, `src`, `test`
- 소스 식별: `3947ed1a943e33e70db9f196eb7b3c3a51e80aa25e8c57ce4bf304a14bf96196`
- 기준 정의 식별: `c3d5ef812a7839225695df5be97772a72043085db0631fc1c64e88d1d8bb0acd`
- 검증 중 소스 유지: 확인
- 검증 중 실행 환경 유지: 확인
- 출력: stdout 28바이트, stderr 695바이트. 비밀 노출을 피하도록 원문을 보관하지 않음.
- 한계: 선언한 입력과 기준만 검사한다. 명령 종료와 기준 연결의 적절성은 별도 검토하며 현재 적용 여부는 소스·기준·실행 환경을 다시 대조한다.

<a id="attempt-a0ca51a1-be9c-46ee-938c-4f0a0cc99c1e"></a>
## 검증 시도 — 2026-12-02T13:22:25.140Z

- 시도 ID: `attempt-a0ca51a1-be9c-46ee-938c-4f0a0cc99c1e`
- 실행 시각: 2026-12-02T13:21:57.289Z ~ 2026-12-02T13:22:25.140Z
- 명령과 인자: `["/opt/homebrew/Cellar/node@22/22.22.3/bin/node","scripts/verify-architecture.ts"]`
- 명령 결과: 정상 종료, 종료 코드 0, 신호 없음
- 검증 시도 결과: 통과
- 실행기: 실제 자식 프로세스
- 관련 기준: `AC-3`
- 소스 HEAD: `d1a873f7c61a276a9fb42abb2061c7cd59723502`
- 검증 입력: `build.ts`, `data/projects.sqlite3`, `docs/architecture`, `docs/specs/ecosystem.md`, `package.json`, `scripts`, `src`, `test`
- 소스 식별: `3947ed1a943e33e70db9f196eb7b3c3a51e80aa25e8c57ce4bf304a14bf96196`
- 기준 정의 식별: `c3d5ef812a7839225695df5be97772a72043085db0631fc1c64e88d1d8bb0acd`
- 검증 중 소스 유지: 확인
- 검증 중 실행 환경 유지: 확인
- 출력: stdout 5671바이트, stderr 169바이트. 비밀 노출을 피하도록 원문을 보관하지 않음.
- 한계: 선언한 입력과 기준만 검사한다. 명령 종료와 기준 연결의 적절성은 별도 검토하며 현재 적용 여부는 소스·기준·실행 환경을 다시 대조한다.

<a id="attempt-49f118de-6810-498e-b2f0-4da4ec2b024e"></a>
## 검증 시도 — 2026-12-02T13:23:02.035Z

- 시도 ID: `attempt-49f118de-6810-498e-b2f0-4da4ec2b024e`
- 실행 시각: 2026-12-02T13:23:01.810Z ~ 2026-12-02T13:23:02.035Z
- 명령과 인자: `["/opt/homebrew/Cellar/node@22/22.22.3/bin/node",".www/sqlite-ipc/compare-portability.mts"]`
- 명령 결과: 정상 종료, 종료 코드 0, 신호 없음
- 검증 시도 결과: 통과
- 실행기: 실제 자식 프로세스
- 관련 기준: `AC-4`
- 소스 HEAD: `d1a873f7c61a276a9fb42abb2061c7cd59723502`
- 검증 입력: `build.ts`, `data/projects.sqlite3`, `docs/architecture`, `docs/specs/ecosystem.md`, `package.json`, `scripts`, `src`, `test`
- 소스 식별: `3947ed1a943e33e70db9f196eb7b3c3a51e80aa25e8c57ce4bf304a14bf96196`
- 기준 정의 식별: `c3d5ef812a7839225695df5be97772a72043085db0631fc1c64e88d1d8bb0acd`
- 검증 중 소스 유지: 확인
- 검증 중 실행 환경 유지: 확인
- 검증 의존 원문: `.www/mac-gui/run-UD8x9d/result.json` (1180바이트, sha256 5d48ad36ea8d2b6c7c541a800f9ccc8f1919e8449f3f145a732833c2fb08599e), `.www/mac-gui/run-asar.mts` (5404바이트, sha256 076be35b2c77b54b0fe1828df82fbcbf6d4b71f3720a96bca597277e3bef417b), `.www/sqlite-ipc/compare-portability.mts` (2919바이트, sha256 6859d3c75eb97e21b568b9c3262b5259756a6fda7258a7c421a303ad1ad71a12), `.www/windows-map-check/mac-bundled-catalog.json` (2752바이트, sha256 69658d5967bf37a1958792ddb1f3ccb29c22f815cb8fd821bb4b770991bf0181), `.www/windows-map-check/mac-source-catalog.json` (2752바이트, sha256 7bb689e726a7c7f654d4fe7234355d7fee7f4c83796e172ec057b8de230cc103), `.www/windows-map-check/probe.mts` (4634바이트, sha256 ebfb6e50064eef356213fe006c9544f0e78b6041f2c0c5192072c6250f523d1e), `.www/windows-map-check/verify-map.mts` (1333바이트, sha256 280ffef4e8ea92d7352db19c62685635497ab87f54bd914e0ea8b8023119d420), `.www/windows-map-check/windows-after-upgrade.json` (2083바이트, sha256 b940af17b776a7714cc55fa2da74b86eef835145f3b3736b4e7f6635545f375d), `.www/windows-map-check/windows-before-upgrade.json` (2083바이트, sha256 b940af17b776a7714cc55fa2da74b86eef835145f3b3736b4e7f6635545f375d), `.www/windows-map-check/windows-electron-catalog.json` (2756바이트, sha256 5295a01f7a44b47d76727dd9ec5956ded9865d9ca5186dc73b4868c72d11b95a), `.www/windows-map-check/windows-fresh-renderer.json` (748바이트, sha256 3fe5b4f50cf58e857073eea4ee959ea6632dfdca7ea87ceee21397f1de4a8061), `.www/windows-map-check/windows-fresh-user-catalog.json` (2751바이트, sha256 be948d34ab6befeece1f3a9b0c3dbcfe355c74f72329ce5d4792b1cbeec54b67), `.www/windows-map-check/windows-node-catalog.json` (2751바이트, sha256 be948d34ab6befeece1f3a9b0c3dbcfe355c74f72329ce5d4792b1cbeec54b67), `.www/windows-map-check/windows-renderer.json` (788바이트, sha256 b934ce8a0468eeacd380643476280287fed28e57fde40e3cc68c07311ecf5123), `.www/windows-map-check/windows-source-catalog.json` (2751바이트, sha256 30ae60ec7f7d7be2c87194397db3a1f8930213bcd928d37a3d586a7d50f2f866)
- 검증 중 원문 유지: 확인
- 출력: stdout 435바이트, stderr 610바이트. 비밀 노출을 피하도록 원문을 보관하지 않음.
- 한계: 선언한 입력과 기준만 검사한다. 명령 종료와 기준 연결의 적절성은 별도 검토하며 현재 적용 여부는 소스·기준·실행 환경을 다시 대조한다.


## 기준별 관찰

| 기준 | 실제 입력과 결과 |
| --- | --- |
| AC-1 | 전체 구조 snapshot을 발행하고 SQLite 관계와 근거 행에서 복원한 결과를 생성 JSON과 깊은 동등 비교로 확인했다. 현재 배포본에서 노드 행 283개, 관계 행 835개, 근거 행 584개, 상태도 행 1개를 확인했다. |
| AC-2 | 저장소·CLI 집중 검사에서 중복 발행, 실패 뒤 이전 현재 지도 유지, 기존 FTA 보존, 무결성 위반 거부를 확인했다. |
| AC-3 | macOS Electron에서 FTA 전용 사용자 프로필을 준비해 현재 WWW 지도를 열고 계층·검색·참조·상태도를 탐색했다. 실행 기록과 화면은 `.www/evidence/architecture-z2O2Xa/result.json`과 같은 디렉터리에 있다. 소스가 없는 별도 ASAR와 빈 작업 폴더에서도 `arch.www`가 표시됐다. |
| AC-4 | Windows Electron 39.8.10 ASAR를 기존 FTA 전용 프로필과 새 프로필로 각각 열었다. 두 창에서 표시된 루트와 IPC 전체 snapshot이 원본과 일치했다. 기존 프로필 파일의 시작·종료 SHA-256도 같았다. macOS·Windows에서 Git DB와 배포 DB를 각각 동일 바이트로 옮겨 모든 테이블의 행 지문을 대조했다. 맥의 공식 시도는 두 호스트의 원자료를 현재 DB와 다시 대조했으며 실행 파일과 검사 원자료를 영수증의 artifact 해시에 묶었다. |

최종 지도 digest는 `93925f558d6527595fd8d9bc40f733417d6c2ecd096aafd0f15733d1b3e23cf2`이다. Windows 초기 패키지 실행은 실패했고, 원인 격리 자료와 이전 시도는 `.www/windows-map-check/`에 보존했다. 새 번들에서 관측한 결과만 위 기준에 연결했다. 배포사 서명·자동 업데이트 서버는 이 검증 범위에 포함하지 않았다.

추가 실측 원자료는 `.www/mac-gui/run-UD8x9d/result.json`, `.www/windows-map-check/windows-renderer.json`, `.www/windows-map-check/windows-fresh-renderer.json`이다. 두 플랫폼에서 관찰한 DB 파일별·테이블별 지문은 같은 Windows 증거 디렉터리의 `*-catalog.json`에 있다.

## 첫 독립 검토

공유 검토 core가 사용자 지침에 따라 요청한 모델과 서버가 선택한 모델은 모두 `gpt-6.1-terra`였다. 2026-12-02 검토 `review-87fdaf5d-0cc8-4604-9c34-0fc7e1c4ba19`는 AC-4에 추가 실측이 필요하다고 판정했다. FTA 전용 프로필에서 새 앱을 여는 사례는 확인했다. 같은 프로필에서 구버전 WWW 지도 A를 본 뒤 앱을 교체하고 새 WWW 지도 B를 여는 사례는 첫 시도의 범위 밖이었다. 원문은 `.www/evidence/reviews/review-87fdaf5d-0cc8-4604-9c34-0fc7e1c4ba19/terra.json`에 보존했다.

<a id="attempt-e17a8aa7-6bee-4242-a9d4-1e65246b2da4"></a>
## 검증 시도 — 2026-12-02T13:26:32.569Z

- 시도 ID: `attempt-e17a8aa7-6bee-4242-a9d4-1e65246b2da4`
- 실행 시각: 2026-12-02T13:26:32.333Z ~ 2026-12-02T13:26:32.569Z
- 명령과 인자: `["/opt/homebrew/Cellar/node@22/22.22.3/bin/node",".www/sqlite-ipc/compare-upgrade.mts"]`
- 명령 결과: 정상 종료, 종료 코드 0, 신호 없음
- 검증 시도 결과: 통과
- 실행기: 실제 자식 프로세스
- 관련 기준: `AC-4`
- 소스 HEAD: `d1a873f7c61a276a9fb42abb2061c7cd59723502`
- 검증 입력: `build.ts`, `data/projects.sqlite3`, `docs/architecture`, `docs/specs/ecosystem.md`, `package.json`, `scripts`, `src`, `test`
- 소스 식별: `3947ed1a943e33e70db9f196eb7b3c3a51e80aa25e8c57ce4bf304a14bf96196`
- 기준 정의 식별: `c3d5ef812a7839225695df5be97772a72043085db0631fc1c64e88d1d8bb0acd`
- 검증 중 소스 유지: 확인
- 검증 중 실행 환경 유지: 확인
- 검증 의존 원문: `.www/mac-gui/run-upgrade.mts` (6730바이트, sha256 b133ee08aed522353e9fb6e5942116cc322a96b834963d945bb97be229024a5a), `.www/mac-gui/upgrade-2Z3VGe/after-source-free-asar.png` (328715바이트, sha256 92144b485941a604b2df7d17bfb58742a35b33ef99b7e0edb9557157be5a3bd9), `.www/mac-gui/upgrade-2Z3VGe/before-source-free-asar.png` (328736바이트, sha256 be8436c3ec168c4be2b569f12c085ae7b1420e7e05113373cadde8e36a314143), `.www/mac-gui/upgrade-2Z3VGe/result.json` (3541바이트, sha256 5a449b62b0e9c7e7d493dbbc48483b51731b5545720a5f8384176db03fa24559), `.www/sqlite-ipc/compare-upgrade.mts` (2548바이트, sha256 21f4326bef8efd572079b0358221b707367efb4469dc8618ff0a837d9e58abde), `.www/windows-map-check/release-swap/A-catalog.json` (2750바이트, sha256 99f5401be7dff7c67efcec41632d28d34dd7c022780a15846c5b7c1222d29d03), `.www/windows-map-check/release-swap/A.json` (2003바이트, sha256 327b4519c74cb524cc244988f4cb1a887ee9f63f776b0996fa9c56e39d3eac96), `.www/windows-map-check/release-swap/A.png` (76891바이트, sha256 a299471563378fcee885e392a732f3cfcb433c49798b13e04d623f857898a46e), `.www/windows-map-check/release-swap/B-catalog.json` (2750바이트, sha256 99f5401be7dff7c67efcec41632d28d34dd7c022780a15846c5b7c1222d29d03), `.www/windows-map-check/release-swap/B.json` (2003바이트, sha256 0df8a0d7f8f249d9bf3a64e5df5a9ee3fc0aede9b84b4ee3be1d47e1804ee1aa), `.www/windows-map-check/release-swap/B.png` (76891바이트, sha256 a299471563378fcee885e392a732f3cfcb433c49798b13e04d623f857898a46e), `.www/windows-map-check/release-swap/image-info.mts` (640바이트, sha256 e0780e25809a55f5e4fc511d7ab0f0a03abb06b9edf6078587ffa5e1cb34b80c), `.www/windows-map-check/release-swap/swap-probe.mts` (5054바이트, sha256 8d5d673b7af3a413beb27c70ff5ae6ecb3aa1221e3c498c693f9b1037e0cca06)
- 검증 중 원문 유지: 확인
- 출력: stdout 409바이트, stderr 0바이트. 비밀 노출을 피하도록 원문을 보관하지 않음.
- 한계: 선언한 입력과 기준만 검사한다. 명령 종료와 기준 연결의 적절성은 별도 검토하며 현재 적용 여부는 소스·기준·실행 환경을 다시 대조한다.


## 같은 설치 경로에서 WWW 지도 A를 B로 교체

2026-12-02 macOS와 Windows에서 각각 같은 설치 경로와 같은 사용자 프로필을 두 번 사용했다. 첫 앱의 실제 화면·IPC는 `1efea186ea891499b8f16c08b8609cb0fc2f7d2fb774d6d4d7c000965e388f0b`을 반환했다. 프로세스 종료를 확인하고 app.asar 파일을 교체한 뒤 다시 시작했다. 두 OS의 두 번째 화면·IPC 모두 최종 digest `93925f558d6527595fd8d9bc40f733417d6c2ecd096aafd0f15733d1b3e23cf2`와 루트 `arch.www`를 표시했다.

- macOS는 실제 초기 빌드와 최종 빌드를 실행했다. 두 프로세스 모두 정상 종료했고 FTA 전용 프로필 DB의 inode, SHA-256과 FTA 값은 같았다. 전후 화면과 원자료는 `.www/mac-gui/upgrade-2Z3VGe/`에 있다.
- Windows의 A는 보존된 구버전 배포 DB를 최종 호스트 코드와 조합했다. B는 최종 배포 DB를 포함하며 main/preload/renderer 바이트는 A와 같다. A를 빈 프로필에서 실행해 구 WWW 지도가 사용자 DB에도 들어간 상태를 만들었다. B 실행 뒤 사용자 DB에 A가 남고 FTA DB 바이트도 동일한데 화면과 IPC는 B를 표시했다. 각 종료 후 검사 프로세스 수는 0이다. 전후 ASAR·DB 지문, 진행 시각, 화면·IPC와 프로필 포인터는 `.www/windows-map-check/release-swap/summary.json`, `A.json`, `B.json`, `A-catalog.json`, `B-catalog.json`, `A.png`, `B.png`에 있다.
- 공식 검증 영수증 `attempt-e17a8aa7-6bee-4242-a9d4-1e65246b2da4`는 양 OS의 전후 결과와 스크린샷·실측 코드·비교 코드의 해시를 보존한다. macOS의 비교 프로세스가 각 원자료와 최종 배포 DB를 다시 읽어 검증했다.

이 실측은 사용자 프로필을 보존한 설치 파일 교체에 한정한다.
