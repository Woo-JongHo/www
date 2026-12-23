/**
 * Native 연결·선택·실행·승인 상태를 대화 탭마다 소유한다.
 * @architecture arch.native.lifecycle
 * @implements RESP-NATIVE-LIFECYCLE
 */
import { spawn, execFileSync, type ChildProcessWithoutNullStreams } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { existsSync, realpathSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import { JsonRpcClient, RpcClosedError, RpcResponseError, type RpcMessage } from "./rpc";
import { createConversationService, type ConversationEvent } from "./conversations";
import { createDevelopmentService } from "./development";
import { createReportService } from "./reports-service";
import type { createNativeReportHarness } from "./native-reports";
import { NativeCompletionCollector } from "./native-report-input";
import { nativeCodexEnvironment, resolveNativeCodex } from "./native-command";
import { runNativeSideQuestion } from "./native-side-question";
import { nativeThreadStartParams, nativeTurnSteerParams, parseNativeTodo, validateChatImages, NATIVE_TODO_TOOL, WWW_HARNESS_TOOL, WWW_PLAN_TOOL, WWW_STAGE_TOOL } from "./native-chat";
import { parseWwwDevelopmentStage, parseWwwHarnessAttempt, parseWwwPlanLink, requestedWwwPlanWorkIds } from "./www-activity";
import { createNativeLifecycle, createNativeSubagentActivity, createRestoredMessageFilter } from "./native-lifecycle";
import { createNativeTiming } from "./native-timing";
import { parseHooksListResponse, parseSkillsListResponse } from "./activity-sidebar";
import type { ActivityLedger } from "./activity-ledger";
import type { createCatalogProjects } from "./project-catalog";
import { readDashboard, readDashboardPlan, readDashboardWork, readWorkVerificationArtifact } from "./dashboard";
import { nativeWorkPanelContext, workPanelDetail, type WorkPanelSnapshot } from "./work-panel";
import { readWorkPanelBinding, restoreWorkPanelBinding, saveWorkPanelBinding, saveWorkPanelTransition, type WorkPanelBinding } from "./work-panel-binding";
import { readRpaStandard } from "./rpa-standard";
import { mergeAccountLimits, normalizeNativeResources, type LimitBucket } from "./native-activity";
import { ACTIVE_SUBAGENT_CLOSE_REASON, nativeModelOption, type ResourceObservationInput, type AppEvent, type ScopedAppEvent, type SelectionRef, type WorkspaceSelection, type ResourceScope, type ResourceSnapshot, type RpcId, type SideQuestionContext, type NativeCompactionRecord, type NativeGoalResult, type NativeGoalStatus, type NativeSessionSummary, type NativeReportJob, type WorkReportDocument } from "./shared";


export interface NativeSessionOptions {
  id: string;
  workspace: string;
  processEpoch: string;
  appVersion: string;
  ledger: ActivityLedger;
  projects: ReturnType<typeof createCatalogProjects>;
  projectId: string | null;
  wwwRoot: string;
  allowDevelopmentTools?: boolean;
  dist: string;
  reports: { enabled: boolean };
  reportHarness(root: string): ReturnType<typeof createNativeReportHarness>;
  ownership: {
    reserve(sessionId: string, workspaceKey: string, threadId: string): { commit(): void; rollback(): void };
    release(sessionId: string): void;
  };
  onEvent        (event: ScopedAppEvent                  ): void;
  onResources    (snapshot: ResourceSnapshot             ): void;
  onChanged      ()                                       : void;
  chooseDirectory(title: string, createDirectory: boolean): Promise<string | null>;
  exportReport   (document: WorkReportDocument           ): Promise<string | null>;
  openExternal   (url: string                            ): Promise<void>;
  spawnNative?(workspace: string): ChildProcessWithoutNullStreams;
  compactionTimeoutMs?: number;
  ftaNodeMap?(): Promise<import("./shared").FtaNodeMap>;
  workspaceMetadata?(workspace: string): { branch: string | null; changes: number };
}

const COMPACTION_TIMEOUT_MESSAGE = "압축 결과를 확인할 수 없습니다. 같은 대화를 다시 열어 주세요." ;
const retainedCommandOutputLimit = 1_048_576                                                       ;
const MAX_LIVE_EVENTS = 2_000;
type RetainedTurn = { id: string | null; events: ScopedAppEvent[]; commandOutputLength: number };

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
  const { ledger, projects, processEpoch } = options;
  let title  = "새 대화" ;
  let failed = false     ;
  type Handler = (_event: unknown, ...args: unknown[]) => unknown;
  const handlers = new Map<string, Handler>();
  const handle = (channel: string, handler: Handler) => { handlers.set(channel, handler); };
  let selectionEpoch = 0;
  let stopping = false;
  let sideRequest: AbortController | null = null;
  let stopPromise: Promise<void> | null = null;
  let childProcess: ChildProcessWithoutNullStreams | null = null;
  const nativeChildren = new Set<ChildProcessWithoutNullStreams>();
  const childStops = new Map<ChildProcessWithoutNullStreams, Promise<void>>();
  let clientToken = 0;
  let projectId = options.projectId;
  const resourceScopes = new Map<string, Promise<ResourceScope>>();
  const resourceLoads = new Map<string, Promise<ResourceScope>>();
  const collections = new Set<Promise<unknown>>();
  const resourceCollections = new Map<string, Promise<void>>();
  let workspace = options.workspace;
  let metadata: { path: string; branch: string | null; changes: number; hasRpaProfile: boolean } | null = null;

  let rpc           : JsonRpcClient | null                                  = null ;
  let accountLimits : { generation: number; buckets: LimitBucket[] } | null = null ;
  let monitorContext: (Pick<NativeSessionSummary, "configuredModel" | "latestTurnTiming"> & {
    threadId             : string       ;
    selectionEpoch       : number       ;
    connectionGeneration : number       ;
    retainedTurn?        : RetainedTurn ;
  }) | null = null;
  let threadStarted                                    = false             ;
  let connecting       : Promise<JsonRpcClient> | null = null              ;
  let activeThreadId   : string | null                 = null              ;
  let activeTurnId     : string | null                 = null              ;
  let interruptingTurn : string | null                 = null              ;
  let steering                                         = false             ;
  const steerIds                                       = new Set<string>() ;
  let goalPending                                      = false             ;
  let turnStarting                                     = false             ;
  let switchingConversation                            = false             ;
  type ThreadTransition = { kind: "open" | "start" | "clear" | "reconnect"; candidate: string | null; previous: string | null; selection: SelectionRef; client: JsonRpcClient | null; messages: RpcMessage[]; bytes: number; error: Error | null };
  let threadTransition     : ThreadTransition | null                                                            = null                                                                             ;
  let nativeMessageHandler : ((message: RpcMessage) => void) | null                                             = null                                                                             ;
  const endedTurns                                                                                              = new Set<string>()                                                                ;
  let terminalSelection    : { client: JsonRpcClient; epoch: number; turns: Set<string> } | null                = null                                                                             ;
  let uncertainSelection   : { threadId: string; epoch: number } | null                                         = null                                                                             ;
  type ThreadBinding = { client: JsonRpcClient; root: string; threadId: string };
  let developmentBinding: ThreadBinding | null = null;
  let todoBinding: ThreadBinding | null = null;
  let developmentQueue                                                                                          = Promise.resolve()                                                                ;
  const developmentCalls                                                                                        = new Map<string, { signature: string; message: string }>()                        ;
  const developmentAttempts                                                                                     = new Map<string, { status: string; eventId: string | null; observed: boolean }>() ;
  const latestDevelopmentAttempts                                                                               = new Map<string, string>()                                                        ;
  const declaredDevelopmentWorks                                                                                = new Set<string>()                                                                ;
  const requestedDevelopmentWorks                                                                               = new Set<string>()                                                                ;
  let pendingPlanSteer     : Promise<void> | null                                                               = null                                                                             ;
  let workPanel            : WorkPanelSnapshot | null                                                           = null                                                                             ;
  let workPanelRequest                                                                                          = 0                                                                                ;
  let workPanelWatch       : { threadId: string; workId: string; timer: ReturnType<typeof setInterval> } | null = null                                                                             ;

  let reportRepository : string | null                                       = null ;
  let nativeReports    : ReturnType<typeof createNativeReportHarness> | null = null ;


  const nativeCompletions = new Map<string, NativeCompletionCollector>()               ;
  const wwwWorkspaceKey   = createHash("sha256").update(options.wwwRoot).digest("hex") ;

  let transport   : NativeSessionSummary["transport"]  = "disconnected"                      ;
  const pendingApprovalEvents                          = new Map<string, ScopedAppEvent[]>() ;
  let hasConversationHistory                           = false                               ;
  let compaction  : NativeSessionSummary["compaction"] = { state: "idle" }                   ;
  let compactTurn : CompactTurn | null                 = null                                ;
  const compactionHistories = new Map<string, NativeCompactionRecord[]>();

  function nativeTimestamp(value: unknown): string | null {
    if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0) return null;
    const date = new Date(value);
    return Number.isFinite(date.getTime()) ? date.toISOString() : null;
  }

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
  let connectionGeneration          = 0                                                                                                                                                               ;
  let activityRequestGeneration     = 0                                                                                                                                                               ;
  const eventLog : ScopedAppEvent[] = []                                                                                                                                                              ;
  const lifecycle                   = createNativeLifecycle(publish)                                                                                                                                  ;
  let subagentActivity              = createNativeSubagentActivity()                                                                                                                                  ;
  const nativeTiming                = createNativeTiming({ now: () => performance.now(), id: randomUUID, emit: (params) => publish({ kind: "notification", method: "diagnostics/timing", params }) }) ;
  type TimingTrace = ReturnType<typeof nativeTiming.begin>;
  const latestActivityRequests = new Map<string, number>();

  const SUPPORTED = new Set(["item/commandExecution/requestApproval", "item/fileChange/requestApproval"]) ;
  const DECISIONS = new Set(["accept", "acceptForSession", "decline", "cancel"])                          ;


  function terminateChild(child: ChildProcessWithoutNullStreams): Promise<void> {
    const pending = childStops.get(child);
    if (pending) return pending;
    if (child.exitCode !== null || child.signalCode !== null) return Promise.resolve();
    const closed = new Promise<void>(resolveClose => {
      const timer = setTimeout(() => { child.kill("SIGKILL"); }, 500);
      child.once("close", () => { clearTimeout(timer); resolveClose(); });
      child.kill();
    });
    childStops.set(child, closed);
    void closed.finally(() => childStops.delete(child));
    return closed;
  }
  function currentMonitorContext() {
    return monitorContext && monitorContext.threadId === activeThreadId && monitorContext.selectionEpoch === selectionEpoch
      && monitorContext.connectionGeneration === connectionGeneration ? monitorContext : null;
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
    const context: NonNullable<typeof monitorContext> = currentMonitorContext() ?? { threadId: params.threadId, selectionEpoch, connectionGeneration };
    monitorContext = context;
    if (method === "thread/configured") {
      context.configuredModel = typeof params.model === "string" && params.model
        ? { name: params.model, provider: typeof params.modelProvider === "string" ? params.modelProvider : null }
        : undefined;
      return;
    }
    if (method === "turn/userPrompt") {
      context.retainedTurn = { id: null, events: [entry], commandOutputLength: 0 };
      return;
    }
    const item     = optionalRecord(params.item) ;
    const retained = context.retainedTurn        ;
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
    const turn   = optionalRecord(params.turn)                                ;
    const turnId = method === "turn/startAccepted" ? params.turnId : turn?.id ;
    if (typeof turnId !== "string") return;
    if (method === "turn/started" || method === "turn/startAccepted") {
      const prior    = context.retainedTurn                                                                                             ;
      const retained = prior && (prior.id === null || prior.id === turnId) ? prior : { id: turnId, events: [], commandOutputLength: 0 } ;
      retained.id = turnId;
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
  function observeSummary(entry: ScopedAppEvent): void {
    rememberMonitorContext(entry);
    const params = optionalRecord(entry.params) ;
    const turn   = optionalRecord(params?.turn) ;
    if (["transport/closed", "transport/error", "turn/startFailed"].includes(entry.method) || (entry.method === "turn/completed" && turn?.status === "failed")) failed = true;
    if (["transport/connected", "turn/startAccepted"].includes(entry.method)) failed = false;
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
      busy                : goalPending || turnStarting || steering || activeTurnId !== null || switchingConversation || compactTurn !== null ,
      activeSubagentCount : rpc ? subagentActivity.count : 0                                                                                  ,
      approvalCount       : lifecycle.approvalCount                                                                                           ,
      ...(pendingApprovalEvents.size ? { pendingApprovalEvents: [...pendingApprovalEvents.values()].flat() } : {}),
      failed               ,
      connectionGeneration ,
      transport            ,
      activeTurnId         ,
      ...(context?.configuredModel ? { configuredModel: context.configuredModel } : {}),
      ...(context?.latestTurnTiming ? { latestTurnTiming: { ...context.latestTurnTiming } } : {}),
      ...(context?.retainedTurn?.id ? { latestTurnEvents: [...context.retainedTurn.events] } : {}),
      turnStarting                            ,
      interrupting: interruptingTurn !== null ,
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
  function rememberRestoredTerminals(client: JsonRpcClient, threadId: string, events: readonly ConversationEvent[]): void {
    subagentActivity.restoreChildren(threadId, events);
    terminalSelection = { client, epoch: selectionEpoch, turns: new Set(events.flatMap(event => {
      const params = optionalRecord(event.params) ;
      const turn   = optionalRecord(params?.turn) ;
      return event.method === "turn/completed" && params?.threadId === threadId && typeof turn?.id === "string" && ["completed", "interrupted", "failed"].includes(String(turn.status)) ? [turn.id] : [];
    })) };
  }
  function beginThreadTransition(kind: ThreadTransition["kind"], candidate: string | null = null): ThreadTransition {
    threadTransition = { kind, candidate, previous: (kind === "open" || kind === "clear") && activeThreadId !== candidate ? activeThreadId : null, selection: selection(), client: rpc, messages: [], bytes: 0, error: null };
    return threadTransition;
  }
  let replayedResourceEvents: ScopedAppEvent[] | null = null;
  function drainPreviousThread(transition: ThreadTransition): void {
    const previous = transition.previous;
    if (previous === null) return;
    transition.previous = null;
    if (!isCurrent(transition.selection) || activeThreadId !== previous || rpc === null || rpc !== transition.client) return;
    const messages = transition.messages.filter(message => eventThread(message.params) === previous);
    transition.messages = transition.messages.filter(message => eventThread(message.params) !== previous);
    const held = threadTransition;
    threadTransition = null;
    const resourceEvents: ScopedAppEvent[] = [];
    replayedResourceEvents = resourceEvents;
    try {
      for (const message of messages) nativeMessageHandler?.(message);
      // 한도 초과 뒤 실제 종료 여부를 알 수 없으므로 기존 ready를 재사용하지 않는다.
      if (transition.error && isCurrent(transition.selection) && activeThreadId === previous && rpc === transition.client && rpc !== null) {
        const uncertainTurn = activeTurnId;
        activeTurnId       = null                                          ;
        interruptingTurn   = null                                          ;
        uncertainSelection = { threadId: previous, epoch: selectionEpoch } ;
        lifecycle.closed(rpc, transition.error.message, previous);
        if (uncertainTurn !== null) publish({ kind: "notification", method: "turn/completed", params: { threadId: previous, turn: { id: uncertainTurn, status: "unknown" }, message: transition.error.message } });
      }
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
    const messages = threadTransition?.messages ?? [];
    threadTransition = null;
    for (const message of messages) nativeMessageHandler?.(message);
  }
  async function drainResources(): Promise<void> {
    // 전환 gate 설치 뒤에는 새 scope load/collection을 받지 않는다.
    await Promise.allSettled([...resourceLoads.values(), ...collections]);
  }
  function wire(event: Omit<AppEvent, "seq" | "at">): ScopedAppEvent {
    return { ...event, ...selection(), connectionGeneration, seq: ++seq, at: new Date().toISOString() };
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
  async function stopInterruptedTerminals(client: JsonRpcClient, threadId: string, turnId: string): Promise<void> {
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

    const ownsConnection      = () => !stopping && rpc === client ;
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
    if (options.reports.enabled && nativeReports) {
      const expected   = selection()                                                                                                    ;
      const repository = workspace                                                                                                      ;
      const params     = optionalRecord(entry.params)                                                                                   ;
      const nativeTurn = optionalRecord(params?.turn)                                                                                   ;
      const turnId     = typeof params?.turnId === "string" ? params.turnId : typeof nativeTurn?.id === "string" ? nativeTurn.id : null ;
      if (typeof params?.threadId === "string" && turnId && ["turn/started", "turn/startAccepted", "turn/completed"].includes(entry.method)) {
        const key = JSON.stringify([repository, params.threadId, turnId]);
        if (!reportSelections.has(key)) reportSelections.set(key, expected);
      }
      let collector = nativeCompletions.get(repository);
      if (!collector) { collector = new NativeCompletionCollector(); nativeCompletions.set(repository, collector); }
      for (const input of collector.observe(eventLog, entry)) {
        const reportKey = JSON.stringify([repository, input.threadId, input.turnId]);
        if (!reportSelections.has(reportKey)) reportSelections.set(reportKey, expected);
        const reportExpected = reportSelections.get(reportKey);
        void nativeReports.enqueue({ repository, input }).catch((error: unknown) => {
          if (reportExpected && isCurrent(reportExpected)) publish({ kind: "notification", method: "reports/autoError", params: { threadId: input.threadId, turnId: input.turnId, message: String(error) } });
        });
      }
    }
  }

  function developmentAvailable(): boolean {
    if (options.allowDevelopmentTools === false) return false;
    try { return realpathSync(workspace) === realpathSync(options.wwwRoot); } catch { return false; }
  }
  function publishPlanAmbiguity(turnId: string, reason?: "steer_uncertain"): void {
    publish({ kind: "notification", method: "www/planAmbiguous", params: { threadId: activeThreadId, turnId, source: "work_document", reason } });
  }
  const workPanelProject = (root: string) => ({ key: "www", name: "WWW", path: root, kind: "www" as const });
  function publishWorkPanel(snapshot: WorkPanelSnapshot): void {
    workPanel = snapshot;
    publish({ kind: "notification", method: "www/workPanel", params: snapshot });
  }
  function stopWorkPanelWatch(): void {
    if (workPanelWatch) clearInterval(workPanelWatch.timer);
    workPanelWatch = null;
  }
  function watchWorkPanel(threadId: string, workId: string): void {
    if (workPanelWatch?.threadId === threadId && workPanelWatch.workId === workId) return;
    stopWorkPanelWatch();
    let pending = false;
    const timer = setInterval(() => {
      if (pending || switchingConversation || turnStarting || steering || activeTurnId !== null) return;
      pending = true;
      void selectWorkPanel(threadId, [workId], false).finally(() => { pending = false; });
    }, 4_000);
    timer.unref();
    workPanelWatch = { threadId, workId, timer };
  }
  async function readWorkPanelSnapshot(root: string, threadId: string, ids: readonly string[]): Promise<WorkPanelSnapshot | null> {
    const capturedAt = new Date().toISOString();
    if (ids.length > 1) {
      return { threadId, state: "ambiguous", workId: null, detail: null, reason: "한 턴에는 하나의 하네스 작업만 연결할 수 있습니다.", capturedAt };
    }
    const id = ids[0] ?? (workPanel?.threadId === threadId ? workPanel.workId : null);
    if (!id) return null;
    try {
      const project = workPanelProject(root)                              ;
      const detail  = await readDashboardWork([project], project.key, id) ;
      return { threadId, state: "available", workId: detail.workId, detail: workPanelDetail(detail), reason: null, capturedAt };
    } catch (error) {
      return { threadId, state: "failed", workId: id, detail: null, reason: `하네스 작업을 다시 읽지 못했습니다: ${String(error)}`, capturedAt };
    }
  }
  function applyWorkPanelSnapshot(input: WorkPanelSnapshot): void {
    const snapshot = { ...input, verificationPending: input.state === "available" && input.threadId === activeThreadId
      && (turnStarting || steering || activeTurnId !== null) };
    if (workPanel?.threadId !== snapshot.threadId || workPanel.workId !== snapshot.workId || workPanel.state !== snapshot.state
      || workPanel.reason !== snapshot.reason || workPanel.detail?.digest !== snapshot.detail?.digest
      || Boolean(workPanel.verificationPending) !== snapshot.verificationPending) publishWorkPanel(snapshot);
    if (snapshot.workId) watchWorkPanel(snapshot.threadId, snapshot.workId);
    else stopWorkPanelWatch();
  }
  function showUnconfirmedWorkPanel(threadId: string, reason: string): void {
    applyWorkPanelSnapshot({ threadId, state: "failed", workId: null, detail: null, reason, capturedAt: new Date().toISOString() });
  }
  async function storeWorkPanelSelection(root: string, snapshot: WorkPanelSnapshot): Promise<void> {
    if (snapshot.workId) await saveWorkPanelBinding(root, snapshot.threadId, snapshot.workId);
    else await saveWorkPanelTransition(root, snapshot.threadId, { state: "ambiguous", workId: null });
  }
  async function selectWorkPanel(threadId: string, ids: readonly string[], persist = true): Promise<WorkPanelSnapshot | null> {
    if (!developmentAvailable())                                         return null;
    if (!persist && (turnStarting || steering || activeTurnId !== null)) return null;
    const expected = selection()                                                                                                    ;
    const root     = workspace                                                                                                      ;
    const request  = persist ? ++workPanelRequest : workPanelRequest                                                                ;
    const current  = () => isCurrent(expected) && workspace === root && activeThreadId === threadId && request === workPanelRequest ;
    const snapshot = await readWorkPanelSnapshot(root, threadId, ids)                                                               ;
    if (!snapshot || !current())                                         return null;
    if (persist && ids.length && (!snapshot.workId || workPanel?.workId !== snapshot.workId)) {
      await storeWorkPanelSelection(root, snapshot);
    }
    if (!current()) return null;
    applyWorkPanelSnapshot(snapshot);
    return snapshot;
  }
  function observeDevelopmentCall(client: JsonRpcClient, requestId: RpcId, raw: unknown): void {
    const expected    = selection()                                                                              ;
    const params      = optionalRecord(raw)                                                                      ;
    const stage       = params?.tool === WWW_STAGE_TOOL.name ? parseWwwDevelopmentStage(params.arguments) : null ;
    const plan        = params?.tool === WWW_PLAN_TOOL.name ? parseWwwPlanLink(params.arguments) : null          ;
    const observation = params?.tool === WWW_HARNESS_TOOL.name ? parseWwwHarnessAttempt(params.arguments) : null ;
    const todo = params?.tool === NATIVE_TODO_TOOL.name ? parseNativeTodo(params.arguments) : null;
    const binding     = todo ? todoBinding : developmentBinding                                                                       ;
    const turnId      = activeTurnId                                                                             ;
    const valid = () => isCurrent(expected) && rpc === client && (todo ? todoBinding : developmentBinding) === binding && binding?.client === client
      && binding.root === workspace && binding.threadId === activeThreadId && params?.threadId === activeThreadId
      && !!turnId && params?.turnId === turnId && activeTurnId === turnId && !endedTurns.has(`${activeThreadId}:${turnId}`);
    developmentQueue = developmentQueue.then(async () => {
      let success = false                                                                               ;
      let message = "관측 요청을 수용하지 않았습니다. 현재 연결·작업 UUID·공개 입력 형식을 확인하세요." ;
      try {
        if (plan && pendingPlanSteer) await pendingPlanSteer;
        if (!turnId || (!stage && !plan && !observation && !todo) || !valid() || !params || (params.namespace !== undefined && params.namespace !== null)
          || typeof params.callId !== "string" || !params.callId || params.callId.length > 200) throw new Error("invalid_development_observation");
        const callKey   = JSON            .stringify([expected.selectionEpoch, connectionGeneration, params.callId]) ;
        const signature = JSON            .stringify([turnId, params.tool, todo ?? stage ?? plan ?? observation]           ) ;
        const priorCall = developmentCalls.get      (callKey                                                       ) ;
        if (priorCall) {
          if (priorCall.signature !== signature) throw new Error("reused_development_call");
          message = priorCall.message;
        } else if (todo) {
          publish({ kind: "notification", method: "www/todoPublished", params: { threadId: activeThreadId, turnId, items: todo } });
          message = "사용자 공개 할 일 목록을 현재 턴에 반영했습니다." ;
        } else if (plan) {
          const conflictingDeclaration = requestedDevelopmentWorks.size > 0
            && ![...declaredDevelopmentWorks].every(id => requestedDevelopmentWorks.has(id));
          if (requestedDevelopmentWorks.size > 1 || conflictingDeclaration) {
            publishPlanAmbiguity(turnId);
            message = "현재 턴의 작업 UUID를 하나로 정할 수 없어 계획을 연결하지 않았습니다.";
            throw new Error("ambiguous_plan_work");
          }
          if (!requestedDevelopmentWorks.has(plan.workId)) {
            message = "현재 턴에서 사용자가 /plan으로 지정한 작업 UUID가 필요합니다.";
            throw new Error("unlinked_plan_work");
          }
          const result = await readDashboardPlan({ key: expected.workspaceKey, name: "WWW", path: workspace, kind: "www" }, plan.workId, plan.sha256)
            .catch(() => ({ ...plan, path: null, status: "failed" as const, content: null }));
          if (!valid()) throw new Error("stale_plan_link");
          publish({ kind: "notification", method: "www/planLinked", params: { threadId: activeThreadId, turnId, source: "work_document", ...result } });
          message = result.status === "available" ? "현재 턴에 확인한 계획 문서 버전을 연결했습니다."
            : result.status === "changed" ? "계획 문서의 버전이 달라졌습니다. 다시 확인하세요."
            : result.status === "missing" ? "현재 작업의 계획 문서가 없습니다." : "현재 작업의 계획 문서를 읽지 못했습니다.";
        } else if (observation) {
          const workKey    = JSON               .stringify([activeThreadId, turnId, observation.workId]       ) ;
          const attemptKey = JSON               .stringify([workKey, observation.phase, observation.attemptId]) ;
          const attempt    = developmentAttempts.get      (attemptKey                                         ) ;
          if (!attempt?.eventId || latestDevelopmentAttempts.get(workKey) !== attemptKey) throw new Error("unlinked_harness_attempt");
          if (!attempt.observed) {
            const receipt = await development.harnessReceipt(observation.workId, observation.phase, attempt.eventId);
            if (!valid() || !receipt || latestDevelopmentAttempts.get(workKey) !== attemptKey) throw new Error("unconfirmed_harness_execution");
            attempt.observed = true;
            publish({ kind: "notification", method: "www/harnessObserved", params: { threadId: activeThreadId, turnId, source: "workflow_receipt", ...observation, outcome: receipt.outcome, completedAt: receipt.completedAt } });
          }
          message = "같은 턴의 공식 실행 영수증을 확인했습니다. 업무 수용은 별도 판정입니다.";
        } else if (stage) {
          // main이 승인한 현재 저장소만 안전하게 읽는다. 불완전한 목록에서는 UUID 유일성을 추측하지 않는다.
          const snapshot = await readDashboard([{ key: expected.workspaceKey, name: "WWW", path: workspace, kind: "www" }]) ;
          const project  = snapshot.projects[0]                                                                             ;
          if (!valid() || project?.coverage !== "complete" || project.cards.filter(card => card.id === stage.workId).length !== 1) throw new Error("unlinked_development_work");
          const workKey    = JSON               .stringify([activeThreadId, turnId, stage.workId] ) ;
          const attemptKey = JSON               .stringify([workKey, stage.phase, stage.attemptId]) ;
          const prior      = developmentAttempts.get      (attemptKey                             ) ;
          if (prior && latestDevelopmentAttempts.get(workKey) !== attemptKey) throw new Error("superseded_development_attempt");
          if (prior && !["selected", "running"].includes(prior.status) && prior.status !== stage.status) throw new Error("settled_development_attempt");
          if (prior?.status === "running" && stage.status === "selected") throw new Error("reversed_development_attempt");
          const eventId = prior?.eventId ?? (["selected", "running"].includes(stage.status) ? `www-chat-${randomUUID()}` : null);
          developmentAttempts.set(attemptKey, { status: stage.status, eventId, observed: prior?.observed ?? false });
          latestDevelopmentAttempts.set(workKey, attemptKey);
          declaredDevelopmentWorks.add(stage.workId);
          if (prior?.status !== stage.status) publish({ kind: "notification", method: "www/developmentStage", params: { threadId: activeThreadId, turnId, source: "role_declaration", ...stage } });
          message = "공개 역할 선언을 관측했습니다. 하네스 실행·검증·업무 수용은 이 선언으로 확인하지 않습니다."
            + (eventId ? ` 현재 시도 실행 ID: ${eventId}` : "");
        }
        if (!priorCall) developmentCalls.set(callKey, { signature, message });
        success = true;
      } catch { /* 거부한 입력은 관측 사건으로 게시하지 않는다. */ }
      await client.respond(requestId, { success, contentItems: [{ type: "inputText", text: message }] });
    }).catch((error: unknown) => { console.warn("단계 관측 응답 전송 실패", String(error)); });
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

  async function connect(trace?: TimingTrace): Promise<JsonRpcClient> {
    trace?.mark("connect", "started");
    try {
      await activeProject();
      const client = await connectNative(trace);
      trace?.mark("connect", "completed");
      return client;
    } catch (error) {
      trace?.mark("connect", "failed");
      throw error;
    }
  }
  function connectNative(trace?: TimingTrace): Promise<JsonRpcClient> {
    if (stopping  ) return Promise.reject(new Error("앱 종료 중"));
    if (rpc       ) return Promise.resolve(rpc);
    if (connecting) return connecting;
    const token = ++clientToken                                                  ;
    const root  = workspace                                                      ;
    const valid = () => !stopping && token === clientToken && workspace === root ;
    subagentActivity = createNativeSubagentActivity();
    connectionGeneration += 1;
    transport = "disconnected";
    const pending: Promise<JsonRpcClient> = new Promise<JsonRpcClient>((resolveClient, reject) => {
      const child = options.spawnNative ? options.spawnNative(workspace) : spawn(resolveNativeCodex(), ["app-server"], {
        cwd: workspace, env: nativeCodexEnvironment(), stdio: ["pipe", "pipe", "pipe"],
      });
      nativeChildren.add(child);
      child.once("close", () => nativeChildren.delete(child));
      childProcess = child;
      const client = new JsonRpcClient(child) ;
      let settled  = false                    ;
      client.once("closed", (error: Error) => {
        if (!valid()) { if (!settled) reject(error); return; }
        nativeTiming.cancel("failed");
        clientToken++;
        rpc                = null     ;
        transport          = "closed" ;
        developmentBinding = null     ;
        todoBinding = null;
        childProcess       = null     ;
        const interruptedThread = activeTurnId !== null ? activeThreadId : null;
        activeTurnId = null;
        interruptingTurn = null;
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
        if (!settled) reject(error);
      });
      client.on("stderr", (text: string) => { if (valid()) publish({ kind: "transport", method: "transport/stderr", params: { text } }); });
      client.on("protocolError", (message: string) => { if (valid()) publish({ kind: "transport", method: "transport/error", params: { message } }); });
      const receiveMessage = (message: RpcMessage) => {
        if (!valid()) return;
        if (message.id === undefined && typeof message.method === "string") {
          const before  = subagentActivity.count                                                   ;
          const outcome = subagentActivity.observe(message.method, message.params, activeThreadId) ;
          if (subagentActivity.count !== before) options.onChanged();
          if (outcome && !threadTransition && outcome.threadId === activeThreadId) {
            const method = "item" in outcome ? "www/subagentObserved" : "www/subagentTurnOutcome";
            publish({ kind: "notification", method, params: outcome });
          }
        }
        // 검증한 사건으로 main이 생산하는 알림이다. Native의 동명 알림을 받지 않는다.
        if (message.method === "www/developmentStage" || message.method === "www/planLinked" || message.method === "www/planAmbiguous" || message.method === "www/harnessObserved" || message.method === "www/subagentTurnOutcome" || message.method === "www/subagentObserved") return;
        if (message.method === "item/tool/call" && (typeof message.id === "string" || typeof message.id === "number")) {
          observeDevelopmentCall(client, message.id, message.params);
          return;
        }
        if (message.method === "www/workPanel" || message.method === "www/todoPublished") return;
        const threadId = eventThread(message.params);
        if (threadId !== null) {
          if (threadTransition) {
            if (!threadTransition.error && (threadTransition.candidate === threadId || threadTransition.previous === threadId || threadTransition.kind === "start")) {
              if (threadTransition.client !== null && threadTransition.client !== client) {
                threadTransition.error = new Error("대화 전환 중 Native 연결이 변경됐습니다. 다시 열어 주세요.");
                return;
              }
              threadTransition.client ??= client;
              const bytes = Buffer.byteLength(JSON.stringify(message), "utf8");
              if (threadTransition.messages.length >= 2000 || threadTransition.bytes + bytes > 4 * 1024 * 1024) {
                threadTransition.error = new Error("대화 전환 중 Native 사건이 보관 한도를 넘었습니다. 다시 열어 주세요.");
              } else { threadTransition.messages.push(message); threadTransition.bytes += bytes; }
            }
            return;
          }
          if (threadId !== activeThreadId) return;
        }
        const method = String(message.method) ;
        if (method === "account/rateLimits/updated" && message.id === undefined) {
          publishAccountLimits(client, message.params);
          return;
        }
        nativeTiming.observe(method, message.params);
        const id     = message.id                            ;
        const params = optionalRecord(message.params)        ;
        const turn   = params && optionalRecord(params.turn) ;
        const completesActiveTurn = method === "turn/completed" && params?.threadId === activeThreadId
          && typeof turn?.id === "string" && turn.id === activeTurnId
          && ["completed", "interrupted", "failed"].includes(String(turn.status));
        const interruptedByUser = completesActiveTurn && turn?.status === "interrupted"
          && typeof turn.id === "string" && turn.id === interruptingTurn && typeof params?.threadId === "string"
          ? { threadId: params.threadId, turnId: turn.id } : null;
        if (method === "turn/started" && params?.threadId === activeThreadId && turn && typeof turn.id === "string") {
          if (uncertainSelection?.threadId === activeThreadId && uncertainSelection.epoch === selectionEpoch) return;
          if (terminalSelection?.client === client && terminalSelection.epoch === selectionEpoch && terminalSelection.turns.has(turn.id)) return;
          activeTurnId = turn.id;
          if (workPanel?.threadId === activeThreadId) applyWorkPanelSnapshot(workPanel);
          if (compactTurn && compactTurn.id === null) {
            compactTurn.id = turn.id;
            compaction = { state: "running" };
            if (!compactTurn.timedOut) compactTurn.timeout.refresh();
          }
        }
        const item = optionalRecord(params?.item);
        if ((method === "item/started" || method === "item/completed") && item?.type === "contextCompaction"
          && params?.threadId === activeThreadId && typeof params.turnId === "string" && compactTurn?.id === params.turnId) {
          if (typeof item.id === "string" && item.id) compactTurn.record.id = item.id;
          compactTurn.record.startedAt = nativeTimestamp(item.startedAtMs) ?? compactTurn.record.startedAt ?? (method === "item/started" ? new Date().toISOString() : null);
          if (method === "item/completed") compactTurn.record.completedAt = nativeTimestamp(item.completedAtMs) ?? compactTurn.record.completedAt;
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
        if (method === "turn/completed" && params && turn && typeof turn.id === "string") {
          endedTurns.add(`${String(params.threadId)}:${turn.id}`);
          if (params.threadId === activeThreadId && ["completed", "interrupted", "failed"].includes(String(turn.status))) {
            if (terminalSelection?.client !== client || terminalSelection.epoch !== selectionEpoch) terminalSelection = { client, epoch: selectionEpoch, turns: new Set() };
            terminalSelection.turns.add(turn.id);
          }
          if (params.threadId === activeThreadId && activeTurnId === turn.id) activeTurnId = null;
          if (params.threadId === activeThreadId && interruptingTurn === turn.id) interruptingTurn = null;
          if (params.threadId === activeThreadId && compactTurn?.id === turn.id) {
            finishCompaction(turn.status === "completed" && compactTurn.itemCompleted && !compactTurn.itemFailed
              ? { state: "completed" }
              : { state: "failed", message: compactTurn.itemMessage ?? "대화 압축을 완료했다는 확인을 받지 못했습니다." });
          }
        }
        if (typeof id === "string" || typeof id === "number") {
          const supported = SUPPORTED.has(method)                                               ;
          const token     = supported ? lifecycle.approval(client, id, params?.threadId) : null ;
          publish({ kind: "request", method, params: message.params, requestId: id, ...(token === null ? {} : { approvalToken: token }), supported: token !== null });
        } else publish({
          kind   : "notification"                                                                              ,
          method                                                                                               ,
          params : method === "account/rateLimits/updated" ? rateLimitPayload(message.params) : message.params ,
          ...(completesActiveTurn ? { completedActiveTurn: true as const } : {}),
        });
        if (interruptedByUser) void stopInterruptedTerminals(client, interruptedByUser.threadId, interruptedByUser.turnId);
        if (method === "serverRequest/resolved") lifecycle.resolved(client, message.params);
        if (method === "skills/changed") void loadSkills(client, true);
      };
      nativeMessageHandler = receiveMessage;
      client.on("message", receiveMessage);
      trace?.mark("initialize", "started");
      void client.request("initialize", { clientInfo: { name: "www", title: "WWW", version: options.appVersion }, capabilities: { experimentalApi: true } })
        .then(() => {
          if (!valid()) { void terminateChild(child); throw new Error("이전 프로젝트 연결 취소"); }
          client.notify("initialized", {});
          trace?.mark("initialize", "completed");
          rpc       = client      ;
          transport = "connected" ;
          settled   = true        ;
          publish({ kind: "transport", method: "transport/connected", params: { connectionGeneration } });
          resolveClient(client);
          void loadRateLimits(client);
        })
        .catch((error: unknown) => {
          trace?.mark("initialize", "failed");
          settled = true;
          if (valid()) {
            clientToken++;
            rpc          = null    ;
            transport    = "error" ;
            childProcess = null    ;
            void terminateChild(child);
            options.onChanged();
          }
          reject(error);
        });
    }).finally(() => { if (connecting === pending) connecting = null; });
    connecting = pending;
    return pending;
  }

  function assertConversationIdle(): void {
    if (switchingConversation) throw new Error("대화를 전환하고 있습니다. 잠시 기다려 주세요.");
    if (compactTurn) throw new Error("대화 압축이 끝난 뒤 다시 시도해 주세요.");
    if (goalPending) throw new Error("대화 목표 요청이 끝난 뒤 다시 시도해 주세요.");
    if (turnStarting || steering || activeTurnId !== null || lifecycle.approvalCount > 0) throw new Error("실행 또는 승인 요청이 끝난 뒤 대화를 전환할 수 있습니다.");
  }

  function replaceConversationEvents(records: readonly ConversationEvent[]): ScopedAppEvent[] {
    eventLog.splice(0);
    for (const value of records) {
      const entry = wire(value);
      rememberMonitorContext(entry);
      collectResources(entry);
      eventLog.push(entry);
    }
    if (rpc && accountLimits?.generation === connectionGeneration && accountLimits.buckets.length > 0) {
      const rateLimitsByLimitId = Object.fromEntries(accountLimits.buckets.map(({ id, name, model, primary, secondary }) =>
        [id, { limitId: id, limitName: name, normalModelSlug: model, primary, secondary }]));
      eventLog.push(wire({ kind: "notification", method: "account/rateLimits/updated", params: { rateLimitsByLimitId }, historical: true }));
    }
    return [...eventLog];
  }

  function workspaceSnapshot(): WorkspaceSelection {
    const current = metadata?.path === workspace ? metadata : null;
    return { ...selection(), name: basename(workspace), path: workspace, branch: current?.branch ?? null, changes: current?.changes ?? 0, hasRpaProfile: current?.hasRpaProfile ?? false, isWww: workspace === options.wwwRoot, wwwWorkspaceKey };
  }
  function workspaceInfo(): WorkspaceSelection {
    const hasRpaProfile = workspace !== options.wwwRoot && existsSync(join(workspace, "rpa-workspace.json"));
    if (options.workspaceMetadata) metadata = { path: workspace, ...options.workspaceMetadata(workspace), hasRpaProfile };
    else {
      const git = (args: string[]) => { try { return execFileSync("git", args, { cwd: workspace, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim(); } catch { return ""; } };
      metadata = { path: workspace, branch: git(["branch", "--show-current"]) || null, changes: git(["status", "--porcelain"]).split("\n").filter(Boolean).length, hasRpaProfile };
    }
    return workspaceSnapshot();
  }
  function record(value: unknown): Record<string, unknown> { if (!value || typeof value !== "object") throw new Error("Invalid app-server response"); return value as Record<string, unknown>; }
  function requiredString(value: unknown, name: string): string { if (typeof value !== "string" || !value) throw new Error(`Invalid ${name}`); return value; }
  function validId(value: unknown): asserts value is RpcId { if (typeof value !== "string" && typeof value !== "number") throw new Error("Invalid request ID"); }

  function rateLimitPayload(value: unknown): Record<string, unknown> {
    if (!value || typeof value !== "object" || Array.isArray(value)) return {};
    const data = record(value);
    const pick = (input: unknown, keys: string[]): Record<string, unknown> | null => {
      if (!input || typeof input !== "object" || Array.isArray(input)) return null;
      return Object.fromEntries(Object.entries(input).filter(([key]) => keys.includes(key)));
    };
    const snapshot = (input: unknown): Record<string, unknown> | null => {
      const limit = pick(input, ["limitId", "limitName", "normalModelSlug", "primary", "secondary"]);
      if (!limit) return null;
      const { primary, secondary, ...metadata } = limit;
      const window          = (input: unknown): Record<string, unknown> | null | undefined => input === null ? null : pick(input, ["usedPercent", "windowDurationMins", "resetsAt"]) ?? undefined ;
      const primaryWindow   = window(primary)                                                                                                                                                     ;
      const secondaryWindow = window(secondary)                                                                                                                                                   ;
      return { ...metadata, ...(primaryWindow === undefined ? {} : { primary: primaryWindow }), ...(secondaryWindow === undefined ? {} : { secondary: secondaryWindow }) };
    };
    const limits = data.rateLimitsByLimitId;
    return { rateLimits: snapshot(data.rateLimits), rateLimitsByLimitId: limits && typeof limits === "object" && !Array.isArray(limits) ? Object.fromEntries(Object.entries(limits).map(([key, limit]) => [key, snapshot(limit)])) : null };
  }

  function publishAccountLimits(client: JsonRpcClient, value: unknown): void {
    if (stopping || rpc !== client) return;
    const params = rateLimitPayload(value);
    if (accountLimits?.generation !== connectionGeneration) accountLimits = { generation: connectionGeneration, buckets: [] };
    mergeAccountLimits(accountLimits.buckets, params);
    publish({ kind: "notification", method: "account/rateLimits/updated", params });
  }

  async function loadRateLimits(client: JsonRpcClient): Promise<void> {
    let timeout: ReturnType<typeof setTimeout> | undefined;
    try {
      const result = await Promise.race([client.request("account/rateLimits/read", {}), new Promise<never>((_resolve, reject) => { timeout = setTimeout(() => reject(new Error("한도 응답 대기 시간 초과")), 5000); })]);
      publishAccountLimits(client, result);
    } catch {
      if (!stopping && rpc === client) publish({ kind: "notification", method: "account/rateLimits/unavailable", params: {} });
    } finally { clearTimeout(timeout); }
  }

  function beginActivityRequest(scope: string): number {
    const generation = ++activityRequestGeneration;
    latestActivityRequests.set(scope, generation);
    return generation;
  }

  function currentActivityRequest(scope: string, generation: number): boolean {
    return latestActivityRequests.get(scope) === generation;
  }

  function finishActivityRequest(scope: string, generation: number): void {
    if (currentActivityRequest(scope, generation)) latestActivityRequests.delete(scope);
  }

  function optionalRecord(value: unknown): Record<string, unknown> | null {
    return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : null;
  }

  async function loadSkills(client: JsonRpcClient, forceReload = false): Promise<void> {
    const expected          = selection()                        ;
    const cwd               = workspace                          ;
    const requestScope      = `skills\u0000${cwd}`               ;
    const requestGeneration = beginActivityRequest(requestScope) ;
    try {
      const result = parseSkillsListResponse(await client.request("skills/list", { cwds: [cwd], forceReload }), cwd);
      if (isCurrent(expected) && rpc === client && workspace === cwd && currentActivityRequest(requestScope, requestGeneration)) publish({ kind: "notification", method: "activity/skillsListed", params: { cwd, scope: "workspace", requestGeneration, ...result } });
    } catch {
      if (isCurrent(expected) && rpc === client && workspace === cwd && currentActivityRequest(requestScope, requestGeneration)) publish({ kind: "notification", method: "activity/skillsListed", params: { cwd, scope: "workspace", requestGeneration, complete: false, skills: [] } });
    } finally { if (isCurrent(expected)) finishActivityRequest(requestScope, requestGeneration); }
  }

  async function loadHooks(client: JsonRpcClient, threadId: string | null = null): Promise<void> {
    const expected          = selection()                                         ;
    const cwd               = workspace                                           ;
    const scope             = threadId === null ? "workspace" : "thread"          ;
    const requestScope      = `hooks\u0000${cwd}\u0000${threadId ?? "workspace"}` ;
    const requestGeneration = beginActivityRequest(requestScope)                  ;
    try {
      const params = threadId === null ? { cwds: [cwd] } : { threadId }                      ;
      const result = parseHooksListResponse(await client.request("hooks/list", params), cwd) ;
      if (isCurrent(expected) && rpc === client && workspace === cwd && currentActivityRequest(requestScope, requestGeneration)) publish({ kind: "notification", method: "activity/hooksListed", params: { cwd, scope, threadId, requestGeneration, ...result } });
    } catch {
      if (isCurrent(expected) && rpc === client && workspace === cwd && currentActivityRequest(requestScope, requestGeneration)) publish({ kind: "notification", method: "activity/hooksListed", params: { cwd, scope, threadId, requestGeneration, complete: false, hooks: [] } });
    } finally { if (isCurrent(expected)) finishActivityRequest(requestScope, requestGeneration); }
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
      const cwd              = workspace                          ;
      const skillsScope      = `skills\u0000${cwd}`               ;
      const hooksScope       = `hooks\u0000${cwd}\u0000workspace` ;
      const skillsGeneration = beginActivityRequest(skillsScope)  ;
      const hooksGeneration  = beginActivityRequest(hooksScope)   ;
      publish({ kind: "notification", method: "activity/skillsListed", params: { cwd, scope: "workspace", requestGeneration: skillsGeneration, complete: false, skills: [] } });
      publish({ kind: "notification", method: "activity/hooksListed", params: { cwd, scope: "workspace", threadId: null, requestGeneration: hooksGeneration, complete: false, hooks: [] } });
      finishActivityRequest(skillsScope, skillsGeneration);
      finishActivityRequest(hooksScope, hooksGeneration);
    }
  }

  function assertSubagentWorkIdle(message: string): void {
    if (rpc && subagentActivity.count > 0) throw new Error(message);
  }

  const workspaceSwitchBlocked = "하위 작업이 진행 중입니다. 작업이 끝난 뒤 폴더를 바꾸거나 다른 탭에서 열어 주세요.";
  const reportSelections = new Map<string, SelectionRef>();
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
      if (turnStarting || activeTurnId !== null || lifecycle.approvalCount > 0) throw new Error("새 실행 또는 승인 요청이 생겨 프로젝트 전환을 취소했습니다.");
      assertSubagentWorkIdle(workspaceSwitchBlocked);
      // 위 검사부터 선택 확정까지 await 없는 커밋.
      nativeTiming.cancel();
      clientToken++;
      rpc        = null           ;
      transport  = "disconnected" ;
      connecting = null           ;
      const previousChild = childProcess;
      childProcess = null;
      options.ownership.release(options.id);
      title     = "새 대화" ;
      failed    = false     ;
      workspace = actual    ;
      workPanel = null      ;
      stopWorkPanelWatch();
      sideRequest?.abort();
      sideRequest = null;
      selectionEpoch++;
      pendingApprovalEvents.clear();
      activeThreadId         = null              ;
      activeTurnId           = null              ;
      hasConversationHistory = false             ;
      compaction             = { state: "idle" } ;
      compactionHistories.clear();
      lifecycle.reset();
      threadStarted = false;
      eventLog.splice(0);
      endedTurns.clear();
      latestActivityRequests.clear();
      if (previousChild) void terminateChild(previousChild);
      projectId = id;
      nativeReports = options.reportHarness(actual);
      const result = { workspace: workspaceInfo(), threadId: null, events: [...eventLog], resources: null, resourceStorageWarnings: flushed.failedScopes };
      return result;
    } finally { drainPreviousThread(transition); threadTransition = null; if (isCurrent(expected) || selectionEpoch === expected.selectionEpoch + 1) switchingConversation = false; }
  }

  handle("rpa:node-map", async (_event, expected: unknown) => {
    assertSelection(expected);
    if (!options.ftaNodeMap) throw Error("FTA Node Map 저장소 연결이 없습니다.");
    const result = await options.ftaNodeMap();
    assertSelection(expected);
    return result;
  });
  handle("rpa:standard", async (_event, expected: unknown) => {
    assertSelection(expected);
    const root       = workspace             ;
    const registered = await projects.list() ;
    assertSelection(expected);
    if (root === options.wwwRoot || !registered.some(project => project.path === root)) return null;
    const result = await readRpaStandard(root);
    assertSelection(expected);
    return result;
  });
  handle("dashboard:get", async (_event, expected: unknown, detail: unknown) => {
    assertSelection(expected);
    if (detail !== undefined && (detail === null || typeof detail !== "object" || Array.isArray(detail)
      || Object.keys(detail).sort().join(",") !== "projectKey,workId"
      || typeof (detail as Record<string, unknown>).projectKey !== "string"
      || typeof (detail as Record<string, unknown>).workId !== "string")) throw new Error("작업 식별자가 올바르지 않습니다.");
    const registered = await projects.list();
    assertSelection(expected);
    const approvedProjects = registered.filter(project => project.path).map(project => ({
      key: project.projectId, name: project.name, path: project.path, kind: project.isWww ? "www" as const : "rpa" as const,
    }));
    const result = detail === undefined ? await readDashboard(approvedProjects)
      : await readDashboardWork(approvedProjects, (detail as { projectKey: string }).projectKey, (detail as { workId: string }).workId);
    assertSelection(expected);
    return result;
  });
  handle("verification:artifact", async (_event, expected: unknown, input: unknown) => {
    assertSelection(expected);
    const request = optionalRecord(input);
    const root = workspace;
    const binding = workPanel;
    const valid = () => binding?.state === "available" && binding.threadId === activeThreadId
      && request?.threadId === binding.threadId && request?.workId === binding.workId
      && workspace === root && workPanel?.workId === binding.workId && workPanel?.threadId === binding.threadId;
    if (!valid() || typeof request?.workId !== "string" || typeof request.attemptId !== "string" || typeof request.path !== "string") {
      throw new Error("현재 대화에 연결된 작업의 검증 원문만 읽을 수 있습니다.");
    }
    const result = await readWorkVerificationArtifact(workPanelProject(root), request.workId, request.attemptId, request.path);
    assertSelection(expected);
    if (!valid()) throw new Error("검증 원문을 읽는 동안 대화의 작업이 바뀌었습니다.");
    return result;
  });
  handle("projects:www", async (_event, expected: unknown) => {
    assertSelection(expected);
    assertConversationIdle();
    return switchWorkspace(expected, "www");
  });
  const reports = createReportService({ workspace: () => reportRepository ?? workspace });
  nativeReports = options.reportHarness(workspace);
  handle("reports:native-status", async () => ({ enabled: options.reports.enabled, jobs: await options.reportHarness(reportRepository ?? workspace).list(reportRepository ?? workspace) }));
  handle("reports:native-enabled", (_event, enabled: unknown) => {
    if (typeof enabled !== "boolean") throw new Error("자동 보고서 설정은 boolean이어야 합니다.");
    options.reports.enabled = enabled;
    return enabled;
  });
  handle("reports:native-retry", (_event, key: unknown) => {
    const reportJobId = /^[a-f0-9]{64}$/;
    if (typeof key !== "string" || !reportJobId.test(key)) throw new Error("자동 보고서 작업 ID가 올바르지 않습니다.");
    return options.reportHarness(reportRepository ?? workspace).retry(reportRepository ?? workspace, key);
  });
  handle("reports:list", () => reports.list());
  handle("reports:read", (_event, reportId: unknown) => reports.read(reportId));
  handle("reports:choose", async () => {
    const path = await options.chooseDirectory("보고서를 읽을 프로젝트 선택", false);
    if (!path) return false;
    reportRepository = resolve(path);
    return true;
  });
  handle("reports:export", async (_event, reportId: unknown) => {
    const document = await reports.read(reportId);
    return options.exportReport(document);
  });
  const development = createDevelopmentService({ policyRoot: options.dist, workspace: () => workspace });
  handle("development:policy", () => development.policy());
  handle("development:status", (_event, workId: unknown) => development.status(workId));
  handle("development:complete", async (_event, workId: unknown) => {
    await activeProject();
    return development.complete(workId);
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
    if (activeThreadId !== thread || switchingConversation || !rpc) throw new Error("선택된 대화에서만 이전 이력을 읽을 수 있습니다.");
    const client = rpc;
    const page = await createConversationService(client, workspace).older(thread, cursor === null ? null : requiredString(cursor, "cursor"));
    assertSelection(expected);
    if (activeThreadId !== thread || rpc !== client || switchingConversation) throw new Error("이력 조회 중 대화 연결이 바뀌었습니다.");
    const at = new Date().toISOString();
    return {
      nextCursor: page.nextCursor,
      events: page.events.map((event, index) => ({ ...event, ...selection(), connectionGeneration, seq: index - page.events.length, at })),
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
      if (transition.client !== null && transition.client !== client) throw new Error("대화 전환 중 Native 연결이 변경됐습니다. 다시 열어 주세요.");
      transition.client = client;
      const restored = await lifecycle.open(client, root, value, () => isCurrent(expected) && rpc === client && workspace === root);
      assertSelection(expected);
      if (rpc !== client) throw new Error("Native 연결이 종료됐습니다.");
      drainPreviousThread(transition);
      assertSelection(expected);
      if (rpc !== client) throw new Error("Native 연결이 종료됐습니다.");
      assertThreadTransition();
      if (turnStarting || steering || activeTurnId !== null || lifecycle.approvalCount > 0 || interruptingTurn !== null) throw new Error("새 실행 또는 승인 요청이 생겨 대화 전환을 취소했습니다.");
      nativeTiming.cancel();
      sideRequest?.abort();
      sideRequest = null;
      selectionEpoch++;
      pendingApprovalEvents.clear();
      reservation.commit();
      const restoredPrompt = optionalRecord(restored.events.find(event => event.method === "turn/userPrompt")?.params);
      title          = typeof restoredPrompt?.text === "string" ? restoredPrompt.text.slice(0, 40) : "저장 대화" ;
      activeThreadId = restored.threadId                                                                         ;
      workPanel      = null                                                                                      ;
      stopWorkPanelWatch();
      hasConversationHistory = restored.events.some(event => event.method === "turn/completed");
      compaction = { state: "idle" };
      const restoredStageEligible = developmentAvailable();
      developmentBinding = null ;
      // Native가 대화에 저장한 동적 도구는 재개 뒤 새 활성 턴에서만 호출로 확인한다.
      todoBinding = { client, root, threadId: restored.threadId };
      activeTurnId       = null ;
      threadStarted      = true ;
      const acceptedSelection = selection()                      ;
      const messages          = threadTransition?.messages ?? [] ;
      threadTransition = null;
      const covered = createRestoredMessageFilter(restored.events);
      uncertainSelection = null;
      rememberRestoredTerminals(client, restored.threadId, restored.events);
      replaceConversationEvents([
        { kind: "transport", method: "transport/status", params: { state: "connected", connectionGeneration }, historical: true },
        { kind: "notification", method: "thread/configured", params: { threadId: restored.threadId, model: restored.model, modelProvider: restored.provider, approvalPolicy: restored.approvalPolicy, sandbox: restored.sandbox, isNew: false, developmentStage: restoredStageEligible ? "resume_unconfirmed" : "other_workspace" }, historical: true },
        ...restored.events
      ]);
      for (const message of messages) if (!covered(message)) nativeMessageHandler?.(message);
      restored.accept(() => isCurrent(acceptedSelection) && rpc === client && workspace === root && activeThreadId === restored.threadId);
      if (restoredStageEligible) developmentBinding = { client, root, threadId: restored.threadId };
      if (restoredStageEligible) {
        try {
          const binding = await readWorkPanelBinding(root, restored.threadId);
          if (binding && isCurrent(acceptedSelection) && activeThreadId === restored.threadId) {
            if (binding.state === "pending") {
              showUnconfirmedWorkPanel(restored.threadId, "이전 추가 지시의 작업 연결이 확정되지 않았습니다. /plan으로 작업을 선택하세요.");
            } else if (binding.state === "bound") {
              await selectWorkPanel(restored.threadId, [binding.workId], false);
            } else {
              applyWorkPanelSnapshot({
                threadId: restored.threadId, state: "ambiguous", workId: null, detail: null,
                reason: "한 턴에는 하나의 하네스 작업만 연결할 수 있습니다.", capturedAt: new Date().toISOString(),
              });
            }
          }
        } catch (error) {
          if (isCurrent(acceptedSelection) && activeThreadId === restored.threadId) publishWorkPanel({
            threadId: restored.threadId, state: "failed", workId: null, detail: null,
            reason: `하네스 작업 연결을 복원하지 못했습니다: ${String(error)}`, capturedAt: new Date().toISOString(),
          });
        }
      }
      void loadSkills(client);
      void loadHooks(client, restored.threadId);
      const resources = await currentResources(selection()).catch((error: unknown) => {
        publish({ kind: "notification", method: "activity/resourcesUnavailable", params: { threadId: restored.threadId, message: String(error) } });
        return null;
      });
      return { workspace: workspaceInfo(), threadId: restored.threadId, events: [...eventLog], resources };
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
      if (turnStarting || activeTurnId !== null || lifecycle.approvalCount > 0) throw new Error("새 실행 또는 승인 요청이 생겨 대화 해제를 취소했습니다.");
      options.ownership.release(options.id);
      title = "새 대화";
      failed = false;
      nativeTiming.cancel();
      sideRequest?.abort();
      sideRequest = null;
      selectionEpoch++;
      pendingApprovalEvents.clear();
      activeThreadId = null ;
      activeTurnId   = null ;
      workPanel      = null ;
      stopWorkPanelWatch();
      hasConversationHistory = false;
      compaction = { state: "idle" };
      lifecycle.reset();
      threadStarted = false;
      threadTransition = null;
      replaceConversationEvents([
        { kind: "notification", method: "conversation/restored", params: { threadId: null, complete: true }, historical: true },
        { kind: "transport", method: "transport/status", params: { state: rpc ? "connected" : "closed", connectionGeneration }, historical: true }
      ]);
      return { workspace: workspaceInfo(), threadId: null, events: [...eventLog], resources: null };
    } finally { drainPreviousThread(transition); threadTransition = null; switchingConversation = false; }
  });
  handle("workspace:get", () => workspaceInfo());
  handle("activity:refresh", (_event, expected: unknown) => { assertSelection(expected); return refreshActivityInventory(); });
  handle("activity:resources", (_event, expected: unknown) => { assertSelection(expected); return currentResources(expected); });
  handle("projects:list", async (_event, expected: unknown) => {
    assertSelection(expected);
    const result = await projects.list();
    assertSelection(expected);
    return result;
  });
  handle("projects:favorite", async (_event, expected: unknown, key: unknown, favorite: unknown) => {
    assertSelection(expected);
    if (typeof key !== "string" || typeof favorite !== "boolean") throw new Error("프로젝트 즐겨찾기 값이 올바르지 않습니다.");
    await projects.setFavorite(key, favorite); assertSelection(expected);
  });
  handle("projects:switch", async (_event, expected: unknown, key: unknown) => {
    assertSelection(expected); assertConversationIdle();
    if (typeof key !== "string") throw Error("프로젝트 ID가 올바르지 않습니다.");
    return switchWorkspace(expected, key);
  });
  handle("projects:connect", async (_event, expected: unknown, key: unknown) => {
    assertSelection(expected); assertConversationIdle();
    const project = projects.requireRow(key);
    const path = await options.chooseDirectory(project.name + " 폴더 연결", false);
    assertSelection(expected);
    if (!path) return null;
    return switchWorkspace(expected, project.projectId, path);
  });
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
      const result            = record              (await client.request("thread/start", nativeThreadStartParams(workspace, stageAvailable))) ;
      const responseElapsedMs = trace.elapsed       ()                                                                                         ;
      const threadId          = requiredString      (record(result.thread).id, "thread ID"                                                   ) ;
      assertSelection(expected);
      if (rpc !== client) throw new Error("Native 연결이 종료됐습니다.");
      assertThreadTransition();
      trace.setThread(threadId);
      const reservation = options.ownership.reserve(options.id, selection().workspaceKey, threadId);
      reservation.commit();
      lifecycle.markReady(client, workspace, threadId);
      threadStarted      = true                                                          ;
      activeThreadId     = threadId                                                      ;
      developmentBinding = stageAvailable ? { client, root: workspace, threadId } : null ;
      todoBinding = { client, root: workspace, threadId };
      developmentCalls.clear();
      developmentAttempts.clear();
      latestDevelopmentAttempts.clear();
      declaredDevelopmentWorks.clear();
      requestedDevelopmentWorks.clear();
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
    const models              = new Map<string, NonNullable<ReturnType<typeof nativeModelOption>>>() ;
    const seen                = new Set<string>()                                                    ;
    let cursor: string | null = null                                                                 ;
    do {
      assertSelection(expected);
      const page = record(await client.request("model/list", { cursor, limit: 100, includeHidden: false }));
      assertSelection(expected);
      if (rpc !== client || !Array.isArray(page.data)) throw new Error("현재 연결의 모델 목록을 확인할 수 없습니다.");
      for (const raw of page.data) {
        const item = nativeModelOption(raw);
        if (item) models.set(item.model, item);
      }
      cursor = typeof page.nextCursor === "string" && page.nextCursor ? page.nextCursor : null;
      if (cursor) {
        if (seen.has(cursor) || seen.size >= 20) throw new Error("모델 목록의 페이지를 모두 확인할 수 없습니다.");
        seen.add(cursor);
      }
    } while (cursor);
    return [...models.values()];
  });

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
      if (rpc !== client || threadId !== activeThreadId) throw new Error("현재 Native 대화 연결이 변경됐습니다.");
      if (activeTurnId !== null || lifecycle.approvalCount > 0) throw new Error("실행 또는 승인 요청이 끝난 뒤 다시 시도해 주세요.");
      const mutation = { threadId, origin: "user" };
      const response = record(await (operation === "get" ? client.request("thread/goal/get", { threadId })
        : operation === "clear" ? client.request("thread/goal/clear", mutation)
        : client.request("thread/goal/set", operation === "set" ? { ...mutation, objective, status: "active" }
          : { ...mutation, status: operation === "pause" ? "paused" : "active" })));
      assertSelection(expected);
      if (rpc !== client || threadId !== activeThreadId) throw new Error("현재 Native 대화 연결이 변경됐습니다.");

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
    const client = rpc          ;
    const child  = childProcess ;
    if (!client || !child || !lifecycle.isReady(client, workspace, thread)) throw new Error("Native 연결을 확인할 수 없습니다. 대화를 다시 열어 주세요.");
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
      if (compactTurn !== pending || rpc !== client || childProcess !== child) return;
      pending.timedOut = true;
      // 종료가 확인될 때까지 같은 대화의 새 요청을 막는다.
      void terminateChild(child);
    }, options.compactionTimeoutMs ?? 120_000) };
    compactTurn = pending;
    compaction = { state: "pending" };
    options.onChanged();
    try {
      await client.request("thread/compact/start", { threadId: thread });
      assertSelection(expected);
      if (rpc !== client) throw new Error("연결이 종료되어 압축 결과를 확인할 수 없습니다.");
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

  handle("turn:start", async (_event, expected: unknown, threadId: unknown, text: unknown, model: unknown, image: unknown, effort: unknown) => {
    assertSelection(expected);
    const validThreadId = requiredString(threadId, "thread ID");
    assertSelection(expected);
    assertConversationIdle();
    if (validThreadId !== activeThreadId) throw new Error("현재 선택한 대화에만 요청을 보낼 수 있습니다.");
    const chatImage = validateChatImages(image);
    if (typeof text !== "string" || (!text.trim() && !chatImage.length) || text.length > 100_000) throw new Error("Invalid prompt");
    if (model !== undefined && (typeof model !== "string" || !model.trim() || model.length > 200)) throw new Error("유효한 모델을 선택해 주세요.");
    if (effort !== undefined && (typeof model !== "string" || typeof effort !== "string" || !effort.trim() || effort.length > 64)) throw new Error("유효한 추론 노력을 선택해 주세요.");
    const prompt = text;
    const clientRequestId = randomUUID          ()                                         ;
    const trace           = nativeTiming.forTurn(validThreadId, () => isCurrent(expected)) ;
    turnStarting = true;
    compaction = { state: "idle" };
    endedTurns.clear();
    developmentCalls.clear();
    developmentAttempts.clear();
    latestDevelopmentAttempts.clear();
    declaredDevelopmentWorks.clear();
    requestedDevelopmentWorks.clear();
    for (const workId of requestedWwwPlanWorkIds(prompt)) requestedDevelopmentWorks.add(workId);
    let startedClient       : JsonRpcClient | null    = null  ;
    let reconnectTransition : ThreadTransition | null = null  ;
    let promptPublished                               = false ;
    try {
      const root          = workspace                                                                                           ;
      const panelSnapshot = await selectWorkPanel(validThreadId, requestedWwwPlanWorkIds(prompt))                               ;
      const panelContext  = nativeWorkPanelContext(panelSnapshot) ?? (workPanel?.threadId === validThreadId ? null : undefined) ;
      assertSelection(expected);
      const result = record(await lifecycle.start({
        connect : async () => {
          beginThreadTransition("reconnect", validThreadId);
          reconnectTransition = threadTransition;
          const client = await connect(trace);
          startedClient = client;
          return client;
        },
        valid   : (client) => isCurrent(expected) && rpc === client && workspace === root && activeThreadId === validThreadId ,
        cwd     : root                                                                                                        , threadId: validThreadId, prompt, ...(typeof model === "string" ? { model } : {}), ...(chatImage.length ? { image: chatImage } : {}), ...(effort === undefined ? {} : { effort }), workContext: panelContext,
        requestBoundary : (method, status) => {
          if (method === "thread/read" || method === "thread/resume" || method === "thread/turns/list" || method === "turn/start") trace.mark(method, status);
        },
        restored        : (restored) => {
          assertThreadTransition();
          const messages = threadTransition?.messages ?? [];
          threadTransition = null;
          const covered = createRestoredMessageFilter(restored.events);
          if (startedClient) rememberRestoredTerminals(startedClient, restored.threadId, restored.events);
          const restoredStageEligible = startedClient !== null && developmentAvailable();
          developmentBinding = null;
          todoBinding = startedClient === null ? null : { client: startedClient, root, threadId: restored.threadId };
          const events = replaceConversationEvents([
            { kind: "transport", method: "transport/status", params: { state: "connected", connectionGeneration }, historical: true },
            { kind: "notification", method: "thread/configured", params: { threadId: restored.threadId, model: restored.model, modelProvider: restored.provider, approvalPolicy: restored.approvalPolicy, sandbox: restored.sandbox, isNew: false, developmentStage: restoredStageEligible ? "resume_unconfirmed" : "other_workspace" }, historical: true },
            ...restored.events
          ]);
          // renderer는 이 snapshot을 교체 적용해야 한다. 과거 userPrompt를 append하면 중복된다.
          publish({ kind: "notification", method: "conversation/reconnected", params: { threadId: restored.threadId, events } });
          if (workPanel?.threadId === restored.threadId) publishWorkPanel(workPanel);
          for (const message of messages) if (!covered(message)) nativeMessageHandler?.(message);
          if (restoredStageEligible && startedClient) developmentBinding = { client: startedClient, root, threadId: restored.threadId };
          // turn:start 전에 확정한 snapshot만 Native 입력에 사용한다. 재연결 비동기 읽기는 이를 바꾸지 않는다.
          if (startedClient) { void loadSkills(startedClient); void loadHooks(startedClient, restored.threadId); }
        },
        beforeStart     : () => {
          if (threadTransition === reconnectTransition) finishThreadTransition();
          assertSelection(expected);
          if (activeTurnId !== null || lifecycle.approvalCount > 0 || interruptingTurn !== null) throw new Error("복원 중 도착한 실행 또는 승인 요청이 끝난 뒤 새 요청을 보내 주세요.");
          trace.arm();
          promptPublished = true;
          publish({ kind: "notification", method: "turn/userPrompt", params: { clientRequestId, threadId: validThreadId, text: prompt } });
        }
      }));
      assertSelection(expected);
      if (rpc !== startedClient) throw new Error("Native 연결이 종료됐습니다.");
      const turnId = requiredString(record(result.turn).id, "turn ID"                                                          ) ;
      trace.bindTurn(turnId);
      trace.mark("request", "completed");
      if (!endedTurns.has(`${validThreadId}:${turnId}`)) activeTurnId = turnId;
      hasConversationHistory = true;
      publish({ kind: "notification", method: "turn/startAccepted", params: { clientRequestId, threadId: validThreadId, turnId } });
      return { turnId };
    } catch (error) {
      trace.cancel("failed");
      assertSelection(expected);
      if (promptPublished && rpc === startedClient) publish({ kind: "notification", method: "turn/startFailed", params: { clientRequestId, threadId: validThreadId, message: String(error) } });
      throw error;
    } finally {
      if (threadTransition === reconnectTransition) threadTransition = null;
      if (isCurrent(expected)) turnStarting = false;
    }
  });
  handle("turn:steer", async (_event, expected: unknown, threadId: unknown, turnId: unknown, text: unknown, messageId: unknown, image: unknown) => {
    assertSelection(expected);
    const thread    = requiredString    (threadId, "thread ID"              ) ;
    const turn      = requiredString    (turnId, "turn ID"                  ) ;
    const id        = requiredString    (messageId, "client user message ID") ;
    const chatImage = validateChatImages(image                              ) ;
    if (id.length > 200 || typeof text !== "string" || (!text.trim() && !chatImage.length) || text.length > 100_000) throw new Error("Invalid steer input");
    if (steerIds.has(id)) throw new Error("이미 전송한 추가 지시 ID입니다.");
    if (steering) throw new Error("이전 추가 지시의 접수를 확인하고 있습니다.");
    if (switchingConversation || turnStarting || compactTurn || lifecycle.approvalCount > 0 || interruptingTurn !== null) throw new Error("시작·승인·중단·압축 처리가 끝난 뒤 추가 지시를 보낼 수 있습니다.");
    const client = rpc;
    if (!client || thread !== activeThreadId || turn !== activeTurnId) throw new Error("현재 실행 중인 턴을 확인할 수 없습니다.");
    const params         = { threadId: thread, turnId: turn, clientUserMessageId: id, text }                         ;
    const planWorkIds    = requestedWwwPlanWorkIds(text)                                                             ;
    let releasePlanSteer = () => {}                                                                                  ;
    const planDecision   = planWorkIds.length ? new Promise<void>(resolve => { releasePlanSteer = resolve; }) : null ;
    steerIds.add(id);
    steering = true;
    let sent           = false              ;
    const root         = workspace          ;
    const panelRequest = ++workPanelRequest ;
    const panelSelected = () => isCurrent(expected) && workspace === root
      && activeThreadId === thread && workPanelRequest === panelRequest;
    const panelCurrent                                                = () => panelSelected() && rpc === client ;
    let preparedBinding: { previous: WorkPanelBinding | null } | null = null                                    ;
    try {
      publish({ kind: "notification", method: "turn/steerPending", params });
      assertSelection(expected);
      if (rpc !== client || activeThreadId !== thread || activeTurnId !== turn || lifecycle.approvalCount > 0 || interruptingTurn !== null) throw new Error("추가 지시 전송 전에 실행 상태가 변경됐습니다.");
      const panelSnapshot = developmentAvailable() ? await readWorkPanelSnapshot(root, thread, planWorkIds) : null                        ;
      const panelContext  = nativeWorkPanelContext(panelSnapshot) ?? (panelSnapshot || workPanel?.threadId === thread ? null : undefined) ;
      if (panelSnapshot && planWorkIds.length) {
        const previous = await readWorkPanelBinding(root, thread);
        if (previous?.state !== "bound" || previous.workId !== panelSnapshot.workId) {
          if (!panelCurrent() || activeTurnId !== turn) throw new Error("작업 연결을 준비하는 동안 실행 상태가 변경됐습니다.");
          await saveWorkPanelTransition(root, thread, { state: "pending", workId: panelSnapshot.workId });
          preparedBinding = { previous };
        }
      }
      assertSelection(expected);
      if (!panelCurrent() || activeTurnId !== turn) throw new Error("추가 지시 전송 전에 작업 연결이 변경됐습니다.");
      if (planDecision) pendingPlanSteer = planDecision;
      sent = true;
      let timer: ReturnType<typeof setTimeout> | undefined;
      let value: unknown;
      try {
        value = await Promise.race([
          client.request("turn/steer", nativeTurnSteerParams(thread, turn, text, id, chatImage, panelContext)),
          new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new RpcClosedError("추가 지시 응답 시간 초과", true)), 30_000); })
        ]);
      } finally { if (timer) clearTimeout(timer); }
      if (!isCurrent(expected) || rpc !== client) throw new RpcClosedError("추가 지시 접수 여부를 확인할 수 없습니다.", true);
      if (optionalRecord(value)?.turnId !== turn) throw new RpcClosedError("추가 지시 응답의 턴이 일치하지 않습니다.", true);
      if (panelSnapshot && panelCurrent()) {
        let saved = true;
        if (preparedBinding) {
          // 접수 후 저장에 실패하면 준비 기록을 보존해 재시작이 이전 작업을 현재로 복원하지 않게 한다.
          preparedBinding = null;
          try { await storeWorkPanelSelection(root, panelSnapshot); }
          catch (error) {
            saved = false;
            if (panelCurrent()) showUnconfirmedWorkPanel(thread, `추가 지시는 접수됐으나 작업 연결을 저장하지 못했습니다. /plan으로 다시 선택하세요. ${String(error)}`);
          }
        }
        if (saved && panelCurrent()) applyWorkPanelSnapshot(panelSnapshot);
      }
      if (activeThreadId === thread && activeTurnId === turn && planWorkIds.length) {
        for (const workId of planWorkIds) requestedDevelopmentWorks.add(workId);
        if (requestedDevelopmentWorks.size > 1 || [...declaredDevelopmentWorks].some(workId => !requestedDevelopmentWorks.has(workId))) {
          publishPlanAmbiguity(turn);
        }
      }
      publish({ kind: "notification", method: "turn/steerAccepted", params });
      return { turnId: turn };
    } catch (error) {
      const uncertain = sent && error instanceof RpcClosedError && error.uncertain;
      if (preparedBinding && uncertain) {
        // 준비 기록은 접수 여부를 알 수 없는 동안에도 이전 작업의 자동 복원을 막는다.
        if (panelSelected()) showUnconfirmedWorkPanel(thread, "추가 지시의 작업 전환 접수를 확인하지 못했습니다. /plan으로 작업을 다시 선택하세요.");
      } else if (preparedBinding) {
        try { await restoreWorkPanelBinding(root, thread, preparedBinding.previous); }
        catch (restoreError) {
          if (panelSelected()) showUnconfirmedWorkPanel(thread, `기존 작업 연결을 복원하지 못했습니다. /plan으로 다시 선택하세요. ${String(restoreError)}`);
        }
      }
      if (isCurrent(expected) && activeThreadId === thread) {
        if (uncertain && rpc === client && activeTurnId === turn && planWorkIds.some(workId => !requestedDevelopmentWorks.has(workId))) {
          publishPlanAmbiguity(turn, "steer_uncertain");
        }
        publish({ kind: "notification", method: uncertain ? "turn/steerUncertain" : "turn/steerFailed", params: { ...params, message: String(error) } });
      }
      throw error;
    } finally {
      if (planDecision) {
        if (pendingPlanSteer === planDecision) pendingPlanSteer = null;
        releasePlanSteer();
      }
      steering = false;
    }
  });
  handle("turn:interrupt", async (_event, expected: unknown, threadId: unknown, turnId: unknown) => {
    assertSelection(expected);
    requiredString(threadId, "thread ID"); requiredString(turnId, "turn ID");
    if (threadId !== activeThreadId || turnId !== activeTurnId) throw new Error("현재 실행 중인 턴만 중단할 수 있습니다.");
    if (interruptingTurn !== null) throw new Error("중단 결과를 기다리고 있습니다.");
    interruptingTurn = turnId as string;
    nativeTiming.cancel();
    publish({ kind: "notification", method: "turn/interruptRequested", params: { threadId, turnId } });
    try {
      const client = await connect();
      assertSelection(expected);
      await client.request("turn/interrupt", { threadId, turnId });
      assertSelection(expected);
      publish({ kind: "notification", method: "turn/interruptAcknowledged", params: { threadId, turnId } });
    } catch (error) {
      assertSelection(expected);
      const response = error instanceof RpcResponseError ? optionalRecord(error.response) : null;
      if (interruptingTurn === turnId && response?.code === -32600 && response.message === "no active turn to interrupt") {
        interruptingTurn = null;
      }
      publish({ kind: "notification", method: "turn/interruptUncertain", params: { threadId, turnId, message: String(error) } });
      throw error;
    }
  });
  handle("approval:respond", async (_event, expected: unknown, requestId: unknown, decision: unknown, approvalToken: unknown) => {
    assertSelection(expected);
    validId(requestId);
    if (typeof decision !== "string" || !DECISIONS.has(decision)) throw new Error("Unsupported approval decision");
    const scopedToken = requiredString(approvalToken, "approval token") ;
    const prefix      = `${options.id}:`                                ;
    if (!scopedToken.startsWith(prefix)) throw new Error("다른 대화 탭의 승인 요청입니다.");
    const token  = scopedToken.slice(prefix.length) ;
    const client = rpc                              ;
    await lifecycle.respond(client, requestId, decision, token, () => isCurrent(expected) && rpc === client);
  });
  handle("events:get", (_event, expected: unknown) => { assertSelection(expected); return [...eventLog]; });

  return {
    id: options.id,
    summary,
    workspaceInfo,
    cloneContext: activeProject,
    assertSelection(value: unknown): void { assertSelection(value); },
    readReport: reports.read,
    assertClosable() {
      if (stopping) throw new Error("대화 탭을 닫고 있습니다.");
      assertSubagentWorkIdle(ACTIVE_SUBAGENT_CLOSE_REASON);
      if (goalPending || turnStarting || steering || activeTurnId !== null || switchingConversation || compactTurn || lifecycle.approvalCount > 0) throw new Error("실행 또는 승인 요청이 남아 있습니다. 중단하고 승인 요청을 처리한 뒤 탭을 닫아 주세요.");
    },
    async invoke(channel: string, args: unknown[]): Promise<unknown> {
      if (stopping) throw new Error("대화 탭을 닫고 있습니다.");
      const handler = handlers.get(channel);
      if (!handler) throw new Error("지원하지 않는 세션 요청입니다.");
      try {
        const pending = handler(undefined, ...args);
        options.onChanged();
        return await pending;
      } finally { options.onChanged(); }
    },
    acceptResourceSnapshot(snapshot: ResourceSnapshot): void {
      if (!stopping && snapshot.processEpoch === processEpoch && snapshot.selectionEpoch === selectionEpoch && snapshot.scope.workspaceKey === selection().workspaceKey && snapshot.scope.threadId === activeThreadId) options.onResources({ ...snapshot, sessionId: options.id });
    },
    reportState(root: string, job: NativeReportJob): void {
      const expected = reportSelections.get(JSON.stringify([root, job.threadId, job.turnId]));
      if (expected && workspace === root && isCurrent(expected) && activeThreadId === job.threadId) publish({ kind: "notification", method: "reports/autoState", params: job });
    },
    stop(): Promise<void> {
      if (stopPromise) return stopPromise;
      stopping = true;
      stopWorkPanelWatch();
      sideRequest?.abort();
      if (compactTurn) clearTimeout(compactTurn.timeout);
      nativeTiming.cancel();
      clientToken++;
      rpc          = null                                                                                                                                                                ;
      connecting   = null                                                                                                                                                                ;
      childProcess = null                                                                                                                                                                ;
      stopPromise  = Promise.allSettled([...nativeChildren].map(terminateChild).concat([...childStops.values()])).then(() => Promise.allSettled([...collections])).then(() => undefined) ;
      return stopPromise;
    }
  };
}
