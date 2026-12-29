/**
 * @verifies RESP-NATIVE-LIFECYCLE
 * @verifies RESP-NATIVE-LAUNCH
 */
import { expect, test } from "bun:test";
import { createSessionRuntime } from "../src/session/main/session-runtime";
import { registerDevelopment } from "../src/session/main/development-tools";
import { registerTurnControl } from "../src/session/main/turn-control";
import { createTurnPanel } from "../src/session/main/turn-panel";
import { createCodexTurnEngine } from "../src/codex/main/turn-engine";
import { runNativeSideQuestion } from "../src/session/main/native-side-question";

test("닫는 탭과 다른 대화의 턴 요청은 연결 전에 차단하고 처리한 요청만 상태를 알린다", async () => {
  let stopping = false;
  let changes = 0;
  let connections = 0;
  const workspace = () => "/fixture";
  const activeProject = async () => ({ workspace: workspace() });
  const unexpected = (): never => { throw Error("unexpected native call"); };
  const { channels } = createSessionRuntime({
    appVersion: "test", activeProject, stopping: () => stopping, changed: () => changes++,
    starting: unexpected, closed: unexpected, failed: unexpected, message: unexpected,
    publish: unexpected, captureWorkspace: unexpected,
  });
  const development = registerDevelopment(channels.handle, {
    policyRoot: workspace(), workspace, activeProject, publish: unexpected, pendingPlanSteer: () => null,
  });
  development.startTurn(["a"]);
  expect(development.acceptSteer(["a"])).toBe(false);
  expect(development.acceptSteer(["b"])).toBe(true);
  development.startTurn(["b"]);
  expect(development.hasNewPlan(["a"])).toBe(true);
  const panel = createTurnPanel({
    publish: unexpected, enabled: () => false, busy: () => false, switching: () => false,
    thread: () => "current", workspace, selectionGuard: () => () => true,
  });
  registerTurnControl(channels.handle, {
    panel, development, createEngine: createCodexTurnEngine, connect: async () => { connections++; return unexpected(); },
    publish: unexpected, startTurn: unexpected, isCurrent: () => true, cancelTiming: unexpected,
    selection: () => ({ workspaceKey: "key", selectionEpoch: 1, processEpoch: "p" }),
    current: () => ({ workspace: workspace(), activeThreadId: "current", activeTurnId: null, client: null, busy: false, approvals: 0 }),
    assertConversationIdle() {}, publishPlanAmbiguity: unexpected,
  });
  await expect(channels.invoke("turn:start", [{}, "old"])).rejects.toThrow("현재 선택한 대화");
  expect(changes).toBe(2);
  stopping = true;
  await expect(channels.invoke("turn:start", [{}, "current"])).rejects.toThrow("닫고");
  expect(changes).toBe(2);
  expect(connections).toBe(0);
});

test("취소된 사이드 질문은 실행 전에 같은 취소 사유로 종료한다", async () => {
  const reason = new Error("tab closed");
  await expect(runNativeSideQuestion("cancel", [], AbortSignal.abort(reason))).rejects.toBe(reason);
});
