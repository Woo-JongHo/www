/**
 * @verifies RESP-CHAT-ACTIVITY-VIEW
 */
import { workVerificationState } from "../src/work-panel/model/work-panel";
import { expect, test } from "bun:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { projectAgentOverview } from "../src/activity/model/agent-overview";
import { NativeActivityView, ResourceActivitySidebar } from "../src/activity/renderer/native-activity-view";
import { ObservedTests } from "../src/chat/renderer/command-card";
import { restoreConversationEvents } from "../src/session/main/conversations";
import { projectNativeActivity } from "../src/activity/model/native-activity";
import { project } from "../src/chat/model/projection";
import type { AppEvent, ResourceSnapshot } from "../src/shared";

function event(seq: number, method: string, params: unknown): AppEvent {
  return { seq, method, params, kind: "notification", at: "2026-11-13T02:12:00Z" };
}

const begin   = event(1, "turn/started", { threadId: "t", turn: { id: "a" } })                                                                                                                                                                                                      ;
const hookRun = { id: "h", eventName: "postToolUse", executionMode: "sync", status: "failed", sourcePath: "/plugin/hooks.json", entries: [{ kind: "error", text: "plugin contents changed; hook approval required" }, { kind: "context", text: "PRIVATE_CONTEXT_DO_NOT_RENDER" }] } ;

test("일반 Hook 실패는 실제 사유를 보존하고 늦은 시작으로 지우지 않는다", () => {
  const failed     = event(2, "hook/completed", { threadId: "t", turnId: "a", run: hookRun })                                      ;
  const late       = event(3, "hook/started", { threadId: "t", turnId: "a", run: { ...hookRun, status: "running", entries: [] } }) ;
  const projection = projectNativeActivity([begin, failed, late], "t", "/repo")                                                    ;
  const hook       = projection.turns[0]?.entries[0]                                                                               ;
  expect(hook?.status               )    .toBe     ("failed"                                         ) ;
  expect(hook?.description          )    .toContain("신뢰 검토 필요"                                 ) ;
  expect(hook?.description          )    .toContain("plugin contents changed; hook approval required") ;
  expect(hook?.description          ).not.toContain("PRIVATE_CONTEXT_DO_NOT_RENDER"                  ) ;
  expect(projection.turns[0]?.status)    .toBe     ("running"                                        ) ;
});

test("WWW 역할·스킬이 먼저 보이고 범용 실패 목록과 모델은 기본 접힘이다", () => {
  const roleRead  = event               (2, "item/completed", { threadId: "t", turnId: "a", item: { id: "role", type: "commandExecution", cwd: "/repo", command: "cat AGENTS.md agents/www/AGENT.md", exitCode: 0 } }                     ) ;
  const skillRead = event               (3, "item/started", { threadId: "t", turnId: "a", item: { id: "skill", type: "commandExecution", cwd: "/repo", commandActions: [{ type: "read", path: "/repo/skills/www/www-build/SKILL.md" }] } }) ;
  const failed    = event               (4, "hook/completed", { threadId: "t", turnId: "a", run: hookRun }                                                                                                                                ) ;
  const events    = [begin, roleRead, skillRead, failed];
  const html      = renderToStaticMarkup(createElement(NativeActivityView, { workVerification: workVerificationState(null), events, agentDiagnostics: projectAgentOverview(events, "t", "/repo"), threadId: "t", workspacePath: "/repo" })                                                                       ) ;
  expect(html                         )    .toContain   ("WWW 개발 흐름"                                                                 ) ;
  expect(html.indexOf("전용 에이전트"))    .toBeLessThan(html.indexOf("일반 Native 활동")                                                ) ;
  expect(html                         )    .toContain   ("www-dev"                                                                       ) ;
  expect(html                         )    .toContain   ("읽기 명령 관측"                                                                ) ;
  expect(html                         )    .toContain   ("www-build"                                                                     ) ;
  expect(html                         )    .toContain   ("읽는 중"                                                                       ) ;
  expect(html                         )    .toContain   ("Hook 관측 · 호출 횟수 미제공 · 실패 관측 · 신뢰 검토 필요"                     ) ;
  expect(html                         ).not.toContain   ("Hook 1건 · 실패 1건"                                                           ) ;
  expect(html                         )    .toMatch     (/<details class="www-native-details"[^>]*data-testid="native-activity-details">/) ;
  expect(html                         )    .toContain   ("실제 역할·스킬 적용을 확인한 근거가 없으면 완료로 추정하지 않습니다"           ) ;
  expect(html                         ).not.toContain   ("PRIVATE_CONTEXT_DO_NOT_RENDER"                                                 ) ;
});

