/**
 * @moduleApi
 * @architecture arch.chat.activity.catalog
 * @implements RESP-CHAT-ACTIVITY-CATALOG
 */
import type { AppEvent, TransportState } from "../../contracts/model/events";
import { absolutePath, hookCatalog, list, newer, normalizedPath, record, skillCatalog, text } from "./sidebar/catalog";
import type { CatalogSnapshot, HookCatalogItem, HookTrustStatus, SkillCatalogItem } from "./sidebar/catalog";
import { beginActivityLifecycle, createActivityLifecycle, type ActivityLifecycleState } from "./sidebar/lifecycle";
import { orderedEvents, type ActivitySnapshotBatch } from "./sidebar/snapshot";

export { parseHooksListResponse, parseSkillsListResponse } from "./sidebar/catalog";
export { ActivitySnapshotBoundary, type ActivitySnapshotBatch } from "./sidebar/snapshot";

type ActivitySidebarKind = "skill" | "hook";

export interface ActivitySidebarRow {
  id                : string                 ;
  kind              : ActivitySidebarKind    ;
  label             : string                 ;
  detail            : string | null          ;
  catalogued        : boolean                ;
  enabled           : boolean                ;
  trustStatus?      : HookTrustStatus | null ;
  lastActivityAt    : string | null          ;
  lastActivitySeq   : number | null          ;
  lastActivityLabel : "읽기" | "시작" | null ;
}

interface ActivitySidebarPulse {
  id    : string ;
  seq   : number ;
  rowId : string ;
}

interface ActivitySidebarProjection {
  skills           : ActivitySidebarRow[]   ;
  hooks            : ActivitySidebarRow[]   ;
  skillsComplete   : boolean                ;
  hooksComplete    : boolean                ;
  pulses           : ActivitySidebarPulse[] ;
  transport        : TransportState         ;
  historyTruncated : boolean                ;
}

interface ActivityObservation {
  threadId : string              ;
  kind     : ActivitySidebarKind ;
  identity : string              ;
  at       : string              ;
  seq      : number              ;
  label    : "읽기" | "시작"     ;
}

export interface ActivitySidebarState extends ActivityLifecycleState {
  skillsCatalog       : CatalogSnapshot<SkillCatalogItem> | null      ;
  workspaceHooks      : CatalogSnapshot<HookCatalogItem> | null       ;
  threadHooks         : Map<string, CatalogSnapshot<HookCatalogItem>> ;
  observations        : Map<string, ActivityObservation>              ;
  pulses              : ActivityObservation[]                         ;
  processedThrough    : number                                        ;
  connectionGeneration : number | null                                 ;
  transportThrough     : number                                        ;
  transport           : TransportState                                ;
  historyTruncated    : boolean                                       ;
}

interface ActivitySidebarUpdateOptions {
  /** true이면 이 입력에서 새로 확인한 활동을 UI 반응 후보로 남긴다. */
  emitPulses?      : boolean;
  /** true이면 입력을 복원 snapshot으로 보고 절단 여부를 계산한다. */
  historySnapshot? : boolean;
  /** snapshot 경계의 낮은 seq도 정확한 활동 key와 handler 전이 순서로 판별한다. */
  reconcileEarlierSequence? : boolean;
}

const MAX_PULSES = 512;
const MAX_OBSERVATIONS = 512;
const MAX_THREAD_CATALOGS = 32;

/** UI의 수신 cursor. 전송 seq와 독립적으로, 보존된 pulse 상한만큼의 식별자만 기억한다. */
export function consumeActivitySidebarPulses(pulses: readonly ActivitySidebarPulse[], seen: Set<string>, retained?: ActivitySidebarState["pulses"]): ActivitySidebarPulse[] {
  const fresh = pulses.filter((pulse) => !seen.has(pulse.id));
  // 다른 thread의 보존 pulse도 통과한 것으로 표시해 선택 전환으로 과거 반응을 재생하지 않는다.
  const ids = retained ? retained.map(activityPulseId) : pulses.map((pulse) => pulse.id);
  for (const id of ids) {
    if (seen.has(id)) continue;
    seen.add(id);
    if (seen.size > MAX_PULSES) {
      const oldest = seen.values().next().value;
      if (oldest !== undefined) seen.delete(oldest);
    }
  }
  return fresh;
}

function skillName(path: string): string {
  const segments = path.split("/").filter(Boolean);
  return segments.at(-2) || "감지된 Skill";
}

function observationKey(threadId: string, kind: ActivitySidebarKind, identity: string): string {
  return `${threadId}\u0000${kind}\u0000${identity}`;
}

