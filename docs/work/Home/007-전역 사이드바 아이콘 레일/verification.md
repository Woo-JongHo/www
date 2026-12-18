# 전역 사이드바 아이콘 레일 검증

검증 대상은 `a5e42a552f396419680ed8a219959dad21107d63`의 로컬 변경이며 수용 기준은 같은 폴더 `work.json`의 `AC-RAIL-01`, `AC-RAIL-02`, `AC-RAIL-03`이다.

## 실제 Electron 채팅 검사

`node scripts/verify-chat.ts --chat-panels-only`가 통과했다. 증거는 `.www/evidence/chat-ui-iMdcl3/summary.json`에 있다. 대시보드에서 64px로 접기, 채팅 이동과 새 탭에서 모드 공유, Enter·Space로 펼치고 접기, 초안·읽기 위치·미결 승인 보존을 합성 Native로 확인했다.

## 구조 지도와 집중 검사

- `npm run typecheck`, `npm run check:source`, `npm run build`, `npm run check:architecture`, `git diff --check`가 통과했다.
- `bun test test/session-tabs.test.ts test/ecosystem.test.ts test/chat-state.test.ts`에서 34개가 통과했다.
- 구조 지도 산출물 갱신 직후에는 SQLite의 이전 구조 지도와 새 스냅샷이 달라 빌드가 멈췄다. 백업 후 WWW 지도만 갱신한 뒤 빌드가 통과했다. 전후 SQLite 조회에서는 WWW 지도 관련 테이블만 달라졌고, 다른 프로젝트 지도 메타데이터와 나머지 테이블은 일치했다.
- 첫 구조 지도 Electron 검사에서는 레일과 검색 보존의 관련 검사가 통과했다. 이후 루트 노드 개수를 6개로 고정한 기존 단언에서 실패했다. 변경 전 `main`과 현재 스냅샷의 실제 루트 직계 노드는 모두 7개였다. 정본에서 수를 읽도록 단언을 수정하고 노드의 정확한 ID 및 규격 검사를 유지했다. 첫 검사 결과는 `.www/evidence/architecture-s4XRzo/result.json`에 있다.

현재 사용자 앱에 열린 창에서의 직접 클릭은 확인 범위에 포함되지 않았다. 공식 저작 하네스 영수증과 공유 검토 core의 수용 기록은 이 실행에 포함되지 않았다.

## 최종 생태계 Electron과 독립 검토

`node scripts/verify-architecture.ts`가 통과했다. 증거는 `.www/evidence/architecture-Ajte8T/result.json`에 있다. 생태계에서 채팅으로 돌아올 때 레일을 유지하고, 펼친 뒤 저장 대화 목록을 복원하며, 지도 선택·배율·이동 위치와 채팅 초안을 보존했다. 별도 읽기 전용 코드 검토는 승인 판정을 반환했다. 원문은 `.www/evidence/global-sidebar-rail-code-review.md`에 있다.

BoxBox 파일별 검사는 네 파일에서 정렬 지적을 반환했다. 기준선과 대조했을 때 세 파일의 정렬 지적 수는 같고 렌더러에는 지적이 한 묶음 늘었다. 파일별 원문과 기준선은 `.www/evidence/global-sidebar-rail/`에 보존했다. 기능 검사는 통과했고 공식 수용은 미완료다.
