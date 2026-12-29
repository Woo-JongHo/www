/** @verifies RESP-CHAT-WORKSPACE */
import { expect, test } from "bun:test";
import { advanceConversationStream, initialConversationStream } from "../src/workspace/selection/conversation-stream";
import type { ScopedAppEvent } from "../src/shared";

const selection = { sessionId: "tab", workspaceKey: "repo", processEpoch: "host", selectionEpoch: 1 };
const arrival = { selection, threadId: "a", snapshot: [], live: [], following: false, reset: false, resetActivity: false };

function event(seq: number, method = "turn/started", connectionGeneration = 1): ScopedAppEvent {
  return {
    ...selection, seq, method, connectionGeneration, at: "2026-12-29", kind: "notification",
    params: { threadId: "a", turnId: "turn" },
  };
}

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
