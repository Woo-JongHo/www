# 구현과 검증

1. `STREAM-CONNECTION` Native 세션 요약에 현재 연결·턴을 제공하고 입력창과 제출 판단에서 사용한다.
2. `STREAM-BOUNDARY` 이전 선택·연결·복원 이력, 승인·중단, 종료를 집중 검사로 대조한다.
3. `STREAM-NATIVE` 실제 Electron과 합성 서버로 이력 절단을 재현한 뒤 실제 Native에서도 같은 턴의 추가 지시 접수를 확인한다.
