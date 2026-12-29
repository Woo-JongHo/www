# 검증 기록

<a id="attempt-077d8a41-1938-4ca8-879a-ae6d59293d18"></a>
## 검증 시도 — 2026-12-29T08:42:32.331Z

- 시도 ID: `attempt-077d8a41-1938-4ca8-879a-ae6d59293d18`
- 실행 시각: 2026-12-29T08:42:31.669Z ~ 2026-12-29T08:42:32.331Z
- 명령과 인자: `["~/.bun/bin/bun","test","test/architecture-health.test.ts","test/health-view.test.tsx"]`
- 명령 결과: 정상 종료, 종료 코드 0, 신호 없음
- 검증 시도 결과: 통과
- 실행기: 실제 자식 프로세스
- 관련 기준: `AC-1`, `AC-2`
- 소스 HEAD: `6a471c74d2fef6ccfee51456a9d6500a268523cf`
- 검증 입력: `build.ts`, `docs/architecture`, `docs/specs/ecosystem.md`, `package.json`, `scripts`, `src`, `test`
- 소스 식별: `9cdb89d2bd7d981bc3d4885bbf92afde2b9856f4365393609bf7dedda5c32b2e`
- 기준 정의 식별: `495f4422a850e6a04e2d8bda0af31a3182af97e565a98a79847c3ad608a2768e`
- 검증 중 소스 유지: 확인
- 검증 중 실행 환경 유지: 확인
- 출력 크기: stdout 28바이트, stderr 800바이트
- 실행 원문: 보관하지 않음
- 한계: 선언한 입력과 기준만 검사한다. 명령 종료와 기준 연결의 적절성은 별도 검토하며 현재 적용 여부는 소스·기준·실행 환경을 다시 대조한다.

<a id="attempt-19a8ea65-1783-4191-9a0e-8fd41eb4085b"></a>
## 검증 시도 — 2026-12-29T08:42:36.572Z

- 시도 ID: `attempt-19a8ea65-1783-4191-9a0e-8fd41eb4085b`
- 실행 시각: 2026-12-29T08:42:32.876Z ~ 2026-12-29T08:42:36.572Z
- 명령과 인자: `["~/.hermes/node/bin/node","scripts/verify-home.ts","--project-navigation-only"]`
- 명령 결과: 정상 종료, 종료 코드 0, 신호 없음
- 검증 시도 결과: 통과
- 실행기: 실제 자식 프로세스
- 관련 기준: `AC-3`
- 소스 HEAD: `6a471c74d2fef6ccfee51456a9d6500a268523cf`
- 검증 입력: `build.ts`, `docs/architecture`, `docs/specs/ecosystem.md`, `package.json`, `scripts`, `src`, `test`
- 소스 식별: `9cdb89d2bd7d981bc3d4885bbf92afde2b9856f4365393609bf7dedda5c32b2e`
- 기준 정의 식별: `9e135dcc962756eeaf4eaae8ca5e3b93356b9fc2c958d10275c1bc9f28913535`
- 검증 중 소스 유지: 확인
- 검증 중 실행 환경 유지: 확인
- 출력 크기: stdout 2854바이트, stderr 169바이트
- 실행 원문: 보관하지 않음
- 한계: 선언한 입력과 기준만 검사한다. 명령 종료와 기준 연결의 적절성은 별도 검토하며 현재 적용 여부는 소스·기준·실행 환경을 다시 대조한다.

## 동일 산식 대조 및 보충 검증

- 6a471c74의 점수는 69.13이다. 기존 미커밋 변경을 포함해 이번 작업 직전에 따로 보존한 src와 test는 69.20, 최종 작업본은 70.10이다. 이번 작업의 차이는 +0.90이다. 응집도 8.18 유지, 결합도 10.20→10.42, 변경 용이성 9.65→9.68, 복잡도 3.03→3.04, 중복성 7.50→8.00, 경계 명확성 10 유지, 상태 관리 4.67→4.81, 테스트 용이성 5.52 유지, 장애 격리 7 유지, 확장성 3.45 유지. HEAD와 비교하면 확장성은 0.01 하락했다.
- WorkspaceApp의 내부 직접 참조는 32개에서 29개, useState 호출은 10개에서 6개로 감소했다. 대시보드·선택 상태 소유권 이동과 보이는 턴 요약, 두 지도의 드래그 처리 통합을 확인했다.
- 이 사본의 post-commit 설치 뒤 git hook run post-commit이 성공했고 HEAD가 첫 항목인 669건의 기록을 생성했다. 임시 Git 저장소에서 커밋, 미커밋 소스·무시 파일 분리, 병합 첫 부모, 기존 훅 보존을 검사했다. 669건의 변경 파일을 별도 diff-tree로 비교했고 12건은 Git 원본을 직접 추출해 열 항목과 합계의 일치를 확인했다.
- npm run check는 실행 프로세스에서만 Codex의 GIT_CONFIG_COUNT와 연관 KEY·VALUE를 제외했다. Bun 1,913건, Node 278건 전부 통과했고 환경·구조·소스·워크플로·타입 검사와 빌드도 통과했다. 지도 지문 8e085b617fe66d004ef3a161b98158ce79b2d93275a8466268ac3177d46362bb. Node 모듈 형식과 실험적 SQLite 경고가 있었다.
- 실제 Electron과 합성 Native에서 verify-architecture 109개, verify-home --project-navigation-only 34개, verify-sessions 81개 관찰을 통과했다. 프로브에서는 빌드 자료를 읽는다. 개발 앱 새로고침의 별도 프로세스 호출은 정적 검토와 CLI 실행으로 확인했으며 개발 앱 직접 클릭까지 확인하지는 않았다.
- 로컬 증거 경로는 .www/evidence/health008의 full, cross, scores2, ui2, layout.json과 .www/evidence/architecture-H776ZM/health.png다. 파일 전체 BoxBox 정렬 제안이 남아 있다. 별도 읽기 전용 Terra 검토에서 지적한 무시 파일 제외와 새로고침 재측정을 수정하고 재검토했다. 외부 전송이 필요한 공식 검토는 이전 자동 승인 거부 이후 실행하지 않았으며 완료 상태로 승격하지 않았다.
