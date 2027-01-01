/** @verifies RESP-CHAT-WORKSPACE */
import { expect, test } from "bun:test";
import { advanceConversationStream, conversationStatus, initialConversationStream, visibleTurnSummary, workMessageSources, workSourceTarget } from "../src/workspace/selection/conversation-stream";
import { restoreConversationEvents } from "../src/session/main/conversations";
import { project } from "../src/chat/model/projection";
import type { ScopedAppEvent } from "../src/shared";

const selection = { sessionId: "tab", workspaceKey: "repo", processEpoch: "host", selectionEpoch: 1 };
const arrival = { selection, threadId: "a", snapshot: [], live: [], following: false, reset: false, resetActivity: false };

test("Work 결정 출처에는 선택 대화에서 확정된 질문과 답변만 최신순으로 표시한다", () => {
  const message = { kind: "answer", threadId: "a", turnId: "turn", id: "done", text: "최종\n답변", streaming: false } as const;
  expect(workMessageSources([message], null)).toEqual([]);
  expect(workMessageSources([
    { kind: "user", id: "local", threadId: "a", turnId: "turn", text: "질문", state: "accepted", error: null },
    { kind: "user", id: "steer", threadId: "a", turnId: "turn", text: "보충", state: "accepted", error: null, clientUserMessageId: "steer-id" },
    message, { ...message, threadId: "b" }, { ...message, id: "partial", streaming: true },
  ], "a")).toEqual([
    { id: "done", label: "답변 · 최종 답변" },
    { id: "steer", label: "질문 · 보충" },
    { id: "turn", label: "질문 · 질문" },
  ]);
});

function event(seq: number, method = "turn/started", connectionGeneration = 1): ScopedAppEvent {
  return {
    ...selection, seq, method, connectionGeneration, at: "2026-12-29", kind: "notification",
    params: { threadId: "a", turnId: "turn" },
  };
}

test("복원된 Work 출처는 같은 대화·턴의 원본 ID와 복원 ID를 모두 찾으며 중복은 추측하지 않는다", () => {
  const thread = "thread-persisted";
  const turn = { id: "turn-1", status: "completed", items: [
    { type: "userMessage", id: "u-turn-1", content: [{ type: "text", text: "원문" }] },
    { type: "agentMessage", id: "answer:1", text: "답변" },
  ] };
  const restore = (turns: typeof turn[]) => project(restoreConversationEvents(thread, turns, true)
    .map((entry, seq) => ({ ...entry, seq, at: "2027-01-01" }))).blocks;
  const blocks = restore([turn]);
  const historyId = "history:thread-persisted:turn-1:u-turn-1";
  for (const source of ["u-turn-1", historyId, "turn-1"]) expect(workSourceTarget(blocks, thread, source)).toBe(historyId);
  expect(workSourceTarget(blocks, thread, "answer:1")).toBe("thread-persisted:turn-1:answer:1");
  expect(workSourceTarget(blocks, "other", "u-turn-1")).toBeNull();
  expect(workSourceTarget(blocks, thread, "history:thread-persisted:turn-2:u-turn-1")).toBeNull();
  const repeated = restore([turn, { ...turn, id: "turn-2" }]);
  expect(workSourceTarget(repeated, thread, "u-turn-1")).toBeNull();
  expect(workSourceTarget(repeated, thread, historyId)).toBe(historyId);
  expect(workMessageSources(repeated, thread).map(item => item.id)).toContain(historyId);
});

test("이전 내용을 읽는 동안 새 사건만 알리고 중복·다른 선택·다른 대화는 제외한다", () => {
  const first = advanceConversationStream(initialConversationStream(), { ...arrival, live: [event(1)] });
  expect(first.newContent).toBe(true);
  const duplicate = advanceConversationStream(first.next, {
    ...arrival,
    live: [event(1), { ...event(2), selectionEpoch: 2 }, { ...event(3), params: { threadId: "b" } }],
  });
  expect(duplicate.newContent).toBe(false);
  expect(duplicate.next.events.map(entry => entry.seq)).toEqual([1]);
  expect(duplicate.next.activity.processedThrough).toBe(1);
  expect(advanceConversationStream(duplicate.next, { ...arrival, live: [event(4)], following: true }).newContent).toBe(false);
});

test("다른 탭의 같은 사건 번호는 현재 탭의 새 내용을 가리지 않고 손상된 재연결은 세대를 올리지 않는다", () => {
  const previous = advanceConversationStream(initialConversationStream(), { ...arrival, live: [event(7)] });
  const other = { ...selection, sessionId: "another" };
  const next = advanceConversationStream(previous.next, {
    ...arrival, selection: other, live: [
      { ...event(7), ...other },
      { ...event(8, "conversation/reconnected", 9), ...other },
    ],
  });
  expect(next.newContent).toBe(true);
  expect(next.generation).toBe(1);
  expect(next.next.events.map(item => item.sessionId)).toEqual(["another"]);
  const repeat = advanceConversationStream(next.next, { ...arrival, selection: other, live: [{ ...event(7), ...other }] });
  expect(repeat.newContent).toBe(false);
});

test("대화만 전환하면 활동을 유지하고 프로젝트가 바뀌면 양쪽을 함께 초기화한다", () => {
  const before = advanceConversationStream(initialConversationStream(), { ...arrival, live: [event(8)] });
  const conversation = advanceConversationStream(before.next, { ...arrival, threadId: "b", reset: true });
  expect(conversation.next.events).toEqual([]);
  expect(conversation.next.activity.processedThrough).toBe(8);
  const project = advanceConversationStream(conversation.next, {
    ...arrival, selection: { ...selection, workspaceKey: "other", selectionEpoch: 2 }, reset: true, resetActivity: true,
  });
  expect(project.next).toEqual(initialConversationStream());
  expect(project.generation).toBe(0);
});

