/**
 * @architecture arch.chat.messages.projection
 * @implements RESP-CHAT-MESSAGES-PROJECTION
 */
import {
  isNativeAuthenticationFailure,
  mergeRetainedEvents,
  type AppEvent,
  type ApprovalState,
  type InterruptState,
  type RequestState,
  type RpcId,
  type TransportState,
  type TurnState,
} from "./shared";

import { createTestOutputReader, mergeTestObservations, readTestOutput, type TestObservation } from "./test-observation.mts";

export const MAX_OUTPUT_CODE_UNITS = 32_768;

type ItemStatus = "running" | "completed" | "failed" | "declined" | "unknown";

export type Block =
  | {
      kind     : "user"        ;
      id       : string        ;
      threadId : string | null ;
      turnId   : string | null ;
      text     : string        ;
      state    : RequestState  ;
      error    : string | null ;
      steerStatus?: "pending" | "accepted" | "failed" | "uncertain";
      clientUserMessageId?: string;
      nativeItemId?: string;
    }
  | {
      kind              : "explanation"                                    ;
      id                : string                                           ;
      threadId          : string | null                                    ;
      turnId            : string | null                                    ;
      text              : string                                           ;
      streaming         : boolean                                          ;
      source            : "commentary" | "publicPlan" | "reasoningSummary" ;
      summaryTruncated? : boolean                                          ;
      summaryItemId?    : string                                           ;
      summaryText?      : string                                           ;
      summaryFirstSeq?  : number                                           ;
      summarySpanCount? : number                                           ;
      summaryPartStart? : true                                             ;
      summaryReceived?  : string                                           ;
    }
  | {
      kind      : "answer"      ;
      id        : string        ;
      threadId  : string | null ;
      turnId    : string | null ;
      text      : string        ;
      streaming : boolean       ;
      answerFirstSeq?: number;
    }
  | {
      kind            : "command"     ;
      id              : string        ;
      threadId        : string | null ;
      turnId          : string | null ;
      command         : string        ;
      cwd             : string | null ;
      output          : string        ;
      outputTruncated : boolean       ;
      earlierOutputOmitted?: boolean;
      running         : boolean       ;
      status          : ItemStatus    ;
      exitCode        : number | null ;
      startedAt       : number | null ;
      endedAt         : number | null ;
      turnInterrupted?: boolean;
      terminationConfirmed?: boolean;
      testObservation?: TestObservation;
    }
  | {
      kind     : "files"       ;
      id       : string        ;
      threadId : string | null ;
      turnId   : string | null ;
      changes  : {
        path      : string        ;
        diff      : string | null ;
        truncated : boolean       ;
      }[];
      running  : boolean        ;
      status   : ItemStatus     ;
    }
  | {
      kind      : "approval"    ;
      id        : string        ;
      requestId : RpcId         ;
      approvalToken: string | null;
      resolvedByServer?: boolean;
      threadId  : string | null ;
      turnId    : string | null ;
      method    : string        ;
      summary   : string        ;
      supported : boolean       ;
      state     : ApprovalState ;
      open      : boolean       ;
    };

export type ProcessBlock = Extract<Block, { kind: "explanation" | "command" | "files" }>;

export function isProcessBlock(block: Block): block is ProcessBlock {
  return block.kind === "explanation" || block.kind === "command" || block.kind === "files";
}

export function sameProcessTurn(first: Block, second: Block): boolean {
  return Boolean(first.threadId && first.turnId && first.threadId === second.threadId && first.turnId === second.turnId);
}

export interface Projection {
  blocks           : Block[]        ;
  terminalTurns    : ReadonlyMap<string, TurnState> ;
  working          : boolean        ;
  threadId         : string | null  ;
  turnId           : string | null  ;
  transport        : TransportState ;
  turn             : TurnState      ;
  authenticationFailed: boolean;
  interrupt        : InterruptState ;
  historyTruncated : boolean        ;
  historyGaps      : readonly { turnId: string; reason: "not_loaded" | "source_omitted" }[] ;
  historyNextCursor: string | null  ;
  historyReload    : boolean        ;
  viewingOlder     : boolean        ;
  protocolWarning: { at: string; message: string } | null;
}

export interface ExecutionResultCounts {
  commands   : number ;
  files      : number ;
  failed     : number ;
  declined   : number ;
  unresolved : number ;
}

export function executionResultCounts(blocks: readonly Block[]): ExecutionResultCounts {
  const commands = blocks.filter((block): block is Extract<Block, { kind: "command" }> => block.kind === "command");
  const files = blocks.filter((block): block is Extract<Block, { kind: "files" }> => block.kind === "files");
  return {
    commands   : commands.length                                                                                         ,
    files      : files.length                                                                                            ,
    failed     : [...commands, ...files].filter((block) => block.status === "failed").length                             ,
    declined   : [...commands, ...files].filter((block) => block.status === "declined").length,
    unresolved : [...commands, ...files].filter((block) => block.status === "unknown" || block.running).length
  };
}

export function hasUnresolvedApproval(blocks: readonly Block[]): boolean {
  return blocks.some(block => block.kind === "approval" && block.state !== "responded");
}

const object = (value: unknown): Record<string, unknown> =>
  value && typeof value === "object" ? value as Record<string, unknown> : {};
const string         = (value: unknown): string => typeof value === "string" ? value : "" ;
const nullableString = (value: unknown): string | null => string(value) || null           ;
const eventTurnId = (params: Record<string, unknown>, fallback: string | null): string | null =>
  nullableString(params.turnId) ?? nullableString(object(params.turn).id) ?? nullableString(object(params.item).turnId) ?? fallback;
