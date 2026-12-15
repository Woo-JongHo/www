

[표시 창의 입력·휠·명령 카드 측정](visible-input-performance.md)에 #27의 후속 비교 조건, 여섯 실행의 지표와 남은 제한을 기록했다.

## remote-20261116 — 현재 머신 범위와 미실행

composer/status/Steer 회귀와 검사 스크립트까지 공식 inputs를 보강했다. source-machine GUI와 actual 모델 Steer 의미 미반영 관측을 보존한다. 현 GUI·Native runtime 실패, 실제 OS IME·Windows 미실측을 완료로 바꾸지 않는다.

실측 환경: macOS 26.5.1 arm64, Node22.23.1, Bun1.4.0, Electron39.8.10. 원문은 .www/evidence/remote-20261116/ 기준 input-scope-updates.json / codex-startup.stderr. 실제 Opus 공유 core는 allowFallback=false, executor=process, not_run/authentication, observedModel=null이며 통과가 아니다. 실제 Native 두 검사도 실패했고 추가 시작 진단은 Codex 전역 상태 SQLite 초기화 오류를 관측했다. 승인·인증·설정을 변경하지 않았다.

<a id="attempt-b18c9a0e-6974-4d46-928d-f8fd16218d9d"></a>
## 검증 시도 — 2026-11-22T16:38:18.544Z

- 시도 ID: `attempt-b18c9a0e-6974-4d46-928d-f8fd16218d9d`
- 실행 시각: 2026-11-22T16:38:13.423Z ~ 2026-11-22T16:38:18.544Z
- 명령과 인자: `["/Users/woojongho/.hermes/node/bin/node","scripts/verify-chat.ts","--command-cards"]`
- 실행 결과: 통과; 종료 코드 0, 신호 없음
- 실행기: 실제 자식 프로세스
- 관련 기준: `AC-1`, `AC-2`, `AC-3`, `AC-4`
- 소스 HEAD: `939c7efcfdbf7d1e6344f01153b857b63bee87d6`
- 검증 입력: `build.ts`, `docs/architecture`, `docs/specs`, `docs/specs/chat.md`, `package-lock.json`, `package.json`, `scripts`, `scripts/verify-chat.ts`, `source-policy.json`, `spikes/tauri/scripts`, `src`, `src/chat-composer.tsx`, `src/chat-message.tsx`, `src/chat-row-state.tsx`, `src/chat-status.ts`, `src/chat.css`, `src/command-card.tsx`, `src/command-preview.ts`, `src/native-chat.ts`, `src/native-session.ts`, `src/preload.ts`, `src/projection.ts`, `src/renderer.tsx`, `src/session-api.tsx`, `src/shared.ts`, `test`, `test/chat-state.test.ts`, `test/chat-status.test.ts`, `test/command-preview.test.ts`, `test/native-session.test.ts`, `tsconfig.json`, `tsconfig.tools.json`
- 소스 식별: `af3db5dd662c6fc593e9c3226ef2bff28ad91e5dd5e5bcea2245bf96b9ad3c34`
- 기준 정의 식별: `de4e752ca41cfec76466ff6eeed5fe421d875d40e2c889157a72bcbd776868ff`
- 검증 중 소스 유지: 확인
- 출력: stdout 19975바이트, stderr 0바이트. 비밀 노출을 피하도록 원문을 보관하지 않음.
- 한계: 선언한 입력과 기준만 검사한다. 명령 종료와 기준 연결의 적절성은 별도 검토하며 현재 적용 여부는 소스·기준·실행 환경을 다시 대조한다.

<a id="attempt-6fdc0131-7f91-446b-a10f-c23372dc9e9f"></a>
## 검증 시도 — 2026-11-23T01:04:15.348Z

- 시도 ID: `attempt-6fdc0131-7f91-446b-a10f-c23372dc9e9f`
- 실행 시각: 2026-11-23T01:04:10.587Z ~ 2026-11-23T01:04:15.348Z
- 명령과 인자: `["/Users/woojongho/.hermes/node/bin/node","scripts/verify-chat.ts","--command-cards"]`
- 명령 결과: 정상 종료, 종료 코드 0, 신호 없음
- 검증 시도 결과: 통과
- 실행기: 실제 자식 프로세스
- 관련 기준: `AC-1`, `AC-2`, `AC-3`, `AC-4`
- 소스 HEAD: `939c7efcfdbf7d1e6344f01153b857b63bee87d6`
- 검증 입력: `build.ts`, `docs/architecture`, `docs/specs`, `docs/specs/chat.md`, `package-lock.json`, `package.json`, `scripts`, `scripts/verify-chat.ts`, `source-policy.json`, `spikes/tauri/scripts`, `src`, `src/chat-composer.tsx`, `src/chat-message.tsx`, `src/chat-row-state.tsx`, `src/chat-status.ts`, `src/chat.css`, `src/command-card.tsx`, `src/command-preview.ts`, `src/native-chat.ts`, `src/native-session.ts`, `src/preload.ts`, `src/projection.ts`, `src/renderer.tsx`, `src/session-api.tsx`, `src/shared.ts`, `test`, `test/chat-state.test.ts`, `test/chat-status.test.ts`, `test/command-preview.test.ts`, `test/native-session.test.ts`, `tsconfig.json`, `tsconfig.tools.json`
- 소스 식별: `c3914c177a11c42d60e710d93ae9aac679be5fb8c5939ea5ca90e82e0f588cd6`
- 기준 정의 식별: `de4e752ca41cfec76466ff6eeed5fe421d875d40e2c889157a72bcbd776868ff`
- 검증 중 소스 유지: 확인
- 검증 중 실행 환경 유지: 확인
- 출력: stdout 19975바이트, stderr 0바이트. 비밀 노출을 피하도록 원문을 보관하지 않음.
- 한계: 선언한 입력과 기준만 검사한다. 명령 종료와 기준 연결의 적절성은 별도 검토하며 현재 적용 여부는 소스·기준·실행 환경을 다시 대조한다.

<a id="attempt-70449ddc-92ad-49df-bac3-cad3b1792b1f"></a>
## 검증 시도 — 2026-11-23T03:18:26.682Z

- 시도 ID: `attempt-70449ddc-92ad-49df-bac3-cad3b1792b1f`
- 실행 시각: 2026-11-23T03:18:15.794Z ~ 2026-11-23T03:18:26.682Z
- 명령과 인자: `["/Users/woojongho/.bun/bin/bun","test","test/native-session.test.ts","test/chat-status.test.ts","test/chat-state.test.ts"]`
- 실행 결과: 통과; 종료 코드 0, 신호 없음
- 실행기: 실제 자식 프로세스
- 관련 기준: `AC-11`, `AC-12`
- 소스 HEAD: `939c7efcfdbf7d1e6344f01153b857b63bee87d6`
- 검증 입력: `build.ts`, `docs/architecture`, `docs/specs`, `docs/specs/chat.md`, `package-lock.json`, `package.json`, `scripts`, `scripts/verify-chat.ts`, `source-policy.json`, `spikes/tauri/scripts`, `src`, `src/chat-composer.tsx`, `src/chat-message.tsx`, `src/chat-row-state.tsx`, `src/chat-status.ts`, `src/chat.css`, `src/command-card.tsx`, `src/command-preview.ts`, `src/native-chat.ts`, `src/native-session.ts`, `src/preload.ts`, `src/projection.ts`, `src/renderer.tsx`, `src/session-api.tsx`, `src/shared.ts`, `test`, `test/chat-state.test.ts`, `test/chat-status.test.ts`, `test/command-preview.test.ts`, `test/native-session.test.ts`, `tsconfig.json`, `tsconfig.tools.json`
- 소스 식별: `422a27b5d77f64ac1ba333f0bc22343a680e76d976138c7360dd5ba5180eeb91`
- 기준 정의 식별: `de4e752ca41cfec76466ff6eeed5fe421d875d40e2c889157a72bcbd776868ff`
- 검증 중 소스 유지: 확인
- 검증 의존 원문: `.www/evidence/chat-ui-7d7srI/steer-monitoring.png` (92228바이트, sha256 5256e236aa1932db7f2fc04725a8814737a7fff1c6c3bce2d77b0984d5ef0606), `.www/evidence/chat-ui-7d7srI/summary.json` (1558바이트, sha256 baf5b216849299ea019d9924eacdf7ad0f05830f2b8e5c230572432dadbaf174), `.www/evidence/chat-ui-7d7srI/workspace/fixture-calls.jsonl` (5932바이트, sha256 d6be53c9bdc9388e7f00dfb29f82f5cf5ab50134e6affe75bef8632b4d728d23), `.www/evidence/chat-ui-XszWRr/performance.json` (2288바이트, sha256 0397485434a5cab25f3b033333557f01e77705cefd7c79039801a6087b3acec4), `.www/evidence/dashboard-rollforward-20261123/chat014-current-performance.log` (1170바이트, sha256 5ddef51f7be7ea8f63e2c541e7b4da133411a23f622d4a9ce8ce05830e9bf73d), `.www/evidence/dashboard-rollforward-20261123/chat014-current-steer.log` (1279바이트, sha256 23baf972283fa27c924cb0b76d9f26c0d17a59732ba1ca47bef8a64541e5c213)
- 검증 중 원문 유지: 확인
- 출력: stdout 28바이트, stderr 12536바이트. 비밀 노출을 피하도록 원문을 보관하지 않음.
- 한계: 선언한 입력과 기준만 검사한다. 명령 종료와 기준 연결의 적절성은 별도 검토하며 현재 적용 여부는 소스·기준·실행 환경을 다시 대조한다.


- 2026-11-23 현재 트리의 실제 Electron에서 `node scripts/verify-chat.ts --steer-only`를 실행했다. 합성 Native 프로토콜에 한 번의 일반 턴 시작, 동일 턴의 Steer 3회, 마지막 명시적 중단 1회가 남았다. 반환 턴 불일치에서는 미확인과 원문 복원을 표시했고 자동 재전송 없이 다음 초안을 보존했다. 현재 `native-session`, `chat-status`, `chat-state` 집중 검사와 Electron 요약·합성 호출 원문을 `attempt-70449ddc-92ad-49df-bac3-cad3b1792b1f`에서 AC-11·AC-12에 연결했다. 미지원·다른 실패 경계 전반 및 실계정·IME의 후속 행동까지 이 범위에 포함하지 않는다.
- 별도 `--performance-only`의 현재 합성 입력→다음 프레임 p95는 짧은 화면 7.1ms, 긴 이력 대기 17.3ms, 긴 이력 실행 중 10.5ms였다. 조건별 40표본으로, 긴 이력의 대기와 실행 중 프로브에는 각각 65개와 66개 명령 카드가 있었다. renderer longtask 관측은 0건이다. 이전 표본과 빌드 지문이 다르며 같은 소스의 최적화 전후와 스크롤·실제 OS IME의 개선은 이 수치가 증명하지 않는다. AC-5·AC-7·AC-14는 보류한다. 원문은 `.www/evidence/chat-ui-XszWRr/performance.json`다.

- 2026-11-23 현재 Electron과 설치 Codex CLI 0.171.0에서 실제 Steer의 접수와 응답 반영을 별도로 관측했다. 처음 요청에는 숫자만 적도록 하고, 스트리밍 중 같은 thread·turn에 추가 지시로만 고유 표식을 제공했다. 실제 Native 접수와 같은 턴의 `completed`를 확인했다. 접수 뒤 `final_answer` 항목과 Electron의 답변 DOM 모두 마지막 줄에 그 표식을 표시했다. `turn/started`는 1회였고 중단 요청은 0회였다. 원문 `.www/evidence/chat-ui-4eMVLT/steer-real-response.json`의 SHA-256은 `3e11def53fac938a52b02b5e960b4532ec480d4bb12aafd17ef047d575444b80`이다. 읽기 전용 시험 프로필의 단일 표본이며, 실제 IME와 같은 조건의 변경 전후 입력 성능은 여전히 AC-14의 남은 검증이다.

<a id="attempt-27c5890c-74e7-4e44-be11-a06598743572"></a>
## 검증 시도 — 2026-11-23T03:49:58.573Z

- 시도 ID: `attempt-27c5890c-74e7-4e44-be11-a06598743572`
- 실행 시각: 2026-11-23T03:49:58.458Z ~ 2026-11-23T03:49:58.573Z
- 명령과 인자: `["/Users/woojongho/.hermes/node/bin/node",".www/evidence/dashboard-rollforward-20261123/chat014-mint-audit.mts"]`
- 실행 결과: 통과; 종료 코드 0, 신호 없음
- 실행기: 실제 자식 프로세스
- 관련 기준: `AC-9`
- 소스 HEAD: `939c7efcfdbf7d1e6344f01153b857b63bee87d6`
- 검증 입력: `build.ts`, `docs/architecture`, `docs/specs`, `docs/specs/chat.md`, `package-lock.json`, `package.json`, `scripts`, `scripts/verify-chat.ts`, `source-policy.json`, `spikes/tauri/scripts`, `src`, `src/chat-composer.tsx`, `src/chat-message.tsx`, `src/chat-row-state.tsx`, `src/chat-status.ts`, `src/chat.css`, `src/command-card.tsx`, `src/command-preview.ts`, `src/native-chat.ts`, `src/native-session.ts`, `src/preload.ts`, `src/projection.ts`, `src/renderer.tsx`, `src/session-api.tsx`, `src/shared.ts`, `test`, `test/chat-state.test.ts`, `test/chat-status.test.ts`, `test/command-preview.test.ts`, `test/native-session.test.ts`, `tsconfig.json`, `tsconfig.tools.json`
- 소스 식별: `422a27b5d77f64ac1ba333f0bc22343a680e76d976138c7360dd5ba5180eeb91`
- 기준 정의 식별: `de4e752ca41cfec76466ff6eeed5fe421d875d40e2c889157a72bcbd776868ff`
- 검증 중 소스 유지: 확인
- 검증 의존 원문: `.www/evidence/chat-ui-qgwkW2/mint-contrast.json` (3937바이트, sha256 b40777825c45efea229f3832b15920e31f6668be69253379e6d7995dfefbac4d), `.www/evidence/chat-ui-qgwkW2/www-mint-contrast.png` (151274바이트, sha256 2a91fcb9b89b903ecdd14225f1cb8d158e2b6573fdacac3abf03fb05224f9bc5), `.www/evidence/dashboard-rollforward-20261123/99-www-mint-palette.blob` (14879바이트, sha256 71d4db891af18758211a0a2ce562541466b4d934689a40fe0dfe2a06e81ff9e4), `.www/evidence/dashboard-rollforward-20261123/chat014-mint-audit.mts` (2228바이트, sha256 3eab311adaf033f4f3596a958ba70887203a4ae43fda761b82336563f8724bf3), `.www/evidence/dashboard-rollforward-20261123/chat014-mint-probe.log` (1531바이트, sha256 4725da5c2a123f8327f84b99ff28b1794f05ffb22ac5caa15187938856ada393), `.www/evidence/dashboard-rollforward-20261123/chat014-mint-probe.mts` (119829바이트, sha256 2378266e716c9d8292fc7869e2151decb287be5804debebd08a36f63fb6ae887), `dist/build-info.json` (218바이트, sha256 4b4658543ba9fbe6872081c1a8f8878751256fdf17200c9f8fe1c4732fadbab5)
- 검증 중 원문 유지: 확인
- 출력: stdout 238바이트, stderr 0바이트. 비밀 노출을 피하도록 원문을 보관하지 않음.
- 한계: 선언한 입력과 기준만 검사한다. 명령 종료와 기준 연결의 적절성은 별도 검토하며 현재 적용 여부는 소스·기준·실행 환경을 다시 대조한다.


- 2026-11-23 AC-9 `attempt-27c5890c-74e7-4e44-be11-a06598743572`에서 99_www commit `ed3f9b2c8d0d55325da352f8a297118c3ebe4aa7`의 `mint` 팔레트 10개 토큰과 현재 Electron의 계산된 값을 대조했다. 선택한 WWW Mint에서 채팅, 대화 목록, Agent 패널, 명령 카드, 출력, 상태줄의 색 및 텍스트·기호를 관측했다. 본문·보조·진행·정보·대기·오류와 구문 토큰을 확인했으며, 측정한 전경·배경 조합의 최저 명암비는 5.51:1이다. 키보드 적용·초점 복귀·Escape 취소, 저장 실패 시 기존 선택 유지와 같은 프로필 재시작 후 복원도 통과했다. 무설정 프로필은 현재 제품의 Terminal Basic 정책대로 동작했다. 원문 `.www/evidence/chat-ui-qgwkW2/mint-contrast.json`과 캡처를 이 시도에 연결했다.

<a id="attempt-8acec2d5-4c01-4406-a42a-b280e857a98c"></a>
## 검증 시도 — 2026-11-23T03:54:59.501Z

- 시도 ID: `attempt-8acec2d5-4c01-4406-a42a-b280e857a98c`
- 실행 시각: 2026-11-23T03:54:59.369Z ~ 2026-11-23T03:54:59.501Z
- 명령과 인자: `["/Users/woojongho/.hermes/node/bin/node",".www/evidence/dashboard-rollforward-20261123/chat014-working-audit.mts"]`
- 실행 결과: 통과; 종료 코드 0, 신호 없음
- 실행기: 실제 자식 프로세스
- 관련 기준: `AC-8`
- 소스 HEAD: `939c7efcfdbf7d1e6344f01153b857b63bee87d6`
- 검증 입력: `build.ts`, `docs/architecture`, `docs/specs`, `docs/specs/chat.md`, `package-lock.json`, `package.json`, `scripts`, `scripts/verify-chat.ts`, `source-policy.json`, `spikes/tauri/scripts`, `src`, `src/chat-composer.tsx`, `src/chat-message.tsx`, `src/chat-row-state.tsx`, `src/chat-status.ts`, `src/chat.css`, `src/command-card.tsx`, `src/command-preview.ts`, `src/native-chat.ts`, `src/native-session.ts`, `src/preload.ts`, `src/projection.ts`, `src/renderer.tsx`, `src/session-api.tsx`, `src/shared.ts`, `test`, `test/chat-state.test.ts`, `test/chat-status.test.ts`, `test/command-preview.test.ts`, `test/native-session.test.ts`, `tsconfig.json`, `tsconfig.tools.json`
- 소스 식별: `422a27b5d77f64ac1ba333f0bc22343a680e76d976138c7360dd5ba5180eeb91`
- 기준 정의 식별: `de4e752ca41cfec76466ff6eeed5fe421d875d40e2c889157a72bcbd776868ff`
- 검증 중 소스 유지: 확인
- 검증 의존 원문: `.www/evidence/chat-ui-JONOl2/working-status-unknown.png` (145561바이트, sha256 89fea8ef27b74e6248481587c60faadc57eeea19d168e634e89dd6bbbf1e3954), `.www/evidence/chat-ui-JONOl2/working-status.json` (5434바이트, sha256 3a0b492ee14a9586212617199d4f7fcafff032abbdb97facd3936d4a476a7497), `.www/evidence/dashboard-rollforward-20261123/chat014-working-audit.mts` (1885바이트, sha256 34fce1eed6e8723d43646308e47408263b6bd3f734cb903c55706adb332adbdb), `.www/evidence/dashboard-rollforward-20261123/chat014-working-fixture.mts` (20841바이트, sha256 709cee7e8e69d27d290df73ea28c56502c44ae70336c78a061302cfbf23e05db), `.www/evidence/dashboard-rollforward-20261123/chat014-working-probe.log` (4169바이트, sha256 3bdda9b1b19b7a765a8bd8f19d5e7f80909de2fa6af25cd2b204b32d9e5034ad), `.www/evidence/dashboard-rollforward-20261123/chat014-working-probe.mts` (120647바이트, sha256 5ab02913f6bad503efb8a000f27c52cc112bf4f856e869ea91f4cc6989d4d519), `dist/build-info.json` (218바이트, sha256 4b4658543ba9fbe6872081c1a8f8878751256fdf17200c9f8fe1c4732fadbab5)
- 검증 중 원문 유지: 확인
- 출력: stdout 185바이트, stderr 447바이트. 비밀 노출을 피하도록 원문을 보관하지 않음.
- 한계: 선언한 입력과 기준만 검사한다. 명령 종료와 기준 연결의 적절성은 별도 검토하며 현재 적용 여부는 소스·기준·실행 환경을 다시 대조한다.


- 2026-11-23 AC-8 `attempt-8acec2d5-4c01-4406-a42a-b280e857a98c`에서 실제 Electron과 합성 Native stdio로 전송, 수락 전 시작 대기, Working, 승인 대기, 실제 종료 확인 전 중단 대기, `interrupted`, `completed`, `failed` 및 subprocess EOF의 연결 미확인을 각각 관측했다. 긴 과거 이력의 휠 스크롤에서 입력 위 상태줄 위치를 대조했고, 상세 모니터와 새 탭을 오간 뒤 활성 탭의 현재 상태를 확인했다. 상태 텍스트·기호와 `role=status`도 확인했다. 합성 fixture의 일부 응답에 지연을 줘 각 대기 화면을 관측했다. 원문 `.www/evidence/chat-ui-JONOl2/working-status.json`과 현재 집중 테스트를 연결했다.

<a id="attempt-fe3a2e28-a4f7-4c8e-91b6-ba78f4e3882e"></a>
## 검증 시도 — 2026-11-23T03:56:50.694Z

- 시도 ID: `attempt-fe3a2e28-a4f7-4c8e-91b6-ba78f4e3882e`
- 실행 시각: 2026-11-23T03:56:34.967Z ~ 2026-11-23T03:56:50.694Z
- 명령과 인자: `["/Users/woojongho/.hermes/node/bin/node",".www/evidence/dashboard-rollforward-20261123/chat014-electron-regression-current.mts"]`
- 실행 결과: 통과; 종료 코드 0, 신호 없음
- 실행기: 실제 자식 프로세스
- 관련 기준: `AC-6`
- 소스 HEAD: `939c7efcfdbf7d1e6344f01153b857b63bee87d6`
- 검증 입력: `build.ts`, `docs/architecture`, `docs/specs`, `docs/specs/chat.md`, `package-lock.json`, `package.json`, `scripts`, `scripts/verify-chat.ts`, `source-policy.json`, `spikes/tauri/scripts`, `src`, `src/chat-composer.tsx`, `src/chat-message.tsx`, `src/chat-row-state.tsx`, `src/chat-status.ts`, `src/chat.css`, `src/command-card.tsx`, `src/command-preview.ts`, `src/native-chat.ts`, `src/native-session.ts`, `src/preload.ts`, `src/projection.ts`, `src/renderer.tsx`, `src/session-api.tsx`, `src/shared.ts`, `test`, `test/chat-state.test.ts`, `test/chat-status.test.ts`, `test/command-preview.test.ts`, `test/native-session.test.ts`, `tsconfig.json`, `tsconfig.tools.json`
- 소스 식별: `422a27b5d77f64ac1ba333f0bc22343a680e76d976138c7360dd5ba5180eeb91`
- 기준 정의 식별: `de4e752ca41cfec76466ff6eeed5fe421d875d40e2c889157a72bcbd776868ff`
- 검증 중 소스 유지: 확인
- 검증 의존 원문: `.www/evidence/chat006-closeout/build.log` (86바이트, sha256 83831f39e2fd97c6e12abdf454940fe748bc5b091eed1b7e7d5a638f22b2d189), `.www/evidence/chat006-closeout/gui-stdout.blob` (30730바이트, sha256 759b21f8773a8c5d2d1eeb20184e8c418d2971d78988d555bfb2cb1bff7650c7), `.www/evidence/chat006-closeout/verify-reused-current.mts` (3251바이트, sha256 c023f0421bfc31f47beb27ebf1168733f5d7512e890709491dd0667ababbf781), `.www/evidence/dashboard-rollforward-20261123/chat014-electron-regression-current.mts` (2982바이트, sha256 48a2fbc7beeb025b96a002bf7c2256ac441772542b3442899779ec0840bb5792)
- 검증 중 원문 유지: 확인
- 출력: stdout 793바이트, stderr 35238바이트. 비밀 노출을 피하도록 원문을 보관하지 않음.
- 한계: 선언한 입력과 기준만 검사한다. 명령 종료와 기준 연결의 적절성은 별도 검토하며 현재 적용 여부는 소스·기준·실행 환경을 다시 대조한다.


- 2026-11-23 AC-6 `attempt-fe3a2e28-a4f7-4c8e-91b6-ba78f4e3882e`에서 휠 스크롤, 키보드 `Ctrl+T`·원문 전환, 긴 보관 출력, 실시간 출력·읽기 위치, 실패, 전환과 복원에 해당하는 현재 Electron 결과를 대조했다. 실제 실행 `attempt-e83889b1`의 명령·적용성·stdout 원문 지문과 이미 수행한 빌드 `attempt-9c6e7ea9`의 명령·적용성·의존 스크립트 지문을 확인했다. 최신 소스 정책과 타입, 명령 미리보기·채팅 상태·투영·Native 세션 집중 회귀는 이 UUID에서 새로 실행했다. 같은 Electron 및 빌드는 보존한 실제 원문을 사용했다.

## 2026-11-23 변경 전후 성능 비교

변경 전은 통합 커밋 `e6e483f` 직전 `d4db970`을 별도 worktree에 고정했다. 이관본에서 네 승인 지문이 모두 일치하는 당시 BoxBox 설정을 확인해 과거 빌드도 공식 명령으로 생성했다. 변경 전 빌드의 구조 생성 결과에는 BoxBox 테스트 참조가 새로 반영됐다. 같은 Electron 39.8.10 설치와 Node·Bun, 단일 Native fixture, 같은 viewport에서 두 빌드를 교대로 각각 3회 측정했다. 파일·fixture·실행 원문은 `.www/evidence/dashboard-rollforward-20261123/chat014-comparable-performance-6-runs.blob`에 연결했다.

| 조건 | 변경 전 p95 중앙값 | 현재 p95 중앙값 |
|---|---:|---:|
| 짧은 입력 | 7.7ms | 7.1ms |
| 긴 이력 대기 중 입력 | 13.7ms | 16.1ms |
| 긴 이력 실시간 출력 중 입력 | 24.7ms | 12.4ms |
| 긴 이력 휠 프레임 간격 | 8.1ms | 7.1ms |

입력 값 갱신부터 다음 RAF까지 조건별로 40개씩 계측했다. 휠은 같은 방향과 입력을 사용했으며 배치 차이로 실제 이동 거리가 달랐다. 이전 빌드의 긴 이력 대기 상태에서는 완료 카드 65개를 둔 합성 입력 40회 동안 `CommandView`가 매 실행 2,600회 보고됐다. 현재 코드에서는 별도 양성 대조의 초기 마운트 때 `CommandView` 65회를 확인했고 이어지는 입력 40회 구간에서는 해당 함수 호출 행이 보고되지 않았다. 현재 호출 횟수를 직접 0회로 계수한 결과로 쓰지 않는다.

스트리밍 중 입력은 빨라졌고 긴 이력 대기 상태의 입력 중앙값은 늦어졌다. 비교는 여러 변경이 포함된 전후 빌드 사이의 관측이다. OS IME, React commit 직접 계측 및 대기 상태 지연 원인이 남아 있어 AC-5를 보류한다.

<a id="attempt-dbb8e653-bd0f-49e2-9219-cd9ecb11ac88"></a>
## 검증 시도 — 2026-11-23T04:04:54.217Z