test("재연결 기록이 대화와 활동을 교체하며 늦은 이전 연결의 사건은 새 내용이 아니다", () => {
  const old = advanceConversationStream(initialConversationStream(), { ...arrival, live: [event(10)] });
  const marker: ScopedAppEvent = {
    ...event(3, "conversation/reconnected", 2),
    params: {
      threadId: "a",
      events: [
        { ...event(1, "transport/status", 2), historical: true, params: { state: "connected", connectionGeneration: 2 } },
        { ...event(2, "thread/configured", 2), historical: true },
      ],
    },
  };
  const restored = advanceConversationStream(old.next, { ...arrival, live: [marker, event(11)] });
  expect(restored.next.events.map(entry => entry.seq)).toEqual([1, 2]);
  expect(restored.next.activity.processedThrough).toBe(2);
  expect(restored.generation).toBe(2);
  expect(restored.newContent).toBe(false);
  const next = advanceConversationStream(restored.next, { ...arrival, live: [event(12), event(4, "turn/started", 2)] });
  expect(next.next.events.map(entry => entry.seq)).toEqual([1, 2, 4]);
  expect(next.newContent).toBe(true);
});

test("보이는 턴의 확정 답변·열린 승인만 집계하고 실패한 요청은 다른 턴에도 남긴다", () => {
  const scope = { threadId: "a", turnId: "turn" };
  const answer = { ...scope, kind: "answer", id: "final", text: "완료", streaming: false } as const;
  const approval = {
    ...scope, kind: "approval", id: "review", requestId: 1, approvalToken: null,
    method: "approval", summary: "검토", supported: true, state: "open", open: true,
  } as const;
  const result = visibleTurnSummary([], [
    { ...scope, kind: "explanation", source: "commentary", id: "process", text: "진행", streaming: false },
    { ...answer, id: "first" }, answer, { ...answer, id: "partial", streaming: true },
    { ...answer, id: "empty", text: " " }, { ...answer, id: "other", turnId: "other" },
    approval, { ...approval, id: "closed", open: false }, { ...approval, id: "old", turnId: "other" },
    { ...scope, kind: "user", id: "failed", state: "failed", error: "실패", turnId: null, text: "요청" },
  ], "turn");
  expect(result.finalAnswer).toBe(answer);
  expect(result.showAnswerJump).toBe(true);
  expect(result.approvalCount).toBe(1);
  expect(result.activeBlocks.map(block => block.id)).toEqual(["process", "first", "final", "partial", "empty", "review", "closed", "failed"]);
  expect(visibleTurnSummary([], [{ ...answer, turnId: null }], null).finalAnswer).toBeUndefined();
});

test("진행 시각은 복원 이력·타 턴·잘못된 날짜를 제외하고 첫 시작과 마지막 실시간 사건을 쓴다", () => {
  const summary = visibleTurnSummary([
    { ...event(1), historical: true },
    { ...event(2), at: "1970-01-01T00:00:00Z" },
    { ...event(3), at: "1970-01-01T00:00:01Z" },
    { ...event(4, "item/completed"), at: "1970-01-01T00:00:02Z" },
    { ...event(5), at: "invalid" },
    { ...event(6), params: { turnId: "other" } },
  ], [], "turn");
  expect(summary.startedAt).toBe(0);
  expect(summary.lastActivityAt).toBe(2000);
});

test("압축 안내는 유휴 상태에서만 상단에 표시하고 미결 승인과 압축 실패 원문을 보존한다", () => {
  const input = {
    sending: false, switching: false, working: false, turn: "completed", turnId: null,
    transport: "connected", interrupt: "idle", approvals: 0,
  } as const;
  const compact = conversationStatus(input, { state: "pending" }, 0);
  expect(compact.compacting).toBe(true);
  expect(compact.compactionNotice).toBe("대화 압축 접수 대기");
  expect(compact.topStatus.label).toBe("대화 압축 중");
  expect(compact.statusText).toBe("실행 종료");
  const blocked = conversationStatus({ ...input, approvals: 1 }, { state: "running" }, 0);
  expect(blocked.topStatus.label).toBe("승인 대기");
  expect(blocked.statusText).toBe("사용자 결정 대기");
  const failed = conversationStatus(input, { state: "failed", message: "압축 실패" }, 1);
  expect(failed.statusText).toBe("사용자 결정 대기");
  expect(failed.compactionNotice).toBe("압축 실패");
  expect(failed.compacting).toBe(false);
});

test("다른 선택의 수신은 기존 화면을 보존하고 활동 초기화는 생략하지 않는다", () => {
  const current = advanceConversationStream(initialConversationStream(), { ...arrival, live: [event(1)] }).next;
  const ignored = advanceConversationStream(current, { ...arrival, live: [{ ...event(2), sessionId: "other" }] });
  expect(ignored.next).toBe(current);
  expect(ignored.newContent).toBe(false);
  const reset = advanceConversationStream(current, { ...arrival, resetActivity: true });
  expect(reset.next.activity).not.toBe(current.activity);
  expect(reset.next.activity.processedThrough).toBe(0);
  expect(reset.next.events).toBe(current.events);
});
