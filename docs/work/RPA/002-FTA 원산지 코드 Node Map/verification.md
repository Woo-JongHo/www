# FTA Node Map 로컬 검증

2026-12-02 Windows 개발 체크아웃에서 확인했다.

| 확인 대상 | 관측 결과 |
| --- | --- |
| 실제 FTA원산지 | SQLite에서 Process 1개, Task 10개, Unit 38개를 조회했다. |
| WWW Electron | 전체 대시보드의 ‘FTA원산지 Node Map’에서 ‘물품내역 입력’을 선택했다. ‘수출물품 입력’에 `p1.t8.u8.items`, `u08_items()`, `task/_08_unipass_items.py` 2526–2530행이 표시됐다. |
| 소스 변경 | 임시 복사본에서 함수 위치를 옮기면 줄 번호가 갱신됐다. Unit 추가·누락·중복은 검증에 실패했고 기존 지도를 계속 조회할 수 있었다. 원본 복원 후 다시 성공했다. |
| 저장과 회귀 검사 | SQLite와 프로젝트 탭 관련 테스트 4개, 타입 검사, 빌드, 구조 계약 검사를 통과했다. |

저장된 지도는 WWW 폴더에서 `npm run node-map -- show`로 조회한다. 실제 FTA 작업 폴더와 다시 대조하려면 `npm run node-map -- check "<FTA 프로젝트 폴더>"`를 실행한다.

## 노드 지도 화면

Windows Electron에서 전체 대시보드의 FTA원산지 Node Map을 열었다. 기본 화면에 연결된 Task 카드와 미니맵을 확인했고, 전체 보기에서 Task 10개가 한 화면에 들어왔다. UNI-PASS 로그인의 접속 Unit을 선택하면 밝은 상세 패널이 열리고 코드 탭에서 실제 `def u01_open(ctx=None):`과 119–123행이 표시됐다. Escape로 패널을 닫은 뒤 기본 배율 82%로 복귀했다.

## 가독성과 소스 연결 재검증

현재 기본 배율은 100%다. Electron에서 오른쪽의 Invoice 데이터 추출을 선택하면 지도의 위치와 너비가 유지되고 상세 카드가 왼쪽에 열렸다. 제목을 끌어 위치를 바꿔도 선택한 Unit과 표시 내용이 유지됐다. 카드의 업무 설명은 Task 파일의 함수 표에서, 실행 정책은 YAML에서 읽는다. 개발 FTA의 38개 Unit 모두에서 설명과 출처 행을 확인했다.

임시 저장소에서 `p1.t8.u8.items`가 다른 함수에 연결되도록 `process.py`만 수정했다. Git 훅은 해당 줄의 오류를 기록했고 정상 지도를 유지했다. 원래 함수를 복원하면 다시 통과했다. 실제 커밋 후 함수 줄 갱신, watcher 실행 중 미커밋 저장 반영, DB 무결성도 확인했다. 사후 훅은 커밋 완료 후 실행되며 미설치 PC에는 적용되지 않는다.

## SQLite와 자동 갱신

개발 체크아웃의 저장 파일은 `data/projects.sqlite3`다. `current_node_map`에는 노드와 부모 주소가, `current_node_map_units`에는 Unit 표시명·소스 위치·영향 범위·중단·재실행 정책이 있다. 두 뷰를 읽을 때는 `ORDER BY position`을 사용한다. 마지막 검사 오류는 `node_map_runs`에 기록한다.

- 현재 PC의 FTA 저장소에는 `post-commit`, `post-merge`, `post-checkout`, `post-rewrite`를 연결했다. Git 작업이 끝나면 해당 폴더의 현재 파일을 읽어 지도를 검증한다.
- 다른 PC에서는 WWW 체크아웃에서 `npm run node-map -- install-hooks "<FTA 프로젝트 폴더>"`로 한 번 연결한다. 훅에는 해당 PC의 Node, WWW CLI, DB 위치가 들어간다. Python과 기존 woo-rpa-code 검사기가 필요하다.
- 저장만 한 편집은 WWW가 실행 중이거나 `npm run node-map -- watch "<FTA 프로젝트 폴더>"`가 실행 중이면 10초 주기로 반영한다. watcher는 Ctrl+C로 종료한다.
- 별도 임시 저장소와 빈 DB에서 실제 커밋 후 함수 줄 번호 갱신, 문법 오류 후 마지막 정상 지도 보존, 복원, 미커밋 저장 감지를 확인했다. 실제 개발 DB에는 노드 49개, 부모 관계 48개, Unit 정책 38개가 있으며 무결성 검사를 통과했다.
