# FTA 원산지 코드 Node Map

## 요청과 목적

FTA의 실제 Python 코드와 `rpa-map.yaml`을 대조해 WWW의 `data/projects.sqlite3`에 검증된 지도를 보관한다. 첫 단계는 DB 구축과 자동 갱신이다. 기본 화면은 원본 `rpa-NODE-MAP.html`의 스타일시트를 사용한다. Task 카드와 Unit, Task 구성 순서 연결선, 미니맵을 그리고 선택한 Unit 옆의 이동 가능한 상세 카드에 Task 소스의 함수 설명, YAML 실행 정책, 함수 위치와 본문을 표시한다. 갱신 시 process.py의 실행 순서와 실제 연결 함수도 대조한다.

사용자의 직접 요청으로 접수했다. 요청 식별값은 work.json의 workflow.requestHash에 보존한다.

## 범위

변경 경로·표면·검증 명령과 커밋·게시 권한은 work.json의 workflow.authorization을 따른다. 범위 확대는 기존 권한으로 간주하지 않는다.

## 수용 기준

정의와 필수 여부의 정본은 work.json이다. 관련 기준: `AC-1`, `AC-2`, `AC-3`.

## 결정과 열린 질문

작업 접수는 구현 완료가 아니다. 재개 시 같은 UUID와 현재 증거를 확인한다.
