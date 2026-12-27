# 책임 경계 설계와 전후 비교

## 비교와 선택

1. 기존 구조를 유지하면 Native 재개와 추가 지시의 기존 순서를 그대로 활용할 수 있다. 작업판 갱신 정책을 고칠 때에도 세션 내부의 연결·선택·턴 상태를 함께 읽어야 하고, 앱과 CLI의 최신 검증 시도 선택을 각각 바꿔야 한다.
2. 전면 재설계로 대화나 호스트 수명주기를 재구성할 수 있다. 기존 Codex 호스트가 저장 이력과 live 이벤트 재연결을 소유하므로, 호스트 교체나 새 이벤트 저장소 도입을 정당화할 제품 결함은 현재 확인하지 못했다. VS Code의 실행 호스트 경계와 Codex의 읽기·재개 분리를 참고해 전송과 세션 전환의 책임은 보존한다.
3. 확인된 비용부터 점진적으로 분리한다. 작업판이 조회·스냅샷·저장을 소유하고, Native 세션이 선택과 턴을 소유한다. 검증 시도 선택은 Workflow core에 모으고 앱은 읽기 한도를 적용한다. 실제 실행본과 변경 후보를 대조하면서 재검토한다.

## 현재 구조

```text
Electron IPC → Native 탭 세션 → Codex app-server
                      │
                      ├─ 선택·턴·추가 지시 접수
                      └─ 작업판 서비스 → 바인딩 저장
                                   │
                                   └─ 원장 읽기 → 공통 증거 평가 ← Workflow CLI
                                           │
                                           └─ 읽기 한도와 화면용 상태
```

| 변경 | 이전 | 현재 검증 지점 |
| --- | --- | --- |
| 작업판 갱신 정책 | 세션 내부에서 스냅샷과 타이머 관리 | 작업판 서비스에서 타이머와 세대를 관리하며, 세션은 대화가 현재인지 전달한다. 대화 교체 중 지연한 조회의 저장·게시 차단을 집중 검사한다. |
| 작업판 읽기 | 칸반 상세의 네 문서를 모두 읽음 | 계획과 검증 두 문서를 읽고 칸반과 같은 기준 결과·검증 결과·지문을 테스트한다. |
| 최신 검증 시도 선택 | 화면과 CLI가 각자 같은 규칙을 적용 | 증거 모듈 한 곳에서 선택한다. 동시 시각 기록, 후속 요청, 읽기 한도와 완료 실패를 검증한다. |
| 대화 복원 표시 | renderer의 transcript가 경고와 상태를 표시 | 전송과 별도인 표시 경계를 유지한다. 설치본과 후보의 시작 화면을 비교했고, 최종 후보에서 실제 Native 저장 대화의 두 턴을 복원했다. |
| 사후 검사 중 파일 변경 | BoxBox 지문 차이가 예외로 빠져 구조화 결과가 유실 | 사후 검사 실패에 경로를 반영하고 현재성에 사용할 수 없는 관측을 제외한다. |
| 보고서 또는 테스트 관측 유형 추가 | Native 최종 답변의 보고서 입력과 명령의 테스트 출력이 별도 경로로 수집됨 | 기존 경계를 유지한다. 보고서는 `native-report-input.ts`의 공개 사건 수집, `report-judge.ts`의 판단, `reports-service.ts`의 조회가 나뉜다. 테스트는 `test-observation.mts`에서 합계·실제 사례·미수집을 구분하고 공식 원장의 적용성은 증거 평가에서 결정한다. 별도 보고서 subprocess와 TEST 화면의 부분 관측을 각각 검사했다. |

작업판 조회 규칙을 바꿀 때 Native 세션은 현재 대화 문맥과 사건 게시만 제공한다. 저장 진행 중 다른 작업을 선택하는 경합도 작업판 서비스와 실제 바인딩 파일을 통해 재현한다. 대화 복원 안내의 표현은 transcript에서 처리하며 이력과 live 연결은 Native 서비스에 둔다. 실제 Codex 재시작 검사는 이 분리가 유지되는지 확인하는 근거이며 새 Native 제공자를 도입한 근거는 아니다.