function resourceSidebar(events: readonly AppEvent[], sending = false, threadId: string | null = "t", testId?: string, resources: ResourceSnapshot | null = null) {
  const projection = projectAgentOverview(events, threadId, "/repo", [], project(events).blocks);
  return renderToStaticMarkup(createElement(ResourceActivitySidebar, { events, resources, projection, sending, hidden: false, onOpenMonitor: () => {}, testId }));
}

function monitoringOverview(events: readonly AppEvent[], sending = false) {
  return resourceSidebar(events, sending, "t", "monitoring-overview");
}

test("원장 경고는 Hook 식별·저장 사유를 표시하고 테스트 결과와 분리한다", () => {
  const resources: ResourceSnapshot = {
    scope: { workspaceKey: "repo", threadId: "t" }, processEpoch: "process", selectionEpoch: 1,
    revision: 1, durableRevision: 1, observations: [], storage: "saved",
    coverage: { startedAt: null, completeness: "partial", gaps: ["unstable-id"] },
  };
  const render = (snapshot: ResourceSnapshot, monitor?: string) => resourceSidebar([begin], false, "t", monitor, snapshot);
  const initial: ResourceSnapshot = { ...resources, storage: "saving", coverage: { ...resources.coverage, gaps: [] } };
  expect(render(initial)).not.toContain("관측 이력 일부");
  expect(render(initial, "monitoring-overview")).toContain("관측 이력 일부를 확인할 수 없습니다");
  expect(render({ ...initial, storage: "volatile" })).toContain("저장 실패");
  const sidebar = render(resources);
  expect(sidebar).not.toContain("unstable-id");
  expect(sidebar).not.toContain("정확한 실행 횟수");
  expect(sidebar).not.toContain("이 경고는");
  const monitor = render(resources, "monitoring-overview");
  expect(monitor).toContain("Hook별 정확한 실행 횟수는 확인할 수 없습니다");
  expect(monitor).toContain("테스트 실행 결과의 수집·표시와는 별개");

  const failed = render({ ...resources, storage: "volatile", coverage: {
    ...resources.coverage, gaps: ["unstable-id", "disconnect", "write-failed"],
  } });
  expect(failed).toContain("연결 중단");
  expect(failed).toContain("원장 저장 실패");
  expect(failed).toContain("임시 보관 · 저장 실패");
  expect(failed).not.toContain("unstable-id");
  expect(failed).toContain("테스트 실행 결과의 수집·표시와는 별개");
});

test("대기 호출의 대상만으로 새 Subagent를 표시하지 않는다", () => {
  const wait = { id: "wait", type: "collabAgentToolCall", tool: "wait", senderThreadId: "t", receiverThreadIds: ["unobserved-child"] };
  const events = [begin, event(2, "item/started", { threadId: "t", turnId: "a", item: wait }),
    event(3, "item/completed", { threadId: "t", turnId: "a", item: { ...wait, status: "failed", agentsStates: { "unobserved-child": { status: "unknown" } } } })];
  expect(projectAgentOverview(events, "t", "/repo").subagents).toEqual([]);
  expect(resourceSidebar(events)).not.toContain("unobserved-child");
});

