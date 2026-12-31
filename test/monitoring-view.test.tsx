/**
 * @verifies RESP-CHAT-WORKSPACE
 */
import { workVerificationState } from "../src/work-panel/model/work-panel";
import      { expect, test         } from "bun:test"                                    ;
import      { renderToStaticMarkup } from "react-dom/server"                            ;
import      { projectAgentOverview } from "../src/activity/model/agent-overview"                       ;
import type { Block                } from "../src/chat/model/projection"                           ;
import { SessionMonitoringList } from "../src/monitor/session-monitoring-list";
import      { MonitoringView } from "../src/monitor/monitoring-view" ;
import      { eventMessage, eventSeverity, currentFailure } from "../src/monitor/model/session-monitoring" ;

import { createActivitySidebarState } from "../src/activity/model/activity-sidebar";
import { visibleTurnSummary } from "../src/workspace/selection/conversation-stream";

function command(status: "failed" | "declined" | "unknown"): Block {
  return {
    kind: "command", id: status, threadId: null, turnId: null, command: "bun test",
    cwd: null, output: "", outputTruncated: false, running: false, status,
    exitCode: null, startedAt: null, endedAt: null,
  };
}

function render(panel: "overview" | "events", visible: boolean, activeBlocks: Block[], approvalCount = 0) {
  return renderToStaticMarkup(<MonitoringView
    monitoring={{ visible, panel, setPanel() {}, closeMonitor() {} }}
    sessions={[]} onSelectSession={() => {}}
    theme="dark" workspace={null} sessionId="session" onReturnChat={() => {}}
    activity={{ workVerification: workVerificationState(null), events: [], threadId: null, activityState: createActivitySidebarState() }}
    sidebar={{ projection: projectAgentOverview([], null), resources: null, sending: false }}
    overview={{
      turn: { ...visibleTurnSummary([], activeBlocks, null), approvalCount }, statusText: "대기",
      projection: { working: false, turn: "idle", historyTruncated: true },
      chatInput: { working: false, turn: "idle", approvals: 0, interrupt: "idle", transport: "error" },
    }}
  />);
}

test("첫 표시 전에는 모니터와 개요의 자리만 두고 이력과 도구를 만들지 않는다", () => {
  const html = render("overview", false, []);
  expect(html).toMatch  (/<section class="monitoring-work"[^>]*hidden/) ;
  expect(html).toContain('data-testid="monitoring-overview"'          ) ;
  expect(html).toContain('class="pbody"></div>'                       ) ;
  expect(html).toContain('data-testid="activity-panel"'               ) ;
  expect(html).not.toContain('data-testid="activity-turn-select"');
  expect(html).not.toContain('aria-label="상세 실행 모니터 열기"');
  expect(render("overview", true, [])).toContain('aria-label="상세 실행 모니터 열기"');
});

test("미해결은 승인, 실패, 거절, 미확인, 연결 순으로 한 가지를 표시한다", () => {
  const blocks = [command("unknown"), command("declined"), command("failed")];
  const reason = (count: number, approvals = 0) =>
    render("overview", true, blocks.slice(0, count), approvals).match(/미해결<\/span><span>([^<]+)/)?.[1];
  expect(reason(3, 1)).toBe("승인 1건 대기"        ) ;
  expect(reason(3)   ).toBe("실패 실행 1건"        ) ;
  expect(reason(2)   ).toBe("거절된 실행 1건"      ) ;
  expect(reason(1)   ).toBe("결과 미확인 실행 1건" ) ;
  expect(reason(0)   ).toBe("연결 error"           ) ;
});

test("잘린 기록의 이벤트 화면은 경고와 건수 접미사를 표시한다", () => {
  const html = render("events", true, []);
  expect(html).toContain("이벤트 앞부분이 없어 완전한 기록이 아닙니다.");
  expect(html).toContain('class="aside">0+</span>');
});

test("현재 턴만 집계하고 같은 상태의 개요는 재사용한다", () => {
  const live = { ...command("failed"), turnId: "live" };
  const old = { ...command("unknown"), turnId: "old" };
  const turn = visibleTurnSummary([], [old, live], "live");
  expect(turn.readOverview()).toBe(turn.readOverview());
  expect(turn.readOverview().checks).toEqual({ total: 1, passed: 0, failed: 1, unknown: 0 });
  expect(turn.readOverview().results.commands).toBe(1);
  expect(visibleTurnSummary([], [old, live], "old").readOverview().checks.unknown).toBe(1);
  expect(render("overview", true, [command("failed")], 2)).toContain("승인 2건 처리");
  expect(render("overview", true, [command("unknown")])).toContain("실제 검사 1개 · 성공 0 · 실패 0 · 미확인 1");
});