## 참고

- [VS Code Extension Host](https://code.visualstudio.com/api/advanced-topics/extension-host)와 [호스트 재시작 구현](https://github.com/microsoft/vscode/blob/main/src/vs/workbench/services/extensions/common/abstractExtensionService.ts)
- [Codex app-server 프로토콜](https://github.com/openai/codex/blob/main/codex-rs/app-server/README.md)과 [TUI 세션 연결 구현](https://github.com/openai/codex/blob/main/codex-rs/tui/src/app/session_lifecycle.rs)
- [Ports and Adapters](https://alistair.cockburn.us/hexagonal-architecture)

VS Code와 Codex의 소스는 호스트 수명주기와 재연결의 책임을 비교하는 자료로 읽었다. 이번 구현은 그 코드의 이식 없이 기존 WWW 모듈을 수정했다. 각 저장소의 공개 라이선스는 VS Code MIT, Codex Apache-2.0이다. [VS Code 라이선스](https://github.com/microsoft/vscode/blob/main/LICENSE.txt) · [Codex 라이선스](https://github.com/openai/codex/blob/main/LICENSE)

## 기존 기능 기준과 검증 연결

- 저장 대화 재개는 기존 명세의 호스트 원장과 탭 경계를 따른다. 이번 후보에서 실제 Electron과 Codex를 재시작해 두 턴을 복원하고 다른 탭의 사건에서 분리되는지 확인했다. [대화 재개 작업](../../Chat/006-오픈소스%20채팅%20뼈대와%20Native%20대화%20재개%20통합/work.json)
- 명령 카드와 상단 작업 상태는 각각 기존 기능 기준을 유지한다. 명령 카드 검사에서 발견한 바깥 탭 표면의 스크롤만 제거하고, 카드 접기·원문 복사·본문 스크롤은 같은 검사로 다시 확인했다. [명령 카드 작업](../../Chat/010-명령%20카드%20구조화%20출력%20가독성/work.json) · [상단 상태 작업](../../Chat/038-대화%20상단%20작업%20상태%20표시/work.json)
- 작업별 TEST의 공식 시도와 화면이 관측한 실행은 기존 기준대로 구분한다. 대시보드와 CLI가 공통으로 쓰는 증거 판정에 최신 시도 선택을 포함했고, 화면의 읽기 한도와 미수집 상태는 유지했다. [작업별 검증 근거](../../Chat/032-작업별%20테스트%20검증%20근거%20연결/work.json) · [검증 입력 범위](../../Workflow/027-검증%20입력%20분리와%20읽기%20전용%20빌드/work.json)
- 닫힌 #127에서 요구한 명령 카드의 열기·복사·본문 스크롤을 Electron에서 다시 확인했다. #135는 별도의 디자인 개편 요구가 열린 상태이며 이 작업은 그중 현행 Workbench·읽기 동작을 보존하는 범위다. [명령 카드 이슈 #127](https://github.com/Woo-JongHo/www/issues/127) · [채팅 디자인 이슈 #135](https://github.com/Woo-JongHo/www/issues/135)
- 닫힌 #143의 작업판 범위에 연결해 대화 분리, 바인딩 복원, 고정 검증 영역과 다음 Native 입력을 대조했다. 이번 검증의 범위는 작업판 변경의 회귀 확인이다. [작업판과 하네스 이슈 #143](https://github.com/Woo-JongHo/www/issues/143) · [게시된 통합 기록](https://github.com/Woo-JongHo/www/blob/4f42f4cd30007f58304d100ac879addd2968b1bc/docs/work/Native/027-%EC%B5%9C%EC%8B%A0%20main%20%ED%86%B5%ED%95%A9%20%EC%A4%80%EB%B9%84%EC%99%80%20PR%20%EB%B3%B4%EB%A5%98/commit.md)