function activityPulseId(pulse: ActivityObservation): string {
  return `${pulse.threadId}\u0000${pulse.kind}\u0000${pulse.identity}\u0000${pulse.seq}`;
}

function hookTuple(eventName: unknown, sourcePath: unknown, displayOrder: unknown, handlerType: unknown): string {
  return [text(eventName), normalizedPath(sourcePath), String(displayOrder), text(handlerType)].join("\u0000");
}

function setRecent<Key, Value>(values: Map<Key, Value>, key: Key, value: Value, maximum: number): void {
  values.delete(key);
  values.set(key, value);
  while (values.size > maximum) {
    const oldest = values.keys().next().value as Key | undefined;
    if (oldest === undefined) break;
    values.delete(oldest);
  }
}

function cloneState(state: ActivitySidebarState): ActivitySidebarState {
  return {
    ...state,
    threadHooks      : new Map(state.threadHooks),
    observations     : new Map(state.observations),
    pulses           : [...state.pulses],
  };
}

export function createActivitySidebarState(): ActivitySidebarState {
  return {
    skillsCatalog        : null,
    workspaceHooks       : null,
    threadHooks          : new Map(),
    observations         : new Map(),
    pulses               : [],
    processedThrough     : 0,
    ...createActivityLifecycle(),
    connectionGeneration : null,
    transportThrough     : 0,
    transport            : "disconnected",
    historyTruncated     : false,
  };
}

function observe(state: ActivitySidebarState, observation: ActivityObservation, emitPulse: boolean): void {
  const key = observationKey(observation.threadId, observation.kind, observation.identity);
  if ((state.observations.get(key)?.seq ?? -1) < observation.seq) setRecent(state.observations, key, observation, MAX_OBSERVATIONS);
  if (emitPulse) state.pulses.push(observation);
}

export function updateActivitySidebarState(current: ActivitySidebarState, events: readonly AppEvent[], options: ActivitySidebarUpdateOptions = {}): ActivitySidebarState {
  return applyOrderedActivity(current, orderedEvents(events), options);
}

