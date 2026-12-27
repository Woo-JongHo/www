/**
 * @architecture arch.chat.sessions.reading
 * @implements RESP-CHAT-SESSIONS-READING
 */
// 입력 한도와 인용 결합은 Ovis에서 개작. Copyright (c) 2026 devswha, MIT.
// 원본 revision: d505c75e26c54f31573057d1e9aa431ecc56677f
// src/lib/composerLength.ts, src/lib/chatQuote.ts. docs/third-party/ovis.md 참고.
import type { AppEvent, InterruptState, NativeGoalAction, NativeSessionSummary, ScopedAppEvent, SelectionRef, TransportState, TurnState } from "./shared";

export const MAX_PROMPT_CHARS = 100_000;
export const FOLD_PASTE_AFTER = 1000;

export interface FoldedPaste {
  start: number;
  end: number;
  original: string;
}

export interface FoldedDraft {
  text: string;
  folds: readonly FoldedPaste[];
}

export function expandComposerText(text: string, folds: readonly FoldedPaste[]): string {
  let start = 0;
  let result = '';
  for (const fold of folds) {
    result += text.slice(start, fold.start) + fold.original;
    start = fold.end;
  }
  return result + text.slice(start);
}

export function replaceComposerText(text: string, folds: readonly FoldedPaste[], start: number, end: number, inserted: string, original?: string) {
  for (const fold of folds) {
    if (fold.start < start && start < fold.end) start = fold.end;
    if (fold.start < end && end < fold.end) end = fold.start;
  }
  end = Math.max(start, end);
  const before: FoldedPaste[] = [];
  const after: FoldedPaste[] = [];
  for (const fold of folds) {
    if (fold.end <= start) before.push(fold);
    else if (fold.start >= end) after.push(fold);
  }
  const caret = start + inserted.length;
  const delta = caret - end;
  if (original !== undefined) before.push({ start, end: caret, original });
  return {
    text: text.slice(0, start) + inserted + text.slice(end),
    folds: [...before, ...after.map((fold) => ({ ...fold, start: fold.start + delta, end: fold.end + delta }))],
    caret,
  };
}

export function editComposerText(previous: string, folds: readonly FoldedPaste[], next: string, caret: number) {
  let start = 0;
  while (start < caret && start < previous.length && previous[start] === next[start]) start++;
  let end = previous.length;
  let insertedEnd = next.length;
  while (end > start && insertedEnd > caret && previous[end - 1] === next[insertedEnd - 1]) {
    end--;
    insertedEnd--;
  }
  return replaceComposerText(previous, folds, start, end, next.slice(start, insertedEnd));
}

export function slashCommand(text: string): "model" | "compact" | "theme" | "btw" | "goal" | null {
  const value = text.trim();
  if (value === "/model") return "model";
  if (value === "/compact") return "compact";
  if (value === "/theme") return "theme";
  if (/^\/btw(?:\s|$)/.test(value)) return "btw";
  if (/^\/goal(?:\s|$)/.test(value)) return "goal";
  return null;
}

export function goalAction(command: string): NativeGoalAction {
  const objective = command.slice("/goal".length).trim();
  if (!objective) return { operation: "get" };
  if (objective === "pause" || objective === "resume" || objective === "clear") return { operation: objective };
  return { operation: "set", objective };
}

export function composerFull(length: number, max: number): boolean {
  return length >= max;
}

export function pasteOverflow(current: string, start: number, end: number, pasted: string, max: number): number {
  const lo   = Math.min(start, end                          ) ;
  const hi   = Math.max(start, end                          ) ;
  const room = Math.max(0, max - (current.length - (hi - lo))) ;
  return Math.max(0, pasted.length - room);
}

export function draftWithQuote(draft: string, quote: string): string {
  if (quote.trim() === "") return draft;
  const block = quote.split("\n").map((line) => `> ${line}`).join("\n");
  const gap   = draft === "" || draft.endsWith("\n\n") ? "" : draft.endsWith("\n") ? "\n" : "\n\n";
  return `${draft}${gap}${block}\n\n`;
}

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

export interface ChatAttachment {
  id: string;
  file: File;
  thumbnail: Blob;
}

export interface ConversationReadingState {
  foldedDraft?: FoldedDraft;
  draft     : string  ;
  image?    : readonly ChatAttachment[];
  scrollTop : number  ;
  followTail: boolean ;
  newContent: boolean ;
}

export function blankReadingState(): ConversationReadingState {
  return { draft: "", scrollTop: 0, followTail: true, newContent: false };
}

export function externalChatUrl(value: string | undefined): string | null {
  if (!value) return null;
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:" ? url.href : null;
  } catch {
    return null;
  }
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

export function liveChatInput(
  session: NativeSessionSummary,
  selection: SelectionRef | null,
  threadId: string | null,
  connectionGeneration: number,
  history: Pick<ChatInputState, "turn" | "interrupt">,
): ChatInputState {
  if (!selection || !sameSelection(session.workspace, selection) || session.threadId !== threadId
    || session.connectionGeneration < connectionGeneration) {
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

/** 전환 중 외부 큐·bootstrap·일반 수신이 공유하는 대화 원장 경계. watermark는 raw-event 절단과 별도로 보존한다. */
export function reduceConversationEvents(
  current: ConversationEventState,
  snapshot: readonly ScopedAppEvent[],
  incoming: readonly ScopedAppEvent[],
  selection: SelectionRef,
  threadId: string | null,
): ConversationEventBatch {
  const belongs = (event: ScopedAppEvent) => sameSelection(event, selection) && belongsToConversation(event, threadId);
  let events = current.events.filter(belongs);
  let reconnect = current.reconnect && sameSelection(current.reconnect, selection) && current.reconnect.threadId === threadId ? current.reconnect : null;
  let restored: ScopedAppEvent[] = [];
  let replaced = false;
  let live: ScopedAppEvent[] = [];
  // 입력 순서와 무관하게 가장 최신의 유효 marker부터 원자 대체한다.
  const candidates = [...snapshot, ...incoming].filter(belongs);
  const generation = Math.max(0, ...events.map((event) => event.connectionGeneration), reconnect?.connectionGeneration ?? 0,
    ...candidates.filter((event) => event.method !== "conversation/reconnected").map((event) => event.connectionGeneration));
  const markers = candidates.filter((event) => event.method === "conversation/reconnected")
    .sort((a, b) => b.connectionGeneration - a.connectionGeneration || b.seq - a.seq);
  for (const marker of markers) {
    if (marker.connectionGeneration < generation || reconnect && (marker.connectionGeneration < reconnect.connectionGeneration
      || marker.connectionGeneration === reconnect.connectionGeneration && marker.seq <= reconnect.seq)) continue;
    const replacement = reconnectSnapshot(marker, threadId);
    if (!replacement) continue;
    reconnect = { sessionId: marker.sessionId, workspaceKey: marker.workspaceKey, selectionEpoch: marker.selectionEpoch, processEpoch: marker.processEpoch,
      connectionGeneration: marker.connectionGeneration, seq: marker.seq, threadId: eventThreadId(marker) ?? "" };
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
    events = [...events, ...restored, ...live];
  }
  const key = (event: ScopedAppEvent) => JSON.stringify([event.processEpoch, event.connectionGeneration, event.seq]);
  const unique = (values: ScopedAppEvent[]) => [...new Map(values.map((event) => [key(event), event])).values()]
    .sort((a, b) => a.connectionGeneration - b.connectionGeneration || a.seq - b.seq);
  const merged = unique(events);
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
  return { events, reconnect, snapshot: unique(restored), live: unique(live), replaced };
}
