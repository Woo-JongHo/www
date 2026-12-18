# 오른쪽 전역 Agent 사이드바 검증

## 실제 Electron

`node scripts/verify-chat.ts --chat-panels-only`이 통과했다. 증거는 `.www/evidence/chat-ui-QL6x9N/summary.json`에 있다.

- `AC-AGENT-01` 대시보드에서 Agent가 접힌 상태로 시작했다. 버튼을 눌러 열었을 때 본문 옆에 배치됐다. 채팅에서는 Enter·Space로 조작할 수 있었다.
- `AC-AGENT-02` 대시보드에서 선택한 열림 상태가 채팅 및 새 대화 탭에서 유지됐다. 새 탭의 버튼은 새 탭에 귀속된 패널을 제어했다. Agent에서 열린 TEST 화면을 닫으면 대시보드와 기존 버튼의 초점이 복원됐다.
- `AC-AGENT-03` 좌우 패널을 각각 열고 닫아도 채팅 초안, 기존 읽기 위치, 미결 승인이 보존됐다. 680px 너비에서도 두 패널을 열고 입력할 수 있었다.

## 빌드와 단위 검사

`npm run typecheck`, `npm run check:source`, `npm run build`, `git diff --check`가 통과했다. 집중 단위 검사 34개가 통과했다. 소스 구조 스냅샷을 갱신하는 동안 한 번 빌드가 중단됐다. SQLite의 WWW 지도와 소스 스냅샷을 동기화한 뒤 성공했다. 지도 외 SQLite 데이터가 백업본과 같음을 확인했다.

구조 지도 Electron 회귀 검사 `node scripts/verify-architecture.ts`도 통과했다. 증거는 `.www/evidence/architecture-jy6VAE/result.json`이다.

BoxBox는 수정한 TS/TSX 두 파일에서 정렬 지적을 반환했다. 원문은 `.www/evidence/right-agent-rail/`에 보존했다. 기능 테스트 및 일반 빌드 통과와 별도로 공식 수용은 미완료다. 기존 사용자 창을 새 번들로 교체하는 동작은 검증하지 않았다.
