/** @verifies RESP-NATIVE-LIFECYCLE */
import { expect, test } from "bun:test";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createNativeConnection } from "../src/session/main/connection";
import { selected, setup } from "./fixtures/native-session-setup";

async function fixture() {
  const workspace = await mkdtemp(join(tmpdir(), "www-connect-"));
  const events: string[] = [];
  const connection = createNativeConnection({
    appVersion: "test",
    activeProject: async () => ({ workspace }),
    spawnNative(cwd) {
      return spawn(process.execPath, [join(import.meta.dir, "fixtures/chat-ui-app-server.ts")], { cwd });
    },
    starting() { events.push("starting"); },
    ready(_client, generation) { events.push("ready-" + generation); },
    closed() { events.push("closed"); },
    failed() { events.push("failed"); },
    diagnostic(method) { events.push(method); },
    message(_client, message) { events.push(String(message.method)); },
  });
  return { connection, events, async close() {
    await connection.stop();
    await rm(workspace, { recursive: true, force: true });
  } };
}

test("동시 연결은 초기화 한 번을 공유하고 교체한 자식의 늦은 승인·진단을 버린다", async () => {
  const { connection, events, close } = await fixture();
  try {
    const [first, second] = await Promise.all([connection.connect(), connection.connect()]);
    expect(first).toBe(second);
    expect(events).toEqual(["starting", "ready-1"]);
    connection.reset();
    const next = await connection.connect();
    expect(next).not.toBe(first);
    first.emit("message", { id: 123, method: "item/fileChange/requestApproval" });
    first.emit("protocolError", "이전 연결");
    connection.terminate(first);
    expect(events).toEqual(["starting", "ready-1", "starting", "ready-2"]);
    next.emit("message", { id: 123, method: "item/fileChange/requestApproval" });
    expect(events.at(-1)).toBe("item/fileChange/requestApproval");
    expect(connection.client).toBe(next);
    expect(connection.transport).toBe("connected");
    const closed = once(next, "closed");
    connection.terminate(next);
    await closed;
    expect(connection.client).toBeNull();
    expect(connection.transport).toBe("closed");
    await connection.connect();
    expect(events.slice(-3)).toEqual(["closed", "starting", "ready-3"]);
  } finally { await close(); }
});

test("프로젝트 등록 확인 중 선택이 바뀌면 기존 시도는 자식을 띄우지 않고 종료한 탭도 재시작하지 않는다", async () => {
  const { connection, events, close } = await fixture();
  try {
    const pending = connection.connect();
    connection.reset();
    await expect(pending).rejects.toThrow("이전 프로젝트");
    expect(events).toEqual([]);
    await connection.stop();
    await expect(connection.connect()).rejects.toThrow("종료 중");
    expect(connection.generation).toBe(0);
  } finally { await close(); }
});

test("초기화 중 탭을 교체해도 이전 실패가 다음 연결의 진행 상태를 지우지 않는다", async () => {
  const { connection, events, close } = await fixture();
  try {
    const first = connection.connect();
    await Promise.resolve();
    expect(events).toEqual(["starting"]);
    connection.reset();
    const second = connection.connect();
    await expect(first).rejects.toThrow();
    const ready = await second;
    expect(connection.client).toBe(ready);
    expect(connection.generation).toBe(2);
    expect(events).toEqual(["starting", "starting", "ready-2"]);
  } finally { await close(); }
});

for (const limit of ["count", "bytes"]) test(`열린 대화의 전송 준비 중 ${limit} 한도를 넘으면 다시 열기 전까지 전송할 수 없다`, async () => {
  const s = await setup();
  try {
    const session = s.add("ready", s.second);
    const open = () => session.invoke("conversations:open", [selected(session), "history-a"]);
    const send = () => session.invoke("turn:start", [selected(session), "history-a", "전환 확인"]);
    await open();
    const child = s.children[0];
    if (!child) throw new Error("연결된 자식이 없습니다.");
    const pending = send();
    // 작업 패널이 없는 프로젝트에서 연결을 재확인하는 동안 같은 자식의 사건이 들어온다.
    await Promise.resolve();
    const params = { threadId: "history-a", turnId: "busy", itemId: "out", delta: limit === "count" ? "x" : "x".repeat(2 * 1024 * 1024) };
    const line = JSON.stringify({ jsonrpc: "2.0", method: "item/commandExecution/outputDelta", params }) + "\n";
    for (let i = 0; i < (limit === "count" ? 2001 : 2); i++) child.stdout.emit("data", line);
    await expect(pending).rejects.toThrow("보관 한도");
    expect(session.summary().requiresReopen).toBe(true);
    expect(s.latestSummaries()).toMatchObject([{ threadId: "history-a", requiresReopen: true, busy: false }]);
    await expect(send()).rejects.toThrow("명시적으로");
    expect(s.events.some(event => event.method === "turn/userPrompt")).toBe(false);
    expect(await readFile(join(s.second, "fixture-calls.jsonl"), "utf8")).not.toContain('"method":"turn/start"');
    await open();
    expect(session.summary().requiresReopen).toBeUndefined();
    expect(await send()).toMatchObject({ turnId: expect.any(String) });
    expect(s.children).toHaveLength(1);
  } finally { await s.close(); }
});

test("다른 대화를 여는 중 하위 턴 실패는 원래 대화에 한 번만 전달하며 Native가 흉내 낸 알림은 무시한다", async () => {
  const s = await setup();
  try {
    const session = s.add("child-outcome", s.second);
    const open = (id: string) => session.invoke("conversations:open", [selected(session), id]);
    await open("history-a");
    const child = s.children[0];
    if (!child) throw new Error("연결된 자식이 없습니다.");
    const emit = (method: string, params: unknown) => child.stdout.emit("data", JSON.stringify({ jsonrpc: "2.0", method, params }) + "\n");
    emit("item/completed", { threadId: "history-a", turnId: "parent", item: {
      type: "subAgentActivity", kind: "started", id: "activity", agentThreadId: "agent",
    } });
    const turn = { id: "child-turn", rootTurnId: "parent" };
    emit("turn/started", { threadId: "agent", turn });
    expect(session.summary().activeSubagentCount).toBe(1);
    const next = open("history-b");
    emit("www/subagentTurnOutcome", { threadId: "history-a", status: "forged" });
    emit("turn/completed", { threadId: "agent", turn: { ...turn, status: "failed" } });
    await next;
    const outcomes = s.events.filter(event => event.method === "www/subagentTurnOutcome");
    expect(outcomes.map(event => event.params)).toEqual([{
      threadId: "history-a", turnId: "parent", activityId: "activity", agentThreadId: "agent", agentTurnId: "child-turn", status: "failed",
    }]);
    expect(session.summary()).toMatchObject({ threadId: "history-b", activeSubagentCount: 0 });
  } finally { await s.close(); }
});
