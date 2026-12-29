/**
 * @verifies RESP-CHAT-SESSIONS-REQUESTS
 * @verifies RESP-NATIVE-LIFECYCLE
 */
import { expect, test } from "bun:test";
import { createCodexTurnEngine, type TurnEngine } from "../src/codex/main/turn-engine";
import { nativeTurnStartParams, nativeTurnSteerParams } from "../src/codex/model/native-chat";
import { createNativeLifecycle } from "../src/session/main/native-lifecycle";

test("Codex 엔진은 세 턴 요청과 응답 및 실패를 전달한다", async () => {
  const calls: { method: string; params: unknown }[] = [];
  const failure = new Error("전송 실패");
  const engine = createCodexTurnEngine({ request: async (method, params) => {
    calls.push({ method, params });
    if (method === "turn/interrupt") throw failure;
    return method;
  } });
  const start = { threadId: "thread", prompt: "질문", model: "model", image: "data:image/png;base64,iVBORw0KGgo=", effort: "high", workContext: "맥락" };
  const steer = { threadId: "thread", turnId: "turn", text: "추가", clientUserMessageId: "message", image: "data:image/png;base64,iVBORw0KGgo=", workContext: "맥락" };
  expect(await engine.start(start)).toBe("turn/start");
  expect(await engine.steer(steer)).toBe("turn/steer");
  await expect(engine.interrupt({ threadId: "thread", turnId: "turn" })).rejects.toBe(failure);
  expect(calls).toEqual([
    { method: "turn/start", params: nativeTurnStartParams("thread", "질문", "model", "data:image/png;base64,iVBORw0KGgo=", "high", "맥락") },
    { method: "turn/steer", params: nativeTurnSteerParams("thread", "turn", "추가", "message", "data:image/png;base64,iVBORw0KGgo=", "맥락") },
    { method: "turn/interrupt", params: { threadId: "thread", turnId: "turn" } },
  ]);
});

test("lifecycle은 주입된 엔진에 시작을 위임하고 실패를 전파한다", async () => {
  const failure = new Error("엔진 실패");
  const received: unknown[] = [];
  const engine: TurnEngine = {
    async start(params) { received.push(params); throw failure; },
    async steer() { throw new Error("시작 실패 뒤 추가 지시가 전송됐습니다."); },
    async interrupt() { throw new Error("시작 실패 뒤 중단이 전송됐습니다."); },
  };
  const client = { async request() { throw new Error("직접 요청하면 안 됨"); }, async respond() {} };
  const lifecycle = createNativeLifecycle(() => {}, () => engine);
  lifecycle.markReady(client, "/workspace", "thread");
  const request = { threadId: "thread", prompt: "질문", model: "model", effort: "high", image: ["first", "second"], workContext: "맥락" };
  const pending = lifecycle.start({
    connect: async () => client, valid: () => true, cwd: "/workspace", request,
    restored() { throw Error("준비된 대화를 다시 복원했습니다."); },
    beforeStart() { request.prompt = "다음 입력"; },
  });
  await expect(pending).rejects.toBe(failure);
  expect(received).toStrictEqual([{ ...request, prompt: "질문" }]);
});