- 시도 ID: `attempt-dbb8e653-bd0f-49e2-9219-cd9ecb11ac88`
- 실행 시각: 2026-11-23T04:04:43.278Z ~ 2026-11-23T04:04:54.217Z
- 명령과 인자: `["/Users/woojongho/.hermes/node/bin/node",".www/evidence/dashboard-rollforward-20261123/chat014-steer-errors-audit.mts","work-2d8887e6-0a74-40e4-8dc7-f000f8b3b118"]`
- 실행 결과: 통과; 종료 코드 0, 신호 없음
- 실행기: 실제 자식 프로세스
- 관련 기준: `AC-13`
- 소스 HEAD: `939c7efcfdbf7d1e6344f01153b857b63bee87d6`
- 검증 입력: `build.ts`, `docs/architecture`, `docs/specs`, `docs/specs/chat.md`, `package-lock.json`, `package.json`, `scripts`, `scripts/verify-chat.ts`, `source-policy.json`, `spikes/tauri/scripts`, `src`, `src/chat-composer.tsx`, `src/chat-message.tsx`, `src/chat-row-state.tsx`, `src/chat-status.ts`, `src/chat.css`, `src/command-card.tsx`, `src/command-preview.ts`, `src/native-chat.ts`, `src/native-session.ts`, `src/preload.ts`, `src/projection.ts`, `src/renderer.tsx`, `src/session-api.tsx`, `src/shared.ts`, `test`, `test/chat-state.test.ts`, `test/chat-status.test.ts`, `test/command-preview.test.ts`, `test/native-session.test.ts`, `tsconfig.json`, `tsconfig.tools.json`
- 소스 식별: `422a27b5d77f64ac1ba333f0bc22343a680e76d976138c7360dd5ba5180eeb91`
- 기준 정의 식별: `de4e752ca41cfec76466ff6eeed5fe421d875d40e2c889157a72bcbd776868ff`
- 검증 중 소스 유지: 확인
- 검증 의존 원문: `.www/evidence/chat-ui-oPO0jF/steer-errors.json` (3630바이트, sha256 485e9be255f3825ca0b23414ffacfc5cadc0eddb01c33db0f362c0d96a19f4d0), `.www/evidence/chat-ui-oPO0jF/steer-errors.png` (149175바이트, sha256 5720c6abfb0c64130e552353743ff8b166f3a3546a8fb59240576a84e093b123), `.www/evidence/chat-ui-oPO0jF/workspace/fixture-calls.jsonl` (4903바이트, sha256 70bfbcf2ef46f908cbcfca12322c5b826de8b341b2579cbe33b79fbddf39ae25), `.www/evidence/dashboard-rollforward-20261123/chat014-steer-errors-audit.mts` (2646바이트, sha256 aefc50b8772c04aec911e4430463f23fd25e6e1949ae3fcf182b02450d343ced), `.www/evidence/dashboard-rollforward-20261123/chat014-steer-errors-fixture.mts` (20888바이트, sha256 7a1b6046685fcb44fa32e67ea7795ce6ee13b8b131f372d9013cb7fceb392662), `.www/evidence/dashboard-rollforward-20261123/chat014-steer-errors-probe.log` (3061바이트, sha256 e9aea313993bd436c8c1ae64af5580da38ecbc0891825533eea0cab7667e6197), `.www/evidence/dashboard-rollforward-20261123/chat014-steer-errors-probe.mts` (120657바이트, sha256 7064072c4e733bcbaf34cd187189ca8b298dc34bc64632f1f24743c0008f42ee), `dist/build-info.json` (218바이트, sha256 4b4658543ba9fbe6872081c1a8f8878751256fdf17200c9f8fe1c4732fadbab5)
- 검증 중 원문 유지: 확인
- 출력: stdout 393바이트, stderr 8693바이트. 비밀 노출을 피하도록 원문을 보관하지 않음.
- 한계: 선언한 입력과 기준만 검사한다. 명령 종료와 기준 연결의 적절성은 별도 검토하며 현재 적용 여부는 소스·기준·실행 환경을 다시 대조한다.


- 2026-11-23 AC-13 `attempt-dbb8e653-bd0f-49e2-9219-cd9ecb11ac88`에서 실제 Electron에 합성 Native의 미지원(`-32601`), 전송 실패(`-32001`), 턴 불일치, 종료 경합 및 전송 후 EOF를 재현했다. 앞선 AC-8은 같은 앱의 시작 대기·승인·중단 확인을 관측했다. 현재 집중 테스트는 이 세 경계와 이전·다른 세션·중복 거부를 확인한다. 명시한 일반 턴은 2회, Steer는 고유 ID로 각각 1회씩 5회였고 자동 재전송·새 턴 전환은 관측되지 않았다. 오류 원문과 새 초안을 따로 보존하고 원문만 수동 복원했으며 공백·줄바꿈까지 대조했다. 원문은 `.www/evidence/chat-ui-oPO0jF/steer-errors.json`과 합성 서버 호출 기록에 있다.

<a id="attempt-94f95952-1c64-44ff-a17a-71c3bc3a17fb"></a>
## 검증 시도 — 2026-11-23T04:11:47.864Z

- 시도 ID: `attempt-94f95952-1c64-44ff-a17a-71c3bc3a17fb`
- 실행 시각: 2026-11-23T04:11:43.199Z ~ 2026-11-23T04:11:47.864Z
- 명령과 인자: `["/Users/woojongho/.hermes/node/bin/node","scripts/verify-chat.ts","--command-cards"]`
- 실행 결과: 통과; 종료 코드 0, 신호 없음
- 실행기: 실제 자식 프로세스
- 관련 기준: `AC-1`, `AC-2`, `AC-3`, `AC-4`
- 소스 HEAD: `939c7efcfdbf7d1e6344f01153b857b63bee87d6`
- 검증 입력: `build.ts`, `docs/architecture`, `docs/specs`, `docs/specs/chat.md`, `package-lock.json`, `package.json`, `scripts`, `scripts/verify-chat.ts`, `source-policy.json`, `spikes/tauri/scripts`, `src`, `src/chat-composer.tsx`, `src/chat-message.tsx`, `src/chat-row-state.tsx`, `src/chat-status.ts`, `src/chat.css`, `src/command-card.tsx`, `src/command-preview.ts`, `src/native-chat.ts`, `src/native-session.ts`, `src/preload.ts`, `src/projection.ts`, `src/renderer.tsx`, `src/session-api.tsx`, `src/shared.ts`, `test`, `test/chat-state.test.ts`, `test/chat-status.test.ts`, `test/command-preview.test.ts`, `test/native-session.test.ts`, `tsconfig.json`, `tsconfig.tools.json`
- 소스 식별: `422a27b5d77f64ac1ba333f0bc22343a680e76d976138c7360dd5ba5180eeb91`
- 기준 정의 식별: `de4e752ca41cfec76466ff6eeed5fe421d875d40e2c889157a72bcbd776868ff`
- 검증 중 소스 유지: 확인
- 출력: stdout 19977바이트, stderr 0바이트. 비밀 노출을 피하도록 원문을 보관하지 않음.
- 한계: 선언한 입력과 기준만 검사한다. 명령 종료와 기준 연결의 적절성은 별도 검토하며 현재 적용 여부는 소스·기준·실행 환경을 다시 대조한다.


- 2026-11-23 공용 소스 변경 전의 AC-1~4 결과가 현재 입력에서 오래된 상태임을 확인했다. 네 카드 기준의 기존 승인 명령 `node scripts/verify-chat.ts --command-cards`만 현재 소스에서 다시 실행했다. 시도 `attempt-94f95952-1c64-44ff-a17a-71c3bc3a17fb`가 통과했고 현재 상태의 적용 가능 기준은 10개다. 전체 Electron 기능 검사를 다시 실행하지 않았다.

## 1차 마감 기록 회수와 성능 측정 환경

2026-11-24에 같은 작업 UUID와 원래 요청에 속한 시도 8건을 회수했다. 1차 마감 시점의 기록은 14개 중 10개 통과이며, 시도가 참조한 경로와 SHA-256의 고유 조합 30개를 기존 작업 디렉터리의 실제 바이트와 대조했다. 새 결합 후보에서의 현재 적용성은 별도 판정한다.

기존 성능 실행기는 숨겨진 Electron 창에서 합성 입력과 animation frame을 측정했다. 긴 대화에서 완료 카드를 CSS로 건너뛰는 실험은 숨긴 창에서 입력 p95를 줄였으나 스크롤 최대 간격 666.7ms를 기록했다. 이 실험으로 실제 화면의 성능 개선을 확정할 수 없어 표시된 창에서 후속 비교한다. AC-5·7·10·14는 열어 둔다. Windows 실제 한글 입력은 사용자가 직접 시험하기로 했다.

## 좁은 창의 긴 대화에서 입력·읽기 위치 관찰

2026-11-24 `4d634d0`의 앱을 macOS Electron에서 실행하고 `node scripts/verify-chat.ts --editing-layout-only`로 확인했다. 860×680 뷰포트·모션 축소·WWW Mint에서 명령 카드가 최소 65개인 대화를 열었다. 합성 Native가 턴을 실행해 Working이 표시된 동안 Chromium 입력기로 한글 조합을 시작하고 중간 커서에서 확정했다. 선택한 세 글자의 교체, 한도 초과 붙여넣기 거부와 기존 초안 보존, 정상 길이 허용을 확인했다. 여러 줄 교체 후 초점·지난 대화의 스크롤 위치·상태줄의 화면 내 표시를 관찰했다. 답변을 인용하고 예상한 전체 문자열과 대조했다. 턴 중단·다른 대화 전환·원래 대화 복귀 후에도 초안이 일치했다.

처음에는 스트리밍 성능 fixture에서 한 차례 읽기 위치와 상태줄 확인이 실패했다. 최종 시험은 사용자 중단 때까지 활성 상태를 유지하는 fixture를 사용했고, 과거 읽기 위치 선택을 앱의 스크롤 처리기에 전달했다. 상태줄 위치는 편집 후 측정했다. 합성 클립보드 사건으로 앱의 붙여넣기 판단을, CDP 여러 줄 입력으로 Chromium의 실제 선택 교체를 각각 확인했다. 시스템 클립보드 왕복과 물리 키보드로 긴 이력을 편집하는 체감은 남아 있다. AC-7·AC-10 전체 통과로 승격하지 않았다.

<a id="attempt-caf9ece6-842f-455e-8597-8d17c42c4349"></a>
## 검증 시도 — 2026-11-23T23:56:04.993Z

- 시도 ID: `attempt-caf9ece6-842f-455e-8597-8d17c42c4349`
- 실행 시각: 2026-11-23T23:56:04.697Z ~ 2026-11-23T23:56:04.993Z
- 명령과 인자: `["/Users/woojongho/.hermes/node/bin/node","--input-type=module","-e","import assert from \"node:assert/strict\";import fs from \"node:fs\";import {execFileSync} from \"node:child_process\";import ts from \"typescript\";\nconst folder=\"docs/work/Chat/\"+fs.readdirSync(\"docs/work/Chat\").find(p=>p.startsWith(\"014-\"));const data=name=>JSON.parse(fs.readFileSync(folder+\"/\"+name+\".json\"));\nconst perf=data(\"visible-input-performance\"),react=data(\"react-steer-observation\");assert.deepEqual(perf[\"실행순서\"],[\"baseline-1\",\"candidate-1\",\"candidate-2\",\"baseline-2\",\"baseline-3\",\"candidate-3\"]);\nconst measured=perf[\"시도\"];assert.deepEqual(measured.map(r=>r.variant),perf[\"실행순서\"]);const select=(v,label)=>measured.filter(x=>x.variant.startsWith(v)).map(x=>x.metrics.find(m=>m.label===label));const median=a=>[...a].sort((a,b)=>a-b)[1];\nfor(const r of measured){for(const label of [\"short\",\"long-idle\",\"long-running\"]){const m=r.metrics.find(m=>m.label===label);assert.equal(m.samples,40);assert.equal(m.windowVisible,true);assert.equal(m.visibility,\"visible\");assert.deepEqual(m.viewport,{width:1440,height:868});assert(m.userAgent.includes(\"Electron/39.8.10\"));}assert(r.metrics.find(m=>m.label===\"scroll-long-idle\").scrolled>0);}\nassert(median(select(\"candidate\",\"long-running\").map(m=>m.p95))<median(select(\"baseline\",\"long-running\").map(m=>m.p95)));assert(median(select(\"candidate\",\"long-idle\").map(m=>m.p95))>median(select(\"baseline\",\"long-idle\").map(m=>m.p95)));assert(Math.max(...select(\"candidate\",\"scroll-long-idle\").map(m=>m.max))>Math.max(...select(\"baseline\",\"scroll-long-idle\").map(m=>m.max)));\nfor(const v of [\"baseline\",\"candidate\"])for(const m of select(v,\"stream-command-serialization\")){assert(m.mutations>0);assert(v===\"baseline\"?m.calls>=2112:m.calls===0);}\nfor(const result of Object.values(react[\"실행\"]))for(const row of result[\"관찰\"]){assert.equal(row.cards.length,0);assert(row.commands>=65&&row.commits.length>0);}\nconst decls=s=>{const f=ts.createSourceFile(\"renderer.tsx\",s,ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);const found={};function visit(n){if(ts.isVariableDeclaration(n)&&[\"MemoCommandView\",\"activeBlocks\",\"transcriptRows\"].includes(n.name.getText(f)))found[n.name.getText(f)]=n.getText(f);ts.forEachChild(n,visit);}visit(f);assert.equal(Object.keys(found).length,3);assert(s.includes(\": transcriptRows}\"));return found;};\nassert.deepEqual(decls(fs.readFileSync(\"src/renderer.tsx\",\"utf8\")),decls(execFileSync(\"git\",[\"show\",\"575dd02:src/renderer.tsx\"],{encoding:\"utf8\"})));console.log(\"표시창 6회, React 2회, 완료 카드 반복 직렬화 감소와 현재 최적화 경로, 대기 및 휠 미개선 확인\");\n"]`
- 명령 결과: 정상 종료, 종료 코드 0, 신호 없음
- 검증 시도 결과: 통과
- 실행기: 실제 자식 프로세스
- 관련 기준: `AC-5`
- 소스 HEAD: `7c69cda0436c6b67385a40eea7d6dd6f820182f6`
- 검증 입력: `build.ts`, `docs/architecture`, `docs/specs`, `docs/specs/chat.md`, `package-lock.json`, `package.json`, `scripts`, `scripts/verify-chat.ts`, `source-policy.json`, `spikes/tauri/scripts`, `src`, `src/chat-composer.tsx`, `src/chat-message.tsx`, `src/chat-row-state.tsx`, `src/chat-status.ts`, `src/chat.css`, `src/command-card.tsx`, `src/command-preview.ts`, `src/native-chat.ts`, `src/native-session.ts`, `src/preload.ts`, `src/projection.ts`, `src/renderer.tsx`, `src/session-api.tsx`, `src/shared.ts`, `test`, `test/chat-state.test.ts`, `test/chat-status.test.ts`, `test/command-preview.test.ts`, `test/native-session.test.ts`, `tsconfig.json`, `tsconfig.tools.json`
- 소스 식별: `8a337f22f5a8940e0f3be8c96984d37851ef34c1abd39772f3c60e5fc7707279`
- 기준 정의 식별: `de4e752ca41cfec76466ff6eeed5fe421d875d40e2c889157a72bcbd776868ff`
- 검증 중 소스 유지: 확인
- 검증 중 실행 환경 유지: 확인
- 검증 의존 원문: `docs/work/Chat/014-대화 단일 스크롤과 카드 펼침 및 성능 개선 명세/react-steer-observation.json` (26079바이트, sha256 feef41bec2748308788b2bec5497ce8ecb732c92b92c8e8ffbecebe6745fc7b7), `docs/work/Chat/014-대화 단일 스크롤과 카드 펼침 및 성능 개선 명세/visible-input-performance.json` (14621바이트, sha256 ce35212eda03d48b69d09fffccae1a080b694d8e1ad49667f5167a642aec48ae)
- 검증 중 원문 유지: 확인
- 출력: stdout 126바이트, stderr 0바이트. 비밀 노출을 피하도록 원문을 보관하지 않음.
- 한계: 선언한 입력과 기준만 검사한다. 명령 종료와 기준 연결의 적절성은 별도 검토하며 현재 적용 여부는 소스·기준·실행 환경을 다시 대조한다.

<a id="attempt-bc51b41c-fe96-4bd3-b448-1fa5b70f7021"></a>
## 검증 시도 — 2026-11-23T23:56:05.931Z

- 시도 ID: `attempt-bc51b41c-fe96-4bd3-b448-1fa5b70f7021`
- 실행 시각: 2026-11-23T23:56:05.829Z ~ 2026-11-23T23:56:05.931Z
- 명령과 인자: `["/Users/woojongho/.hermes/node/bin/node","--input-type=module","-e","import assert from \"node:assert/strict\";import fs from \"node:fs\";import {createHash} from \"node:crypto\";\nconst folder=\"docs/work/Chat/\"+fs.readdirSync(\"docs/work/Chat\").find(p=>p.startsWith(\"014-\"));const data=name=>JSON.parse(fs.readFileSync(folder+\"/\"+name+\".json\"));const d=data(\"steer-input-p0\"),tabs=data(\"react-steer-observation\")[\"연속Steer\"][\"관찰\"];const p95=arr=>[...arr].sort((a,b)=>a-b)[Math.ceil(.95*arr.length)-1];\nfor(const raw of Object.values(d[\"회수한원본\"])){assert.equal(createHash(\"sha256\").update(JSON.stringify(raw[\"내용\"],null,2)+\"\\n\").digest(\"hex\"),raw.sha256);}\nconst n=d[\"회수한원본\"][\"실제Native\"][\"내용\"].measurement;assert(n.sameTurnAccepted&&n.markerInPublicFinalAfterAcceptance&&n.markerInAssistantDom);assert.equal(n.turnStarts,1);assert.equal(n.interrupts,0);assert.equal(n.completedStatus,\"completed\");\nconst e=d[\"회수한원본\"][\"실패복원\"][\"내용\"];assert.deepEqual(e.proofs.map(x=>x.scenario),[\"unsupported\",\"send-failed\",\"turn-mismatch\",\"end-race\",\"after-send-eof\"]);assert.equal(e.steerInvocations,5);assert(e.checks.some(s=>s.includes(\"줄바꿈을 포함한 원문 복원\")));for(const x of e.proofs){assert(x.original.length>0&&(x.newer===null||x.newer.length>0));assert(x.original!==x.newer);}\nassert.equal(tabs.starts,1);assert.equal(tabs.steers.length,2);assert.equal(new Set(tabs.steers.map(s=>s.expectedTurnId)).size,1);assert.equal(new Set(tabs.steers.map(s=>s.clientUserMessageId)).size,2);assert.equal(tabs.steers[0].input[0].text,\"첫 추가 지시 각\");assert(tabs.checks.some(s=>s.includes(\"초안 보존\")));\nconst rows=d[\"표본\"];assert.deepEqual(rows.map(x=>x.variant),[\"pilot\",\"base1\",\"current1\",\"current2\",\"base2\"]);for(const r of rows){const {metrics:m}=r;assert.deepEqual([r.starts,r.steers,r.uniqueIds],[1,20,20]);assert.equal(m.summary.length,20);assert(m.cards>=65&&m.changes>0&&m.ua.includes(\"Electron/39.8.10\"));assert.deepEqual(m.viewport,[1440,868]);}\nfor(const k of [\"submit\",\"input\"]){const get=(v)=>rows.filter(r=>r.variant.startsWith(v)).map(r=>p95(r.metrics.summary.map(s=>s[k])));assert(Math.max(...get(\"current\"))<=50);assert(Math.max(...get(\"current\"))<Math.min(...get(\"base\")));assert(rows.filter(r=>r.variant.startsWith(\"current\")||r.variant===\"pilot\").every(r=>r.metrics.summary.every(s=>s[k]<100)));}\nconsole.log(\"같은 턴 연속 Steer·IME·탭 격리·실패 원문 복원, 실제 Native 응답 표식, 표시 창의 Enter 및 후속 입력 성능 확인\");\nconst bundle=fs.readFileSync(\"dist/renderer.js\",\"utf8\"),a=bundle.indexOf(\"  // src/architecture.generated.json\"),b=bundle.indexOf(\"\\n  // \",a+25);assert(a>=0&&b>a);assert.equal(bundle.split(\"\\n\").filter(s=>s.startsWith(\"  var appBuildInfo = \")).length,1);const body=(bundle.slice(0,a)+\"\\n\"+bundle.slice(b)).split(\"\\n\").filter(s=>!s.startsWith(\"  var appBuildInfo = \")).join(\"\\n\");assert.equal(createHash(\"sha256\").update(body).digest(\"hex\"),\"84a547d2f791a214df7c01e800aa2f5001b63c90f14c432e3b87e7a3649a1ebe\");\n"]`
- 명령 결과: 정상 종료, 종료 코드 0, 신호 없음
- 검증 시도 결과: 통과
- 실행기: 실제 자식 프로세스
- 관련 기준: `AC-14`
- 소스 HEAD: `7c69cda0436c6b67385a40eea7d6dd6f820182f6`
- 검증 입력: `build.ts`, `docs/architecture`, `docs/specs`, `docs/specs/chat.md`, `package-lock.json`, `package.json`, `scripts`, `scripts/verify-chat.ts`, `source-policy.json`, `spikes/tauri/scripts`, `src`, `src/chat-composer.tsx`, `src/chat-message.tsx`, `src/chat-row-state.tsx`, `src/chat-status.ts`, `src/chat.css`, `src/command-card.tsx`, `src/command-preview.ts`, `src/native-chat.ts`, `src/native-session.ts`, `src/preload.ts`, `src/projection.ts`, `src/renderer.tsx`, `src/session-api.tsx`, `src/shared.ts`, `test`, `test/chat-state.test.ts`, `test/chat-status.test.ts`, `test/command-preview.test.ts`, `test/native-session.test.ts`, `tsconfig.json`, `tsconfig.tools.json`
- 소스 식별: `8a337f22f5a8940e0f3be8c96984d37851ef34c1abd39772f3c60e5fc7707279`
- 기준 정의 식별: `de4e752ca41cfec76466ff6eeed5fe421d875d40e2c889157a72bcbd776868ff`
- 검증 중 소스 유지: 확인
- 검증 중 실행 환경 유지: 확인
- 검증 의존 원문: `docs/work/Chat/014-대화 단일 스크롤과 카드 펼침 및 성능 개선 명세/react-steer-observation.json` (26079바이트, sha256 feef41bec2748308788b2bec5497ce8ecb732c92b92c8e8ffbecebe6745fc7b7), `docs/work/Chat/014-대화 단일 스크롤과 카드 펼침 및 성능 개선 명세/steer-input-p0.json` (19307바이트, sha256 2f85288fd9c786bc22b25ea80b826c106dc4ab831261bf565f86df06e01b8eb3)
- 검증 중 원문 유지: 확인
- 출력: stdout 145바이트, stderr 0바이트. 비밀 노출을 피하도록 원문을 보관하지 않음.
- 한계: 선언한 입력과 기준만 검사한다. 명령 종료와 기준 연결의 적절성은 별도 검토하며 현재 적용 여부는 소스·기준·실행 환경을 다시 대조한다.

### #27의 AC-5·AC-14 최종 판정

`7c69cda`의 공식 하네스가 AC-5(`attempt-caf9ece6-842f-455e-8597-8d17c42c4349`)와 AC-14(`attempt-bc51b41c-fe96-4bd3-b448-1fa5b70f7021`)를 수용했다. 저장 통과는 12/14, 이 체크아웃에서 현행 유효는 이 두 기준 2/14다. 1차 마감 때의 10/14는 당시 기록이다. 실제 사용자의 장시간 편집·클립보드 왕복 및 기기별 체감은 AC-7·10에서 계속 추적한다.

**AC-5.** #43의 기준·후보 여섯 원문과 #48의 두 React 원문을 SHA-256과 실제 측정 배열로 대조했다. 현재 renderer의 완료 카드 비교·활성 블록·행 재사용 선언은 측정 후보와 동일하다. 스트리밍 입력 p95 중앙값은 52.7→47.4ms, 출력 반복 직렬화는 2,112~2,244→0회였다. 완료 카드 함수 호출은 양쪽 모두 0회였다. 대기 입력 p95 중앙값 8.0→9.1ms, 휠 최대 간격 7.7~8.5→7.6~13.8ms에서 개선이 입증되지 않은 사실까지 원장에 연결했다. AC-5는 이 비교와 미해결 결과의 보고 기준이다.

**AC-14.** #48의 실제 Electron에서 합성 한글 조합으로 보낸 첫 추가 지시와 두 번째 지시가 같은 턴의 서로 다른 ID로 접수된 원문, 배경 탭 접수와 다른 탭 초안 보존을 대조했다. 과거 합성 오류 5종의 실패 원문 복원, 실제 Codex CLI 0.171.0의 같은 턴 접수와 완료 후 공개 응답 및 화면의 최종 표식은 각각 원래 기록의 SHA-256과 일치했다. 실제 Native는 그 시점의 1회 표본이다. 이 기록은 Chromium 조합, 실제 Mac 단독 입력, Windows 사용자 시험의 범위를 구분한다.

표시된 Electron 39.8.10(1440×868)에서 기존에 수치가 없었던 **스트리밍 중 Steer 전송과 바로 다음 입력**만 측정했다. #43의 기준 renderer와 `fa633e8` renderer를 같은 호스트·fixture에 교차로 올렸다. 65개 이상 카드, 20ms 출력 간격, 실제 DOM 포커스·가시성을 확인했다. fixture는 실행 중 자동 종료 한도만 120회에서 3,000회로 늘렸다. 각 실행에서 서로 다른 20개 일반 Enter 입력이 실제 fixture의 같은 턴에 각각 1회 도착했고 매번 접수 표기를 확인했다. 표는 표본 20개 중 19번째 값인 p95와 최댓값이다.

| 실행 순서 | Enter→빈 초안 확인 frame p95 / 최대(ms) | 후속 입력→값·포커스 확인 frame p95 / 최대(ms) |
|---|---:|---:|
| 기준 1 | 68.3 / 147.6 | 29.5 / 66.9 |
| 후보 1 | 16.9 / 24.3 | 14.4 / 14.7 |
| 후보 2 | 12.8 / 24.6 | 10.1 / 10.1 |
| 기준 2 | 68.5 / 134.6 | 40.5 / 59.4 |

후보의 네 p95가 제안 기준 50ms 이내였고 100ms 이상 표본도 없었다. 별도 예비 실행의 p95/최대는 전송 32.6/65.0ms, 후속 입력 45.4/64.3ms였다. 합성 DOM 사건→animation frame 시간이고 물리 키보드나 실제 픽셀 표시 지연은 측정하지 않았다. 후보에서 마지막 결합 `7c69cda`까지 renderer를 다시 빌드한 뒤 버전·커밋 식별 상수와 구조 지도 JSON을 제외한 전체 번들 SHA-256 `84a547d2f791a214df7c01e800aa2f5001b63c90f14c432e3b87e7a3649a1ebe` 일치를 확인했다. [개별 측정값과 원문 지문](steer-input-p0.json)

<a id="attempt-609ced9b-5478-4ae3-a853-80ce4a6c2c79"></a>
## 검증 시도 — 2026-11-24T00:39:21.532Z

- 시도 ID: `attempt-609ced9b-5478-4ae3-a853-80ce4a6c2c79`
- 실행 시각: 2026-11-24T00:39:16.462Z ~ 2026-11-24T00:39:21.532Z
- 명령과 인자: `["/Users/woojongho/.hermes/node/bin/node","scripts/verify-chat.ts","--command-cards"]`
- 명령 결과: 정상 종료, 종료 코드 0, 신호 없음
- 검증 시도 결과: 통과
- 실행기: 실제 자식 프로세스
- 관련 기준: `AC-1`, `AC-2`, `AC-3`, `AC-4`
- 소스 HEAD: `cfcb117a8024d5e7d513edc0871a6bd67f18933e`
- 검증 입력: `build.ts`, `docs/architecture`, `docs/specs`, `docs/specs/chat.md`, `package-lock.json`, `package.json`, `scripts`, `scripts/verify-chat.ts`, `source-policy.json`, `spikes/tauri/scripts`, `src`, `src/chat-composer.tsx`, `src/chat-message.tsx`, `src/chat-row-state.tsx`, `src/chat-status.ts`, `src/chat.css`, `src/command-card.tsx`, `src/command-preview.ts`, `src/native-chat.ts`, `src/native-session.ts`, `src/preload.ts`, `src/projection.ts`, `src/renderer.tsx`, `src/session-api.tsx`, `src/shared.ts`, `test`, `test/chat-state.test.ts`, `test/chat-status.test.ts`, `test/command-preview.test.ts`, `test/native-session.test.ts`, `tsconfig.json`, `tsconfig.tools.json`
- 소스 식별: `8a337f22f5a8940e0f3be8c96984d37851ef34c1abd39772f3c60e5fc7707279`
- 기준 정의 식별: `de4e752ca41cfec76466ff6eeed5fe421d875d40e2c889157a72bcbd776868ff`
- 검증 중 소스 유지: 확인
- 검증 중 실행 환경 유지: 확인
- 출력: stdout 20044바이트, stderr 0바이트. 비밀 노출을 피하도록 원문을 보관하지 않음.
- 한계: 선언한 입력과 기준만 검사한다. 명령 종료와 기준 연결의 적절성은 별도 검토하며 현재 적용 여부는 소스·기준·실행 환경을 다시 대조한다.

