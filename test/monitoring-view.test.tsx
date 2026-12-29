/**
 * @verifies RESP-CHAT-WORKSPACE
 */
import      { expect, test         } from "bun:test"                                    ;
import      { renderToStaticMarkup } from "react-dom/server"                            ;
import      { projectAgentOverview } from "../src/activity/model/agent-overview"                       ;
import type { Block                } from "../src/chat/model/projection"                           ;
import      { MonitoringView       } from "../src/workspace/monitoring/monitoring-view" ;

function command(status: "failed" | "declined" | "unknown"): Block {
  return {
    kind: "command", id: status, threadId: null, turnId: null, command: "bun test",
    cwd: null, output: "", outputTruncated: false, running: false, status,
    exitCode: null, startedAt: null, endedAt: null,
  };
}

function render(panel: "overview" | "events", visible: boolean, activeBlocks: Block[], approvalCount = 0) {
  return renderToStaticMarkup(<MonitoringView
    monitoring={{ visible, panel, setPanel() {}, closeMonitor() {}, monitorButton: { current: null } }}
    theme="dark" workspace={null} sessionId="session" onReturnChat={() => {}}
    activity={{ events: [], threadId: null }}
    sidebar={{ projection: projectAgentOverview([], null), resources: null, sending: false }}
    overview={{
      activeBlocks, approvalCount, statusText: "대기",
      projection: { working: false, turn: "idle", historyTruncated: true },
      chatInput: { working: false, turn: "idle", approvals: 0, interrupt: "idle", transport: "error" },
    }}
  />);
}

test("숨긴 모니터링도 개요 사이드바와 흐름을 유지하고 상세 본문만 비운다", () => {
  const html = render("overview", false, []);
  expect(html).toMatch  (/<section class="monitoring-work"[^>]*hidden/) ;
  expect(html).toContain('data-testid="monitoring-overview"'          ) ;
  expect(html).toContain('class="pbody"></div>'                       ) ;
  expect(html).toContain('data-testid="activity-panel"'               ) ;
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
