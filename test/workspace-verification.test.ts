/** @verifies RESP-CHAT-WORKSPACE */
import { expect, test } from "bun:test";
import type { Block } from "../src/chat/model/projection";
import { conversationKey } from "../src/chat/model/chat-state";
import { hasTestCases, testLinksFor, testRequestsFor } from "../src/verification/requests";

function command(turnId: string, text = "bun test", threadId = "one"): Extract<Block, { kind: "command" }> {
  return {
    kind: "command", id: text, threadId, turnId, command: text, cwd: null, output: "", outputTruncated: false,
    running: false, status: "completed", exitCode: 0, startedAt: null, endedAt: null,
  };
}

test("TEST는 선택한 대화의 검사만 요청별로 묶고 최근 순서와 요청 제목을 유지한다", () => {
  const blocks: Block[] = [
    { kind: "user", id: "u", threadId: "one", turnId: "a", text: "  점검  ", state: "accepted", error: null },
    command("a"), command("a", "npm run test"), command("b", "node --test"), command("b", "echo test"),
    command("b", "bun test", "two"),
  ];
  const requests = testRequestsFor(blocks, "one", "b", false);
  expect(requests.map(({ label, commands }) => [label, commands.map(block => block.command)])).toEqual([
    ["최근 요청 · 요청 2", ["node --test"]],
    ["이전 요청 · 점검", ["bun test", "npm run test"]],
  ]);
  expect(testRequestsFor(blocks, "one", "c", false)[0]).toEqual({ turnId: "c", label: "최근 요청 · 관측 결과 없음", commands: [] });
  expect(testRequestsFor(blocks, "one", "c", false, true)[0]).toEqual({ turnId: "c", label: "최근 요청 · 실행 중", commands: [] });
  expect(testRequestsFor(blocks, "one", "b", true)[0]).toEqual({ turnId: "__pending__", label: "최근 요청 · 관측 결과 확인 중", commands: [] });
});

test("출력이 없어도 셸이 따옴표로 감싼 테스트 명령만 요청에 남긴다", () => {
  const runs = [command("a", "/bin/bash -c 'bun test'"), command("a", '/bin/zsh -lc "node --test"'), command("a", "cd src && bun test")];
  const blocks = [...runs, command("a", "bash -c 'bun testing'"), command("a", "echo 'bun test'")];
  blocks.push(command("a", "echo '안내; bun test'"), command("a", 'printf "출력 && npm test"'));
  expect(testRequestsFor(blocks, "one", "a", false)[0].commands).toEqual(runs);
});

test("작업 검증보다 요청을 먼저 여는 기준은 명령 수가 아니라 관측한 사례다", () => {
  const run = command("a");
  expect(hasTestCases([run])).toBe(false);
  run.testObservation = { recognized: true, cases: [], omitted: 0 };
  expect(hasTestCases([run])).toBe(false);
  run.testObservation = { recognized: true, cases: [{ name: "사례", status: "passed" }], omitted: 0 };
  expect(hasTestCases([run])).toBe(true);
});

test("TEST 요청 제목은 다른 대화의 같은 턴이나 추가 지시로 바뀌지 않는다", () => {
  const prompt: Extract<Block, { kind: "user" }> = {
    kind: "user", id: "u", threadId: "one", turnId: "a", text: "원래 요청", state: "accepted", error: null,
  };
  const blocks: Block[] = [
    prompt, command("a"),
    { ...prompt, id: "steer", text: "추가 지시", steerStatus: "accepted" },
    { ...prompt, id: "other", threadId: "two", text: "다른 대화" },
  ];
  expect(testRequestsFor(blocks, "one", "a", false)[0].label).toBe("최근 요청 · 원래 요청");
  expect(testRequestsFor(blocks.slice(0, 3), "one", "a", false)[0].label).toBe("최근 요청 · 원래 요청");
});

test("TEST 링크는 성공한 턴과 중단된 최근 턴을 구분하며 전환·실행 중에는 잘못된 요청을 노출하지 않는다", () => {
  const requests = testRequestsFor([command("a"), command("b")], "one", "b", false);
  const context = {
    projection: {
      threadId: "one",
      terminalTurns: new Map([[conversationKey("one", "a"), "completed"], [conversationKey("one", "b"), "interrupted"]] as const),
    },
    threadId: "one", visibleTurnId: "b", working: false, summaryBlocked: false,
  };
  expect(testLinksFor(requests, context)).toEqual({ eligible: new Set(["a"]), showTestSummary: true, testLinkTurn: "b" });
  expect(testLinksFor(requests, { ...context, threadId: "two" })).toEqual({ eligible: new Set(), showTestSummary: false, testLinkTurn: null });
  expect(testLinksFor(requests, { ...context, summaryBlocked: true }).testLinkTurn).toBeNull();
  expect(testLinksFor(requests, { ...context, visibleTurnId: "a", working: true }).eligible.size).toBe(0);
});
