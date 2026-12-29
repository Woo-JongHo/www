/** @verifies RESP-NATIVE-LIFECYCLE */
import { expect, test } from "bun:test";
import { spawn } from "node:child_process";
import { JsonRpcClient } from "../src/codex/main/rpc";
import { createThreadTransition } from "../src/session/main/thread-transition";

function client() {
  return new JsonRpcClient(spawn(process.execPath, ["-e", "process.exit(0)"]));
}
const selection = { selectionEpoch: 4, processEpoch: "process", workspaceKey: "workspace" };

test("전환 중 이전 대화와 후보 대화의 사건을 순서대로 한 번만 인출한다", () => {
  const source = client();
  const queue = createThreadTransition("open", "new", "old", selection, source);
  queue.hold(source, "new", { id: 1 });
  queue.hold(source, "old", { id: 2 });
  queue.hold(source, "other", { id: 3 });
  queue.hold(source, "new", { id: 4 });
  expect(queue.takePrevious()).toEqual({ threadId: "old", messages: [{ id: 2 }] });
  expect(queue.takePrevious()).toBeNull();
  expect(queue.takeIncoming()).toEqual([{ id: 1 }, { id: 4 }]);
  expect(queue.takeIncoming()).toEqual([]);
});

test("복원 대기 중 다른 연결의 사건은 새 대화로 재생할 수 없다", () => {
  const queue = createThreadTransition("reconnect", "same", "same", selection, null);
  const active = client();
  queue.hold(active, "same", { id: 1 });
  const different = client();
  expect(() => queue.bind(different)).toThrow("연결이 변경");
  queue.hold(different, "same", { id: 2 });
  expect(() => queue.takeIncoming()).toThrow("연결이 변경");
  expect(queue.takePrevious()).toBeNull();
});

test("이전 대화의 승인과 후보 사건이 하나의 보관 한도를 공유한다", () => {
  const active = client();
  const queue = createThreadTransition("open", "new", "old", selection, active);
  queue.hold(active, "old", { id: 1 });
  for (let i = 0; i < 1999; i++) queue.hold(active, "new", { id: i });
  expect(queue.error).toBeNull();
  queue.hold(active, "new", { id: "overflow" });
  expect(queue.takePrevious()?.messages).toEqual([{ id: 1 }]);
  expect(() => queue.takeIncoming()).toThrow("한도");
});
