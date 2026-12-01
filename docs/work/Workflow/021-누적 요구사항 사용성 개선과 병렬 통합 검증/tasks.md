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
