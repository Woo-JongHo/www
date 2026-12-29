/**
 * @architecture arch.native.lifecycle
 * @implements RESP-NATIVE-LIFECYCLE
 */
import { createConversationService, subagentObservation, type ConversationEvent, type RestoredConversation, type SubagentObservation, type SubagentTurnOutcome } from "./conversations";
import { createCodexTurnEngine, type TurnEngineFactory, type TurnStartRequest } from "../../codex/main/turn-engine";
import type { RpcId } from "../../contracts/model/events";

type Client = {
  request(method: string, params: unknown): Promise<unknown>;
  respond(id: RpcId, result: unknown): Promise<void>;
};
type Emit = (event: ConversationEvent) => void;
interface Approval {
  client: Client;
  requestId: RpcId;
  threadId: string;
  attempted: boolean;
  token: string;
}

function object(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

export function createNativeSubagentActivity() {
  const children = new Set<string>();
  const active = new Map<string, string | null>();
  const firstTurns = new Map<string, { threadId: string; turnId: string; parentThreadId: string; activityId: string; agentTurnId: string | null; ended: boolean }>();
  const followups = new Map<string, SubagentTurnOutcome>();
  const parentTurns = new Map<string, string>();
  const childRootTurns = new Map<string, string>();
  const terminalTurns = new Set<string>();
  const terminalAgentStatuses = new Set(["completed", "interrupted", "errored", "shutdown", "notFound"]);

  function rememberChild(threadId: string, turnId: unknown, item: Record<string, unknown>, restored: boolean, parentThreadId = threadId): boolean {
    const id = item.agentThreadId;
    if (item.type !== "subAgentActivity" || item.kind !== "started" || typeof id !== "string" || !id || id === threadId
      || children.has(id) || typeof turnId !== "string" || !turnId || typeof item.id !== "string" || !item.id) return false;
    children.add(id);
    firstTurns.set(id, { threadId, turnId, parentThreadId, activityId: item.id, agentTurnId: null, ended: restored });
    if (!restored) active.set(id, null);
    return true;
  }

  function observeChildTurn(method: string, sender: string, turnId: string, rootTurnId: unknown, status: unknown): SubagentTurnOutcome | undefined {
    const key = JSON.stringify([sender, turnId]);
    const first = firstTurns.get(sender);
    if (method === "turn/started" && !terminalTurns.has(key) && active.get(sender) !== turnId) {
      active.set(sender, turnId);
      if (first && typeof rootTurnId === "string" && parentTurns.get(rootTurnId) === first.threadId) childRootTurns.set(sender, rootTurnId);
      else childRootTurns.delete(sender);
      if (first && !first.ended) first.agentTurnId ??= turnId;
      if (first?.ended && typeof rootTurnId === "string" && parentTurns.get(rootTurnId) === first.threadId) {
        const outcome: SubagentTurnOutcome = { threadId: first.threadId, turnId: rootTurnId, activityId: first.activityId, agentThreadId: sender, agentTurnId: turnId, status: "running", followup: true };
        followups.set(sender, outcome);
        return outcome;
      }
    }
    if (method === "turn/completed" && (status === "completed" || status === "interrupted" || status === "failed")) {
      terminalTurns.add(key);
      const activeTurn = active.get(sender);
      if (activeTurn === turnId || activeTurn === null) {
        active.delete(sender);
        childRootTurns.delete(sender);
      }
      if (first && !first.ended && first.agentTurnId === turnId) {
        first.ended = true;
        if (activeTurn === turnId && rootTurnId === first.turnId && (status === "failed" || first.parentThreadId !== first.threadId)) {
          return { threadId: first.threadId, turnId: first.turnId, activityId: first.activityId, agentThreadId: sender, agentTurnId: turnId, status };
        }
      }
      const followup = followups.get(sender);
      if (followup?.agentTurnId === turnId && activeTurn === turnId) {
        followups.delete(sender);
        if (followup.turnId === rootTurnId) return { ...followup, status };
      }
    }
  }

  function observeCollaboration(method: string, sender: string, item: Record<string, unknown>, remember: (id: unknown) => void): void {
    if (item.type !== "collabAgentToolCall" || item.senderThreadId !== sender || !Array.isArray(item.receiverThreadIds) || !object(item.agentsStates)) return;
    for (const id of item.receiverThreadIds) {
      if (typeof id !== "string") continue;
      const state = item.agentsStates[id];
      if (!object(state) || typeof state.status !== "string") continue;
      if (item.tool === "spawnAgent" && (state.status === "pendingInit" || state.status === "running")) remember(id);
      if (method === "item/completed" && terminalAgentStatuses.has(state.status) && active.get(id) === null) active.delete(id);
    }
  }

  return {
    get count() { return active.size; },
    restoreChildren(threadId: string, events: readonly ConversationEvent[]): void {
      for (const event of events) {
        if (!event.historical || !object(event.params)
          || event.params.threadId !== threadId || !object(event.params.item)) continue;
        if (event.method === "item/completed") rememberChild(threadId, event.params.turnId, event.params.item, true);
        const parent = event.params.parentThreadId;
        if (event.method === "www/subagentObserved" && typeof parent === "string" && firstTurns.get(parent)?.threadId === threadId) {
          rememberChild(threadId, event.params.turnId, event.params.item, true, parent);
        }
      }
    },
    observe(method: string, params: unknown, root: string | null): SubagentTurnOutcome | SubagentObservation | undefined {
      if (!object(params) || typeof params.threadId !== "string") return;
      const sender = params.threadId;
      const child = children.has(sender);
      if (method === "turn/started" && sender === root && object(params.turn) && typeof params.turn.id === "string") {
        parentTurns.set(params.turn.id, sender);
      }
      if ((method === "turn/started" || method === "turn/completed") && child && object(params.turn) && typeof params.turn.id === "string") {
        return observeChildTurn(method, sender, params.turn.id, params.turn.rootTurnId, params.turn.status);
      }
      if ((method !== "item/started" && method !== "item/completed") || (sender !== root && !child) || !object(params.item)) return;
      const item = params.item;
      const remember = (id: unknown) => {
        if (typeof id !== "string" || !id || id === sender || id === root || children.has(id)) return;
        children.add(id);
        active.set(id, null);
      };
      if (item.type === "subAgentActivity" && typeof item.agentThreadId === "string") {
        if (item.kind === "started") {
          if (sender === root) rememberChild(sender, params.turnId, item, false);
          const owner = firstTurns.get(sender)?.threadId;
          const rootTurnId = childRootTurns.get(sender);
          if (root && owner === root && rootTurnId && typeof params.turnId === "string" && active.get(sender) === params.turnId) {
            const birth = subagentObservation({ threadId: root, turnId: rootTurnId, parentThreadId: sender, parentTurnId: params.turnId }, item);
            if (birth && rememberChild(root, rootTurnId, birth.item, false, sender)) return birth;
          }
          remember(item.agentThreadId);
        }
        if ((item.kind === "interrupted" || item.kind === "completed") && active.get(item.agentThreadId) === null) active.delete(item.agentThreadId);
      }
      observeCollaboration(method, sender, item, remember);
    },
  };
}

function publicFieldsMatch(saved: unknown, live: unknown): boolean {
  if (saved === null) return live === null || live === undefined;
  if (Array.isArray(saved)) return Array.isArray(live) && saved.length === live.length && saved.every((part, index) => publicFieldsMatch(part, live[index]));
  if (object(saved)) return object(live) && Object.entries(saved).every(([key, value]) => key === "completedAtMs" ||
    publicFieldsMatch(value, key === "phase" && live[key] !== "commentary" ? null : live[key]));
  return saved === live;
}

/** 같은 Native turn/item의 최종 snapshot이 이미 포함한 알림만 재생에서 제외한다. */
export function createRestoredMessageFilter(events: readonly ConversationEvent[]) {
  const finished = new Map<string, string>();
  const items = new Map<string, Record<string, unknown>>();
  const coveredDeltas = new Set(["item/started", "item/agentMessage/delta", "item/reasoning/summaryTextDelta", "item/reasoning/summaryPartAdded", "item/commandExecution/outputDelta", "item/fileChange/outputDelta"]);
  for (const event of events) {
    if (event.method !== "turn/completed" || !object(event.params) || !object(event.params.turn)) continue;
    const turn = event.params.turn;
    if (typeof event.params.threadId === "string" && typeof turn.id === "string" && typeof turn.status === "string" && ["completed", "interrupted", "failed"].includes(turn.status)) finished.set(JSON.stringify([event.params.threadId, turn.id]), turn.status);
  }
  for (const event of events) {
    if (event.method !== "item/completed" || !object(event.params) || !object(event.params.item)) continue;
    const { threadId, turnId, item } = event.params;
    if (typeof threadId === "string" && typeof turnId === "string" && finished.has(JSON.stringify([threadId, turnId])) && typeof item.id === "string") items.set(JSON.stringify([threadId, turnId, item.id]), item);
  }
  return (message: { id?: unknown; method?: unknown; params?: unknown }): boolean => {
    if (message.id !== undefined || !object(message.params)) return false;
    const params = message.params;
    if (typeof params.threadId !== "string") return false;
    const turn = object(params.turn) ? params.turn : null;
    if ((message.method === "turn/started" || message.method === "turn/completed") && turn && typeof turn.id === "string") {
      const key = JSON.stringify([params.threadId, turn.id]);
      return finished.has(key) && (message.method === "turn/started" || finished.get(key) === turn.status);
    }
    const item = object(params.item) ? params.item : null;
    const itemId = item?.id ?? params.itemId;
    if (typeof params.turnId !== "string" || typeof itemId !== "string") return false;
    const saved = items.get(JSON.stringify([params.threadId, params.turnId, itemId]));
    if (!saved) return false;
    // snapshot의 선택 공개 필드가 빠졌어도 큐의 정식 완료에 있는 값은 재생한다.
    const enriched = item && ["aggregatedOutput", "changes", "summary", "model", "reasoningEffort"].some(key => !(key in saved) && key in item);
    return message.method === "item/completed" ? !enriched && publicFieldsMatch(saved, item) : typeof message.method === "string" && coveredDeltas.has(message.method);
  };
}

/** 연결 객체가 달라지면 저장된 thread도 read/resume 전에는 준비된 것이 아니다. */
export function createNativeLifecycle(emit: Emit, createEngine: TurnEngineFactory = createCodexTurnEngine) {
  let subagents = createNativeSubagentActivity();
  let ready: { client: Client; cwd: string; threadId: string } | null = null;
  let unacceptedOpen: { client: Client | null; cwd: string; threadId: unknown } | null = null;
  let starting = false;
  let mutation: { client: Client; threadId: string } | null = null;
  let interruptedThread: string | null = null;
  const pending = new Map<RpcId, Approval>();
  let nextApproval = 0;
  const checked = (client: Client, valid: () => boolean, boundary?: (method: string, status: "started" | "completed" | "failed") => void) => ({
    async request(method: string, params: unknown) {
      if (!valid()) throw new Error("Native 연결 또는 대화 선택이 변경됐습니다.");
      boundary?.(method, "started");
      try {
        assertCurrent(valid());
        if (method === "turn/start") assertNoApproval();
        const result = await client.request(method, params);
        if (!valid()) throw new Error("Native 연결 또는 대화 선택이 변경됐습니다.");
        boundary?.(method, "completed");
        return result;
      } catch (error) {
        boundary?.(method, "failed");
        throw error;
      }
    }
  });
  function assertCurrent(valid: boolean) {
    if (!valid) throw new Error("Native 연결 또는 대화 선택이 변경됐습니다.");
  }

  // 명시적 열기와 자동 복원은 같은 준비 건을 한 번만 수용한다.
  async function prepare(client: Client, cwd: string, threadId: unknown, valid: () => boolean, boundary?: Parameters<typeof checked>[2]) {
    const preparation = { client, cwd, threadId };
    unacceptedOpen = preparation;
    if (ready?.client === client && ready.cwd === cwd && ready.threadId === threadId) ready = null;
    const current = () => valid() && unacceptedOpen === preparation;
    const restored = await createConversationService(checked(client, current, boundary), cwd).open(threadId);
    assertCurrent(current());
    function accept(accepted: () => boolean) {
      // 명시적 열기는 화면 전환을 마친 뒤의 새 선택을 기준으로 확인한다.
      assertCurrent(unacceptedOpen === preparation);
      assertCurrent(accepted() && unacceptedOpen === preparation);
      interruptedThread = null;
      ready = { client, cwd, threadId: restored.threadId };
      unacceptedOpen = null;
    }
    return { restored, accept, current };
  }

  function assertNoApproval() {
    if (pending.size > 0) throw new Error("복원 중 도착한 승인 요청을 먼저 처리해 주세요.");
  }

  const currentApproval = (id: RpcId, approval: Approval, valid: () => boolean) => valid() && pending.get(id) === approval;
  return {
    createEngine,
    get subagents() { return subagents; },
    beginConnection() {
      // 하위 턴은 프로세스별로 분리한다. 미확정 중단과 진행 중인 시작 잠금은 유지한다.
      subagents = createNativeSubagentActivity();
      ready = null;
      if (unacceptedOpen) unacceptedOpen = { ...unacceptedOpen, client: null };
    },
    prepareReplay(threadId: string | null, events: readonly ConversationEvent[]) {
      const covered = createRestoredMessageFilter(events);
      if (threadId !== null) subagents.restoreChildren(threadId, events);
      return covered;
    },
    isReady(client: Client, cwd: string, threadId: string): boolean {
      return ready?.client === client && ready.cwd === cwd && ready.threadId === threadId && interruptedThread !== threadId;
    },
    get approvalCount() { return pending.size; },
    markReady(client: Client, cwd: string, threadId: string) { ready = { client, cwd, threadId }; unacceptedOpen = null; },
    reset() { ready = null; interruptedThread = null; unacceptedOpen = null; },
    closed(client: Client, message: string, activeThread: string | null = null) {
      interruptedThread = activeThread ?? (mutation?.client === client ? mutation.threadId : interruptedThread);
      if (ready?.client === client) ready = null;
      if (unacceptedOpen?.client === client) unacceptedOpen = { ...unacceptedOpen, client: null };
      for (const [requestId, approval] of pending) {
        if (approval.client !== client) continue;
        pending.delete(requestId);
        emit({ kind: "notification", method: "approval/uncertain", params: { threadId: approval.threadId, message }, approvalToken: approval.token, requestId });
      }
    },
    async open(client: Client, cwd: string, threadId: unknown, valid: () => boolean) {
      const { restored, accept, current } = await prepare(client, cwd, threadId, valid);
      assertCurrent(current());
      return { ...restored, accept };
    },
    async start(options: {
      connect(): Promise<Client>;
      valid(client: Client): boolean;
      cwd: string;
      request: TurnStartRequest;
      restored(value: RestoredConversation): void;
      beforeStart(): void;
      requestBoundary?(method: string, status: "started" | "completed" | "failed"): void;
    }) {
      const request = { ...options.request };
      const { threadId } = request;
      if (starting) throw new Error("Native 요청을 준비하고 있습니다.");
      if (interruptedThread === threadId) throw new Error("이전 턴의 종료를 확인할 수 없습니다. 대화를 명시적으로 다시 열어 주세요.");
      if (unacceptedOpen?.cwd === options.cwd && unacceptedOpen.threadId === threadId) throw new Error("복원 수용이 끝나지 않았습니다. 대화를 명시적으로 다시 열어 주세요.");
      starting = true;
      try {
        const client = await options.connect();
        const valid = () => options.valid(client);
        assertCurrent(valid());
        if (ready?.client !== client || ready.cwd !== options.cwd || ready.threadId !== threadId) {
          const { restored, accept, current } = await prepare(client, options.cwd, threadId, valid, options.requestBoundary);
          assertCurrent(current());
          options.restored(restored);
          accept(valid);
        }
        const accepted = ready;
        const current = () => valid() && accepted !== null && ready === accepted && interruptedThread !== threadId;
        assertCurrent(current());
        assertNoApproval();
        options.beforeStart();
        assertCurrent(current());
        assertNoApproval();
        const transport = checked(client, current, options.requestBoundary);
        mutation = { client, threadId };
        return await createEngine(transport).start(request);
      } finally { mutation = null; starting = false; }
    },
    approval(client: Client, requestId: RpcId, threadId: unknown): string | null {
      if (pending.has(requestId)) return null;
      if (typeof threadId !== "string" || !threadId) return null;
      const token = `www-approval-${++nextApproval}`;
      pending.set(requestId, { client, requestId, threadId, attempted: false, token });
      return token;
    },
    resolved(client: Client, params: unknown): boolean {
      if (!params || typeof params !== "object" || !("requestId" in params) || !("threadId" in params)) return false;
      const id = params.requestId;
      if (typeof id !== "string" && !(typeof id === "number" && Number.isInteger(id))) return false;
      for (const [requestId, approval] of pending) {
        if (approval.client !== client || approval.requestId !== id || approval.threadId !== params.threadId) continue;
        pending.delete(requestId);
        emit({ kind: "notification", method: "approval/responded", params: { threadId: approval.threadId, resolvedByServer: true }, requestId, approvalToken: approval.token });
        return true;
      }
      return false;
    },
    async respond(client: Client | null, requestId: RpcId, decision: string, approvalToken: string, valid: () => boolean) {
      const approval = pending.get(requestId);
      if (!approval || approval.client !== client || approval.token !== approvalToken || !valid()) throw new Error("Unknown or unsupported approval request");
      if (approval.attempted) throw new Error("Approval response has already been attempted");
      approval.attempted = true;
      emit({ kind: "notification", method: "approval/responding", params: { decision, threadId: approval.threadId }, requestId, approvalToken: approval.token });
      // emit 콜백도 request 해소를 일으킬 수 있으므로 쓰기 직전 다시 검사한다.
      if (!currentApproval(requestId, approval, valid)) return;
      try {
        await approval.client.respond(approval.requestId, { decision });
        if (!currentApproval(requestId, approval, valid)) return;
        pending.delete(requestId);
        emit({ kind: "notification", method: "approval/responded", params: { decision, threadId: approval.threadId }, requestId, approvalToken: approval.token });
      } catch (error) {
        if (!currentApproval(requestId, approval, valid)) return;
        pending.delete(requestId);
        emit({ kind: "notification", method: "approval/uncertain", params: { decision, threadId: approval.threadId, message: String(error) }, requestId, approvalToken: approval.token });
        throw error;
      }
    }
  };
}
