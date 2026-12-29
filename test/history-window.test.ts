/** @verifies RESP-CHAT-WORKSPACE */
import { expect, test } from "bun:test";
import { historyWindow } from "../src/workspace/selection/use-history-page";
import type { ScopedAppEvent } from "../src/shared";

function event(seq: number, method: string, params: unknown): ScopedAppEvent {
  return { seq, method, params, historical: true, at: "", kind: "notification",
    processEpoch: "host", workspaceKey: "repo", selectionEpoch: 1, connectionGeneration: 1 };
}

function turn(seq: number, id: string): ScopedAppEvent[] {
  return [
    event(seq, "turn/started", { turn: { id } }),
    event(seq + 1, "turn/userPrompt", { text: id }),
    event(seq + 2, "turn/startAccepted", { turnId: id }),
    event(seq + 3, "turn/completed", { turn: { id } }),
  ];
}

test("경계에 겹치는 턴은 ID가 없는 질문까지 한 번만 보여주고 두 구간의 누락 사유를 보존한다", () => {
  const before = { turnId: "a", reason: "not_loaded" };
  const after = { turnId: "b", reason: "source_omitted" };
  const result = historyWindow(
    [event(-9, "conversation/restored", { gaps: [before] }), ...turn(-8, "first"), ...turn(-4, "shared")],
    [event(1, "conversation/restored", { gaps: [after] }), ...turn(2, "shared"), ...turn(6, "last")],
  );
  expect(result.filter(row => row.method === "turn/userPrompt").map(row => row.params)).toEqual([{ text: "first" }, { text: "shared" }, { text: "last" }]);
  expect(result.find(row => row.method === "conversation/restored")?.params).toMatchObject({ gaps: [before, after], complete: false });
});

test("실시간 버퍼 시작에서 잘린 완료 턴을 조회하면 이전 페이지에서 질문과 결과를 온전히 복원한다", () => {
  const tail = [event(1, "conversation/restored", { reload: true }), ...turn(2, "cut").slice(-1), ...turn(6, "latest")];
  const rows = historyWindow(turn(-4, "cut"), tail);
  expect(rows.filter(row => row.method === "turn/userPrompt").map(row => row.params)).toEqual([{ text: "cut" }, { text: "latest" }]);
  expect(rows.filter(row => row.method === "turn/completed")).toHaveLength(2);
});
