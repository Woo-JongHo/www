import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import type { AppEvent, RpcId } from "../../../src/shared";

interface ComparisonWorkspace {
  name: string;
  path: string;
  branch: string | null;
  changes: number;
}

export const comparisonApi = {
  chooseWorkspace: () => invoke<ComparisonWorkspace | null>("choose_workspace"),
  workspace: () => invoke<ComparisonWorkspace>("workspace"),
  startThread: () => invoke<{ threadId: string }>("start_thread"),
  startTurn: (threadId: string, text: string) => invoke<{ turnId: string }>("start_turn", { threadId, text }),
  interrupt: (threadId: string, turnId: string) => invoke<void>("interrupt", { threadId, turnId }),
  respond: (requestId: RpcId, decision: "accept" | "decline", approvalToken: string) =>
    invoke<void>("respond", { requestId, decision, approvalToken }),
  events: () => invoke<AppEvent[]>("events"),
  probeReady: () => invoke<{ enabled: boolean; readinessMs?: number }>("probe_ready"),
  probeFinish: (result: { readinessMs: number } | { error: string }) => invoke<void>("probe_finish", { result }),
  onEvent: (listener: (event: AppEvent) => void) => listen<AppEvent>("app:event", ({ payload }) => listener(payload)),
};