test("기본 Agent에는 다음 계획을 표시하고 공개 판단 요약은 모니터에서 읽는다", () => {
  const summary = event(3, "item/completed", { threadId: "t", turnId: "a", item: {
    id: "summary", type: "reasoning", summary: ["원인을 확인해 표시 경계부터 수정합니다."], content: ["비공개 원문"],
  } });
  const events = [begin, event(2, "turn/plan/updated", { threadId: "t", turnId: "a", plan: [
    { step: "표시 경계 수정", status: "inProgress" }, { step: "재시작 확인", status: "pending" },
  ] }), summary, event(4, "item/completed", { threadId: "other", turnId: "b", item: {
    id: "other-summary", type: "reasoning", summary: ["다른 대화의 공개 요약"],
  } })];
  const agent = resourceSidebar(events);
  expect(agent).not.toContain('data-testid="agent-judgment"');
  expect(agent).not.toContain("원인을 확인해 표시 경계부터 수정합니다.");
  expect(agent).toContain('<strong>다음 계획 항목</strong> 재시작 확인');
  const sidebar = monitoringOverview(events);
  expect(sidebar                      )    .toContain('data-testid="agent-judgment"'               ) ;
  expect(sidebar                      )    .toContain("원인을 확인해 표시 경계부터 수정합니다."    ) ;
  expect(sidebar                      )    .toContain('<strong>다음 계획 항목</strong> 재시작 확인') ;
  expect(sidebar                      ).not.toContain("비공개 원문"                                ) ;
  expect(sidebar                      ).not.toContain("다른 대화의 공개 요약"                      ) ;
  expect(monitoringOverview(events, true)).not.toContain('data-testid="agent-judgment"'               ) ;
  expect(sidebar                      )    .toContain("활성 단계 중 수신"                          ) ;
  const changedPlan = event(5, "turn/plan/updated", { threadId: "t", turnId: "a", plan: [
    { step: "표시 경계 수정", status: "completed" }, { step: "재시작 확인", status: "inProgress" },
  ] });
  const changedSidebar = monitoringOverview([...events, changedPlan]);
  expect(changedSidebar).not.toContain("활성 단계 중 수신");
  expect(changedSidebar).toContain("요청 전체");
  const nextTurn = event(5, "turn/started", { threadId: "t", turn: { id: "c" } });
  expect(monitoringOverview([...events, nextTurn])).not.toContain('data-testid="agent-judgment"');
});

test("공개 판단 요약을 받지 않은 요청은 해당 요청의 공개 답변을 보여 준다", () => {
  const answer = (seq: number, threadId: string, turnId: string, text: string) => event(seq, "item/completed", { threadId, turnId,
    item: { id: `${turnId}-answer`, type: "agentMessage", phase: "final", text },
  });
  const events  = [begin, answer(2, "t", "a", "데이터 손실부터 확인합니다."), answer(3, "other", "b", "다른 대화 답변")] ;
  expect(resourceSidebar(events)).not.toContain('data-testid="agent-judgment"');
  const sidebar = monitoringOverview(events)                                                                                ;
  expect(sidebar)    .toContain('data-source="answer"'       ) ;
  expect(sidebar)    .toContain("데이터 손실부터 확인합니다.") ;
  expect(sidebar).not.toContain("공개 판단 요약"             ) ;
  expect(sidebar).not.toContain("다른 대화 답변"             ) ;
  const late = [...events, event(4, "turn/completed", { threadId: "t", turn: { id: "a", status: "completed" } }),
    event(5, "item/completed", { threadId: "t", turnId: "a", item: { id: "new-summary", type: "reasoning", summary: ["늦게 시작한 요약"] } })];
  expect(monitoringOverview(late)).toContain("데이터 손실부터 확인합니다.");
  expect(monitoringOverview(late)).not.toContain("늦게 시작한 요약");
  const scope        = { threadId: "t", turnId: "a" }                                                                                           ;
  const completed    = event(6, "turn/completed", { threadId: "t", turn: { id: "a", status: "completed" } })                                    ;
  const finalSummary = event(7, "item/completed", { ...scope, item: { id: "known-summary", type: "reasoning", summary: ["최종 공개 요약"] } })  ;
  const startSummary = (summary: string[]) => event(4, "item/started", { ...scope, item: { id: "known-summary", type: "reasoning", summary } }) ;
  for (const empty of [[], [" "]]) {
    expect(monitoringOverview([...events, startSummary(empty), completed, finalSummary])).not.toContain("최종 공개 요약");
  }
  expect(monitoringOverview([...events, startSummary(["진행 중 요약"]), completed, finalSummary])).toContain("최종 공개 요약");
});

