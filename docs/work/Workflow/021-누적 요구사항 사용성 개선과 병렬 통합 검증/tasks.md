# 원격 재개 계획

## 2026-12-01 통합 후보에서 다시 확인한 상태

[PR #114](https://github.com/Woo-JongHo/www/pull/114)의 후보 `1bf07d87`에서 공식 `assessWork`로 지정된 12개 원장과 이 세션 원장을 읽었다. 12개 중 원장에 저장된 상태는 완료 8건, 검증 중 4건이다. 환경과 소스 지문 변경, 기존 원문 부재로 이 격리 트리에서 현행 유효한 필수 기준은 0개였다. 이 세션의 현행 유효 기준도 0/4다. 별도로 실행한 Electron 검증과 저장된 원장의 현재 적용성을 구분한다.

| 이슈 | 최근 확인 결과 | 남은 확인 |
|---|---|---|
| [#25 모니터와 입력](https://github.com/Woo-JongHo/www/issues/25) | macOS Electron의 기본 스킬 다섯, 상세 역할 둘과 스킬 여섯, 두벌식 OS 입력 경로와 합성 Native 수신을 확인했다. | 공식 원장 연결과 최종 수용을 확인한다. |
| [#26 첫 응답 122초](https://github.com/Woo-JongHo/www/issues/26#issuecomment-7299892298) | 현행 접수 전후 두 구간을 따로 확인했다. 사용자 결정에 따라 과거 원인을 미확정으로 기록하고 이슈를 종료했다. | 새 지연이 관측될 때 같은 요청의 순번과 구간별 시각을 수집한다. |
| [#27 긴 대화 입력](https://github.com/Woo-JongHo/www/issues/27) | 표시 Electron에서 긴 대화를 복원하고 스트리밍 입력 p95 50ms 목표를 확인했다. macOS 두벌식과 여러 줄 붙여넣기를 추가로 관찰했다. | 전체 표본의 성능 경계, 실기와 공식 근거를 확인한다. |
| [#28 Windows 실행과 입력](https://github.com/Woo-JongHo/www/issues/28) | 최신 후보에 Windows x64 자동 검사와 패키징을 올렸다. 기존 호스트의 로그인 세션과 현재 실기 접근 제약을 확인했다. | 결합 후보 Windows CI와 로그인 데스크톱에서 실제 두벌식 입력을 확인한다. |
| [#24 세션 마감](https://github.com/Woo-JongHo/www/issues/24) | 실제 Electron의 전체 보드, 다중 프로젝트와 640px 상세를 확인했다. | 하위 항목과 원장의 현재 적용성, 앱 보고서까지 대조한 뒤 판정한다. |

## 2026-11-29 원격 기본 브랜치의 재개 판단

통합 PR #92 병합본 `2188e93`의 별도 작업 트리에서 이전 표의 12개 원장과 이 세션의 원장을 `assessWork`로 읽었다. 12개 중 저장 상태가 `done`인 작업은 8개이고 `verifying`은 4개다. 당시 저장된 완료 이력은 보존한다. 이 새 작업 트리에는 이전 기기의 증거 원문을 옮기지 않았으며, 현재 적용 가능한 필수 증거는 12개 작업과 세션 원장 모두 0건이었다. 판정 사유는 실행 환경 지문 변경, 일부 소스 변경과 원문 부재였다. 검증 이력의 저장 상태와 현재 적용성은 각 열에서 따로 읽는다. [병합 PR #92](https://github.com/Woo-JongHo/www/pull/92) · [이전 마감 기록](https://github.com/Woo-JongHo/www/issues/24#issuecomment-7118781671)

| 남은 항목 | 이번 트리의 현재 근거 | 다음 판정 |
|---|---:|---|
| [#25 실시간 모니터와 입력](https://github.com/Woo-JongHo/www/issues/25) | 0/12 | macOS 모니터 계약 대조와 합성 입력 회귀를 새 후보에서 확인한다. Windows 실기와 최종 독립 검토가 필요한 수용 기준은 유지한다. |
| [#26 첫 응답 122초](https://github.com/Woo-JongHo/www/issues/26) | 0/4 | 현행 계측에서 접수 전과 접수 후 대기를 분리한다. 과거 RPC·화면 타임라인이 회수될 때만 당시 원인을 판정한다. |
| [#27 긴 대화 입력](https://github.com/Woo-JongHo/www/issues/27) | 0/14 | 표시 Electron에서 긴 대화 복원 뒤 대기·스트리밍·휠을 각각 측정한다. 실물 IME 결과는 합성 입력과 구분한다. |
| [#28 Windows 실행과 입력](https://github.com/Woo-JongHo/www/issues/28) | 0/8 | 이번 구현에서 제외한다. 로그인 데스크톱의 실물 입력 결과는 해당 이슈에서 이어간다. |
| [#24 세션 마감](https://github.com/Woo-JongHo/www/issues/24) | 0/4 | 최신 결합 후보에서 12개 원장과 실제 앱 대시보드 및 앱 보고서를 대조한다. 후속 PR의 개별 검증 결과를 결합 트리의 근거로 자동 승격하지 않는다. |

두 작업 묶음의 범위와 우선순위는 GitHub에 기록했다. 다음 실행에서 확인할 내용은 최신 후보의 공식 증거 적용성과 Windows 제외 범위의 남은 실제 검증이다. [첫 묶음](https://github.com/Woo-JongHo/www/issues/24#issuecomment-7252010715) · [후속 묶음](https://github.com/Woo-JongHo/www/issues/24#issuecomment-7252089149)

## 2026-11-24 결합 후보의 과거 작업 계획과 칸반

GitHub 이슈 #24가 1차 마감의 정본이다. 아래 12건은 이슈에서 지정한 작업이다. 1차 시점에 7건이 완료됐고 #29 병합 뒤 완료 이력은 8건이 됐다. 표의 두 수치는 결합 후보 `8ca894c94b4f3b0b2280e9a798c6d0b620f77391`을 별도 체크아웃에서 읽은 결과다. 원장 통과는 저장된 필수 기준 수이고 현행 유효는 이 트리에서 공식 `assessWork`가 수용한 필수 기준 수다. 작업별 기준 원문과 전체 지문은 각 원장으로 연결한다. Workflow/005의 칸반 상세는 실행 파일 확인 범위 때문에 AC-1·4 미평가, 현재 유효 2/4를 표시한다.

| 작업 | 원장 UUID | 저장 상태 | 원장 통과 | 현행 유효 | 완료 근거 또는 남은 행동 |
|---|---|---|---:|---:|---|
| [Chat/003](../../Chat/003-Native%20%EC%8B%A4%EC%8B%9C%EA%B0%84%20%EC%9E%91%EC%97%85%20%ED%9D%90%EB%A6%84%EA%B3%BC%20%EC%82%AC%EC%9A%A9%EB%9F%89/work.json) | `work-005bdf73-4e11-441b-a485-51468cc8acf4` | done | 7/7 | 0/7 | 완료 원문 #41 |
| [Chat/006](../../Chat/006-%EC%98%A4%ED%94%88%EC%86%8C%EC%8A%A4%20%EC%B1%84%ED%8C%85%20%EB%BC%88%EB%8C%80%EC%99%80%20Native%20%EB%8C%80%ED%99%94%20%EC%9E%AC%EA%B0%9C%20%ED%86%B5%ED%95%A9/work.json) | `work-baa0963b-ea71-48e7-a34f-0d229ba704b1` | done | 4/4 | 0/4 | 완료 원문 #41 |
| [Chat/008](../../Chat/008-%EC%98%A4%ED%94%88%EC%86%8C%EC%8A%A4%20%EC%B1%84%ED%8C%85%20%EB%BC%88%EB%8C%80%20%EB%8F%84%EC%9E%85%20%EB%B9%84%EA%B5%90/work.json) | `work-029fb7e2-61fa-4014-9362-5e915ab13197` | done | 3/3 | 0/3 | 완료 원문 #41 |
| [Workflow/009](../../Workflow/009-JavaScript%20%EC%A0%84%EC%B2%B4%20TypeScript%20%EC%9D%B4%EA%B4%80/work.json) | `work-62c5ae92-bd4f-4b0c-8ad3-f38c4424308e` | done | 3/3 | 0/3 | 완료 원문 #41 |
| [Workflow/019](../../Workflow/019-%EB%B6%84%EC%97%85%20%EA%B3%84%EC%95%BD%EA%B3%BC%20%EC%99%84%EB%A3%8C%20%EA%B2%8C%EC%9D%B4%ED%8A%B8%20%EA%B0%95%ED%99%94%20%EB%B0%8F%20%EC%83%81%ED%83%9C%EB%8F%84%20%EC%97%B0%EA%B2%B0/work.json) | `work-048bfa71-3960-4ad0-a8fe-e6217100d6df` | done | 10/10 | 0/10 | 완료 원문 #41 |
| [Workflow/023](../../Workflow/023-%EC%84%A0%ED%83%9D%20%EB%9D%BC%EC%9D%B4%EB%B8%8C%EB%9F%AC%EB%A6%AC%20%EC%9E%94%EC%97%AC%20%EC%9D%98%EB%AF%B8%2018%EB%AC%B8%EA%B5%AC%20%EA%B5%90%EC%A0%95/work.json) | `work-2edb1795-1f7b-4982-a849-e3caa6926426` | done | 3/3 | 0/3 | 완료 원문 #41 |
| [Workflow/024](../../Workflow/024-BoxBox%20%EC%99%B8%EB%B6%80%20%EA%B2%80%EC%82%AC%20%EB%B6%84%EB%A6%AC%EC%99%80%20Reports%20%EA%B3%B5%EC%8B%9D%20%EA%B2%80%EC%A6%9D%20%EB%B3%B5%EA%B5%AC/work.json) | `work-cb37dec0-d30f-4c2e-b69f-ddb7734e5f54` | done | 3/3 | 0/3 | 완료 원문 #41 |
| [Workflow/005](../../Workflow/005-Skills%20%EB%9D%BC%EC%9D%B4%EB%B8%8C%EB%9F%AC%EB%A6%AC%20%ED%95%9C%EA%B5%AD%EC%96%B4%20%EB%8C%80%EC%B2%B4/work.json) | `work-f40cbde5-04ba-4e0a-9c8b-e604be629328` | done | 4/4 | 4/4 | 교정 및 독립 검토 #37 · 이슈 #29 종료 |
| [Chat/007](../../Chat/007-%EC%8B%A4%EC%8B%9C%EA%B0%84%20%EC%84%B8%EC%85%98%20%EB%AA%A8%EB%8B%88%ED%84%B0%EC%99%80%20%EC%B1%84%ED%8C%85%20%EA%B0%80%EB%8F%85%EC%84%B1/work.json) | `work-eed41da3-f22e-4fb9-b9df-9a1a7d76c44f` | verifying | 10/12 | 1/12 | 실시간 모니터 #46, Mac 한 번 전송 #45. Windows 입력 인계 #25 |
| [Chat/012](../../Chat/012-%EC%8A%A4%ED%81%AC%EB%A1%A4%EA%B3%BC%20%EC%B2%AB%20%EC%9D%91%EB%8B%B5%20%EB%B0%8F%20%EC%A7%84%ED%96%89%20%EC%84%A4%EB%AA%85%20%EA%B0%9C%EC%84%A0%20%EB%85%BC%EC%9D%98/work.json) | `work-632e43ce-dcb8-4726-ad34-8fe85034b6fd` | verifying | 3/4 | 0/4 | 계측 3/12→12/12. 과거 122.414초 원인 미확정 #26 |
| [Chat/014](../../Chat/014-%EB%8C%80%ED%99%94%20%EB%8B%A8%EC%9D%BC%20%EC%8A%A4%ED%81%AC%EB%A1%A4%EA%B3%BC%20%EC%B9%B4%EB%93%9C%20%ED%8E%BC%EC%B9%A8%20%EB%B0%8F%20%EC%84%B1%EB%8A%A5%20%EA%B0%9C%EC%84%A0%20%EB%AA%85%EC%84%B8/work.json) | `work-2d8887e6-0a74-40e4-8dc7-f000f8b3b118` | verifying | 10/14 | 0/14 | 표시 창 스트리밍 입력 측정 #43. IME·Steer·탭 격리 #27 |
| [Development/001](../../Development/001-Mac%EA%B3%BC%20Windows%20%EC%8B%A4%EC%82%AC%EC%9A%A9%20%EB%B0%8F%20%EA%B2%80%EC%A6%9D%20%EC%8B%A0%EB%A2%B0%EC%84%B1%20%EC%99%84%EC%84%B1/work.json) | `work-e9007dfb-f546-426b-88c6-58174641acc8` | verifying | 7/8 | 0/8 | Windows 두벌식 실기 인계 #28. Mac 시험 기록 #45 |

### 작업 소유와 검증 순서

| 단위 | 담당과 수정 범위 | 의존성 및 제외 범위 | 판정 |
|---|---|---|---|
| #43 · #27 | Codex, 완료 카드 비교·측정 도구 | #44와 같은 renderer는 통합 담당이 결합. 표시 창 입력·스크롤과 스트리밍 분리 | 같은 fixture 기준·후보 각 3회에서 전송·휠 경계 비교 |
| #44 · #26 | Codex, Native 시각과 renderer 이벤트 | #43과 공용 renderer 결합. 당시 개인 대화 원문 제외 | 실제 Electron에서 순번 일치, 과거 공백은 당시 원장으로만 판정 |
| #45 · #25·28 | Codex, 입력 조합 및 키 처리 | #44와 공유 검사 스크립트를 통합. Windows 실기는 사용자 소유 | Mac 두벌식 한 번 전송, 반복·취소·Shift와 fixture 전송 횟수 |
| #46 · #25 | Codex, 모니터 판정·화면 관찰 및 증거 등록 | #39 판정기와 공용 화면 입력이 선행 | 실제 보이는 다섯 스킬·역할/스킬 여덟 정의와 상태를 대조 |
| #24 · Workflow/021 | 통합 담당 Codex, 결합·공유 생성물·세션 원장 | 각 작업의 개인 입력·타 OS 결과·완료 상태는 해당 소유자가 결정 | 결합 검사, 12개 원장 해시·현행 판정, 실제 칸반 상세와 보고서 대조 |

독립 검토자는 저작 뒤 읽기 전용으로 배정한다. #44의 Claude 제공량 소진 시 대체 모델 `gpt-6.1-terra`의 통과 기록을 회수했다. 합성 Native와 주입 하네스, 실제 사용자가 실행한 OS 검사는 각각의 원문에 범위가 표시된다.

### 기존 관계의 인계

아래 작업들은 통합 원장에 이미 연결된 다른 UUID다. 개별 작업 담당과 미결 범위는 각 원장·기존 실행 계획에 있고, #24의 12건 집계에는 포함하지 않는다.

| 기존 작업 | 원장 UUID | 결합 후보 저장 상태 |
|---|---|---|
| [Chat/005](../../Chat/005-Skills%EC%99%80%20Hook%20%ED%99%9C%EB%8F%99%20%EC%82%AC%EC%9D%B4%EB%93%9C%EB%B0%94/work.json) | `work-16362e60-e269-4d5d-bf38-2869496efd2c` | done |
| [Chat/013](../../Chat/013-%EC%98%A4%EB%A5%B8%EC%AA%BD%20Agent%EC%99%80%20WWW%20Skills%20%EB%B0%8F%20Hook%20%ED%91%9C%EC%8B%9C%20%EB%85%BC%EC%9D%98/work.json) | `work-64677750-337f-4488-a503-4e0265356bf5` | verifying |
| [Chat/015](../../Chat/015-WWW%20%EC%8A%A4%ED%82%AC%20%EB%8B%A8%EA%B3%84%EC%99%80%20Plan%20%EB%B0%8F%20Progress%20%EA%B4%80%EC%B8%A1%20%EB%88%84%EB%9D%BD/work.json) | `work-36d312bc-a767-4e3e-a581-01898b35f75f` | verifying |
| [Ecosystem/001](../../Ecosystem/001-WWW%20%EC%83%9D%ED%83%9C%EA%B3%84%20%EB%85%B8%EB%93%9C%20%ED%83%90%EC%83%89/work.json) | `work-566dd8f2-1121-4ae7-8c98-182283693c92` | verifying |
| [Ecosystem/002](../../Ecosystem/002-%EC%BD%94%EB%93%9C%20%EA%B8%B0%EB%B0%98%20%EC%95%84%ED%82%A4%ED%85%8D%EC%B2%98%20%EC%84%A4%EA%B3%84%EB%8F%84%EC%99%80%20%EA%B3%84%EC%B8%B5%ED%98%95%20Node%20%EA%B7%B8%EB%9E%98%ED%94%84/work.json) | `work-9727de0a-072d-47d9-874c-cf79b3de8526` | verifying |
| [Ecosystem/005](../../Ecosystem/005-%EC%A4%91%EC%95%99%20%EC%A7%80%EB%8F%84%20%EC%A4%91%EC%8B%AC%EC%9D%98%20%ED%83%90%EC%83%89%EA%B3%BC%20%EC%84%A0%ED%83%9D%20%EC%9A%94%EC%95%BD/work.json) | `work-2654a232-11a8-40a3-907d-edad8ec066b4` | verifying |
| [Home/001](../../Home/001-%EC%97%85%EB%AC%B4%20%EC%A7%84%EC%9E%85%EC%A0%90%EA%B3%BC%20%ED%83%90%EC%83%89%20%EA%B5%AC%EC%A1%B0%20%EC%97%B0%EA%B5%AC/work.json) | `work-6825661e-9d06-4364-82fe-b612365a0072` | done |
| [Home/002](../../Home/002-RPA%20%ED%94%84%EB%A1%9C%EC%A0%9D%ED%8A%B8%EC%99%80%20WWW%20%EC%A7%84%EC%9E%85%20%EB%B0%8F%20%EA%B3%B5%ED%86%B5%20%EB%A9%94%EB%89%B4/work.json) | `work-4573f7d4-62eb-4e72-9985-62994c1b30a8` | verifying |
| [Home/003](../../Home/003-%ED%94%84%EB%A1%9C%EC%A0%9D%ED%8A%B8%20%ED%83%90%EC%83%89%EA%B3%BC%20%EC%84%B8%EC%85%98%20%EB%AA%A8%EB%8B%88%ED%84%B0%EB%A7%81%20%EB%A9%94%EB%89%B4%20%EA%B0%9C%ED%8E%B8/work.json) | `work-0e282d77-1c00-4663-8860-483d28148f74` | verifying |
| [Home/004](../../Home/004-%EC%B9%B8%EB%B0%98%20%EC%9E%91%EC%97%85%20%EC%83%81%EC%84%B8%EC%99%80%20%EA%B3%84%ED%9A%8D%20%EB%B0%8F%20%EA%B2%80%EC%A6%9D%20%EA%B7%BC%EA%B1%B0%20%EC%97%B0%EA%B2%B0/work.json) | `work-84cda38b-7265-40d7-bf47-5a22ece1b3a2` | verifying |
| [RPA/001](../../RPA/001-%EA%B3%B5%ED%86%B5%20%EC%A0%88%EC%B0%A8%EC%99%80%20%ED%91%9C%EC%A4%80%20%ED%95%98%EB%84%A4%EC%8A%A4%20%EB%B0%8F%20%ED%94%84%EB%A1%9C%EC%A0%9D%ED%8A%B8%20%EA%B3%B5%EA%B0%84/work.json) | `work-f5711e8a-33a0-41da-9f07-e2e956a43219` | ready |
| [Release/001](../../Release/001-%EC%BB%A4%EB%B0%8B%20%EB%B2%84%EC%A0%84%EA%B3%BC%20%EB%A6%B4%EB%A6%AC%EC%A6%88%20%EB%B0%8F%20CI%20CD%20%EA%B5%AC%EC%B6%95/work.json) | `work-403b8e0b-7859-4166-9ded-11b991069ff8` | in_progress |
| [Reports/001](../../Reports/001-%EC%9E%91%EC%97%85%20%EC%A2%85%EB%A3%8C%20%EB%B3%B4%EA%B3%A0%EC%84%9C%EC%99%80%20%EC%95%B1%20%EB%A6%AC%ED%8F%AC%ED%8A%B8/work.json) | `work-82e8475f-380f-460c-9cd2-5bbef0126625` | done |
| [Reports/002](../../Reports/002-%EB%8F%85%EC%9E%90%EC%9D%98%20%ED%8C%90%EB%8B%A8%EC%9D%84%20%EB%8F%95%EB%8A%94%20%EB%B3%B4%EA%B3%A0%EC%84%9C%20%EC%96%91%EC%8B%9D/work.json) | `work-fc3f6aea-c842-45f3-821b-5fc448809d35` | done |
| [Reports/003](../../Reports/003-%EC%B0%B8%EC%A1%B0%20HTML%20%EA%B8%B0%EB%B0%98%20%ED%95%9C%20%ED%8E%98%EC%9D%B4%EC%A7%80%20%EB%B3%B4%EA%B3%A0%EC%84%9C%20%EC%96%91%EC%8B%9D%20%EB%B3%80%EA%B2%BD%20%EB%AA%85%EC%84%B8/work.json) | `work-dc931897-564a-4b95-a8c5-a23d7b03a8a3` | done |
| [Workflow/010](../../Workflow/010-BoxBox%20%EC%A0%80%EC%9E%91%EA%B3%BC%20%EC%A0%84%EC%B2%B4%20%EB%B3%80%EA%B2%BD%20%EA%B2%80%EC%A6%9D/work.json) | `work-238ce4c1-73e8-4409-a2a3-09a263177210` | verifying |
| [Workflow/016](../../Workflow/016-%EB%AA%85%EC%84%B8%20%EA%B2%80%ED%86%A0%EC%99%80%20%EA%B0%9C%EB%B0%9C%20%EB%8F%84%EA%B5%AC%20%EC%B6%9C%EC%B2%98%20%ED%95%98%EB%84%A4%EC%8A%A4/work.json) | `work-370f0fe9-8596-4475-b62b-7b7c70992a34` | verifying |
| [Workflow/020](../../Workflow/020-%EC%82%AC%EC%9A%A9%EC%9E%90%20%EC%97%AC%EC%A0%95%EA%B3%BC%20%EC%B9%B8%EB%B0%98%20%EC%9D%B8%EA%B3%84%EB%A5%BC%20%EA%B0%9C%EB%B0%9C%20%EC%8A%A4%ED%82%AC%EC%97%90%20%EC%97%B0%EA%B2%B0/work.json) | `work-d43bfed7-e705-4c22-aceb-f00dc1ede0b8` | done |

<details>
<summary>2026-11-16~19 당시 인계 및 계획</summary>

## 2026-11-23 이슈와 대시보드 재검증

완료 보고서 식별자는 보고서를 저장한 빌드의 판단을 가리킨다. 최신 복구 검사와 원격 상태는 아래 후속 진행에 기록한다.

- GitHub #2 `Chat/015`는 작업 원장 합계가 32MiB를 넘는 프로젝트도 읽도록 한도를 64MiB로 조정했다. `/plan <작업 UUID>`로 명시한 현재 계획을 연결하고, 거절된 추가 지시를 제외하며 복수 후보는 화면에 표시한다. 수용 기준 여덟 개, 실제 모델·Electron 검사, 독립 검토를 통과했다. 완료 보고서 `report-b4c45b34-dd7e-4d79-abb9-30d95c1ea0a4`.
- GitHub #3 `Chat/018`은 목록에서 빠진 현재 모델을 표시한다. GitHub #4 `Chat/017`은 이력 절단 뒤 현재 Native 연결·턴, 중단 결과, 열린 승인 요청을 유지한다. 실제 Electron·Codex CLI와 독립 검토를 통과했다. 완료 보고서 #3 `report-91a787bd-aba6-42a3-a356-93e4fc9f3c4e`, #4 `report-fc48a798-f40e-4a5a-b2a3-d3b30f661a21`.
- GitHub #5 `Chat/016`은 `/theme` 선택, 기본 테마, 저장 실패와 새 탭·재시작 복원을 Electron과 독립 검토로 확인했다. 완료 보고서 `report-1c29247a-15a4-430a-a1f0-3bf59b8f65fe`.
- 홈 상세 `Home/004`의 앱 검사는 통과했다. 앞선 독립 검토에서 앱 검사와 독립 검토를 요구하는 기준의 시점 표기를 지적했다. 현재 재검증과 독립 검토를 같은 원장에 결속한다. 공용 소스 변경 이후 `Home/002`와 `Home/003`도 재검증한다.
- 초기 점검에서 `Workflow/025`는 실제 실행 단계의 권한 대조와 이전 요청의 검토 재사용을, `Workflow/016`은 512KiB를 넘는 검토 입력 처리를 보완 대상으로 확인했다.
- 아래의 검증 12건, `Chat/013` 독립 검토, `Workflow/010` 완료 판정, 별도 수정 4건도 계속 추적한다.

### 후속 진행

- 개발 루프의 첫 [PR #7](https://github.com/Woo-JongHo/www/pull/7)을 원격 `main`의 `8d3dab3b1925ea45d422cd18ef8e6341b2200ea0`으로 병합했다. [원격 CI](https://github.com/Woo-JongHo/www/actions/runs/45073750613)가 기록한 결합 트리 `da25a2d3be4389db888e43f50e6edac50172f111`와 실제 병합 트리가 일치했다. 별도 worktree에서 CI 실행 조건과 검증 증거·명령 종료의 구분을 검증했다. PR #6은 열려 있고 제품 이슈 #2–#5의 PR은 별도로 진행한다.
- 제품 이슈 #3은 [PR #9](https://github.com/Woo-JongHo/www/pull/9)에서 기준 3개, 실제 Electron·Codex와 독립 검토를 통과했다. 완료 보고서는 `report-283d78ee-e3d2-4045-b9db-102bd934f880`이다. [최종 CI](https://github.com/Woo-JongHo/www/actions/runs/45076724501)의 트리와 일치하는 `7984b1066175fc286a95f4045b35560a51a33c5d`으로 병합했고 GitHub 이슈 #3의 닫힘을 확인했다.
- 제품 이슈 #5는 [PR #10](https://github.com/Woo-JongHo/www/pull/10)에 연결했다. 실제 Electron에서 31개 확인을 수행했고 기준 4개, 독립 검토와 완료 보고서 `report-48e654ae-31df-4a45-afa1-31ef38236fdc`가 유효하다. [최종 CI](https://github.com/Woo-JongHo/www/actions/runs/45077419085)와 같은 트리 `3f9b46797f1786f26c0f2480e3cf2432893641c6`로 원격 `main`에 병합했으며 GitHub 이슈 #5의 닫힘을 확인했다.
- 개발 루프 첫 병합 직후 `main` 검사는 앱 빌드 준비 훅의 5초 제한으로 중단됐다. [PR #8](https://github.com/Woo-JongHo/www/pull/8)에서 같은 지연을 재현하고 수정한 뒤 배포 정책 검사 5개, 독립 검토와 [원격 CI](https://github.com/Woo-JongHo/www/actions/runs/45075717265)를 통과했다. 원격 `main`에 `923b8128c594c134d33d4201a7ce50f77f00ead2`으로 병합했고 실제 트리가 CI 트리와 일치했다.
- 현재 Claude CLI의 사용량 소진과 인증·실행 오류를 분리한 [PR #12](https://github.com/Woo-JongHo/www/pull/12)를 병합했다. 정책상 Terra 인계의 실제 읽기 전용 검토와 완료 보고서 `report-6fac393e-8a65-42e1-b534-579c6404a1bc`를 확인했다. [최종 CI](https://github.com/Woo-JongHo/www/actions/runs/45080804036)의 결합 트리와 원격 `main` 병합 트리가 일치했다.
- GitHub #4 [PR #11](https://github.com/Woo-JongHo/www/pull/11)의 최종 제품 후보는 Electron·실제 Codex의 스트리밍과 중단 검증을 포함한 기준 3개와 독립 검토를 통과했다. 완료 보고서는 `report-eeb419e1-8754-4ac6-87b2-55c3644b5f69`다. [최종 CI](https://github.com/Woo-JongHo/www/actions/runs/45082845766)가 실행한 Git 트리와 같은 `32c677e44199f547f8c7120e8890ad198b33279a`로 병합했고 GitHub 이슈 #4의 닫힘을 확인했다.
- GitHub #2는 별도 worktree에서 기준 8개, 실제 Electron과 Codex의 단계·계획·공식 하네스 영수증 및 독립 검토를 통과했다. 완료 보고서는 `report-cf13aedf-d772-4bc1-8f07-f080481efcf9`다. [PR #14](https://github.com/Woo-JongHo/www/pull/14)의 실제 CI 트리와 일치하는 `d812ac0335ae4957c7b03190e6e1c4cfcf38c7d1`로 병합했고 GitHub 이슈 #2의 닫힘을 확인했다.
- `main` 패키징의 ASAR 경로 실패를 실제로 재현하고 [PR #13](https://github.com/Woo-JongHo/www/pull/13)으로 분리했다. 현재 후보의 깨끗한 격리 macOS arm64 패키지에서 ZIP 체크섬과 내부 빌드 식별·manifest가 일치했다. 실제 CI 체크아웃의 부모와 결과 트리까지 대조한 뒤 `bc00e59d11332a27c5cfef9e3b41c28fa567c773`으로 병합했다.
- [PR #15](https://github.com/Woo-JongHo/www/pull/15)는 같은 작업 UUID에서 새 요청과 실행 권한을 이어가는 공식 계약을 추가했다. 실제 Codex 호스트에서 현재 요청 ID만 승인된 경로를 수정했고, 이전 ID는 실행 전에 거부됐다. 보고서는 `report-5a058e1f-85b8-49d2-b3da-202845ae78d5`다.
- [PR #16](https://github.com/Woo-JongHo/www/pull/16)은 main의 릴리즈 검사 중복을 제거했다. [실제 main 실행](https://github.com/Woo-JongHo/www/actions/runs/45086710630)은 두 번째 시도에서 패키징·소스 정책·타입·제품 테스트·빌드를 각 한 번 실행하고 ZIP을 올렸다. 최초 시도의 Native 테스트 5초 타임아웃 원문도 보존했다. 검증·패키징 구간의 두 실행 관측값은 이전 9분 37초, 이번 성공 시도 5분 9초였다.
- [PR #17](https://github.com/Woo-JongHo/www/pull/17)은 두 provider의 기준 원문·명세·검증 문서 결속과 대체 검토의 512 KiB 선택을 구현했다. 공식 세 기준과 독립 검토 보고서 report-572aa260-4a9d-42de-9c2f-89d130dcdcaa를 통과했고 PR 결합 트리를 검사해 dbc6a067292c89284771e652a9b0d25e2df0f574에 병합했다. [main CI 및 ZIP](https://github.com/Woo-JongHo/www/actions/runs/45089705554)을 확인했다.
- [PR #18](https://github.com/Woo-JongHo/www/pull/18)은 두 복원 큐 테스트의 외부 시간 제한을 지정했다. 첫 PR CI가 찾은 생성 설계도 차이를 반영한 뒤 현행 구조 검사와 결합 트리 CI를 통과해 8b5fa243b1b190452324a530ee30325f0bc89b49로 병합했다.
- [PR #19](https://github.com/Woo-JongHo/www/pull/19)은 분업의 현재 검증과 완료 저장 판정을 공용 규칙으로 연결했다. 집중 테스트 42개, 별도 분업 검사, 엄격한 타입·구조 검사 및 Claude Opus 읽기 전용 검토를 통과했다. 공식 완료 보고서는 `report-b09e98b5-eab1-4e65-8776-e832e0781fd9`다. [결합 트리 검사](https://github.com/Woo-JongHo/www/actions/runs/45095788301)와 실제 병합 트리를 대조해 `d294bb204b9d5a4b801ccf1748852d13a602a614`로 병합했다.
- [PR #20](https://github.com/Woo-JongHo/www/pull/20)은 Native 명령의 명시 실패와 대체 활동 보기의 사건 갱신을 고친다. 최신 main을 통합한 뒤 해당 검증 입력의 식별값과 완료 보고서가 그대로인 것을 확인했다. 같은 제품 검증을 재실행하지 않았다. [결합 트리 검사](https://github.com/Woo-JongHo/www/actions/runs/45096442606)는 기존 원장 fixture 경합으로 첫 실패 뒤 같은 head의 두 번째 시도에서 통과했다. 실제 병합 트리와 대조해 `270e7d7e0cc070f12330b0a3e219649ab66df6d2`로 병합했다.
- [PR #21](https://github.com/Woo-JongHo/www/pull/21)은 기존 TERRA-02 테스트의 직접 원장 쓰기를 임시 파일 교체로 바꿨다. 집중 검사 34개와 타입·구조 검사, Opus 읽기 전용 검토 및 [결합 트리 검사](https://github.com/Woo-JongHo/www/actions/runs/45097742855)를 통과했다. 실제 병합 트리와 대조해 `489ab7fb6ec558e6ff2084752df800f1d4083116`로 병합했다.
- [PR #22](https://github.com/Woo-JongHo/www/pull/22)는 Ovis 고지를 번들에 넣는다. 실제 로컬 앱 내부에서 원문 1976바이트 일치를 확인했고 Opus 검토를 통과했다. 최신 main 합류 후 기존 검증 지문을 재확인했다. [결합 트리 검사](https://github.com/Woo-JongHo/www/actions/runs/45098493758)와 같은 트리로 `956b848fde782b91c22197717302f9141772c46e`에 병합했다. [main 산출물](https://github.com/Woo-JongHo/www/actions/runs/45099232114/artifacts/14784648562)을 내려받아 외부 아카이브와 내부 ZIP의 SHA-256 및 앱 안 고지 1976바이트의 원문 일치를 확인했다.
- [PR #23](https://github.com/Woo-JongHo/www/pull/23)은 기존 공개 설명의 첫 정식 완료를 Activity와 Agent Overview에 반영한다. 실시간 종료 상태 누락과 이후 과거 종료 이력도 확인했다. 집중 검사 485개, 현재 Electron 합성 IPC와 실제 Opus 독립 검토를 통과했다. [결합 트리 CI](https://github.com/Woo-JongHo/www/actions/runs/45100971964)를 통과해 같은 트리의 `b57c102b3e9a061135319d5d482ce356ae547c32`로 병합했다.
- 제품 관련 병합의 `main` CI 45083891998에서 검증, macOS arm64 ZIP 업로드를 확인했다. 받은 ZIP의 SHA256, 패키지 내부 빌드 정보와 매니페스트의 커밋이 `d812ac0335ae4957c7b03190e6e1c4cfcf38c7d1`에 일치한다.
- 기존 대시보드 검증 12건의 완료 항목은 `Chat/008`, `Workflow/009`, `Workflow/023`, `Workflow/024` 4건이다. `Workflow/009`의 소스 정책, 비교 테스트, 타입 검사, 빌드와 독립 검토의 보고서는 `report-d1d53172-cce4-44ae-80ea-a56b1ac13e71`다. `Workflow/023`은 원문 7개·문맥 92줄·의미 교정 18개, 201개 목록의 고정 출처·원문 식별값과 부모 권한·실패 이력을 확인했다. 완료 보고서는 `report-e8b8b5be-1af2-44a7-baba-3b99329b4b00`이다.
- `Workflow/005` 기준 2/4가 현재 유효하다. `Chat/003`의 활동·투영·계정 한도는 7/7, `Chat/006` 실제 Electron의 Native 대화·재연결은 2/4가 현재 유효하다. `Chat/006` 실제 실행은 `attempt-4086d93a-bd8a-4ab3-b747-16be7b8bf6d5`다.
- `Workflow/019`는 현재 기준 10/10을 통과했다. 독립 검토가 완료 뒤 원장 변경의 보고서 현재성 및 동일한 명령을 사용하는 분업 단위의 산출물 혼동 두 결함을 찾았다. 격리 worktree에서 두 재현을 확인했다.
- `Chat/008`은 보존 Git의 고정 참조 45개와 별도 라이선스를 새로 수집해 현재 기준 3/3을 확인했다. 독립 검토가 대화 전환 중 이전 탭의 늦은 원장 쓰기를 현재 제품 한계로 지적했다.
- `Workflow/024`는 Reports 세 UUID의 실제 Electron·Chrome과 Reports/001의 실제 모델을 다시 실행했다. 제품 기본 러너의 Bun 48개·Node 12개 파일, 등록 기준 및 독립 검토를 통과했다. 마감은 report-d5d938d9-fc0e-4a1a-8005-6ef932ee660f이며 첫 제품 실행의 2초 타임아웃 원문을 보존했다.


#### 대시보드 12건의 현재 증거

공식 완료는 7/12건이다. 아래 수용 기준 숫자는 `assessWork`가 현재 소스에 적용할 수 있는 증거를 센 것이다. 대시보드의 저장된 `passed` 개수는 확인 시점의 실제 적용성과 차이가 날 수 있다.

| 작업 | 현재 기준 | 완료에 남은 근거 |
| --- | --- | --- |
| Chat/003 | 7/7 | 완료. 현재 입력의 집중 검증, 실제 Electron 340px 모니터·초점·모션 축소 및 실제 설치 Native 읽기 원문을 확인했다. 설정 모델 수신과 합성 모델 전환을 구분했다. Opus `review-d58f2641`과 공식 완료를 통과했다. 보고서는 `report-a9ea7fe8-36bf-4d6b-a378-75fbd75a8bf0`이다. |
| Chat/006 | 4/4 | 완료. 최신 병합 수정이 적용된 현재 코드의 실제 Electron 247개, Ovis 고지·타입·번들·Native 모듈 집중 검사와 실행별 증거 복원을 확인했다. Opus `review-565c903d`과 공식 완료를 통과했다. 보고서는 `report-7a5dac1d-d95e-4e9f-9bad-04bc59742d2d`이다. |
| Chat/007 | 9/12 | 같은 소스의 실제 Electron 실행 두 건의 원문을 대조하고 집중 검사 459개와 작업 경로 렌더를 실행했다. 일곱 기준을 `attempt-bc8a3d33`에 연결했다. AC-05 실제 IME, AC-10 최종 수용, AC-11 원장의 기본 여섯 스킬과 Chat/013에서 확정한 기본 다섯·상세 여섯 스킬의 정합이 남아 있다. |
| Chat/008 | 3/3 | 완료. 복원 필터의 큐 재생 조건 14개와 실제 main ZIP의 Ovis 고지를 확인했다. Opus `review-5ec03ef1`과 공식 완료를 통과했다. 현재 보고서는 `report-ae116c40-003d-430a-ada5-cfa8543cfa3e`이다. |
| Chat/012 | 3/4 | 현재 Electron에서 사이드바·키보드 출력·Native 설명과 앱 관측을 다시 검증했다. 과거 원장 해시와 시각 필드는 로컬 후보에서 일치하지 않았다. 현재 비Git `git status` 종료 128과 Git 종료 0을 대조했으며 첫 응답 DOM은 8.4초·7.8초였다. 과거 122초는 재현되지 않았다. |
| Chat/014 | 10/14 | 현재 Electron의 휠·키보드·출력, 고정 상태줄, Mint 및 Steer 미지원·실패·턴 불일치·종료 경합·EOF의 원문과 새 초안 보존을 확인했다. 실제 Native의 최종 반영도 관측했다. 동등한 fixture 전후 p95는 스트리밍 24.7→12.4ms, 긴 이력 대기 13.7→16.1ms다. 대기 성능과 실제 한국어 IME가 남아 있다. |
| Development/001 | 5/8 | 실제 Electron·Native의 파일 도구와 허용·거절·중단, Opus 관측을 확인했다. 현재 소스로 중단과 입력 처리(`attempt-7ad6ac03`), 잠금 복구와 원장 일관성(`attempt-196d3d22`)을 다시 검증했다. Windows 패키지·Codex 실행과 양 OS의 실제 한국어 IME가 남아 있다. |
| Workflow/005 | 2/4 | 번역 186개 중 164개의 같은 바이트 전체 검토 기록을 회수했다. 추가 Opus가 다섯 파일을 읽고 네 파일에서 의미 결함을 확인했다. 교정은 별도 worktree에 반영했고 목록 201개 검사와 회귀 15개가 통과했다. 변경 문구 독립 재검토와 추가 전체 검토 17개가 남아 있다. Opus 사용량 제한 응답의 재개 시각은 11월 23일 15:40 KST다. |
| Workflow/009 | 3/3 | 완료. 현재 소스 정책·strict 타입·Electron 번들과 공식 `test:comparison`의 전체 `npm test`·Tauri UI 번들·Cargo 검사를 통과했다. Opus `review-ee7c3829`과 공식 완료를 통과했다. 보고서는 `report-9f0203bd-e221-4d93-a03c-131fd5cec69f`이다. |
| Workflow/019 | 10/10 | 완료. PR #19의 완료·분업 경계 수정과 기존 로컬 변경을 포함한 현재 입력으로 전체 검사와 상태도 Electron 검증을 실행했다. Opus `review-eac875c0`과 공식 완료를 통과했다. 현재 보고서는 `report-293e7d25-5918-47fb-b8d2-f268c89e7914`이다. |
| Workflow/023 | 3/3 | 완료 |
| Workflow/024 | 3/3 | 완료 |

- 2026-11-23 현재 Mac Electron과 테스트 입력 기록기를 서로 다른 두 격리 프로필에서 시작했다. Computer Use의 정확한 앱 경로와 고유 bundle의 창 연결이 각각 시간 초과했다. 관측기 시작을 확인했고 실제 한국어 입력 이벤트는 0건이었다. 테스트 프로세스는 종료했다. Chat/007·014와 Development/001의 실제 IME 기준은 보류한다. 원문은 `.www/evidence/dashboard-rollforward-20261123/mac-ime-ui-attempt.blob`이다.

Chat/003의 합산 검사는 저장소 전체 명령에서 150초 제한에 걸렸다. 이 시도가 기준 7개를 한꺼번에 덮어써 이전 집중 통과도 최신 판정에서 잠시 밀렸다. 현재에는 각 시도 범위와 실제 원문 지문을 대조해 집중 5개, Electron 1개와 실제 Native·타입·기존 빌드 증거 1개를 각각 등록했다.

#### 이전 후보에서 확인한 이력

- GitHub #2는 원장 파일당 8MiB까지 읽도록 보완했다. 실제 WWW 작업 83개를 수집했고 수집 문제는 0개였다. `/plan` 추가 지시의 접수 여부가 불명확하면 현재 계획 확인 불가를 표시한다. Electron에서 접수 미확인·수집 실패·이벤트 2,000개 절단·저장 대화 재개를 확인했다.
- #3은 압축의 응답, 시작 또는 완료가 2분간 확인되지 않을 때 같은 탭의 Native 연결을 종료하고 저장 대화를 다시 열도록 안내한다. #4는 재연결 경계에 실제 세션 ID를 보존한다. 집중 검사 217개, 실제 Electron의 모델 선택·압축·추가 지시·테마 적용과 재시작 복원을 통과했다. 최신 기준별 증거와 독립 검토는 각 작업 원장에서 확인한다.
- GitHub에서 #2–#5의 열린 상태를 확인했다. 게시할 수정 PR 본문에 해당 이슈의 `Closes #번호`와 작업 UUID, 최신 검증 근거를 적으면 기본 브랜치에 병합될 때 이슈가 닫히고 PR 연결이 남는다. 이 항목을 기록한 시점에는 원격 PR과 종료 이력이 없었다.
- 공용 테마 수정 이후 이슈 수용 기준 18개를 같은 소스에서 통과했다. #5는 좌우 채팅 패널과 명령 카드의 실제 색, 앱 재시작 복원을 확인했다. 네 이슈마다 독립 검토 결과와 저작 보고서를 같은 작업 UUID에 연결해 로컬 완료로 기록했다.

| GitHub | 로컬 작업 | 수용 기준 | 공용 테마 빌드의 완료 보고서 |
|---|---|---|---|
| #2 | `Chat/015` | 8/8 | `report-180909fb-d75d-434e-9448-5159a6b13272` |
| #3 | `Chat/018` | 3/3 | `report-d5d75e45-a2e5-410f-9cd6-b145c447a60b` |
| #4 | `Chat/017` | 3/3 | `report-018a2241-10a4-496e-852d-f9a05421aa39` |
| #5 | `Chat/016` | 4/4 | `report-f38735b1-3c6b-4246-a17d-530ae30aa3fb` |

- `Home/002`·`003`·`004`는 같은 공용 앱 소스에서 집중 검사, 실제 Electron과 독립 검토를 통과해 저작 보고서를 작성했다. 이후 공용 워크플로 소스가 변경되었으며 해당 소스를 입력으로 포함하는 작업은 현재 검증 적용성을 다시 확인한다.
- `Workflow/009`는 잠금 파일로 Tauri 스파이크의 로컬 의존성을 설치한 뒤 전체 비교 실행과 독립 검토를 통과했다. 완료 보고서 `report-20484380-6432-45a7-8f25-d43f2bf2ed02`.
- `Workflow/023`은 원본 지문 일곱 개, 변경 18문구의 재적용, 현재 파일 바이트 일치, 부모 UUID와 이전 실패 이력 보존을 별도 공식 명령으로 검사했다. 현재 inventory 201개의 원본 메타데이터와 원문 15개의 바이트·해시도 대조했다. 과거 원문 폴더를 읽으려던 대체 검토가 유효한 실행 영수증을 남기지 못해 완료 판정은 보류했다.
- `Chat/003`은 활동·투영 네 기준, `Chat/006`은 대화 재개와 상태 보존 두 기준, `Chat/014`는 명령 카드 네 기준에 현재 시도의 증거를 기록했다. `Chat/014`의 현재 성능 측정은 실행했고 동일 환경의 변경 전 기준값 대조는 남아 있다.
- `Workflow/019`의 구조도 입력과 검증 지문에서 BoxBox 임시 파일을 제외했다. 최신 소스에서 상태도·완료 경계 검사, 실제 Electron, `npm run check`가 통과해 기준 10개에 검사 근거를 연결했다. 현재 소스의 독립 검토와 완료 보고서가 남아 있다.
- `Workflow/025`는 현재 요청 ID를 검증 명령과 실행 기록에 연결한다. 실제 전달된 원문이나 실행 범위가 달라지면 같은 사건 ID의 재사용을 거부하고, 잠금 회수 전에 직접 실행한 자식 프로세스의 종료를 확인한다. 실제 자식 프로세스를 사용한 검사와 독립 검토를 통과했다. 현재 기준 2/2, 완료 보고서 `report-c0f37b30-1ade-4e56-a5ab-e710c0438c94`.
- `Workflow/016`의 대체 검토는 전체 소스 지문과 수용 기준 원문을 연결하며, 문서 쓰기만 허용된 후속 요청에서도 기존 구현과 집중 테스트를 우선 선택한다. 실제 프로젝트의 제한 입력은 524,237바이트였고 핵심 구현과 테스트가 포함됐다. 공식 검사와 독립 검토를 통과했다. 현재 기준 3/3, 완료 보고서 `report-771f2757-6761-4d34-9611-b25e60fe92d0`.
- 공용 실행 경로 보완 이후 이슈 원장을 다시 조회했다. 현재 유효한 수용 기준 증거는 #2 0/8, #3 0/3, #4 0/3, #5 4/4다. #2–#4는 기준 검사와 독립 검토의 재실행이 필요하며 #5에는 현재 문서 영향 검토와 독립 검토가 남아 있다.
- 원래 검증 목록 12건 중 현재 소스에서 완료 조건을 충족한 작업은 0건이다. `Workflow/005`의 기준 2/4는 유효하다. 다른 11건에는 소스 재검증, 누락 증거, 독립 검토 또는 환경 조건이 남아 있다. `Workflow/009`의 과거 완료 보고서도 현재 소스에는 적용되지 않는다.

## 2026-11-22 대시보드와 GitHub 이슈 검증 순서

현재 로컬 원장의 다음 단계와 실제 증거의 적용성을 같은 UUID에서 조회했다. 아래 목록은 이번 점검 시점의 작업이며 후속 변경은 각 원장이 소유한다.

- **검증 12건** `Chat/003`, `Chat/006`, `Chat/007`, `Chat/008`, `Chat/012`, `Chat/014`, `Development/001`, `Workflow/005`, `Workflow/009`, `Workflow/019`, `Workflow/023`, `Workflow/024`
- **공용 소스 변경 뒤 재확인 8건** `Chat/015`·`016`·`017`·`018`, `Home/002`·`004`, `Workflow/016`·`025`
- **독립 검토 1건** `Chat/013`
- **완료 판정 1건** `Workflow/010`

`Workflow/022`, `Ecosystem/001`·`002`·`005`는 독립 검토 결과에 따라 수정과 재검증이 필요하다. `Workflow/022`는 재사용 집중 테스트와 GUI 경합 검사를 통과했으며, 합본 선별 통합 전체와 현재 증거의 결속을 다시 확인한다. `Workflow/010`은 원장에 완료 판정 단계로 표시되지만 현재 필수 기준에는 미실행 검사와 소스·환경이 바뀐 증거가 있어 다시 검사한다.

1. GitHub #2와 연결된 `Chat/015`는 이전 빌드에서 여덟 기준과 독립 검토를 통과했다. `Home/002`의 공용 세션·원장 수정 이후 같은 여덟 기준의 적용성을 재확인한다.
2. `Home/004`는 이전 빌드에서 집중 테스트, 실제 Electron 상세·응답 경합 및 독립 검토를 통과했다. 공용 소스 변경 이후 동일 기준을 새 빌드에서 재확인한다.
3. `Home/003`는 새 WWW 탭의 재선택·RPA 목록 중복·같은 실제 폴더 선택을 수정했다. 격리한 상태도 시험 작업과 실제 Electron·집중 114건·독립 검토를 현재 소스에 연결해 완료했다.
4. `Home/002`는 관측 재생을 묶어 이전 소스의 독립 검토를 완료했다. `Home/003` 공용 세션 수정 이후 현재 증거 적용성을 다시 검사한다.
5. GitHub #3·#4·#5는 이전 빌드에서 재실행과 독립 검토를 통과해 로컬 완료로 기록했다. 공용 소스 변경 뒤 슬래시 명령, 스트리밍 중 추가 지시와 테마의 실제 경로를 다시 확인한다.
6. 남은 항목별 기존 명령, 현재 소스 적용성, 실제 플랫폼·외부 도구 의존성을 대조한다. 명령을 실행하고 해당 원장에 증거를 연결한 뒤, 적용 가능한 독립 검토와 보고서가 준비된 작업부터 완료 판정한다.



Claude의 실제 사용량 소진 표본에 맞춰 공식 대체 검토를 복구했다. `Workflow/016`은 이 검토로 완료했으며 이후 공용 UI 수정에 따른 현재 증거 확인이 남았다.


## 과거 인계 — 2026-11-16 Mac mini

- 같은 UUID: work-40ae2dc5-86db-4b52-b1fc-09ca61c58898. 작업 root는 이 새 사본 source다.
- 다음 실제 단계: build. Hook 수정·집중103개·Astra 독립4개 반박은 끝났고 소스를 동결했다. 다음 단계는 build의 미해결 BoxBox source 검사 조건 확인이다. 기존/추가 REFUSE·미정렬을 승인·align·mode 변경 없이 보존한다. 첫 injected callback의 ok 누락 실패와 형식 교정 후 별도 사후검사를 모두 보존한다.
- 원문 근거: .www/evidence/remote-20261116/ 아래 hook-postcheck-result.json / scratch/hook-fix-review.md / opus-attempt.json / electron-crash-summary.json.
- 커밋·push·배포·외부 쓰기·인증·전역 설정·BoxBox mode/승인 변경 금지.

<details>
<summary>이전 계획 이력 — 아래 단계는 현재 지시가 아님</summary>

# 누적 작업 실행 계획

기준은 각 작업의 work.json이며 이 목록은 인계용 연결이다. 같은 UUID를 재사용하고 상태를 자동 완료로 변경하지 않는다.

## 현재 병렬 소유

| 단위 | 모델 역할 | 소유 경계 | 다음 관찰 |
|---|---|---|---|
| 칸반·Chat013 첫 통합 | Sol 통합·Terra 구현·Astra 반박 | dashboard/native activity | 키보드 probe 보완과 현재 GUI |
| 대화·탐색·입력 | Sol 저작 | renderer/composer/command/projection | 성능 전후·5메뉴·스크롤·Steer UI |
| Steer backend | Terra 저작 | native-session/shared/preload/main | 같은 턴 접수·경합·불확실 |
| 보고서 | Terra 저작 | report-view/직접 테스트 | 참조 구조·이력·인쇄 |
| 완료 흐름·상태도 | Sol 소유·하위 독립 분업 | workflow core/ecosystem | 결함 주입·seed·상태 근거 |
| 독립 검토 | Astra 보조 반박·정책상 필수 감사 | 읽기 전용 | 누락·실행·현재성 |
| 수집·인계 | Luna | 목록·문서 연결 | 기존 요구와 후속 검사 중복 대조 |

## 기존 작업별 남은 범위

| 작업 | 기록 상태 | 다음 행동 |
|---|---|---|
| [Chat/003-Native 실시간 작업 흐름과 사용량](../../Chat/003-Native%20%EC%8B%A4%EC%8B%9C%EA%B0%84%20%EC%9E%91%EC%97%85%20%ED%9D%90%EB%A6%84%EA%B3%BC%20%EC%82%AC%EC%9A%A9%EB%9F%89/work.json) | verifying | 현재 소스 적용성 재평가 후 빠진 실제 검사·감사 연결 |
| [Chat/005-Skills와 Hook 활동 사이드바](../../Chat/005-Skills%EC%99%80%20Hook%20%ED%99%9C%EB%8F%99%20%EC%82%AC%EC%9D%B4%EB%93%9C%EB%B0%94/work.json) | verifying | 현재 소스 적용성 재평가 후 빠진 실제 검사·감사 연결 |
| [Chat/006-오픈소스 채팅 뼈대와 Native 대화 재개 통합](../../Chat/006-%EC%98%A4%ED%94%88%EC%86%8C%EC%8A%A4%20%EC%B1%84%ED%8C%85%20%EB%BC%88%EB%8C%80%EC%99%80%20Native%20%EB%8C%80%ED%99%94%20%EC%9E%AC%EA%B0%9C%20%ED%86%B5%ED%95%A9/work.json) | verifying | 현재 소스 적용성 재평가 후 빠진 실제 검사·감사 연결 |
| [Chat/007-실시간 세션 모니터와 채팅 가독성](../../Chat/007-%EC%8B%A4%EC%8B%9C%EA%B0%84%20%EC%84%B8%EC%85%98%20%EB%AA%A8%EB%8B%88%ED%84%B0%EC%99%80%20%EC%B1%84%ED%8C%85%20%EA%B0%80%EB%8F%85%EC%84%B1/work.json) | in_progress | 현재 소스 적용성 재평가 후 빠진 실제 검사·감사 연결 |
| [Chat/008-오픈소스 채팅 뼈대 도입 비교](../../Chat/008-%EC%98%A4%ED%94%88%EC%86%8C%EC%8A%A4%20%EC%B1%84%ED%8C%85%20%EB%BC%88%EB%8C%80%20%EB%8F%84%EC%9E%85%20%EB%B9%84%EA%B5%90/work.json) | verifying | 현재 소스 적용성 재평가 후 빠진 실제 검사·감사 연결 |
| [Chat/012-스크롤과 첫 응답 및 진행 설명 개선 논의](../../Chat/012-%EC%8A%A4%ED%81%AC%EB%A1%A4%EA%B3%BC%20%EC%B2%AB%20%EC%9D%91%EB%8B%B5%20%EB%B0%8F%20%EC%A7%84%ED%96%89%20%EC%84%A4%EB%AA%85%20%EA%B0%9C%EC%84%A0%20%EB%85%BC%EC%9D%98/work.json) | verifying | 최신 실패 재현과 최소 수정·회귀 검사 |
| [Chat/013-오른쪽 Agent와 WWW Skills 및 Hook 표시 논의](../../Chat/013-%EC%98%A4%EB%A5%B8%EC%AA%BD%20Agent%EC%99%80%20WWW%20Skills%20%EB%B0%8F%20Hook%20%ED%91%9C%EC%8B%9C%20%EB%85%BC%EC%9D%98/work.json) | verifying | 최신 실패 재현과 최소 수정·회귀 검사 |
| [Chat/014-대화 단일 스크롤과 카드 펼침 및 성능 개선 명세](../../Chat/014-%EB%8C%80%ED%99%94%20%EB%8B%A8%EC%9D%BC%20%EC%8A%A4%ED%81%AC%EB%A1%A4%EA%B3%BC%20%EC%B9%B4%EB%93%9C%20%ED%8E%BC%EC%B9%A8%20%EB%B0%8F%20%EC%84%B1%EB%8A%A5%20%EA%B0%9C%EC%84%A0%20%EB%AA%85%EC%84%B8/work.json) | in_progress | 현재 소스 적용성 재평가 후 빠진 실제 검사·감사 연결 |
| [Chat/015-WWW 스킬 단계와 Plan 및 Progress 관측 누락](../../Chat/015-WWW%20%EC%8A%A4%ED%82%AC%20%EB%8B%A8%EA%B3%84%EC%99%80%20Plan%20%EB%B0%8F%20Progress%20%EA%B4%80%EC%B8%A1%20%EB%88%84%EB%9D%BD/work.json) | verifying | 현재 소스 적용성 재평가 후 빠진 실제 검사·감사 연결 |
| [Development/001-Mac과 Windows 실사용 및 검증 신뢰성 완성](../../Development/001-Mac%EA%B3%BC%20Windows%20%EC%8B%A4%EC%82%AC%EC%9A%A9%20%EB%B0%8F%20%EA%B2%80%EC%A6%9D%20%EC%8B%A0%EB%A2%B0%EC%84%B1%20%EC%99%84%EC%84%B1/work.json) | verifying | 현재 소스 적용성 재평가 후 빠진 실제 검사·감사 연결 |
| [Ecosystem/001-WWW 생태계 노드 탐색](../../Ecosystem/001-WWW%20%EC%83%9D%ED%83%9C%EA%B3%84%20%EB%85%B8%EB%93%9C%20%ED%83%90%EC%83%89/work.json) | verifying | 현재 소스 적용성 재평가 후 빠진 실제 검사·감사 연결 |
| [Ecosystem/002-코드 기반 아키텍처 설계도와 계층형 Node 그래프](../../Ecosystem/002-%EC%BD%94%EB%93%9C%20%EA%B8%B0%EB%B0%98%20%EC%95%84%ED%82%A4%ED%85%8D%EC%B2%98%20%EC%84%A4%EA%B3%84%EB%8F%84%EC%99%80%20%EA%B3%84%EC%B8%B5%ED%98%95%20Node%20%EA%B7%B8%EB%9E%98%ED%94%84/work.json) | verifying | 현재 소스 적용성 재평가 후 빠진 실제 검사·감사 연결 |
| [Ecosystem/005-중앙 지도 중심의 탐색과 선택 요약](../../Ecosystem/005-%EC%A4%91%EC%95%99%20%EC%A7%80%EB%8F%84%20%EC%A4%91%EC%8B%AC%EC%9D%98%20%ED%83%90%EC%83%89%EA%B3%BC%20%EC%84%A0%ED%83%9D%20%EC%9A%94%EC%95%BD/work.json) | verifying | 현재 소스 적용성 재평가 후 빠진 실제 검사·감사 연결 |
| [Home/001-업무 진입점과 탐색 구조 연구](../../Home/001-%EC%97%85%EB%AC%B4%20%EC%A7%84%EC%9E%85%EC%A0%90%EA%B3%BC%20%ED%83%90%EC%83%89%20%EA%B5%AC%EC%A1%B0%20%EC%97%B0%EA%B5%AC/work.json) | verifying | 현재 소스 적용성 재평가 후 빠진 실제 검사·감사 연결 |
| [Home/002-RPA 프로젝트와 WWW 진입 및 공통 메뉴](../../Home/002-RPA%20%ED%94%84%EB%A1%9C%EC%A0%9D%ED%8A%B8%EC%99%80%20WWW%20%EC%A7%84%EC%9E%85%20%EB%B0%8F%20%EA%B3%B5%ED%86%B5%20%EB%A9%94%EB%89%B4/work.json) | in_progress | 최신 실패 재현과 최소 수정·회귀 검사 |
| [Home/003-프로젝트 탐색과 세션 모니터링 메뉴 개편](../../Home/003-%ED%94%84%EB%A1%9C%EC%A0%9D%ED%8A%B8%20%ED%83%90%EC%83%89%EA%B3%BC%20%EC%84%B8%EC%85%98%20%EB%AA%A8%EB%8B%88%ED%84%B0%EB%A7%81%20%EB%A9%94%EB%89%B4%20%EA%B0%9C%ED%8E%B8/work.json) | in_progress | 현재 소스 적용성 재평가 후 빠진 실제 검사·감사 연결 |
| [Native/001-사이드바 탐색과 작업 화면 분리 평가](../../Native/001-%EC%82%AC%EC%9D%B4%EB%93%9C%EB%B0%94%20%ED%83%90%EC%83%89%EA%B3%BC%20%EC%9E%91%EC%97%85%20%ED%99%94%EB%A9%B4%20%EB%B6%84%EB%A6%AC%20%ED%8F%89%EA%B0%80/work.json) | verifying | 자동 요약과 해당 기능 원장을 대조; 요약 종료를 업무 수용으로 올리지 않음 |
| [Native/002-Home 003 문서화와 검증 현황](../../Native/002-Home%20003%20%EB%AC%B8%EC%84%9C%ED%99%94%EC%99%80%20%EA%B2%80%EC%A6%9D%20%ED%98%84%ED%99%A9/work.json) | verifying | 자동 요약과 해당 기능 원장을 대조; 요약 종료를 업무 수용으로 올리지 않음 |
| [Native/003-작업 상태 표시 누락 진단](../../Native/003-%EC%9E%91%EC%97%85%20%EC%83%81%ED%83%9C%20%ED%91%9C%EC%8B%9C%20%EB%88%84%EB%9D%BD%20%EC%A7%84%EB%8B%A8/work.json) | verifying | 자동 요약과 해당 기능 원장을 대조; 요약 종료를 업무 수용으로 올리지 않음 |
| [Native/004-관측 누락 버그 명세와 이슈 등록](../../Native/004-%EA%B4%80%EC%B8%A1%20%EB%88%84%EB%9D%BD%20%EB%B2%84%EA%B7%B8%20%EB%AA%85%EC%84%B8%EC%99%80%20%EC%9D%B4%EC%8A%88%20%EB%93%B1%EB%A1%9D/work.json) | verifying | 자동 요약과 해당 기능 원장을 대조; 요약 종료를 업무 수용으로 올리지 않음 |
| [RPA/001-공통 절차와 표준 하네스 및 프로젝트 공간](../../RPA/001-%EA%B3%B5%ED%86%B5%20%EC%A0%88%EC%B0%A8%EC%99%80%20%ED%91%9C%EC%A4%80%20%ED%95%98%EB%84%A4%EC%8A%A4%20%EB%B0%8F%20%ED%94%84%EB%A1%9C%EC%A0%9D%ED%8A%B8%20%EA%B3%B5%EA%B0%84/work.json) | ready | 구체 유스케이스·소유·검증 방법 보강 후 구현 |
| [Release/001-커밋 버전과 릴리즈 및 CI CD 구축](../../Release/001-%EC%BB%A4%EB%B0%8B%20%EB%B2%84%EC%A0%84%EA%B3%BC%20%EB%A6%B4%EB%A6%AC%EC%A6%88%20%EB%B0%8F%20CI%20CD%20%EA%B5%AC%EC%B6%95/work.json) | in_progress | 최신 실패 재현과 최소 수정·회귀 검사 |
| [Reports/001-작업 종료 보고서와 앱 리포트](../../Reports/001-%EC%9E%91%EC%97%85%20%EC%A2%85%EB%A3%8C%20%EB%B3%B4%EA%B3%A0%EC%84%9C%EC%99%80%20%EC%95%B1%20%EB%A6%AC%ED%8F%AC%ED%8A%B8/work.json) | verifying | 현재 소스 적용성 재평가 후 빠진 실제 검사·감사 연결 |
| [Reports/002-독자의 판단을 돕는 보고서 양식](../../Reports/002-%EB%8F%85%EC%9E%90%EC%9D%98%20%ED%8C%90%EB%8B%A8%EC%9D%84%20%EB%8F%95%EB%8A%94%20%EB%B3%B4%EA%B3%A0%EC%84%9C%20%EC%96%91%EC%8B%9D/work.json) | verifying | 현재 소스 적용성 재평가 후 빠진 실제 검사·감사 연결 |
| [Reports/003-참조 HTML 기반 한 페이지 보고서 양식 변경 명세](../../Reports/003-%EC%B0%B8%EC%A1%B0%20HTML%20%EA%B8%B0%EB%B0%98%20%ED%95%9C%20%ED%8E%98%EC%9D%B4%EC%A7%80%20%EB%B3%B4%EA%B3%A0%EC%84%9C%20%EC%96%91%EC%8B%9D%20%EB%B3%80%EA%B2%BD%20%EB%AA%85%EC%84%B8/work.json) | in_progress | 현재 소스 적용성 재평가 후 빠진 실제 검사·감사 연결 |
| [Workflow/005-Skills 라이브러리 한국어 대체](../../Workflow/005-Skills%20%EB%9D%BC%EC%9D%B4%EB%B8%8C%EB%9F%AC%EB%A6%AC%20%ED%95%9C%EA%B5%AD%EC%96%B4%20%EB%8C%80%EC%B2%B4/work.json) | in_progress | 최신 실패 재현과 최소 수정·회귀 검사 |
| [Workflow/009-JavaScript 전체 TypeScript 이관](../../Workflow/009-JavaScript%20%EC%A0%84%EC%B2%B4%20TypeScript%20%EC%9D%B4%EA%B4%80/work.json) | verifying | 현재 소스 적용성 재평가 후 빠진 실제 검사·감사 연결 |
| [Workflow/010-BoxBox 저작과 전체 변경 검증](../../Workflow/010-BoxBox%20%EC%A0%80%EC%9E%91%EA%B3%BC%20%EC%A0%84%EC%B2%B4%20%EB%B3%80%EA%B2%BD%20%EA%B2%80%EC%A6%9D/work.json) | verifying | 현재 소스 적용성 재평가 후 빠진 실제 검사·감사 연결 |
| [Workflow/016-명세 검토와 개발 도구 출처 하네스](../../Workflow/016-%EB%AA%85%EC%84%B8%20%EA%B2%80%ED%86%A0%EC%99%80%20%EA%B0%9C%EB%B0%9C%20%EB%8F%84%EA%B5%AC%20%EC%B6%9C%EC%B2%98%20%ED%95%98%EB%84%A4%EC%8A%A4/work.json) | verifying | 현재 소스 적용성 재평가 후 빠진 실제 검사·감사 연결 |
| [Workflow/019-분업 계약과 완료 게이트 강화 및 상태도 연결](../../Workflow/019-%EB%B6%84%EC%97%85%20%EA%B3%84%EC%95%BD%EA%B3%BC%20%EC%99%84%EB%A3%8C%20%EA%B2%8C%EC%9D%B4%ED%8A%B8%20%EA%B0%95%ED%99%94%20%EB%B0%8F%20%EC%83%81%ED%83%9C%EB%8F%84%20%EC%97%B0%EA%B2%B0/work.json) | in_progress | 현재 소스 적용성 재평가 후 빠진 실제 검사·감사 연결 |

## 완료와 인계

SESSION-PLAN은 기존 원장 연결과 실제 소유를, SESSION-INTEGRATION은 단일 저작 범위의 도구 검사와 통합 결과를, SESSION-USABILITY는 사용자 여정의 관찰을, SESSION-CLOSEOUT은 각 UUID의 수용·차단·다음 행동과 전체 최종 검사를 확인한다. 실제 명령·시각·한계는 verification.md에 추가한다.

</details>

## 2026-11-19의 로컬·원격 실행 계획

[2026-11-19 로컬·원격 완료 추진 Todo](today-20261119.md)에 담당 경계·실행 순서·완료 조건을 연결한다. 당시 원장의 다음 단계는 build였다. 재개 시 칸반 상세의 현재 단계와 이 문서 첫 표의 후속 이슈를 확인한다.

</details>
