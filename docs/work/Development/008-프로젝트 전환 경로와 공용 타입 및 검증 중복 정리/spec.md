# 프로젝트 전환 경로와 공용 타입 및 검증 중복 정리

## 요청과 목적

프로젝트 전환 경로와 공용 타입 및 검증 중복 정리

사용자의 직접 요청으로 접수했다. 요청 식별값은 work.json의 workflow.requestHash에 보존한다.

## 범위

변경 경로·표면·검증 명령과 커밋·게시 권한은 work.json의 workflow.authorization을 따른다. 범위 확대는 기존 권한으로 간주하지 않는다.

## 수용 기준

정의와 필수 여부의 정본은 work.json이다. 관련 기준: `AC-1`, `AC-2`, `AC-3`.

## 결정과 열린 질문

작업 접수는 구현 완료가 아니다. 재개 시 같은 UUID와 현재 증거를 확인한다.

## 설계와 근거

MacBook의 Native/047 보고서와 Mac mini의 main 6a471c7을 대조했다. MacBook의 미커밋 변경은 가져오지 않았다. 작업 대상은 프로젝트 전환, 탭 API, 압축 기록, 입력창 검증이다. 구조 생성 중 설치된 BoxBox의 auto 응답을 거부하는 오류를 확인해 생성기·테스트 실행기·하네스도 함께 수정했다.

- AC-1. 단일 호출부의 화면 콜백을 WorkspaceApp에 돌려놓는다. 선택 잠금, 재열기, 실패 시 사건 복원은 transitions가 유지한다. 프로젝트 전환 중 중복 선택과 다른 작업 공간의 사건 유입을 검사한다.
- AC-2. 두 소비자가 이미 사용하는 세션 계약에서 압축 시각을 변환한다. 브리지에서 WwwApi를 재사용하고 세 Electron 검사에서 같은 입력창 포커스와 키 누름·해제 순서를 쓴다. 추가 지시 승인·중단 재확인과 진행 중 Git 조회 공유는 유지한다.
- AC-3. 구조 지도의 src 노드와 고유 출발·도착 쌍을 센다. 모듈 158개에서 157개, 내부 의존 관계 445개에서 441개로 줄었다. WorkspaceApp과 NativeSession의 직접 의존 수는 각각 32개와 26개로 유지됐다. 타입·빌드와 집중 검사를 별도로 실행한다.

## 경로와 회귀 검사

| 동작 | 소유 코드 | 관찰할 결과 |
|---|---|---|
| 프로젝트 전환 | [화면에서 콜백 연결](../../../../src/workspace/use-project-navigation.tsx) → [선택 직렬화와 사건 복원](../../../../src/workspace/selection/transitions.ts) | [재선택 차단과 취소 시 사건 복원](../../../../test/workspace-selection.test.ts#L79), [한도 초과 뒤 명시적 재전송](../../../../scripts/verify-chat.ts#L415) |
| 추가 지시 | [준비 전후 승인·중단 확인](../../../../src/session/main/turn-control.ts#L93) | [대기 중 승인 또는 중단이 도착하면 엔진 호출 없음](../../../../test/native-session.test.ts#L449) |
| Git 조회 | [경로별 진행 중 요청 관리](../../../../src/session/main/workspace-metadata.ts#L20) | [동시 조회만 공유하고 실패 뒤 재조회](../../../../test/workspace-metadata.test.ts#L41) |

제품 모듈의 TypeScript import 선언은 664개에서 653개로 줄었다. 생성 지도 안에서 src로 시작하는 노드의 소스를 대상으로 셌다. 동적 import와 재수출은 선언 수에 넣지 않았다.