test("턴이 같아도 다른 Native 연결의 공개 요약과 답변은 작업 요약에 섞이지 않는다", () => {
  const sameConnection  = (value: AppEvent) => ({ ...value, connectionGeneration: 1 })                                                     ;
  const otherConnection = (value: AppEvent) => ({ ...value, connectionGeneration: 2 })                                                     ;
  const scope           = { threadId: "t", turnId: "a" }                                                                                   ;
  const running         = sameConnection(event(2, "turn/plan/updated", { ...scope, plan: [{ step: "현재 계획", status: "inProgress" }] })) ;
  const answer = (seq: number, text: string) => event(seq, "item/completed", {
    ...scope, item: { id: "answer", type: "agentMessage", phase: "final", text },
  });
  const summary = (seq: number, text: string) => event(seq, "item/completed", {
    ...scope, item: { id: "summary", type: "reasoning", summary: [text] },
  });
  const rows = [sameConnection(begin), running, sameConnection(answer(3, "현재 연결의 답변")),
    otherConnection(answer(4, "다른 연결의 답변")), otherConnection(summary(5, "다른 연결의 요약"))];
  expect(monitoringOverview(rows)).toContain("현재 연결의 답변");
  expect(monitoringOverview(rows)).not.toContain("다른 연결의");
  const updated = [...rows, sameConnection(summary(6, "현재 연결의 요약")), otherConnection(summary(7, "다른 연결의 정정"))];
  expect(monitoringOverview(updated)).toContain("현재 연결의 요약");
  expect(monitoringOverview(updated)).not.toContain("다른 연결의");
  const ending       = (seq: number) => event(seq, "turn/completed", { threadId: "t", turn: { id: "a", status: "completed" } })             ;
  const plan         = (seq: number, step: string) => event(seq, "turn/plan/updated", { ...scope, plan: [{ step, status: "inProgress" }] }) ;
  const stillRunning = [...updated, otherConnection(ending(8)), sameConnection(plan(9, "소유 연결의 다음 계획"))]                           ;
  expect(projectNativeActivity(stillRunning, "t").turns.at(-1)?.status).toBe     ("running"              ) ;
  expect(project(stillRunning).working                                ).toBe     (true                   ) ;
  expect(monitoringOverview(stillRunning)                                ).toContain("소유 연결의 다음 계획") ;
  const finished = [...stillRunning, sameConnection(ending(10)), sameConnection(plan(11, "종료 뒤 도착한 계획"))];
  expect(projectNativeActivity(finished, "t").turns.at(-1)?.endedSeq)    .toBe     (10                   ) ;
  expect(project(finished).working                                  )    .toBe     (false                ) ;
  expect(monitoringOverview(finished)                                  ).not.toContain("종료 뒤 도착한 계획") ;
});

test("다른 설명 사이에 들어온 같은 판단 요약의 조각을 모니터에서 이어 읽는다", () => {
  const scope = { threadId: "t", turnId: "a" };
  const events = [begin,
    event(2, "item/started", { ...scope, item: { id: "split", type: "reasoning", summary: [] } }),
    event(3, "item/reasoning/summaryTextDelta", { ...scope, itemId: "split", summaryIndex: 0, delta: "먼저 원인을 확인했습니다. " }),
    event(4, "item/completed", { ...scope, item: { id: "progress", type: "agentMessage", phase: "commentary", text: "별도의 진행 설명" } }),
    event(5, "item/reasoning/summaryTextDelta", { ...scope, itemId: "split", summaryIndex: 0, delta: "이어서 수정 범위를 정했습니다." }),
  ];
  const selected = projectAgentOverview(events, "t", "/repo", [], project(events).blocks);
  expect(selected.judgment?.text).toBe("먼저 원인을 확인했습니다. 이어서 수정 범위를 정했습니다.");
  expect(monitoringOverview(events)).toContain(selected.judgment?.text ?? "찾을 수 없는 요약");

  const corrected = [...events,
    event(6, "item/reasoning/summaryTextDelta", { ...scope, itemId: "split", summaryIndex: 1, delta: "후속" }),
    event(7, "item/completed", { ...scope, item: { id: "split", type: "reasoning", summary: ["정정한 판단", "정리한 다음 사실"] } }),
  ];
  expect(projectAgentOverview(corrected, "t", "/repo", [], project(corrected).blocks).judgment?.text).toBe("정정한 판단\n\n정리한 다음 사실");
  const trailing = [...events,
    event(6, "item/completed", { ...scope, item: { id: "other-progress", type: "agentMessage", phase: "commentary", text: "추가 진행 설명" } }),
    event(7, "item/reasoning/summaryTextDelta", { ...scope, itemId: "split", summaryIndex: 0, delta: " " }),
  ];
  const trailingSummary = projectAgentOverview(trailing, "t", "/repo", [], project(trailing).blocks).judgment;
  expect(trailingSummary?.text.trim()).toBe("먼저 원인을 확인했습니다. 이어서 수정 범위를 정했습니다.");
  expect(monitoringOverview(trailing)).toContain("요청 전체");
});