// 상태와 중복 방지 버킷은 한 묶음에 한 번만 복사한다. 복원 여부와 반응은 사건별로 구분한다.
function applyOrderedActivity(
  current: ActivitySidebarState,
  ordered: readonly AppEvent[],
  options: ActivitySidebarUpdateOptions,
  snapshotSequences?: ReadonlySet<number>,
): ActivitySidebarState {
  const state = cloneState(current);
  const lifecycle = beginActivityLifecycle(current);
  const { resetDedupe, remember, hookLifecycle } = lifecycle;
  function updateTransport(event: AppEvent, params: Record<string, unknown>) {
    if (event.method === "transport/connected" || event.method === "transport/status") {
      const explicitGeneration = Number.isSafeInteger(params.connectionGeneration) && Number(params.connectionGeneration) > 0
        ? Number(params.connectionGeneration)
        : null;
      const generation = explicitGeneration ?? (event.method === "transport/connected" ? event.seq : state.connectionGeneration);
      const previousGeneration = state.connectionGeneration;
      if (generation !== null && (previousGeneration === null || generation > previousGeneration)) {
        state.connectionGeneration = generation;
        if (previousGeneration !== null) resetDedupe();
      }
      const currentGeneration = generation === null || state.connectionGeneration === null || generation >= state.connectionGeneration;
      if (currentGeneration && event.seq > state.transportThrough) {
        state.transportThrough = event.seq;
        if (event.method === "transport/connected") state.transport = "connected";
        else if (params.state === "connected" || params.state === "closed" || params.state === "error" || params.state === "disconnected") state.transport = params.state;
      }
    }
    if ((event.method === "transport/closed" || event.method === "transport/error") && event.seq > state.transportThrough) {
      state.transportThrough = event.seq;
      state.transport = event.method === "transport/closed" ? "closed" : "error";
    }
  }

  function observeReads(event: AppEvent, threadId: string, params: Record<string, unknown>, emitPulses: boolean) {
    const item   = record(params.item);
    const itemId = text(item.id);
    if (itemId && item.type === "commandExecution") {
      for (const value of list(item.commandActions)) {
        const action = record(value);
        const rawPath = normalizedPath(action.path);
        const cwd = absolutePath(item.cwd);
        const joined = absolutePath(rawPath) || (cwd ? `${cwd}/${rawPath}` : rawPath);
        const segments: string[] = [];
        for (const segment of joined.split("/")) {
          if (segment === ".") continue;
          if (segment === ".." && segments.length > 1) segments.pop();
          else if (segment !== "..") segments.push(segment);
        }
        const path = segments.join("/");
        if (action.type !== "read" || !/(^|\/)SKILL\.md$/.test(path)) continue;
        const readId = `${threadId}\u0000${text(params.turnId)}\u0000${itemId}\u0000${path}`;
        if (!remember(`read\u0000${readId}`)) continue;
        observe(state, { threadId, kind: "skill", identity: path, at: event.at, seq: event.seq, label: "읽기" }, emitPulses);
      }
    }
  }

  if (options.historySnapshot) {
    const marker = [...ordered].reverse().find(event => event.historical && event.method === "conversation/restored");
    if (marker) state.historyTruncated = record(marker.params).complete !== true;
    else if (ordered[0] && ordered[0].seq > state.processedThrough + 1) state.historyTruncated = true;
  }
  for (const event of ordered) {
    const params = record(event.params);
    const restored = snapshotSequences?.has(event.seq) ?? options.historySnapshot === true;
    const historical = restored || event.historical === true;
    const emitPulses = snapshotSequences ? !historical : options.emitPulses === true;
    if (snapshotSequences && restored) {
      if (event.historical && event.method === "conversation/restored") state.historyTruncated = params.complete !== true;
      else if (event.seq > state.processedThrough + 1) state.historyTruncated = true;
    }
    updateTransport(event, params);
    const skills = skillCatalog(event);
    if (skills && newer(state.skillsCatalog, skills)) state.skillsCatalog = skills;
    const hooks = hookCatalog(event);
    if (hooks?.scope === "workspace" && newer(state.workspaceHooks, hooks.snapshot)) state.workspaceHooks = hooks.snapshot;
    if (hooks?.scope === "thread" && hooks.threadId && newer(state.threadHooks.get(hooks.threadId), hooks.snapshot)) setRecent(state.threadHooks, hooks.threadId, hooks.snapshot, MAX_THREAD_CATALOGS);

    if (event.seq <= state.processedThrough && options.reconcileEarlierSequence !== true) continue;
    state.processedThrough = Math.max(state.processedThrough, event.seq);

    const threadId = text(params.threadId);
    if (event.method === "hook/completed") {
      const runId = text(record(params.run).id);
      if (threadId && runId) hookLifecycle(`hook\u0000${threadId}\u0000${runId}`, record(params.run), text(params.turnId), false, historical, event.seq);
      continue;
    }
    if (event.method === "item/started" && threadId) observeReads(event, threadId, params, emitPulses);
    if (event.method !== "hook/started" || !threadId) continue;
    const run    = record(params.run)          ;
    const runId  = text(run.id)                ;
    const runKey = `${threadId}\u0000${runId}` ;
    if (
         !runId
      || !text(run.eventName)
      || !normalizedPath(run.sourcePath)
      || !text(run.handlerType)
      || typeof run.displayOrder !== "number"
      || !Number.isSafeInteger(run.displayOrder)
      || run.executionMode !== "sync"
      || run.status !== "running"
    ) continue;
    if (!hookLifecycle(`hook\u0000${runKey}`, run, text(params.turnId), true, historical, event.seq)) continue;
    const identity = hookTuple(run.eventName, run.sourcePath, run.displayOrder, run.handlerType);
    observe(state, { threadId, kind: "hook", identity, at: event.at, seq: event.seq, label: "시작" }, emitPulses);
  }
  state.pulses = state.pulses.slice(-MAX_PULSES);
  return { ...state, ...lifecycle.state };
}

/** snapshot에 실제 포함된 사건만 복원하고 큐에만 있는 live 활동은 순번과 관계없이 새 반응으로 적용한다. */
export function updateActivitySidebarSnapshot(current: ActivitySidebarState, batch: ActivitySnapshotBatch): ActivitySidebarState {
  const snapshotSequences = new Set(batch.snapshot.map((event) => event.seq));
  const ordered           = orderedEvents([...batch.snapshot, ...batch.live]);
  if (!ordered.length) return current;
  const start = ordered[0].seq > current.processedThrough + 1 ? { ...current, historyTruncated: true } : current;
  return applyOrderedActivity(start, ordered, { reconcileEarlierSequence: true }, snapshotSequences);
}

function makeSkillRow(item: SkillCatalogItem): ActivitySidebarRow {
  return { id: `skill:${item.path}`, kind: "skill", label: item.name, detail: item.scope || null, catalogued: true, enabled: item.enabled, lastActivityAt: null, lastActivitySeq: null, lastActivityLabel: null };
}

function makeHookRow(item: HookCatalogItem): ActivitySidebarRow {
  return { id: `hook:${item.key}`, kind: "hook", label: item.eventName, detail: item.key, catalogued: true, enabled: item.enabled, trustStatus: item.trustStatus, lastActivityAt: null, lastActivitySeq: null, lastActivityLabel: null };
}

