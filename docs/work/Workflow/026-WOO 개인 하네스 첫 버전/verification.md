# 검증 이력

이 기록은 이전 로컬 소스에서 수행한 검증의 요약이다. 통합한 소스의 현행 수용 판정은 같은 UUID의 작업 기록에서 다시 확인한다.

원래 단계는 `verifying`였다. 기준 10개 중 10개가 원본 원장에 통과로 기록돼 있었다.

- `H01` `passed`
- `H02` `passed`
- `H03` `passed`
- `H04` `passed`
- `H05` `passed`
- `H06` `passed`
- `H07` `passed`
- `H08` `passed`
- `H09` `passed`
- `H10` `passed`

마지막 원본 독립 검토 판정은 `fail`였다.

## H01–H10과 구현 경계

| 기준 | 확인 대상 |
|---|---|
| H01 | QUICK·BUILD·EXPLORE·VERIFY 요청 분류와 과한 검토 생략 |
| H02–H04 | 탐색 과제와 실행 기록, 격리 사본, 중복 실행 없는 재개 |
| H05–H06 | 관련 없는 보고서 변경 시 전체 검사 생략, 연속 편집의 집중 검사와 동결 후보 전체 검사 1회 |
| H07 | 검사 누락·기대값 변경을 차단하고 정상 변경 수용 |
| H08–H09 | 403 반복 방지와 시간·호출 예산, 재개 조건 |
| H10 | 실제 Native가 BoxBox 격리 사본에서 제안·수정하고 동일한 동결 기준으로 평가 |

이전 전체 실행에서 H02·H10은 재사용 가능한 동일 입력의 실제 BoxBox 비교를 참조했다. 요청 문구만 바꾼 실험에서는 새 Native 호출 없이 그 증거를 재사용했다.

후속 Terra는 영어로 패치 적용을 금지한 문장을 쓰기 범위로 처리하는 반례를 발견했다. 부정 구문을 보강한 뒤 같은 입력에서 결과가 격리 사본 쓰기에서 읽기 전용으로 바뀌었다. 집중 테스트와 문구 대조를 수행했다. 이후 수정과 최신 main을 합친 소스에 대한 공식 H01–H10 인수와 독립 검토는 별도로 확인한다.

<a id="attempt-45b28269-f152-4749-8f0b-1ea5b8b95f68"></a>
## 검증 시도 — 2026-12-15T00:58:28.927Z

- 시도 ID: `attempt-45b28269-f152-4749-8f0b-1ea5b8b95f68`
- 실행 시각: 2026-12-15T00:57:08.606Z ~ 2026-12-15T00:58:28.927Z
- 명령과 인자: `["/Users/woojongho/.bun/bin/bun","test","test/woo-harness.test.ts"]`
- 명령 결과: 정상 종료, 종료 코드 0, 신호 없음
- 검증 시도 결과: 통과
- 실행기: 실제 자식 프로세스
- 관련 기준: `H01`, `H03`, `H04`, `H05`, `H06`, `H07`, `H08`, `H09`
- 소스 HEAD: `4e079fe5a53f5ae30f4467bcdfb9126a9f4fa9ec`
- 검증 입력: `package-lock.json`, `package.json`, `scripts/package.json`, `scripts/woo-harness`, `scripts/workflow`, `skills/woo-explore`, `skills/woo-intent`, `skills/woo-verification`, `test/woo-harness.test.ts`
- 소스 식별: `3c174f0b0529c4c071d2e53a5853e26b74b53751b7127e552d0f7661e94d1b5b`
- 기준 정의 식별: `c9c9dfacb9113ad31826530f5aaba19c4998d28463727103f5372d8524d04ba1`
- 검증 중 소스 유지: 확인
- 검증 중 실행 환경 유지: 확인
- 출력: stdout 28바이트, stderr 4233바이트. 비밀 노출을 피하도록 원문을 보관하지 않음.
- 한계: 선언한 입력과 기준만 검사한다. 명령 종료와 기준 연결의 적절성은 별도 검토하며 현재 적용 여부는 소스·기준·실행 환경을 다시 대조한다.

<a id="attempt-ae1309dc-732c-4c85-b401-ae03029078b7"></a>
## 검증 시도 — 2026-12-15T01:00:36.204Z

