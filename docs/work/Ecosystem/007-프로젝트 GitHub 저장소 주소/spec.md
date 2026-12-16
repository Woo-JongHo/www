# 프로젝트 GitHub 저장소 주소

프로젝트 목록을 SQLite로 옮긴 뒤에도 WWW와 FTA원산지의 소스 저장소를 찾을 수 있어야 한다. 주소는 로컬 Git origin에서 확인한 브라우저용 HTTPS 주소를 사용한다.

| 상황 | 확인할 동작 | 기준 |
| --- | --- | --- |
| 신규 DB 초기화 | 두 기본 프로젝트의 URL과 주소 열의 NULL 허용 여부를 조회한다. | AC-1, AC-3 |
| 기존 DB 업그레이드 | 프로젝트 ID·그룹·이름·순서와 기존 지도 연결을 보존하고 알려진 저장소 주소를 채운다. | AC-1 |
| 사용자 값 저장 후 재시작 | 사용자 포크 URL 또는 사용자가 비운 값을 유지한다. 별도 저장소가 없는 프로젝트를 추가할 수 있다. | AC-2 |
| SQLite 파일 이동 | 소스 DB와 빌드 산출물의 project_list에서 같은 두 주소를 조회한다. | AC-3 |

기능 범위는 프로젝트 테이블, 조회 뷰, 초기화·업그레이드와 배포 DB다. WWW는 `https://github.com/Woo-JongHo/www`, FTA원산지는 `https://github.com/woo-world/GMBKOREA-FTA`를 쓴다. 검사 명령과 기준 정의는 [작업 원장](work.json)에 있다.
