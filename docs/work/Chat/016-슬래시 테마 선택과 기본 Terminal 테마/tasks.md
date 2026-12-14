# 테마 구현과 검증

1. `THEME-COMMAND` 단독 명령을 채팅 전송 전에 처리하고 선택기 취소 시 입력창 초점을 복구한다.
2. `THEME-DEFAULT` 저장값 없음·지원하지 않는 값에서 Terminal Basic 기반 기본값과 WWW Mint 선택을 확인한다.
3. `THEME-APPLY` 선택 시 열린 채팅과 명령 카드에 적용하고 키보드 선택·취소를 확인한다.
4. `THEME-PERSIST` 새 탭·프로필 재시작·저장 실패를 실제 Electron에서 확인한다.

후속 구현 요청을 `continue-work`로 같은 UUID에 연결했다. Electron 검증은 독립 프로필에 변경을 저장한 뒤 앱을 다시 시작하고, 같은 프로필에서 미지원 값과 저장 실패를 재현한다.
