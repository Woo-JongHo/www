/**
 * 선택된 대화의 사건 병합과 재연결, 현재 턴의 입력 가능 상태를 판정한다.
 * @moduleApi
 * @architecture arch.chat.sessions.reading
 * @implements RESP-CHAT-SESSIONS-READING
 */
import type { AppEvent, InterruptState, ScopedAppEvent, TransportState, TurnState, NativeSessionSummary, SelectionRef } from "../../shared";

export function conversationKey(workspace: string, threadId: string | null): string {
  return JSON.stringify([workspace, threadId]);
}

export function eventThreadId(event: AppEvent): string | null {
  const value = event.params;
  if (!value || typeof value !== "object" || !("threadId" in value)) return null;
  return typeof value.threadId === "string" ? value.threadId : null;
}

export function belongsToConversation(event: AppEvent, threadId: string | null): boolean {
  const ownThread = eventThreadId(event);
  return ownThread === null || ownThread === threadId;
}

export function eventTurnId(event: AppEvent): string | null {
  if (!event.params || typeof event.params !== "object") return null;
  const params = event.params as Record<string, unknown>;
  if (typeof params.turnId === "string") return params.turnId;
  const turn = params.turn;
  if (turn && typeof turn === "object" && "id" in turn && typeof turn.id === "string") return turn.id;
  const item = params.item;
  if (item && typeof item === "object" && "turnId" in item && typeof item.turnId === "string") return item.turnId;
  return null;
}

export function currentTurnEvents(events: readonly AppEvent[], turnId: string | null): AppEvent[] {
  const firstCurrent = turnId === null ? -1 : events.findIndex((event) => eventTurnId(event) === turnId);
  const searchEnd = firstCurrent < 0 ? events.length - 1 : firstCurrent;
  let promptIndex = -1;
  for (let index = searchEnd; index >= 0; index -= 1) {
    if (events[index]?.method !== "turn/userPrompt") continue;
    promptIndex = index;
    break;
  }
  return events.slice(Math.max(0, promptIndex)).filter((event) =>
    turnId === null || eventTurnId(event) === turnId || event.method === "turn/userPrompt"
  );
}

export function isSubagentStateEvent(event: AppEvent): boolean {
  if (event.kind !== "notification" || (event.method !== "item/started" && event.method !== "item/completed")) return false;
  const params = event.params;
  if (!params || typeof params !== "object" || !("item" in params)) return false;
  const item = params.item;
  if (!item || typeof item !== "object" || !("type" in item) || !("id" in item) || typeof item.id !== "string" || !item.id.trim()) return false;
  if (item.type === "subAgentActivity") {
    return "agentThreadId" in item && typeof item.agentThreadId === "string" && !!item.agentThreadId.trim()
      && "kind" in item && typeof item.kind === "string" && ["started", "interacted", "completed", "interrupted"].includes(item.kind);
  }
  return item.type === "collabAgentToolCall" && "receiverThreadIds" in item && Array.isArray(item.receiverThreadIds)
    && item.receiverThreadIds.some(id => typeof id === "string" && !!id.trim());
}

interface ReconnectBoundary extends SelectionRef {
  seq: number;
  connectionGeneration: number;
  threadId: string;
}

export interface ConversationEventState {
  events: ScopedAppEvent[];
  reconnect: ReconnectBoundary | null;
}

export interface ConversationEventBatch extends ConversationEventState {
  generation: number;
  hasNewLive(matches: (event: ScopedAppEvent) => boolean): boolean;
  snapshot: ScopedAppEvent[];
  live: ScopedAppEvent[];
  replaced: boolean;
}

export function sameSelection(left: SelectionRef, right: SelectionRef): boolean {
  return left.sessionId === right.sessionId && left.workspaceKey === right.workspaceKey
    && left.selectionEpoch === right.selectionEpoch && left.processEpoch === right.processEpoch;
}

interface ChatInputState {
  transport: TransportState;
  turn: TurnState;
  turnId: string | null;
  working: boolean;
  interrupt: InterruptState;
  approvals: number;
}

export function conversationScope(session: NativeSessionSummary, selection: SelectionRef | null, threadId: string | null, generation: number) {
  const sameThread = selection !== null && sameSelection(session.workspace, selection) && session.threadId === threadId;
  return { sameThread, sameSession: sameThread && session.connectionGeneration >= generation };
}