const eventThreadId = (params: Record<string, unknown>, fallback: string | null): string | null =>
  nullableString(params.threadId) ?? nullableString(object(params.thread).id) ?? nullableString(object(params.turn).threadId) ?? fallback;

function limitOutput(value: string): { output: string; truncated: boolean } {
  if (value.length <= MAX_OUTPUT_CODE_UNITS) return { output: value, truncated: false };
  return { output: value.slice(-MAX_OUTPUT_CODE_UNITS), truncated: true };
}

function observedTime(event: AppEvent): number | null {
  if (event.historical) return null;
  const timestamp = Date.parse(event.at);
  return Number.isFinite(timestamp) ? timestamp : null;
}

function publicMessageKind(method: string, item: Record<string, unknown>, params: Record<string, unknown>): "answer" | "commentary" | "publicPlan" | null {
  if (method.startsWith("item/reasoning/")) return null;
  const type  = string(item.type)                          ;
  const phase = string(params.phase) || string(item.phase) ;
  if (type === "reasoning" || phase === "reasoning" || phase === "analysis"    ) return null;
  if (method.includes("publicPlan") || type === "publicPlan" || type === "plan") return "publicPlan";
  if (phase === "commentary"                                                   ) return "commentary";
  if (method.includes("agentMessage") || type === "agentMessage"               ) return "answer";
  return null;
}

function isSummary(value: unknown): value is string[] {
  if (!Array.isArray(value)) return false;
  for (const part of value) {
    if (typeof part !== "string") return false;
  }
  return true;
}

const transcriptUpdateMethods = new Set([
  "turn/userPrompt", "turn/startAccepted", "turn/startFailed", "turn/started", "turn/completed",
  "turn/steerPending", "turn/steerAccepted", "turn/steerFailed", "turn/steerUncertain",
  "item/commandExecution/outputDelta", "www/commandTerminationConfirmed",
  "item/commandExecution/requestApproval", "item/fileChange/requestApproval",
]);

export function isTranscriptUpdate(event: AppEvent): boolean {
  if (event.historical) return false;
  if (transcriptUpdateMethods.has(event.method)) return true;

  const params = object(event.params);
  const item = object(params.item);
  if (event.method === "item/started" || event.method === "item/completed") {
    if (item.type === "reasoning") {
      return item.phase !== "analysis" && params.phase !== "analysis"
        && isSummary(item.summary) && item.summary.some(text => text.trim().length > 0);
    }
    return item.type === "userMessage" || item.type === "commandExecution" || item.type === "fileChange"
      || publicMessageKind(event.method, item, params) !== null;
  }
  if (event.method === "item/reasoning/summaryTextDelta") return params.phase !== "analysis" && string(params.delta).length > 0;
  return event.method.startsWith("item/") && event.method.endsWith("/delta")
    && string(params.delta).length > 0 && publicMessageKind(event.method, item, params) !== null;
}

function itemStatus(item: Record<string, unknown>): ItemStatus {
  if (item.status === "declined") return "declined";
  const exitCode = item.exitCode;
  if (typeof exitCode === "number") return exitCode === 0 ? "completed" : "failed";
  const status = string(item.status);
  if (status === "failed")          return "failed";
  if (status === "completed")       return "completed";
  return "unknown";
}