<a id="attempt-5d567cf3-b173-48e3-80d2-c5962097fc92"></a>
## 검증 시도 — 2026-11-24T00:39:44.622Z

- 시도 ID: `attempt-5d567cf3-b173-48e3-80d2-c5962097fc92`
- 실행 시각: 2026-11-24T00:39:34.014Z ~ 2026-11-24T00:39:44.622Z
- 명령과 인자: `["/Users/woojongho/.bun/bin/bun","test","test/native-session.test.ts","test/chat-status.test.ts","test/chat-state.test.ts"]`
- 명령 결과: 정상 종료, 종료 코드 0, 신호 없음
- 검증 시도 결과: 통과
- 실행기: 실제 자식 프로세스
- 관련 기준: `AC-11`, `AC-12`
- 소스 HEAD: `cfcb117a8024d5e7d513edc0871a6bd67f18933e`
- 검증 입력: `build.ts`, `docs/architecture`, `docs/specs`, `docs/specs/chat.md`, `package-lock.json`, `package.json`, `scripts`, `scripts/verify-chat.ts`, `source-policy.json`, `spikes/tauri/scripts`, `src`, `src/chat-composer.tsx`, `src/chat-message.tsx`, `src/chat-row-state.tsx`, `src/chat-status.ts`, `src/chat.css`, `src/command-card.tsx`, `src/command-preview.ts`, `src/native-chat.ts`, `src/native-session.ts`, `src/preload.ts`, `src/projection.ts`, `src/renderer.tsx`, `src/session-api.tsx`, `src/shared.ts`, `test`, `test/chat-state.test.ts`, `test/chat-status.test.ts`, `test/command-preview.test.ts`, `test/native-session.test.ts`, `tsconfig.json`, `tsconfig.tools.json`
- 소스 식별: `8a337f22f5a8940e0f3be8c96984d37851ef34c1abd39772f3c60e5fc7707279`
- 기준 정의 식별: `de4e752ca41cfec76466ff6eeed5fe421d875d40e2c889157a72bcbd776868ff`
- 검증 중 소스 유지: 확인
- 검증 중 실행 환경 유지: 확인
- 출력: stdout 28바이트, stderr 12401바이트. 비밀 노출을 피하도록 원문을 보관하지 않음.
- 한계: 선언한 입력과 기준만 검사한다. 명령 종료와 기준 연결의 적절성은 별도 검토하며 현재 적용 여부는 소스·기준·실행 환경을 다시 대조한다.

<a id="attempt-51ce9dea-e229-4c9d-8265-e1b3f40c8d42"></a>
## 검증 시도 — 2026-11-24T00:41:00.792Z

- 시도 ID: `attempt-51ce9dea-e229-4c9d-8265-e1b3f40c8d42`
- 실행 시각: 2026-11-24T00:40:09.176Z ~ 2026-11-24T00:41:00.792Z
- 명령과 인자: `["/Users/woojongho/.hermes/node/bin/node",".www/evidence/issue27-current/verify-electron.mts"]`
- 명령 결과: 정상 종료, 종료 코드 0, 신호 없음
- 검증 시도 결과: 통과
- 실행기: 실제 자식 프로세스
- 관련 기준: `AC-6`
- 소스 HEAD: `cfcb117a8024d5e7d513edc0871a6bd67f18933e`
- 검증 입력: `build.ts`, `docs/architecture`, `docs/specs`, `docs/specs/chat.md`, `package-lock.json`, `package.json`, `scripts`, `scripts/verify-chat.ts`, `source-policy.json`, `spikes/tauri/scripts`, `src`, `src/chat-composer.tsx`, `src/chat-message.tsx`, `src/chat-row-state.tsx`, `src/chat-status.ts`, `src/chat.css`, `src/command-card.tsx`, `src/command-preview.ts`, `src/native-chat.ts`, `src/native-session.ts`, `src/preload.ts`, `src/projection.ts`, `src/renderer.tsx`, `src/session-api.tsx`, `src/shared.ts`, `test`, `test/chat-state.test.ts`, `test/chat-status.test.ts`, `test/command-preview.test.ts`, `test/native-session.test.ts`, `tsconfig.json`, `tsconfig.tools.json`
- 소스 식별: `8a337f22f5a8940e0f3be8c96984d37851ef34c1abd39772f3c60e5fc7707279`
- 기준 정의 식별: `de4e752ca41cfec76466ff6eeed5fe421d875d40e2c889157a72bcbd776868ff`
- 검증 중 소스 유지: 확인
- 검증 중 실행 환경 유지: 확인
- 검증 의존 원문: `.www/evidence/issue27-current/verify-electron.mts` (1469바이트, sha256 37b1ea28aa92578bb35f5891e34bafcf4a1b232810e40d648ef57850cfb26b67)
- 검증 중 원문 유지: 확인
- 출력: stdout 383바이트, stderr 35170바이트. 비밀 노출을 피하도록 원문을 보관하지 않음.
- 한계: 선언한 입력과 기준만 검사한다. 명령 종료와 기준 연결의 적절성은 별도 검토하며 현재 적용 여부는 소스·기준·실행 환경을 다시 대조한다.

<a id="attempt-c2057c79-ccbe-4d5c-93d8-b21360bfd44e"></a>
## 검증 시도 — 2026-11-24T00:41:58.846Z

- 시도 ID: `attempt-c2057c79-ccbe-4d5c-93d8-b21360bfd44e`
- 실행 시각: 2026-11-24T00:41:51.811Z ~ 2026-11-24T00:41:58.846Z
- 명령과 인자: `["/Users/woojongho/.hermes/node/bin/node",".www/evidence/dashboard-rollforward-20261123/chat014-working-probe.mts","--working-only"]`
- 명령 결과: 정상 종료, 종료 코드 0, 신호 없음
- 검증 시도 결과: 통과
- 실행기: 실제 자식 프로세스
- 관련 기준: `AC-8`
- 소스 HEAD: `cfcb117a8024d5e7d513edc0871a6bd67f18933e`
- 검증 입력: `build.ts`, `docs/architecture`, `docs/specs`, `docs/specs/chat.md`, `package-lock.json`, `package.json`, `scripts`, `scripts/verify-chat.ts`, `source-policy.json`, `spikes/tauri/scripts`, `src`, `src/chat-composer.tsx`, `src/chat-message.tsx`, `src/chat-row-state.tsx`, `src/chat-status.ts`, `src/chat.css`, `src/command-card.tsx`, `src/command-preview.ts`, `src/native-chat.ts`, `src/native-session.ts`, `src/preload.ts`, `src/projection.ts`, `src/renderer.tsx`, `src/session-api.tsx`, `src/shared.ts`, `test`, `test/chat-state.test.ts`, `test/chat-status.test.ts`, `test/command-preview.test.ts`, `test/native-session.test.ts`, `tsconfig.json`, `tsconfig.tools.json`
- 소스 식별: `8a337f22f5a8940e0f3be8c96984d37851ef34c1abd39772f3c60e5fc7707279`
- 기준 정의 식별: `de4e752ca41cfec76466ff6eeed5fe421d875d40e2c889157a72bcbd776868ff`
- 검증 중 소스 유지: 확인
- 검증 중 실행 환경 유지: 확인
- 검증 의존 원문: `.www/evidence/dashboard-rollforward-20261123/chat014-working-fixture.mts` (20841바이트, sha256 709cee7e8e69d27d290df73ea28c56502c44ae70336c78a061302cfbf23e05db), `.www/evidence/dashboard-rollforward-20261123/chat014-working-probe.mts` (120647바이트, sha256 5ab02913f6bad503efb8a000f27c52cc112bf4f856e869ea91f4cc6989d4d519)
- 검증 중 원문 유지: 확인
- 출력: stdout 4186바이트, stderr 0바이트. 비밀 노출을 피하도록 원문을 보관하지 않음.
- 한계: 선언한 입력과 기준만 검사한다. 명령 종료와 기준 연결의 적절성은 별도 검토하며 현재 적용 여부는 소스·기준·실행 환경을 다시 대조한다.

<a id="attempt-fae8b168-f5fa-4dd9-b9f8-cfaaebb71dbe"></a>
## 검증 시도 — 2026-11-24T00:42:05.799Z

- 시도 ID: `attempt-fae8b168-f5fa-4dd9-b9f8-cfaaebb71dbe`
- 실행 시각: 2026-11-24T00:41:59.784Z ~ 2026-11-24T00:42:05.799Z
- 명령과 인자: `["/Users/woojongho/.hermes/node/bin/node",".www/evidence/issue27-current/verify-mint.mts","--theme-only"]`
- 명령 결과: 정상 종료, 종료 코드 0, 신호 없음
- 검증 시도 결과: 통과
- 실행기: 실제 자식 프로세스
- 관련 기준: `AC-9`
- 소스 HEAD: `cfcb117a8024d5e7d513edc0871a6bd67f18933e`
- 검증 입력: `build.ts`, `docs/architecture`, `docs/specs`, `docs/specs/chat.md`, `package-lock.json`, `package.json`, `scripts`, `scripts/verify-chat.ts`, `source-policy.json`, `spikes/tauri/scripts`, `src`, `src/chat-composer.tsx`, `src/chat-message.tsx`, `src/chat-row-state.tsx`, `src/chat-status.ts`, `src/chat.css`, `src/command-card.tsx`, `src/command-preview.ts`, `src/native-chat.ts`, `src/native-session.ts`, `src/preload.ts`, `src/projection.ts`, `src/renderer.tsx`, `src/session-api.tsx`, `src/shared.ts`, `test`, `test/chat-state.test.ts`, `test/chat-status.test.ts`, `test/command-preview.test.ts`, `test/native-session.test.ts`, `tsconfig.json`, `tsconfig.tools.json`
- 소스 식별: `8a337f22f5a8940e0f3be8c96984d37851ef34c1abd39772f3c60e5fc7707279`
- 기준 정의 식별: `de4e752ca41cfec76466ff6eeed5fe421d875d40e2c889157a72bcbd776868ff`
- 검증 중 소스 유지: 확인
- 검증 중 실행 환경 유지: 확인
- 검증 의존 원문: `.www/evidence/dashboard-rollforward-20261123/99-www-mint-palette.blob` (14879바이트, sha256 71d4db891af18758211a0a2ce562541466b4d934689a40fe0dfe2a06e81ff9e4), `.www/evidence/issue27-current/verify-mint.mts` (119823바이트, sha256 8b5007842a32b565db0c71960065b34e447c617492a07cacf5cc88d138b78c19)
- 검증 중 원문 유지: 확인
- 출력: stdout 1548바이트, stderr 0바이트. 비밀 노출을 피하도록 원문을 보관하지 않음.
- 한계: 선언한 입력과 기준만 검사한다. 명령 종료와 기준 연결의 적절성은 별도 검토하며 현재 적용 여부는 소스·기준·실행 환경을 다시 대조한다.

<a id="attempt-319a1cac-7728-45e2-a2b9-67aef98c45ac"></a>
## 검증 시도 — 2026-11-24T00:42:11.690Z

- 시도 ID: `attempt-319a1cac-7728-45e2-a2b9-67aef98c45ac`
- 실행 시각: 2026-11-24T00:42:06.726Z ~ 2026-11-24T00:42:11.690Z
- 명령과 인자: `["/Users/woojongho/.hermes/node/bin/node",".www/evidence/dashboard-rollforward-20261123/chat014-steer-errors-probe.mts","--steer-errors"]`
- 명령 결과: 정상 종료, 종료 코드 0, 신호 없음
- 검증 시도 결과: 통과
- 실행기: 실제 자식 프로세스
- 관련 기준: `AC-13`
- 소스 HEAD: `cfcb117a8024d5e7d513edc0871a6bd67f18933e`
- 검증 입력: `build.ts`, `docs/architecture`, `docs/specs`, `docs/specs/chat.md`, `package-lock.json`, `package.json`, `scripts`, `scripts/verify-chat.ts`, `source-policy.json`, `spikes/tauri/scripts`, `src`, `src/chat-composer.tsx`, `src/chat-message.tsx`, `src/chat-row-state.tsx`, `src/chat-status.ts`, `src/chat.css`, `src/command-card.tsx`, `src/command-preview.ts`, `src/native-chat.ts`, `src/native-session.ts`, `src/preload.ts`, `src/projection.ts`, `src/renderer.tsx`, `src/session-api.tsx`, `src/shared.ts`, `test`, `test/chat-state.test.ts`, `test/chat-status.test.ts`, `test/command-preview.test.ts`, `test/native-session.test.ts`, `tsconfig.json`, `tsconfig.tools.json`
- 소스 식별: `8a337f22f5a8940e0f3be8c96984d37851ef34c1abd39772f3c60e5fc7707279`
- 기준 정의 식별: `de4e752ca41cfec76466ff6eeed5fe421d875d40e2c889157a72bcbd776868ff`
- 검증 중 소스 유지: 확인
- 검증 중 실행 환경 유지: 확인
- 검증 의존 원문: `.www/evidence/dashboard-rollforward-20261123/chat014-steer-errors-fixture.mts` (20888바이트, sha256 7a1b6046685fcb44fa32e67ea7795ce6ee13b8b131f372d9013cb7fceb392662), `.www/evidence/dashboard-rollforward-20261123/chat014-steer-errors-probe.mts` (120657바이트, sha256 7064072c4e733bcbaf34cd187189ca8b298dc34bc64632f1f24743c0008f42ee)
- 검증 중 원문 유지: 확인
- 출력: stdout 3061바이트, stderr 0바이트. 비밀 노출을 피하도록 원문을 보관하지 않음.
- 한계: 선언한 입력과 기준만 검사한다. 명령 종료와 기준 연결의 적절성은 별도 검토하며 현재 적용 여부는 소스·기준·실행 환경을 다시 대조한다.


## #27 긴 이력 복원과 입력 재측정 — 2026-11-29

원격 main `2188e93`의 격리 Electron 39.8.10에서 같은 합성 Native 저장 이력으로 확인했다. 기준 앱은 짧은 대화 입력 40회를 처리했지만, 긴 명령 카드 65장이 포함된 저장 대화를 선택한 뒤 표시 창 두 회와 숨김 편집 검사 한 회에서 CDP `Runtime.evaluate`의 12초 제한 시간을 넘겼다. Native 이력 읽기와 재개 요청은 fixture에 도착했다. 제한 시간까지 복원이 완료되지 않아 기준의 긴 이력 입력 p95는 수집하지 못했다.

종료된 카드가 접혀 있을 때 앞 10줄 미리보기의 표시량을 2,048 UTF-16 코드 단위까지 제한했다. 완료 카드가 긴 한 줄을 접힌 상태로 전부 렌더링하는 경로를 줄였다. 같은 명령 카드의 펼침, 원문 보기와 복사는 보관된 전체 출력을 사용한다. 휠 검사는 명령 출력 내부가 받지 않도록 대화의 여백에서 시작했다.

| 표시 창 측정 | 후보 1 | 후보 2 |
| --- | ---: | ---: |
| 짧은 이력 합성 입력 p95(ms) | 17.1 | 17.7 |
| 카드 65장 대기 합성 입력 p95(ms) | 17.4 | 17.5 |
| 카드 66장 실행 중 합성 입력 p95(ms) | 96.9 | 71.6 |
| 대기 스크롤 최대 프레임 간격(ms) | 17.0 | 16.7 |

1,440×868 표시 창에서 각 입력 조건을 40번 측정했다. 두 실행 모두 CDP 휠 입력으로 대화가 1,440px 이동했고, 대기 동안 명령 카드 DOM 변경과 renderer longtask 관측은 각각 0건이었다. 현재 fixture에서 긴 이력 복원과 대기 입력이 가능해졌음을 확인했다. 두 실행에서 실행 중 입력 p95가 제안 목표 50ms를 초과했으므로, 스트리밍 성능 개선을 판정하지 않는다. 표는 이번 기기의 합성 입력부터 다음 frame까지의 관측이며 과거 기기의 수치와 직접 비교하지 않는다.

`--editing-layout-only`에서 실제 Electron의 검사 18개를 통과했다. 860×680 좁은 창의 Mint·모션 축소·실행 중 상태에서 Chromium 한글 중간 편집, 캐럿·포커스, 지난 읽기 위치, 여러 줄 선택 교체, 인용·초안 복원과 대화 격리를 확인했다. `--command-cards` 검사 64개에서 장문 접힘 안내와 전체 펼침, CRLF·엔티티와 클립보드 원문을 확인했다. 이 클립보드 관측은 명령 원문 복사 경로다. 입력창의 실제 macOS 두벌식 키보드와 시스템 클립보드 여러 줄 붙여넣기 및 긴 대화의 사용 체감은 AC-7·AC-10의 남은 조건이다. 이번 관측은 AC-5·AC-14의 과거 판정이나 공식 작업 원장을 갱신하지 않는다.

- 표시 성능 원문 SHA-256은 `1de3edfa1b09a432c3bbbd3d733f204f28ee206a3b95f8ff947ad954d46c3be4`, `b805ceebde7f42fdf7760d12be07a58053affc153dcbb09395a41827a5d378c1`이다.
- 좁은 창 편집 원문 SHA-256은 `74792a0ed4352e88e78847fc9e558acb0aff18d36f6a269f06b3589bae1ac289`이다.


### 스트리밍 중 숨은 이벤트 목록의 렌더링 비용

`0515873`의 기본 빌드에서 같은 65장 저장 이력과 20ms 간격 출력 fixture를 재실행했다. 대기 입력 p95는 17.8ms, 66장으로 늘어난 스트리밍 입력 p95는 86.9ms였다. Chromium 타임라인을 수집한 별도 실행의 긴 메인 스레드 작업 여섯 건은 61–80ms였다. 각 작업의 Layout은 약 0.9–2.3ms였고, JavaScript 호출이 대부분을 차지했다. V8 샘플에서 가장 큰 React 개발용 JSX 호출은 `App`의 상세 모니터 이벤트 행을 만드는 경로였다. 채팅이나 활동 화면에서 상세가 숨겨져 있어도 출력 델타마다 이벤트 행 전체를 새로 만들었다.

같은 소스의 생산 환경 빌드를 두 차례 재생하면 스트리밍 p95는 20.4ms와 21.1ms였다. 이 비교로 빌드 모드의 비용 차이를 확인했다. 제품 수정은 기본 빌드 설정을 유지하고, 활성 세션의 상세가 실제로 보일 때만 개요·이벤트 본문을 렌더링한다. 회귀 검사는 원래 빌드의 숨긴 상세에 이벤트 행이 존재하는 것을 검출했다. 후보에서는 최신 출력 델타가 상세를 열면 보이고, 닫으면 행이 제거됐다.

| 표시 창을 사용한 기본 빌드 | 기준 | 후보 1 | 후보 2 |
| --- | ---: | ---: | ---: |
| 긴 이력 대기 입력 p95(ms) | 17.8 | 17.6 | 17.5 |
| 스트리밍 입력 p95(ms) | 86.9 | 28.1 | 30.2 |
| 스트리밍 입력 최대(ms) | 90.6 | 33.3 | 31.3 |
| 스트리밍 중 renderer longtask | 8 | 0 | 0 |

표의 각 입력 조건은 합성 입력 40표본이다. 후보의 두 번 모두 스트리밍 p95 50ms 목표 안에 들었다. `--steer-only`에서 상세 개요를 열고 다시 채팅으로 돌아가는 기존 경로도 확인했다. 실제 macOS 두벌식 입력과 입력창의 시스템 클립보드 붙여넣기는 이번 측정 범위 밖이다.

- Chromium trace SHA-256 `9b1459658e6fa556b7d794ab34975b60c40f9c7946edc42dec1eb23d3fdf3526`, V8 profile SHA-256 `124d6af051e63846dc048049e2250abcf2ac64113bfe2b3d7c197864bfc29505`.

### 2026-12-01 macOS 두벌식 입력 경로

통합 소스 트리 `c46d34fedf888e77efc41e9dbf001e43fd44099c`로 빌드한 격리 Electron에서 macOS 입력 소스 `com.apple.inputmethod.Korean.2SetKorean`를 확인했다. 앱에 키 위치를 전달해 OS 입력기의 한글 조합을 사용했다. 새 대화에서 `한`을 조합하고 Enter로 한 번 전송했다. 저장 대화에서는 `안녕`을 조합하고 Shift+Enter로 줄을 나눈 뒤 시스템 클립보드에서 두 줄을 붙였다. 위 방향키와 End로 둘째 줄에 문자열을 추가하고 Enter로 전송했다. 앱 표시와 합성 Native 수신 로그 모두 두 전송과 본문 원문이 일치했다. 로그 SHA-256은 `b48a4247e31469832ea4a04a568ca4793b7dd5dc47a0a81911667c6f0f2f6e86`다.

별도 이전 빌드의 첫 조합에서 `하ㄴ`이 한 번 표시되고 전송됐으며 원인은 확인하지 못했다. 그 빌드에서 다시 입력했을 때와 현재 통합 소스의 새 앱에서 `한`을 확인했다. macOS의 프로그램 키 입력 결과이며 사람의 물리 키보드 표본과 Windows 로그인 데스크톱 실기는 포함하지 않는다.

### 2026-12-01 입력 이벤트와 화면 프레임 지연 분리

`main`의 `1a0db07`로 빌드한 표시 Electron과 기존 합성 저장 대화에서 입력 이벤트 직후와 다음 `requestAnimationFrame`을 따로 기록했다. 앱 소스는 그대로 사용하고, 격리된 계측 스크립트에서만 표본별 시각과 Chromium longtask를 추가했다. 상태별 40표본, 총 여섯 번이다.

| 조건 | 실행별 p95 범위 | 전체 최대 |
|---|---:|---:|
| 65개 카드 복원 후 대기 | 17.6–68.0ms | 364.3ms |
| 66개 카드 스트리밍 | 30.0–35.9ms | 122.8ms |

두 최대치는 첫 실행에서 발생했다. 대기 상태의 364.3ms 표본은 두 번째 입력이었고 동기 입력 이벤트 처리에 6.4ms가 걸렸다. 관측한 프레임 간격에는 366.7ms 공백이 있었으며 해당 측정에서 Chromium longtask는 보고되지 않았다. 스트리밍의 122.8ms 표본은 첫 입력이며 동기 이벤트 처리는 26.0ms였다. 이 수치로 프레임 공백의 원인을 특정할 수 없다.

별도 비교에서는 대화 복원 직후 실제로 입력 이벤트를 만드는 조건과 이벤트 없이 다음 프레임만 기다리는 조건을 교차 순서로 각각 여섯 번 반복했다. 입력 조건은 p95 16.8–17.7ms, 최대 33.5ms였고, 이벤트 없는 조건은 p95 17.0–17.8ms, 최대 17.9ms였다. 이전 공백은 이 비교에서 재현되지 않았다. 이상치가 있었던 첫 시리즈도 포함해 판정하며 대기 p95 50ms 및 100ms 초과 정지 기준은 마감하지 않는다. 표본별 시각과 비교에 사용한 스크립트 변경은 로컬 `.www/evidence/work-2d8887e6-0a74-40e4-8dc7-f000f8b3b118/20261201-frame-interval/`에 보존했다.

### 2026-12-01 React 배포용 번들과 긴 대화 입력

기본 빌드의 `dist/renderer.js`에 React DOM 개발 런타임이 들어 있었다. 앱 소스와 의존성, 표시 Electron, 65개 명령 카드 이력과 후속 스트리밍을 고정한 뒤 런타임 선택만 다른 개발용·배포용 번들을 교차 순서로 각 여섯 번 실행했다. 각 입력 조건의 표본은 40개다. 포커스 에뮬레이션을 끈 상태에서 측정했다.

| 지표 | 개발용 | 배포용 |
|---|---:|---:|
| 대화 복원 시간의 실행별 중앙값 | 718.9ms | 528.1ms |
| 대기 입력 p95의 실행별 중앙값 | 18.6ms | 18.6ms |
| 스트리밍 입력 p95의 실행별 중앙값 | 27.4ms | 18.7ms |
| 스트리밍 입력 전체 최대 | 39.4ms | 20.9ms |

배포용 번들은 복원과 스트리밍 입력 p95를 여섯 쌍 모두 줄였다. 브라우저 렌더러 번들에만 배포용 React 런타임을 명시하고 Node용 main·preload 번들 경로는 유지했다. 교차 비교에서는 이전 338–364ms 표본이 재현되지 않았으므로 그 지연의 원인은 미확정이다. 원문은 `.www/evidence/work-2d8887e6-0a74-40e4-8dc7-f000f8b3b118/20261201-react-bundle-comparison/`에 보존했다. 이 기록은 표시 Electron의 합성 입력 성능을 검증하며 실제 한국어 키보드와 장시간 개인 대화는 남아 있다.

<a id="attempt-df413b4e-1474-4ee2-be6b-44a44ac615cd"></a>
## 검증 시도 — 2026-12-15T01:22:00.982Z

- 시도 ID: `attempt-df413b4e-1474-4ee2-be6b-44a44ac615cd`
- 실행 시각: 2026-12-15T01:21:56.509Z ~ 2026-12-15T01:22:00.982Z
- 명령과 인자: `["/Users/woojongho/.hermes/node/bin/node","scripts/verify-chat.ts","--command-cards"]`
- 명령 결과: 정상 종료, 종료 코드 0, 신호 없음
- 검증 시도 결과: 통과
- 실행기: 실제 자식 프로세스
- 관련 기준: `AC-1`, `AC-2`, `AC-3`, `AC-4`
- 소스 HEAD: `62e6cc894117f67e332eda05b49fba3a64861e12`
- 검증 입력: `build.ts`, `docs/architecture`, `docs/specs`, `docs/specs/chat.md`, `package-lock.json`, `package.json`, `scripts`, `scripts/verify-chat.ts`, `source-policy.json`, `spikes/tauri/scripts`, `src`, `src/chat-composer.tsx`, `src/chat-message.tsx`, `src/chat-row-state.tsx`, `src/chat-status.ts`, `src/chat.css`, `src/command-card.tsx`, `src/command-preview.ts`, `src/native-chat.ts`, `src/native-session.ts`, `src/preload.ts`, `src/projection.ts`, `src/renderer.tsx`, `src/session-api.tsx`, `src/shared.ts`, `test`, `test/chat-state.test.ts`, `test/chat-status.test.ts`, `test/command-preview.test.ts`, `test/native-session.test.ts`, `tsconfig.json`, `tsconfig.tools.json`
- 소스 식별: `fc6ba6042e0280af1ad1ba70769769fe883e13f39a47e514495f6f7ad4aef0c6`
- 기준 정의 식별: `2dd4b7cd23c0a4add18a61f2d5aceee36e004752e16fba436c2d5431d0c342c8`
- 검증 중 소스 유지: 확인
- 검증 중 실행 환경 유지: 확인
- 출력: stdout 21408바이트, stderr 0바이트. 비밀 노출을 피하도록 원문을 보관하지 않음.
- 한계: 선언한 입력과 기준만 검사한다. 명령 종료와 기준 연결의 적절성은 별도 검토하며 현재 적용 여부는 소스·기준·실행 환경을 다시 대조한다.

<a id="attempt-fab221af-1b8a-4a5f-b744-5189528898e4"></a>
## 검증 시도 — 2026-12-15T01:25:19.470Z

