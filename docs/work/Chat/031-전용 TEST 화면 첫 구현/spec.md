# 전용 TEST 화면 첫 구현

## 요청과 목적

전용 TEST 화면 첫 구현

사용자의 직접 요청으로 접수했다. 요청 식별값은 work.json의 workflow.requestHash에 보존한다.

## 범위

변경 경로·표면·검증 명령과 커밋·게시 권한은 work.json의 workflow.authorization을 따른다. 범위 확대는 기존 권한으로 간주하지 않는다.

## 수용 기준

정의와 필수 여부의 정본은 work.json이다. 관련 기준: `TEST-VIEW`.

## 결정과 열린 질문

작업 접수는 구현 완료가 아니다. 재개 시 같은 UUID와 현재 증거를 확인한다.

[#188](https://github.com/Woo-JongHo/www/issues/188)에서 논의한 전용 TEST 화면의 첫 구현이다. Agent 사이드바에서 TEST 버튼을 선택하면 현재 대화의 최근 요청에서 실제로 관측된 테스트 사례를 중앙 화면에서 탐색한다. 실행 출력으로 이동하거나 대화 화면으로 돌아올 수 있다. 대화 전환과 저장 대화 복원에서 해당 대화의 결과를 유지한다.

검사는 빌드한 Electron에서 `node scripts/verify-chat.ts --named-tests-only`로 진행한다. 현재 기능은 기존 명령 관측과 복원 기록을 사용한다. 여러 턴·서브에이전트의 작업별 실행을 합치거나 완료 판정과 연결하는 기능은 후속 범위다.
