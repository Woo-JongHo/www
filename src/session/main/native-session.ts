/**
 * Native 연결·선택·실행·승인 상태를 대화 탭마다 소유한다.
 * @moduleApi
 * @architecture arch.native.lifecycle
 * @implements RESP-NATIVE-LIFECYCLE
 */
import type { ResourceObservationInput, ResourceScope, ResourceSnapshot, AppEvent, ScopedAppEvent, RpcId, SelectionRef, WorkspaceSelection, SideQuestionContext, NativeReportJob, NativeGoalStatus, NativeGoalResult } from "../../shared";
import { type ChildProcessWithoutNullStreams } from "node:child_process";
import type { createTurnPanel } from "./turn-panel";
import { registerTurnControl, type RequestStart, type StartInput } from "./turn-control";
import { createSessionRuntime, type SessionClient, type SessionMessage } from "./session-runtime";
import { createNativeLifecycle } from "./native-lifecycle";
import { createHash, randomUUID } from "node:crypto";
import { realpathSync } from "node:fs";
import { basename, resolve } from "node:path";
import { createConversationService, type ConversationEvent } from "./conversations";
import { registerDevelopment } from "./development-tools";
import { registerSessionProjects, type SessionProjectOptions } from "./session-projects";
import { changeWorkDecision } from "../../dashboard/main/dashboard";
import { decisionCommand } from "../../dashboard/main/work-decisions";
import { registerWorkRetry } from "../../work-panel/main/verification";
import { createThreadTransition, type ThreadTransition, type TransitionKind } from "./thread-transition";
import { runNativeSideQuestion } from "./native-side-question";
import type { ActivityLedger } from "../../activity/main/activity-ledger";
import { normalizeNativeResources } from "../../activity/model/resources/ledger";
import { ACTIVE_SUBAGENT_CLOSE_REASON, compactionTimestamp, type NativeCompactionRecord, type NativeSessionSummary } from "../../contracts/model/session";


export interface NativeSessionOptions extends SessionProjectOptions {
  createTurnPanel: typeof createTurnPanel;
  id: string;
  processEpoch: string;
  appVersion: string;
  ledger: ActivityLedger;
  projectId: string | null;
  allowDevelopmentTools?: boolean;
  confirmWorkAction?(message: string): Promise<boolean>;
  dist: string;
  ownership: {
    reserve(sessionId: string, workspaceKey: string, threadId: string): { commit(): void; rollback(): void };
    release(sessionId: string): void;
  };
  onEvent        (event: ScopedAppEvent                  ): void;
  onResources    (snapshot: ResourceSnapshot             ): void;
  onChanged      ()                                       : void;
  openExternal   (url: string                            ): Promise<void>;
  spawnNative?(workspace: string): ChildProcessWithoutNullStreams;
  compactionTimeoutMs?: number;
  createTurnEngine?: Parameters<typeof createNativeLifecycle>[1];
}

const COMPACTION_TIMEOUT_MESSAGE = "압축 결과를 확인할 수 없습니다. 같은 대화를 다시 열어 주세요." ;
const retainedCommandOutputLimit = 1_048_576                                                       ;
const MAX_LIVE_EVENTS = 2_000;
type RetainedTurn = { startedMs?: RequestStart; id: string | null; events: ScopedAppEvent[]; commandOutputLength: number };

interface CompactTurn {
  id            : string | null                 ;
  itemCompleted : boolean                       ;
  itemFailed    : boolean                       ;
  itemMessage   : string | null                 ;
  timedOut      : boolean                       ;
  record        : NativeCompactionRecord        ;
  timeout       : ReturnType<typeof setTimeout> ;
}

