/**
 * 한 탭의 연결 세대와 함께 바뀌는 하위 작업·활동 조회·실행 시계를 소유한다.
 * @architecture arch.native.lifecycle
 * @implements RESP-NATIVE-LIFECYCLE
 */
import { randomUUID } from "node:crypto";
import { createActivityInventory } from "../../activity/main/inventory";
import { createCodexTurnEngine, type TurnEngineFactory } from "../../codex/main/turn-engine";
import { createNativeConnection } from "./connection";
import { createNativeLifecycle, createNativeSubagentActivity, createRestoredMessageFilter } from "./native-lifecycle";
import { createNativeTiming } from "./native-timing";
import type { ConversationEvent } from "./conversations";

type ConnectionOptions = Parameters<typeof createNativeConnection>[0];
export interface SessionRuntimeOptions extends Pick<ConnectionOptions,
  "appVersion" | "spawnNative" | "activeProject" | "closed" | "failed" | "message"> {
  createTurnEngine?: TurnEngineFactory;
  publish(event: ConversationEvent): void;
  loadRateLimits(client: Parameters<ConnectionOptions["ready"]>[0]): Promise<void>;
  captureWorkspace(): { cwd: string; current(): boolean };
}

export function createSessionRuntime(options: SessionRuntimeOptions) {
  const { appVersion, spawnNative, activeProject, closed, failed, message, publish } = options;
  const createEngine = options.createTurnEngine ?? createCodexTurnEngine;
  const lifecycle    = createNativeLifecycle(publish, createEngine);
  let subagents      = createNativeSubagentActivity();
  const nativeTiming = createNativeTiming({
    now: () => performance.now(),
    id: randomUUID,
    emit: params => publish({ kind: "notification", method: "diagnostics/timing", params }),
  });

  const connection = createNativeConnection({
    appVersion, spawnNative, activeProject, closed, failed, message,
    starting() { subagents = createNativeSubagentActivity(); },
    ready(client, connectionGeneration) {
      publish({ kind: "transport", method: "transport/connected", params: { connectionGeneration } });
      void options.loadRateLimits(client);
    },
    diagnostic(method, params) { publish({ kind: "transport", method, params }); },
  });

  const inventory = createActivityInventory(client => {
    const scope = options.captureWorkspace();
    return { cwd: scope.cwd, current: () => scope.current() && connection.client === client };
  }, publish);

  function prepareReplay(threadId: string | null, events: readonly ConversationEvent[]) {
    const covered = createRestoredMessageFilter(events);
    if (threadId !== null) subagents.restoreChildren(threadId, events);
    return covered;
  }

  return {
    connection, createEngine, lifecycle, nativeTiming, inventory, prepareReplay,
    get subagents() { return subagents; },
  };
}