function applyObservation(row: ActivitySidebarRow, observation: ActivityObservation): void {
  row.lastActivityAt    = observation.at    ;
  row.lastActivitySeq   = observation.seq   ;
  row.lastActivityLabel = observation.label ;
}

function observedHookId(tuple: string): string { return `hook-observed:${encodeURIComponent(tuple)}`; }

export function projectActivitySidebarState(state: ActivitySidebarState, selectedThreadId: string | null): ActivitySidebarProjection {
  const emptySkills : CatalogSnapshot<SkillCatalogItem> = { seq: 0, generation: 0, complete: false, items: [] };
  const emptyHooks  : CatalogSnapshot<HookCatalogItem>  = { seq: 0, generation: 0, complete: false, items: [] };

  const skillsSnapshot = state.skillsCatalog ?? emptySkills                                ;
  const threadSnapshot = selectedThreadId ? state.threadHooks.get(selectedThreadId) : null ;
  const hooksSnapshot  = threadSnapshot ?? state.workspaceHooks ?? emptyHooks              ;

  const skills          = new Array<ActivitySidebarRow>()         ;
  const hooks           = new Array<ActivitySidebarRow>()         ;
  const skillsByPath    = new Map<string, ActivitySidebarRow>()   ;
  const hookRowsByTuple = new Map<string, ActivitySidebarRow[]>() ;
  for (const item of skillsSnapshot.items) {
    const row = makeSkillRow(item);
    skills.push(row);
    skillsByPath.set(item.path, row);
  }
  for (const item of hooksSnapshot.items) {
    const row   = makeHookRow(item)                                                             ;
    const tuple = hookTuple(item.eventName, item.sourcePath, item.displayOrder, item.handlerType) ;
    hooks.push(row);
    hookRowsByTuple.set(tuple, [...(hookRowsByTuple.get(tuple) ?? []), row]);
  }
  const observedSkills = new Map<string, ActivitySidebarRow>()                                                                                             ;
  const observedHooks  = new Map<string, ActivitySidebarRow>()                                                                                             ;
  const observations   = [...state.observations.values()].filter((item) => item.threadId === selectedThreadId).sort((left, right) => left.seq - right.seq) ;
  for (const observation of observations) {
    if (observation.kind === "skill") {
      let row = skillsByPath.get(observation.identity) ?? observedSkills.get(observation.identity);
      if (!row) {
        row = { id: `skill:${observation.identity}`, kind: "skill", label: skillName(observation.identity), detail: "감지됨", catalogued: false, enabled: true, lastActivityAt: null, lastActivitySeq: null, lastActivityLabel: null };
        observedSkills.set(observation.identity, row);
        skills.push(row);
      }
      applyObservation(row, observation);
      continue;
    }
    const matches = hookRowsByTuple.get(observation.identity) ?? [];
    let row = matches.length === 1 ? matches.at(0) : observedHooks.get(observation.identity);
    if (!row) {
      const [eventName] = observation.identity.split("\u0000");
      row = { id: observedHookId(observation.identity), kind: "hook", label: eventName || "감지된 Hook", detail: "감지됨", catalogued: false, enabled: true, lastActivityAt: null, lastActivitySeq: null, lastActivityLabel: null };
      observedHooks.set(observation.identity, row);
      hooks.push(row);
    }
    applyObservation(row, observation);
  }
  const pulses = state.pulses.filter((pulse) => pulse.threadId === selectedThreadId).map((pulse) => {
    const id = activityPulseId(pulse);
    if (pulse.kind === "skill") return { id, seq: pulse.seq, rowId: skillsByPath.get(pulse.identity)?.id ?? `skill:${pulse.identity}` };
    const matches = hookRowsByTuple.get(pulse.identity) ?? [];
    const match = matches.length === 1 ? matches.at(0) : null;
    return { id, seq: pulse.seq, rowId: match?.id ?? observedHookId(pulse.identity) };
  });
  return {
    skills,
    hooks,
    skillsComplete   : skillsSnapshot.complete,
    hooksComplete    : hooksSnapshot.complete,
    pulses,
    transport        : state.transport,
    historyTruncated : state.historyTruncated,
  };
}

export function projectActivitySidebar(events: readonly AppEvent[], selectedThreadId: string | null): ActivitySidebarProjection {
  const state = updateActivitySidebarState(createActivitySidebarState(), events, { emitPulses: true, historySnapshot: true });
  return projectActivitySidebarState(state, selectedThreadId);
}
