# 실행 카드 구문 강조와 최종 답변 및 계층형 할 일

## 요청과 목적

실행 카드 구문 강조와 최종 답변 및 계층형 할 일

사용자의 직접 요청으로 접수했다. 요청 식별값은 work.json의 workflow.requestHash에 보존한다.

## 범위

변경 경로·표면·검증 명령과 커밋·게시 권한은 work.json의 workflow.authorization을 따른다. 범위 확대는 기존 권한으로 간주하지 않는다.

## 수용 기준

정의와 필수 여부의 정본은 work.json이다. 관련 기준: `CHAT-185`, `CHAT-186`, `CHAT-187`, `CHAT-INTEGRATION`.

## 결정과 열린 질문

작업 접수는 구현 완료가 아니다. 재개 시 같은 UUID와 현재 증거를 확인한다.

## 사용자 여정과 확인 방법

- [#185](https://github.com/Woo-JongHo/www/issues/185) · 셸 명령과 JSON·로그가 포함된 카드를 접고 펼친다. 좁은 창에서도 강조가 보이고 일반 텍스트와 원문 복사가 유지되는지 확인한다.
- [#186](https://github.com/Woo-JongHo/www/issues/186) · 성공·부분 완료·실패·중단한 턴을 읽고 같은 대화를 다시 연다. 모델이 작성한 최종 답변, 확인된 실행 근거, 답변 미제공 상태를 확인한다.
- [#187](https://github.com/Woo-JongHo/www/issues/187) · 상하위 진행이 있는 Todo를 받고 평면 Todo로 전환한다. 두 턴과 대화 재개 후 요청 간 혼입이 없는지 확인한다.
- 좁은 창과 기본 창에서 같은 턴의 실행 카드, 최종 답변, 할 일과 대화 재개를 함께 검사한다.

[#135](https://github.com/Woo-JongHo/www/issues/135)의 나머지 화면은 별도 범위로 둔다.
