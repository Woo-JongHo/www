/**
 * @verifies RESP-CHAT-MESSAGES-PROJECTION
 * @verifies RESP-CHAT-ACTIVITY-PROJECTION
 */
import { expect, test } from "bun:test";
import { project } from "../src/chat/model/projection";
import { projectAgentOverview } from "../src/activity/model/agent-overview";
import type { AppEvent } from "../src/shared";

function event(seq: number, method: string, fields: object): AppEvent {
  return { seq, at: `time-${seq}`, kind: "notification", method, params: { threadId: "t", turnId: "a", ...fields } };
}

const start = event(1, "turn/started", { turn: { id: "a" } });
const summary = (seq: number, delta: string) => event(seq, "item/reasoning/summaryTextDelta", { itemId: "s", summaryIndex: 0, delta });

test("보관된 명령 사이의 공개 설명을 정정해도 명령 순서와 개요의 원문은 독립적으로 유지된다", () => {
  const retained = [event(4, "item/completed", {
    item: { id: "c", type: "commandExecution", command: "check", exitCode: 0, aggregatedOutput: "ok" },
  })];
  const events = [
    start,
    event(2, "turn/plan/updated", { plan: [{ step: "검증", status: "inProgress" }] }),
    summary(3, "이전"),
    summary(5, "설명"),
    event(6, "item/completed", { item: { id: "s", type: "reasoning", summary: ["최종 설명"] } }),
    event(7, "turn/completed", { turn: { id: "a", status: "completed" } }),
    summary(8, "지연된 조각"),
  ];
  const result = project(events, retained);
  expect(result.blocks).toMatchObject([
    { kind: "explanation", text: "최종", streaming: false },
    { kind: "command", status: "completed", output: "ok" },
    { kind: "explanation", text: " 설명", summaryText: "최종 설명", summaryFirstSeq: 3, summarySpanCount: 2 },
  ]);
  expect(result.protocolWarning?.at).toBe("time-6");
  expect(projectAgentOverview(events, "t", undefined, retained, result.blocks).judgment)
    .toMatchObject({ source: "reasoningSummary", text: "최종 설명", planIndex: 0, streaming: false });
});

test("같은 턴을 다시 투영할 때 이전 실행의 하위 작업과 하네스 영수증을 재사용하지 않는다", () => {
  const stage = { workId: "work-36d312bc-a767-4e3e-a581-01898b35f75f", phase: "verify", attemptId: "one" };
  const declaration = event(2, "www/developmentStage", { ...stage, source: "role_declaration", status: "running" });
  const call = event(3, "item/started", { item: {
    id: "spawn", type: "collabAgentToolCall", tool: "spawnAgent", senderThreadId: "t",
    receiverThreadIds: ["child"], agentsStates: { child: { status: "running" } },
  } });
  const receipt = event(4, "www/harnessObserved", {
    ...stage, source: "workflow_receipt", outcome: "passed", completedAt: "2026-12-12T02:00:00.000Z",
  });
  const first = projectAgentOverview([start, declaration, call, receipt], "t");
  const replay = projectAgentOverview([start, declaration], "t");
  expect(first.subagentResultIssue).toContain("진행 중 1개");
  expect(first.selectionBasis).toContain("하네스 실행 확인");
  expect(replay.subagents).toEqual([]);
  expect(replay.subagentResultIssue).toBeNull();
  expect(replay.selectionBasis).toContain("하네스 실행 미연결");
  expect(replay.selectedSkillId).toBe("www-verify");
});
