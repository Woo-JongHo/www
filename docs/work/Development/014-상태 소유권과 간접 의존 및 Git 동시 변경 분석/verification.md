# 검증 기록

<a id="attempt-0ca5a2d0-1f29-4f1b-9fa3-6434078dbb3c"></a>
## 검증 시도 — 2026-12-29T16:15:06.791Z

- 시도 ID: `attempt-0ca5a2d0-1f29-4f1b-9fa3-6434078dbb3c`
- 실행 시각: 2026-12-29T16:09:57.552Z ~ 2026-12-29T16:15:06.791Z
- 명령과 인자: `["~/.hermes/node/lib/node_modules/npm/bin/npm-cli.js","run","check"]`
- 명령 결과: 정상 종료, 종료 코드 0, 신호 없음
- 검증 시도 결과: 통과
- 실행기: 실제 자식 프로세스
- 관련 기준: `AC-1`, `AC-2`, `AC-3`
- 소스 HEAD: `6a471c74d2fef6ccfee51456a9d6500a268523cf`
- 검증 입력: `build.ts`, `docs/architecture`, `docs/specs/ecosystem.md`, `package.json`, `scripts`, `source-policy.json`, `spikes/tauri/build.ts`, `spikes/tauri/scripts/compare.ts`, `src`, `test`, `tsconfig.json`
- 소스 식별: `f4335b9d566407a68a8d89b17a68a532979e8d0161c5b87a1d40e05de554178b`
- 기준 정의 식별: `627790781f871a013d8b24604f94880d434208fc69dd4c1f1993463becf2ab37`
- 검증 중 소스 유지: 확인
- 검증 중 실행 환경 유지: 확인
- 출력 크기: stdout 80135바이트, stderr 223135바이트
- 실행 원문: `.www/evidence/indirect10/check.out` (80135바이트, sha256 ab60de0adfce70aa35398e6d14a8f8e5ef1a7da4eab677f08a60993d77512876), `.www/evidence/indirect10/check.err` (223135바이트, sha256 1bde180c92c65fc5f54db40239c24604e51846f33dd52bb4e42a8a5090133862)
- 한계: 선언한 입력과 기준만 검사한다. 명령 종료와 기준 연결의 적절성은 별도 검토하며 현재 적용 여부는 소스·기준·실행 환경을 다시 대조한다.
