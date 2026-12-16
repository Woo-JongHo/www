# WWW Node Map SQLite 저장과 배포

## 요청과 목적

WWW 앱의 기능·책임 지도를 SQLite 파일 하나로 옮겨 다른 기기에서 같은 계층·코드 참조·근거·상태도를 열 수 있게 한다. 기존 FTA 지도와 사용자 데이터는 보존한다.

사용자의 직접 요청으로 접수했다. 요청 식별값은 work.json의 workflow.requestHash에 보존한다.

## 범위

변경 경로·표면·검증 명령과 커밋·게시 권한은 work.json의 workflow.authorization을 따른다. 범위 확대는 기존 권한으로 간주하지 않는다.

## 수용 기준

정의와 필수 여부의 정본은 work.json이다. 관련 기준: `AC-1`, `AC-2`, `AC-3`, `AC-4`.

## 결정과 열린 질문

노드와 관계의 편집 원본은 구조 계약 및 TypeScript이며 앱은 배포 당시의 SQLite를 읽는다. 저장 경계와 테이블의 역할은 [설계](design.md)에 기록한다.
