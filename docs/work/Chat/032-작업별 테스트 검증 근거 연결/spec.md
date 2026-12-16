# 작업별 테스트 검증 근거 연결

## 요청과 목적

작업별 테스트 검증 근거 연결

사용자의 직접 요청으로 접수했다. 요청 식별값은 work.json의 workflow.requestHash에 보존한다.

## 범위

변경 경로·표면·검증 명령과 커밋·게시 권한은 work.json의 workflow.authorization을 따른다. 범위 확대는 기존 권한으로 간주하지 않는다.

## 수용 기준

정의와 필수 여부의 정본은 work.json이다. 관련 기준: `VERIFY-EVIDENCE`.

## 결정과 열린 질문

작업 접수는 구현 완료가 아니다. 재개 시 같은 UUID와 현재 증거를 확인한다.

[#188](https://github.com/Woo-JongHo/www/issues/188)의 작업별 검증 실행, 완료 근거, 원본 조회, 재실행·세션 격리·복원 범위를 다룬다. 완료 판정은 기존 원장의 적용성 판단에 따른다.