- 시도 ID: `attempt-fab221af-1b8a-4a5f-b744-5189528898e4`
- 실행 시각: 2026-12-15T01:24:32.849Z ~ 2026-12-15T01:25:19.470Z
- 명령과 인자: `["/Users/woojongho/.hermes/node/bin/node","scripts/verify-chat.ts"]`
- 명령 결과: 실패, 종료 코드 1, 신호 없음
- 검증 시도 결과: 증거 불충족
- 실행기: 실제 자식 프로세스
- 관련 기준: `AC-11`, `AC-12`, `AC-13`, `AC-6`, `AC-8`
- 소스 HEAD: `62e6cc894117f67e332eda05b49fba3a64861e12`
- 검증 입력: `build.ts`, `docs/architecture`, `docs/specs`, `docs/specs/chat.md`, `package-lock.json`, `package.json`, `scripts`, `scripts/verify-chat.ts`, `source-policy.json`, `spikes/tauri/scripts`, `src`, `src/chat-composer.tsx`, `src/chat-message.tsx`, `src/chat-row-state.tsx`, `src/chat-status.ts`, `src/chat.css`, `src/command-card.tsx`, `src/command-preview.ts`, `src/native-chat.ts`, `src/native-session.ts`, `src/preload.ts`, `src/projection.ts`, `src/renderer.tsx`, `src/session-api.tsx`, `src/shared.ts`, `test`, `test/chat-state.test.ts`, `test/chat-status.test.ts`, `test/command-preview.test.ts`, `test/native-session.test.ts`, `tsconfig.json`, `tsconfig.tools.json`
- 소스 식별: `fc6ba6042e0280af1ad1ba70769769fe883e13f39a47e514495f6f7ad4aef0c6`
- 기준 정의 식별: `753a01e809aac52b9e04e075faccc877a3227a9f7f5fd6a4c93dc4f600465d8a`
- 검증 중 소스 유지: 확인
- 검증 중 실행 환경 유지: 확인
- 출력: stdout 0바이트, stderr 1548바이트. 비밀 노출을 피하도록 원문을 보관하지 않음.
- 한계: 선언한 입력과 기준만 검사한다. 명령 종료와 기준 연결의 적절성은 별도 검토하며 현재 적용 여부는 소스·기준·실행 환경을 다시 대조한다.

<a id="attempt-3ad19575-85cd-4f6b-8516-468b51c8fcc8"></a>
## 검증 시도 — 2026-12-15T01:28:36.137Z

- 시도 ID: `attempt-3ad19575-85cd-4f6b-8516-468b51c8fcc8`
- 실행 시각: 2026-12-15T01:28:01.616Z ~ 2026-12-15T01:28:36.137Z
- 명령과 인자: `["/Users/woojongho/.hermes/node/bin/node","scripts/verify-chat.ts"]`
- 명령 결과: 정상 종료, 종료 코드 0, 신호 없음
- 검증 시도 결과: 통과
- 실행기: 실제 자식 프로세스
- 관련 기준: `AC-11`, `AC-12`, `AC-13`, `AC-6`, `AC-8`
- 소스 HEAD: `62e6cc894117f67e332eda05b49fba3a64861e12`
- 검증 입력: `build.ts`, `docs/architecture`, `docs/specs`, `docs/specs/chat.md`, `package-lock.json`, `package.json`, `scripts`, `scripts/verify-chat.ts`, `source-policy.json`, `spikes/tauri/scripts`, `src`, `src/chat-composer.tsx`, `src/chat-message.tsx`, `src/chat-row-state.tsx`, `src/chat-status.ts`, `src/chat.css`, `src/command-card.tsx`, `src/command-preview.ts`, `src/native-chat.ts`, `src/native-session.ts`, `src/preload.ts`, `src/projection.ts`, `src/renderer.tsx`, `src/session-api.tsx`, `src/shared.ts`, `test`, `test/chat-state.test.ts`, `test/chat-status.test.ts`, `test/command-preview.test.ts`, `test/native-session.test.ts`, `tsconfig.json`, `tsconfig.tools.json`
- 소스 식별: `6bcb85bbd5301b97908bff274d541ef2e371af82c0d721727f2a0b194c65cda7`
- 기준 정의 식별: `753a01e809aac52b9e04e075faccc877a3227a9f7f5fd6a4c93dc4f600465d8a`
- 검증 중 소스 유지: 확인
- 검증 중 실행 환경 유지: 확인
- 출력: stdout 31335바이트, stderr 0바이트. 비밀 노출을 피하도록 원문을 보관하지 않음.
- 한계: 선언한 입력과 기준만 검사한다. 명령 종료와 기준 연결의 적절성은 별도 검토하며 현재 적용 여부는 소스·기준·실행 환경을 다시 대조한다.

<a id="attempt-c2227933-0826-451c-963e-c6044a150b05"></a>
## 검증 시도 — 2026-12-15T01:30:14.438Z

- 시도 ID: `attempt-c2227933-0826-451c-963e-c6044a150b05`
- 실행 시각: 2026-12-15T01:30:10.006Z ~ 2026-12-15T01:30:14.438Z
- 명령과 인자: `["/Users/woojongho/.hermes/node/bin/node","scripts/verify-chat.ts","--command-cards"]`
- 명령 결과: 정상 종료, 종료 코드 0, 신호 없음
- 검증 시도 결과: 통과
- 실행기: 실제 자식 프로세스
- 관련 기준: `AC-1`, `AC-2`, `AC-3`, `AC-4`
- 소스 HEAD: `62e6cc894117f67e332eda05b49fba3a64861e12`
- 검증 입력: `build.ts`, `docs/architecture`, `docs/specs`, `docs/specs/chat.md`, `package-lock.json`, `package.json`, `scripts`, `scripts/verify-chat.ts`, `source-policy.json`, `spikes/tauri/scripts`, `src`, `src/chat-composer.tsx`, `src/chat-message.tsx`, `src/chat-row-state.tsx`, `src/chat-status.ts`, `src/chat.css`, `src/command-card.tsx`, `src/command-preview.ts`, `src/native-chat.ts`, `src/native-session.ts`, `src/preload.ts`, `src/projection.ts`, `src/renderer.tsx`, `src/session-api.tsx`, `src/shared.ts`, `test`, `test/chat-state.test.ts`, `test/chat-status.test.ts`, `test/command-preview.test.ts`, `test/native-session.test.ts`, `tsconfig.json`, `tsconfig.tools.json`
- 소스 식별: `6bcb85bbd5301b97908bff274d541ef2e371af82c0d721727f2a0b194c65cda7`
- 기준 정의 식별: `2dd4b7cd23c0a4add18a61f2d5aceee36e004752e16fba436c2d5431d0c342c8`
- 검증 중 소스 유지: 확인
- 검증 중 실행 환경 유지: 확인
- 출력: stdout 21408바이트, stderr 0바이트. 비밀 노출을 피하도록 원문을 보관하지 않음.
- 한계: 선언한 입력과 기준만 검사한다. 명령 종료와 기준 연결의 적절성은 별도 검토하며 현재 적용 여부는 소스·기준·실행 환경을 다시 대조한다.

<a id="attempt-d8ead5db-8705-47ba-9925-107ceb160938"></a>
## 검증 시도 — 2026-12-15T01:30:22.263Z

- 시도 ID: `attempt-d8ead5db-8705-47ba-9925-107ceb160938`
- 실행 시각: 2026-12-15T01:30:15.127Z ~ 2026-12-15T01:30:22.263Z
- 명령과 인자: `["/Users/woojongho/.hermes/node/bin/node","scripts/verify-chat.ts","--performance-only"]`
- 명령 결과: 정상 종료, 종료 코드 0, 신호 없음
- 검증 시도 결과: 통과
- 실행기: 실제 자식 프로세스
- 관련 기준: `AC-5`
- 소스 HEAD: `62e6cc894117f67e332eda05b49fba3a64861e12`
- 검증 입력: `build.ts`, `docs/architecture`, `docs/specs`, `docs/specs/chat.md`, `package-lock.json`, `package.json`, `scripts`, `scripts/verify-chat.ts`, `source-policy.json`, `spikes/tauri/scripts`, `src`, `src/chat-composer.tsx`, `src/chat-message.tsx`, `src/chat-row-state.tsx`, `src/chat-status.ts`, `src/chat.css`, `src/command-card.tsx`, `src/command-preview.ts`, `src/native-chat.ts`, `src/native-session.ts`, `src/preload.ts`, `src/projection.ts`, `src/renderer.tsx`, `src/session-api.tsx`, `src/shared.ts`, `test`, `test/chat-state.test.ts`, `test/chat-status.test.ts`, `test/command-preview.test.ts`, `test/native-session.test.ts`, `tsconfig.json`, `tsconfig.tools.json`
- 소스 식별: `6bcb85bbd5301b97908bff274d541ef2e371af82c0d721727f2a0b194c65cda7`
- 기준 정의 식별: `850e7684c4fc248263db87a3efeb7ac8ba3003908d753e296b714449823afee2`
- 검증 중 소스 유지: 확인
- 검증 중 실행 환경 유지: 확인
- 출력: stdout 1596바이트, stderr 0바이트. 비밀 노출을 피하도록 원문을 보관하지 않음.
- 한계: 선언한 입력과 기준만 검사한다. 명령 종료와 기준 연결의 적절성은 별도 검토하며 현재 적용 여부는 소스·기준·실행 환경을 다시 대조한다.

<a id="attempt-5d0c085c-6757-4e3e-ad71-a60cecff52a4"></a>
## 검증 시도 — 2026-12-15T01:30:24.705Z

- 시도 ID: `attempt-5d0c085c-6757-4e3e-ad71-a60cecff52a4`
- 실행 시각: 2026-12-15T01:30:23.115Z ~ 2026-12-15T01:30:24.705Z
- 명령과 인자: `["/Users/woojongho/.hermes/node/bin/node","scripts/verify-chat.ts","--editing-layout-only"]`
- 명령 결과: 정상 종료, 종료 코드 0, 신호 없음
- 검증 시도 결과: 통과
- 실행기: 실제 자식 프로세스
- 관련 기준: `AC-10`, `AC-7`
- 소스 HEAD: `62e6cc894117f67e332eda05b49fba3a64861e12`
- 검증 입력: `build.ts`, `docs/architecture`, `docs/specs`, `docs/specs/chat.md`, `package-lock.json`, `package.json`, `scripts`, `scripts/verify-chat.ts`, `source-policy.json`, `spikes/tauri/scripts`, `src`, `src/chat-composer.tsx`, `src/chat-message.tsx`, `src/chat-row-state.tsx`, `src/chat-status.ts`, `src/chat.css`, `src/command-card.tsx`, `src/command-preview.ts`, `src/native-chat.ts`, `src/native-session.ts`, `src/preload.ts`, `src/projection.ts`, `src/renderer.tsx`, `src/session-api.tsx`, `src/shared.ts`, `test`, `test/chat-state.test.ts`, `test/chat-status.test.ts`, `test/command-preview.test.ts`, `test/native-session.test.ts`, `tsconfig.json`, `tsconfig.tools.json`
- 소스 식별: `6bcb85bbd5301b97908bff274d541ef2e371af82c0d721727f2a0b194c65cda7`
- 기준 정의 식별: `c0b3f9b26a9cd13e0840b524b9aab9519f2d16bd669c2423dcf207fdb79834fd`
- 검증 중 소스 유지: 확인
- 검증 중 실행 환경 유지: 확인
- 출력: stdout 1223바이트, stderr 0바이트. 비밀 노출을 피하도록 원문을 보관하지 않음.
- 한계: 선언한 입력과 기준만 검사한다. 명령 종료와 기준 연결의 적절성은 별도 검토하며 현재 적용 여부는 소스·기준·실행 환경을 다시 대조한다.

<a id="attempt-594956b3-7e36-40a0-b9e4-aa3e75c0f1d7"></a>
## 검증 시도 — 2026-12-15T01:30:28.973Z

- 시도 ID: `attempt-594956b3-7e36-40a0-b9e4-aa3e75c0f1d7`
- 실행 시각: 2026-12-15T01:30:25.624Z ~ 2026-12-15T01:30:28.973Z
- 명령과 인자: `["/Users/woojongho/.hermes/node/bin/node","scripts/verify-chat.ts","--theme-only"]`
- 명령 결과: 정상 종료, 종료 코드 0, 신호 없음
- 검증 시도 결과: 통과
- 실행기: 실제 자식 프로세스
- 관련 기준: `AC-9`
- 소스 HEAD: `62e6cc894117f67e332eda05b49fba3a64861e12`
- 검증 입력: `build.ts`, `docs/architecture`, `docs/specs`, `docs/specs/chat.md`, `package-lock.json`, `package.json`, `scripts`, `scripts/verify-chat.ts`, `source-policy.json`, `spikes/tauri/scripts`, `src`, `src/chat-composer.tsx`, `src/chat-message.tsx`, `src/chat-row-state.tsx`, `src/chat-status.ts`, `src/chat.css`, `src/command-card.tsx`, `src/command-preview.ts`, `src/native-chat.ts`, `src/native-session.ts`, `src/preload.ts`, `src/projection.ts`, `src/renderer.tsx`, `src/session-api.tsx`, `src/shared.ts`, `test`, `test/chat-state.test.ts`, `test/chat-status.test.ts`, `test/command-preview.test.ts`, `test/native-session.test.ts`, `tsconfig.json`, `tsconfig.tools.json`
- 소스 식별: `6bcb85bbd5301b97908bff274d541ef2e371af82c0d721727f2a0b194c65cda7`
- 기준 정의 식별: `3992aff2bba00e3327c1af9e43a3a660eb0f6966c20d68f81e65591c4e1076ae`
- 검증 중 소스 유지: 확인
- 검증 중 실행 환경 유지: 확인
- 출력: stdout 3442바이트, stderr 0바이트. 비밀 노출을 피하도록 원문을 보관하지 않음.
- 한계: 선언한 입력과 기준만 검사한다. 명령 종료와 기준 연결의 적절성은 별도 검토하며 현재 적용 여부는 소스·기준·실행 환경을 다시 대조한다.

<a id="attempt-bd53744e-6193-4856-b4c4-cad18c05ab19"></a>
## 검증 시도 — 2026-12-15T01:30:34.172Z

- 시도 ID: `attempt-bd53744e-6193-4856-b4c4-cad18c05ab19`
- 실행 시각: 2026-12-15T01:30:29.898Z ~ 2026-12-15T01:30:34.172Z
- 명령과 인자: `["/Users/woojongho/.hermes/node/bin/node","scripts/verify-chat.ts","--steer-tabs-only"]`
- 명령 결과: 정상 종료, 종료 코드 0, 신호 없음
- 검증 시도 결과: 통과
- 실행기: 실제 자식 프로세스
- 관련 기준: `AC-14`
- 소스 HEAD: `62e6cc894117f67e332eda05b49fba3a64861e12`
- 검증 입력: `build.ts`, `docs/architecture`, `docs/specs`, `docs/specs/chat.md`, `package-lock.json`, `package.json`, `scripts`, `scripts/verify-chat.ts`, `source-policy.json`, `spikes/tauri/scripts`, `src`, `src/chat-composer.tsx`, `src/chat-message.tsx`, `src/chat-row-state.tsx`, `src/chat-status.ts`, `src/chat.css`, `src/command-card.tsx`, `src/command-preview.ts`, `src/native-chat.ts`, `src/native-session.ts`, `src/preload.ts`, `src/projection.ts`, `src/renderer.tsx`, `src/session-api.tsx`, `src/shared.ts`, `test`, `test/chat-state.test.ts`, `test/chat-status.test.ts`, `test/command-preview.test.ts`, `test/native-session.test.ts`, `tsconfig.json`, `tsconfig.tools.json`
- 소스 식별: `6bcb85bbd5301b97908bff274d541ef2e371af82c0d721727f2a0b194c65cda7`
- 기준 정의 식별: `fb5a1ef63033b4f7a87c63ac7184ffae759d45088cbeca29279aad4b759a1b09`
- 검증 중 소스 유지: 확인
- 검증 중 실행 환경 유지: 확인
- 출력: stdout 63바이트, stderr 0바이트. 비밀 노출을 피하도록 원문을 보관하지 않음.
- 한계: 선언한 입력과 기준만 검사한다. 명령 종료와 기준 연결의 적절성은 별도 검토하며 현재 적용 여부는 소스·기준·실행 환경을 다시 대조한다.

## 2026-12-15 현재 합본

전체 Electron 검사에서 전송 실패 원문과 새 초안이 충돌한 상태로 리포트에 가면 사이드바가 대화 복귀 안내를 숨기는 것을 재현했다. 실패 해결이 필요한 경우에만 다른 화면의 대화 버튼에 안내를 표시하고 접근성 설명을 연결했다. 원문과 새 초안 보존, 명시 복원, 자동 전송 없음까지 다시 검사했다.

공식 원장은 카드 원문과 접기·스크롤, 입력 계측, 전체 Electron, 편집 레이아웃, 테마, Steer의 일곱 시도에 AC-1–AC-14를 연결했다. 최신 화면의 별도 실제 OS 두벌식 두 환경, macOS 클립보드의 한국어 원문, 실제 Codex Steer 종료 답변을 대조했다. 긴 이력 65개 카드 복원에서 화면 밖 문자 경계 조회 865→0회, 수정 후보 마지막 복원 263ms를 관찰했다. 과거 단발 스트리밍 지연의 원인은 확정하지 않았다.

