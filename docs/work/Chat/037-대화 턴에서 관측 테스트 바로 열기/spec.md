# 대화 턴에서 관측 테스트 바로 열기

## 요청과 목적

합의안 98796294-8e10-45ad-8a3e-3189bcf5611c 승인에 따른 #188 및 Chat/031·032 후속. 완료된 요청의 관측 테스트를 본문에서 정확히 열고 돌아온다. 공식 검증과 기존 완료 원장은 유지한다.

사용자의 직접 요청으로 접수했다. 요청 식별값은 work.json의 workflow.requestHash에 보존한다.

## 범위

변경 경로·표면·검증 명령과 커밋·게시 권한은 work.json의 workflow.authorization을 따른다. 범위 확대는 기존 권한으로 간주하지 않는다.

## 수용 기준

정의와 필수 여부의 정본은 work.json이다. 관련 기준: `TURN-TEST`, `TURN-TEST-RETURN`, `WORK-EVIDENCE-UNCHANGED`.

## 결정과 열린 질문

작업 접수는 구현 완료가 아니다. 재개 시 같은 UUID와 현재 증거를 확인한다.
