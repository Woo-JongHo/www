# WWW 이슈 14건 통합과 상위 목표 검증

## 요청과 목적

WWW 이슈 14건 통합과 상위 목표 검증

사용자의 직접 요청으로 접수했다. 요청 식별값은 work.json의 workflow.requestHash에 보존한다.

## 범위

변경 경로·표면·검증 명령과 커밋·게시 권한은 work.json의 workflow.authorization을 따른다. 범위 확대는 기존 권한으로 간주하지 않는다.

## 수용 기준

정의와 필수 여부의 정본은 work.json이다. 관련 기준: `ISSUE-24`, `ISSUE-25`, `ISSUE-27`, `ISSUE-28`, `ISSUE-71`, `ISSUE-126`, `ISSUE-133`, `ISSUE-135`, `ISSUE-137`, `ISSUE-139`, `ISSUE-140`, `ISSUE-141`, `ISSUE-142`, `ISSUE-143`, `GOAL-GATE`, `INTEGRATION`, `COST`.

## 결정과 열린 질문

작업 접수는 구현 완료가 아니다. 재개 시 같은 UUID와 현재 증거를 확인한다.

#25와 #28의 실제 모델 검증은 사용자가 선택한 Codex Terra로 수행한다. Claude Code 구독 해제로 이전 Opus 검증을 이어갈 수 없어 모델을 변경했다. 실제 플랫폼·입력·모델·Hook 검증과 14개 이슈의 종료 요건을 적용한다.