export function project(events: readonly AppEvent[], retainedEvents: readonly AppEvent[] = []): Projection {
  const ordered = mergeRetainedEvents(events, retainedEvents);
  const testReaders = new Map<string, ReturnType<typeof createTestOutputReader>>();
  const blocks  : Block[]        = []             ;
  let threadId  : string | null  = null           ;
  let turnId    : string | null  = null           ;
  let transport : TransportState = "disconnected" ;
  let protocolWarning: Projection["protocolWarning"] = null;
  let turn      : TurnState      = "idle"         ;
  let authenticationFailed = false;
  let interrupt : InterruptState = "idle"         ;

  const seen        = new Set<number>()                                                                            ;
  const terminalScopes = new Map<string, string>();
  const terminalTurns = new Map<string, TurnState>();
  const liveTurnScopes = new Map<string, string>();
  const closedTurns = new Set<string>()                                                                            ;
  const summaries   = new Map<string, { sections: Map<number, string>; completed: boolean; truncated: boolean; firstTextSeq: number | null; lastPart?: number }>() ;
  // fragment 소유권은 공개 Block 타입 대신 투영 내부에서 항목·섹션에 연결한다.
  const fragments = new Map<string, { owner: string; section: number }>();
  const messages = new Map<string, { source: "answer" | "commentary" | "publicPlan"; completed: boolean }>();
  const restoredItems = new Map<string, { scope: string; ids: Set<string>; suspended: boolean; resumed: boolean }>();
  const restoredTurnScopes = new Map<string, string>();
  const approvalScopes = new Map<string, { generation: unknown; process: unknown }>();
  const fileApprovalPaths = new Map<string, string[]>();
  const removeFragments = (owner: string) => {
    for (let index = blocks.length - 1; index >= 0; index--) {
      const block = blocks[index]!;
      if (fragments.get(block.id)?.owner !== owner) continue;
      fragments.delete(block.id);
      blocks.splice(index, 1);
    }
  };
  const appendFragment = (owner: string, section: number, seq: number, source: Extract<Block, { kind: "explanation" }>["source"],
    thread: string | null, turn: string | null, text: string, streaming: boolean, truncated = false, summaryPartStart = false) => {
    if (!text) return;
    const last = blocks.at(-1);
    const identity = last && fragments.get(last.id);
    if (last?.kind === "explanation" && identity?.owner === owner && identity.section === section && last.source === source) {
      last.text += text;
      if (last.summaryReceived !== undefined) last.summaryReceived += text;
      last.streaming = streaming;
    } else {
      const id = `fragment:${JSON.stringify([owner, seq])}`;
      blocks.push({ kind: "explanation", id, source, threadId: thread, turnId: turn, text, streaming,
        ...(source === "reasoningSummary" ? { summaryTruncated: truncated, summaryItemId: owner,
          ...(summaryPartStart ? { summaryPartStart: true } : {}) } : {}) });
      fragments.set(id, { owner, section });
    }
  };
  const turnKey     = (thread: string | null, turn: string | null) => JSON.stringify([thread, turn])               ;
  const closeMessages = (thread: string | null, turn: string | null) => {
    closedTurns.add(turnKey(thread, turn));
    for (const block of blocks) {
      if ((block.kind === "explanation" || block.kind === "answer") && block.threadId === thread && block.turnId === turn) block.streaming = false;
    }
  };

  for (const event of ordered) {
    if (seen.has(event.seq)) continue;
    seen.add(event.seq);
    const params          = object(event.params)                                                      ;
    const item            = object(params.item)                                                       ;
    const relatedTurnId   = eventTurnId(params, turnId)                                               ;
    const relatedThreadId = eventThreadId(params, threadId)                                           ;
    const itemId          = string(item.id) || string(params.itemId) || `event-${event.seq}`          ;
    const blockId         = `${relatedThreadId ?? "unknown"}:${relatedTurnId ?? "unknown"}:${itemId}` ;
    const activeTurn      = relatedThreadId === threadId && relatedTurnId === turnId                  ;
    const scopeFields = object(event);
    const identity = [scopeFields.sessionId, scopeFields.workspaceKey, scopeFields.selectionEpoch, scopeFields.processEpoch, scopeFields.connectionGeneration];
    const scope = JSON.stringify(identity);
    const key = turnKey(relatedThreadId, relatedTurnId);
    // 복원 unknown의 소유권은 재개·종료·EOF 뒤 정산에도 유지한다.
    const restoredScope = restoredTurnScopes.get(key);
    if (restoredScope !== undefined && restoredScope !== scope) continue;
    const liveScope = liveTurnScopes.get(key);
    const foreignScope = liveScope !== undefined && liveScope !== scope;
    if (foreignScope && (event.method === "turn/started" || event.method === "turn/completed"
      || typeof params.turnId === "string" || typeof object(params.turn).id === "string")) continue;
    if (event.method === "turn/started" && !event.historical && (transport === "closed"
      || restoredItems.get(key)?.suspended && restoredItems.get(key)?.scope !== scope
      || closedTurns.has(key) && !terminalScopes.has(key) && !restoredItems.get(key)?.suspended)) continue;
    if (event.method === "turn/started" && terminalScopes.get(key) === scope) continue;
    if (event.method === "turn/started" && terminalScopes.has(key)) closedTurns.delete(key);
    if (event.method === "turn/completed" && ["completed", "interrupted", "failed"].includes(string(object(params.turn).status))) terminalScopes.set(key, scope);
    const recordedCompletion = typeof item.completedAtMs === "number" && Number.isSafeInteger(item.completedAtMs)
      || item.type === "commandExecution" && ["completed", "failed", "declined"].includes(string(item.status))
      || item.type === "fileChange" && ["completed", "failed", "declined"].includes(string(item.status));
    if (event.historical && event.method === "item/completed" && !recordedCompletion) {
      let restored = restoredItems.get(key);
      if (!restored) {
        restored = { scope, ids: new Set(), suspended: false, resumed: false };
        restoredItems.set(key, restored);
      }
      restored.ids.add(blockId);
      if (item.type === "reasoning") restored.ids.add(`reasoningSummary:${JSON.stringify([relatedThreadId, relatedTurnId, itemId])}`);
    }
    if (event.method === "item/completed" && (!event.historical || recordedCompletion) && restoredItems.get(key)?.scope === scope) {
      restoredItems.get(key)?.ids.delete(blockId);
      restoredItems.get(key)?.ids.delete(`reasoningSummary:${JSON.stringify([relatedThreadId, relatedTurnId, itemId])}`);
    }

    if (/^turn\/steer(Pending|Accepted|Failed|Uncertain)$/.test(event.method)) {
      const clientId = string(params.clientUserMessageId);
      if (clientId && relatedThreadId && relatedTurnId) {
        let request = blocks.find((block): block is Extract<Block, {kind:'user'}> => block.kind === 'user' && block.clientUserMessageId === clientId && block.threadId === relatedThreadId && block.turnId === relatedTurnId);
        const steerStatus = event.method === 'turn/steerPending' ? 'pending' : event.method === 'turn/steerAccepted' ? 'accepted' : event.method === 'turn/steerUncertain' ? 'uncertain' : 'failed';
        if (!request) {
          request = {kind:'user',id:`steer:${relatedThreadId}:${relatedTurnId}:${clientId}`,threadId:relatedThreadId,turnId:relatedTurnId,text:string(params.text),state:'sending',error:null,clientUserMessageId:clientId,steerStatus};
          blocks.push(request);
        }
        request.steerStatus = steerStatus;
        request.state = steerStatus === 'accepted' ? 'accepted' : steerStatus === 'pending' ? 'sending' : 'failed';
        request.error = string(params.message) || null;
      }
    }
    // Native가 명시적으로 같은 client ID를 돌려준 경우에만 optimistic 행과 합친다.
    if ((event.method === 'item/started' || event.method === 'item/completed') && item.type === 'userMessage') {
      const clientId = string(item.clientId) || string(item.clientUserMessageId) || string(params.clientUserMessageId);
      if (clientId) {
        const request = blocks.find((block): block is Extract<Block, {kind:'user'}> => block.kind === 'user' && block.clientUserMessageId === clientId && block.threadId === relatedThreadId && block.turnId === relatedTurnId);
        if (request) request.nativeItemId = string(item.id) || request.nativeItemId;
      }
    }
    if (event.method === "turn/userPrompt"             ) {
      const id = string(params.clientRequestId) || `request-${event.seq}`;
      blocks.push({
        kind: "user" ,
        id           ,
        threadId : relatedThreadId     ,
        turnId   : null                ,
        text     : string(params.text) ,
        state    : "sending"           ,
        error    : null                ,
      });
      threadId = relatedThreadId;
    }
    if (event.method === "turn/startAccepted" && !activeTurn && turnId !== null) closeMessages(threadId, turnId);
    if (event.method === "turn/startAccepted"          ) {
      const id = string(params.clientRequestId);
      const request = blocks.find(
        (block): block is Extract<Block, { kind: "user" }> =>
          block.kind === "user" && block.id === id
      );
      if (request) {
        request.state = "accepted";
        request.turnId = relatedTurnId;
      }
      threadId = relatedThreadId;
      turnId = relatedTurnId;
      if (!activeTurn) turn = "starting";
    }
    if (event.method === "turn/startFailed"            ) {
      const id = string(params.clientRequestId);
      const request = blocks.find(
        (block): block is Extract<Block, { kind: "user" }> =>
          block.kind === "user" && block.id === id
      );
      if (request) {
        request.state = "failed";
        request.error = string(params.message) || "전송 결과 미확인";
      }
      if (!turnId) {
        turn = "failed";
        authenticationFailed = false;
      }
    }
    if (event.method === "turn/started" && !activeTurn && turnId !== null) closeMessages(threadId, turnId);
    if (event.method === "turn/completed") {
      closeMessages(relatedThreadId, relatedTurnId);
      if (relatedThreadId && relatedTurnId) {
        const status = object(params.turn).status;
        terminalTurns.set(key, status === "completed" || status === "failed" || status === "interrupted" ? status : "unknown");
      }
      if (event.historical && object(params.turn).status === "unknown") {
        restoredTurnScopes.set(key, scope);
        const restored = restoredItems.get(key) ?? { scope, ids: new Set<string>(), suspended: false, resumed: false };
        restored.suspended = true;
        restoredItems.set(key, restored);
      } else restoredItems.delete(key);
      for (const block of blocks) {
        if (block.kind === "command" && block.status === "unknown" && block.threadId === relatedThreadId && block.turnId === relatedTurnId && object(params.turn).status === "interrupted") block.turnInterrupted = true;
        if (block.kind === "command" && block.running && block.threadId === relatedThreadId && block.turnId === relatedTurnId) {
          Object.assign(block, { running: false, status: "unknown", endedAt: observedTime(event), turnInterrupted: object(params.turn).status === "interrupted" });
        }
        if (block.kind === "files" && block.running && block.threadId === relatedThreadId && block.turnId === relatedTurnId) {
          block.running = false;
          block.status = "unknown";
        }
      }
    }
    if (event.method === "turn/started"                ) {
      terminalTurns.delete(key);
      if (!event.historical && relatedThreadId && relatedTurnId && identity.some(value => value !== undefined && value !== null)) {
        liveTurnScopes.set(key, scope);
      }
      const restored = restoredItems.get(key);
      // 과거 unknown은 실행 증거가 아니다. 같은 선택의 실제 시작만 합성 종료를 해제한다.
      if (!event.historical && activeTurn && turn === "unknown" && typeof params.threadId === "string" && typeof object(params.turn).id === "string"
        && restored?.suspended && restored.scope === scope) {
        closedTurns.delete(key);
        restored.suspended = false;
        restored.resumed = true;
        for (const id of restored.ids) {
          const message = messages.get(id);
          if (message) message.completed = false;
          const summary = summaries.get(id);
          if (summary) summary.completed = false;
        }
      }
      threadId  = relatedThreadId ;
      turnId    = relatedTurnId   ;
      turn      = "running"       ;
      interrupt = "idle"          ;
    }
    const confirmedActiveCompletion = event.kind === "notification" && event.completedActiveTurn === true && !event.historical;
    if (event.method === "turn/completed" && (activeTurn || confirmedActiveCompletion)) {
      if (confirmedActiveCompletion) {
        threadId = relatedThreadId;
        turnId = relatedTurnId;
      }
      const completed = object(params.turn);
      const status = string(completed.status);
      if (status === "completed") turn = "completed";
      else if (status === "interrupted") turn = "interrupted";
      else if (status === "failed") turn = "failed";
      else turn = "unknown";
      authenticationFailed = status === "failed" && (event.historical
        ? completed.authenticationFailed === true
        : isNativeAuthenticationFailure(completed.error));
      if (interrupt !== "idle") {
        interrupt = status === "interrupted" ? "acknowledged" : "uncertain";
      }
    }
    if (event.method === "turn/interruptRequested" && activeTurn && turn === "running"                                ) interrupt = "requested";
    if (event.method === "turn/interruptAcknowledged" && activeTurn && turn === "running" && interrupt === "requested") interrupt = "accepted";
    if (event.method === "turn/interruptUncertain" && activeTurn && turn === "running" && interrupt !== "idle"        ) interrupt = "uncertain";
    if (event.method === "transport/connected") transport = "connected";
    if (event.method === "transport/status" && (params.state === "connected" || params.state === "closed" || params.state === "error" || params.state === "disconnected")) transport = params.state;
    if (event.method === "transport/closed") {
      restoredItems.clear();
      transport = "closed";
      closedTurns.add(turnKey(threadId, turnId));
      if (turn === "running" || turn === "starting") {
        turn = "unknown";
        if (threadId && turnId) terminalTurns.set(turnKey(threadId, turnId), turn);
        if (interrupt === "requested" || interrupt === "accepted") interrupt = "uncertain";
      }
      for (const block of blocks) {
        if (block.kind === "explanation" || block.kind === "answer") {
          closedTurns.add(turnKey(block.threadId, block.turnId));
          block.streaming = false;
        }
        if (block.kind === "command" && block.running              ) {
          Object.assign(block, { running: false, status: "unknown", endedAt: observedTime(event) });
        }
        if (block.kind === "files" && block.running                ) {
          block.running = false;
          block.status = "unknown";
        }
      }
    }
    if (event.method === "transport/error") protocolWarning = { at: event.at, message: string(params.message).slice(0, 500) || "프로토콜 경고" };

    const summaryDelta    = event.method === "item/reasoning/summaryTextDelta"                                                  ;
    const summaryPart     = event.method === "item/reasoning/summaryPartAdded"                                                  ;
    const summarySnapshot = (event.method === "item/started" || event.method === "item/completed") && item.type === "reasoning" ;
    if (!foreignScope && (summaryDelta || summaryPart || summarySnapshot) && params.phase !== "analysis" && item.phase !== "analysis") {
      // 공개 필드만 읽고 식별 metadata는 본문에 섞지 않는다.
      const explicitItemId = string(item.id) || string(params.itemId)                                               ;
      const explicitScope  = !!string(params.threadId) && !!string(params.turnId)                                   ;
      const summaryId      = `reasoningSummary:${JSON.stringify([relatedThreadId, relatedTurnId, explicitItemId])}` ;
      const closed = closedTurns.has(turnKey(relatedThreadId, relatedTurnId)) || transport === "closed" ||
        (turnId !== null && !activeTurn);
      const prior      = summaries.get(summaryId)                                                   ;
      const index      = typeof params.summaryIndex === "number" ? params.summaryIndex : -1         ;
      const validIndex = Number.isSafeInteger(index) && index >= 0 && index < MAX_OUTPUT_CODE_UNITS ;
      const snapshot   = isSummary(item.summary) ? item.summary : null                              ;
      if (explicitScope && explicitItemId && summarySnapshot && event.method === "item/completed" && snapshot === null) {
        const state = prior ?? { sections: new Map<number, string>(), completed: false, truncated: false, firstTextSeq: null };
        state.completed = true;
        summaries.set(summaryId, state);
        for (const block of blocks) {
          if (block.kind === "explanation" && fragments.get(block.id)?.owner === summaryId) block.streaming = false;
        }
      }
      if (explicitScope && explicitItemId && ((summarySnapshot && snapshot !== null && (event.method === "item/completed" || (!closed && !prior?.completed))) ||
          (summaryDelta && validIndex && typeof params.delta === "string" && !closed && !prior?.completed))) {
        const state = prior ?? { sections: new Map<number, string>(), completed: false, truncated: false, firstTextSeq: null };
        let acceptedDelta = "";
        if (summarySnapshot) {
          // 완료 snapshot은 빈 배열도 포함해 이전 공개 요약을 대체한다.
          if (event.method === "item/completed" || !state.completed) {
            state.sections.clear();
            state.truncated = false;
            let remaining = MAX_OUTPUT_CODE_UNITS;
            for (const [section, value] of (snapshot ?? []).entries()) {
              const separator = state.sections.size ? 2 : 0        ;
              const available = Math.max(0, remaining - separator) ;
              if (value.length > available) state.truncated = true;
              const text = value.slice(0, available);
              if (text) {
                state.sections.set(section, text);
                remaining -= separator + text.length;
              }
            }
          }
          if (event.method === "item/completed") state.completed = true;
        } else {
          const used      = [...state.sections.values()].reduce((total, text) => total + text.length + 2, -2)                                    ;
          const available = Math.max(0, MAX_OUTPUT_CODE_UNITS - Math.max(0, used) - (!state.sections.has(index) && state.sections.size ? 2 : 0)) ;
          const delta     = string(params.delta)                                                                                                 ;
          if (delta.length > available) state.truncated = true;
          acceptedDelta = delta.slice(0, available);
          if (acceptedDelta) state.sections.set(index, (state.sections.get(index) ?? "") + acceptedDelta);
        }
        summaries.set(summaryId, state);
        if (summarySnapshot) {
          const text = [...state.sections.values()].join("\n\n");
          state.lastPart = [...state.sections.keys()].at(-1);
          const owned = blocks.filter((block): block is Extract<Block, { kind: "explanation" }> => block.kind === "explanation" && fragments.get(block.id)?.owner === summaryId);
          if (text.trim()) state.firstTextSeq ??= event.seq;
          if (!text.trim()) removeFragments(summaryId);
          else if (!owned.length) appendFragment(summaryId, -1, event.seq, "reasoningSummary", relatedThreadId, relatedTurnId, text, !closed && !state.completed, state.truncated);
          else {
            const previous = owned.map(block => block.text).join("");
            if (previous !== text && !text.startsWith(previous) && owned.length > 1) protocolWarning = { at: event.at, message: "공개 요약 완료 내용이 정정되어 조각별 시간 위치의 대응은 미확인입니다." };
            const first = owned[0]!;
            const last = owned.at(-1)!;
            const crossesProcess = first !== last && blocks.slice(blocks.indexOf(first), blocks.indexOf(last))
              .some(block => !isProcessBlock(block) || !sameProcessTurn(first, block));
            let offset = 0;
            for (const [position, block] of owned.entries()) {
              // 완료 요약에는 작업 과정별 경계가 없으므로 구간이 나뉘면 수신 조각을 유지한다.
              block.summaryReceived ??= block.text;
              block.streaming = !closed && !state.completed;
              if (crossesProcess) {
                block.text = block.summaryReceived;
                continue;
              }
              const end = position === owned.length - 1 ? text.length : Math.min(text.length, offset + block.text.length);
              block.text = text.slice(offset, end);
              offset = end;
            }
            for (let position = blocks.length - 1; position >= 0; position--) {
              const block = blocks[position]!;
              if (block.kind === "explanation" && fragments.get(block.id)?.owner === summaryId && !block.text) {
                fragments.delete(block.id);
                blocks.splice(position, 1);
              }
            }
          }
        } else {
          if (acceptedDelta.trim()) state.firstTextSeq ??= event.seq;
          const startsPart = state.lastPart !== undefined && state.lastPart !== index;
          if (acceptedDelta) state.lastPart = index;
          appendFragment(summaryId, index, event.seq, "reasoningSummary", relatedThreadId, relatedTurnId, acceptedDelta, true, state.truncated, startsPart);
        }
        for (const block of blocks) {
          if (block.kind === "explanation" && fragments.get(block.id)?.owner === summaryId) block.summaryTruncated = state.truncated;
        }
      }
    }

    const messageKind = publicMessageKind(event.method, item, params);
    const isDelta = event.method.endsWith("/delta");
    const isCompleted = event.method === "item/completed";
    const isMessageStarted = event.method === "item/started" && (item.type === "agentMessage" || item.type === "publicPlan" || item.type === "plan");
    if (!foreignScope && messageKind && (isDelta || isCompleted || isMessageStarted)) {
      const prior = messages.get(blockId);
      const closed = closedTurns.has(turnKey(relatedThreadId, relatedTurnId)) || transport === "closed" ||
        (turnId !== null && !activeTurn);
      if (isCompleted || (!closed && !prior?.completed)) {
        const phase = string(params.phase) || string(item.phase);
        const explicitPlan = item.type === "publicPlan" || item.type === "plan" || event.method.includes("publicPlan");
        const preservesSource = !phase && !explicitPlan && !(prior?.source === "publicPlan" && item.type === "agentMessage");
        const explicitText = typeof item.text === "string" || typeof item.content === "string";
        const source = !isDelta && !explicitText && prior ? prior.source : preservesSource ? prior?.source ?? messageKind : messageKind;
        let existingIndex = blocks.findIndex((block) => block.kind === "answer" && block.id === blockId);
        if (prior && prior.source !== source) {
          removeFragments(blockId);
          if (existingIndex >= 0) blocks.splice(existingIndex, 1);
          existingIndex = -1;
        }
        messages.set(blockId, { source, completed: isCompleted });
        const text = isDelta ? string(params.delta) : typeof item.text === "string" ? item.text : string(item.content);
        if (source !== "answer") {
          const owned = blocks.filter((block): block is Extract<Block, { kind: "explanation" }> =>
            block.kind === "explanation" && fragments.get(block.id)?.owner === blockId);
          if (!isDelta && explicitText && (!isMessageStarted || !prior || prior.source !== source)) {
            if (!text.trim()) removeFragments(blockId);
            else if (!owned.length) appendFragment(blockId, 0, event.seq, source, relatedThreadId, relatedTurnId, text, !isCompleted);
            else {
              const previous = owned.map(block => block.text).join("");
              // 정정 snapshot의 조각별 대응은 알 수 없다. 기존 시간 위치를 유지하고 경계를 알린다.
              if (previous !== text && !text.startsWith(previous) && owned.length > 1) {
                protocolWarning = { at: event.at, message: "설명 완료 내용이 정정되어 조각별 시간 위치의 대응은 미확인입니다." };
              }
              let offset = 0;
              for (const [index, block] of owned.entries()) {
                const end = index === owned.length - 1 ? text.length : Math.min(text.length, offset + block.text.length);
                block.text = text.slice(offset, end);
                block.streaming = !isCompleted;
                offset = end;
              }
              for (let index = blocks.length - 1; index >= 0; index--) {
                const block = blocks[index]!;
                if (block.kind === "explanation" && fragments.get(block.id)?.owner === blockId && !block.text) {
                  fragments.delete(block.id);
                  blocks.splice(index, 1);
                }
              }
            }
          } else if (isDelta) {
            appendFragment(blockId, 0, event.seq, source, relatedThreadId, relatedTurnId, text, true);
          }
          if (isCompleted) for (const block of owned) block.streaming = false;
        } else {
          const block = blocks[existingIndex];
          const existing = block?.kind === "answer" ? block : undefined;
          const replacement: Block = { kind: "answer", id: blockId, threadId: relatedThreadId, turnId: relatedTurnId,
            text: isMessageStarted && existing ? existing.text : isDelta ? (existing?.text ?? "") + text : explicitText ? text : existing?.text ?? "",
            streaming: !isCompleted, answerFirstSeq: existing?.answerFirstSeq ?? event.seq };
          if (existingIndex < 0) blocks.push(replacement);
          else blocks[existingIndex] = replacement;
        }
      }
    }

    if ((event.method === "item/started" && item.type === "commandExecution") || event.method === "item/commandExecution/outputDelta") {
      const closed = closedTurns.has(turnKey(relatedThreadId, relatedTurnId)) || transport === "closed" ||
        (turnId !== null && !activeTurn);
      if (closed) continue;
      let command = blocks.find(
        (block): block is Extract<Block, { kind: "command" }> =>
          block.kind === "command" && block.id === blockId
      );
      if (command && !command.running) {
        const restored = restoredItems.get(key);
        if (!event.historical && command.status === "unknown" && restored?.resumed && restored.scope === scope && restored.ids.has(blockId)) {
          command.running = true;
          command.status = "running";
          command.endedAt = null;
        } else continue;
      }
      if (!command) {
        command = {
          kind            : "command"                ,
          id              : blockId                  ,
          threadId        : relatedThreadId          ,
          turnId          : relatedTurnId            ,
          command         : string(item.command)     ,
          cwd             : nullableString(item.cwd) ,
          output          : ""                       ,
          outputTruncated : false                    ,
          running         : true                     ,
          status          : "running"                ,
          exitCode        : null                     ,
          startedAt: event.method === "item/started" ? observedTime(event) : null,
          endedAt: null,
        };
        blocks.push(command);
      } else {
        command.command ||= string(item.command);
        command.cwd ||= nullableString(item.cwd);
        if (command.running && event.method === "item/started") command.startedAt ??= observedTime(event);
      }
      if (event.method === "item/commandExecution/outputDelta") {
        const delta = string(params.delta);
        let testReader = testReaders.get(blockId);
        if (!testReader) {
          testReader = createTestOutputReader();
          testReaders.set(blockId, testReader);
        }
        testReader.push(delta);
        if (testReader.observation.recognized) command.testObservation = testReader.observation;
        const limited = limitOutput(command.output + delta);
        command.output = limited.output;
        command.outputTruncated ||= limited.truncated;
      }
    }
    if (event.method === "www/commandTerminationConfirmed" && !event.historical && params.threadId && params.turnId && params.itemId) {
      const command = blocks.find(
        (block): block is Extract<Block, { kind: "command" }> =>
          block.kind === "command" && block.id === blockId
      );
      if (command) command.terminationConfirmed = true;
    }
    if (event.method === "item/completed" && item.type === "commandExecution") {
      let command = blocks.find(
        (block): block is Extract<Block, { kind: "command" }> =>
          block.kind === "command" && block.id === blockId
      );
      if (!command) {
        command = {
          kind            : "command"                ,
          id              : blockId                  ,
          threadId        : relatedThreadId          ,
          turnId          : relatedTurnId            ,
          command         : string(item.command)     ,
          cwd             : nullableString(item.cwd) ,
          output          : ""                       ,
          outputTruncated : false                    ,
          running         : false                    ,
          status          : "unknown"                ,
          exitCode        : null                     ,
          startedAt       : null,
          endedAt         : null,
        };
        blocks.push(command);
      }
      command.command ||= string(item.command);
      command.cwd ||= nullableString(item.cwd);
      command.endedAt ??= observedTime(event);
      command.running  = false                                                    ;
      command.exitCode = typeof item.exitCode === "number" ? item.exitCode : null ;
      command.status   = itemStatus(item)                                         ;
      command.earlierOutputOmitted = event.retainedCommandOutputOmitted === true || undefined;
      const streamedTests = testReaders.get(blockId)?.finish();
      testReaders.delete(blockId);
      const aggregatedOutput = string(item.aggregatedOutput);
      if (typeof item.aggregatedOutput === "string") {
        const observedTests = readTestOutput(aggregatedOutput);
        if (observedTests.recognized) command.testObservation = mergeTestObservations(streamedTests, observedTests);
        const limited = limitOutput(aggregatedOutput);
        command.output = limited.output;
        command.outputTruncated = limited.truncated;
      }
      if (!command.testObservation && streamedTests?.recognized) command.testObservation = streamedTests;
    }

    if (event.method === "item/started" && item.type === "fileChange") {
      const closed = closedTurns.has(turnKey(relatedThreadId, relatedTurnId)) || transport === "closed" ||
        (turnId !== null && !activeTurn);
      if (closed) continue;
      let files = blocks.find(
        (block): block is Extract<Block, { kind: "files" }> =>
          block.kind === "files" && block.id === blockId
      );
      if (files && !files.running) {
        const restored = restoredItems.get(key);
        if (!event.historical && files.status === "unknown" && restored?.resumed && restored.scope === scope && restored.ids.has(blockId)) {
          files.running = true;
          files.status = "running";
        } else continue;
      }
      if (!files) {
        files = { kind: "files", id: blockId, threadId: relatedThreadId, turnId: relatedTurnId, changes: [], running: true, status: "running" };
        blocks.push(files);
      }
      const changes = fileChanges(item);
      if (changes !== null) {
        files.changes = changes;
        if (!event.historical) {
          const fileKey = fileApprovalKey(scope, params, string(item.id));
          if (fileKey !== null) fileApprovalPaths.set(fileKey, [...new Set(changes.map(change => change.path))]);
        }
      }
    }
    if (event.method === "item/completed" && item.type === "fileChange") {
      let files = blocks.find(
        (block): block is Extract<Block, { kind: "files" }> =>
          block.kind === "files" && block.id === blockId
      );
      if (!files) {
        files = { kind: "files", id: blockId, threadId: relatedThreadId, turnId: relatedTurnId, changes: [], running: false, status: "unknown" };
        blocks.push(files);
      }
      const changes = fileChanges(item);
      if (changes !== null) files.changes = changes;
      files.running = false;
      files.status = item.status === "completed" || item.status === "failed" || item.status === "declined" ? item.status : "unknown";
    }

    const approvalToken = "approvalToken" in event && typeof event.approvalToken === "string" && event.approvalToken ? event.approvalToken : null;
    const approvalScope = {
      generation: "connectionGeneration" in event ? event.connectionGeneration : undefined,
      process: "processEpoch" in event ? event.processEpoch : undefined,
    };
    if (event.kind === "request" && event.requestId !== undefined && !event.historical) {
      const fileKey = event.method === "item/fileChange/requestApproval" ? fileApprovalKey(scope, params, string(params.itemId)) : null;
      const targetPaths = fileKey === null ? undefined : fileApprovalPaths.get(fileKey);
      blocks.push({
        kind      : "approval"                                                                   ,
        id        : `approval-${typeof event.requestId}-${String(event.requestId)}-${event.seq}` ,
        approvalToken,
        requestId : event.requestId                                                              ,
        threadId  : relatedThreadId                                                              ,
        turnId    : relatedTurnId                                                                ,
        method    : event.method                                                                 ,
        summary   : approvalSummary(event.method, params, targetPaths)                                        ,
        supported : event.supported === true                                                     ,
        state     : "open"                                                                       ,
        open      : event.supported === true && approvalToken !== null                                                     ,
      });
      approvalScopes.set(blocks.at(-1)!.id, approvalScope);
    }
    if (["approval/responding", "approval/responded", "approval/uncertain"].includes(event.method) && event.requestId !== undefined) {
      const terminal = event.method === "approval/responded" || event.method === "approval/uncertain";
      const approval = [...blocks].reverse().find(
        (block): block is Extract<Block, { kind: "approval" }> => {
          if (block.kind !== "approval" || !block.supported || block.state === "responded" || block.requestId !== event.requestId) return false;
          if (block.approvalToken !== approvalToken || (!approvalToken && !terminal)) return false;
          const notificationThread = eventThreadId(params, approvalToken ? null : threadId);
          if (notificationThread !== null && block.threadId !== notificationThread) return false;
          if (block.state === "uncertain" && event.method === "approval/responding") return false;
          const scope = approvalScopes.get(block.id);
          if (approvalScope.generation !== undefined && approvalScope.generation !== scope?.generation) return false;
          if (approvalScope.process !== undefined && approvalScope.process !== scope?.process) return false;
          // token 없는 과거 이벤트는 scoped 요청의 identity를 대신할 수 없다.
          if (!approvalToken && (scope?.generation !== undefined || scope?.process !== undefined)) return false;
          return true;
        }
      );
      if (approval) {
        approval.state = event.method === "approval/responding" ? "responding" : event.method === "approval/responded" ? "responded" : "uncertain";
        if (event.method === "approval/responded" && params.resolvedByServer === true) approval.resolvedByServer = true;
        approval.open = false;
      }
    }
  }

  // 개요는 표시 조각의 길이와 무관하게 같은 공개 요약 항목의 원래 섹션을 읽는다.
  const latestFragments = new Map<string, { block: Extract<Block, { kind: "explanation" }>; count: number }>();
  for (const block of blocks) {
    if (block.kind === "explanation" && block.summaryItemId) {
      const count = (latestFragments.get(block.summaryItemId)?.count ?? 0) + 1;
      latestFragments.set(block.summaryItemId, { block, count });
    }
  }
  for (const [id, { block, count }] of latestFragments) {
    const summary = summaries.get(id);
    if (summary) {
      block.summaryText = [...summary.sections.values()].join("\n\n");
      block.summarySpanCount = count;
      if (summary.firstTextSeq !== null) block.summaryFirstSeq = summary.firstTextSeq;
    }
  }
  const working          = turn === "starting" || turn === "running" ;
  const restored = events.find((event) => event.method === "conversation/restored" && event.historical);
  const restoredParams = object(restored?.params);
  const historyGaps: Projection["historyGaps"] = Array.isArray(restoredParams.gaps) ? restoredParams.gaps.flatMap(value => {
    const gap = object(value);
    if (typeof gap.turnId !== "string" || (gap.reason !== "not_loaded" && gap.reason !== "source_omitted")) return [];
    return [{ turnId: gap.turnId, reason: gap.reason }];
  }) : [];
  const historyNextCursor = typeof restoredParams.nextCursor === "string" ? restoredParams.nextCursor : null;
  const historyReload = restoredParams.reload === true;
  const viewingOlder = restoredParams.viewingOlder === true;
  const historyTruncated = restored ? restoredParams.complete !== true || historyNextCursor !== null || historyReload || viewingOlder : events.length > 0 && events[0]!.seq > 1;
  return {
    blocks           ,
    terminalTurns    ,
    working          ,
    threadId         ,
    turnId           ,
    transport        ,
    turn             ,
    authenticationFailed: turn === "failed" && authenticationFailed,
    interrupt        ,
    historyTruncated ,
    historyGaps      ,
    historyNextCursor,
    historyReload    ,
    viewingOlder     ,
    protocolWarning,
  };
}