- 시도 ID: `attempt-ae1309dc-732c-4c85-b401-ae03029078b7`
- 실행 시각: 2026-12-15T01:00:35.274Z ~ 2026-12-15T01:00:36.204Z
- 명령과 인자: `["/Users/woojongho/.hermes/node/bin/node","--disable-warning=MODULE_TYPELESS_PACKAGE_JSON",".www/evidence/work-7d292896-a63d-4c11-9e1b-fa8df04db79c/recheck-boxbox-current.ts"]`
- 명령 결과: 정상 종료, 종료 코드 0, 신호 없음
- 검증 시도 결과: 통과
- 실행기: 실제 자식 프로세스
- 관련 기준: `H02`, `H10`
- 소스 HEAD: `0d3a0e964314c666804aa7b429f112496171f1bb`
- 검증 입력: `package-lock.json`, `package.json`, `scripts/package.json`, `scripts/woo-harness/cli.ts`, `scripts/woo-harness/environment.ts`, `scripts/woo-harness/evaluation.ts`, `scripts/woo-harness/native-process.ts`, `scripts/woo-harness/review-process.ts`, `scripts/woo-harness/review-provider.ts`, `scripts/woo-harness/review.ts`, `scripts/woo-harness/snapshot.ts`, `scripts/woo-harness/state.ts`, `scripts/woo-harness/verification.ts`, `scripts/woo-harness/watchdog-process.ts`, `scripts/workflow`
- 소스 식별: `47960bdf405a670e84ec8e9570e21eacba2a50bc483d7960cf8ead9d3f32b713`
- 기준 정의 식별: `bdc04e34d8df5c09aac1e4390cda9c69e73d1e3b1944743f307faf96ea26c3b0`
- 검증 중 소스 유지: 확인
- 검증 중 실행 환경 유지: 확인
- 출력: stdout 1220바이트, stderr 0바이트. 비밀 노출을 피하도록 원문을 보관하지 않음.
- 한계: 선언한 입력과 기준만 검사한다. 명령 종료와 기준 연결의 적절성은 별도 검토하며 현재 적용 여부는 소스·기준·실행 환경을 다시 대조한다.


## 2026-12-15 실제 BoxBox 고정 평가

BoxBox 0.2.9의 실제 TypeScript 스캐너에서 단항 부정 뒤 정규식을 처리하는 경계에 문제가 있었다. 단항 부정이 피연산자를 기다리는 상태에서는 정규식 전환이 가능해야 한다는 가설을 세웠다. 정규식 내부 공백을 바꾸거나 후위 non-null 뒤의 모호한 슬래시를 수용하면 후보를 기각하기로 했다.

- `run-7727a61d-513b-4f36-879f-bbfdf57fe15e`에서 수정 권한을 격리된 후보의 `product/engine/typescript/16_token-preservation.ts`로 제한했다. 실제 Native 1회와 별도 읽기 전용 Codex Terra 검토 1회를 사용했다.
- 계획 지문 `0a23cdce28358c5417c0852affd16122131f8f470d910b81b6c9fb44dcead98e`를 동결한 뒤 기준 스캐너 2/3, 후보 3/3을 관측했다. 같은 후보에서 토큰·레이아웃 보존 회귀 107개가 통과했다. 원본 스캐너의 SHA-256이 처음과 일치했다.
- 앞선 검사는 파일 입출력의 관측 범위를 정적으로 증명하지 못해 평가가 차단됐다. 마지막 검사는 정적으로 읽을 수 있는 동일한 파일 입출력과 개행까지 포함한 기대 바이트를 동결했다. 이전 결과는 차단·실패 이력으로 보존했다.
- 공식 하네스 상태는 `COMPLETED / ACCEPTABLE`이며 원문·환경 적용성이 확인됐다. 작업 원장의 H02·H10에 `attempt-ae1309dc`를 연결했다. 설치된 BoxBox의 버전과 코드는 변경하지 않았다.

