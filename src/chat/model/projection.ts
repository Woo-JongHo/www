/**
 * @moduleApi
 * @architecture arch.chat.messages.projection
 * @implements RESP-CHAT-MESSAGES-PROJECTION
 */
import { isNativeAuthenticationFailure, mergeRetainedEvents, type AppEvent, type InterruptState, type TransportState, type TurnState } from "../../contracts/model/events";
import type { Block, Projection } from "./projection/blocks";
import { eventThreadId, eventTurnId, object, string } from "./projection/event";
import { createExecutionBlocks } from "./projection/execution";
import { createPublicMessages } from "./projection/public-messages";

export { MAX_OUTPUT_CODE_UNITS, isProcessBlock, sameProcessTurn, executionResultCounts, hasUnresolvedApproval } from "./projection/blocks";
export type { Block, ProcessBlock, Projection } from "./projection/blocks";
export type { ExecutionResultCounts } from "../../contracts/model/events";
export { isTranscriptUpdate } from "./projection/public-messages";

export function project(events: readonly AppEvent[], retainedEvents: readonly AppEvent[] = []): Projection {
  const ordered = mergeRetainedEvents(events, retainedEvents);
  const blocks: Block[] = [];
  const messages = createPublicMessages(blocks);
  const execution = createExecutionBlocks(blocks);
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
  const restoredItems = new Map<string, { scope: string; ids: Set<string>; suspended: boolean; resumed: boolean }>();
  const restoredTurnScopes = new Map<string, string>();
  const turnKey     = (thread: string | null, turn: string | null) => JSON.stringify([thread, turn])               ;
  const closeMessages = (thread: string | null, turn: string | null) => {
    closedTurns.add(turnKey(thread, turn));
    for (const block of blocks) {
      if ((block.kind === "explanation" || block.kind === "answer") && block.threadId === thread && block.turnId === turn) block.streaming = false;
    }
  };

  function resolveEvent(event: AppEvent) {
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
    if (restoredScope !== undefined && restoredScope !== scope) return null;
    const liveScope = liveTurnScopes.get(key);
    const foreignScope = liveScope !== undefined && liveScope !== scope;
    if (foreignScope && (event.method === "turn/started" || event.method === "turn/completed"
      || typeof params.turnId === "string" || typeof object(params.turn).id === "string")) return null;
    if (event.method === "turn/started" && !event.historical && (transport === "closed"
      || restoredItems.get(key)?.suspended && restoredItems.get(key)?.scope !== scope
      || closedTurns.has(key) && !terminalScopes.has(key) && !restoredItems.get(key)?.suspended)) return null;
    if (event.method === "turn/started" && terminalScopes.get(key) === scope) return null;
    if (event.method === "turn/started" && terminalScopes.has(key)) closedTurns.delete(key);
    if (event.method === "turn/completed" && ["completed", "interrupted", "failed"].includes(string(object(params.turn).status))) terminalScopes.set(key, scope);
    return { event, params, item, relatedThreadId, relatedTurnId, itemId, blockId, activeTurn, identity, scope, key, foreignScope };
  }

  type Context = NonNullable<ReturnType<typeof resolveEvent>>;

  function trackRestoredItem({ event, item, relatedThreadId, relatedTurnId, itemId, blockId, scope, key }: Context) {
    if (event.method !== "item/completed") return;
    const recordedCompletion = typeof item.completedAtMs === "number" && Number.isSafeInteger(item.completedAtMs)
      || item.type === "commandExecution" && ["completed", "failed", "declined"].includes(string(item.status))
      || item.type === "fileChange" && ["completed", "failed", "declined"].includes(string(item.status));
    if (event.historical && !recordedCompletion) {
      let restored = restoredItems.get(key);
      if (!restored) {
        restored = { scope, ids: new Set(), suspended: false, resumed: false };
        restoredItems.set(key, restored);
      }
      restored.ids.add(blockId);
      if (item.type === "reasoning") restored.ids.add(`reasoningSummary:${JSON.stringify([relatedThreadId, relatedTurnId, itemId])}`);
    } else if (restoredItems.get(key)?.scope === scope) {
      restoredItems.get(key)?.ids.delete(blockId);
      restoredItems.get(key)?.ids.delete(`reasoningSummary:${JSON.stringify([relatedThreadId, relatedTurnId, itemId])}`);
    }
  }

  function observeSteer({ event, params, item, relatedThreadId, relatedTurnId }: Context) {
    function findRequest(clientId: string) {
      return blocks.find((block): block is Extract<Block, { kind: "user" }> =>
        block.kind === "user" && block.clientUserMessageId === clientId
        && block.threadId === relatedThreadId && block.turnId === relatedTurnId);
    }

    if (/^turn\/steer(Pending|Accepted|Failed|Uncertain)$/.test(event.method)) {
      const clientId = string(params.clientUserMessageId);
      if (clientId && relatedThreadId && relatedTurnId) {
        let request = findRequest(clientId);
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
        const request = findRequest(clientId);
        if (request) request.nativeItemId = string(item.id) || request.nativeItemId;
      }
    }
  }

  function observePrompt({ event, params, relatedThreadId, relatedTurnId, activeTurn }: Context) {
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
        if (event.historical && relatedThreadId && request.threadId === relatedThreadId && relatedTurnId) {
          const prefix = `history:${relatedThreadId}:${relatedTurnId}:`;
          if (id.startsWith(prefix) && id.length > prefix.length) request.nativeItemId = id.slice(prefix.length);
        }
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
  }

  function startTurn({ event, params, relatedThreadId, relatedTurnId, activeTurn, identity, key, scope }: Context) {
    if (!activeTurn && turnId !== null) closeMessages(threadId, turnId);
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
      messages.resume(restored.ids);
    }
    threadId  = relatedThreadId ;
    turnId    = relatedTurnId   ;
    turn      = "running"       ;
    interrupt = "idle"          ;
  }

  function completeTurn({ event, params, relatedThreadId, relatedTurnId, activeTurn, key, scope }: Context) {
    const completed = object(params.turn);
    const status = completed.status;
    const final = status === "completed" || status === "failed" || status === "interrupted" ? status : "unknown";
    closeMessages(relatedThreadId, relatedTurnId);
    if (relatedThreadId && relatedTurnId) terminalTurns.set(key, final);
    if (event.historical && status === "unknown") {
      restoredTurnScopes.set(key, scope);
      const restored = restoredItems.get(key) ?? { scope, ids: new Set<string>(), suspended: false, resumed: false };
      restored.suspended = true;
      restoredItems.set(key, restored);
    } else restoredItems.delete(key);
    execution.close(event, { threadId: relatedThreadId, turnId: relatedTurnId, interrupted: status === "interrupted" });

    const confirmedActiveCompletion = event.kind === "notification" && event.completedActiveTurn === true && !event.historical;
    if (!activeTurn && !confirmedActiveCompletion) return;
    if (confirmedActiveCompletion) {
      threadId = relatedThreadId;
      turnId = relatedTurnId;
    }
    turn = final;
    authenticationFailed = status === "failed" && (event.historical
      ? completed.authenticationFailed === true
      : isNativeAuthenticationFailure(completed.error));
    if (interrupt !== "idle") {
      interrupt = status === "interrupted" ? "acknowledged" : "uncertain";
    }
  }

  function observeTransport({ event, params, activeTurn }: Context) {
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
      }
      execution.close(event);
    }
    if (event.method === "transport/error") protocolWarning = { at: event.at, message: string(params.message).slice(0, 500) || "프로토콜 경고" };
  }

  for (const event of ordered) {
    if (seen.has(event.seq)) continue;
    seen.add(event.seq);
    const context = resolveEvent(event);
    if (!context) continue;
    trackRestoredItem(context);
    observeSteer(context);
    observePrompt(context);
    if (event.method === "turn/started") startTurn(context);
    if (event.method === "turn/completed") completeTurn(context);
    observeTransport(context);

    observeBlocks(context);
  }

  function observeBlocks({ event, params, item, relatedThreadId, relatedTurnId, activeTurn, blockId, key, foreignScope, scope }: Context) {
    const closed = closedTurns.has(key) || transport === "closed" || (turnId !== null && !activeTurn);
    const input = { event, params, item, relatedThreadId, relatedTurnId, blockId, closed };
    if (!foreignScope) protocolWarning = messages.observe(input) ?? protocolWarning;
    const restored = restoredItems.get(key);
    const mayResume = !event.historical && restored?.resumed === true && restored.scope === scope && restored.ids.has(blockId);
    execution.observe(input, scope, threadId, mayResume);
  }

  messages.finish();
  return result();

  function result(): Projection {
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
}