[실제 OS 클립보드와 성능 기록](https://github.com/Woo-JongHo/www/issues/27#issuecomment-7719395054)

<a id="attempt-4797843e-e1c7-4aca-a1b4-8ce4fc1ab9bd"></a>
## 검증 시도 — 2026-12-15T01:36:53.424Z

- 시도 ID: `attempt-4797843e-e1c7-4aca-a1b4-8ce4fc1ab9bd`
- 실행 시각: 2026-12-15T01:36:49.165Z ~ 2026-12-15T01:36:53.424Z
- 명령과 인자: `["/Users/woojongho/.hermes/node/bin/node","scripts/verify-chat.ts","--command-cards"]`
- 명령 결과: 정상 종료, 종료 코드 0, 신호 없음
- 검증 시도 결과: 통과
- 실행기: 실제 자식 프로세스
- 관련 기준: `AC-1`, `AC-2`, `AC-3`, `AC-4`
- 소스 HEAD: `4180acc69523eaf291e37b504ad0116200eef7e0`
- 검증 입력: `build.ts`, `docs/architecture`, `docs/specs`, `docs/specs/chat.md`, `package-lock.json`, `package.json`, `scripts`, `scripts/verify-chat.ts`, `source-policy.json`, `spikes/tauri/scripts`, `src`, `src/chat-composer.tsx`, `src/chat-message.tsx`, `src/chat-row-state.tsx`, `src/chat-status.ts`, `src/chat.css`, `src/command-card.tsx`, `src/command-preview.ts`, `src/native-chat.ts`, `src/native-session.ts`, `src/preload.ts`, `src/projection.ts`, `src/renderer.tsx`, `src/session-api.tsx`, `src/shared.ts`, `test`, `test/chat-state.test.ts`, `test/chat-status.test.ts`, `test/command-preview.test.ts`, `test/native-session.test.ts`, `tsconfig.json`, `tsconfig.tools.json`
- 소스 식별: `5045494bab9f27fff4d113e908a4e989f81840a00a4dc83b39744e8172c96862`
- 기준 정의 식별: `2dd4b7cd23c0a4add18a61f2d5aceee36e004752e16fba436c2d5431d0c342c8`
- 검증 중 소스 유지: 확인
- 검증 중 실행 환경 유지: 확인
- 출력: stdout 21408바이트, stderr 0바이트. 비밀 노출을 피하도록 원문을 보관하지 않음.
- 한계: 선언한 입력과 기준만 검사한다. 명령 종료와 기준 연결의 적절성은 별도 검토하며 현재 적용 여부는 소스·기준·실행 환경을 다시 대조한다.

<a id="attempt-b94a71a9-6dcf-43a9-9ec0-d47a44ecf366"></a>
## 검증 시도 — 2026-12-15T01:37:01.393Z

- 시도 ID: `attempt-b94a71a9-6dcf-43a9-9ec0-d47a44ecf366`
- 실행 시각: 2026-12-15T01:36:54.169Z ~ 2026-12-15T01:37:01.393Z
- 명령과 인자: `["/Users/woojongho/.hermes/node/bin/node","scripts/verify-chat.ts","--performance-only"]`
- 명령 결과: 정상 종료, 종료 코드 0, 신호 없음
- 검증 시도 결과: 통과
- 실행기: 실제 자식 프로세스
- 관련 기준: `AC-5`
- 소스 HEAD: `4180acc69523eaf291e37b504ad0116200eef7e0`
- 검증 입력: `build.ts`, `docs/architecture`, `docs/specs`, `docs/specs/chat.md`, `package-lock.json`, `package.json`, `scripts`, `scripts/verify-chat.ts`, `source-policy.json`, `spikes/tauri/scripts`, `src`, `src/chat-composer.tsx`, `src/chat-message.tsx`, `src/chat-row-state.tsx`, `src/chat-status.ts`, `src/chat.css`, `src/command-card.tsx`, `src/command-preview.ts`, `src/native-chat.ts`, `src/native-session.ts`, `src/preload.ts`, `src/projection.ts`, `src/renderer.tsx`, `src/session-api.tsx`, `src/shared.ts`, `test`, `test/chat-state.test.ts`, `test/chat-status.test.ts`, `test/command-preview.test.ts`, `test/native-session.test.ts`, `tsconfig.json`, `tsconfig.tools.json`
- 소스 식별: `5045494bab9f27fff4d113e908a4e989f81840a00a4dc83b39744e8172c96862`
- 기준 정의 식별: `850e7684c4fc248263db87a3efeb7ac8ba3003908d753e296b714449823afee2`
- 검증 중 소스 유지: 확인
- 검증 중 실행 환경 유지: 확인
- 출력: stdout 1584바이트, stderr 0바이트. 비밀 노출을 피하도록 원문을 보관하지 않음.
- 한계: 선언한 입력과 기준만 검사한다. 명령 종료와 기준 연결의 적절성은 별도 검토하며 현재 적용 여부는 소스·기준·실행 환경을 다시 대조한다.

<a id="attempt-052d1ecf-d997-4a13-aa54-3f531155317d"></a>
## 검증 시도 — 2026-12-15T01:37:03.727Z

- 시도 ID: `attempt-052d1ecf-d997-4a13-aa54-3f531155317d`
- 실행 시각: 2026-12-15T01:37:02.131Z ~ 2026-12-15T01:37:03.727Z
- 명령과 인자: `["/Users/woojongho/.hermes/node/bin/node","scripts/verify-chat.ts","--editing-layout-only"]`
- 명령 결과: 정상 종료, 종료 코드 0, 신호 없음
- 검증 시도 결과: 통과
- 실행기: 실제 자식 프로세스
- 관련 기준: `AC-10`, `AC-7`
- 소스 HEAD: `4180acc69523eaf291e37b504ad0116200eef7e0`
- 검증 입력: `build.ts`, `docs/architecture`, `docs/specs`, `docs/specs/chat.md`, `package-lock.json`, `package.json`, `scripts`, `scripts/verify-chat.ts`, `source-policy.json`, `spikes/tauri/scripts`, `src`, `src/chat-composer.tsx`, `src/chat-message.tsx`, `src/chat-row-state.tsx`, `src/chat-status.ts`, `src/chat.css`, `src/command-card.tsx`, `src/command-preview.ts`, `src/native-chat.ts`, `src/native-session.ts`, `src/preload.ts`, `src/projection.ts`, `src/renderer.tsx`, `src/session-api.tsx`, `src/shared.ts`, `test`, `test/chat-state.test.ts`, `test/chat-status.test.ts`, `test/command-preview.test.ts`, `test/native-session.test.ts`, `tsconfig.json`, `tsconfig.tools.json`
- 소스 식별: `5045494bab9f27fff4d113e908a4e989f81840a00a4dc83b39744e8172c96862`
- 기준 정의 식별: `c0b3f9b26a9cd13e0840b524b9aab9519f2d16bd669c2423dcf207fdb79834fd`
- 검증 중 소스 유지: 확인
- 검증 중 실행 환경 유지: 확인
- 출력: stdout 1223바이트, stderr 0바이트. 비밀 노출을 피하도록 원문을 보관하지 않음.
- 한계: 선언한 입력과 기준만 검사한다. 명령 종료와 기준 연결의 적절성은 별도 검토하며 현재 적용 여부는 소스·기준·실행 환경을 다시 대조한다.

<a id="attempt-599a7dd7-2c21-457f-874d-36018d5fe23b"></a>
## 검증 시도 — 2026-12-15T01:37:07.669Z

- 시도 ID: `attempt-599a7dd7-2c21-457f-874d-36018d5fe23b`
- 실행 시각: 2026-12-15T01:37:04.464Z ~ 2026-12-15T01:37:07.669Z
- 명령과 인자: `["/Users/woojongho/.hermes/node/bin/node","scripts/verify-chat.ts","--theme-only"]`
- 명령 결과: 정상 종료, 종료 코드 0, 신호 없음
- 검증 시도 결과: 통과
- 실행기: 실제 자식 프로세스
- 관련 기준: `AC-9`
- 소스 HEAD: `4180acc69523eaf291e37b504ad0116200eef7e0`
- 검증 입력: `build.ts`, `docs/architecture`, `docs/specs`, `docs/specs/chat.md`, `package-lock.json`, `package.json`, `scripts`, `scripts/verify-chat.ts`, `source-policy.json`, `spikes/tauri/scripts`, `src`, `src/chat-composer.tsx`, `src/chat-message.tsx`, `src/chat-row-state.tsx`, `src/chat-status.ts`, `src/chat.css`, `src/command-card.tsx`, `src/command-preview.ts`, `src/native-chat.ts`, `src/native-session.ts`, `src/preload.ts`, `src/projection.ts`, `src/renderer.tsx`, `src/session-api.tsx`, `src/shared.ts`, `test`, `test/chat-state.test.ts`, `test/chat-status.test.ts`, `test/command-preview.test.ts`, `test/native-session.test.ts`, `tsconfig.json`, `tsconfig.tools.json`
- 소스 식별: `5045494bab9f27fff4d113e908a4e989f81840a00a4dc83b39744e8172c96862`
- 기준 정의 식별: `3992aff2bba00e3327c1af9e43a3a660eb0f6966c20d68f81e65591c4e1076ae`
- 검증 중 소스 유지: 확인
- 검증 중 실행 환경 유지: 확인
- 출력: stdout 3442바이트, stderr 0바이트. 비밀 노출을 피하도록 원문을 보관하지 않음.
- 한계: 선언한 입력과 기준만 검사한다. 명령 종료와 기준 연결의 적절성은 별도 검토하며 현재 적용 여부는 소스·기준·실행 환경을 다시 대조한다.

<a id="attempt-68076d43-739e-4fbb-8264-23d6419c4548"></a>
## 검증 시도 — 2026-12-15T01:37:12.624Z

- 시도 ID: `attempt-68076d43-739e-4fbb-8264-23d6419c4548`
- 실행 시각: 2026-12-15T01:37:08.411Z ~ 2026-12-15T01:37:12.624Z
- 명령과 인자: `["/Users/woojongho/.hermes/node/bin/node","scripts/verify-chat.ts","--steer-tabs-only"]`
- 명령 결과: 정상 종료, 종료 코드 0, 신호 없음
- 검증 시도 결과: 통과
- 실행기: 실제 자식 프로세스
- 관련 기준: `AC-14`
- 소스 HEAD: `4180acc69523eaf291e37b504ad0116200eef7e0`
- 검증 입력: `build.ts`, `docs/architecture`, `docs/specs`, `docs/specs/chat.md`, `package-lock.json`, `package.json`, `scripts`, `scripts/verify-chat.ts`, `source-policy.json`, `spikes/tauri/scripts`, `src`, `src/chat-composer.tsx`, `src/chat-message.tsx`, `src/chat-row-state.tsx`, `src/chat-status.ts`, `src/chat.css`, `src/command-card.tsx`, `src/command-preview.ts`, `src/native-chat.ts`, `src/native-session.ts`, `src/preload.ts`, `src/projection.ts`, `src/renderer.tsx`, `src/session-api.tsx`, `src/shared.ts`, `test`, `test/chat-state.test.ts`, `test/chat-status.test.ts`, `test/command-preview.test.ts`, `test/native-session.test.ts`, `tsconfig.json`, `tsconfig.tools.json`
- 소스 식별: `5045494bab9f27fff4d113e908a4e989f81840a00a4dc83b39744e8172c96862`
- 기준 정의 식별: `fb5a1ef63033b4f7a87c63ac7184ffae759d45088cbeca29279aad4b759a1b09`
- 검증 중 소스 유지: 확인
- 검증 중 실행 환경 유지: 확인
- 출력: stdout 63바이트, stderr 0바이트. 비밀 노출을 피하도록 원문을 보관하지 않음.
- 한계: 선언한 입력과 기준만 검사한다. 명령 종료와 기준 연결의 적절성은 별도 검토하며 현재 적용 여부는 소스·기준·실행 환경을 다시 대조한다.

<a id="attempt-0dda3843-cc3d-47f8-86f2-695b840d3e3c"></a>
## 검증 시도 — 2026-12-15T01:37:47.121Z

- 시도 ID: `attempt-0dda3843-cc3d-47f8-86f2-695b840d3e3c`
- 실행 시각: 2026-12-15T01:37:13.377Z ~ 2026-12-15T01:37:47.121Z
- 명령과 인자: `["/Users/woojongho/.hermes/node/bin/node","scripts/verify-chat.ts"]`
- 명령 결과: 정상 종료, 종료 코드 0, 신호 없음
- 검증 시도 결과: 통과
- 실행기: 실제 자식 프로세스
- 관련 기준: `AC-11`, `AC-12`, `AC-13`, `AC-6`, `AC-8`
- 소스 HEAD: `4180acc69523eaf291e37b504ad0116200eef7e0`
- 검증 입력: `build.ts`, `docs/architecture`, `docs/specs`, `docs/specs/chat.md`, `package-lock.json`, `package.json`, `scripts`, `scripts/verify-chat.ts`, `source-policy.json`, `spikes/tauri/scripts`, `src`, `src/chat-composer.tsx`, `src/chat-message.tsx`, `src/chat-row-state.tsx`, `src/chat-status.ts`, `src/chat.css`, `src/command-card.tsx`, `src/command-preview.ts`, `src/native-chat.ts`, `src/native-session.ts`, `src/preload.ts`, `src/projection.ts`, `src/renderer.tsx`, `src/session-api.tsx`, `src/shared.ts`, `test`, `test/chat-state.test.ts`, `test/chat-status.test.ts`, `test/command-preview.test.ts`, `test/native-session.test.ts`, `tsconfig.json`, `tsconfig.tools.json`
- 소스 식별: `5045494bab9f27fff4d113e908a4e989f81840a00a4dc83b39744e8172c96862`
- 기준 정의 식별: `753a01e809aac52b9e04e075faccc877a3227a9f7f5fd6a4c93dc4f600465d8a`
- 검증 중 소스 유지: 확인
- 검증 중 실행 환경 유지: 확인
- 출력: stdout 31335바이트, stderr 0바이트. 비밀 노출을 피하도록 원문을 보관하지 않음.
- 한계: 선언한 입력과 기준만 검사한다. 명령 종료와 기준 연결의 적절성은 별도 검토하며 현재 적용 여부는 소스·기준·실행 환경을 다시 대조한다.

## 결합 후보 독립 감사와 최신 위치 회귀

- 읽기 전용 Codex Terra 검토 `review-d83ecb64`는 화면을 실제로 받는 스크롤 처리기가 자동 위치 이벤트를 구분하지 않는 점과 기본 테마의 명세 충돌을 발견했다.
- 수정 전 실제 Electron에서 긴 첫 요청이 끝에 있는 동안 출력 영역을 늘리고 직전 위치의 스크롤 이벤트를 보내면, 다음 프레임에서 최신 위치를 따라가지 못했다. 새 회귀는 사용자 스크롤을 구분하는 처리기와 같은 위치의 지연 이벤트를 확인한다.
- Chat의 현행 기본 테마는 WWW Workbench다. 이 작업의 AC-9 원문은 WWW Mint를 기본안으로 정한다. 두 기준의 처리와 이 작업의 종료 판단은 사용자 결정을 기록한 뒤 진행한다.

<a id="attempt-0c12fd93-ef71-4bcb-840f-c5948e221036"></a>
## 검증 시도 — 2026-12-15T01:44:19.654Z

- 시도 ID: `attempt-0c12fd93-ef71-4bcb-840f-c5948e221036`
- 실행 시각: 2026-12-15T01:44:15.674Z ~ 2026-12-15T01:44:19.654Z
- 명령과 인자: `["/Users/woojongho/.hermes/node/bin/node","scripts/verify-chat.ts","--command-cards"]`
- 명령 결과: 정상 종료, 종료 코드 0, 신호 없음
- 검증 시도 결과: 통과
- 실행기: 실제 자식 프로세스
- 관련 기준: `AC-1`, `AC-2`, `AC-3`, `AC-4`
- 소스 HEAD: `d9499fa3ed5002d19db5666b3b54418604412df8`
- 검증 입력: `build.ts`, `docs/architecture`, `docs/specs`, `docs/specs/chat.md`, `package-lock.json`, `package.json`, `scripts`, `scripts/verify-chat.ts`, `source-policy.json`, `spikes/tauri/scripts`, `src`, `src/chat-composer.tsx`, `src/chat-message.tsx`, `src/chat-row-state.tsx`, `src/chat-status.ts`, `src/chat.css`, `src/command-card.tsx`, `src/command-preview.ts`, `src/native-chat.ts`, `src/native-session.ts`, `src/preload.ts`, `src/projection.ts`, `src/renderer.tsx`, `src/session-api.tsx`, `src/shared.ts`, `test`, `test/chat-state.test.ts`, `test/chat-status.test.ts`, `test/command-preview.test.ts`, `test/native-session.test.ts`, `tsconfig.json`, `tsconfig.tools.json`
- 소스 식별: `c8a1e99ee3e0258aa54efb921de744b86032a910fb5458ac4cfdf5c415c24edb`
- 기준 정의 식별: `2dd4b7cd23c0a4add18a61f2d5aceee36e004752e16fba436c2d5431d0c342c8`
- 검증 중 소스 유지: 확인
- 검증 중 실행 환경 유지: 확인
- 출력: stdout 21408바이트, stderr 0바이트. 비밀 노출을 피하도록 원문을 보관하지 않음.
- 한계: 선언한 입력과 기준만 검사한다. 명령 종료와 기준 연결의 적절성은 별도 검토하며 현재 적용 여부는 소스·기준·실행 환경을 다시 대조한다.

<a id="attempt-66e9d92b-d1a1-4c68-aa5b-a91a36c3d003"></a>
## 검증 시도 — 2026-12-15T01:44:27.598Z

- 시도 ID: `attempt-66e9d92b-d1a1-4c68-aa5b-a91a36c3d003`
- 실행 시각: 2026-12-15T01:44:20.490Z ~ 2026-12-15T01:44:27.598Z
- 명령과 인자: `["/Users/woojongho/.hermes/node/bin/node","scripts/verify-chat.ts","--performance-only"]`
- 명령 결과: 정상 종료, 종료 코드 0, 신호 없음
- 검증 시도 결과: 통과
- 실행기: 실제 자식 프로세스
- 관련 기준: `AC-5`
- 소스 HEAD: `d9499fa3ed5002d19db5666b3b54418604412df8`
- 검증 입력: `build.ts`, `docs/architecture`, `docs/specs`, `docs/specs/chat.md`, `package-lock.json`, `package.json`, `scripts`, `scripts/verify-chat.ts`, `source-policy.json`, `spikes/tauri/scripts`, `src`, `src/chat-composer.tsx`, `src/chat-message.tsx`, `src/chat-row-state.tsx`, `src/chat-status.ts`, `src/chat.css`, `src/command-card.tsx`, `src/command-preview.ts`, `src/native-chat.ts`, `src/native-session.ts`, `src/preload.ts`, `src/projection.ts`, `src/renderer.tsx`, `src/session-api.tsx`, `src/shared.ts`, `test`, `test/chat-state.test.ts`, `test/chat-status.test.ts`, `test/command-preview.test.ts`, `test/native-session.test.ts`, `tsconfig.json`, `tsconfig.tools.json`
- 소스 식별: `c8a1e99ee3e0258aa54efb921de744b86032a910fb5458ac4cfdf5c415c24edb`
- 기준 정의 식별: `850e7684c4fc248263db87a3efeb7ac8ba3003908d753e296b714449823afee2`
- 검증 중 소스 유지: 확인
- 검증 중 실행 환경 유지: 확인
- 출력: stdout 1583바이트, stderr 0바이트. 비밀 노출을 피하도록 원문을 보관하지 않음.
- 한계: 선언한 입력과 기준만 검사한다. 명령 종료와 기준 연결의 적절성은 별도 검토하며 현재 적용 여부는 소스·기준·실행 환경을 다시 대조한다.

<a id="attempt-ef1bc346-4247-4859-b985-baf5dd75f81b"></a>
## 검증 시도 — 2026-12-15T01:44:30.128Z

- 시도 ID: `attempt-ef1bc346-4247-4859-b985-baf5dd75f81b`
- 실행 시각: 2026-12-15T01:44:28.448Z ~ 2026-12-15T01:44:30.128Z
- 명령과 인자: `["/Users/woojongho/.hermes/node/bin/node","scripts/verify-chat.ts","--editing-layout-only"]`
- 명령 결과: 정상 종료, 종료 코드 0, 신호 없음
- 검증 시도 결과: 통과
- 실행기: 실제 자식 프로세스
- 관련 기준: `AC-10`, `AC-7`
- 소스 HEAD: `d9499fa3ed5002d19db5666b3b54418604412df8`
- 검증 입력: `build.ts`, `docs/architecture`, `docs/specs`, `docs/specs/chat.md`, `package-lock.json`, `package.json`, `scripts`, `scripts/verify-chat.ts`, `source-policy.json`, `spikes/tauri/scripts`, `src`, `src/chat-composer.tsx`, `src/chat-message.tsx`, `src/chat-row-state.tsx`, `src/chat-status.ts`, `src/chat.css`, `src/command-card.tsx`, `src/command-preview.ts`, `src/native-chat.ts`, `src/native-session.ts`, `src/preload.ts`, `src/projection.ts`, `src/renderer.tsx`, `src/session-api.tsx`, `src/shared.ts`, `test`, `test/chat-state.test.ts`, `test/chat-status.test.ts`, `test/command-preview.test.ts`, `test/native-session.test.ts`, `tsconfig.json`, `tsconfig.tools.json`
- 소스 식별: `c8a1e99ee3e0258aa54efb921de744b86032a910fb5458ac4cfdf5c415c24edb`
- 기준 정의 식별: `c0b3f9b26a9cd13e0840b524b9aab9519f2d16bd669c2423dcf207fdb79834fd`
- 검증 중 소스 유지: 확인
- 검증 중 실행 환경 유지: 확인
- 출력: stdout 1223바이트, stderr 0바이트. 비밀 노출을 피하도록 원문을 보관하지 않음.
- 한계: 선언한 입력과 기준만 검사한다. 명령 종료와 기준 연결의 적절성은 별도 검토하며 현재 적용 여부는 소스·기준·실행 환경을 다시 대조한다.

<a id="attempt-443a7403-7128-410a-998e-b7f6c9285b7b"></a>
## 검증 시도 — 2026-12-15T01:44:34.717Z

- 시도 ID: `attempt-443a7403-7128-410a-998e-b7f6c9285b7b`
- 실행 시각: 2026-12-15T01:44:31.163Z ~ 2026-12-15T01:44:34.717Z
- 명령과 인자: `["/Users/woojongho/.hermes/node/bin/node","scripts/verify-chat.ts","--theme-only"]`
- 명령 결과: 정상 종료, 종료 코드 0, 신호 없음
- 검증 시도 결과: 통과
- 실행기: 실제 자식 프로세스
- 관련 기준: `AC-9`
- 소스 HEAD: `d9499fa3ed5002d19db5666b3b54418604412df8`
- 검증 입력: `build.ts`, `docs/architecture`, `docs/specs`, `docs/specs/chat.md`, `package-lock.json`, `package.json`, `scripts`, `scripts/verify-chat.ts`, `source-policy.json`, `spikes/tauri/scripts`, `src`, `src/chat-composer.tsx`, `src/chat-message.tsx`, `src/chat-row-state.tsx`, `src/chat-status.ts`, `src/chat.css`, `src/command-card.tsx`, `src/command-preview.ts`, `src/native-chat.ts`, `src/native-session.ts`, `src/preload.ts`, `src/projection.ts`, `src/renderer.tsx`, `src/session-api.tsx`, `src/shared.ts`, `test`, `test/chat-state.test.ts`, `test/chat-status.test.ts`, `test/command-preview.test.ts`, `test/native-session.test.ts`, `tsconfig.json`, `tsconfig.tools.json`
- 소스 식별: `c8a1e99ee3e0258aa54efb921de744b86032a910fb5458ac4cfdf5c415c24edb`
- 기준 정의 식별: `3992aff2bba00e3327c1af9e43a3a660eb0f6966c20d68f81e65591c4e1076ae`
- 검증 중 소스 유지: 확인
- 검증 중 실행 환경 유지: 확인
- 출력: stdout 3442바이트, stderr 0바이트. 비밀 노출을 피하도록 원문을 보관하지 않음.
- 한계: 선언한 입력과 기준만 검사한다. 명령 종료와 기준 연결의 적절성은 별도 검토하며 현재 적용 여부는 소스·기준·실행 환경을 다시 대조한다.

<a id="attempt-78956a0d-4dff-4e1b-bed2-5f4932925315"></a>
## 검증 시도 — 2026-12-15T01:44:39.871Z

- 시도 ID: `attempt-78956a0d-4dff-4e1b-bed2-5f4932925315`
- 실행 시각: 2026-12-15T01:44:35.564Z ~ 2026-12-15T01:44:39.871Z
- 명령과 인자: `["/Users/woojongho/.hermes/node/bin/node","scripts/verify-chat.ts","--steer-tabs-only"]`
- 명령 결과: 정상 종료, 종료 코드 0, 신호 없음
- 검증 시도 결과: 통과
- 실행기: 실제 자식 프로세스
- 관련 기준: `AC-14`
- 소스 HEAD: `d9499fa3ed5002d19db5666b3b54418604412df8`
- 검증 입력: `build.ts`, `docs/architecture`, `docs/specs`, `docs/specs/chat.md`, `package-lock.json`, `package.json`, `scripts`, `scripts/verify-chat.ts`, `source-policy.json`, `spikes/tauri/scripts`, `src`, `src/chat-composer.tsx`, `src/chat-message.tsx`, `src/chat-row-state.tsx`, `src/chat-status.ts`, `src/chat.css`, `src/command-card.tsx`, `src/command-preview.ts`, `src/native-chat.ts`, `src/native-session.ts`, `src/preload.ts`, `src/projection.ts`, `src/renderer.tsx`, `src/session-api.tsx`, `src/shared.ts`, `test`, `test/chat-state.test.ts`, `test/chat-status.test.ts`, `test/command-preview.test.ts`, `test/native-session.test.ts`, `tsconfig.json`, `tsconfig.tools.json`
- 소스 식별: `c8a1e99ee3e0258aa54efb921de744b86032a910fb5458ac4cfdf5c415c24edb`
- 기준 정의 식별: `fb5a1ef63033b4f7a87c63ac7184ffae759d45088cbeca29279aad4b759a1b09`
- 검증 중 소스 유지: 확인
- 검증 중 실행 환경 유지: 확인
- 출력: stdout 63바이트, stderr 0바이트. 비밀 노출을 피하도록 원문을 보관하지 않음.
- 한계: 선언한 입력과 기준만 검사한다. 명령 종료와 기준 연결의 적절성은 별도 검토하며 현재 적용 여부는 소스·기준·실행 환경을 다시 대조한다.

<a id="attempt-44b20091-414c-45fd-93d7-bb4865cca74e"></a>
## 검증 시도 — 2026-12-15T01:45:14.908Z

- 시도 ID: `attempt-44b20091-414c-45fd-93d7-bb4865cca74e`
- 실행 시각: 2026-12-15T01:44:40.723Z ~ 2026-12-15T01:45:14.908Z
- 명령과 인자: `["/Users/woojongho/.hermes/node/bin/node","scripts/verify-chat.ts"]`
- 명령 결과: 정상 종료, 종료 코드 0, 신호 없음
- 검증 시도 결과: 증거 불충족
- 실행기: 실제 자식 프로세스
- 관련 기준: `AC-11`, `AC-12`, `AC-13`, `AC-6`, `AC-8`
- 소스 HEAD: `d9499fa3ed5002d19db5666b3b54418604412df8`
- 검증 입력: `build.ts`, `docs/architecture`, `docs/specs`, `docs/specs/chat.md`, `package-lock.json`, `package.json`, `scripts`, `scripts/verify-chat.ts`, `source-policy.json`, `spikes/tauri/scripts`, `src`, `src/chat-composer.tsx`, `src/chat-message.tsx`, `src/chat-row-state.tsx`, `src/chat-status.ts`, `src/chat.css`, `src/command-card.tsx`, `src/command-preview.ts`, `src/native-chat.ts`, `src/native-session.ts`, `src/preload.ts`, `src/projection.ts`, `src/renderer.tsx`, `src/session-api.tsx`, `src/shared.ts`, `test`, `test/chat-state.test.ts`, `test/chat-status.test.ts`, `test/command-preview.test.ts`, `test/native-session.test.ts`, `tsconfig.json`, `tsconfig.tools.json`
- 소스 식별: `c8a1e99ee3e0258aa54efb921de744b86032a910fb5458ac4cfdf5c415c24edb`
- 기준 정의 식별: `753a01e809aac52b9e04e075faccc877a3227a9f7f5fd6a4c93dc4f600465d8a`
- 검증 중 소스 유지: 변경 감지
- 검증 중 실행 환경 유지: 확인
- 출력: stdout 31513바이트, stderr 0바이트. 비밀 노출을 피하도록 원문을 보관하지 않음.
- 한계: 선언한 입력과 기준만 검사한다. 명령 종료와 기준 연결의 적절성은 별도 검토하며 현재 적용 여부는 소스·기준·실행 환경을 다시 대조한다.

## 2026-12-15 기본 테마 결정

- 사용자는 “아냐 Mint말고 그냥 기본값있잖아 www 그걸로 변경”이라고 답했다. AC-9의 기본값을 WWW Workbench로 명시했으며 과거 시도의 기준과 결과는 원장에 보존했다. 선택한 테마의 복원, 배경별 대비, 색과 문구·아이콘의 구분은 이어서 검증한다.

<a id="attempt-41d5117c-8473-4bcf-af0c-e662424f5ad8"></a>
## 검증 시도 — 2026-12-15T01:48:07.657Z

- 시도 ID: `attempt-41d5117c-8473-4bcf-af0c-e662424f5ad8`
- 실행 시각: 2026-12-15T01:48:03.417Z ~ 2026-12-15T01:48:07.657Z
- 명령과 인자: `["/Users/woojongho/.hermes/node/bin/node","scripts/verify-chat.ts","--command-cards"]`
- 명령 결과: 정상 종료, 종료 코드 0, 신호 없음
- 검증 시도 결과: 통과
- 실행기: 실제 자식 프로세스
- 관련 기준: `AC-1`, `AC-2`, `AC-3`, `AC-4`
- 소스 HEAD: `40bfe790e5d5718790a60fae549f04dc1d1ef41a`
- 검증 입력: `build.ts`, `docs/architecture`, `docs/specs`, `docs/specs/chat.md`, `package-lock.json`, `package.json`, `scripts`, `scripts/verify-chat.ts`, `source-policy.json`, `spikes/tauri/scripts`, `src`, `src/chat-composer.tsx`, `src/chat-message.tsx`, `src/chat-row-state.tsx`, `src/chat-status.ts`, `src/chat.css`, `src/command-card.tsx`, `src/command-preview.ts`, `src/native-chat.ts`, `src/native-session.ts`, `src/preload.ts`, `src/projection.ts`, `src/renderer.tsx`, `src/session-api.tsx`, `src/shared.ts`, `test`, `test/chat-state.test.ts`, `test/chat-status.test.ts`, `test/command-preview.test.ts`, `test/native-session.test.ts`, `tsconfig.json`, `tsconfig.tools.json`
- 소스 식별: `5c3176498e9049abd764435ecd8df4d47222e6356e518dfda41c09f4cd336642`
- 기준 정의 식별: `2dd4b7cd23c0a4add18a61f2d5aceee36e004752e16fba436c2d5431d0c342c8`
- 검증 중 소스 유지: 확인
- 검증 중 실행 환경 유지: 확인
- 출력: stdout 21408바이트, stderr 0바이트. 비밀 노출을 피하도록 원문을 보관하지 않음.
- 한계: 선언한 입력과 기준만 검사한다. 명령 종료와 기준 연결의 적절성은 별도 검토하며 현재 적용 여부는 소스·기준·실행 환경을 다시 대조한다.

<a id="attempt-9e383029-da88-4172-904c-d703c1c3efd2"></a>
## 검증 시도 — 2026-12-15T01:48:15.691Z

- 시도 ID: `attempt-9e383029-da88-4172-904c-d703c1c3efd2`
- 실행 시각: 2026-12-15T01:48:08.470Z ~ 2026-12-15T01:48:15.691Z
- 명령과 인자: `["/Users/woojongho/.hermes/node/bin/node","scripts/verify-chat.ts","--performance-only"]`
- 명령 결과: 정상 종료, 종료 코드 0, 신호 없음
- 검증 시도 결과: 통과
- 실행기: 실제 자식 프로세스
- 관련 기준: `AC-5`
- 소스 HEAD: `40bfe790e5d5718790a60fae549f04dc1d1ef41a`
- 검증 입력: `build.ts`, `docs/architecture`, `docs/specs`, `docs/specs/chat.md`, `package-lock.json`, `package.json`, `scripts`, `scripts/verify-chat.ts`, `source-policy.json`, `spikes/tauri/scripts`, `src`, `src/chat-composer.tsx`, `src/chat-message.tsx`, `src/chat-row-state.tsx`, `src/chat-status.ts`, `src/chat.css`, `src/command-card.tsx`, `src/command-preview.ts`, `src/native-chat.ts`, `src/native-session.ts`, `src/preload.ts`, `src/projection.ts`, `src/renderer.tsx`, `src/session-api.tsx`, `src/shared.ts`, `test`, `test/chat-state.test.ts`, `test/chat-status.test.ts`, `test/command-preview.test.ts`, `test/native-session.test.ts`, `tsconfig.json`, `tsconfig.tools.json`
- 소스 식별: `5c3176498e9049abd764435ecd8df4d47222e6356e518dfda41c09f4cd336642`
- 기준 정의 식별: `850e7684c4fc248263db87a3efeb7ac8ba3003908d753e296b714449823afee2`
- 검증 중 소스 유지: 확인
- 검증 중 실행 환경 유지: 확인
- 출력: stdout 1584바이트, stderr 0바이트. 비밀 노출을 피하도록 원문을 보관하지 않음.
- 한계: 선언한 입력과 기준만 검사한다. 명령 종료와 기준 연결의 적절성은 별도 검토하며 현재 적용 여부는 소스·기준·실행 환경을 다시 대조한다.

<a id="attempt-49ed8709-97ba-44dd-93b7-a005bd620ab8"></a>
## 검증 시도 — 2026-12-15T01:48:18.116Z

- 시도 ID: `attempt-49ed8709-97ba-44dd-93b7-a005bd620ab8`
- 실행 시각: 2026-12-15T01:48:16.503Z ~ 2026-12-15T01:48:18.116Z
- 명령과 인자: `["/Users/woojongho/.hermes/node/bin/node","scripts/verify-chat.ts","--editing-layout-only"]`
- 명령 결과: 정상 종료, 종료 코드 0, 신호 없음
- 검증 시도 결과: 통과
- 실행기: 실제 자식 프로세스
- 관련 기준: `AC-10`, `AC-7`
- 소스 HEAD: `40bfe790e5d5718790a60fae549f04dc1d1ef41a`
- 검증 입력: `build.ts`, `docs/architecture`, `docs/specs`, `docs/specs/chat.md`, `package-lock.json`, `package.json`, `scripts`, `scripts/verify-chat.ts`, `source-policy.json`, `spikes/tauri/scripts`, `src`, `src/chat-composer.tsx`, `src/chat-message.tsx`, `src/chat-row-state.tsx`, `src/chat-status.ts`, `src/chat.css`, `src/command-card.tsx`, `src/command-preview.ts`, `src/native-chat.ts`, `src/native-session.ts`, `src/preload.ts`, `src/projection.ts`, `src/renderer.tsx`, `src/session-api.tsx`, `src/shared.ts`, `test`, `test/chat-state.test.ts`, `test/chat-status.test.ts`, `test/command-preview.test.ts`, `test/native-session.test.ts`, `tsconfig.json`, `tsconfig.tools.json`
- 소스 식별: `5c3176498e9049abd764435ecd8df4d47222e6356e518dfda41c09f4cd336642`
- 기준 정의 식별: `c0b3f9b26a9cd13e0840b524b9aab9519f2d16bd669c2423dcf207fdb79834fd`
- 검증 중 소스 유지: 확인
- 검증 중 실행 환경 유지: 확인
- 출력: stdout 1223바이트, stderr 0바이트. 비밀 노출을 피하도록 원문을 보관하지 않음.
- 한계: 선언한 입력과 기준만 검사한다. 명령 종료와 기준 연결의 적절성은 별도 검토하며 현재 적용 여부는 소스·기준·실행 환경을 다시 대조한다.

<a id="attempt-81834202-d9fa-4ce1-b270-60d2e3529c96"></a>
## 검증 시도 — 2026-12-15T01:48:22.892Z

- 시도 ID: `attempt-81834202-d9fa-4ce1-b270-60d2e3529c96`
- 실행 시각: 2026-12-15T01:48:18.921Z ~ 2026-12-15T01:48:22.892Z
- 명령과 인자: `["/Users/woojongho/.hermes/node/bin/node","scripts/verify-chat.ts","--theme-only"]`
- 명령 결과: 정상 종료, 종료 코드 0, 신호 없음
- 검증 시도 결과: 통과
- 실행기: 실제 자식 프로세스
- 관련 기준: `AC-9`
- 소스 HEAD: `40bfe790e5d5718790a60fae549f04dc1d1ef41a`
- 검증 입력: `build.ts`, `docs/architecture`, `docs/specs`, `docs/specs/chat.md`, `package-lock.json`, `package.json`, `scripts`, `scripts/verify-chat.ts`, `source-policy.json`, `spikes/tauri/scripts`, `src`, `src/chat-composer.tsx`, `src/chat-message.tsx`, `src/chat-row-state.tsx`, `src/chat-status.ts`, `src/chat.css`, `src/command-card.tsx`, `src/command-preview.ts`, `src/native-chat.ts`, `src/native-session.ts`, `src/preload.ts`, `src/projection.ts`, `src/renderer.tsx`, `src/session-api.tsx`, `src/shared.ts`, `test`, `test/chat-state.test.ts`, `test/chat-status.test.ts`, `test/command-preview.test.ts`, `test/native-session.test.ts`, `tsconfig.json`, `tsconfig.tools.json`
- 소스 식별: `5c3176498e9049abd764435ecd8df4d47222e6356e518dfda41c09f4cd336642`
- 기준 정의 식별: `dade64565371a59b1383799e7c3313b1250ad0092675a28953e9f1aee30a12ed`
- 검증 중 소스 유지: 확인
- 검증 중 실행 환경 유지: 확인
- 출력: stdout 3442바이트, stderr 0바이트. 비밀 노출을 피하도록 원문을 보관하지 않음.
- 한계: 선언한 입력과 기준만 검사한다. 명령 종료와 기준 연결의 적절성은 별도 검토하며 현재 적용 여부는 소스·기준·실행 환경을 다시 대조한다.

<a id="attempt-c4619593-64fa-4e86-8945-33a6a728ecb7"></a>
## 검증 시도 — 2026-12-15T01:48:28.013Z

- 시도 ID: `attempt-c4619593-64fa-4e86-8945-33a6a728ecb7`
- 실행 시각: 2026-12-15T01:48:23.729Z ~ 2026-12-15T01:48:28.013Z
- 명령과 인자: `["/Users/woojongho/.hermes/node/bin/node","scripts/verify-chat.ts","--steer-tabs-only"]`
- 명령 결과: 정상 종료, 종료 코드 0, 신호 없음
- 검증 시도 결과: 통과
- 실행기: 실제 자식 프로세스
- 관련 기준: `AC-14`
- 소스 HEAD: `40bfe790e5d5718790a60fae549f04dc1d1ef41a`
- 검증 입력: `build.ts`, `docs/architecture`, `docs/specs`, `docs/specs/chat.md`, `package-lock.json`, `package.json`, `scripts`, `scripts/verify-chat.ts`, `source-policy.json`, `spikes/tauri/scripts`, `src`, `src/chat-composer.tsx`, `src/chat-message.tsx`, `src/chat-row-state.tsx`, `src/chat-status.ts`, `src/chat.css`, `src/command-card.tsx`, `src/command-preview.ts`, `src/native-chat.ts`, `src/native-session.ts`, `src/preload.ts`, `src/projection.ts`, `src/renderer.tsx`, `src/session-api.tsx`, `src/shared.ts`, `test`, `test/chat-state.test.ts`, `test/chat-status.test.ts`, `test/command-preview.test.ts`, `test/native-session.test.ts`, `tsconfig.json`, `tsconfig.tools.json`
- 소스 식별: `5c3176498e9049abd764435ecd8df4d47222e6356e518dfda41c09f4cd336642`
- 기준 정의 식별: `fb5a1ef63033b4f7a87c63ac7184ffae759d45088cbeca29279aad4b759a1b09`
- 검증 중 소스 유지: 확인
- 검증 중 실행 환경 유지: 확인
- 출력: stdout 63바이트, stderr 0바이트. 비밀 노출을 피하도록 원문을 보관하지 않음.
- 한계: 선언한 입력과 기준만 검사한다. 명령 종료와 기준 연결의 적절성은 별도 검토하며 현재 적용 여부는 소스·기준·실행 환경을 다시 대조한다.

<a id="attempt-28ca5a04-0997-4710-a69e-bbe184d9d6a8"></a>
## 검증 시도 — 2026-12-15T01:49:02.612Z

- 시도 ID: `attempt-28ca5a04-0997-4710-a69e-bbe184d9d6a8`
- 실행 시각: 2026-12-15T01:48:28.829Z ~ 2026-12-15T01:49:02.612Z
- 명령과 인자: `["/Users/woojongho/.hermes/node/bin/node","scripts/verify-chat.ts"]`
- 명령 결과: 정상 종료, 종료 코드 0, 신호 없음
- 검증 시도 결과: 통과
- 실행기: 실제 자식 프로세스
- 관련 기준: `AC-11`, `AC-12`, `AC-13`, `AC-6`, `AC-8`
- 소스 HEAD: `40bfe790e5d5718790a60fae549f04dc1d1ef41a`
- 검증 입력: `build.ts`, `docs/architecture`, `docs/specs`, `docs/specs/chat.md`, `package-lock.json`, `package.json`, `scripts`, `scripts/verify-chat.ts`, `source-policy.json`, `spikes/tauri/scripts`, `src`, `src/chat-composer.tsx`, `src/chat-message.tsx`, `src/chat-row-state.tsx`, `src/chat-status.ts`, `src/chat.css`, `src/command-card.tsx`, `src/command-preview.ts`, `src/native-chat.ts`, `src/native-session.ts`, `src/preload.ts`, `src/projection.ts`, `src/renderer.tsx`, `src/session-api.tsx`, `src/shared.ts`, `test`, `test/chat-state.test.ts`, `test/chat-status.test.ts`, `test/command-preview.test.ts`, `test/native-session.test.ts`, `tsconfig.json`, `tsconfig.tools.json`
- 소스 식별: `5c3176498e9049abd764435ecd8df4d47222e6356e518dfda41c09f4cd336642`
- 기준 정의 식별: `753a01e809aac52b9e04e075faccc877a3227a9f7f5fd6a4c93dc4f600465d8a`
- 검증 중 소스 유지: 확인
- 검증 중 실행 환경 유지: 확인
- 출력: stdout 31518바이트, stderr 0바이트. 비밀 노출을 피하도록 원문을 보관하지 않음.
- 한계: 선언한 입력과 기준만 검사한다. 명령 종료와 기준 연결의 적절성은 별도 검토하며 현재 적용 여부는 소스·기준·실행 환경을 다시 대조한다.

<a id="attempt-ba475b50-0dc4-457f-bab5-f5388ffa8705"></a>
## 검증 시도 — 2026-12-15T01:52:01.513Z

- 시도 ID: `attempt-ba475b50-0dc4-457f-bab5-f5388ffa8705`
- 실행 시각: 2026-12-15T01:51:57.726Z ~ 2026-12-15T01:52:01.513Z
- 명령과 인자: `["/Users/woojongho/.hermes/node/bin/node","scripts/verify-chat.ts","--command-cards"]`
- 명령 결과: 정상 종료, 종료 코드 0, 신호 없음
- 검증 시도 결과: 통과
- 실행기: 실제 자식 프로세스
- 관련 기준: `AC-1`, `AC-2`, `AC-3`, `AC-4`
- 소스 HEAD: `71af159a22338973e44265b9b9ff81d3f47e73a5`
- 검증 입력: `build.ts`, `docs/architecture`, `docs/specs`, `docs/specs/chat.md`, `package-lock.json`, `package.json`, `scripts`, `scripts/verify-chat.ts`, `source-policy.json`, `spikes/tauri/scripts`, `src`, `src/chat-composer.tsx`, `src/chat-message.tsx`, `src/chat-row-state.tsx`, `src/chat-status.ts`, `src/chat.css`, `src/command-card.tsx`, `src/command-preview.ts`, `src/native-chat.ts`, `src/native-session.ts`, `src/preload.ts`, `src/projection.ts`, `src/renderer.tsx`, `src/session-api.tsx`, `src/shared.ts`, `test`, `test/chat-state.test.ts`, `test/chat-status.test.ts`, `test/command-preview.test.ts`, `test/native-session.test.ts`, `tsconfig.json`, `tsconfig.tools.json`
- 소스 식별: `3cdb95e9ed65f1f0f2181d5c4f13d35eadc9df91a7385430cd8dacdb08cbf22e`
- 기준 정의 식별: `2dd4b7cd23c0a4add18a61f2d5aceee36e004752e16fba436c2d5431d0c342c8`
- 검증 중 소스 유지: 확인
- 검증 중 실행 환경 유지: 확인
- 출력: stdout 21484바이트, stderr 0바이트. 비밀 노출을 피하도록 원문을 보관하지 않음.
- 한계: 선언한 입력과 기준만 검사한다. 명령 종료와 기준 연결의 적절성은 별도 검토하며 현재 적용 여부는 소스·기준·실행 환경을 다시 대조한다.

<a id="attempt-6cca6de0-6a65-4c0c-8730-0df86cf5c1ae"></a>
## 검증 시도 — 2026-12-15T01:52:09.657Z

- 시도 ID: `attempt-6cca6de0-6a65-4c0c-8730-0df86cf5c1ae`
- 실행 시각: 2026-12-15T01:52:02.391Z ~ 2026-12-15T01:52:09.657Z
- 명령과 인자: `["/Users/woojongho/.hermes/node/bin/node","scripts/verify-chat.ts","--performance-only"]`
- 명령 결과: 정상 종료, 종료 코드 0, 신호 없음
- 검증 시도 결과: 통과
- 실행기: 실제 자식 프로세스
- 관련 기준: `AC-5`
- 소스 HEAD: `71af159a22338973e44265b9b9ff81d3f47e73a5`
- 검증 입력: `build.ts`, `docs/architecture`, `docs/specs`, `docs/specs/chat.md`, `package-lock.json`, `package.json`, `scripts`, `scripts/verify-chat.ts`, `source-policy.json`, `spikes/tauri/scripts`, `src`, `src/chat-composer.tsx`, `src/chat-message.tsx`, `src/chat-row-state.tsx`, `src/chat-status.ts`, `src/chat.css`, `src/command-card.tsx`, `src/command-preview.ts`, `src/native-chat.ts`, `src/native-session.ts`, `src/preload.ts`, `src/projection.ts`, `src/renderer.tsx`, `src/session-api.tsx`, `src/shared.ts`, `test`, `test/chat-state.test.ts`, `test/chat-status.test.ts`, `test/command-preview.test.ts`, `test/native-session.test.ts`, `tsconfig.json`, `tsconfig.tools.json`
- 소스 식별: `3cdb95e9ed65f1f0f2181d5c4f13d35eadc9df91a7385430cd8dacdb08cbf22e`
- 기준 정의 식별: `850e7684c4fc248263db87a3efeb7ac8ba3003908d753e296b714449823afee2`
- 검증 중 소스 유지: 확인
- 검증 중 실행 환경 유지: 확인
- 출력: stdout 1595바이트, stderr 0바이트. 비밀 노출을 피하도록 원문을 보관하지 않음.
- 한계: 선언한 입력과 기준만 검사한다. 명령 종료와 기준 연결의 적절성은 별도 검토하며 현재 적용 여부는 소스·기준·실행 환경을 다시 대조한다.

<a id="attempt-37810975-b08c-4a0d-ae2d-99bc6ebfb975"></a>
## 검증 시도 — 2026-12-15T01:52:12.187Z

- 시도 ID: `attempt-37810975-b08c-4a0d-ae2d-99bc6ebfb975`
- 실행 시각: 2026-12-15T01:52:10.592Z ~ 2026-12-15T01:52:12.187Z
- 명령과 인자: `["/Users/woojongho/.hermes/node/bin/node","scripts/verify-chat.ts","--editing-layout-only"]`
- 명령 결과: 정상 종료, 종료 코드 0, 신호 없음
- 검증 시도 결과: 통과
- 실행기: 실제 자식 프로세스
- 관련 기준: `AC-10`, `AC-7`
- 소스 HEAD: `71af159a22338973e44265b9b9ff81d3f47e73a5`
- 검증 입력: `build.ts`, `docs/architecture`, `docs/specs`, `docs/specs/chat.md`, `package-lock.json`, `package.json`, `scripts`, `scripts/verify-chat.ts`, `source-policy.json`, `spikes/tauri/scripts`, `src`, `src/chat-composer.tsx`, `src/chat-message.tsx`, `src/chat-row-state.tsx`, `src/chat-status.ts`, `src/chat.css`, `src/command-card.tsx`, `src/command-preview.ts`, `src/native-chat.ts`, `src/native-session.ts`, `src/preload.ts`, `src/projection.ts`, `src/renderer.tsx`, `src/session-api.tsx`, `src/shared.ts`, `test`, `test/chat-state.test.ts`, `test/chat-status.test.ts`, `test/command-preview.test.ts`, `test/native-session.test.ts`, `tsconfig.json`, `tsconfig.tools.json`
- 소스 식별: `3cdb95e9ed65f1f0f2181d5c4f13d35eadc9df91a7385430cd8dacdb08cbf22e`
- 기준 정의 식별: `c0b3f9b26a9cd13e0840b524b9aab9519f2d16bd669c2423dcf207fdb79834fd`
- 검증 중 소스 유지: 확인
- 검증 중 실행 환경 유지: 확인
- 출력: stdout 1223바이트, stderr 0바이트. 비밀 노출을 피하도록 원문을 보관하지 않음.
- 한계: 선언한 입력과 기준만 검사한다. 명령 종료와 기준 연결의 적절성은 별도 검토하며 현재 적용 여부는 소스·기준·실행 환경을 다시 대조한다.

<a id="attempt-b0daeb17-6975-4672-92fd-522531af7d41"></a>
## 검증 시도 — 2026-12-15T01:52:17.060Z

- 시도 ID: `attempt-b0daeb17-6975-4672-92fd-522531af7d41`
- 실행 시각: 2026-12-15T01:52:13.029Z ~ 2026-12-15T01:52:17.060Z
- 명령과 인자: `["/Users/woojongho/.hermes/node/bin/node","scripts/verify-chat.ts","--theme-only"]`
- 명령 결과: 정상 종료, 종료 코드 0, 신호 없음
- 검증 시도 결과: 통과
- 실행기: 실제 자식 프로세스
- 관련 기준: `AC-9`
- 소스 HEAD: `71af159a22338973e44265b9b9ff81d3f47e73a5`
- 검증 입력: `build.ts`, `docs/architecture`, `docs/specs`, `docs/specs/chat.md`, `package-lock.json`, `package.json`, `scripts`, `scripts/verify-chat.ts`, `source-policy.json`, `spikes/tauri/scripts`, `src`, `src/chat-composer.tsx`, `src/chat-message.tsx`, `src/chat-row-state.tsx`, `src/chat-status.ts`, `src/chat.css`, `src/command-card.tsx`, `src/command-preview.ts`, `src/native-chat.ts`, `src/native-session.ts`, `src/preload.ts`, `src/projection.ts`, `src/renderer.tsx`, `src/session-api.tsx`, `src/shared.ts`, `test`, `test/chat-state.test.ts`, `test/chat-status.test.ts`, `test/command-preview.test.ts`, `test/native-session.test.ts`, `tsconfig.json`, `tsconfig.tools.json`
- 소스 식별: `3cdb95e9ed65f1f0f2181d5c4f13d35eadc9df91a7385430cd8dacdb08cbf22e`
- 기준 정의 식별: `dade64565371a59b1383799e7c3313b1250ad0092675a28953e9f1aee30a12ed`
- 검증 중 소스 유지: 확인
- 검증 중 실행 환경 유지: 확인
- 출력: stdout 3442바이트, stderr 0바이트. 비밀 노출을 피하도록 원문을 보관하지 않음.
- 한계: 선언한 입력과 기준만 검사한다. 명령 종료와 기준 연결의 적절성은 별도 검토하며 현재 적용 여부는 소스·기준·실행 환경을 다시 대조한다.

<a id="attempt-a7781731-a8f1-4398-8c0f-3e3a4346cdc2"></a>
## 검증 시도 — 2026-12-15T01:52:22.244Z

- 시도 ID: `attempt-a7781731-a8f1-4398-8c0f-3e3a4346cdc2`
- 실행 시각: 2026-12-15T01:52:17.920Z ~ 2026-12-15T01:52:22.244Z
- 명령과 인자: `["/Users/woojongho/.hermes/node/bin/node","scripts/verify-chat.ts","--steer-tabs-only"]`
- 명령 결과: 정상 종료, 종료 코드 0, 신호 없음
- 검증 시도 결과: 통과
- 실행기: 실제 자식 프로세스
- 관련 기준: `AC-14`
- 소스 HEAD: `71af159a22338973e44265b9b9ff81d3f47e73a5`
- 검증 입력: `build.ts`, `docs/architecture`, `docs/specs`, `docs/specs/chat.md`, `package-lock.json`, `package.json`, `scripts`, `scripts/verify-chat.ts`, `source-policy.json`, `spikes/tauri/scripts`, `src`, `src/chat-composer.tsx`, `src/chat-message.tsx`, `src/chat-row-state.tsx`, `src/chat-status.ts`, `src/chat.css`, `src/command-card.tsx`, `src/command-preview.ts`, `src/native-chat.ts`, `src/native-session.ts`, `src/preload.ts`, `src/projection.ts`, `src/renderer.tsx`, `src/session-api.tsx`, `src/shared.ts`, `test`, `test/chat-state.test.ts`, `test/chat-status.test.ts`, `test/command-preview.test.ts`, `test/native-session.test.ts`, `tsconfig.json`, `tsconfig.tools.json`
- 소스 식별: `3cdb95e9ed65f1f0f2181d5c4f13d35eadc9df91a7385430cd8dacdb08cbf22e`
- 기준 정의 식별: `fb5a1ef63033b4f7a87c63ac7184ffae759d45088cbeca29279aad4b759a1b09`
- 검증 중 소스 유지: 확인
- 검증 중 실행 환경 유지: 확인
- 출력: stdout 63바이트, stderr 0바이트. 비밀 노출을 피하도록 원문을 보관하지 않음.
- 한계: 선언한 입력과 기준만 검사한다. 명령 종료와 기준 연결의 적절성은 별도 검토하며 현재 적용 여부는 소스·기준·실행 환경을 다시 대조한다.

<a id="attempt-2e63e7f5-fb7d-48a9-b472-9cc4ee2b3f97"></a>
## 검증 시도 — 2026-12-15T01:52:56.953Z

- 시도 ID: `attempt-2e63e7f5-fb7d-48a9-b472-9cc4ee2b3f97`
- 실행 시각: 2026-12-15T01:52:23.108Z ~ 2026-12-15T01:52:56.953Z
- 명령과 인자: `["/Users/woojongho/.hermes/node/bin/node","scripts/verify-chat.ts"]`
- 명령 결과: 정상 종료, 종료 코드 0, 신호 없음
- 검증 시도 결과: 통과
- 실행기: 실제 자식 프로세스
- 관련 기준: `AC-11`, `AC-12`, `AC-13`, `AC-6`, `AC-8`
- 소스 HEAD: `71af159a22338973e44265b9b9ff81d3f47e73a5`
- 검증 입력: `build.ts`, `docs/architecture`, `docs/specs`, `docs/specs/chat.md`, `package-lock.json`, `package.json`, `scripts`, `scripts/verify-chat.ts`, `source-policy.json`, `spikes/tauri/scripts`, `src`, `src/chat-composer.tsx`, `src/chat-message.tsx`, `src/chat-row-state.tsx`, `src/chat-status.ts`, `src/chat.css`, `src/command-card.tsx`, `src/command-preview.ts`, `src/native-chat.ts`, `src/native-session.ts`, `src/preload.ts`, `src/projection.ts`, `src/renderer.tsx`, `src/session-api.tsx`, `src/shared.ts`, `test`, `test/chat-state.test.ts`, `test/chat-status.test.ts`, `test/command-preview.test.ts`, `test/native-session.test.ts`, `tsconfig.json`, `tsconfig.tools.json`
- 소스 식별: `3cdb95e9ed65f1f0f2181d5c4f13d35eadc9df91a7385430cd8dacdb08cbf22e`
- 기준 정의 식별: `753a01e809aac52b9e04e075faccc877a3227a9f7f5fd6a4c93dc4f600465d8a`
- 검증 중 소스 유지: 확인
- 검증 중 실행 환경 유지: 확인
- 출력: stdout 31594바이트, stderr 0바이트. 비밀 노출을 피하도록 원문을 보관하지 않음.
- 한계: 선언한 입력과 기준만 검사한다. 명령 종료와 기준 연결의 적절성은 별도 검토하며 현재 적용 여부는 소스·기준·실행 환경을 다시 대조한다.

## 결합 후보의 단축키 표기와 Electron 관찰

- 두 번째 독립 검토 `review-348e22bf`에서 AC-2의 `^T`가 카드의 도움말과 접근성 속성에만 남은 점을 확인했다. 회귀를 먼저 실행해 기존 앱에서 화면 표기 조건이 실패함을 확인했다.
- 같은 펼침 버튼에 보이는 `^T`를 복원했다. 실제 Electron에서 표기 영역의 크기, `Control+T` 접근성 속성, 표기를 클릭한 실패 카드의 원문, 두 카드 각각의 키보드 펼침·접힘을 확인했다. 집중 관찰 81개와 전체 관찰 262개가 통과했다.
- 같은 결합의 긴 첫 요청에서 이전 스크롤 이벤트보다 출력 높이가 48px 이상 늘어나는 순서를 재현했다. 변경 전에는 끝 위치를 잃었고 변경 뒤에는 접수 카드와 실제 이력이 바뀐 뒤에도 끝 위치를 유지했다.
- Workbench는 새 프로필에서 기본이며 선택한 테마를 재시작 뒤 복원한다. 세 테마의 실제 렌더링 대비와 상태 표시를 확인했다.
- 마지막 실제 Electron 전체 관찰 원문은 `.www/evidence/chat-ui-HHCFe5/summary.json`에 보관했다. SHA-256은 `5e0a239d88e21abac34a8f104af5ef8c9b1632daeca18a7b2fe55b495ee38135`다. 원문은 합성 Native를 사용한 GUI 검사다.

- 위 수용 기준과 별도로 읽기 전용 Terra 검토 `review-d23c9549`는 실패 카드의 자동 펼침 및 숨긴 내용 없는 카드의 제어 요구가 현재 GJC 카드 규칙과 다름을 발견했다. 제품은 현재 GJC 카드 규칙을 사용한다. 승인된 카드 정책과 현행 근거를 확인할 때까지 작업을 종료하지 않는다.

## 2026-12-15 카드 펼침 규칙 결정

- 사용자는 “현재 GJC 방식 유지, 모든 카드는 접혀 시작하고 상세에 접근”을 선택했다. 최초 제안의 실패 자동 펼침과 짧은 카드 조작 숨김 대신, 업무에 필요한 경로·보관 원문·복사 접근을 모든 카드에서 제공하는 현재 계약을 명세의 해당 항목에 반영했다.
- 실제 Electron에서 실패 카드도 접혀 시작하고 짧은 실패 카드의 보관 원문을 `^T`가 표시된 버튼으로 열 수 있음을 확인했다. 긴 카드의 시각행, 수동 접힘 보존, Control+T 대상 격리 검사도 함께 통과했다. 제품 소스와 검증 명령에 변동이 없어 기존 14개 공식 결과의 현재 적용성을 다시 대조한다.

<a id="attempt-a3035cd2-dd3f-4798-91ec-c5235212ec46"></a>
## 검증 시도 — 2026-12-15T02:02:19.393Z

- 시도 ID: `attempt-a3035cd2-dd3f-4798-91ec-c5235212ec46`
- 실행 시각: 2026-12-15T02:02:15.160Z ~ 2026-12-15T02:02:19.393Z
- 명령과 인자: `["/Users/woojongho/.hermes/node/bin/node","scripts/verify-chat.ts","--command-cards"]`
- 명령 결과: 정상 종료, 종료 코드 0, 신호 없음
- 검증 시도 결과: 통과
- 실행기: 실제 자식 프로세스
- 관련 기준: `AC-1`, `AC-2`, `AC-3`, `AC-4`
- 소스 HEAD: `783d2bf17f0e9739c2002b5759679498b9abef22`
- 검증 입력: `build.ts`, `docs/architecture`, `docs/specs`, `docs/specs/chat.md`, `package-lock.json`, `package.json`, `scripts`, `scripts/verify-chat.ts`, `source-policy.json`, `spikes/tauri/scripts`, `src`, `src/chat-composer.tsx`, `src/chat-message.tsx`, `src/chat-row-state.tsx`, `src/chat-status.ts`, `src/chat.css`, `src/command-card.tsx`, `src/command-preview.ts`, `src/native-chat.ts`, `src/native-session.ts`, `src/preload.ts`, `src/projection.ts`, `src/renderer.tsx`, `src/session-api.tsx`, `src/shared.ts`, `test`, `test/chat-state.test.ts`, `test/chat-status.test.ts`, `test/command-preview.test.ts`, `test/native-session.test.ts`, `tsconfig.json`, `tsconfig.tools.json`
- 소스 식별: `d72cee9de447096a95211d17426fbdb7771e70683886d8c813f676399efa6cb2`
- 기준 정의 식별: `2dd4b7cd23c0a4add18a61f2d5aceee36e004752e16fba436c2d5431d0c342c8`
- 검증 중 소스 유지: 확인
- 검증 중 실행 환경 유지: 확인
- 출력: stdout 21477바이트, stderr 0바이트. 비밀 노출을 피하도록 원문을 보관하지 않음.
- 한계: 선언한 입력과 기준만 검사한다. 명령 종료와 기준 연결의 적절성은 별도 검토하며 현재 적용 여부는 소스·기준·실행 환경을 다시 대조한다.

<a id="attempt-7d689a30-486c-44e2-affb-feb108eded2b"></a>
## 검증 시도 — 2026-12-15T02:02:27.462Z

- 시도 ID: `attempt-7d689a30-486c-44e2-affb-feb108eded2b`
- 실행 시각: 2026-12-15T02:02:20.277Z ~ 2026-12-15T02:02:27.462Z
- 명령과 인자: `["/Users/woojongho/.hermes/node/bin/node","scripts/verify-chat.ts","--performance-only"]`
- 명령 결과: 정상 종료, 종료 코드 0, 신호 없음
- 검증 시도 결과: 통과
- 실행기: 실제 자식 프로세스
- 관련 기준: `AC-5`
- 소스 HEAD: `783d2bf17f0e9739c2002b5759679498b9abef22`
- 검증 입력: `build.ts`, `docs/architecture`, `docs/specs`, `docs/specs/chat.md`, `package-lock.json`, `package.json`, `scripts`, `scripts/verify-chat.ts`, `source-policy.json`, `spikes/tauri/scripts`, `src`, `src/chat-composer.tsx`, `src/chat-message.tsx`, `src/chat-row-state.tsx`, `src/chat-status.ts`, `src/chat.css`, `src/command-card.tsx`, `src/command-preview.ts`, `src/native-chat.ts`, `src/native-session.ts`, `src/preload.ts`, `src/projection.ts`, `src/renderer.tsx`, `src/session-api.tsx`, `src/shared.ts`, `test`, `test/chat-state.test.ts`, `test/chat-status.test.ts`, `test/command-preview.test.ts`, `test/native-session.test.ts`, `tsconfig.json`, `tsconfig.tools.json`
- 소스 식별: `d72cee9de447096a95211d17426fbdb7771e70683886d8c813f676399efa6cb2`
- 기준 정의 식별: `850e7684c4fc248263db87a3efeb7ac8ba3003908d753e296b714449823afee2`
- 검증 중 소스 유지: 확인
- 검증 중 실행 환경 유지: 확인
- 출력: stdout 1583바이트, stderr 0바이트. 비밀 노출을 피하도록 원문을 보관하지 않음.
- 한계: 선언한 입력과 기준만 검사한다. 명령 종료와 기준 연결의 적절성은 별도 검토하며 현재 적용 여부는 소스·기준·실행 환경을 다시 대조한다.

<a id="attempt-3553ba40-fe4a-49c6-91c9-4b3003747f45"></a>
## 검증 시도 — 2026-12-15T02:02:29.948Z

- 시도 ID: `attempt-3553ba40-fe4a-49c6-91c9-4b3003747f45`
- 실행 시각: 2026-12-15T02:02:28.341Z ~ 2026-12-15T02:02:29.948Z
- 명령과 인자: `["/Users/woojongho/.hermes/node/bin/node","scripts/verify-chat.ts","--editing-layout-only"]`
- 명령 결과: 정상 종료, 종료 코드 0, 신호 없음
- 검증 시도 결과: 통과
- 실행기: 실제 자식 프로세스
- 관련 기준: `AC-10`, `AC-7`
- 소스 HEAD: `783d2bf17f0e9739c2002b5759679498b9abef22`
- 검증 입력: `build.ts`, `docs/architecture`, `docs/specs`, `docs/specs/chat.md`, `package-lock.json`, `package.json`, `scripts`, `scripts/verify-chat.ts`, `source-policy.json`, `spikes/tauri/scripts`, `src`, `src/chat-composer.tsx`, `src/chat-message.tsx`, `src/chat-row-state.tsx`, `src/chat-status.ts`, `src/chat.css`, `src/command-card.tsx`, `src/command-preview.ts`, `src/native-chat.ts`, `src/native-session.ts`, `src/preload.ts`, `src/projection.ts`, `src/renderer.tsx`, `src/session-api.tsx`, `src/shared.ts`, `test`, `test/chat-state.test.ts`, `test/chat-status.test.ts`, `test/command-preview.test.ts`, `test/native-session.test.ts`, `tsconfig.json`, `tsconfig.tools.json`
- 소스 식별: `d72cee9de447096a95211d17426fbdb7771e70683886d8c813f676399efa6cb2`
- 기준 정의 식별: `c0b3f9b26a9cd13e0840b524b9aab9519f2d16bd669c2423dcf207fdb79834fd`
- 검증 중 소스 유지: 확인
- 검증 중 실행 환경 유지: 확인
- 출력: stdout 1223바이트, stderr 0바이트. 비밀 노출을 피하도록 원문을 보관하지 않음.
- 한계: 선언한 입력과 기준만 검사한다. 명령 종료와 기준 연결의 적절성은 별도 검토하며 현재 적용 여부는 소스·기준·실행 환경을 다시 대조한다.

<a id="attempt-7cdb1182-e410-4b9e-ba8b-c077e3c67829"></a>
## 검증 시도 — 2026-12-15T02:02:34.873Z

- 시도 ID: `attempt-7cdb1182-e410-4b9e-ba8b-c077e3c67829`
- 실행 시각: 2026-12-15T02:02:30.831Z ~ 2026-12-15T02:02:34.873Z
- 명령과 인자: `["/Users/woojongho/.hermes/node/bin/node","scripts/verify-chat.ts","--theme-only"]`
- 명령 결과: 정상 종료, 종료 코드 0, 신호 없음
- 검증 시도 결과: 통과
- 실행기: 실제 자식 프로세스
- 관련 기준: `AC-9`
- 소스 HEAD: `783d2bf17f0e9739c2002b5759679498b9abef22`
- 검증 입력: `build.ts`, `docs/architecture`, `docs/specs`, `docs/specs/chat.md`, `package-lock.json`, `package.json`, `scripts`, `scripts/verify-chat.ts`, `source-policy.json`, `spikes/tauri/scripts`, `src`, `src/chat-composer.tsx`, `src/chat-message.tsx`, `src/chat-row-state.tsx`, `src/chat-status.ts`, `src/chat.css`, `src/command-card.tsx`, `src/command-preview.ts`, `src/native-chat.ts`, `src/native-session.ts`, `src/preload.ts`, `src/projection.ts`, `src/renderer.tsx`, `src/session-api.tsx`, `src/shared.ts`, `test`, `test/chat-state.test.ts`, `test/chat-status.test.ts`, `test/command-preview.test.ts`, `test/native-session.test.ts`, `tsconfig.json`, `tsconfig.tools.json`
- 소스 식별: `d72cee9de447096a95211d17426fbdb7771e70683886d8c813f676399efa6cb2`
- 기준 정의 식별: `dade64565371a59b1383799e7c3313b1250ad0092675a28953e9f1aee30a12ed`
- 검증 중 소스 유지: 확인
- 검증 중 실행 환경 유지: 확인
- 출력: stdout 3442바이트, stderr 0바이트. 비밀 노출을 피하도록 원문을 보관하지 않음.
- 한계: 선언한 입력과 기준만 검사한다. 명령 종료와 기준 연결의 적절성은 별도 검토하며 현재 적용 여부는 소스·기준·실행 환경을 다시 대조한다.

<a id="attempt-38326df0-fd0e-4899-8073-362eba251be9"></a>
## 검증 시도 — 2026-12-15T02:02:40.009Z

- 시도 ID: `attempt-38326df0-fd0e-4899-8073-362eba251be9`
- 실행 시각: 2026-12-15T02:02:35.773Z ~ 2026-12-15T02:02:40.009Z
- 명령과 인자: `["/Users/woojongho/.hermes/node/bin/node","scripts/verify-chat.ts","--steer-tabs-only"]`
- 명령 결과: 정상 종료, 종료 코드 0, 신호 없음
- 검증 시도 결과: 통과
- 실행기: 실제 자식 프로세스
- 관련 기준: `AC-14`
- 소스 HEAD: `783d2bf17f0e9739c2002b5759679498b9abef22`
- 검증 입력: `build.ts`, `docs/architecture`, `docs/specs`, `docs/specs/chat.md`, `package-lock.json`, `package.json`, `scripts`, `scripts/verify-chat.ts`, `source-policy.json`, `spikes/tauri/scripts`, `src`, `src/chat-composer.tsx`, `src/chat-message.tsx`, `src/chat-row-state.tsx`, `src/chat-status.ts`, `src/chat.css`, `src/command-card.tsx`, `src/command-preview.ts`, `src/native-chat.ts`, `src/native-session.ts`, `src/preload.ts`, `src/projection.ts`, `src/renderer.tsx`, `src/session-api.tsx`, `src/shared.ts`, `test`, `test/chat-state.test.ts`, `test/chat-status.test.ts`, `test/command-preview.test.ts`, `test/native-session.test.ts`, `tsconfig.json`, `tsconfig.tools.json`
- 소스 식별: `d72cee9de447096a95211d17426fbdb7771e70683886d8c813f676399efa6cb2`
- 기준 정의 식별: `fb5a1ef63033b4f7a87c63ac7184ffae759d45088cbeca29279aad4b759a1b09`
- 검증 중 소스 유지: 확인
- 검증 중 실행 환경 유지: 확인
- 출력: stdout 63바이트, stderr 0바이트. 비밀 노출을 피하도록 원문을 보관하지 않음.
- 한계: 선언한 입력과 기준만 검사한다. 명령 종료와 기준 연결의 적절성은 별도 검토하며 현재 적용 여부는 소스·기준·실행 환경을 다시 대조한다.

<a id="attempt-64122d0e-ff4d-489b-9fdc-fae573d662b0"></a>
## 검증 시도 — 2026-12-15T02:03:14.785Z

- 시도 ID: `attempt-64122d0e-ff4d-489b-9fdc-fae573d662b0`
- 실행 시각: 2026-12-15T02:02:40.892Z ~ 2026-12-15T02:03:14.785Z
- 명령과 인자: `["/Users/woojongho/.hermes/node/bin/node","scripts/verify-chat.ts"]`
- 명령 결과: 정상 종료, 종료 코드 0, 신호 없음
- 검증 시도 결과: 통과
- 실행기: 실제 자식 프로세스
- 관련 기준: `AC-11`, `AC-12`, `AC-13`, `AC-6`, `AC-8`
- 소스 HEAD: `783d2bf17f0e9739c2002b5759679498b9abef22`
- 검증 입력: `build.ts`, `docs/architecture`, `docs/specs`, `docs/specs/chat.md`, `package-lock.json`, `package.json`, `scripts`, `scripts/verify-chat.ts`, `source-policy.json`, `spikes/tauri/scripts`, `src`, `src/chat-composer.tsx`, `src/chat-message.tsx`, `src/chat-row-state.tsx`, `src/chat-status.ts`, `src/chat.css`, `src/command-card.tsx`, `src/command-preview.ts`, `src/native-chat.ts`, `src/native-session.ts`, `src/preload.ts`, `src/projection.ts`, `src/renderer.tsx`, `src/session-api.tsx`, `src/shared.ts`, `test`, `test/chat-state.test.ts`, `test/chat-status.test.ts`, `test/command-preview.test.ts`, `test/native-session.test.ts`, `tsconfig.json`, `tsconfig.tools.json`
- 소스 식별: `d72cee9de447096a95211d17426fbdb7771e70683886d8c813f676399efa6cb2`
- 기준 정의 식별: `753a01e809aac52b9e04e075faccc877a3227a9f7f5fd6a4c93dc4f600465d8a`
- 검증 중 소스 유지: 확인
- 검증 중 실행 환경 유지: 확인
- 출력: stdout 31830바이트, stderr 0바이트. 비밀 노출을 피하도록 원문을 보관하지 않음.
- 한계: 선언한 입력과 기준만 검사한다. 명령 종료와 기준 연결의 적절성은 별도 검토하며 현재 적용 여부는 소스·기준·실행 환경을 다시 대조한다.

## 결합 후보의 과거 문장 위치와 마지막 공식 검사

독립 검토 review-38659c96은 전역 스크롤 위치를 사건마다 이전 숫자로 덮는 문제를 찾았다. 최신을 따라가는 상태와 과거를 읽는 상태를 분리하고, 대화·화면을 복원할 때에만 저장 위치를 설정한다. 과거를 읽을 때는 실제 문장을 기준으로 브라우저가 위치를 유지한다.

실제 Electron에서 문장 앞의 답변 높이를 160px 늘렸다. 본문의 scrollTop이 150px 이상 보정됐고, 이어서 새 Native 응답이 끝난 뒤에도 같은 문장이 최초 화면 위치의 2px 이내에 있었다. 수정 전에는 새 사건 뒤 문장 위치 확인이 실패했다. 전체 확인 267개가 통과했다.

실행 원문 .www/evidence/chat-ui-vCBdHB/summary.json의 SHA-256은 a22e67dca35abe428129db46142f55ff3ba29ee5a364067b18925f9721755a1f이다.

아래 소스 식별은 공식 검증 명령의 입력이다. 독립 검토는 문서 영향 검토 입력을 추가하며 전체 식별은 1b20d0b67e3e2b009dfebbc3d4e7132602a39623ca81860a6700298e1f17bcb1이다. 원장은 14개 수용 기준을 현재 적용 가능으로 판정했다.

- AC-1, AC-2, AC-3, AC-4 · attempt-a3035cd2-dd3f-4798-91ec-c5235212ec46 · 소스 d72cee9de447096a95211d17426fbdb7771e70683886d8c813f676399efa6cb2
- AC-5 · attempt-7d689a30-486c-44e2-affb-feb108eded2b · 소스 d72cee9de447096a95211d17426fbdb7771e70683886d8c813f676399efa6cb2
- AC-10, AC-7 · attempt-3553ba40-fe4a-49c6-91c9-4b3003747f45 · 소스 d72cee9de447096a95211d17426fbdb7771e70683886d8c813f676399efa6cb2
- AC-9 · attempt-7cdb1182-e410-4b9e-ba8b-c077e3c67829 · 소스 d72cee9de447096a95211d17426fbdb7771e70683886d8c813f676399efa6cb2
- AC-14 · attempt-38326df0-fd0e-4899-8073-362eba251be9 · 소스 d72cee9de447096a95211d17426fbdb7771e70683886d8c813f676399efa6cb2
- AC-11, AC-12, AC-13, AC-6, AC-8 · attempt-64122d0e-ff4d-489b-9fdc-fae573d662b0 · 소스 d72cee9de447096a95211d17426fbdb7771e70683886d8c813f676399efa6cb2

<a id="attempt-a8f62201-0ffa-466f-a644-542a3af29da8"></a>
## 검증 시도 — 2026-12-15T02:06:27.567Z

- 시도 ID: `attempt-a8f62201-0ffa-466f-a644-542a3af29da8`
- 실행 시각: 2026-12-15T02:06:23.696Z ~ 2026-12-15T02:06:27.567Z
- 명령과 인자: `["/Users/woojongho/.hermes/node/bin/node","scripts/verify-chat.ts","--command-cards"]`
- 명령 결과: 정상 종료, 종료 코드 0, 신호 없음
- 검증 시도 결과: 통과
- 실행기: 실제 자식 프로세스
- 관련 기준: `AC-1`, `AC-2`, `AC-3`, `AC-4`
- 소스 HEAD: `e583a9efcd438aa95c87f3eed9535b543f6b7d49`
- 검증 입력: `build.ts`, `docs/architecture`, `docs/specs`, `docs/specs/chat.md`, `package-lock.json`, `package.json`, `scripts`, `scripts/verify-chat.ts`, `source-policy.json`, `spikes/tauri/scripts`, `src`, `src/chat-composer.tsx`, `src/chat-message.tsx`, `src/chat-row-state.tsx`, `src/chat-status.ts`, `src/chat.css`, `src/command-card.tsx`, `src/command-preview.ts`, `src/native-chat.ts`, `src/native-session.ts`, `src/preload.ts`, `src/projection.ts`, `src/renderer.tsx`, `src/session-api.tsx`, `src/shared.ts`, `test`, `test/chat-state.test.ts`, `test/chat-status.test.ts`, `test/command-preview.test.ts`, `test/native-session.test.ts`, `tsconfig.json`, `tsconfig.tools.json`
- 소스 식별: `d07a3a5158515906d2f7ae705af085486e1a290eb5aa68065504b29213c79b3e`
- 기준 정의 식별: `2dd4b7cd23c0a4add18a61f2d5aceee36e004752e16fba436c2d5431d0c342c8`
- 검증 중 소스 유지: 확인
- 검증 중 실행 환경 유지: 확인
- 출력: stdout 21477바이트, stderr 0바이트. 비밀 노출을 피하도록 원문을 보관하지 않음.
- 한계: 선언한 입력과 기준만 검사한다. 명령 종료와 기준 연결의 적절성은 별도 검토하며 현재 적용 여부는 소스·기준·실행 환경을 다시 대조한다.

<a id="attempt-e47c24f3-e1e6-4ca9-b2d8-fd2d5375c390"></a>
## 검증 시도 — 2026-12-15T02:06:36.066Z

- 시도 ID: `attempt-e47c24f3-e1e6-4ca9-b2d8-fd2d5375c390`
- 실행 시각: 2026-12-15T02:06:28.482Z ~ 2026-12-15T02:06:36.066Z
- 명령과 인자: `["/Users/woojongho/.hermes/node/bin/node","scripts/verify-chat.ts","--performance-only"]`
- 명령 결과: 정상 종료, 종료 코드 0, 신호 없음
- 검증 시도 결과: 통과
- 실행기: 실제 자식 프로세스
- 관련 기준: `AC-5`
- 소스 HEAD: `e583a9efcd438aa95c87f3eed9535b543f6b7d49`
- 검증 입력: `build.ts`, `docs/architecture`, `docs/specs`, `docs/specs/chat.md`, `package-lock.json`, `package.json`, `scripts`, `scripts/verify-chat.ts`, `source-policy.json`, `spikes/tauri/scripts`, `src`, `src/chat-composer.tsx`, `src/chat-message.tsx`, `src/chat-row-state.tsx`, `src/chat-status.ts`, `src/chat.css`, `src/command-card.tsx`, `src/command-preview.ts`, `src/native-chat.ts`, `src/native-session.ts`, `src/preload.ts`, `src/projection.ts`, `src/renderer.tsx`, `src/session-api.tsx`, `src/shared.ts`, `test`, `test/chat-state.test.ts`, `test/chat-status.test.ts`, `test/command-preview.test.ts`, `test/native-session.test.ts`, `tsconfig.json`, `tsconfig.tools.json`
- 소스 식별: `d07a3a5158515906d2f7ae705af085486e1a290eb5aa68065504b29213c79b3e`
- 기준 정의 식별: `850e7684c4fc248263db87a3efeb7ac8ba3003908d753e296b714449823afee2`
- 검증 중 소스 유지: 확인
- 검증 중 실행 환경 유지: 확인
- 출력: stdout 1598바이트, stderr 0바이트. 비밀 노출을 피하도록 원문을 보관하지 않음.
- 한계: 선언한 입력과 기준만 검사한다. 명령 종료와 기준 연결의 적절성은 별도 검토하며 현재 적용 여부는 소스·기준·실행 환경을 다시 대조한다.

<a id="attempt-6dec8347-c066-44f2-86d4-939d354b6850"></a>
## 검증 시도 — 2026-12-15T02:06:38.682Z

- 시도 ID: `attempt-6dec8347-c066-44f2-86d4-939d354b6850`
- 실행 시각: 2026-12-15T02:06:36.977Z ~ 2026-12-15T02:06:38.682Z
- 명령과 인자: `["/Users/woojongho/.hermes/node/bin/node","scripts/verify-chat.ts","--editing-layout-only"]`
- 명령 결과: 정상 종료, 종료 코드 0, 신호 없음
- 검증 시도 결과: 통과
- 실행기: 실제 자식 프로세스
- 관련 기준: `AC-10`, `AC-7`
- 소스 HEAD: `e583a9efcd438aa95c87f3eed9535b543f6b7d49`
- 검증 입력: `build.ts`, `docs/architecture`, `docs/specs`, `docs/specs/chat.md`, `package-lock.json`, `package.json`, `scripts`, `scripts/verify-chat.ts`, `source-policy.json`, `spikes/tauri/scripts`, `src`, `src/chat-composer.tsx`, `src/chat-message.tsx`, `src/chat-row-state.tsx`, `src/chat-status.ts`, `src/chat.css`, `src/command-card.tsx`, `src/command-preview.ts`, `src/native-chat.ts`, `src/native-session.ts`, `src/preload.ts`, `src/projection.ts`, `src/renderer.tsx`, `src/session-api.tsx`, `src/shared.ts`, `test`, `test/chat-state.test.ts`, `test/chat-status.test.ts`, `test/command-preview.test.ts`, `test/native-session.test.ts`, `tsconfig.json`, `tsconfig.tools.json`
- 소스 식별: `d07a3a5158515906d2f7ae705af085486e1a290eb5aa68065504b29213c79b3e`
- 기준 정의 식별: `c0b3f9b26a9cd13e0840b524b9aab9519f2d16bd669c2423dcf207fdb79834fd`
- 검증 중 소스 유지: 확인
- 검증 중 실행 환경 유지: 확인
- 출력: stdout 1223바이트, stderr 0바이트. 비밀 노출을 피하도록 원문을 보관하지 않음.
- 한계: 선언한 입력과 기준만 검사한다. 명령 종료와 기준 연결의 적절성은 별도 검토하며 현재 적용 여부는 소스·기준·실행 환경을 다시 대조한다.

<a id="attempt-19ed9517-a7e0-4770-b21b-462adc5fd46d"></a>
## 검증 시도 — 2026-12-15T02:06:44.267Z

- 시도 ID: `attempt-19ed9517-a7e0-4770-b21b-462adc5fd46d`
- 실행 시각: 2026-12-15T02:06:39.596Z ~ 2026-12-15T02:06:44.267Z
- 명령과 인자: `["/Users/woojongho/.hermes/node/bin/node","scripts/verify-chat.ts","--theme-only"]`
- 명령 결과: 정상 종료, 종료 코드 0, 신호 없음
- 검증 시도 결과: 통과
- 실행기: 실제 자식 프로세스
- 관련 기준: `AC-9`
- 소스 HEAD: `e583a9efcd438aa95c87f3eed9535b543f6b7d49`
- 검증 입력: `build.ts`, `docs/architecture`, `docs/specs`, `docs/specs/chat.md`, `package-lock.json`, `package.json`, `scripts`, `scripts/verify-chat.ts`, `source-policy.json`, `spikes/tauri/scripts`, `src`, `src/chat-composer.tsx`, `src/chat-message.tsx`, `src/chat-row-state.tsx`, `src/chat-status.ts`, `src/chat.css`, `src/command-card.tsx`, `src/command-preview.ts`, `src/native-chat.ts`, `src/native-session.ts`, `src/preload.ts`, `src/projection.ts`, `src/renderer.tsx`, `src/session-api.tsx`, `src/shared.ts`, `test`, `test/chat-state.test.ts`, `test/chat-status.test.ts`, `test/command-preview.test.ts`, `test/native-session.test.ts`, `tsconfig.json`, `tsconfig.tools.json`
- 소스 식별: `d07a3a5158515906d2f7ae705af085486e1a290eb5aa68065504b29213c79b3e`
- 기준 정의 식별: `dade64565371a59b1383799e7c3313b1250ad0092675a28953e9f1aee30a12ed`
- 검증 중 소스 유지: 확인
- 검증 중 실행 환경 유지: 확인
- 출력: stdout 3442바이트, stderr 0바이트. 비밀 노출을 피하도록 원문을 보관하지 않음.
- 한계: 선언한 입력과 기준만 검사한다. 명령 종료와 기준 연결의 적절성은 별도 검토하며 현재 적용 여부는 소스·기준·실행 환경을 다시 대조한다.

<a id="attempt-f3c39daa-fc23-4f80-8e96-cabd3d2f7e89"></a>
## 검증 시도 — 2026-12-15T02:06:49.472Z

- 시도 ID: `attempt-f3c39daa-fc23-4f80-8e96-cabd3d2f7e89`
- 실행 시각: 2026-12-15T02:06:45.198Z ~ 2026-12-15T02:06:49.472Z
- 명령과 인자: `["/Users/woojongho/.hermes/node/bin/node","scripts/verify-chat.ts","--steer-tabs-only"]`
- 명령 결과: 정상 종료, 종료 코드 0, 신호 없음
- 검증 시도 결과: 통과
- 실행기: 실제 자식 프로세스
- 관련 기준: `AC-14`
- 소스 HEAD: `e583a9efcd438aa95c87f3eed9535b543f6b7d49`
- 검증 입력: `build.ts`, `docs/architecture`, `docs/specs`, `docs/specs/chat.md`, `package-lock.json`, `package.json`, `scripts`, `scripts/verify-chat.ts`, `source-policy.json`, `spikes/tauri/scripts`, `src`, `src/chat-composer.tsx`, `src/chat-message.tsx`, `src/chat-row-state.tsx`, `src/chat-status.ts`, `src/chat.css`, `src/command-card.tsx`, `src/command-preview.ts`, `src/native-chat.ts`, `src/native-session.ts`, `src/preload.ts`, `src/projection.ts`, `src/renderer.tsx`, `src/session-api.tsx`, `src/shared.ts`, `test`, `test/chat-state.test.ts`, `test/chat-status.test.ts`, `test/command-preview.test.ts`, `test/native-session.test.ts`, `tsconfig.json`, `tsconfig.tools.json`
- 소스 식별: `d07a3a5158515906d2f7ae705af085486e1a290eb5aa68065504b29213c79b3e`
- 기준 정의 식별: `fb5a1ef63033b4f7a87c63ac7184ffae759d45088cbeca29279aad4b759a1b09`
- 검증 중 소스 유지: 확인
- 검증 중 실행 환경 유지: 확인
- 출력: stdout 63바이트, stderr 0바이트. 비밀 노출을 피하도록 원문을 보관하지 않음.
- 한계: 선언한 입력과 기준만 검사한다. 명령 종료와 기준 연결의 적절성은 별도 검토하며 현재 적용 여부는 소스·기준·실행 환경을 다시 대조한다.

<a id="attempt-f5d7bd8f-d340-4d90-85e9-3ae2442b54d2"></a>
## 검증 시도 — 2026-12-15T02:07:24.523Z

- 시도 ID: `attempt-f5d7bd8f-d340-4d90-85e9-3ae2442b54d2`
- 실행 시각: 2026-12-15T02:06:50.386Z ~ 2026-12-15T02:07:24.523Z
- 명령과 인자: `["/Users/woojongho/.hermes/node/bin/node","scripts/verify-chat.ts"]`
- 명령 결과: 정상 종료, 종료 코드 0, 신호 없음
- 검증 시도 결과: 통과
- 실행기: 실제 자식 프로세스
- 관련 기준: `AC-11`, `AC-12`, `AC-13`, `AC-6`, `AC-8`
- 소스 HEAD: `e583a9efcd438aa95c87f3eed9535b543f6b7d49`
- 검증 입력: `build.ts`, `docs/architecture`, `docs/specs`, `docs/specs/chat.md`, `package-lock.json`, `package.json`, `scripts`, `scripts/verify-chat.ts`, `source-policy.json`, `spikes/tauri/scripts`, `src`, `src/chat-composer.tsx`, `src/chat-message.tsx`, `src/chat-row-state.tsx`, `src/chat-status.ts`, `src/chat.css`, `src/command-card.tsx`, `src/command-preview.ts`, `src/native-chat.ts`, `src/native-session.ts`, `src/preload.ts`, `src/projection.ts`, `src/renderer.tsx`, `src/session-api.tsx`, `src/shared.ts`, `test`, `test/chat-state.test.ts`, `test/chat-status.test.ts`, `test/command-preview.test.ts`, `test/native-session.test.ts`, `tsconfig.json`, `tsconfig.tools.json`
- 소스 식별: `d07a3a5158515906d2f7ae705af085486e1a290eb5aa68065504b29213c79b3e`
- 기준 정의 식별: `753a01e809aac52b9e04e075faccc877a3227a9f7f5fd6a4c93dc4f600465d8a`
- 검증 중 소스 유지: 확인
- 검증 중 실행 환경 유지: 확인
- 출력: stdout 31836바이트, stderr 0바이트. 비밀 노출을 피하도록 원문을 보관하지 않음.
- 한계: 선언한 입력과 기준만 검사한다. 명령 종료와 기준 연결의 적절성은 별도 검토하며 현재 적용 여부는 소스·기준·실행 환경을 다시 대조한다.

## 명령 출력의 마지막 경계 검사

- 검토 review-243fc3a1의 두 반례를 집중 검사에서 재현했다. 완료 출력의 앞부분이 보관 범위 밖으로 사라진 경우 남은 조각에 검토 모양의 유효한 JSON이 있어도 정렬된 전체 JSON과 판정을 표시하지 않는다. 원문과 보관 경고는 그대로 읽을 수 있다.
- 원문이 완전하고 들여쓴 결과만 32,768 UTF-16 코드 단위를 넘으면 원문을 유지한다. 이 경우 검토 판정은 완전한 원문의 구조에서 읽고, 업무 완료 판정과 구분한다.
- 두 반례 모두 수정 전 실패했고 수정 뒤 명령 카드 집중 검사 13개, 구조·타입·소스·빌드를 통과했다. 마지막 Electron 범위와 14개 공식 기준을 다시 확인했다.
- 아래 명령들은 공식 검증 범위에 고정했다. 독립 검토는 문서 영향 입력까지 포함하며 소스 식별은 0d6010ba2425298af094f81e8b18351a3b7b24e3e3a855c6bd70c101a4072202이다.

- AC-1, AC-2, AC-3, AC-4 · attempt-a8f62201-0ffa-466f-a644-542a3af29da8 · 소스 d07a3a5158515906d2f7ae705af085486e1a290eb5aa68065504b29213c79b3e
- AC-5 · attempt-e47c24f3-e1e6-4ca9-b2d8-fd2d5375c390 · 소스 d07a3a5158515906d2f7ae705af085486e1a290eb5aa68065504b29213c79b3e
- AC-10, AC-7 · attempt-6dec8347-c066-44f2-86d4-939d354b6850 · 소스 d07a3a5158515906d2f7ae705af085486e1a290eb5aa68065504b29213c79b3e
- AC-9 · attempt-19ed9517-a7e0-4770-b21b-462adc5fd46d · 소스 d07a3a5158515906d2f7ae705af085486e1a290eb5aa68065504b29213c79b3e
- AC-14 · attempt-f3c39daa-fc23-4f80-8e96-cabd3d2f7e89 · 소스 d07a3a5158515906d2f7ae705af085486e1a290eb5aa68065504b29213c79b3e
- AC-11, AC-12, AC-13, AC-6, AC-8 · attempt-f5d7bd8f-d340-4d90-85e9-3ae2442b54d2 · 소스 d07a3a5158515906d2f7ae705af085486e1a290eb5aa68065504b29213c79b3e

<a id="attempt-d9595332-ce1d-4dd0-b0b9-00700b7042af"></a>
## 검증 시도 — 2026-12-15T02:10:59.752Z

- 시도 ID: `attempt-d9595332-ce1d-4dd0-b0b9-00700b7042af`
- 실행 시각: 2026-12-15T02:10:55.470Z ~ 2026-12-15T02:10:59.752Z
- 명령과 인자: `["/Users/woojongho/.hermes/node/bin/node","scripts/verify-chat.ts","--command-cards"]`
- 명령 결과: 정상 종료, 종료 코드 0, 신호 없음
- 검증 시도 결과: 증거 불충족
- 실행기: 실제 자식 프로세스
- 관련 기준: `AC-1`, `AC-2`, `AC-3`, `AC-4`
- 소스 HEAD: `e583a9efcd438aa95c87f3eed9535b543f6b7d49`
- 검증 입력: `build.ts`, `docs/architecture`, `docs/specs`, `docs/specs/chat.md`, `package-lock.json`, `package.json`, `scripts`, `scripts/verify-chat.ts`, `source-policy.json`, `spikes/tauri/scripts`, `src`, `src/chat-composer.tsx`, `src/chat-message.tsx`, `src/chat-row-state.tsx`, `src/chat-status.ts`, `src/chat.css`, `src/command-card.tsx`, `src/command-preview.ts`, `src/native-chat.ts`, `src/native-session.ts`, `src/preload.ts`, `src/projection.ts`, `src/renderer.tsx`, `src/session-api.tsx`, `src/shared.ts`, `test`, `test/chat-state.test.ts`, `test/chat-status.test.ts`, `test/command-preview.test.ts`, `test/native-session.test.ts`, `tsconfig.json`, `tsconfig.tools.json`
- 소스 식별: `0307ec0a464bd5e801062e5fc60679a5b311b5404661977f21a223ab0175de2a`
- 기준 정의 식별: `2dd4b7cd23c0a4add18a61f2d5aceee36e004752e16fba436c2d5431d0c342c8`
- 검증 중 소스 유지: 변경 감지
- 검증 중 실행 환경 유지: 확인
- 출력: stdout 21554바이트, stderr 0바이트. 비밀 노출을 피하도록 원문을 보관하지 않음.
- 한계: 선언한 입력과 기준만 검사한다. 명령 종료와 기준 연결의 적절성은 별도 검토하며 현재 적용 여부는 소스·기준·실행 환경을 다시 대조한다.

<a id="attempt-41a387b8-4082-470f-8146-631d69d51da3"></a>
## 검증 시도 — 2026-12-15T02:11:07.987Z

- 시도 ID: `attempt-41a387b8-4082-470f-8146-631d69d51da3`
- 실행 시각: 2026-12-15T02:11:00.754Z ~ 2026-12-15T02:11:07.987Z
- 명령과 인자: `["/Users/woojongho/.hermes/node/bin/node","scripts/verify-chat.ts","--performance-only"]`
- 명령 결과: 정상 종료, 종료 코드 0, 신호 없음
- 검증 시도 결과: 통과
- 실행기: 실제 자식 프로세스
- 관련 기준: `AC-5`
- 소스 HEAD: `e583a9efcd438aa95c87f3eed9535b543f6b7d49`
- 검증 입력: `build.ts`, `docs/architecture`, `docs/specs`, `docs/specs/chat.md`, `package-lock.json`, `package.json`, `scripts`, `scripts/verify-chat.ts`, `source-policy.json`, `spikes/tauri/scripts`, `src`, `src/chat-composer.tsx`, `src/chat-message.tsx`, `src/chat-row-state.tsx`, `src/chat-status.ts`, `src/chat.css`, `src/command-card.tsx`, `src/command-preview.ts`, `src/native-chat.ts`, `src/native-session.ts`, `src/preload.ts`, `src/projection.ts`, `src/renderer.tsx`, `src/session-api.tsx`, `src/shared.ts`, `test`, `test/chat-state.test.ts`, `test/chat-status.test.ts`, `test/command-preview.test.ts`, `test/native-session.test.ts`, `tsconfig.json`, `tsconfig.tools.json`
- 소스 식별: `a8af87deda378c1547e26895bde9d0adaf3e6049a26f5168a1c463f8ccb0a2dc`
- 기준 정의 식별: `850e7684c4fc248263db87a3efeb7ac8ba3003908d753e296b714449823afee2`
- 검증 중 소스 유지: 확인
- 검증 중 실행 환경 유지: 확인
- 출력: stdout 1566바이트, stderr 0바이트. 비밀 노출을 피하도록 원문을 보관하지 않음.
- 한계: 선언한 입력과 기준만 검사한다. 명령 종료와 기준 연결의 적절성은 별도 검토하며 현재 적용 여부는 소스·기준·실행 환경을 다시 대조한다.

<a id="attempt-f38157e5-abc2-4904-9052-0bf38588590c"></a>
## 검증 시도 — 2026-12-15T02:11:10.614Z

- 시도 ID: `attempt-f38157e5-abc2-4904-9052-0bf38588590c`
- 실행 시각: 2026-12-15T02:11:08.918Z ~ 2026-12-15T02:11:10.614Z
- 명령과 인자: `["/Users/woojongho/.hermes/node/bin/node","scripts/verify-chat.ts","--editing-layout-only"]`
- 명령 결과: 정상 종료, 종료 코드 0, 신호 없음
- 검증 시도 결과: 통과
- 실행기: 실제 자식 프로세스
- 관련 기준: `AC-10`, `AC-7`
- 소스 HEAD: `e583a9efcd438aa95c87f3eed9535b543f6b7d49`
- 검증 입력: `build.ts`, `docs/architecture`, `docs/specs`, `docs/specs/chat.md`, `package-lock.json`, `package.json`, `scripts`, `scripts/verify-chat.ts`, `source-policy.json`, `spikes/tauri/scripts`, `src`, `src/chat-composer.tsx`, `src/chat-message.tsx`, `src/chat-row-state.tsx`, `src/chat-status.ts`, `src/chat.css`, `src/command-card.tsx`, `src/command-preview.ts`, `src/native-chat.ts`, `src/native-session.ts`, `src/preload.ts`, `src/projection.ts`, `src/renderer.tsx`, `src/session-api.tsx`, `src/shared.ts`, `test`, `test/chat-state.test.ts`, `test/chat-status.test.ts`, `test/command-preview.test.ts`, `test/native-session.test.ts`, `tsconfig.json`, `tsconfig.tools.json`
- 소스 식별: `a8af87deda378c1547e26895bde9d0adaf3e6049a26f5168a1c463f8ccb0a2dc`
- 기준 정의 식별: `c0b3f9b26a9cd13e0840b524b9aab9519f2d16bd669c2423dcf207fdb79834fd`
- 검증 중 소스 유지: 확인
- 검증 중 실행 환경 유지: 확인
- 출력: stdout 1223바이트, stderr 0바이트. 비밀 노출을 피하도록 원문을 보관하지 않음.
- 한계: 선언한 입력과 기준만 검사한다. 명령 종료와 기준 연결의 적절성은 별도 검토하며 현재 적용 여부는 소스·기준·실행 환경을 다시 대조한다.

<a id="attempt-08c39f20-37bf-4c4e-9b9d-860533b45dcc"></a>
## 검증 시도 — 2026-12-15T02:11:15.750Z

- 시도 ID: `attempt-08c39f20-37bf-4c4e-9b9d-860533b45dcc`
- 실행 시각: 2026-12-15T02:11:11.559Z ~ 2026-12-15T02:11:15.750Z
- 명령과 인자: `["/Users/woojongho/.hermes/node/bin/node","scripts/verify-chat.ts","--theme-only"]`
- 명령 결과: 정상 종료, 종료 코드 0, 신호 없음
- 검증 시도 결과: 통과
- 실행기: 실제 자식 프로세스
- 관련 기준: `AC-9`
- 소스 HEAD: `e583a9efcd438aa95c87f3eed9535b543f6b7d49`
- 검증 입력: `build.ts`, `docs/architecture`, `docs/specs`, `docs/specs/chat.md`, `package-lock.json`, `package.json`, `scripts`, `scripts/verify-chat.ts`, `source-policy.json`, `spikes/tauri/scripts`, `src`, `src/chat-composer.tsx`, `src/chat-message.tsx`, `src/chat-row-state.tsx`, `src/chat-status.ts`, `src/chat.css`, `src/command-card.tsx`, `src/command-preview.ts`, `src/native-chat.ts`, `src/native-session.ts`, `src/preload.ts`, `src/projection.ts`, `src/renderer.tsx`, `src/session-api.tsx`, `src/shared.ts`, `test`, `test/chat-state.test.ts`, `test/chat-status.test.ts`, `test/command-preview.test.ts`, `test/native-session.test.ts`, `tsconfig.json`, `tsconfig.tools.json`
- 소스 식별: `a8af87deda378c1547e26895bde9d0adaf3e6049a26f5168a1c463f8ccb0a2dc`
- 기준 정의 식별: `dade64565371a59b1383799e7c3313b1250ad0092675a28953e9f1aee30a12ed`
- 검증 중 소스 유지: 확인
- 검증 중 실행 환경 유지: 확인
- 출력: stdout 3442바이트, stderr 0바이트. 비밀 노출을 피하도록 원문을 보관하지 않음.
- 한계: 선언한 입력과 기준만 검사한다. 명령 종료와 기준 연결의 적절성은 별도 검토하며 현재 적용 여부는 소스·기준·실행 환경을 다시 대조한다.

<a id="attempt-eb703b5c-e184-45a1-b73e-9288f9d9e95e"></a>
## 검증 시도 — 2026-12-15T02:11:21.059Z

- 시도 ID: `attempt-eb703b5c-e184-45a1-b73e-9288f9d9e95e`
- 실행 시각: 2026-12-15T02:11:16.782Z ~ 2026-12-15T02:11:21.059Z
- 명령과 인자: `["/Users/woojongho/.hermes/node/bin/node","scripts/verify-chat.ts","--steer-tabs-only"]`
- 명령 결과: 정상 종료, 종료 코드 0, 신호 없음
- 검증 시도 결과: 통과
- 실행기: 실제 자식 프로세스
- 관련 기준: `AC-14`
- 소스 HEAD: `e583a9efcd438aa95c87f3eed9535b543f6b7d49`
- 검증 입력: `build.ts`, `docs/architecture`, `docs/specs`, `docs/specs/chat.md`, `package-lock.json`, `package.json`, `scripts`, `scripts/verify-chat.ts`, `source-policy.json`, `spikes/tauri/scripts`, `src`, `src/chat-composer.tsx`, `src/chat-message.tsx`, `src/chat-row-state.tsx`, `src/chat-status.ts`, `src/chat.css`, `src/command-card.tsx`, `src/command-preview.ts`, `src/native-chat.ts`, `src/native-session.ts`, `src/preload.ts`, `src/projection.ts`, `src/renderer.tsx`, `src/session-api.tsx`, `src/shared.ts`, `test`, `test/chat-state.test.ts`, `test/chat-status.test.ts`, `test/command-preview.test.ts`, `test/native-session.test.ts`, `tsconfig.json`, `tsconfig.tools.json`
- 소스 식별: `a8af87deda378c1547e26895bde9d0adaf3e6049a26f5168a1c463f8ccb0a2dc`
- 기준 정의 식별: `fb5a1ef63033b4f7a87c63ac7184ffae759d45088cbeca29279aad4b759a1b09`
- 검증 중 소스 유지: 확인
- 검증 중 실행 환경 유지: 확인
- 출력: stdout 63바이트, stderr 0바이트. 비밀 노출을 피하도록 원문을 보관하지 않음.
- 한계: 선언한 입력과 기준만 검사한다. 명령 종료와 기준 연결의 적절성은 별도 검토하며 현재 적용 여부는 소스·기준·실행 환경을 다시 대조한다.

<a id="attempt-5afdf3e0-9d2a-46ca-975e-72844f5c4654"></a>
## 검증 시도 — 2026-12-15T02:11:53.282Z

- 시도 ID: `attempt-5afdf3e0-9d2a-46ca-975e-72844f5c4654`
- 실행 시각: 2026-12-15T02:11:49.358Z ~ 2026-12-15T02:11:53.282Z
- 명령과 인자: `["/Users/woojongho/.hermes/node/bin/node","scripts/verify-chat.ts","--command-cards"]`
- 명령 결과: 정상 종료, 종료 코드 0, 신호 없음
- 검증 시도 결과: 통과
- 실행기: 실제 자식 프로세스
- 관련 기준: `AC-1`, `AC-2`, `AC-3`, `AC-4`
- 소스 HEAD: `e6627822b32c07cb0dbb1ec5255205dadf2e3acf`
- 검증 입력: `build.ts`, `docs/architecture`, `docs/specs`, `docs/specs/chat.md`, `package-lock.json`, `package.json`, `scripts`, `scripts/verify-chat.ts`, `source-policy.json`, `spikes/tauri/scripts`, `src`, `src/chat-composer.tsx`, `src/chat-message.tsx`, `src/chat-row-state.tsx`, `src/chat-status.ts`, `src/chat.css`, `src/command-card.tsx`, `src/command-preview.ts`, `src/native-chat.ts`, `src/native-session.ts`, `src/preload.ts`, `src/projection.ts`, `src/renderer.tsx`, `src/session-api.tsx`, `src/shared.ts`, `test`, `test/chat-state.test.ts`, `test/chat-status.test.ts`, `test/command-preview.test.ts`, `test/native-session.test.ts`, `tsconfig.json`, `tsconfig.tools.json`
- 소스 식별: `b357521ba0c730fca6c3e401b93d44e0c0917e978af46a1ba2eb77861ec3ef64`
- 기준 정의 식별: `2dd4b7cd23c0a4add18a61f2d5aceee36e004752e16fba436c2d5431d0c342c8`
- 검증 중 소스 유지: 확인
- 검증 중 실행 환경 유지: 확인
- 출력: stdout 21554바이트, stderr 0바이트. 비밀 노출을 피하도록 원문을 보관하지 않음.
- 한계: 선언한 입력과 기준만 검사한다. 명령 종료와 기준 연결의 적절성은 별도 검토하며 현재 적용 여부는 소스·기준·실행 환경을 다시 대조한다.

<a id="attempt-e36c78e1-7ed5-4116-9935-e56b1890d325"></a>
## 검증 시도 — 2026-12-15T02:11:56.252Z

- 시도 ID: `attempt-e36c78e1-7ed5-4116-9935-e56b1890d325`
- 실행 시각: 2026-12-15T02:11:22.003Z ~ 2026-12-15T02:11:56.252Z
- 명령과 인자: `["/Users/woojongho/.hermes/node/bin/node","scripts/verify-chat.ts"]`
- 명령 결과: 정상 종료, 종료 코드 0, 신호 없음
- 검증 시도 결과: 증거 불충족
- 실행기: 실제 자식 프로세스
- 관련 기준: `AC-11`, `AC-12`, `AC-13`, `AC-6`, `AC-8`
- 소스 HEAD: `e583a9efcd438aa95c87f3eed9535b543f6b7d49`
- 검증 입력: `build.ts`, `docs/architecture`, `docs/specs`, `docs/specs/chat.md`, `package-lock.json`, `package.json`, `scripts`, `scripts/verify-chat.ts`, `source-policy.json`, `spikes/tauri/scripts`, `src`, `src/chat-composer.tsx`, `src/chat-message.tsx`, `src/chat-row-state.tsx`, `src/chat-status.ts`, `src/chat.css`, `src/command-card.tsx`, `src/command-preview.ts`, `src/native-chat.ts`, `src/native-session.ts`, `src/preload.ts`, `src/projection.ts`, `src/renderer.tsx`, `src/session-api.tsx`, `src/shared.ts`, `test`, `test/chat-state.test.ts`, `test/chat-status.test.ts`, `test/command-preview.test.ts`, `test/native-session.test.ts`, `tsconfig.json`, `tsconfig.tools.json`
- 소스 식별: `a8af87deda378c1547e26895bde9d0adaf3e6049a26f5168a1c463f8ccb0a2dc`
- 기준 정의 식별: `753a01e809aac52b9e04e075faccc877a3227a9f7f5fd6a4c93dc4f600465d8a`
- 검증 중 소스 유지: 변경 감지
- 검증 중 실행 환경 유지: 확인
- 출력: stdout 31829바이트, stderr 0바이트. 비밀 노출을 피하도록 원문을 보관하지 않음.
- 한계: 선언한 입력과 기준만 검사한다. 명령 종료와 기준 연결의 적절성은 별도 검토하며 현재 적용 여부는 소스·기준·실행 환경을 다시 대조한다.

<a id="attempt-1680d69e-6405-4397-b38b-f397abfa0623"></a>
## 검증 시도 — 2026-12-15T02:12:01.452Z

- 시도 ID: `attempt-1680d69e-6405-4397-b38b-f397abfa0623`
- 실행 시각: 2026-12-15T02:11:54.263Z ~ 2026-12-15T02:12:01.452Z
- 명령과 인자: `["/Users/woojongho/.hermes/node/bin/node","scripts/verify-chat.ts","--performance-only"]`
- 명령 결과: 정상 종료, 종료 코드 0, 신호 없음
- 검증 시도 결과: 통과
- 실행기: 실제 자식 프로세스
- 관련 기준: `AC-5`
- 소스 HEAD: `e6627822b32c07cb0dbb1ec5255205dadf2e3acf`
- 검증 입력: `build.ts`, `docs/architecture`, `docs/specs`, `docs/specs/chat.md`, `package-lock.json`, `package.json`, `scripts`, `scripts/verify-chat.ts`, `source-policy.json`, `spikes/tauri/scripts`, `src`, `src/chat-composer.tsx`, `src/chat-message.tsx`, `src/chat-row-state.tsx`, `src/chat-status.ts`, `src/chat.css`, `src/command-card.tsx`, `src/command-preview.ts`, `src/native-chat.ts`, `src/native-session.ts`, `src/preload.ts`, `src/projection.ts`, `src/renderer.tsx`, `src/session-api.tsx`, `src/shared.ts`, `test`, `test/chat-state.test.ts`, `test/chat-status.test.ts`, `test/command-preview.test.ts`, `test/native-session.test.ts`, `tsconfig.json`, `tsconfig.tools.json`
- 소스 식별: `b357521ba0c730fca6c3e401b93d44e0c0917e978af46a1ba2eb77861ec3ef64`
- 기준 정의 식별: `850e7684c4fc248263db87a3efeb7ac8ba3003908d753e296b714449823afee2`
- 검증 중 소스 유지: 확인
- 검증 중 실행 환경 유지: 확인
- 출력: stdout 1599바이트, stderr 0바이트. 비밀 노출을 피하도록 원문을 보관하지 않음.
- 한계: 선언한 입력과 기준만 검사한다. 명령 종료와 기준 연결의 적절성은 별도 검토하며 현재 적용 여부는 소스·기준·실행 환경을 다시 대조한다.

<a id="attempt-85814428-2ae6-400a-ac06-6f328810dcba"></a>
## 검증 시도 — 2026-12-15T02:12:04.026Z

- 시도 ID: `attempt-85814428-2ae6-400a-ac06-6f328810dcba`
- 실행 시각: 2026-12-15T02:12:02.420Z ~ 2026-12-15T02:12:04.026Z
- 명령과 인자: `["/Users/woojongho/.hermes/node/bin/node","scripts/verify-chat.ts","--editing-layout-only"]`
- 명령 결과: 정상 종료, 종료 코드 0, 신호 없음
- 검증 시도 결과: 통과
- 실행기: 실제 자식 프로세스
- 관련 기준: `AC-10`, `AC-7`
- 소스 HEAD: `e6627822b32c07cb0dbb1ec5255205dadf2e3acf`
- 검증 입력: `build.ts`, `docs/architecture`, `docs/specs`, `docs/specs/chat.md`, `package-lock.json`, `package.json`, `scripts`, `scripts/verify-chat.ts`, `source-policy.json`, `spikes/tauri/scripts`, `src`, `src/chat-composer.tsx`, `src/chat-message.tsx`, `src/chat-row-state.tsx`, `src/chat-status.ts`, `src/chat.css`, `src/command-card.tsx`, `src/command-preview.ts`, `src/native-chat.ts`, `src/native-session.ts`, `src/preload.ts`, `src/projection.ts`, `src/renderer.tsx`, `src/session-api.tsx`, `src/shared.ts`, `test`, `test/chat-state.test.ts`, `test/chat-status.test.ts`, `test/command-preview.test.ts`, `test/native-session.test.ts`, `tsconfig.json`, `tsconfig.tools.json`
- 소스 식별: `b357521ba0c730fca6c3e401b93d44e0c0917e978af46a1ba2eb77861ec3ef64`
- 기준 정의 식별: `c0b3f9b26a9cd13e0840b524b9aab9519f2d16bd669c2423dcf207fdb79834fd`
- 검증 중 소스 유지: 확인
- 검증 중 실행 환경 유지: 확인
- 출력: stdout 1223바이트, stderr 0바이트. 비밀 노출을 피하도록 원문을 보관하지 않음.
- 한계: 선언한 입력과 기준만 검사한다. 명령 종료와 기준 연결의 적절성은 별도 검토하며 현재 적용 여부는 소스·기준·실행 환경을 다시 대조한다.

<a id="attempt-81352f51-7a6e-4d65-b35f-7115ce93f3a2"></a>
## 검증 시도 — 2026-12-15T02:12:08.737Z

- 시도 ID: `attempt-81352f51-7a6e-4d65-b35f-7115ce93f3a2`
- 실행 시각: 2026-12-15T02:12:04.991Z ~ 2026-12-15T02:12:08.737Z
- 명령과 인자: `["/Users/woojongho/.hermes/node/bin/node","scripts/verify-chat.ts","--theme-only"]`
- 명령 결과: 정상 종료, 종료 코드 0, 신호 없음
- 검증 시도 결과: 통과
- 실행기: 실제 자식 프로세스
- 관련 기준: `AC-9`
- 소스 HEAD: `e6627822b32c07cb0dbb1ec5255205dadf2e3acf`
- 검증 입력: `build.ts`, `docs/architecture`, `docs/specs`, `docs/specs/chat.md`, `package-lock.json`, `package.json`, `scripts`, `scripts/verify-chat.ts`, `source-policy.json`, `spikes/tauri/scripts`, `src`, `src/chat-composer.tsx`, `src/chat-message.tsx`, `src/chat-row-state.tsx`, `src/chat-status.ts`, `src/chat.css`, `src/command-card.tsx`, `src/command-preview.ts`, `src/native-chat.ts`, `src/native-session.ts`, `src/preload.ts`, `src/projection.ts`, `src/renderer.tsx`, `src/session-api.tsx`, `src/shared.ts`, `test`, `test/chat-state.test.ts`, `test/chat-status.test.ts`, `test/command-preview.test.ts`, `test/native-session.test.ts`, `tsconfig.json`, `tsconfig.tools.json`
- 소스 식별: `b357521ba0c730fca6c3e401b93d44e0c0917e978af46a1ba2eb77861ec3ef64`
- 기준 정의 식별: `dade64565371a59b1383799e7c3313b1250ad0092675a28953e9f1aee30a12ed`
- 검증 중 소스 유지: 확인
- 검증 중 실행 환경 유지: 확인
- 출력: stdout 3442바이트, stderr 0바이트. 비밀 노출을 피하도록 원문을 보관하지 않음.
- 한계: 선언한 입력과 기준만 검사한다. 명령 종료와 기준 연결의 적절성은 별도 검토하며 현재 적용 여부는 소스·기준·실행 환경을 다시 대조한다.

<a id="attempt-21000fe3-9d0b-437f-b9d3-c7cce9a5f45e"></a>
## 검증 시도 — 2026-12-15T02:12:14.000Z

- 시도 ID: `attempt-21000fe3-9d0b-437f-b9d3-c7cce9a5f45e`
- 실행 시각: 2026-12-15T02:12:09.727Z ~ 2026-12-15T02:12:14.000Z
- 명령과 인자: `["/Users/woojongho/.hermes/node/bin/node","scripts/verify-chat.ts","--steer-tabs-only"]`
- 명령 결과: 정상 종료, 종료 코드 0, 신호 없음
- 검증 시도 결과: 통과
- 실행기: 실제 자식 프로세스
- 관련 기준: `AC-14`
- 소스 HEAD: `e6627822b32c07cb0dbb1ec5255205dadf2e3acf`
- 검증 입력: `build.ts`, `docs/architecture`, `docs/specs`, `docs/specs/chat.md`, `package-lock.json`, `package.json`, `scripts`, `scripts/verify-chat.ts`, `source-policy.json`, `spikes/tauri/scripts`, `src`, `src/chat-composer.tsx`, `src/chat-message.tsx`, `src/chat-row-state.tsx`, `src/chat-status.ts`, `src/chat.css`, `src/command-card.tsx`, `src/command-preview.ts`, `src/native-chat.ts`, `src/native-session.ts`, `src/preload.ts`, `src/projection.ts`, `src/renderer.tsx`, `src/session-api.tsx`, `src/shared.ts`, `test`, `test/chat-state.test.ts`, `test/chat-status.test.ts`, `test/command-preview.test.ts`, `test/native-session.test.ts`, `tsconfig.json`, `tsconfig.tools.json`
- 소스 식별: `b357521ba0c730fca6c3e401b93d44e0c0917e978af46a1ba2eb77861ec3ef64`
- 기준 정의 식별: `fb5a1ef63033b4f7a87c63ac7184ffae759d45088cbeca29279aad4b759a1b09`
- 검증 중 소스 유지: 확인
- 검증 중 실행 환경 유지: 확인
- 출력: stdout 63바이트, stderr 0바이트. 비밀 노출을 피하도록 원문을 보관하지 않음.
- 한계: 선언한 입력과 기준만 검사한다. 명령 종료와 기준 연결의 적절성은 별도 검토하며 현재 적용 여부는 소스·기준·실행 환경을 다시 대조한다.

<a id="attempt-ce0c7c2a-2bee-4908-a2a2-cfe945060f2f"></a>
## 검증 시도 — 2026-12-15T02:12:49.067Z

- 시도 ID: `attempt-ce0c7c2a-2bee-4908-a2a2-cfe945060f2f`
- 실행 시각: 2026-12-15T02:12:14.983Z ~ 2026-12-15T02:12:49.067Z
- 명령과 인자: `["/Users/woojongho/.hermes/node/bin/node","scripts/verify-chat.ts"]`
- 명령 결과: 정상 종료, 종료 코드 0, 신호 없음
- 검증 시도 결과: 통과
- 실행기: 실제 자식 프로세스
- 관련 기준: `AC-11`, `AC-12`, `AC-13`, `AC-6`, `AC-8`
- 소스 HEAD: `e6627822b32c07cb0dbb1ec5255205dadf2e3acf`
- 검증 입력: `build.ts`, `docs/architecture`, `docs/specs`, `docs/specs/chat.md`, `package-lock.json`, `package.json`, `scripts`, `scripts/verify-chat.ts`, `source-policy.json`, `spikes/tauri/scripts`, `src`, `src/chat-composer.tsx`, `src/chat-message.tsx`, `src/chat-row-state.tsx`, `src/chat-status.ts`, `src/chat.css`, `src/command-card.tsx`, `src/command-preview.ts`, `src/native-chat.ts`, `src/native-session.ts`, `src/preload.ts`, `src/projection.ts`, `src/renderer.tsx`, `src/session-api.tsx`, `src/shared.ts`, `test`, `test/chat-state.test.ts`, `test/chat-status.test.ts`, `test/command-preview.test.ts`, `test/native-session.test.ts`, `tsconfig.json`, `tsconfig.tools.json`
- 소스 식별: `b357521ba0c730fca6c3e401b93d44e0c0917e978af46a1ba2eb77861ec3ef64`
- 기준 정의 식별: `753a01e809aac52b9e04e075faccc877a3227a9f7f5fd6a4c93dc4f600465d8a`
- 검증 중 소스 유지: 확인
- 검증 중 실행 환경 유지: 확인
- 출력: stdout 31829바이트, stderr 0바이트. 비밀 노출을 피하도록 원문을 보관하지 않음.
- 한계: 선언한 입력과 기준만 검사한다. 명령 종료와 기준 연결의 적절성은 별도 검토하며 현재 적용 여부는 소스·기준·실행 환경을 다시 대조한다.

## 화면 밖 카드의 접근성과 최종 후보

- 검토 review-63325583의 화면 밖 생략 원문 노출을 실제 Electron으로 재현했다. 미리보기의 정확한 경계를 측정하기 전에는 잘린 pre 전체를 접근성 트리에서 숨기고, 보관 원문은 같은 카드의 펼침 조작으로 읽을 수 있다고 안내한다. 짧은 카드와 화면에 들어온 미리보기는 실제 표시 범위를 읽을 수 있다.
- 새 검사에서 화면 밖 긴 카드가 생략한 앞부분을 읽지 않음을 확인했다. 카드를 화면 안으로 가져오면 두 표시 영역의 접근성 텍스트가 앞 5개와 뒤 10개 시각행의 좌표 경계와 일치한다. 창 폭이 바뀔 때 이전 경계는 재사용하지 않는다. 긴 대화 복원 중 화면 밖 Range 호출은 0회였다.
- Electron 전체 관찰 267개와 여섯 공식 범위를 실행했고 원장은 14개 전부를 적용 가능으로 판정했다. 공식 검사 소스는 b357521ba0c730fca6c3e401b93d44e0c0917e978af46a1ba2eb77861ec3ef64다. 독립 검토 범위는 문서 영향 입력을 추가한 9e8f1df2408d2671ba17d3e4d60e060c3aab7fb07e60300d47ff32f99ee9d4d0다.

- AC-1, AC-2, AC-3, AC-4 · attempt-5afdf3e0-9d2a-46ca-975e-72844f5c4654
- AC-5 · attempt-1680d69e-6405-4397-b38b-f397abfa0623
- AC-10, AC-7 · attempt-85814428-2ae6-400a-ac06-6f328810dcba
- AC-9 · attempt-81352f51-7a6e-4d65-b35f-7115ce93f3a2
- AC-14 · attempt-21000fe3-9d0b-437f-b9d3-c7cce9a5f45e
- AC-11, AC-12, AC-13, AC-6, AC-8 · attempt-ce0c7c2a-2bee-4908-a2a2-cfe945060f2f
