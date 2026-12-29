/**
 * @architecture arch.chat.sessions.restore
 * @implements RESP-CHAT-SESSIONS-RESTORE
 */
import { isAbsolute, resolve } from "node:path";
import { NATIVE_PERMISSIONS, nativeThreadStartParams } from "../../codex/model/native-chat";
import { isNativeAuthenticationFailure, type AppEvent } from "../../contracts/model/events";
import type { ConversationCatalog, ConversationSummary } from "../../contracts/model/conversation";

export type ConversationEvent = Omit<AppEvent, "seq" | "at">;

export interface SubagentObservation {
  threadId: string;
  turnId: string;
  parentThreadId: string;
  parentTurnId: string;
  item: { id: string; type: "subAgentActivity"; kind: "started"; agentThreadId: string; agentPath: string; model?: string };
}

export interface SubagentTurnOutcome {
  threadId: string;
  turnId: string;
  activityId: string;
  agentThreadId: string;
  agentTurnId: string;
  status: "running" | "completed" | "interrupted" | "failed" | "unknown";
  followup?: true;
}

interface NativeRequester {
  request(method: string, params: unknown): Promise<unknown>;
}

interface SavedTurn {
  id     : string    ;
  status : string    ;
  items  : unknown[] ;
  authenticationFailed?: boolean;
}

export interface ConversationHistoryGap {
  turnId: string;
  reason: "not_loaded" | "source_omitted";
}

export interface RestoredConversation {
  threadId : string              ;
  model    : string | null       ;
  provider : string | null       ;
  approvalPolicy : string | null;
  sandbox : string | null;
  events   : ConversationEvent[] ;
  history  : ConversationHistoryState ;
}

export interface ConversationHistoryState {
  nextCursor : string | null                  ;
  complete   : boolean                        ;
  gaps       : readonly ConversationHistoryGap[] ;
}

export interface ConversationHistoryPage extends ConversationHistoryState {
  threadId : string              ;
  events   : ConversationEvent[] ;
}

const MAX_RESTORED_SUBAGENTS = 8;
const MAX_PUBLIC_TEXT = 100_000;