export function liveChatInput(
  session: NativeSessionSummary,
  selection: SelectionRef | null,
  threadId: string | null,
  connectionGeneration: number,
  history: Pick<ChatInputState, "turn" | "interrupt">,
): ChatInputState {
  if (!conversationScope(session, selection, threadId, connectionGeneration).sameSession) {
    const working = history.turn === "starting" || history.turn === "running";
    return { transport: "disconnected", turn: history.turn, turnId: null, working, interrupt: "idle", approvals: 0 };
  }
  const turnId = session.transport === "connected" && threadId !== null ? session.activeTurnId : null;
  const historicalTurn = history.turn === "running" || history.turn === "starting"
    ? (session.transport === "connected" ? "idle" : "unknown")
    : history.turn;
  const turn = session.turnStarting ? "starting" : turnId ? "running" : historicalTurn;
  const interrupt = !session.interrupting ? "idle" : history.interrupt === "accepted" ? "accepted" : "requested";
  return { transport: session.transport, turn, turnId, working: turn === "starting" || turn === "running", interrupt, approvals: session.approvalCount };
}

function scopedEvent(value: unknown): value is ScopedAppEvent {
  if (!value || typeof value !== "object") return false;
  return "seq" in value && Number.isSafeInteger(value.seq) && Number(value.seq) > 0
    && "at" in value && typeof value.at === "string"
    && "kind" in value && (value.kind === "notification" || value.kind === "request" || value.kind === "transport")
    && "method" in value && typeof value.method === "string" && "params" in value
    && "workspaceKey" in value && typeof value.workspaceKey === "string"
    && "selectionEpoch" in value && Number.isSafeInteger(value.selectionEpoch)
    && "processEpoch" in value && typeof value.processEpoch === "string"
    && "connectionGeneration" in value && Number.isSafeInteger(value.connectionGeneration);
}

function reconnectSnapshot(marker: ScopedAppEvent, threadId: string | null): ScopedAppEvent[] | null {
  const params = marker.params;
  if (!scopedEvent(marker) || marker.kind !== "notification" || marker.historical || !params || typeof params !== "object"
    || !("threadId" in params) || params.threadId !== threadId || typeof params.threadId !== "string"
    || !("events" in params) || !Array.isArray(params.events) || params.events.length === 0) return null;
  const snapshot: ScopedAppEvent[] = [];
  for (const event of params.events) {
    if (!scopedEvent(event) || !sameSelection(event, marker) || event.connectionGeneration !== marker.connectionGeneration
      || event.seq >= marker.seq || event.historical !== true || event.method === "conversation/reconnected"
      || !belongsToConversation(event, threadId)) return null;
    snapshot.push(event);
  }
  if (!snapshot.some((event) => event.method === "transport/status")
    || !snapshot.some((event) => event.method === "thread/configured" && eventThreadId(event) === threadId)) return null;
  return snapshot;
}

function eventKey(event: ScopedAppEvent) {
  return JSON.stringify([event.processEpoch, event.connectionGeneration, event.seq]);
}

function compareEvents(a: ScopedAppEvent, b: ScopedAppEvent) {
  return a.connectionGeneration - b.connectionGeneration || a.seq - b.seq;
}

// 같은 선택으로 거른 사건은 processEpoch가 같다. 역순·중복이 있을 때만 마지막 값을 선택하고 정렬한다.
function uniqueEvents(events: ScopedAppEvent[]) {
  for (let i = 1; i < events.length; i++) {
    if (compareEvents(events[i - 1], events[i]) < 0) continue;
    const byKey = new Map(events.map(event => [eventKey(event), event]));
    return [...byKey.values()].sort(compareEvents);
  }
  return events;
}

