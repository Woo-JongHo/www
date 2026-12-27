# WWW 아키텍처 책임과 변경 비용 개선

## 요청과 목적

설치본 UX와 권한 경계를 기준선으로 확보하고 실제 변경 시나리오로 설계를 비교하고 구현한다.

사용자의 직접 요청으로 접수했다. 요청 식별값은 work.json의 workflow.requestHash에 보존한다.

## 범위

변경 경로·표면·검증 명령과 커밋·게시 권한은 work.json의 workflow.authorization을 따른다. 범위 확대는 기존 권한으로 간주하지 않는다.

## 수용 기준

정의와 필수 여부의 정본은 work.json이다. 관련 기준: `AC-STRUCTURE`, `AC-SCENARIOS`, `AC-PARITY`.

## 결정과 열린 질문

작업 접수는 구현 완료가 아니다. 재개 시 같은 UUID와 현재 증거를 확인한다.
