/** @verifies RESP-CHAT-WORKSPACE */
import      { expect, test    } from "bun:test"                                 ;
import      { refreshSnapshot } from "../src/workspace/dashboard/use-dashboard" ;

test("뒤늦게 도착한 이전 조회와 선택 변경 전 오류를 무시한다", async () => {
  const selection = {
    current: { workspaceKey: "www", selectionEpoch: 1, processEpoch: "p" },
  };
  const generation            = { current: 0 } ;
  const events     : string[] = []             ;
  const refresh = (dashboard: Parameters<typeof refreshSnapshot>[0]["dashboard"]) =>
    refreshSnapshot({ dashboard }, selection, generation, data => events.push(data.capturedAt),
      error => events.push(error), () => events.push("끝"));

  const old = refresh(async () => ({ capturedAt: "이전", projects: [] }));
  await refresh(async () => ({ capturedAt: "최근", projects: [] }));
  await old;
  expect(events).toEqual(["최근", "끝"]);

  const failed = refresh(async () => { throw new Error("이전 오류"); });
  selection.current = { ...selection.current, selectionEpoch: 2 };
  await failed;
  expect(events).toEqual(["최근", "끝", "끝"]);

  const disposed = refresh(async () => ({ capturedAt: "정리 후", projects: [] }));
  generation.current++;
  await disposed;
  expect(events).toEqual(["최근", "끝", "끝"]);
});
