# 관측 원장 식별 제한 안내 검증

- 원장·Native 활동·화면 테스트 212개가 통과했다. 최종 원문은 `.www/evidence/unstable-id/focused-final.log`에 있다. 대기·거절·차단 Hook은 제한 코드를 남기지 않고 실제 관측 Hook의 제한은 유지된다. 실행된 Hook의 이름이 누락되면 활동 정보 미제공으로 기록한다. 혼합 상태는 연결 중단과 저장 실패를 계속 표시한다.
- Electron 합성 Native는 호출 ID 제한을 실제 원장에 기록했다. 기본 Agent에서는 누락 경고와 코드가 표시되지 않았고, 상세 모니터는 횟수 제한을 한국어로 설명했다. 증거는 `.www/evidence/native-activity-UT3QxH/summary.json`에 있다.
- 타입 검사, 소스 정책, 일반 빌드와 diff 공백 검사가 통과했다. BoxBox 소스 정렬 지적은 `.www/evidence/unstable-id/`에 기록했으며 공식 수용은 미완료다.

독립 검토에서 최종 검사 범위와 로그를 대조해 승인했다. 원문은 `.www/evidence/unstable-id/review.md`에 있다.
