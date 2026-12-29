/**
 * @moduleApi
 * @architecture arch.chat.activity.projection
 * @implements RESP-CHAT-ACTIVITY-PROJECTION
 */
import { hookStartTime, eventsBySequence, mergeRetainedEvents, type AppEvent, type TransportState } from "../../contracts/model/events";
import { identifyWwwArtifact, referencedWwwArtifacts, type WwwArtifact } from "./www-activity";
import { integer, list, nativeDocumentReads, nativeHookRun, nativeItemOutcome, nativeToolLabel, record, status, text, type ActivityStatus } from "./resources/native-event";
import { createTurnUsage, mergeAccountLimits, type LimitBucket, type UsageBreakdown } from "./resources/quota";

export { countFailedMcpCalls, type ActivityStatus } from "./resources/native-event";
export type { LimitBucket, LimitWindow, UsageBreakdown } from "./resources/quota";

export interface ActivityEntry {
  id          : string                                                                                          ;
  kind        : "role" | "skill" | "hook" | "command" | "tool" | "files" | "answer" | "model" | "compaction" | "request" | "progress" ;
  label       : string                                                                                          ;
  description : string | null                                                                                   ;
  status      : ActivityStatus                                                                                  ;
  at          : string                                                                                          ;
  endedAt     : string | null                                                                                   ;
  durationMs  : number | null                                                                                   ;
  source      : "native" | "request" | "file_read" | "command_reference"                                        ;
  historical?: boolean;
  wwwArtifact?: WwwArtifact;
}
export interface ModelObservation {
  name     : string                    ;
  provider : string | null             ;
  basis    : "configured" | "rerouted" ;
}
export interface PlanStep {
  step   : string                                 ;
  status : "pending" | "inProgress" | "completed" ;
}
export interface ActivityTurn {
  id               : string                        ;
  threadId         : string                        ;
  turnId           : string | null                 ;
  title            : string                        ;
  prompt           : string                        ;
  answer           : string | null                 ;
  status           : ActivityStatus                ;
  startedAt        : string                        ;
  endedAt          : string | null                 ;
  /** Native가 식별한 최초 턴 종료·연결 종료의 수신 순서. */
  endedSeq         : number | null                 ;
  model            : ModelObservation | null       ;
  plan             : PlanStep[]                    ;
  entries          : ActivityEntry[]               ;
  usage            : UsageBreakdown | null         ;
  usageBasis       : "total_delta" | "unavailable" ;
  lastRequestUsage : UsageBreakdown | null         ;
  usageSeries      : number[]                      ;
  lastActivityAt: string;
  historical: boolean;
}
export interface NativeActivityProjection {
  threadId         : string | null         ;
  turns            : ActivityTurn[]        ;
  sessionEntries   : ActivityEntry[]       ;
  usage            : UsageBreakdown | null ;
  limits           : LimitBucket[]         ;
  historyTruncated : boolean               ;
  updatedAt        : string | null         ;
  transport: TransportState;
  protocolWarning: { at: string; message: string } | null;
}

function entry(entries: ActivityEntry[], id: string, kind: ActivityEntry["kind"], label: string, at: string): ActivityEntry {
  const previous = entries.find((item) => item.id === id);
  if (previous) return previous;
  const created: ActivityEntry = {
    id                      ,
    kind                    ,
    label                   ,
    description : null      ,
    status      : "running" ,
    at                      ,
    endedAt    : null ,
    durationMs : null ,
    source     : "native"
  };
  entries.push(created);
  return created;
}
function finish(item: ActivityEntry, next: ActivityStatus, at: string, duration: unknown): void {
  if (item.endedAt && (next === "running" || next === "pending")) return;
  item.status = next;
  if (next !== "running" && next !== "pending") item.endedAt = at;
  item.durationMs = integer(duration) ?? item.durationMs;
  if ((item.kind === "skill" || item.kind === "role") && item.source === "file_read") {
    const name = item.wwwArtifact?.id ?? "SKILL.md";
    item.label = next === "completed" ? `${name} 읽기 확인`
      : next === "failed" ? `${name} 읽기 실패`
      : next === "running" ? `${name} 읽는 중`
      : next === "interrupted" ? `${name} 읽기 중단`
      : `${name} 읽기 결과 미확인`;
  }
}

function refreshAnswer(turn: ActivityTurn) {
  turn.answer = turn.entries.filter(row => row.kind === "answer").map(row => row.description ?? "").join("\n");
}