[관련 GitHub 이슈 #143](https://github.com/Woo-JongHo/www/issues/143)

<a id="attempt-c7238369-aa21-4a80-99b0-d358fd59aa4c"></a>
## 검증 시도 — 2026-12-15T01:03:23.058Z

- 시도 ID: `attempt-c7238369-aa21-4a80-99b0-d358fd59aa4c`
- 실행 시각: 2026-12-15T01:02:00.109Z ~ 2026-12-15T01:03:23.058Z
- 명령과 인자: `["/Users/woojongho/.bun/bin/bun","test","test/woo-harness.test.ts"]`
- 명령 결과: 정상 종료, 종료 코드 0, 신호 없음
- 검증 시도 결과: 통과
- 실행기: 실제 자식 프로세스
- 관련 기준: `H01`, `H03`, `H04`, `H05`, `H06`, `H07`, `H08`, `H09`
- 소스 HEAD: `0d3a0e964314c666804aa7b429f112496171f1bb`
- 검증 입력: `package-lock.json`, `package.json`, `scripts/package.json`, `scripts/woo-harness`, `scripts/workflow`, `skills/woo-explore`, `skills/woo-intent`, `skills/woo-verification`, `test/woo-harness.test.ts`
- 소스 식별: `fc44706fffb89aad2de4d2187123c2563725aae44af9fe8062ed49ea73710109`
- 기준 정의 식별: `c9c9dfacb9113ad31826530f5aaba19c4998d28463727103f5372d8524d04ba1`
- 검증 중 소스 유지: 확인
- 검증 중 실행 환경 유지: 확인
- 출력: stdout 28바이트, stderr 4233바이트. 비밀 노출을 피하도록 원문을 보관하지 않음.
- 한계: 선언한 입력과 기준만 검사한다. 명령 종료와 기준 연결의 적절성은 별도 검토하며 현재 적용 여부는 소스·기준·실행 환경을 다시 대조한다.

<a id="attempt-803f3673-ba94-4ebf-bf02-52b0b52b0e66"></a>
## 검증 시도 — 2026-12-15T01:16:39.413Z

- 시도 ID: `attempt-803f3673-ba94-4ebf-bf02-52b0b52b0e66`
- 실행 시각: 2026-12-15T01:16:38.473Z ~ 2026-12-15T01:16:39.413Z
- 명령과 인자: `["/Users/woojongho/.hermes/node/bin/node","--disable-warning=MODULE_TYPELESS_PACKAGE_JSON",".www/evidence/work-7d292896-a63d-4c11-9e1b-fa8df04db79c/recheck-boxbox-current.ts"]`
- 명령 결과: 정상 종료, 종료 코드 0, 신호 없음
- 검증 시도 결과: 통과
- 실행기: 실제 자식 프로세스
- 관련 기준: `H02`, `H10`
- 소스 HEAD: `51fb84352ddf50a7ee2a9be3f1fcd5f254eebcf4`
- 검증 입력: `package-lock.json`, `package.json`, `scripts/package.json`, `scripts/woo-harness/cli.ts`, `scripts/woo-harness/environment.ts`, `scripts/woo-harness/evaluation.ts`, `scripts/woo-harness/native-process.ts`, `scripts/woo-harness/review-process.ts`, `scripts/woo-harness/review-provider.ts`, `scripts/woo-harness/review.ts`, `scripts/woo-harness/snapshot.ts`, `scripts/woo-harness/state.ts`, `scripts/woo-harness/verification.ts`, `scripts/woo-harness/watchdog-process.ts`, `scripts/workflow`
- 소스 식별: `20d2aedf55dd862b43cc86c62fe8c050c6af2dffd85c73d8d72d42c8fd0c0185`
- 기준 정의 식별: `bdc04e34d8df5c09aac1e4390cda9c69e73d1e3b1944743f307faf96ea26c3b0`
- 검증 중 소스 유지: 확인
- 검증 중 실행 환경 유지: 확인
- 출력: stdout 1220바이트, stderr 0바이트. 비밀 노출을 피하도록 원문을 보관하지 않음.
- 한계: 선언한 입력과 기준만 검사한다. 명령 종료와 기준 연결의 적절성은 별도 검토하며 현재 적용 여부는 소스·기준·실행 환경을 다시 대조한다.

<a id="attempt-cf39540b-ce80-44e0-a21b-b62846dc6ec2"></a>
## 검증 시도 — 2026-12-15T01:18:05.403Z

- 시도 ID: `attempt-cf39540b-ce80-44e0-a21b-b62846dc6ec2`
- 실행 시각: 2026-12-15T01:16:40.034Z ~ 2026-12-15T01:18:05.403Z
- 명령과 인자: `["/Users/woojongho/.bun/bin/bun","test","test/woo-harness.test.ts"]`
- 명령 결과: 정상 종료, 종료 코드 0, 신호 없음
- 검증 시도 결과: 통과
- 실행기: 실제 자식 프로세스
- 관련 기준: `H01`, `H03`, `H04`, `H05`, `H06`, `H07`, `H08`, `H09`
- 소스 HEAD: `51fb84352ddf50a7ee2a9be3f1fcd5f254eebcf4`
- 검증 입력: `package-lock.json`, `package.json`, `scripts/package.json`, `scripts/woo-harness`, `scripts/workflow`, `skills/woo-explore`, `skills/woo-intent`, `skills/woo-verification`, `test/woo-harness.test.ts`
- 소스 식별: `ad7c88185da40f6c3d0937b7d00b3e5da20ccf186f3e8f97d61cc75c21c65003`
- 기준 정의 식별: `c9c9dfacb9113ad31826530f5aaba19c4998d28463727103f5372d8524d04ba1`
- 검증 중 소스 유지: 확인
- 검증 중 실행 환경 유지: 확인
- 출력: stdout 28바이트, stderr 4242바이트. 비밀 노출을 피하도록 원문을 보관하지 않음.
- 한계: 선언한 입력과 기준만 검사한다. 명령 종료와 기준 연결의 적절성은 별도 검토하며 현재 적용 여부는 소스·기준·실행 환경을 다시 대조한다.

PR #155의 Windows 잠금 변경이 평가 구현 지문에 포함돼 이전 실행을 현재 근거로 재사용하지 않았다. 최신 잠금 코드에서 `run-23fa91e1-b487-474f-bff0-a9298fa959e9`을 새로 실행해 동일 고정 입력의 기준 2/3·후보 3/3, 실제 Native 1회와 읽기 전용 Terra 검토 1회, 같은 후보의 보존 검사 107건을 확인했다. 공식 원장에 H02·H10 `attempt-803f3673` 및 나머지 여덟 기준 `attempt-cf39540b`를 연결했다.

<a id="attempt-75c54873-3da2-4cbd-864d-47538f1f458a"></a>
## 검증 시도 — 2026-12-15T01:25:10.108Z

- 시도 ID: `attempt-75c54873-3da2-4cbd-864d-47538f1f458a`
- 실행 시각: 2026-12-15T01:23:43.786Z ~ 2026-12-15T01:25:10.108Z
- 명령과 인자: `["/Users/woojongho/.bun/bin/bun","test","test/woo-harness.test.ts"]`
- 명령 결과: 정상 종료, 종료 코드 0, 신호 없음
- 검증 시도 결과: 통과
- 실행기: 실제 자식 프로세스
- 관련 기준: `H01`, `H03`, `H04`, `H05`, `H06`, `H07`, `H08`, `H09`
- 소스 HEAD: `51fb84352ddf50a7ee2a9be3f1fcd5f254eebcf4`
- 검증 입력: `package-lock.json`, `package.json`, `scripts/package.json`, `scripts/woo-harness`, `scripts/workflow`, `skills/woo-explore`, `skills/woo-intent`, `skills/woo-verification`, `test/woo-harness.test.ts`
- 소스 식별: `6c8228e141acd1476598adea61812b2558a29f2cb81d315994fb733ba8b80d66`
- 기준 정의 식별: `c9c9dfacb9113ad31826530f5aaba19c4998d28463727103f5372d8524d04ba1`
- 검증 중 소스 유지: 확인
- 검증 중 실행 환경 유지: 확인
- 출력: stdout 28바이트, stderr 4242바이트. 비밀 노출을 피하도록 원문을 보관하지 않음.
- 한계: 선언한 입력과 기준만 검사한다. 명령 종료와 기준 연결의 적절성은 별도 검토하며 현재 적용 여부는 소스·기준·실행 환경을 다시 대조한다.

2026-12-15 추가 독립 검토에서 H06의 편집별 집중 검사 근거가 부족하다고 판단했다. 중간 편집이 만드는 잘못된 결과와 수정한 결과를 각 편집 직후 별도 검사 프로세스로 확인하는 회귀를 보강했다. 첫 집중 검사는 불일치, 둘째는 통과였고 각 검사에서 읽은 후보 지문이 다르다. 두 집중 검사 전후에 전체 검증 원장이 비어 있었고, 동결 후 전체 검사 한 번을 기록했다. 같은 실행을 재개한 뒤 전체 검사 기록이 늘지 않았다. 공식 원장에 `attempt-75c54873`을 연결했다.

<a id="attempt-91b7029d-c934-44de-9511-35fc3dc4e688"></a>
## 검증 시도 — 2026-12-15T01:44:42.897Z

- 시도 ID: `attempt-91b7029d-c934-44de-9511-35fc3dc4e688`
- 실행 시각: 2026-12-15T01:43:19.213Z ~ 2026-12-15T01:44:42.897Z
- 명령과 인자: `["/Users/woojongho/.bun/bin/bun","test","test/woo-harness.test.ts"]`
- 명령 결과: 정상 종료, 종료 코드 0, 신호 없음
- 검증 시도 결과: 통과
- 실행기: 실제 자식 프로세스
- 관련 기준: `H01`, `H03`, `H04`, `H05`, `H06`, `H07`, `H08`, `H09`
- 소스 HEAD: `4180acc69523eaf291e37b504ad0116200eef7e0`
- 검증 입력: `package-lock.json`, `package.json`, `scripts/package.json`, `scripts/woo-harness`, `scripts/workflow`, `skills/woo-explore`, `skills/woo-intent`, `skills/woo-verification`, `test/woo-harness.test.ts`
- 소스 식별: `44e9fa77e2a2cc62d358f64a4ec939219a57f19efb133c06010a18f1766cab82`
- 기준 정의 식별: `c9c9dfacb9113ad31826530f5aaba19c4998d28463727103f5372d8524d04ba1`
- 검증 중 소스 유지: 확인
- 검증 중 실행 환경 유지: 확인
- 출력: stdout 28바이트, stderr 4219바이트. 비밀 노출을 피하도록 원문을 보관하지 않음.
- 한계: 선언한 입력과 기준만 검사한다. 명령 종료와 기준 연결의 적절성은 별도 검토하며 현재 적용 여부는 소스·기준·실행 환경을 다시 대조한다.