test("연결한 계획 문서의 체크리스트를 그대로 표시하고 진행 중으로 추정하지 않는다", () => {
  const linked = event(2, "www/planLinked", {
    threadId: "t", turnId: "a", source: "work_document", workId: "work-36d312bc-a767-4e3e-a581-01898b35f75f",
    path: "docs/work/Chat/015-plan/tasks.md", sha256: "a".repeat(64), status: "available",
    content: "    - [ ] 들여쓴 코드\n\n<!--\n- [ ] 숨긴 항목\n~~~md\n-->\n\n<pre>\n- [ ] HTML 코드 예시\n</pre>\n\n- [x] **표시 대상** 확인 <!-- 설명 -->\n- 상위 작업\n    ~~~md\n    <!--\n    - [x] 중첩 예시\n    ~~~\n    - [ ] 실제 앱에서 확인\n\n~~~md\n    ~~~\n- [ ] 예시 항목\n~~~",
  });
  const overview = projectAgentOverview([begin, linked], "t", "/repo");
  expect(overview.plan).toEqual([{ step: "표시 대상 확인", status: "completed" }, { step: "실제 앱에서 확인", status: "pending" }]);
  expect(overview.activePlanIndex).toBeNull();
  expect(resourceSidebar([begin, linked])).toContain("연결한 계획 문서");
});

test("기본 Agent 개요는 현재 계획을 표시하고 단계와 Hook은 상세에서 확인한다", () => {
  const events = [
    begin,
    event(2, "turn/plan/updated", { threadId: "t", turnId: "a", plan: [{ step: "현재 계획", status: "inProgress" }] }),
    event(3, "hook/completed", { threadId: "t", turnId: "a", run: hookRun }),
  ];
  const sidebar = resourceSidebar(events);
  expect(sidebar).not.toContain('data-skill-id=');
  expect(sidebar).toContain('data-testid="agent-overview"');
  expect(sidebar).toContain('data-testid="agent-plan"');
  expect(sidebar)    .toContain("현재 계획"                   ) ;
  expect(sidebar).not.toContain("postToolUse"                 ) ;
  expect(sidebar).not.toContain("/plugin/hooks.json"          ) ;
  const detail = renderToStaticMarkup(createElement(NativeActivityView, { workVerification: workVerificationState(null), events, agentDiagnostics: projectAgentOverview(events, "t", "/repo"), threadId: "t", workspacePath: "/repo" }));
  expect(Array.from(detail.matchAll(/data-artifact-id="([^"]+)"/g), ([, id]) => id)).toEqual([
    "www-dev", "www-design-agent",
    "www-spec", "www-design", "www-build", "www-diagnose", "www-verify", "www-commit",
  ]);
  expect(detail)    .toContain("postToolUse"                  ) ;
  expect(detail)    .toContain("실패 관측"                    ) ;
  expect(detail).not.toContain("PRIVATE_CONTEXT_DO_NOT_RENDER") ;
});