function fileChanges(item: Record<string, unknown>): Extract<Block, { kind: "files" }>["changes"] | null {
  const changes: Extract<Block, { kind: "files" }>["changes"] = [];
  if (!Array.isArray(item.changes)) return null;
  for (const value of item.changes) {
    const change = object(value      ) ;
    const path   = string(change.path) ;
    if (!path || change.diff !== undefined && change.diff !== null && typeof change.diff !== "string") return null;
    const diff    = typeof change.diff === "string" ? change.diff : null ;
    const limited = limitOutput(diff ?? "")                              ;
    changes.push({ path, diff: diff === null ? null : limited.output, truncated: limited.truncated });
  }
  return changes;
}

function fileApprovalKey(scope: string, params: Record<string, unknown>, itemId: string): string | null {
  const threadId = string(params.threadId);
  const turnId = string(params.turnId);
  return threadId && turnId && itemId ? JSON.stringify([scope, threadId, turnId, itemId]) : null;
}

function approvalSummary(method: string, params: Record<string, unknown>, targetPaths?: string[]): string {
  if (params.duplicateRequestId === true) return "중복된 승인 ID를 수신해 응답하지 않았습니다.";
  if (method === "item/commandExecution/requestApproval") return string(params.command) || string(params.reason) || "명령 실행 요청";
  if (method === "item/fileChange/requestApproval") {
    const target = targetPaths?.join(", ") || "대상 파일 미제공";
    const reason = string(params.reason);
    const label = `파일 변경 요청 · ${target}`;
    return reason ? `${label}\n${reason}` : label;
  }
  return `지원하지 않는 구조화 요청: ${method}`;
}