export function createNativeSession(options: NativeSessionOptions) {
  const { ledger, projects, processEpoch, createTurnPanel } = options;
  let title  = "새 대화" ;
  let failureEvent: ScopedAppEvent | undefined;
  let selectionEpoch = 0;
  let stopping = false;
  let sideRequest: AbortController | null = null;
  let stopPromise: Promise<void> | null = null;
  let projectId = options.projectId;
  const resourceScopes = new Map<string, Promise<ResourceScope>>();
  const resourceLoads = new Map<string, Promise<ResourceScope>>();
  const collections = new Set<Promise<unknown>>();
  const resourceCollections = new Map<string, Promise<void>>();
  let workspace = options.workspace;
  let metadata: { path: string; branch: string | null; changes: number; hasRpaProfile: boolean } | null = null;

  let monitorContext: (Pick<NativeSessionSummary, "configuredModel" | "latestTurnTiming"> & {
    threadId             : string       ;
    selectionEpoch       : number       ;
    connectionGeneration : number       ;
    retainedTurn?        : RetainedTurn ;
  }) | null = null;
  let threadStarted                                    = false             ;
  let activeThreadId   : string | null                 = null              ;
  let activeTurnId     : string | null                 = null              ;
  let goalPending                                      = false             ;
  let switchingConversation                            = false             ;
  let threadTransition     : ThreadTransition | null                                                            = null                                                                             ;
  const endedTurns                                                                                              = new Set<string>()                                                                ;
  let terminalSelection    : { client: SessionClient; epoch: number; turns: Set<string> } | null                = null                                                                             ;
  let uncertainSelection   : { threadId: string; epoch: number } | null                                         = null                                                                             ;
  type ThreadBinding = { client: SessionClient; root: string; threadId: string };
  let developmentBinding: ThreadBinding | null = null;
  let todoBinding: ThreadBinding | null = null;

  const wwwWorkspaceKey   = createHash("sha256").update(options.wwwRoot).digest("hex") ;

  const pendingApprovalEvents                          = new Map<string, ScopedAppEvent[]>() ;
  let hasConversationHistory                           = false                               ;
  let compaction  : NativeSessionSummary["compaction"] = { state: "idle" }                   ;
  let compactTurn : CompactTurn | null                 = null                                ;
  const compactionHistories = new Map<string, NativeCompactionRecord[]>();

  function finishCompaction(result: NativeSessionSummary["compaction"]): void {
    if (compactTurn) {
      compactTurn.record.outcome = result.state === "completed" || result.state === "failed" || result.state === "timed_out"
        ? result.state : "unknown";
      if (result.state === "completed") compactTurn.record.completedAt ??= new Date().toISOString();
      if ("message" in result) compactTurn.record.message = result.message;
    }
    if (compactTurn) clearTimeout(compactTurn.timeout);
    compactTurn = null;
    compaction = result;
  }

  let seq                           = 0                                                                                                                                                               ;
  const eventLog : ScopedAppEvent[] = []                                                                                                                                                              ;
  const lifecycle = createNativeLifecycle(publish, options.createTurnEngine);
  const { connection, nativeTiming, inventory, rateLimitPayload, publishAccountLimits, retainedLimits, listModels, channels: { handle, invoke } } = createSessionRuntime({
    stopping: () => stopping, changed: () => options.onChanged(),
    appVersion: options.appVersion, spawnNative: options.spawnNative, starting: lifecycle.beginConnection,
    activeProject, publish,
    closed: connectionClosed, failed: () => options.onChanged(), message: receiveMessage,
    captureWorkspace() {
      const expected = selection();
      const cwd      = workspace;
      return { cwd, current: () => isCurrent(expected) && workspace === cwd };
    },
  });
  const { connect } = connection;
  const { loadSkills, loadHooks } = inventory;

  const SUPPORTED = new Set(["item/commandExecution/requestApproval", "item/fileChange/requestApproval"]) ;
  const DECISIONS = new Set(["accept", "acceptForSession", "decline", "cancel"])                          ;


  function currentMonitorContext() {
    return monitorContext && monitorContext.threadId === activeThreadId && monitorContext.selectionEpoch === selectionEpoch
      && monitorContext.connectionGeneration === connection.generation ? monitorContext : null;
  }
  function rememberCommandCompletion(retained: RetainedTurn, entry: ScopedAppEvent, params: Record<string, unknown>, item: Record<string, unknown>): void {
    const matchingItem = (event: ScopedAppEvent) => {
      const priorItem = optionalRecord(optionalRecord(event.params)?.item);
      return priorItem?.type === "commandExecution" && priorItem.id === item.id ? priorItem : null;
    };
    if (typeof item.id !== "string" || !retained.events.some(event => event.method === "item/started" && matchingItem(event))) return;
    const previousIndex = retained.events.findIndex(event => event.method === "item/completed" && matchingItem(event));
    if (previousIndex !== -1) {
      const [previous] = retained.events.splice(previousIndex, 1);
      const previousOutput = previous && matchingItem(previous)?.aggregatedOutput;
      if (typeof previousOutput === "string") retained.commandOutputLength -= previousOutput.length;
    }
    const { aggregatedOutput, ...itemWithoutOutput } = item;
    if (typeof aggregatedOutput === "string" && retained.commandOutputLength + aggregatedOutput.length > retainedCommandOutputLimit) {
      retained.events.push({ ...entry, params: { ...params, item: itemWithoutOutput }, retainedCommandOutputOmitted: true });
      return;
    }
    if (typeof aggregatedOutput === "string") retained.commandOutputLength += aggregatedOutput.length;
    retained.events.push(entry);
  }
  function rememberMonitorContext(entry: ScopedAppEvent): void {
    const { method } = entry;
    if (method !== "thread/configured" && (entry.historical ||
      !["turn/userPrompt", "turn/started", "turn/startAccepted", "turn/completed", "turn/plan/updated", "www/todoPublished", "item/started", "item/completed"].includes(method))) return;
    const params = optionalRecord(entry.params);
    if (typeof params?.threadId !== "string" || params.threadId !== activeThreadId) return;
    const context: NonNullable<typeof monitorContext> = currentMonitorContext() ?? { threadId: params.threadId, selectionEpoch, connectionGeneration: connection.generation };
    monitorContext = context;
    if (method === "thread/configured") {
      context.configuredModel = typeof params.model === "string" && params.model
        ? { name: params.model, provider: typeof params.modelProvider === "string" ? params.modelProvider : null }
        : undefined;
      return;
    }
    if (method === "turn/userPrompt") {
      delete context.latestTurnTiming;
      context.retainedTurn = { id: null, events: [entry], commandOutputLength: 0 };
      return;
    }
    if (method === "item/started" || method === "item/completed" || method === "www/todoPublished" || method === "turn/plan/updated") {
      rememberProgress(context.retainedTurn, entry, params);
      return;
    }
    const turn   = optionalRecord(params.turn)                                ;
    const turnId = method === "turn/startAccepted" ? params.turnId : turn?.id ;
    if (typeof turnId !== "string") return;
    if (method === "turn/started" || method === "turn/startAccepted") {
      const prior    = context.retainedTurn                                                                                             ;
      const retained: RetainedTurn = prior && (prior.id === null || prior.id === turnId) ? prior : { id: turnId, events: [], commandOutputLength: 0 } ;
      retained.id = turnId;
      if (method === "turn/started" && retained.startedMs === undefined) retained.startedMs = performance.now();
      if (method === "turn/startAccepted" && entry.kind === "notification") {
        retained.startedMs = params.requestStartedMs as RequestStart;
      }
      if (!retained.events.some(event => event.method === method)) retained.events.push(entry);
      context.retainedTurn = retained;
    }
    if (method === "turn/completed" && context.retainedTurn?.id === turnId
      && !context.retainedTurn.events.some(event => event.method === method)) context.retainedTurn.events.push(entry);
    const timing = context.latestTurnTiming;
    if (method === "turn/started" && turnId === activeTurnId && timing?.turnId !== turnId) {
      context.latestTurnTiming = { turnId, startedAt: entry.at, endedAt: null };
    }
    if (method === "turn/completed" && timing?.turnId === turnId && timing.endedAt === null) timing.endedAt = entry.at;
  }
  function rememberProgress(retained: RetainedTurn | undefined, entry: ScopedAppEvent, params: Record<string, unknown>): void {
    const { method } = entry;
    const item     = optionalRecord(params.item) ;
    if (method === "item/completed" && item?.type === "commandExecution") {
      if (retained?.id && retained.id === params.turnId) rememberCommandCompletion(retained, entry, params, item);
      return;
    }
    if (method === "www/todoPublished") {
      if (!retained?.id || retained.id !== params.turnId || retained.id !== activeTurnId) return;
      retained.events = retained.events.filter(event => event.method !== method);
      retained.events.push(entry);
      return;
    }
    if (method === "turn/plan/updated" || method === "item/completed"   ) {
      if (!retained?.id || retained.id !== params.turnId || retained.id !== activeTurnId) return;
      if (method === "item/completed") {
        if (item?.type !== "agentMessage" || item.phase !== "commentary" || typeof item.text !== "string") return;
      }
      retained.events = retained.events.filter(event => (event.method !== "item/completed"
          || optionalRecord(optionalRecord(event.params)?.item)?.type !== "agentMessage")
        && (method !== "turn/plan/updated" || event.method !== "turn/plan/updated"));
      retained.events.push(entry);
      return;
    }
    if (method === "item/started"                                       ) {
      if (retained?.id && retained.id === params.turnId && item?.type === "commandExecution" && typeof item.id === "string"
        && retained.events.filter(event => event.method !== "item/completed").length < 2_000 && !retained.events.some(event =>
          event.method === "item/started" && optionalRecord(optionalRecord(event.params)?.item)?.id === item.id)) retained.events.push(entry);
      return;
    }
  }

  function observeSummary(entry: ScopedAppEvent): void {
    rememberMonitorContext(entry);
    const params = optionalRecord(entry.params) ;
    const turn   = optionalRecord(params?.turn) ;
    // 최근 사건이 잘려도 현재 실패의 공개 사유만 유지한다.
    if (entry.completedActiveTurn && turn?.status === "failed") {
      const message = optionalRecord(turn.error)?.message;
      failureEvent = { ...entry, params: { turn: { status: "failed", error: { message: typeof message === "string" ? message.slice(0, 500) : null } } } };
    } else if (entry.method === "transport/closed" || entry.method === "turn/startFailed") {
      failureEvent = { ...entry, params: { message: typeof params?.message === "string" ? params.message.slice(0, 500) : null } };
    }
    if (entry.method === "transport/connected" || entry.method === "turn/userPrompt") failureEvent = undefined;
    if (entry.method === "turn/userPrompt" && title === "새 대화" && typeof params?.text === "string") title = params.text.slice(0, 40);
    if (entry.kind === "transport" || entry.kind === "request" || entry.method.startsWith("approval/")
      || entry.method === "item/started" && optionalRecord(params?.item)?.type === "commandExecution"
      || (entry.method === "turn/plan/updated" || entry.method === "www/todoPublished" || entry.method === "item/completed")
        && currentMonitorContext()?.retainedTurn?.events.at(-1)?.seq === entry.seq
      || ["thread/configured", "turn/started", "turn/completed", "turn/startAccepted", "turn/startFailed", "turn/userPrompt", "turn/interruptRequested"].includes(entry.method)) options.onChanged();
  }
  function summary(): NativeSessionSummary {
    const context = currentMonitorContext();
    return {
      id: options.id ,
      title          ,
      workspace           : workspaceSnapshot()                                                                                               ,
      threadId            : activeThreadId                                                                                                    ,
      busy                : goalPending || turns.starting || turns.steering || activeTurnId !== null || switchingConversation || compactTurn !== null ,
      ...(uncertainSelection?.threadId === activeThreadId && uncertainSelection.epoch === selectionEpoch ? { requiresReopen: true } : {}),
      activeSubagentCount : connection.client ? lifecycle.subagents.count : 0                                                                                  ,
      approvalCount       : lifecycle.approvalCount                                                                                           ,
      ...(pendingApprovalEvents.size ? { pendingApprovalEvents: [...pendingApprovalEvents.values()].flat() } : {}),
      failed: !!failureEvent,
      ...(failureEvent ? { failureEvent } : {}),
      connectionGeneration: connection.generation ,
      transport: connection.transport,
      activeTurnId         ,
      ...(context?.configuredModel ? { configuredModel: context.configuredModel } : {}),
      ...(context?.latestTurnTiming ? { latestTurnTiming: { ...context.latestTurnTiming } } : {}),
      ...(context?.retainedTurn?.id ? { latestTurnEvents: [...context.retainedTurn.events] } : {}),
      turnStarting: turns.starting,
      interrupting: turns.interruptingTurn !== null ,
      compaction                              ,
      ...(activeThreadId && compactionHistories.has(activeThreadId) ? { compactionHistory: compactionHistories.get(activeThreadId)?.map(row => ({ ...row })) } : {}),
    };
  }
  function selection(): SelectionRef {
    return { sessionId: options.id, workspaceKey: createHash("sha256").update(workspace).digest("hex"), selectionEpoch, processEpoch };
  }
  function isCurrent(expected: SelectionRef): boolean {
    const current = selection();
    return !stopping && expected.sessionId === options.id && expected.processEpoch === current.processEpoch && expected.workspaceKey === current.workspaceKey && expected.selectionEpoch === current.selectionEpoch;
  }
  function assertSelection(value: unknown): asserts value is SelectionRef {
    const expected = optionalRecord(value);
    if (!expected || typeof expected.workspaceKey !== "string" || typeof expected.processEpoch !== "string" || typeof expected.selectionEpoch !== "number"
      || expected.sessionId !== options.id
      || !isCurrent({ sessionId: options.id, workspaceKey: expected.workspaceKey, processEpoch: expected.processEpoch, selectionEpoch: expected.selectionEpoch })) throw new Error("프로젝트 선택이 변경됐습니다. 다시 시도해 주세요.");
  }
  function eventThread(value: unknown): string | null {
    const params = optionalRecord(value         ) ;
    const thread = optionalRecord(params?.thread) ;
    const turn   = optionalRecord(params?.turn  ) ;
    return typeof params?.threadId === "string" ? params.threadId : typeof thread?.id === "string" ? thread.id : typeof turn?.threadId === "string" ? turn.threadId : null;
  }
  function rememberRestoredTerminals(client: SessionClient, threadId: string, events: readonly ConversationEvent[]): void {
    terminalSelection = { client, epoch: selectionEpoch, turns: new Set(events.flatMap(event => {
      const params = optionalRecord(event.params) ;
      const turn   = optionalRecord(params?.turn) ;
      return event.method === "turn/completed" && params?.threadId === threadId && typeof turn?.id === "string" && ["completed", "interrupted", "failed"].includes(String(turn.status)) ? [turn.id] : [];
    })) };
  }
  function beginThreadTransition(kind: TransitionKind, candidate: string | null = null) {
    threadTransition = createThreadTransition(kind, candidate, activeThreadId, selection(), connection.client);
    return threadTransition;
  }
  let replayedResourceEvents: ScopedAppEvent[] | null = null;
  // 사건을 잃은 대화는 같은 연결이 살아 있어도 명시적으로 다시 열기 전까지 준비 상태를 재사용할 수 없다.
  function invalidateLostEvents(transition: ThreadTransition, threadId: string): void {
    const { client, error } = transition;
    if (!error || !client || !isCurrent(transition.selection) || activeThreadId !== threadId || connection.client !== client) return;
    const uncertainTurn = activeTurnId;
    activeTurnId = null;
    turns.clearInterrupt();
    uncertainSelection = { threadId, epoch: selectionEpoch };
    lifecycle.closed(client, error.message, threadId);
    if (uncertainTurn !== null) publish({ kind: "notification", method: "turn/completed", params: { threadId, turn: { id: uncertainTurn, status: "unknown" }, message: error.message } });
  }
  function drainPreviousThread(transition: ThreadTransition): void {
    const prior = transition.takePrevious();
    if (!prior) return;
    const { threadId: previous, messages } = prior;
    if (!isCurrent(transition.selection) || activeThreadId !== previous || connection.client === null || connection.client !== transition.client) return;
    const held = threadTransition;
    threadTransition = null;
    const resourceEvents: ScopedAppEvent[] = [];
    replayedResourceEvents = resourceEvents;
    try {
      for (const message of messages) replay(message);
      invalidateLostEvents(transition, previous);
    } finally {
      replayedResourceEvents = null;
      try { collectResourceEvents(resourceEvents); }
      finally { threadTransition = held; }
    }
  }
  function assertThreadTransition(): void {
    if (threadTransition?.error) throw threadTransition.error;
  }
  function finishThreadTransition(): void {
    assertThreadTransition();
    const messages = threadTransition?.takeIncoming() ?? [];
    threadTransition = null;
    for (const message of messages) replay(message);
  }
  async function drainResources(): Promise<void> {
    // 전환 gate 설치 뒤에는 새 scope load/collection을 받지 않는다.
    await Promise.allSettled([...resourceLoads.values(), ...collections]);
  }
  function wire(event: Omit<AppEvent, "seq" | "at">): ScopedAppEvent {
    return { ...event, ...selection(), connectionGeneration: connection.generation, seq: ++seq, at: new Date().toISOString() };
  }
  function loadResourceScope(root: string, threadId: string, epoch: number): Promise<ResourceScope> {
    const key   = JSON         .stringify([root, threadId, epoch]) ;
    let pending = resourceLoads.get      (key                    ) ;
    if (!pending) {
      const scopeKey  = JSON          .stringify([root, threadId]) ;
      let actualScope = resourceScopes.get      (scopeKey        ) ;
      if (!actualScope) {
        actualScope = ledger.scope(root, threadId);
        resourceScopes.set(scopeKey, actualScope);
        void actualScope.catch(() => resourceScopes.delete(scopeKey));
      }
      pending = actualScope.then(async (scope) => { await ledger.select(scope, epoch); return scope; });
      resourceLoads.set(key, pending);
      void pending.catch(() => { if (resourceLoads.get(key) === pending) resourceLoads.delete(key); });
    }
    return pending;
  }
  function collectResources(entry: ScopedAppEvent): void {
    if (replayedResourceEvents) replayedResourceEvents.push(entry);
    else collectResourceEvents([entry]);
  }
  function collectResourceEvents(entries: readonly ScopedAppEvent[]): void {
    const entry = entries[0]     ;
    const id    = activeThreadId ;
    if (!entry || !id || stopping || threadTransition || !isCurrent(entry)) return;
    const root = workspace;
    const chunks = entries.flatMap(event => {
      if (!isCurrent(event)) return [];
      const normalized = normalizeNativeResources(event, root, {
        documentIdentity: (path, cwd) => "document-sha256:" + createHash("sha256").update(resolve(root, cwd, path)).digest("hex"),
      });
      const flush = event.method === "turn/completed";
      return normalized.threadId === id && (normalized.observations.length || normalized.gaps.length || flush)
        ? [{ ...normalized, flush }] : [];
    });
    if (!chunks.length) return;
    const key        = JSON.stringify([root, id])                        ;
    const previous   = resourceCollections.get(key) ?? Promise.resolve() ;
    const scopeReady = loadResourceScope(root, id, entry.selectionEpoch) ;
    void scopeReady.catch(() => undefined);
    const pending = previous.then(async () => {
      const scope                          = await scopeReady ;
      let rows: ResourceObservationInput[] = []               ;
      const admit = async () => {
        if (rows.length === 1) await ledger.upsert(scope, rows[0]!);
        else if (rows.length) await ledger.upsertMany(scope, rows);
        rows = [];
      };
      for (const chunk of chunks) {
        if (chunk.gaps.length) {
          await admit();
          for (const gap of chunk.gaps) ledger.gap(scope, gap);
        }
        rows.push(...chunk.observations);
        if (chunk.flush) {
          await admit();
          await ledger.flush();
        }
      }
      await admit();
    }).catch((error: unknown) => {
      console.warn("리소스 수집 실패 · 채팅은 계속됩니다.", error);
      if (isCurrent(entry)) publish({ kind: "notification", method: "activity/resourcesUnavailable", params: { message: String(error) } });
    });
    resourceCollections.set(key, pending);
    collections.add(pending);
    void pending.finally(() => {
      collections.delete(pending);
      if (resourceCollections.get(key) === pending) resourceCollections.delete(key);
    });
  }
  async function currentResources(expected: SelectionRef): Promise<ResourceSnapshot | null> {
    assertSelection(expected);
    if (threadTransition) throw new Error("대화를 전환하고 있습니다. 리소스 조회를 다시 시도해 주세요.");
    const id = activeThreadId;
    if (!id) return null;
    const root  = workspace                                                  ;
    const scope = await loadResourceScope(root, id, expected.selectionEpoch) ;
    await resourceCollections.get(JSON.stringify([root, id]));
    assertSelection(expected);
    if (activeThreadId !== id) throw new Error("대화 선택이 변경됐습니다.");
    return { ...ledger.snapshot(scope), sessionId: options.id };
  }
  // 사용자가 중단한 턴에서 관측한 실행 항목과 일치하는 Native 터미널만 종료한다.
  async function stopInterruptedTerminals(client: SessionClient, threadId: string, turnId: string): Promise<void> {
    const itemIds = new Set<string>();
    for (const entry of eventLog) {
      if (entry.historical || (entry.method !== "item/started" && entry.method !== "item/completed")) continue;
      const params = optionalRecord(entry.params) ;
      const item   = optionalRecord(params?.item) ;
      if (params?.threadId === threadId && params.turnId === turnId && item?.type === "commandExecution" && typeof item.id === "string") {
        itemIds.add(item.id);
      }
    }
    if (itemIds.size === 0) return;

    const ownsConnection      = () => !stopping && connection.client === client ;
    const targets             = new Map<string, string>()         ;
    const visited             = new Set<string>()                 ;
    let cursor: string | null = null                              ;
    try {
      while (ownsConnection()) {
        const page = record(await client.request("thread/backgroundTerminals/list", { threadId, cursor, limit: 100 }));
        if (!ownsConnection() || !Array.isArray(page.data)) return;
        for (const value of page.data) {
          const terminal = optionalRecord(value);
          if (terminal && typeof terminal.itemId === "string" && itemIds.has(terminal.itemId) &&
            typeof terminal.processId === "string" && terminal.processId.length > 0) {
            targets.set(terminal.itemId, terminal.processId);
          }
        }
        if (targets.size === itemIds.size || typeof page.nextCursor !== "string" || !page.nextCursor || visited.has(page.nextCursor)) break;
        cursor = page.nextCursor;
        visited.add(cursor);
      }
    } catch {
      // 기능 미지원이나 연결 실패에는 명령 종료를 미확인으로 둔다.
      return;
    }

    for (const [itemId, processId] of targets) {
      if (!ownsConnection()) return;
      try {
        const response = record(await client.request("thread/backgroundTerminals/terminate", { threadId, processId }));
        if (ownsConnection() && response.terminated === true) {
          publish({ kind: "notification", method: "www/commandTerminationConfirmed", params: { threadId, turnId, itemId } });
        }
      } catch {
        // 다른 대상의 종료 확인을 막지 않는다.
      }
    }
  }

  function publish(event: Omit<AppEvent, "seq" | "at">): void {
    const threadId = eventThread(event.params);
    if (stopping || (event.method !== "diagnostics/timing" && threadId !== null && (threadTransition !== null || threadId !== activeThreadId))) return;
    const entry = wire(event.approvalToken ? { ...event, approvalToken: `${options.id}:${event.approvalToken}` } : event) ;
    const token = entry.approvalToken                                                                                     ;
    if (token) {
      if (entry.kind === "request" && entry.supported === true) pendingApprovalEvents.set(token, [entry]);
      if (entry.method === "approval/responding") pendingApprovalEvents.get(token)?.push(entry);
      if (entry.method === "approval/responded" || entry.method === "approval/uncertain") pendingApprovalEvents.delete(token);
    }
    observeSummary(entry);
    collectResources(entry);
    eventLog.push(entry);
    if (eventLog.length > MAX_LIVE_EVENTS) {
      const retained = eventLog.slice(-(MAX_LIVE_EVENTS - 1)).filter(value => value.method !== "conversation/restored");
      const prior = eventLog.find(value => value.method === "conversation/restored" && value.historical);
      const anchor = retained[0] ?? entry;
      const marker: ScopedAppEvent = prior
        ? { ...prior, params: { ...optionalRecord(prior.params), nextCursor: null, reload: true, complete: false } }
        : { ...anchor, seq: anchor.seq - 1, kind: "notification", method: "conversation/restored", params: { threadId: activeThreadId, complete: false, gaps: [], nextCursor: null, reload: true }, historical: true };
      eventLog.splice(0, eventLog.length, marker, ...retained.slice(-(MAX_LIVE_EVENTS - 1)));
    }
    options.onEvent(entry);
    if (options.reports.enabled) reports.observe(eventLog, entry, selection());
  }

  function developmentAvailable(): boolean {
    if (options.allowDevelopmentTools === false) return false;
    try { return realpathSync(workspace) === realpathSync(options.wwwRoot); } catch { return false; }
  }
  function publishPlanAmbiguity(turnId: string, reason?: "steer_uncertain"): void {
    publish({ kind: "notification", method: "www/planAmbiguous", params: { threadId: activeThreadId, turnId, source: "work_document", reason } });
  }
  const panel = createTurnPanel({
    publish: snapshot => publish({ kind: "notification", method: "www/workPanel", params: snapshot }),
    enabled: developmentAvailable,
    busy: () => turns.starting || turns.steering || activeTurnId !== null,
    switching: () => switchingConversation,
    thread: () => activeThreadId,
    workspace: () => workspace,
    selectionGuard() {
      const expected = selection();
      return () => isCurrent(expected);
    },
  });
  const { workPanel } = panel;

  function observeDevelopmentCall(client: SessionClient, requestId: RpcId, raw: unknown): void {
    const expected = selection();
    const params = optionalRecord(raw);
    const turnId = activeTurnId;
    const todoAtRequest = todoBinding;
    const stageAtRequest = developmentBinding;
    development.observe(params, {
      expected, connectionGeneration: connection.generation, turnId, threadId: activeThreadId, root: workspace,
      valid(todo) {
        const binding = todo ? todoAtRequest : stageAtRequest;
        return isCurrent(expected) && connection.client === client && (todo ? todoBinding : developmentBinding) === binding && binding?.client === client
          && binding.root === workspace && binding.threadId === activeThreadId && params?.threadId === activeThreadId
          && !!turnId && params?.turnId === turnId && activeTurnId === turnId && !endedTurns.has(`${activeThreadId}:${turnId}`);
      },
      respond: (success, message) => client.respond(requestId, { success, contentItems: [{ type: "inputText", text: message }] }),
    });
  }

  async function activeProject() {
    if (stopping) throw new Error("대화 탭을 닫고 있습니다.");
    const expected = selection();
    const id = projectId;
    const path = await projects.resolve(id);
    assertSelection(expected);
    if (workspace !== path) throw Error("프로젝트 폴더 연결이 변경됐습니다. 프로젝트를 다시 선택하세요.");
    return { workspace: path, projectId: id };
  }

  function connectionClosed(client: SessionClient, error: Error) {
    workPanel.clearRetry();
    nativeTiming.cancel("failed");
    developmentBinding = null;
    todoBinding = null;
    const interruptedThread = activeTurnId !== null ? activeThreadId : null;
    activeTurnId = null;
    turns.clearInterrupt();
    if (compactTurn) {
      const message = compactTurn.timedOut ? COMPACTION_TIMEOUT_MESSAGE : "연결이 종료되어 압축 결과를 확인할 수 없습니다.";
      finishCompaction({ state: compactTurn.itemFailed ? "failed" : compactTurn.timedOut ? "timed_out" : "unknown", message: compactTurn.itemMessage ?? message });
    }
    // 준비 중인 IPC의 finally만 잠금을 해제한다. closed에서 내리면 복구가 겹친다.
    lifecycle.closed(client, error.message, interruptedThread);
    if (activeThreadId && !threadTransition) {
      const id       = activeThreadId                                                                                                                                                                                        ;
      const expected = selection()                                                                                                                                                                                           ;
      const pending  = loadResourceScope(workspace, id, selectionEpoch).then(scope => { if (isCurrent(expected) && activeThreadId === id) ledger.gap(scope, "disconnect"); }).catch((error: unknown) => console.warn(error)) ;
      collections.add(pending);
      void pending.finally(() => collections.delete(pending));
    }
    publish({ kind: "transport", method: "transport/closed", params: { message: error.message } });
  }

  // 원본 RPC와 검증된 알림의 대응은 이 탭만 안다. Native가 보낸 동명 알림은 재생하지 않는다.
  const heldSubagentEvents = new WeakMap<SessionMessage, Omit<AppEvent, "seq" | "at">>();
  function replay(message: SessionMessage) {
    const observation = heldSubagentEvents.get(message);
    if (observation) {
      publish(observation);
      return;
    }
    const client = connection.client;
    if (client) receiveMessage(client, message);
  }

  function receiveMessage(client: SessionClient, message: SessionMessage) {
    if (holdSubagentMessage(client, message)) return;
    // 검증한 사건으로 main이 생산하는 알림이다. Native의 동명 알림을 받지 않는다.
    if (message.method === "www/developmentStage" || message.method === "www/planLinked" || message.method === "www/planAmbiguous" || message.method === "www/harnessObserved" || message.method === "www/subagentTurnOutcome" || message.method === "www/subagentObserved") return;
    if (message.method === "item/tool/call" && (typeof message.id === "string" || typeof message.id === "number")) {
      observeDevelopmentCall(client, message.id, message.params);
      return;
    }
    if (message.method === "www/workPanel" || message.method === "www/todoPublished") return;
    if (holdOrIgnoreThread(client, message)) return;
    const method = String(message.method) ;
    if (method === "account/rateLimits/updated" && message.id === undefined) {
      publishAccountLimits(client, message.params);
      return;
    }
    nativeTiming.observe(method, message.params);
    const params = optionalRecord(message.params)        ;
    const turn   = params && optionalRecord(params.turn) ;
    const completesActiveTurn = method === "turn/completed" && params?.threadId === activeThreadId
      && typeof turn?.id === "string" && turn.id === activeTurnId
      && ["completed", "interrupted", "failed"].includes(String(turn.status));
    const interruptedByUser = completesActiveTurn && turn?.status === "interrupted"
      && typeof turn.id === "string" && turn.id === turns.interruptingTurn && typeof params?.threadId === "string"
      ? { threadId: params.threadId, turnId: turn.id } : null;
    if (method === "turn/started" && params?.threadId === activeThreadId && turn && typeof turn.id === "string") {
      if (!beginTurn(client, turn.id)) return;
    }
    observeCompaction(method, params);
    if (method === "turn/completed" && turn && typeof turn.id === "string") completeTurn(client, params?.threadId, turn.id, turn.status);
    // 긴 턴에서 시작 사건이 잘려도 종료 사건만으로 총 시간을 계산할 수 있다.
    if (method === "turn/completed" && params) {
      const retained = currentMonitorContext()?.retainedTurn;
      const timing = retained && params.threadId === activeThreadId && retained.id === turn?.id ? retained : undefined;
      message = { ...message, params: { ...params, requestStartedMs: timing?.startedMs, requestEndedMs: performance.now(), emitted: performance.now(), emittedAt: Date.now() } };
    }
    deliverMessage(client, message, method, completesActiveTurn);
    if (interruptedByUser) void stopInterruptedTerminals(client, interruptedByUser.threadId, interruptedByUser.turnId);
    if (method === "serverRequest/resolved") lifecycle.resolved(client, message.params);
    if (method === "skills/changed") void loadSkills(client, true);
  }

  function holdSubagentMessage(client: SessionClient, message: SessionMessage): boolean {
    if (message.id === undefined && typeof message.method === "string") {
      const before  = lifecycle.subagents.count                                                   ;
      const outcome = lifecycle.subagents.observe(message.method, message.params, activeThreadId) ;
      if (lifecycle.subagents.count !== before) options.onChanged();
      if (outcome && outcome.threadId === activeThreadId) {
        const method = "item" in outcome ? "www/subagentObserved" : "www/subagentTurnOutcome";
        const event: Omit<AppEvent, "seq" | "at"> = { kind: "notification", method, params: outcome };
        if (threadTransition) {
          heldSubagentEvents.set(message, event);
          threadTransition.hold(client, outcome.threadId, message);
          return true;
        }
        publish(event);
      }
    }
    return false;
  }

  function holdOrIgnoreThread(client: SessionClient, message: SessionMessage): boolean {
    const threadId = eventThread(message.params);
    if (threadId === null) return false;
    if (!threadTransition) return threadId !== activeThreadId;
    threadTransition.hold(client, threadId, message);
    return true;
  }

  function beginTurn(client: SessionClient, turnId: string): boolean {
    if (uncertainSelection?.threadId === activeThreadId && uncertainSelection.epoch === selectionEpoch) return false;
    if (terminalSelection?.client === client && terminalSelection.epoch === selectionEpoch && terminalSelection.turns.has(turnId)) return false;
    activeTurnId = turnId;
    if (workPanel.snapshot?.threadId === activeThreadId) workPanel.apply(workPanel.snapshot);
    if (compactTurn && compactTurn.id === null) {
      compactTurn.id = turnId;
      compaction = { state: "running" };
      if (!compactTurn.timedOut) compactTurn.timeout.refresh();
    }
    return true;
  }

  function observeCompaction(method: string, params: Record<string, unknown> | null): void {
    const item = optionalRecord(params?.item);
    if ((method === "item/started" || method === "item/completed") && item?.type === "contextCompaction"
      && params?.threadId === activeThreadId && typeof params.turnId === "string" && compactTurn?.id === params.turnId) {
      if (typeof item.id === "string" && item.id) compactTurn.record.id = item.id;
      compactTurn.record.startedAt = compactionTimestamp(item.startedAtMs) ?? compactTurn.record.startedAt ?? (method === "item/started" ? new Date().toISOString() : null);
      if (method === "item/completed") compactTurn.record.completedAt = compactionTimestamp(item.completedAtMs) ?? compactTurn.record.completedAt;
    }
    if (method === "item/completed" && item?.type === "contextCompaction" && params?.threadId === activeThreadId
      && typeof params.turnId === "string" && compactTurn && compactTurn.id === params.turnId) {
      compactTurn.itemCompleted = true;
      if (item.success === false || item.error) {
        compactTurn.itemFailed = true;
        compactTurn.itemMessage ??= typeof item.error === "string" && item.error ? item.error.slice(0, 4_096) : "대화 압축 항목이 실패했습니다.";
      }
      if (!compactTurn.timedOut) compactTurn.timeout.refresh();
    }
  }

  function completeTurn(client: SessionClient, threadId: unknown, turnId: string, status: unknown): void {
    endedTurns.add(`${String(threadId)}:${turnId}`);
    if (threadId === activeThreadId && ["completed", "interrupted", "failed"].includes(String(status))) {
      if (terminalSelection?.client !== client || terminalSelection.epoch !== selectionEpoch) terminalSelection = { client, epoch: selectionEpoch, turns: new Set() };
      terminalSelection.turns.add(turnId);
    }
    if (threadId === activeThreadId && activeTurnId === turnId) activeTurnId = null;
    if (threadId === activeThreadId && turns.interruptingTurn === turnId) turns.clearInterrupt();
    if (threadId === activeThreadId && compactTurn?.id === turnId) {
      finishCompaction(status === "completed" && compactTurn.itemCompleted && !compactTurn.itemFailed
        ? { state: "completed" }
        : { state: "failed", message: compactTurn.itemMessage ?? "대화 압축을 완료했다는 확인을 받지 못했습니다." });
    }
  }

  function deliverMessage(client: SessionClient, message: SessionMessage, method: string, completesActiveTurn: boolean): void {
    const id = message.id;
    if (typeof id === "string" || typeof id === "number") {
      const supported = SUPPORTED.has(method)                                               ;
      const token     = supported ? lifecycle.approval(client, id, optionalRecord(message.params)?.threadId) : null ;
      publish({ kind: "request", method, params: message.params, requestId: id, ...(token === null ? {} : { approvalToken: token }), supported: token !== null });
    } else publish({
      kind   : "notification"                                                                              ,
      method                                                                                               ,
      params : method === "account/rateLimits/updated" ? rateLimitPayload(message.params) : message.params ,
      ...(completesActiveTurn ? { completedActiveTurn: true as const } : {}),
    });
  }

  function assertConversationIdle(): void {
    if (switchingConversation) throw new Error("대화를 전환하고 있습니다. 잠시 기다려 주세요.");
    if (compactTurn) throw new Error("대화 압축이 끝난 뒤 다시 시도해 주세요.");
    if (goalPending) throw new Error("대화 목표 요청이 끝난 뒤 다시 시도해 주세요.");
    if (turns.starting || turns.steering || activeTurnId !== null || lifecycle.approvalCount > 0) throw new Error("실행 또는 승인 요청이 끝난 뒤 대화를 전환할 수 있습니다.");
  }

  function emptyConversationHistory(): ConversationEvent {
    return { kind: "notification", method: "conversation/restored", params: { threadId: null, complete: true }, historical: true };
  }

  function replaceConversationEvents(records: readonly ConversationEvent[]): ScopedAppEvent[] {
    eventLog.splice(0);
    for (const value of records) {
      const entry = wire(value);
      rememberMonitorContext(entry);
      collectResources(entry);
      eventLog.push(entry);
    }
    const limits = retainedLimits();
    if (limits) eventLog.push(wire(limits));
    return [...eventLog];
  }

  function workspaceSnapshot(): WorkspaceSelection {
    const current = metadata?.path === workspace ? metadata : null;
    return { ...selection(), name: basename(workspace), path: workspace, branch: current?.branch ?? null, changes: current?.changes ?? 0, hasRpaProfile: current?.hasRpaProfile ?? false, isWww: workspace === options.wwwRoot, wwwWorkspaceKey };
  }

  async function refreshWorkspace(followSelection = false): Promise<WorkspaceSelection> {
    const expected = selection();
    const path = workspace;
    const info = await readProjectMetadata(path);
    // 단순 조회 중 선택이 바뀌면 새 탭 상태만 읽는다. 전환 응답은 원래 선택에 귀속된다.
    if (followSelection && !stopping && !isCurrent(expected)) return workspaceSnapshot();
    assertSelection(expected);
    metadata = info;
    return workspaceSnapshot();
  }
  function record(value: unknown): Record<string, unknown> { if (!value || typeof value !== "object") throw new Error("Invalid app-server response"); return value as Record<string, unknown>; }
  function requiredString(value: unknown, name: string): string { if (typeof value !== "string" || !value) throw new Error(`Invalid ${name}`); return value; }
  function validId(value: unknown): asserts value is RpcId { if (typeof value !== "string" && typeof value !== "number") throw new Error("Invalid request ID"); }

  function optionalRecord(value: unknown): Record<string, unknown> | null {
    return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : null;
  }

  async function refreshActivityInventory(): Promise<void> {
    const expected = selection();
    try {
      const client = await connect();
      assertSelection(expected);
      await Promise.all([loadSkills(client), loadHooks(client)]);
    } catch (error: unknown) {
      if (!isCurrent(expected)) return;
      publish({ kind: "transport", method: "transport/error", params: { message: `Native 연결·활동 조회 실패: ${String(error)}` } });
      inventory.unavailable(workspace);
    }
  }

  function assertSubagentWorkIdle(message: string): void {
    if (connection.client && lifecycle.subagents.count > 0) throw new Error(message);
  }

  // 준비·예약 검사가 끝난 뒤에만 호출한다. 선택 세대와 대화 상태는 한 번에 바꾼다.
  function commitConversation(restored: { threadId: string; events: readonly ConversationEvent[] } | null): void {
    if (!restored) {
      options.ownership.release(options.id);
      lifecycle.reset();
    }
    nativeTiming.cancel();
    sideRequest?.abort();
    sideRequest = null;
    selectionEpoch++;
    pendingApprovalEvents.clear();
    workPanel.reset();
    const prompt = optionalRecord(restored?.events.find(event => event.method === "turn/userPrompt")?.params);
    title = !restored ? "새 대화" : typeof prompt?.text === "string" ? prompt.text.slice(0, 40) : "저장 대화";
    failureEvent = undefined;
    activeThreadId = restored?.threadId ?? null;
    activeTurnId = null;
    uncertainSelection = null;
    developmentBinding = null;
    todoBinding = null;
    hasConversationHistory = restored?.events.some(event => event.method === "turn/completed") ?? false;
    compaction = { state: "idle" };
    threadStarted = restored !== null;
  }

  const workspaceSwitchBlocked = "하위 작업이 진행 중입니다. 작업이 끝난 뒤 폴더를 바꾸거나 다른 탭에서 열어 주세요.";
  async function switchWorkspace(expected: SelectionRef, id: string, selectedPath?: string) {
    assertSelection(expected);
    assertConversationIdle();
    assertSubagentWorkIdle(workspaceSwitchBlocked);
    switchingConversation = true;
    const transition = beginThreadTransition("clear");
    try {
      const actual = selectedPath === undefined ? await projects.resolve(id) : await projects.connect(id, selectedPath);
      assertSelection(expected);
      await drainResources();
      assertSelection(expected);
      const flushed = await ledger.flush();
      assertSelection(expected);
      if (!flushed.clean) console.warn("프로젝트 전환: 열린 리소스 일부의 저장 미확정 · 원장 상태를 보전합니다.");
      if (await projects.resolve(id) !== actual || realpathSync(actual) !== actual) throw new Error("프로젝트 실제 경로가 변경됐습니다.");
      assertSelection(expected);
      drainPreviousThread(transition);
      assertThreadTransition();
      if (turns.starting || activeTurnId !== null || lifecycle.approvalCount > 0) throw new Error("새 실행 또는 승인 요청이 생겨 프로젝트 전환을 취소했습니다.");
      assertSubagentWorkIdle(workspaceSwitchBlocked);
      // 위 검사부터 선택 확정까지 await 없는 커밋.
      connection.reset();
      workspace = actual;
      commitConversation(null);
      compactionHistories.clear();
      // 탭의 번호가 이어져도 이전 프로젝트의 사건은 새 대화에서 누락된 이력이 아니다.
      replaceConversationEvents(seq > 0 ? [emptyConversationHistory()] : []);
      endedTurns.clear();
      inventory.clear();
      projectId = id;
      reports.useWorkspace(actual);
      const result = { workspace: await refreshWorkspace(), threadId: null, events: [...eventLog], resources: null, resourceStorageWarnings: flushed.failedScopes };
      return result;
    } finally { drainPreviousThread(transition); threadTransition = null; if (isCurrent(expected) || selectionEpoch === expected.selectionEpoch + 1) switchingConversation = false; }
  }

  panel.register(handle, assertSelection);
  let linkingWork = false;
  handle("dashboard:link", async (_event, expected, thread, work) => {
    assertSelection(expected);
    const threadId = requiredString(thread, "threadId");
    const workId = requiredString(work, "workId");
    const client = connection.client;
    function assertCurrent() {
      assertSelection(expected);
      assertConversationIdle();
      if (!client || client !== connection.client || !developmentAvailable() || projectId !== "www" || !threadStarted
        || activeThreadId !== threadId || turns.pendingPlanSteer || turns.interruptingTurn || uncertainSelection) {
        throw new Error("현재 WWW 대화에서만 작업을 연결할 수 있습니다.");
      }
    }
    assertCurrent();
    await activeProject();
    assertCurrent();
    if (linkingWork) throw new Error("이미 작업 연결을 확인하고 있습니다.");
    linkingWork = true;
    try {
      await panel.link(threadId, workId, assertCurrent, async message => {
        if (!await options.confirmWorkAction?.(message)) throw new Error("작업 연결을 취소했습니다.");
        await activeProject();
      });
    } finally { linkingWork = false; }
  });
  registerWorkRetry(handle, assertSelection, () => {
    assertConversationIdle();
    return {
      root: workspace, threadId: activeThreadId, binding: workPanel.snapshot, bindingEpoch: workPanel.bindingEpoch,
      client: connection.client, activeProject, beginRetry: workPanel.beginRetry,
      enabled: !stopping && developmentAvailable() && !!connection.client && !switchingConversation
        && threadStarted && !turns.pendingPlanSteer && !turns.interruptingTurn && !uncertainSelection,
    };
  }, options.confirmWorkAction);
  handle("dashboard:decision", async (_event, expected, input) => {
    assertSelection(expected);
    const command = decisionCommand(input);
    const epoch = workPanel.bindingEpoch;
    const client = connection.client;
    function assertCurrent() {
      assertSelection(expected);
      assertConversationIdle();
      const binding = workPanel.snapshot;
      if (!client || client !== connection.client || !developmentAvailable() || projectId !== "www" || projectId !== command.projectKey
        || !threadStarted || turns.pendingPlanSteer || turns.interruptingTurn || uncertainSelection
        || activeThreadId !== command.threadId || epoch !== workPanel.bindingEpoch || binding?.state !== "available"
        || binding.verificationPending || binding.threadId !== activeThreadId || binding.workId !== command.workId) {
        throw new Error("현재 WWW 대화에 연결된 작업의 결정만 변경할 수 있습니다.");
      }
    }
    assertCurrent();
    const project = await activeProject();
    assertCurrent();
    return changeWorkDecision({ key: command.projectKey, name: "WWW", path: project.workspace, kind: "www" },
      command, { assertCurrent, async confirm(message) {
        if (!await options.confirmWorkAction?.(message)) return false;
        await activeProject();
        return true;
      } });
  });
  const { reports, readProjectMetadata } = registerSessionProjects(handle, options, {
    workspace: () => workspace, assertSelection, assertConversationIdle, switchWorkspace, publish, isCurrent,
  });
  const development = registerDevelopment(handle, {
    policyRoot: options.dist, workspace: () => workspace, activeProject,
    publish, pendingPlanSteer: () => turns.pendingPlanSteer,
  });
  handle("link:open", async (_event, value: unknown) => {
    if (typeof value !== "string" || value.length > 8192) throw new Error("외부 링크가 올바르지 않습니다.");
    const url = new URL(value);
    if (url.protocol !== "https:" && url.protocol !== "http:") throw new Error("웹 링크만 열 수 있습니다.");
    await options.openExternal(url.href);
  });
  handle("conversations:older", async (_event, expected: unknown, value: unknown, cursor: unknown) => {
    assertSelection(expected);
    const thread = requiredString(value, "thread ID");
    if (activeThreadId !== thread || switchingConversation || !connection.client) throw new Error("선택된 대화에서만 이전 이력을 읽을 수 있습니다.");
    const client = connection.client;
    const page = await createConversationService(client, workspace).older(thread, cursor === null ? null : requiredString(cursor, "cursor"));
    assertSelection(expected);
    if (activeThreadId !== thread || connection.client !== client || switchingConversation) throw new Error("이력 조회 중 대화 연결이 바뀌었습니다.");
    const at = new Date().toISOString();
    return {
      nextCursor: page.nextCursor,
      events: page.events.map((event, index) => ({ ...event, ...selection(), connectionGeneration: connection.generation, seq: index - page.events.length, at })),
    };
  });
  handle("conversations:list", async (_event, expected: unknown, cursor: unknown) => {
    assertSelection(expected);
    const root   = workspace       ;
    const client = await connect() ;
    assertSelection(expected);
    const result = await createConversationService(client, root).list(cursor);
    assertSelection(expected);
    return result;
  });
  handle("conversations:open", async (_event, expected: unknown, value: unknown) => {
    assertSelection(expected);
    assertConversationIdle();
    const reservation = options.ownership.reserve(options.id, selection().workspaceKey, requiredString(value, "thread ID"));
    switchingConversation = true;
    const transition = beginThreadTransition("open", requiredString(value, "thread ID"));
    try {
      await drainResources();
      assertSelection(expected);
      const client = await connect();
      assertSelection(expected);
      const root = workspace;
      transition.bind(client);
      const restored = await lifecycle.open(client, root, value, () => isCurrent(expected) && connection.client === client && workspace === root);
      assertSelection(expected);
      if (connection.client !== client) throw new Error("Native 연결이 종료됐습니다.");
      drainPreviousThread(transition);
      assertSelection(expected);
      if (connection.client !== client) throw new Error("Native 연결이 종료됐습니다.");
      assertThreadTransition();
      if (turns.starting || turns.steering || activeTurnId !== null || lifecycle.approvalCount > 0 || turns.interruptingTurn !== null) throw new Error("새 실행 또는 승인 요청이 생겨 대화 전환을 취소했습니다.");
      reservation.commit();
      commitConversation(restored);
      const restoredStageEligible = developmentAvailable();
      developmentBinding = null ;
      // Native가 대화에 저장한 동적 도구는 재개 뒤 새 활성 턴에서만 호출로 확인한다.
      todoBinding = { client, root, threadId: restored.threadId };
      const acceptedSelection = selection()                      ;
      const messages          = threadTransition?.takeIncoming() ?? [] ;
      threadTransition = null;
      const covered = lifecycle.prepareReplay(restored.threadId, restored.events);
      rememberRestoredTerminals(client, restored.threadId, restored.events);
      replaceConversationEvents([
        { kind: "transport", method: "transport/status", params: { state: "connected", connectionGeneration: connection.generation }, historical: true },
        { kind: "notification", method: "thread/configured", params: { threadId: restored.threadId, model: restored.model, modelProvider: restored.provider, approvalPolicy: restored.approvalPolicy, sandbox: restored.sandbox, isNew: false, developmentStage: restoredStageEligible ? "resume_unconfirmed" : "other_workspace" }, historical: true },
        ...restored.events
      ]);
      for (const message of messages) if (!covered(message)) replay(message);
      restored.accept(() => isCurrent(acceptedSelection) && connection.client === client && workspace === root && activeThreadId === restored.threadId);
      if (restoredStageEligible) developmentBinding = { client, root, threadId: restored.threadId };
      if (restoredStageEligible) {
        await panel.restore(root, restored.threadId, () => isCurrent(acceptedSelection) && activeThreadId === restored.threadId);
      }
      void loadSkills(client);
      void loadHooks(client, restored.threadId);
      const resources = await currentResources(selection()).catch((error: unknown) => {
        publish({ kind: "notification", method: "activity/resourcesUnavailable", params: { threadId: restored.threadId, message: String(error) } });
        return null;
      });
      return { workspace: await refreshWorkspace(), threadId: restored.threadId, events: [...eventLog], resources };
    } finally { drainPreviousThread(transition); threadTransition = null; reservation.rollback(); switchingConversation = false; }
  });
  handle("conversations:new", async (_event, expected: unknown) => {
    assertSelection(expected);
    assertConversationIdle();
    switchingConversation = true;
    const transition = beginThreadTransition("clear");
    try {
      await drainResources();
      assertSelection(expected);
      drainPreviousThread(transition);
      assertThreadTransition();
      if (turns.starting || activeTurnId !== null || lifecycle.approvalCount > 0) throw new Error("새 실행 또는 승인 요청이 생겨 대화 해제를 취소했습니다.");
      commitConversation(null);
      threadTransition = null;
      replaceConversationEvents([
        emptyConversationHistory(),
        { kind: "transport", method: "transport/status", params: { state: connection.client ? "connected" : "closed", connectionGeneration: connection.generation }, historical: true }
      ]);
      return { workspace: await refreshWorkspace(), threadId: null, events: [...eventLog], resources: null };
    } finally { drainPreviousThread(transition); threadTransition = null; switchingConversation = false; }
  });
  handle("workspace:get", () => refreshWorkspace(true));
  handle("activity:refresh", (_event, expected: unknown) => { assertSelection(expected); return refreshActivityInventory(); });
  handle("activity:resources", (_event, expected: unknown) => { assertSelection(expected); return currentResources(expected); });
  handle("thread:start", async (_event, expected: unknown) => {
    assertSelection(expected);
    assertConversationIdle();
    if (activeThreadId !== null) throw new Error("새 스레드를 시작하기 전에 새 대화를 선택해 주세요.");
    const trace = nativeTiming.begin(null, () => isCurrent(expected));
    switchingConversation = true;
    beginThreadTransition("start");
    try {
      const client   = await connect(trace)                                                             ;
      assertSelection(expected);
      trace.mark("thread/start", "started");
      const stageAvailable    = developmentAvailable()                                                                                         ;
      const result            = record              (await createConversationService(client, workspace).start(stageAvailable)) ;
      const responseElapsedMs = trace.elapsed       ()                                                                                         ;
      const threadId          = requiredString      (record(result.thread).id, "thread ID"                                                   ) ;
      assertSelection(expected);
      if (connection.client !== client) throw new Error("Native 연결이 종료됐습니다.");
      assertThreadTransition();
      trace.setThread(threadId);
      const reservation = options.ownership.reserve(options.id, selection().workspaceKey, threadId);
      reservation.commit();
      lifecycle.markReady(client, workspace, threadId);
      threadStarted      = true                                                          ;
      activeThreadId     = threadId                                                      ;
      developmentBinding = stageAvailable ? { client, root: workspace, threadId } : null ;
      todoBinding = { client, root: workspace, threadId };
      development.startTurn();
      finishThreadTransition();
      void currentResources(expected).catch((error: unknown) => {
        console.warn(error);
        if (isCurrent(expected)) publish({ kind: "notification", method: "activity/resourcesUnavailable", params: { threadId, message: String(error) } });
      });
      publish({ kind: "notification", method: "thread/configured", params: { threadId, model: typeof result.model === "string" ? result.model : null, modelProvider: typeof result.modelProvider === "string" ? result.modelProvider : null, approvalPolicy: typeof result.approvalPolicy === "string" ? result.approvalPolicy : null, sandbox: result.sandbox && typeof result.sandbox === "object" && "type" in result.sandbox && typeof result.sandbox.type === "string" ? result.sandbox.type : null, isNew: true, developmentStage: stageAvailable ? "available" : "other_workspace" } });
      trace.mark("thread/start", "completed", responseElapsedMs);
      void loadHooks(client, threadId);
      return { threadId };
    } catch (error) { trace.cancel("failed"); throw error; }
    finally { threadTransition = null; switchingConversation = false; }
  });
  handle("models:list", async (_event, expected: unknown) => {
    assertSelection(expected);
    assertConversationIdle();
    const client              = await connect()                                                      ;
    return listModels(client, () => assertSelection(expected));
  });

  function goalResult(operation: string, threadId: string, response: Record<string, unknown>): NativeGoalResult {
    if (operation === "clear" && typeof response.cleared === "boolean") return { cleared: response.cleared };
    if (operation === "get" && response.goal === null) return { goal: null };
    const goal = optionalRecord(response.goal);
    if (operation === "clear" || !goal || goal.threadId !== threadId || typeof goal.objective !== "string") {
      throw new Error("Native 대화 목표 응답을 확인할 수 없습니다.");
    }
    const statuses: readonly NativeGoalStatus[] = ["active", "paused", "blocked", "usageLimited", "budgetLimited", "complete"] ;
    const resultStatus                          = statuses.find(value => value === goal.status)                                ;
    if (!resultStatus) throw new Error("Native 대화 목표 응답을 확인할 수 없습니다.");
    return { goal: { objective: goal.objective, status: resultStatus } };
  }

  handle("thread:goal", async (_event, expected: unknown, threadId: unknown, raw: unknown): Promise<NativeGoalResult> => {
    assertSelection(expected);
    assertConversationIdle();
    if (typeof threadId !== "string" || threadId !== activeThreadId) throw new Error("현재 선택한 대화의 목표만 처리할 수 있습니다.");
    const action    = optionalRecord(raw) ;
    const operation = action?.operation   ;
    if (operation !== "get" && operation !== "set" && operation !== "pause" && operation !== "resume" && operation !== "clear") {
      throw new Error("지원하지 않는 목표 명령입니다.");
    }
    const objective = typeof action?.objective === "string" ? action.objective.trim() : "";
    if (operation === "set" && (!objective || objective.length > 100_000)) throw new Error("목표를 100,000자 이내로 입력해 주세요.");

    goalPending = true;
    options.onChanged();
    try {
      const client = await connect();
      assertSelection(expected);
      if (connection.client !== client || threadId !== activeThreadId) throw new Error("현재 Native 대화 연결이 변경됐습니다.");
      if (activeTurnId !== null || lifecycle.approvalCount > 0) throw new Error("실행 또는 승인 요청이 끝난 뒤 다시 시도해 주세요.");
      const mutation = { threadId, origin: "user" };
      const response = record(await (operation === "get" ? client.request("thread/goal/get", { threadId })
        : operation === "clear" ? client.request("thread/goal/clear", mutation)
        : client.request("thread/goal/set", operation === "set" ? { ...mutation, objective, status: "active" }
          : { ...mutation, status: operation === "pause" ? "paused" : "active" })));
      assertSelection(expected);
      if (connection.client !== client || threadId !== activeThreadId) throw new Error("현재 Native 대화 연결이 변경됐습니다.");

      return goalResult(operation, threadId, response);
    } catch (error) {
      let rpcCode: unknown;
      if (error instanceof Error) {
        try { rpcCode = optionalRecord(JSON.parse(error.message))?.code; } catch { /* 로컬 오류에는 RPC 코드가 없다. */ }
      }
      if (rpcCode === -32601) throw new Error("현재 Native 호스트가 대화 목표를 지원하지 않습니다.");
      throw error;
    } finally {
      goalPending = false;
      options.onChanged();
    }
  });

  handle("thread:compact", async (_event, expected: unknown, threadId: unknown) => {
    assertSelection(expected);
    assertConversationIdle();
    const thread = requiredString(threadId, "thread ID");
    if (thread !== activeThreadId || !hasConversationHistory) throw new Error("압축할 이력이 있는 대화를 먼저 열어 주세요.");
    const client = connection.client          ;
    if (!client || !lifecycle.isReady(client, workspace, thread)) throw new Error("Native 연결을 확인할 수 없습니다. 대화를 다시 열어 주세요.");
    const observedAt = new Date().toISOString();
    const record: NativeCompactionRecord = {
      id                  : `manual:${randomUUID()}`,
      threadId            : thread,
      observedAt,
      startedAt           : null,
      completedAt         : null,
      cause               : "manual",
      outcome             : "unknown",
      beforeContextTokens : null,
      afterContextTokens  : null,
    };
    const history = compactionHistories.get(thread) ?? [];
    history.push(record);
    compactionHistories.set(thread, history);
    const pending: CompactTurn = { id: null, itemCompleted: false, itemFailed: false, itemMessage: null, timedOut: false, record, timeout: setTimeout(() => {
      if (compactTurn !== pending || connection.client !== client) return;
      pending.timedOut = true;
      // 종료가 확인될 때까지 같은 대화의 새 요청을 막는다.
      connection.terminate(client);
    }, options.compactionTimeoutMs ?? 120_000) };
    compactTurn = pending;
    compaction = { state: "pending" };
    options.onChanged();
    try {
      await client.request("thread/compact/start", { threadId: thread });
      assertSelection(expected);
      if (connection.client !== client) throw new Error("연결이 종료되어 압축 결과를 확인할 수 없습니다.");
      if (compactTurn === pending && !pending.timedOut) pending.timeout.refresh();
    } catch (error) {
      if (pending.timedOut) throw new Error(COMPACTION_TIMEOUT_MESSAGE);
      if (compactTurn === pending) {
        finishCompaction({ state: "failed", message: error instanceof Error ? error.message : String(error) });
        options.onChanged();
      }
      throw error;
    }
  });

  handle("thread:side-question", async (_event, expected: unknown, threadId: unknown, question: unknown, rawContext: unknown) => {
    assertSelection(expected);
    if (switchingConversation || typeof threadId !== "string" || threadId !== activeThreadId) throw new Error("사이드 질문을 할 현재 대화를 선택해 주세요.");
    if (sideRequest) throw new Error("현재 탭의 사이드 질문이 진행 중입니다.");
    if (typeof question !== "string" || !question.trim() || question.length > 4_000) throw new Error("사이드 질문은 4,000자 이내로 입력해 주세요.");
    if (!Array.isArray(rawContext) || rawContext.length > 8) throw new Error("사이드 질문의 대화 참고 범위를 확인할 수 없습니다.");
    const context: SideQuestionContext[] = [];
    for (const value of rawContext) {
      const item = optionalRecord(value);
      if ((item?.role !== "user" && item?.role !== "assistant") || typeof item.text !== "string" || item.text.length > 2_000) {
        throw new Error("사이드 질문의 대화 참고 범위를 확인할 수 없습니다.");
      }
      context.push({ role: item.role, text: item.text });
    }
    const request = new AbortController();
    sideRequest = request;
    try {
      const answer = await runNativeSideQuestion(question.trim(), context, request.signal);
      assertSelection(expected);
      if (activeThreadId !== threadId) throw new Error("사이드 질문을 한 대화가 변경됐습니다.");
      return answer;
    } finally {
      if (sideRequest === request) sideRequest = null;
    }
  });

  async function startTurn(expected: SelectionRef, input: StartInput, requestStartedMs: RequestStart) {
    const { threadId: validThreadId, prompt } = input;
    const clientRequestId = randomUUID          ()                                         ;
    const trace           = nativeTiming.forTurn(validThreadId, () => isCurrent(expected)) ;
    compaction = { state: "idle" };
    endedTurns.clear();
    const ids = panel.requestedIds(prompt);
    development.startTurn(ids);
    let startedClient       : SessionClient | null    = null  ;
    let reconnectTransition : ThreadTransition | null = null  ;
    let promptPublished                               = false ;
    try {
      const root          = workspace                                                                                           ;
      const panelSnapshot = await panel.select(validThreadId, ids, true);
      const panelContext = panel.startContext(validThreadId, panelSnapshot);
      assertSelection(expected);
      const result = record(await lifecycle.start({
        connect : async () => {
          beginThreadTransition("reconnect", validThreadId);
          reconnectTransition = threadTransition;
          const client = await connect(trace);
          startedClient = client;
          return client;
        },
        valid   : (client) => isCurrent(expected) && connection.client === client && workspace === root && activeThreadId === validThreadId ,
        cwd: root,
        request: { ...input, image: input.image.length ? input.image : undefined, workContext: panelContext },
        requestBoundary : (method, status) => {
          if (method === "thread/read" || method === "thread/resume" || method === "thread/turns/list" || method === "turn/start") trace.mark(method, status);
        },
        restored        : (restored) => {
          assertThreadTransition();
          const messages = threadTransition?.takeIncoming() ?? [];
          threadTransition = null;
          const covered = lifecycle.prepareReplay(startedClient ? restored.threadId : null, restored.events);
          if (startedClient) rememberRestoredTerminals(startedClient, restored.threadId, restored.events);
          const restoredStageEligible = startedClient !== null && developmentAvailable();
          developmentBinding = null;
          todoBinding = startedClient === null ? null : { client: startedClient, root, threadId: restored.threadId };
          const events = replaceConversationEvents([
            { kind: "transport", method: "transport/status", params: { state: "connected", connectionGeneration: connection.generation }, historical: true },
            { kind: "notification", method: "thread/configured", params: { threadId: restored.threadId, model: restored.model, modelProvider: restored.provider, approvalPolicy: restored.approvalPolicy, sandbox: restored.sandbox, isNew: false, developmentStage: restoredStageEligible ? "resume_unconfirmed" : "other_workspace" }, historical: true },
            ...restored.events
          ]);
          // renderer는 이 snapshot을 교체 적용해야 한다. 과거 userPrompt를 append하면 중복된다.
          publish({ kind: "notification", method: "conversation/reconnected", params: { threadId: restored.threadId, events } });
          if (workPanel.snapshot?.threadId === restored.threadId) workPanel.publish(workPanel.snapshot);
          for (const message of messages) if (!covered(message)) replay(message);
          if (restoredStageEligible && startedClient) developmentBinding = { client: startedClient, root, threadId: restored.threadId };
          // turn:start 전에 확정한 snapshot만 Native 입력에 사용한다. 재연결 비동기 읽기는 이를 바꾸지 않는다.
          if (startedClient) { void loadSkills(startedClient); void loadHooks(startedClient, restored.threadId); }
        },
        beforeStart     : () => {
          if (threadTransition === reconnectTransition) finishThreadTransition();
          assertSelection(expected);
          if (activeTurnId !== null || lifecycle.approvalCount > 0 || turns.interruptingTurn !== null) throw new Error("복원 중 도착한 실행 또는 승인 요청이 끝난 뒤 새 요청을 보내 주세요.");
          trace.arm();
          promptPublished = true;
          publish({ kind: "notification", method: "turn/userPrompt", params: { clientRequestId, threadId: validThreadId, text: prompt } });
        }
      }));
      assertSelection(expected);
      if (connection.client !== startedClient) throw new Error("Native 연결이 종료됐습니다.");
      const turnId = requiredString(record(result.turn).id, "turn ID"                                                          ) ;
      trace.bindTurn(turnId);
      trace.mark("request", "completed");
      const alreadyEnded = endedTurns.has(`${validThreadId}:${turnId}`);
      if (!alreadyEnded) activeTurnId = turnId;
      hasConversationHistory = true;
      publish({ kind: "notification", method: "turn/startAccepted", params: { clientRequestId, threadId: validThreadId, turnId, requestStartedMs, emitted: performance.now(), emittedAt: Date.now() } });
      return { turnId };
    } catch (error) {
      trace.cancel("failed");
      assertSelection(expected);
      if (promptPublished && connection.client === startedClient) publish({ kind: "notification", method: "turn/startFailed", params: { clientRequestId, threadId: validThreadId, message: String(error) } });
      throw error;
    } finally {
      if (reconnectTransition && threadTransition === reconnectTransition) {
        threadTransition = null;
        invalidateLostEvents(reconnectTransition, validThreadId);
      }
    }
  }

  const turns = registerTurnControl(handle, {
    createEngine: lifecycle.createEngine, connect, publish, startTurn, assertConversationIdle, isCurrent, panel, development, publishPlanAmbiguity,
    cancelTiming: () => nativeTiming.cancel(),
    selection(value) { assertSelection(value); return value; },
    current: () => ({
      workspace, activeThreadId, activeTurnId, client: connection.client,
      busy: switchingConversation || Boolean(compactTurn), approvals: lifecycle.approvalCount,
    }),
  });
  handle("approval:respond", async (_event, expected: unknown, requestId: unknown, decision: unknown, approvalToken: unknown) => {
    assertSelection(expected);
    validId(requestId);
    if (typeof decision !== "string" || !DECISIONS.has(decision)) throw new Error("Unsupported approval decision");
    const scopedToken = requiredString(approvalToken, "approval token") ;
    const prefix      = `${options.id}:`                                ;
    if (!scopedToken.startsWith(prefix)) throw new Error("다른 대화 탭의 승인 요청입니다.");
    const token  = scopedToken.slice(prefix.length) ;
    const client = connection.client                              ;
    await lifecycle.respond(client, requestId, decision, token, () => isCurrent(expected) && connection.client === client);
  });
  handle("events:get", (_event, expected: unknown) => { assertSelection(expected); return [...eventLog]; });

  return {
    id: options.id,
    summary,
    workspaceInfo: workspaceSnapshot,
    cloneContext: activeProject,
    assertSelection(value: unknown): void { assertSelection(value); },
    readReport: reports.read,
    assertClosable() {
      if (stopping) throw new Error("대화 탭을 닫고 있습니다.");
      assertSubagentWorkIdle(ACTIVE_SUBAGENT_CLOSE_REASON);
      if (goalPending || turns.starting || turns.steering || activeTurnId !== null || switchingConversation || compactTurn || lifecycle.approvalCount > 0) throw new Error("실행 또는 승인 요청이 남아 있습니다. 중단하고 승인 요청을 처리한 뒤 탭을 닫아 주세요.");
    },
    invoke,
    acceptResourceSnapshot(snapshot: ResourceSnapshot): void {
      if (!stopping && snapshot.processEpoch === processEpoch && snapshot.selectionEpoch === selectionEpoch && snapshot.scope.workspaceKey === selection().workspaceKey && snapshot.scope.threadId === activeThreadId) options.onResources({ ...snapshot, sessionId: options.id });
    },
    reportState(root: string, job: NativeReportJob): void {
      reports.reportState(root, job, activeThreadId);
    },
    stop(): Promise<void> {
      if (stopPromise) return stopPromise;
      stopping = true;
      workPanel.reset();
      sideRequest?.abort();
      if (compactTurn) clearTimeout(compactTurn.timeout);
      nativeTiming.cancel();
      stopPromise = connection.stop().then(() => Promise.allSettled([...collections])).then(() => undefined);
      return stopPromise;
    }
  };
}