test("전송 중에는 과거 요청의 계획을 새 요청으로 표시하지 않는다", () => {
  const events = [
    begin,
    event(2, "turn/plan/updated", { threadId: "t", turnId: "a", plan: [{ step: "OLD_PLAN", status: "completed" }] }),
    event(3, "hook/completed", { threadId: "t", turnId: "a", run: { ...hookRun, eventName: "OLD_CALL" } }),
  ];
  expect(resourceSidebar(events)).toContain("OLD_PLAN");
  const sending = resourceSidebar(events, true);
  expect(sending).not.toContain("전송 중") ;
  expect(sending).not.toContain("OLD_PLAN"                 ) ;
  expect(sending).not.toContain("OLD_CALL"                 ) ;
});

test("대화 경계가 있거나 없는 Hook 모두 기본 Agent 개요에 표시하지 않는다", () => {
  const events = [
    begin,
    event(2, "hook/completed", { threadId: "t", turnId: "a", run: { ...hookRun, eventName: "SCOPED_CALL" } }),
    event(3, "hook/completed", { run: { ...hookRun, eventName: "UNSCOPED_CALL" } }),
  ];
  for (const threadId of ["t", null]) {
    const sidebar = resourceSidebar(events, false, threadId);
    expect(sidebar).not.toContain("SCOPED_CALL");
    expect(sidebar).not.toContain("UNSCOPED_CALL");
  }
});

test("같은 명령의 그룹 요약은 상태와 조건을 보여주고 실패 그룹부터 펼친다", () => {
  const lines = [
    "bun test v1.4.0", "test/workflow-windows-command.test.ts:",
    "(pass) npm shim 대신 실제 exe를 선택한다", "test/test-observation.test.ts:",
    "(pass) 출력 조각을 이어 읽는다", "(fail) Bun 종료 요약 중복",
    "(skip) 환경 제약", "(todo) 보류한 조건",
  ];
  const output = lines.join("\n");
  const item = { id: "test-run", type: "commandExecution", status: "failed", exitCode: 1, aggregatedOutput: output };
  const scope = { threadId: "t", turnId: "a", itemId: item.id };
  const splitAt = output.indexOf("Bun 종료");
  const streamed = [
    begin,
    event(2, "item/commandExecution/outputDelta", { ...scope, delta: output.slice(0, splitAt) }),
    event(3, "item/commandExecution/outputDelta", { ...scope, delta: output.slice(splitAt) + "\n" }),
  ];
  const restored = restoreConversationEvents("t", [{ id: "a", status: "completed", items: [item] }], true)
    .map((row, index) => ({ ...event(index + 1, row.method, row.params), ...row }));
  const render = (events: readonly AppEvent[]) => {
    const commands = project(events).blocks.filter(block => block.kind === "command").filter(block => block.testObservation);
    return renderToStaticMarkup(createElement(ObservedTests, { commands, onOpenOutput: () => {} }));
  };
  const markup = render([...streamed, event(4, "item/completed", { ...scope, item })]);
  expect(render(streamed)).toBe(markup);
  expect(render(restored)).toBe(markup);
  expect(render([event(1, "turn/started", { threadId: "other", turn: { id: "a" } })])).toBe("");
  const [, failed, passed] = markup.split("<details ");
  expect(failed).toContain('open=""');
  expect(failed).toContain("테스트 출력 해석");
  expect(failed).toContain("확인한 조건 · Bun 종료 요약 중복 · 출력 조각을 이어 읽는다");
  expect(failed).toContain("건너뜀 1개");
  expect(failed).toContain("TODO 1개");
  expect(failed.indexOf('data-test-outcome="failed"', failed.indexOf("</summary>"))).toBeLessThan(
    failed.indexOf('data-test-outcome="passed"', failed.indexOf("</summary>")),
  );
  expect(passed).not.toContain('open=""');
  expect(passed).toContain("Windows 실행 파일 선택");
  expect(passed).toContain("npm shim 대신 실제 exe를 선택한다");
  expect(passed).toContain("통과 1개");
  expect(markup.match(/명령 출력 보기/g)).toHaveLength(1);
});