function activityLabel(item: Record<string, unknown>): { kind: ActivityEntry["kind"]; label: string } | null {
  switch (item.type) {
    case "commandExecution": return { kind: "command", label: text(item.command) || "명령 실행" };
    case "fileChange": return { kind: "files", label: "파일 변경" };
    case "contextCompaction": return { kind: "compaction", label: "컨텍스트 압축" };
    case "agentMessage":
      if (item.phase === "analysis" || item.phase === "reasoning") return null;
      if (item.phase === "commentary") return { kind: "progress", label: "진행 설명" };
      return { kind: "answer", label: "답변 작성" };
    default: {
      const label = nativeToolLabel(item);
      return label === null ? null : { kind: "tool", label };
    }
  }
}

function closeHistoricalTurns(turns: ActivityTurn[]) {
  for (const turn of turns) {
    if (!turn.historical) continue;
    if (!turn.endedAt) {
      turn.status = "unknown";
      turn.endedAt = turn.lastActivityAt;
    }
    for (const activity of turn.entries) {
      if (activity.status === "running" || activity.status === "blocked") finish(activity, "unknown", turn.lastActivityAt, null);
    }
  }
}

/** 서버 사건만 투영하며 reasoning 텍스트와 도구 출력 본문은 보관하지 않는다. */
export function projectNativeActivity(events: readonly AppEvent[], selectedThreadId?: string | null, workspacePath?: string, retainedEvents: readonly AppEvent[] = []): NativeActivityProjection {
  const sorted = eventsBySequence(events);

  const restored = sorted.find((event) => event.method === "conversation/restored" && event.historical);

  const historyTruncated = restored ? record(restored.params).complete !== true : (sorted[0]?.seq ?? 1) > 1;

  const turns          : ActivityTurn[]  = [] ;
  const sessionEntries : ActivityEntry[] = [] ;
  const limits         : LimitBucket[]   = [] ;

  const models             = new Map<string, ModelObservation>()            ;
  const tokens = createTurnUsage(turns, historyTruncated);
  const settledTurns = new Set<ActivityTurn>();
  const disconnectedTurns = new Set<ActivityTurn>();
  const observedMessages = new Set<ActivityEntry>();
  const completedMessages = new Set<ActivityEntry>();
  const hookStartedAt = new Map<ActivityEntry, number | null>();
  const suspendedTurns = new Map<ActivityTurn, string>();
  const definitiveCompletions = new Map<ActivityTurn, Set<string>>();
  const turnScopes = new Map<string, string>();
  // 연속된 사건은 대개 같은 연결에서 온다. 범위가 바뀔 때만 식별값을 직렬화한다.
  let previousScope: Record<string, unknown> = {};
  let scopeKey = "";
  function eventScope(event: AppEvent): string {
    const fields = record(event);
    if (fields.connectionGeneration === previousScope.connectionGeneration
      && fields.processEpoch === previousScope.processEpoch
      && fields.sessionId === previousScope.sessionId
      && fields.workspaceKey === previousScope.workspaceKey
      && fields.selectionEpoch === previousScope.selectionEpoch) return scopeKey;
    const identity = [fields.connectionGeneration, fields.processEpoch, fields.sessionId, fields.workspaceKey, fields.selectionEpoch];
    previousScope = fields;
    scopeKey = identity.some(field => field != null) ? JSON.stringify(identity) : "";
    return scopeKey;
  }
  const progressScopes = new Map<ActivityEntry, string>();

  const requests       = new Map<string, ActivityTurn>()         ;
  const approvals      = new Map<string, ActivityTurn>()         ;
  const sessionThreads = new Map<ActivityEntry, string | null>() ;
  const seen           = new Set<number>()                       ;

  let activeThread : string | null = selectedThreadId ?? null ;
  let updatedAt    : string | null = null                     ;

  let transport: TransportState = "disconnected";
  let protocolWarning: NativeActivityProjection["protocolWarning"] = null;

  // 같은 턴 ID가 여러 스레드에 나타나면 소속이 없는 사건은 연결하지 않는다.
  const owners = new Map<string, Map<string, ActivityTurn>>();

  function bindTurn(turn: ActivityTurn, turnId: string) {
    const threads = owners.get(turnId) ?? new Map<string, ActivityTurn>();
    threads.set(turn.threadId, turn);
    owners.set(turnId, threads);
    turn.turnId = turnId;
  }

  function unbindTurn(turn: ActivityTurn) {
    if (!turn.turnId) return;
    const threads = owners.get(turn.turnId);
    threads?.delete(turn.threadId);
    if (!threads?.size) owners.delete(turn.turnId);
  }

  function create(threadId: string, turnId: string | null, at: string, id: string, historical = false): ActivityTurn {
    const turn: ActivityTurn = {
      id       ,
      threadId ,
      turnId   ,
      title            : "답변 턴"                    ,
      prompt           : ""                           ,
      answer           : null                         ,
      status           : "running"                    ,
      startedAt        : at                           ,
      endedAt          : null                         ,
      endedSeq         : null                         ,
      model            : models.get(threadId) ?? null ,
      plan             : []                           ,
      entries          : []                           ,
      usage            : null                         ,
      usageBasis       : "unavailable"                ,
      lastRequestUsage : null                         ,
      usageSeries      : []                           ,
      lastActivityAt: at,
      historical,
    };
    tokens.begin(turn);
    turns.push(turn);
    if (turnId) bindTurn(turn, turnId);
    return turn;
  }
  function locate(threadId: string, turnId: string, at: string, historical = false): ActivityTurn | undefined {
    if (!threadId || !turnId) return undefined;
    const turn = owners.get(turnId)?.get(threadId)
      ?? create(threadId, turnId, at, `${threadId}:${turnId}`, historical);
    if (!turn.endedAt) turn.lastActivityAt = at;
    if (!historical && !turn.endedAt) turn.historical = false;
    return turn;
  }

  function resolveEvent(event: AppEvent) {
    const data     = record(event.params)                                                           ;
    const item     = record(data.item)                                                              ;
    const turnData = record(data.turn)                                                              ;
    let threadId   = text(data.threadId) || text(turnData.threadId) || text(record(data.thread).id) ;
    const turnId   = text(data.turnId) || text(turnData.id)                                         ;
    if (!threadId && turnId) {
      const matches = owners.get(turnId);
      if (matches?.size === 1) threadId = matches.keys().next().value ?? "";
    }
    if (threadId && turnId) {
      const owner = JSON.stringify([threadId, turnId]);
      const scope = eventScope(event);
      const turnScope = turnScopes.get(owner);
      if (turnScope !== undefined && turnScope !== scope) return null;
      if (turnScope === undefined && (event.historical || (event.method === "turn/started" && scope))) {
        turnScopes.set(owner, scope);
      }
    }
    return { event, data, item, turnData, threadId, turnId };
  }
  type Observation = NonNullable<ReturnType<typeof resolveEvent>>;

  function applyApproval({ event, data }: Observation, approvalId: string) {
    const owner    = approvals.get(approvalId)                           ;
    const approval = owner?.entries.find((row) => row.id === approvalId) ;
    if (owner && approval) {
      if (!owner.endedAt) owner.lastActivityAt = event.at;
      if (event.method === "approval/responding") approval.description = "응답 전송 중";
      if (event.method === "approval/responded") {
        finish(approval, "completed", event.at, null);
        approval.description = text(data.decision) || "응답 전송됨";
        if (owner.status === "blocked" && !owner.endedAt && !owner.entries.some((row) => row.kind === "request" && row.status === "blocked")) owner.status = "running";
      }
      if (event.method === "approval/uncertain") {
        finish(approval, "unknown", event.at, null);
        if (owner.status === "blocked" && !owner.endedAt) owner.status = "unknown";
      }
    }
  }

  function applyStart({ event, data, threadId, turnId }: Observation): boolean {
    const requestId = text(data.clientRequestId);
    if (event.method === "turn/userPrompt" && threadId) {
      const requestKey = `${threadId}:${requestId || event.seq}`;
      if (!requests.has(requestKey)) {
        const turn = create(threadId, null, event.at, requestKey, event.historical === true);
        turn.prompt = text(data.text)                       ;
        turn.title  = turn.prompt.slice(0, 72) || "답변 턴" ;
        turn.status = "pending"                             ;
        requests.set(requestKey, turn);
      }
      return true;
    }
    if (event.method === "turn/startAccepted" && threadId && turnId) {
      const pending  = requests.get(`${threadId}:${requestId}`);
      const existing = owners.get(turnId)?.get(threadId);
      if (pending && existing && existing !== pending) {
        tokens.mergePending(pending, existing);
        if (!existing.prompt) {
          existing.prompt = pending.prompt;
          existing.title = pending.title;
        }
        // 이미 수락된 턴이 재병합되면 같은 객체를 가리키던 다른 요청도 해제한다.
        if (pending.turnId) {
          for (const [key, turn] of requests) if (turn === pending) requests.delete(key);
          unbindTurn(pending);
        }
        requests.set(`${threadId}:${requestId}`, existing);
        const index = turns.indexOf(pending);
        if (index >= 0) turns.splice(index, 1);
      } else if (pending) {
        unbindTurn(pending);
        bindTurn(pending, turnId);
        if (!pending.endedAt) pending.lastActivityAt = event.at;
      } else locate(threadId, turnId, event.at, event.historical === true);
      return true;
    }
    if (event.method === "turn/startFailed") {
      const pending = requests.get(`${threadId}:${requestId}`);
      if (pending && pending.turnId === null) {
        pending.status = "failed";
        pending.endedAt = event.at;
        pending.endedSeq ??= event.seq;
      }
      return true;
    }
    return false;
  }

  function closeTransport(event: AppEvent) {
    transport = "closed";
    suspendedTurns.clear();
    for (const turn of turns) {
      disconnectedTurns.add(turn);
      if (!turn.endedAt) {
        turn.endedSeq ??= event.seq;
        turn.lastActivityAt = event.at;
        turn.status = "unknown";
        turn.endedAt = event.at;
      }
      for (const item of turn.entries) if (item.status === "running" || item.status === "pending" || item.status === "blocked") finish(item, "unknown", event.at, null);
    }
    for (const item of sessionEntries) if (item.status === "running") finish(item, "unknown", event.at, null);
  }

  function restartHook(target: ActivityEntry[], hook: ActivityEntry, previousTime: number | null, threadId: string | null, at: string) {
    if (hook.status === "failed") {
      const priorFailure = { ...hook, id: `retained-hook-failure:${JSON.stringify([hook.id, previousTime])}` };
      target.splice(target.indexOf(hook), 1, priorFailure);
      target.push(hook);
      if (target === sessionEntries) sessionThreads.set(priorFailure, threadId || null);
    }
    hook.at = at;
    hook.endedAt = null;
    hook.durationMs = null;
  }

  function observeHook({ event, data, threadId, turnId }: Observation) {
    const run = nativeHookRun(data);
    if (!run) return;
    const runId = text(run.id);
    const owner = threadId && turnId ? locate(threadId, turnId, event.at, event.historical === true) : undefined;
    const target = threadId && turnId ? owner?.entries : sessionEntries;
    if (!target) return;
    const hook = entry(target, `hook:${threadId}:${turnId}:${runId}`, "hook", text(run.eventName) || "Hook", event.at);
    const startedAt = hookStartTime(run.startedAt);
    const previousTime = hookStartedAt.get(hook) ?? null;
    const newerStart = startedAt !== null && previousTime !== null && startedAt > previousTime;
    if (hookStartedAt.has(hook)) {
      if (event.historical && !hook.historical) return;
      if (previousTime !== null && (startedAt === null || startedAt < previousTime)) return;
      // handler ID는 호출 ID가 아니다. 시각이 없는 완료 후 시작은 재전송과 구분할 수 없다.
      if (event.method === "hook/started" && !newerStart) return;
      if (newerStart) {
        restartHook(target, hook, previousTime, threadId, event.at);
      }
    }
    hookStartedAt.set(hook, startedAt);
    if (target === sessionEntries) sessionThreads.set(hook, threadId || null);
    hook.historical = event.historical === true;
    const messages = list(run.entries).map(record).filter((output) => ["error", "warning", "stop"].includes(text(output.kind))).slice(0, 4).map((output) => text(output.text).slice(0, 800));
    const trustRequired = messages.some((message) => message.includes("hook approval required"));
    const details = [trustRequired ? "플러그인 변경으로 신뢰 검토 필요 · Hook 실행 전 차단" : "", text(run.sourcePath).slice(0, 500), text(run.statusMessage).slice(0, 800), ...messages].filter(Boolean);
    const outcome = status(run.status);
    if (hook.status === "failed" && !newerStart) {
      if (outcome === "failed" && details.length) {
        const retained = (hook.description ?? "").split("\n").filter(Boolean);
        hook.description = [...new Set([...retained, ...details])].join("\n").slice(0, 5000);
      }
      return;
    }
    hook.description = details.join("\n") || null;
    const closedStart = event.method === "hook/started" && (transport === "closed" || owner?.endedSeq != null || !!owner?.endedAt);
    finish(hook, (event.historical || closedStart) && outcome === "running" ? "unknown" : outcome, event.at, run.durationMs);
  }

  function applySession(observation: Observation, approvalId: string | null): boolean {
    const { event, data, threadId } = observation;
    if (event.method === "account/rateLimits/updated" || event.method === "account/rateLimits/read") {
      mergeAccountLimits(limits, data);
      return true;
    }
    if (event.method === "thread/configured" && threadId) {
      const name = text(data.model);
      if (name) models.set(threadId, { name, provider: text(data.modelProvider) || null, basis: "configured" });
      if (data.isNew === true) tokens.startThread(threadId);
      return true;
    }
    if (event.method === "transport/connected") {
      transport = "connected";
      return true;
    }
    if (event.method === "transport/status") {
      const state = data.state;
      if (state === "connected" || state === "closed" || state === "error" || state === "disconnected") transport = state;
      return true;
    }
    if (event.method.startsWith("approval/") && approvalId) {
      applyApproval(observation, approvalId);
      return true;
    }
    if (applyStart(observation)) return true;
    if (event.method === "transport/error") {
      protocolWarning = { at: event.at, message: text(data.message).slice(0, 500) || "프로토콜 경고" };
      return true;
    }
    if (event.method === "transport/closed") {
      closeTransport(event);
      return true;
    }
    if (event.method === "hook/started" || event.method === "hook/completed") {
      observeHook(observation);
      return true;
    }
    return false;
  }

  function resumeTurn(turn: ActivityTurn, event: AppEvent) {
    if (event.method === "turn/started" && !event.historical && transport !== "closed" && !disconnectedTurns.has(turn) && suspendedTurns.get(turn) === eventScope(event)) {
      suspendedTurns.delete(turn);
      turn.endedAt = null;
      turn.endedSeq = null;
      turn.historical = false;
      turn.lastActivityAt = event.at;
      for (const activity of turn.entries) if (!definitiveCompletions.get(turn)?.has(activity.id)) completedMessages.delete(activity);
    }
  }

  function acceptProgress(turn: ActivityTurn, { event, item, data }: Observation): boolean {
    const definitiveMessageId = event.method === "item/completed" && item.type === "agentMessage"
      && (!event.historical || (typeof item.completedAtMs === "number" && Number.isSafeInteger(item.completedAtMs)))
      ? text(item.id) : "";
    const commentary = item.type === "agentMessage" && item.phase === "commentary";
    const progressEvent = event.method === "turn/plan/updated"
      || (event.method === "item/agentMessage/delta" && data.phase === "commentary")
      || ((event.method === "item/started" || event.method === "item/completed") && commentary);
    const endedProgress = progressEvent && (turn.endedAt !== null || turn.endedSeq !== null);
    if (endedProgress && !suspendedTurns.has(turn)) {
      // 실시간 종료와 복원 이력의 합성 정지를 구분한다.
      if (turn.historical || !definitiveMessageId || !commentary || typeof item.text !== "string") return false;
      const existing = turn.entries.find(row => row.id === `item:${definitiveMessageId}` && row.kind === "progress");
      if (!existing || progressScopes.get(existing) !== eventScope(event) || definitiveCompletions.get(turn)?.has(existing.id)) return false;
    }
    if (definitiveMessageId) {
      const completed = definitiveCompletions.get(turn) ?? new Set<string>();
      completed.add(`item:${definitiveMessageId}`);
      definitiveCompletions.set(turn, completed);
    }
    return !endedProgress || !suspendedTurns.has(turn);
  }

  function completeTurn(turn: ActivityTurn, event: AppEvent, turnData: Observation["turnData"]) {
    if (settledTurns.has(turn)) return false;
    const outcome = turnData.status === "completed" || turnData.status === "failed" || turnData.status === "interrupted" ? turnData.status : "unknown";
    if (outcome === "unknown" && event.historical && turn.endedSeq !== null) return false;
    if (outcome !== "unknown") { settledTurns.add(turn); suspendedTurns.delete(turn); }
    else if (event.historical) suspendedTurns.set(turn, eventScope(event));
    turn.endedSeq ??= event.seq;
    turn.status = outcome;
    turn.endedAt = event.at;
    for (const item of turn.entries) {
      if (item.status === "running" || item.status === "pending" || item.status === "blocked") {
        const outcome = item.kind === "request" && turn.status === "failed" ? "failed" : "unknown";
        finish(item, outcome, event.at, null);
      }
    }
    return true;
  }

  function applyTurn(turn: ActivityTurn, { event, data, turnData }: Observation, approvalId: string | null): boolean {
    if (event.method === "turn/started" && !turn.endedAt) turn.status = "running";
    if (event.method === "turn/completed") {
      if (!completeTurn(turn, event, turnData)) return false;
    }
    if (event.method === "turn/plan/updated") {
      turn.plan = list(data.plan).flatMap((value): PlanStep[] => {
        const row   = record(value)  ;
        const step  = text(row.step) ;
        const state = row.status     ;
        return step && (state === "pending" || state === "inProgress" || state === "completed") ? [{ step, status: state }] : [];
      });
    }
    if (event.method === "model/rerouted") {
      const name = text(data.toModel);
      if (name) {
        turn.model = { name, provider: turn.model?.provider ?? null, basis: "rerouted" };
        finish(entry(turn.entries, `model:${event.seq}`, "model", name, event.at), "completed", event.at, null);
      }
    }
    if (event.method === "thread/tokenUsage/updated" && !tokens.observe(turn, data.tokenUsage)) return false;
    if (event.kind === "request" && approvalId && !approvals.has(approvalId)) {
      const approval = entry(turn.entries, approvalId, "request", "사용자 승인 요청", event.at);
      approval.status  = turn.endedAt ? "unknown" : "blocked" ;
      approval.endedAt = turn.endedAt                         ;
      approval.source  = "request"                            ;
      approvals.set(approvalId, turn);
      if (!turn.endedAt && (turn.status === "running" || turn.status === "pending")) turn.status = "blocked";
    }
    return true;
  }

  function appendDelta(turn: ActivityTurn, { event, data }: Observation, itemId: string) {
    if (definitiveCompletions.get(turn)?.has(`item:${itemId}`)) return;
    if (data.phase === "analysis" || data.phase === "reasoning") return;
    if (data.phase === "commentary") {
      const progress = entry(turn.entries, `item:${itemId}`, "progress", "진행 설명", event.at);
      if (!progressScopes.has(progress)) progressScopes.set(progress, eventScope(event));
      if (!completedMessages.has(progress)) {
        progress.description = (progress.description ?? "") + text(data.delta);
        progress.status = "running";
        progress.endedAt = null;
        observedMessages.add(progress);
      }
      return;
    }
    if (turn.endedAt || turn.endedSeq !== null) return;
    const answer = entry(turn.entries, `item:${itemId}`, "answer", "답변 작성", event.at);
    if (completedMessages.has(answer)) return;
    answer.description = (answer.description ?? "") + text(data.delta);
    observedMessages.add(answer);
    refreshAnswer(turn);
  }

  function observeSkillRequest(turn: ActivityTurn, { item, event }: Observation, itemId: string) {
    for (const value of list(item.content)) {
      const input = record(value);
      if (input.type !== "skill" || !text(input.name)) continue;
      const skill = entry(turn.entries, `skill-request:${itemId}:${text(input.path) || text(input.name)}`, "skill", text(input.name), event.at);
      const inputPath = text(input.path);
      const artifact = identifyWwwArtifact(/[\\/]SKILL\.md$/.test(inputPath) ? inputPath : `${inputPath.replace(/[\\/]$/, "")}/SKILL.md`, workspacePath);
      if (artifact?.kind === "skill") skill.wwwArtifact = artifact;
      skill.description = "명시적 Skill 요청" ;
      skill.source      = "request"           ;
      skill.status      = "pending"           ;
    }
  }

  function observeCommandDocuments(turn: ActivityTurn, { item, event }: Observation, itemId: string, activity: ActivityEntry) {
    const complete = event.method === "item/completed";
    for (const { path, artifact } of nativeDocumentReads(item, workspacePath)) {
      const kind = artifact?.kind === "role" ? "role" : "skill";
      const document = entry(turn.entries, `${kind}-read:${itemId}:${path}`, kind, `${artifact?.id ?? "SKILL.md"} 읽는 중`, event.at);
      document.description = path;
      document.source = "file_read";
      document.historical = event.historical === true;
      if (artifact) document.wwwArtifact = artifact;
    }
    for (const document of turn.entries) {
      if (document.source !== "file_read" || !(document.id.startsWith(`skill-read:${itemId}:`) || document.id.startsWith(`role-read:${itemId}:`))) continue;
      if (complete || !document.endedAt) finish(document, activity.status, event.at, null);
    }
    for (const artifact of referencedWwwArtifacts(text(item.command), workspacePath, text(item.cwd))) {
      if (turn.entries.some((row) => row.source === "file_read" && row.wwwArtifact?.id === artifact.id && (row.id.startsWith(`skill-read:${itemId}:`) || row.id.startsWith(`role-read:${itemId}:`)))) continue;
      const reference = entry(turn.entries, `www-reference:${itemId}:${artifact.id}`, artifact.kind, `${artifact.id} 읽기 명령 관측`, event.at);
      reference.wwwArtifact = artifact;
      reference.source = "command_reference";
      reference.historical = event.historical === true;
      reference.description = `${artifact.path}\n명령의 문서 참조만 관측했습니다. 개별 문서 읽기·적용은 확인되지 않았습니다.`;
    }
    for (const reference of turn.entries) {
      if (reference.source !== "command_reference" || !reference.id.startsWith(`www-reference:${itemId}:`)) continue;
      if (complete || !reference.endedAt) finish(reference, activity.status, event.at, null);
    }
  }

  function updateMessage(activity: ActivityEntry, item: Observation["item"], complete: boolean) {
    if (typeof item.text === "string") {
      activity.description = item.text;
      observedMessages.add(activity);
    }
    if (complete) {
      observedMessages.add(activity);
      completedMessages.add(activity);
    }
  }

  function applyItem(turn: ActivityTurn, observation: Observation) {
    const { event, data, item } = observation;
    const itemId = text(item.id) || text(data.itemId);
    if (!itemId) return;
    if (event.method === "item/agentMessage/delta") return appendDelta(turn, observation, itemId);
    if (event.method !== "item/started" && event.method !== "item/completed") return;
    const complete = event.method === "item/completed" ;
    if (!complete && (turn.endedAt || turn.endedSeq !== null || transport === "closed")) return;
    if (item.type === "userMessage") return observeSkillRequest(turn, observation, itemId);
    const descriptor = activityLabel(item);
    if (!descriptor) return;
    const { kind, label } = descriptor;
    const activity = entry(turn.entries, `item:${itemId}`, kind, label, event.at);
    if (kind === "progress" && !progressScopes.has(activity)) progressScopes.set(activity, eventScope(event));
    if ((kind === "progress" || kind === "answer") && !complete && observedMessages.has(activity)) return;
    activity.label = label;
    if (kind === "progress" || kind === "answer") updateMessage(activity, item, complete);
    if (kind === "answer") refreshAnswer(turn);
    if (complete) {
      let outcome = nativeItemOutcome(item, true);
      if (kind === "answer" || kind === "compaction" || kind === "progress") outcome = "completed";
      if (item.success === false || item.error) outcome = "failed";
      finish(activity, outcome, event.at, item.durationMs);
    }
    if (kind === "command") observeCommandDocuments(turn, observation, itemId, activity);
  }

  for (const event of mergeRetainedEvents(sorted, retainedEvents)) {
    if (seen.has(event.seq)) continue;
    seen.add(event.seq);
    updatedAt = event.at;
    const observation = resolveEvent(event);
    if (!observation) continue;
    const { threadId, turnId } = observation;
    if (threadId) activeThread = threadId;
    const approvalId = event.requestId === undefined ? null : `request:${typeof event.requestId}:${event.requestId}` ;
    if (applySession(observation, approvalId)) continue;
    if (!threadId || !turnId) continue;
    const turn = locate(threadId, turnId, event.at, event.historical === true);
    if (!turn) continue;
    resumeTurn(turn, event);
    if (!acceptProgress(turn, observation)) continue;
    if (!applyTurn(turn, observation, approvalId)) continue;
    applyItem(turn, observation);
  }
  closeHistoricalTurns(turns);
  const threadId               = selectedThreadId ?? activeThread                                                                                 ;
  const selectedSessionEntries = sessionEntries.filter((item) => !threadId || !sessionThreads.get(item) || sessionThreads.get(item) === threadId) ;
  return { threadId, turns: turns.filter((turn) => !threadId || turn.threadId === threadId), sessionEntries: selectedSessionEntries, usage: threadId ? tokens.total(threadId) : null, limits, historyTruncated, updatedAt, transport, protocolWarning };
}