/** 전환 중 외부 큐·bootstrap·일반 수신이 공유하는 대화 원장 경계. watermark는 raw-event 절단과 별도로 보존한다. */
export function reduceConversationEvents(
  current: ConversationEventState,
  snapshot: readonly ScopedAppEvent[],
  incoming: readonly ScopedAppEvent[],
  selection: SelectionRef,
  threadId: string | null,
): ConversationEventBatch {
  const belongs = (event: ScopedAppEvent) => sameSelection(event, selection) && belongsToConversation(event, threadId);
  const previous = current.events.every(belongs) ? current.events : current.events.filter(belongs);
  let events = previous;
  let reconnect = current.reconnect && sameSelection(current.reconnect, selection) && current.reconnect.threadId === threadId ? current.reconnect : null;
  let restored: ScopedAppEvent[] = [];
  let replaced = false;
  let live: ScopedAppEvent[] = [];
  // 입력 순서와 무관하게 가장 최신의 유효 marker부터 원자 대체한다.
  const candidates = [...snapshot, ...incoming].filter(belongs);
  let generation = reconnect?.connectionGeneration ?? 0;
  for (const event of previous) generation = Math.max(generation, event.connectionGeneration);
  for (const event of candidates) {
    if (event.method !== "conversation/reconnected") generation = Math.max(generation, event.connectionGeneration);
  }
  const markers = candidates.filter((event) => event.method === "conversation/reconnected")
    .sort((a, b) => b.connectionGeneration - a.connectionGeneration || b.seq - a.seq);
  for (const marker of markers) {
    if (marker.connectionGeneration < generation || reconnect && (marker.connectionGeneration < reconnect.connectionGeneration
      || marker.connectionGeneration === reconnect.connectionGeneration && marker.seq <= reconnect.seq)) continue;
    const replacement = reconnectSnapshot(marker, threadId);
    if (!replacement) continue;
    reconnect = { sessionId: marker.sessionId, workspaceKey: marker.workspaceKey, selectionEpoch: marker.selectionEpoch, processEpoch: marker.processEpoch,
      connectionGeneration: marker.connectionGeneration, seq: marker.seq, threadId: eventThreadId(marker) ?? "" };
    generation = marker.connectionGeneration;
    restored = replacement;
    replaced = true;
    break;
  }
  const afterMarker = (event: ScopedAppEvent) => !reconnect || event.connectionGeneration > reconnect.connectionGeneration || event.connectionGeneration === reconnect.connectionGeneration && event.seq > reconnect.seq;
  const ordinary = (event: ScopedAppEvent) => event.method !== "conversation/reconnected";
  if (replaced) {
    live = [...events, ...incoming].filter((event) => belongs(event) && ordinary(event) && afterMarker(event) && !event.historical);
    events = [...restored, ...live];
  } else {
    restored = snapshot.filter((event) => belongs(event) && ordinary(event) && afterMarker(event));
    live = incoming.filter((event) => belongs(event) && ordinary(event) && afterMarker(event) && event.connectionGeneration >= generation);
    if (restored.length || live.length) events = [...previous, ...restored, ...live];
  }
  const merged = uniqueEvents(events);
  if (merged.length > 2_000) {
    const tail = merged.slice(-1_999).filter(event => event.method !== "conversation/restored");
    const prior = merged.find(event => event.method === "conversation/restored" && event.historical);
    const anchor = tail[0] ?? merged.at(-1)!;
    const priorParams = prior?.params !== null && typeof prior?.params === "object" && !Array.isArray(prior.params) ? prior.params : {};
    const marker: ScopedAppEvent = prior
      ? { ...prior, params: { ...priorParams, nextCursor: null, reload: true, complete: false } }
      : { ...anchor, seq: anchor.seq - 1, kind: "notification", method: "conversation/restored", params: { threadId, complete: false, gaps: [], nextCursor: null, reload: true }, historical: true };
    events = [marker, ...tail.slice(-1_999)];
  } else events = merged;
  const delivered = uniqueEvents(live);
  return {
    events, reconnect, generation, snapshot: uniqueEvents(restored), live: delivered, replaced,
    hasNewLive(matches) {
      // 일반 수신은 한 건이다. 묶음일 때만 기존 사건을 색인한다.
      if (delivered.length === 1) {
        const event = delivered[0];
        return !event.historical && matches(event) && !previous.some(known =>
          known.seq === event.seq && known.connectionGeneration === event.connectionGeneration);
      }
      if (!delivered.length) return false;
      const known = new Set(previous.map(eventKey));
      return delivered.some(event => !event.historical && !known.has(eventKey(event)) && matches(event));
    },
  };
}
