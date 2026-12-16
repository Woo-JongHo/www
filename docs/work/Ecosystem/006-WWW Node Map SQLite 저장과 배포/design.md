# WWW Node Map 저장 설계

구조 계약과 TypeScript가 저작 원본이고, Git과 앱으로 옮기는 조회용 정본은 SQLite다. 발행할 때 생성 자료와 관계형 행을 왕복 대조한다. Electron의 기능·책임 지도는 이 행에서 복원한 현재 snapshot을 사용한다.

| 테이블 | 보존하는 자료 |
| --- | --- |
| `www_map_metadata` | 생성기 스키마, digest, 범위 및 snapshot 메타데이터 |
| `www_map_nodes` | 책임 계층과 소스 파일 등 지도 구성 요소 |
| `www_map_edges` | 순서가 있는 관계와 같은 두 노드 사이의 개별 참조 |
| `www_map_evidence` | 요구·구현·검증의 근거 |
| `www_map_statecharts` | 모델 ID, 담당 책임 ID, 표시 순서, 상태와 전이를 담은 모델별 JSON |

기존 `projects`, `node_map_snapshots`, `node_map_current`를 재사용한다. WWW 행은 프로젝트 ID `www`와 snapshot ID로 격리한다. 간선은 snapshot과 개별 간선 키의 조합으로 식별하며 같은 모듈 쌍의 여러 import도 각각 유지한다. 근거는 노드 또는 간선 하나에 연결하고 상대 경로·행·원문을 보존한다. 발행 실패 시 트랜잭션을 되돌린다. 조회 API는 경로를 받지 않으며 설치된 앱의 배포본을 연다.