test("여러 프로젝트의 열린 탭 상태와 제공되지 않은 시간을 구분한다", () => {
  const workspace = { name: "프로젝트 A", path: "/a", branch: null, changes: 0, workspaceKey: "a", selectionEpoch: 1, processEpoch: "p" };
  const base: import("../src/shared").NativeSessionSummary = {
    id: "a", title: "첫 대화", workspace, threadId: null, busy: true, approvalCount: 1, failed: false,
    connectionGeneration: 0, transport: "connected", activeTurnId: null, turnStarting: false, interrupting: false,
    compaction: { state: "idle" },
  };
  const html = renderToStaticMarkup(<SessionMonitoringList currentId="a" onSelect={() => {}} sessions={[
    base,
    { ...base, id: "b", title: "둘째 대화", workspace: { ...workspace, name: "프로젝트 B" }, busy: false, approvalCount: 0, failed: true,
      latestTurnTiming: { turnId: "t", startedAt: "2026-01-01T00:00:00Z", endedAt: "2026-01-01T00:00:12Z" } },
  ]}/>);
  expect(html).toContain("승인 대기 1");
  expect(html).toContain("실패 1");
  expect(html).toContain("프로젝트 B 둘째 대화 실패 열기");
  expect(html).toContain("최근 요청 시간 미제공");
  expect(html).toContain("경과 미제공");
  expect(html).toContain("최근 사건 미제공");
  expect(html).toContain("2026-01-01T00:00:00Z");
  expect(html).toContain("경과 12초");
  expect(html).toContain("닫힌 탭과 관측되지 않은 작업은 포함하지 않습니다.");
});


test("실패 탭은 마지막 세션 실패를 보여 주고 재연결이나 새 요청 이전의 오류는 무시한다", () => {
  const failed = { method: "turn/completed", completedActiveTurn: true as const, params: { turn: { status: "failed" } } };
  const warning = { method: "transport/error", params: {} };
  const command = { method: "item/completed", params: { item: { status: "failed" } } };
  expect(currentFailure([{ ...failed, params: { turn: { status: "failed", id: "이전" } } }, failed])).toEqual([failed]);
  expect(currentFailure([{ method: "turn/startAccepted", params: {} }, { method: failed.method, params: failed.params }])).toEqual([]);
  expect(currentFailure([failed, warning, command])).toEqual([failed]);
  expect(currentFailure([warning, command])).toEqual([warning]);
  const closed = { method: "transport/closed", params: { message: "연결 종료" } };
  expect(currentFailure([warning, closed]).map(eventMessage)).toEqual(["연결 종료"]);
  expect(eventMessage(failed)).toBe("요청 실패 · 사유 미수집");
  expect(eventMessage({ method: "turn/completed", params: { turn: { status: "failed", error: { message: "연결 실패", detail: "비공개" } } } })).toBe("연결 실패");
  expect(eventMessage({ method: "turn/startFailed", params: { message: "전송 실패", detail: "비공개" } })).toBe("전송 실패");
  expect(eventMessage({ method: "transport/error", params: { message: "가".repeat(501) } })).toHaveLength(500);
  expect(eventMessage({ method: "item/completed", params: { message: "비공개" } })).toBe("");
  expect(currentFailure([warning, failed])).toEqual([failed]);
  const prompt = { method: "turn/userPrompt", params: {} };
  const accepted = { method: "turn/startAccepted", params: {} };
  expect(currentFailure([failed, prompt, accepted, command])).toEqual([]);
  expect(currentFailure([failed, prompt, warning, accepted])).toEqual([warning]);
  expect(currentFailure([warning, { method: "transport/connected", params: {} }])).toEqual([]);
  expect(currentFailure([])).toEqual([]);
});

test("사건 필터는 구조화된 실패와 통신 경고만 구분한다", () => {
  expect(eventSeverity({ method: "turn/completed", params: { turn: { status: "failed" } } })).toBe("errors");
  expect(eventSeverity({ method: "item/completed", params: { item: { status: "failed" } } })).toBe("errors");
  expect(eventSeverity({ method: "transport/error", params: {} })).toBe("warnings");
  expect(eventSeverity({ method: "turn/completed", params: { turn: { status: "completed" } } })).toBeNull();
  expect(eventSeverity({ method: "anything", params: null })).toBeNull();
});
