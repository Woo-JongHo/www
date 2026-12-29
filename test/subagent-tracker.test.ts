/** @verifies RESP-CHAT-ACTIVITY-PROJECTION */
import { expect, test } from "bun:test";
import { createSubagentTracker } from "../src/activity/model/overview/subagents";

test("후속 요청 뒤 도착한 이전 관측 완료는 새 요청을 정산하지 않는다", () => {
  const tracker = createSubagentTracker("parent", "turn");
  function call(seq: number, id: string, tool: string, status: string, completed = false) {
    const method = completed ? "item/completed" : "item/started";
    const item = {
      type: "collabAgentToolCall", id, tool, senderThreadId: "parent",
      receiverThreadIds: ["child"], agentsStates: { child: { status } },
    };
    const params = { item, threadId: "parent", turnId: "turn" };
    tracker.observe({ seq, kind: "notification", method, at: String(seq), params }, "turn", params);
  }
  call(1, "spawn", "spawnAgent", "running");
  call(2, "wait", "wait", "running");
  call(3, "next", "sendInput", "running");
  call(4, "wait", "wait", "completed", true);
  expect(tracker.snapshot().subagents.map(agent => agent.status)).toEqual(["running"]);
  call(5, "next", "sendInput", "errored", true);
  expect(tracker.snapshot().turnResultIssues.get("turn")?.subagentIssue).toBe("하위 작업 실패 1개");
});