function object(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function record(value: unknown): Record<string, unknown> {
  if (!object(value)) throw new Error("Native 대화 응답 형식이 올바르지 않습니다.");
  return value;
}

function text(value: unknown): string { return typeof value === "string" ? value : ""; }
function list(value: unknown): unknown[] { return Array.isArray(value) ? value : []; }

function identifier(value: unknown): string {
  if (typeof value !== "string" || !value.trim() || value.length > 512 || /[\u0000-\u001f]/u.test(value)) throw new Error("대화 ID가 올바르지 않습니다.");
  return value;
}

function cursorValue(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  if (typeof value !== "string" || !value || value.length > 4096) throw new Error("대화 페이지 커서가 올바르지 않습니다.");
  return value;
}

function sameWorkspace(value: unknown, cwd: string): boolean {
  return typeof value === "string" && isAbsolute(value) && resolve(value) === resolve(cwd);
}

function threadRecord(value: unknown, cwd: string, expectedId?: string): Record<string, unknown> {
  const thread = record(record(value).thread);
  const id = identifier(thread.id);
  if (expectedId && id !== expectedId) throw new Error("요청한 대화와 Native 응답이 다릅니다.");
  if (!sameWorkspace(thread.cwd, cwd)) throw new Error("선택한 작업 폴더에 속한 대화만 열 수 있습니다.");
  if (thread.originator !== "www") throw new Error("WWW에서 만든 대화만 열 수 있습니다.");
  if (thread.ephemeral === true) throw new Error("임시 대화는 다시 열 수 없습니다.");
  return thread;
}

function summary(thread: Record<string, unknown>): ConversationSummary {
  const preview = text(thread.preview).slice(0, 500);
  const status = object(thread.status) ? thread.status.type : null;
  return {
    id        : identifier(thread.id)                                                      ,
    title     : (text(thread.name).trim() || preview.trim() || "제목 없는 대화").slice(0, 120) ,
    preview                                                                               ,
    cwd       : text(thread.cwd)                                                          ,
    updatedAt : typeof thread.updatedAt === "number" && Number.isFinite(thread.updatedAt) ? thread.updatedAt : null,
    status    : status === "active" ? "active" : status === "idle" || status === "notLoaded" ? "idle" : "unknown"
  };
}

const COLLAB_TOOLS = new Set(["spawnAgent", "sendInput", "resumeAgent", "wait", "closeAgent", "sendMessage", "followupTask", "interruptAgent", "listAgents"]);
const COLLAB_STATUSES = new Set(["inProgress", "completed", "failed", "interrupted"]);
const AGENT_STATUSES = new Set(["pendingInit", "running", "interrupted", "completed", "errored", "shutdown", "notFound"]);
const ACTIVITY_KINDS = new Set(["started", "interacted", "interrupted", "completed"]);
const MAX_PUBLIC_AGENTS = 128;
const publicIdentity = (value: unknown): value is string => typeof value === "string" && !!value.trim() && value.length <= 512 && !/[\u0000-\u001f]/u.test(value);

export function subagentObservation(scope: Omit<SubagentObservation, "item">, value: unknown): SubagentObservation | null {
  if (!object(value) || value.type !== "subAgentActivity" || value.kind !== "started" || !publicIdentity(value.id)
    || !publicIdentity(value.agentThreadId) || !publicIdentity(value.agentPath)
    || value.agentThreadId === scope.threadId || value.agentThreadId === scope.parentThreadId) return null;
  const model = typeof value.model === "string" ? { model: value.model.slice(0, 512) } : {};
  return { ...scope, item: { id: value.id, type: "subAgentActivity", kind: "started", agentThreadId: value.agentThreadId, agentPath: value.agentPath, ...model } };
}

/** 설치 Native 저장 스키마의 공개 식별·상태만 받으며 내부 prompt와 tool 인자는 반입하지 않는다. */
function publicAgentItem(value: Record<string, unknown>): Record<string, unknown> | null {
  if (!publicIdentity(value.id)) return null;
  const model = typeof value.model === "string" ? { model: value.model.slice(0, 512) } : {};
  const reasoningEffort = typeof value.reasoningEffort === "string" ? { reasoningEffort: value.reasoningEffort.slice(0, 64) } : {};
  if (value.type === "subAgentActivity") {
    if (!publicIdentity(value.agentThreadId) || !publicIdentity(value.agentPath) || !ACTIVITY_KINDS.has(text(value.kind))) return null;
    return { id: value.id, type: value.type, agentThreadId: value.agentThreadId, agentPath: value.agentPath, kind: value.kind, ...model, ...reasoningEffort };
  }
  if (value.type !== "collabAgentToolCall" || !publicIdentity(value.senderThreadId) || !Array.isArray(value.receiverThreadIds)
    || !value.receiverThreadIds.every(publicIdentity) || !object(value.agentsStates) || !COLLAB_TOOLS.has(text(value.tool)) || !COLLAB_STATUSES.has(text(value.status))) return null;
  const receivers = [...new Set<string>(value.receiverThreadIds)].slice(0, MAX_PUBLIC_AGENTS);
  const states = value.agentsStates;
  const agentsStates = Object.fromEntries(receivers.flatMap(id => {
    const entry = states[id];
    if (!object(entry) || !AGENT_STATUSES.has(text(entry.status))) return [];
    return [[id, { status: entry.status, ...(typeof entry.message === "string" ? { message: entry.message.slice(0, 4096) } : {}) }]];
  }));
  return { id: value.id, type: value.type, senderThreadId: value.senderThreadId, receiverThreadIds: receivers, tool: value.tool, status: value.status, agentsStates, ...model, ...reasoningEffort };
}

/** 저장된 화면 기록은 공개 필드만 복원하며 승인 요청·원문 reasoning은 재생하지 않는다. */
function publicItem(value: unknown): Record<string, unknown> | null {
  if (!object(value) || !text(value.id)) return null;
  const id = text(value.id);
  if (value.type === "collabAgentToolCall" || value.type === "subAgentActivity") return publicAgentItem(value);
  const completion = typeof value.completedAtMs === "number" && Number.isSafeInteger(value.completedAtMs)
    ? { completedAtMs: value.completedAtMs } : {};
  if (value.type === "mcpToolCall") {
    if (!publicIdentity(value.id) || !publicIdentity(value.server) || !publicIdentity(value.tool)) return null;
    const status = value.success === false || value.error ? "failed"
      : value.status === "completed" || value.status === "failed" || value.status === "interrupted" ? value.status : "unknown";
    return { ...completion, id, type: value.type, server: value.server, tool: value.tool, status };
  }
  if (value.type === "agentMessage" || value.type === "plan") {
    if (typeof value.text !== "string" || value.phase === "analysis" || value.phase === "reasoning") return null;
    return { ...completion, id, type: value.type, text: value.text, phase: value.phase === "commentary" ? "commentary" : null };
  }
  if (value.type === "reasoning") {
    const validSummary = Array.isArray(value.summary) && value.summary.every(part => typeof part === "string");
    return { ...completion, id, type: "reasoning", ...(validSummary ? { summary: value.summary } : {}) };
  }
  if (value.type === "contextCompaction") {
    const started = typeof value.startedAtMs === "number" && Number.isSafeInteger(value.startedAtMs) ? { startedAtMs: value.startedAtMs } : {};
    const failure = value.success === false || value.error ? { success: false } : {};
    return { ...completion, ...started, ...failure, id, type: value.type };
  }
  return publicExecutionItem(value, id, completion);
}

function publicExecutionItem(value: Record<string, unknown>, id: string, completion: { completedAtMs?: number }): Record<string, unknown> | null {
  if (value.type === "commandExecution") {
    return {
      ...completion, id, type: "commandExecution",
      command          : text(value.command).slice(0, MAX_PUBLIC_TEXT)           ,
      cwd              : text(value.cwd) || null                                ,
      ...(typeof value.aggregatedOutput === "string" ? { aggregatedOutput: value.aggregatedOutput } : {}),
      status           : value.status === "completed" || value.status === "failed" || value.status === "declined" ? value.status : "unknown",
      exitCode         : typeof value.exitCode === "number" && Number.isFinite(value.exitCode) ? value.exitCode : null
    };
  }
  if (value.type === "fileChange") {
    const validChanges = Array.isArray(value.changes) && value.changes.every(entry => object(entry) && typeof entry.path === "string" && entry.path.length > 0 && (entry.diff === undefined || entry.diff === null || typeof entry.diff === "string"));
    const changes = validChanges ? list(value.changes).flatMap(entry => object(entry) ? [{ path: entry.path, diff: typeof entry.diff === "string" ? entry.diff : null }] : []) : null;
    return { ...completion, id, type: "fileChange", ...(changes !== null ? { changes } : {}), status: value.status === "completed" || value.status === "failed" || value.status === "declined" ? value.status : "unknown" };
  }
  return null;
}

function userText(value: Record<string, unknown>): string {
  return list(value.content).flatMap((part) => object(part) && part.type === "text" && typeof part.text === "string" ? [part.text] : []).join("\n").slice(0, MAX_PUBLIC_TEXT);
}

function savedTurn(value: unknown): SavedTurn {
  const turn = record(value);
  if (!Array.isArray(turn.items)) throw new Error("저장된 대화 항목이 제공되지 않았습니다.");
  return { id: identifier(turn.id), status: text(turn.status), items: turn.items, authenticationFailed: isNativeAuthenticationFailure(turn.error) };
}

export function restoreConversationEvents(threadId: string, turns: readonly SavedTurn[], complete: boolean, gaps: readonly ConversationHistoryGap[] = [], nextCursor: string | null = null): ConversationEvent[] {
  const events: ConversationEvent[] = [];
  const append = (method: string, params: unknown) => events.push({ kind: "notification", method, params, historical: true });
  for (const turn of turns) {
    append("turn/started", { threadId, turn: { id: turn.id } });
    for (const value of turn.items) {
      if (object(value) && value.type === "userMessage") {
        const clientRequestId = `history:${threadId}:${turn.id}:${text(value.id)}`;
        append("turn/userPrompt", { threadId, clientRequestId, text: userText(value) || "텍스트 외 입력" });
        append("turn/startAccepted", { threadId, turnId: turn.id, clientRequestId });
      } else {
        const item = publicItem(value);
        if (item) append("item/completed", { threadId, turnId: turn.id, item });
      }
    }
    const status = ["completed", "interrupted", "failed"].includes(turn.status) ? turn.status : "unknown";
    append("turn/completed", { threadId, turn: { id: turn.id, status, ...(status === "failed" && turn.authenticationFailed ? { authenticationFailed: true } : {}) } });
  }
  return [{ kind: "notification", method: "conversation/restored", params: { threadId, complete: complete && gaps.length === 0, gaps, nextCursor }, historical: true }, ...events];
}

/** 선택된 대화 기록에서 발견한 하위의 소속과 해당 턴을 제한된 범위에서 읽는다. */
async function restoreSubagentOutcomes(client: NativeRequester, cwd: string, threadId: string, events: ConversationEvent[]): Promise<ConversationEvent[]> {
  const starts = new Map<string, SubagentObservation>();
  const interactions = new Map<string, Set<string>>();
  const evidence = new Map<string, ConversationEvent[]>();
  const append = (method: string, params: SubagentObservation | SubagentTurnOutcome) => {
    const rows = evidence.get(params.turnId) ?? [];
    rows.push({ kind: "notification", method, params, historical: true });
    evidence.set(params.turnId, rows);
  };
  const collect = (scope: Omit<SubagentObservation, "item">, item: unknown) => {
    if (!object(item) || item.type !== "subAgentActivity" || !publicIdentity(item.id) || !publicIdentity(item.agentThreadId)
      || item.agentThreadId === threadId || item.agentThreadId === scope.parentThreadId) return;
    if (item.kind === "interacted") {
      const turns = interactions.get(item.agentThreadId) ?? new Set<string>();
      turns.add(scope.turnId);
      interactions.set(item.agentThreadId, turns);
    }
    if (starts.size >= MAX_RESTORED_SUBAGENTS || starts.has(item.agentThreadId)) return;
    const birth = subagentObservation(scope, item);
    if (birth) starts.set(item.agentThreadId, birth);
  };
  for (const event of events.slice().reverse()) {
    if (event.method !== "item/completed" || !object(event.params) || !publicIdentity(event.params.turnId)) continue;
    const turnId = event.params.turnId;
    collect({ threadId, turnId, parentThreadId: threadId, parentTurnId: turnId }, event.params.item);
  }

  async function readSubagent(start: SubagentObservation) {
    const agentThreadId = start.item.agentThreadId;
    try {
      const child = threadRecord(await client.request("thread/read", { threadId: agentThreadId, includeTurns: false }), cwd, agentThreadId);
      const source = child.source;
      if (!object(source) || !object(source.subAgent) || !object(source.subAgent.thread_spawn)
        || source.subAgent.thread_spawn.parent_thread_id !== start.parentThreadId) return null;
      const related = interactions.get(agentThreadId);
      const result = record(await client.request("thread/turns/list", { threadId: agentThreadId, limit: related ? 2 : 1, sortDirection: related ? "desc" : "asc", itemsView: "full" }));
      return { start, agentThreadId, related, turns: list(result.data) };
    } catch {
      // 지원하지 않거나 삭제된 하위 기록은 이미 읽은 부모 대화의 복원을 방해하지 않는다.
      return null;
    }
  }

  for (let cursor = 0; cursor < starts.size;) {
    const batch = [...starts.values()].slice(cursor);
    cursor += batch.length;
    for (const saved of await Promise.all(batch.map(readSubagent))) {
      if (!saved) continue;
      const { start, agentThreadId, related, turns } = saved;
      const nested = start.parentThreadId !== threadId;
      if (nested) append("www/subagentObserved", start);
      for (const turn of turns) {
        if (!object(turn) || turn.itemsView !== "full" || !publicIdentity(turn.id) || !publicIdentity(turn.rootTurnId)
          || (turn.rootTurnId !== start.turnId && !related?.has(turn.rootTurnId))) continue;
        const scope = { threadId, turnId: turn.rootTurnId, parentThreadId: agentThreadId, parentTurnId: turn.id };
        for (const item of list(turn.items)) collect(scope, item);
      }
      const [turn, previous] = turns;
      if (!object(turn) || (turn.itemsView !== "full" && turn.itemsView !== "notLoaded") || !publicIdentity(turn.rootTurnId) || !publicIdentity(turn.id)) continue;
      const parentTurn = turn.rootTurnId;
      const followup = related?.has(parentTurn) && (parentTurn !== start.turnId || (object(previous) && publicIdentity(previous.id) && previous.id !== turn.id));
      const outcome = { threadId, turnId: parentTurn, agentThreadId, agentTurnId: turn.id, activityId: start.item.id };
      const status = turn.status;
      const terminal = status === "completed" || status === "interrupted" || status === "failed";
      if (followup) append("www/subagentTurnOutcome", { ...outcome, status: terminal ? status : "unknown", followup: true });
      else if (parentTurn === start.turnId && (status === "failed" || (nested && terminal))) {
        append("www/subagentTurnOutcome", { ...outcome, status });
      }
    }
  }
  if (!evidence.size) return events;
  return events.flatMap(event => {
    if (event.method !== "turn/completed" || !object(event.params) || !object(event.params.turn) || !publicIdentity(event.params.turn.id)) return [event];
    return [...(evidence.get(event.params.turn.id) ?? []), event];
  });
}

/** Native 원장을 저장 원본으로 사용한다. 별도 메시지 DB나 자동 재전송을 만들지 않는다. */
export function createConversationService(client: NativeRequester, cwd: string) {
  async function page(threadId: string, cursor: string | null): Promise<ConversationHistoryPage> {
    const response = record(await client.request("thread/turns/list", { threadId, cursor, limit: 20, sortDirection: "desc", itemsView: "full" }));
    if (!Array.isArray(response.data)) throw new Error("저장된 대화 턴이 제공되지 않았습니다.");
    const turns: SavedTurn[] = [];
    const gaps = new Map<string, ConversationHistoryGap>();
    const seen = new Set<string>();
    for (const value of response.data) {
      if (object(value) && value.itemsView && value.itemsView !== "full") {
        const turnId = identifier(value.id);
        if (!seen.has(turnId)) gaps.set(turnId, { turnId, reason: value.itemsView === "notLoaded" ? "not_loaded" : "source_omitted" });
        continue;
      }
      const turn = savedTurn(value);
      if (seen.has(turn.id)) continue;
      seen.add(turn.id);
      gaps.delete(turn.id);
      turns.push(turn);
    }
    const nextCursor = cursorValue(response.nextCursor);
    if (nextCursor !== null && nextCursor === cursor) throw new Error("Native 대화 페이지 커서가 반복됐습니다.");
    const history = { nextCursor, complete: gaps.size === 0, gaps: [...gaps.values()] };
    const events = restoreConversationEvents(threadId, turns.reverse(), history.complete, history.gaps, nextCursor);
    return { threadId, events: await restoreSubagentOutcomes(client, cwd, threadId, events), ...history };
  }

  return {
    start(developmentStage: boolean) {
      return client.request("thread/start", nativeThreadStartParams(cwd, developmentStage));
    },
    async list(cursor?: unknown): Promise<ConversationCatalog> {
      const result = record(await client.request("thread/list", {
        cwd, sourceKinds: ["appServer", "vscode"], archived: false, limit: 50, sortKey: "updated_at", cursor: cursorValue(cursor)
      }));
      if (!Array.isArray(result.data)) throw new Error("Native 대화 목록이 제공되지 않았습니다.");
      const threads = result.data.flatMap((value) => object(value) && sameWorkspace(value.cwd, cwd) && value.originator === "www" && value.ephemeral !== true ? [summary(value)] : []);
      return { threads, nextCursor: cursorValue(result.nextCursor) };
    },

    async open(threadIdValue: unknown): Promise<RestoredConversation> {
      const threadId = identifier(threadIdValue);
      const initial = threadRecord(await client.request("thread/read", { threadId, includeTurns: false }), cwd, threadId);
      if (object(initial.status) && initial.status.type === "active") throw new Error("실행 중인 대화는 종료 후 다시 열 수 있습니다.");
      const resumed = record(await client.request("thread/resume", {
        threadId, excludeTurns: true, ...NATIVE_PERMISSIONS
      }));
      const thread = threadRecord(resumed, cwd, threadId);
      if (object(thread.status) && thread.status.type === "active") throw new Error("대화가 실행 중입니다. 종료 후 다시 열어 주세요.");
      const history = await page(threadId, null);
      return {
        threadId,
        model    : text(resumed.model) || null         ,
        provider : text(resumed.modelProvider) || null ,
        approvalPolicy: text(resumed.approvalPolicy) || null,
        sandbox: object(resumed.sandbox) ? text(resumed.sandbox.type) || null : null,
        events   : history.events,
        history  : { nextCursor: history.nextCursor, complete: history.complete, gaps: history.gaps }
      };
    },

    async older(threadIdValue: unknown, cursor: unknown): Promise<ConversationHistoryPage> {
      const threadId = identifier(threadIdValue);
      threadRecord(await client.request("thread/read", { threadId, includeTurns: false }), cwd, threadId);
      return page(threadId, cursorValue(cursor));
    },
  };
}
