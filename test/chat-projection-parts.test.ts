/** @verifies RESP-CHAT-MESSAGES-PROJECTION */
import { expect, test } from "bun:test";
import type { Block } from "../src/chat/model/projection/blocks";
import { eventThreadId, eventTurnId, object, type ProjectionEvent } from "../src/chat/model/projection/event";
import { createExecutionBlocks } from "../src/chat/model/projection/execution";
import { createPublicMessages } from "../src/chat/model/projection/public-messages";

function input(seq: number, method: string, payload: Record<string, unknown>, closed = false): ProjectionEvent {
  const params = { threadId: "t", turnId: "turn", itemId: "a", ...payload };
  return {
    event           : { kind: "notification", method, seq, at: "2026-01-01T00:00:00Z", params },
    relatedThreadId : eventThreadId(params, null),
    relatedTurnId   : eventTurnId(params, null),
    item            : object(payload.item),
    blockId         : "t:turn:a",
    closed,
    params,
  };
}

test("직접 지정된 대화와 턴이 중첩된 식별자보다 우선하고 빈 문자열은 대체한다", () => {
  const params = { threadId: "outer", turnId: "a", turn: { threadId: "inner", id: "b" }, item: { turnId: "c" } };
  expect(eventThreadId(params, null)).toBe("outer");
  expect(eventTurnId(params, null)).toBe("a");
  expect(eventThreadId({ ...params, threadId: "" }, null)).toBe("inner");
  expect(eventTurnId({ ...params, turnId: "" }, null)).toBe("b");
  expect(eventTurnId({ item: params.item }, null)).toBe("c");
});

test("정산 전에는 명시적인 재개만 허용하고 명령 완료 뒤의 출력을 무시한다", () => {
  const blocks: Block[] = [];
  const commands = createExecutionBlocks(blocks);
  const delta = (seq: number, text: string, resume: boolean) =>
    commands.observe(input(seq, "item/commandExecution/outputDelta", { delta: text }), "s", "t", resume);
  delta(1, "처음", false);
  commands.close(input(2, "turn/completed", {}).event, { threadId: "t", turnId: "turn", interrupted: false });
  delta(3, "무시", false);
  delta(4, "재개", true);
  expect(blocks).toMatchObject([{ kind: "command", output: "처음재개", running: true, endedAt: null }]);
  commands.observe(input(5, "item/completed", { item: { id: "a", type: "commandExecution", command: "test", exitCode: 0 } }), "s", "t", false);
  delta(6, "무시", true);
  expect(blocks).toMatchObject([{ kind: "command", output: "처음재개", running: false, command: "test", status: "completed" }]);
});

test("공개 요약의 완료 보정은 대상 조각만 교체하고 늦은 델타를 막는다", () => {
  const blocks: Block[] = [];
  const messages = createPublicMessages(blocks);
  const delta = (seq: number, text: string) => messages.observe(input(seq, "item/reasoning/summaryTextDelta", { summaryIndex: 0, delta: text }));
  delta(1, "처음");
  messages.observe({ ...input(2, "item/agentMessage/delta", { delta: "다른 답변" }), blockId: "t:turn:b" });
  delta(3, "끝");
  const warning = messages.observe(input(4, "item/completed", { item: { id: "a", type: "reasoning", summary: ["정정"] } }, true));
  delta(5, "늦은 조각");
  messages.finish();
  expect(warning?.message).toContain("공개 요약");
  expect(blocks).toMatchObject([
    { kind: "explanation", text: "처음", streaming: false },
    { kind: "answer", text: "다른 답변" },
    { kind: "explanation", text: "끝", streaming: false, summaryText: "정정", summarySpanCount: 2 },
  ]);
});
