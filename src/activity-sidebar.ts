/**
 * @architecture arch.chat.activity.catalog
 * @implements RESP-CHAT-ACTIVITY-CATALOG
 */
import type { AppEvent, TransportState } from "./shared";

export type ActivitySidebarKind = "skill" | "hook";
type HookTrustStatus = "managed" | "untrusted" | "trusted" | "modified";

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

export interface ActivitySidebarPulse {
  id    : string ;
  seq   : number ;
  rowId : string ;
}

export interface ActivitySidebarProjection {
  skills           : ActivitySidebarRow[]   ;
  hooks            : ActivitySidebarRow[]   ;
  skillsComplete   : boolean                ;
  hooksComplete    : boolean                ;
  pulses           : ActivitySidebarPulse[] ;
  transport        : TransportState         ;
  historyTruncated : boolean                ;
}

export interface ActivitySkillsListResult {
  complete : boolean           ;
  skills   : SkillCatalogItem[];
}

export interface ActivityHooksListResult {
  complete : boolean          ;
  hooks    : HookCatalogItem[];
}

interface SkillCatalogItem {
  name    : string  ;
  path    : string  ;
  enabled : boolean ;
  scope   : string  ;
}

interface HookCatalogItem {
  key          : string  ;
  eventName    : string  ;
  sourcePath   : string  ;
  displayOrder : number  ;
  handlerType  : string  ;
  enabled      : boolean ;
  source       : string  ;
  trustStatus  : HookTrustStatus | null ;
}

interface RawSkillMetadata extends SkillCatalogItem {
  description : string;
}

interface RawHookMetadata extends HookCatalogItem {
  currentHash : string  ;
  isManaged   : boolean ;
  timeoutSec  : number  ;
  trustStatus : HookTrustStatus ;
  command?    : string  ;
  async?      : boolean ;
  server?     : string  ;
  tool?       : string  ;
}

interface CatalogSnapshot<Item> {
  seq        : number  ;
  generation : number  ;
  complete   : boolean ;
  items      : Item[]  ;
}

interface ActivityObservation {
  threadId : string              ;
  kind     : ActivitySidebarKind ;
  identity : string              ;
  at       : string              ;
  seq      : number              ;
  label    : "읽기" | "시작"     ;
}

interface HookLifecycle {
  seq: number;
  turnId: string;
  startedAt: number | null;
  started: boolean;
  completed: boolean;
  historical: boolean;
}

interface ActivityDedupeIndex {
  buckets : Set<string>[] ;
  size    : number        ;
}

export interface ActivitySidebarState {
  skillsCatalog       : CatalogSnapshot<SkillCatalogItem> | null      ;
  workspaceHooks      : CatalogSnapshot<HookCatalogItem> | null       ;
  threadHooks         : Map<string, CatalogSnapshot<HookCatalogItem>> ;
  observations        : Map<string, ActivityObservation>              ;
  pulses              : ActivityObservation[]                         ;
  processedThrough    : number                                        ;
  dedupe               : ActivityDedupeIndex                          ;
  hookLifecycles       : Map<string, HookLifecycle>[]                  ;
  connectionGeneration : number | null                                 ;
  transportThrough     : number                                        ;
  transport           : TransportState                                ;
  historyTruncated    : boolean                                       ;
}

export interface ActivitySidebarUpdateOptions {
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
const DEDUPE_BUCKETS = 64;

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

// 해시는 버킷을 고르는 데만 쓴다. 중복 판정은 버킷 안의 실제 문자열을 비교하므로 확률적 누락이 없다.
// 각 업데이트는 바뀐 버킷만 복사해 React 이전 state를 변경하지 않는다.

const skillScopes = new Set(["user", "repo", "system", "admin"]);
const hookSources = new Set([
  "system",
  "user",
  "project",
  "mdm",
  "sessionFlags",
  "plugin",
  "cloudRequirements",
  "cloudManagedConfig",
  "legacyManagedConfigFile",
  "legacyManagedConfigMdm",
  "unknown",
]);

function optionalRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : null;
}

function record(value: unknown): Record<string, unknown> { return optionalRecord(value) ?? {}; }
function list(value: unknown): unknown[] { return Array.isArray(value) ? value : []; }
function text(value: unknown): string { return typeof value === "string" ? value : ""; }

function normalizedPath(value: unknown): string {
  return text(value).replaceAll("\\", "/").replace(/\/{2,}/g, "/").replace(/\/$/, "");
}

function absolutePath(value: unknown): string {
  const path = normalizedPath(value);
  return path.startsWith("/") || /^[A-Za-z]:\//.test(path) ? path : "";
}

function skillName(path: string): string {
  const segments = path.split("/").filter(Boolean);
  return segments.at(-2) || "감지된 Skill";
}

function orderedEvents(events: readonly AppEvent[]): AppEvent[] {
  const unique = new Map<number, AppEvent>();
  for (const event of events) if (!unique.has(event.seq)) unique.set(event.seq, event);
  return [...unique.values()].sort((left, right) => left.seq - right.seq);
}

export interface ActivitySnapshotBatch {
  snapshot : AppEvent[] ;
  live     : AppEvent[] ;
}

/** snapshot 요청 중 도착한 live 사건을 같은 seq 경계에서 합치기 위한 renderer 전용 큐다. */
export class ActivitySnapshotBoundary {
  private generation = 0;
  private pending: number | null = null;
  private queued: AppEvent[] = [];

  begin(): number {
    const token = ++this.generation;
    this.pending = token;
    return token;
  }

  queue(event: AppEvent): boolean {
    if (this.pending === null) return false;
    this.queued.push(event);
    return true;
  }

  complete(token: number, snapshot: readonly AppEvent[], live: readonly AppEvent[] = []): ActivitySnapshotBatch | null {
    if (token !== this.pending) return null;
    const batch = { snapshot: [...snapshot], live: orderedEvents([...this.queued, ...live]) };
    this.pending = null;
    this.queued = [];
    return batch;
  }

  fail(token: number, live: readonly AppEvent[] = []): ActivitySnapshotBatch | null {
    return this.complete(token, [], live);
  }

  cancel(token: number): void {
    if (token !== this.pending) return;
    this.pending = null;
    this.queued = [];
  }
}

function validErrors(value: unknown): boolean {
  return Array.isArray(value) && value.every((item) => {
    const error = optionalRecord(item);
    return error !== null && typeof error.message === "string" && typeof error.path === "string";
  });
}

function responseEntry(value: unknown, cwd: string): { entry: Record<string, unknown> | null; valid: boolean } {
  const response = optionalRecord(value);
  if (!response || !Array.isArray(response.data)) return { entry: null, valid: false };
  const matches = response.data.map(optionalRecord).filter((item): item is Record<string, unknown> => item?.cwd === cwd);
  const entry = matches.length === 1 ? matches.at(0) ?? null : null;
  return { entry, valid: entry !== null && response.data.every((item) => optionalRecord(item) !== null) };
}

function validSkill(value: unknown): value is RawSkillMetadata {
  const item = optionalRecord(value);
  return item !== null
    && typeof item.name        === "string"
    && item.name.length         > 0
    && typeof item.path        === "string"
    && item.path.length         > 0
    && typeof item.description === "string"
    && typeof item.enabled     === "boolean"
    && typeof item.scope       === "string"
    && skillScopes.has(item.scope);
}

function validHookHandler(item: Record<string, unknown>): boolean {
  if (item.handlerType === "command") return typeof item.command === "string" && (item.async === undefined || typeof item.async === "boolean");
  if (item.handlerType === "mcpTool") return typeof item.server === "string" && typeof item.tool === "string";
  return item.handlerType === "prompt" || item.handlerType === "agent";
}

function isHookTrustStatus(value: unknown): value is HookTrustStatus {
  return value === "managed" || value === "untrusted" || value === "trusted" || value === "modified";
}

function validHook(value: unknown): value is RawHookMetadata {
  const item = optionalRecord(value);
  return item !== null
    && typeof item.key          === "string"
    && item.key.length           > 0
    && typeof item.eventName    === "string"
    && item.eventName.length     > 0
    && absolutePath(item.sourcePath).length > 0
    && typeof item.displayOrder === "number"
    && Number.isSafeInteger(item.displayOrder)
    && typeof item.enabled      === "boolean"
    && typeof item.currentHash  === "string"
    && typeof item.isManaged    === "boolean"
    && typeof item.timeoutSec   === "number"
    && Number.isSafeInteger(item.timeoutSec)
    && item.timeoutSec          >= 0
    && typeof item.source       === "string"
    && hookSources.has(item.source)
    && isHookTrustStatus(item.trustStatus)
    && validHookHandler(item);
}

export function parseSkillsListResponse(value: unknown, cwd: string): ActivitySkillsListResult {
  const found                       = responseEntry(value, cwd)                                ;
  const entry                       = found.entry                                              ;
  const input                       = entry && Array.isArray(entry.skills) ? entry.skills : [] ;
  const skills : SkillCatalogItem[] = []                                                       ;
  const paths                       = new Set<string>()                                        ;
  let malformed                     = (
    !found.valid
    || !entry
    || !validErrors(entry.errors)
    || !Array.isArray(entry.skills)
  ) ;
  for (const value of input) {
    if (!validSkill(value)) { malformed = true; continue; }
    const path = normalizedPath(value.path);
    if (paths.has(path)) { malformed = true; continue; }
    paths.add(path);
    skills.push({ name: value.name, path, enabled: value.enabled, scope: value.scope });
  }
  const complete = !malformed && entry !== null && Array.isArray(entry.errors) && entry.errors.length === 0;
  return { complete, skills };
}

export function parseHooksListResponse(value: unknown, cwd: string): ActivityHooksListResult {
  const found                     = responseEntry(value, cwd)                                                                        ;
  const entry                     = found.entry                                                                                      ;
  const input                     = entry && Array.isArray(entry.hooks) ? entry.hooks : []                                           ;
  const hooks : HookCatalogItem[] = []                                                                                               ;
  const keys                      = new Set<string>()                                                                                ;
  const warningsValid             = Array.isArray(entry?.warnings) && entry.warnings.every((warning) => typeof warning === "string") ;
  let malformed                   = (
    !found.valid
    || !entry
    || !validErrors(entry.errors)
    || !warningsValid
    || !Array.isArray(entry.hooks)
  ) ;
  for (const value of input) {
    if (!validHook(value)) { malformed = true; continue; }
    const key = value.key;
    if (keys.has(key)) { malformed = true; continue; }
    keys.add(key);
    hooks.push({
      key,
      eventName    : value.eventName,
      sourcePath   : normalizedPath(value.sourcePath),
      displayOrder : Number(value.displayOrder),
      handlerType  : value.handlerType,
      enabled      : value.enabled,
      source       : value.source,
      trustStatus  : value.trustStatus,
    });
  }
  const complete = !malformed
    && entry !== null
    && Array.isArray(entry.errors)
    && Array.isArray(entry.warnings)
    && entry.errors.length === 0
    && entry.warnings.length === 0;
  return { complete, hooks };
}

function skillCatalog(event: AppEvent): CatalogSnapshot<SkillCatalogItem> | null {
  if (event.method !== "activity/skillsListed") return null;
  const params                         = record(event.params)          ;
  const items     : SkillCatalogItem[] = []                            ;
  const seenPaths                      = new Set<string>()             ;
  let malformed                        = !Array.isArray(params.skills) ;
  for (const value of list(params.skills)) {
    const item = record(value)             ;
    const path = normalizedPath(item.path) ;
    const name = text(item.name)           ;
    if (
         !path
      || !name
      || typeof item.enabled !== "boolean"
      || seenPaths.has(path)
    ) { malformed = true; continue; }
    seenPaths.add(path);
    items.push({ name, path, enabled: item.enabled, scope: text(item.scope) });
  }
  const generation = Number.isSafeInteger(params.requestGeneration) ? Number(params.requestGeneration) : event.seq;
  return { seq: event.seq, generation, complete: params.complete === true && !malformed, items };
}

function hookCatalog(event: AppEvent): { scope: "workspace" | "thread"; threadId: string | null; snapshot: CatalogSnapshot<HookCatalogItem> } | null {
  if (event.method !== "activity/hooksListed") return null;
  const params   = record(event.params)      ;
  const threadId = text(params.threadId) || null;
  const scope    = params.scope === "thread" || params.scope === "workspace"
    ? params.scope
    : threadId === null ? "workspace" : "thread";

  const items    : HookCatalogItem[] = []                                                                                           ;
  const seenKeys                     = new Set<string>()                                                                            ;
  let malformed                      = !Array.isArray(params.hooks) || (scope === "thread" ? threadId === null : threadId !== null) ;
  for (const value of list(params.hooks)) {
    const item         = record(value)                   ;
    const key          = text(item.key)                  ;
    const eventName    = text(item.eventName)            ;
    const sourcePath   = normalizedPath(item.sourcePath) ;
    const handlerType  = text(item.handlerType)          ;
    const displayOrder = item.displayOrder               ;
    if (
         !key
      || !eventName
      || !sourcePath
      || !handlerType
      || typeof displayOrder !== "number"
      || !Number.isSafeInteger(displayOrder)
      || typeof item.enabled !== "boolean"
      || seenKeys.has(key)
    ) { malformed = true; continue; }
    seenKeys.add(key);
    const trustStatus = isHookTrustStatus(item.trustStatus) ? item.trustStatus : null;
    items.push({ key, eventName, sourcePath, handlerType, displayOrder: Number(displayOrder), enabled: item.enabled, source: text(item.source), trustStatus });
  }
  const generation = Number.isSafeInteger(params.requestGeneration) ? Number(params.requestGeneration) : event.seq;
  return { scope, threadId, snapshot: { seq: event.seq, generation, complete: params.complete === true && !malformed, items } };
}

function newer<Item>(current: CatalogSnapshot<Item> | null | undefined, candidate: CatalogSnapshot<Item>): boolean {
  return !current || candidate.generation > current.generation || candidate.generation === current.generation && candidate.seq > current.seq;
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

function newDedupeIndex(): ActivityDedupeIndex {
  return { buckets: Array.from({ length: DEDUPE_BUCKETS }, () => new Set<string>()), size: 0 };
}

function dedupeBucket(key: string): number {
  let hash = 0x811c9dc5;
  for (let index = 0; index < key.length; index += 1) {
    hash = Math.imul(hash ^ key.charCodeAt(index), 0x01000193) >>> 0;
  }
  return hash % DEDUPE_BUCKETS;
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
    dedupe               : newDedupeIndex(),
    hookLifecycles       : Array.from({ length: DEDUPE_BUCKETS }, () => new Map()),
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
  const state   = cloneState(current);
  const ordered = orderedEvents(events);
  let dedupeWritable = false;
  let dedupeFresh = false;
  const copiedBuckets = new Set<number>();
  const copiedLifecycleBuckets = new Set<number>();
  if (options.historySnapshot) {
    const marker = [...ordered].reverse().find(event => event.historical && event.method === "conversation/restored");
    if (marker) state.historyTruncated = record(marker.params).complete !== true;
    else if (ordered[0] && ordered[0].seq > state.processedThrough + 1) state.historyTruncated = true;
  }
  const resetDedupe = () => {
    state.dedupe = newDedupeIndex();
    dedupeWritable = true;
    dedupeFresh = true;
    copiedBuckets.clear();
    state.hookLifecycles = Array.from({ length: DEDUPE_BUCKETS }, () => new Map());
    copiedLifecycleBuckets.clear();
  };
  const remember = (key: string): boolean => {
    const index = dedupeBucket(key);
    if (state.dedupe.buckets[index]!.has(key)) return false;
    if (!dedupeWritable) {
      state.dedupe = { buckets: [...state.dedupe.buckets], size: state.dedupe.size };
      dedupeWritable = true;
    }
    if (!dedupeFresh && !copiedBuckets.has(index)) {
      state.dedupe.buckets[index] = new Set(state.dedupe.buckets[index]);
      copiedBuckets.add(index);
    }
    state.dedupe.buckets[index]!.add(key);
    state.dedupe.size += 1;
    return true;
  };
  const writeHookLifecycle = (index: number, key: string, lifecycle: HookLifecycle): void => {
    if (state.hookLifecycles === current.hookLifecycles) state.hookLifecycles = [...state.hookLifecycles];
    if (!copiedLifecycleBuckets.has(index)) {
      state.hookLifecycles[index] = new Map(state.hookLifecycles[index]);
      copiedLifecycleBuckets.add(index);
    }
    state.hookLifecycles[index]!.set(key, lifecycle);
  };
  // handler ID는 재사용된다. 다른 turn의 첫 시작은 개별 Hook 완료 없이도 새 실행의 근거다.
  // 같은 turn에서 metadata가 완전히 같은 완료→시작은 재전송과 새 호출을 구분할 수 없다.
  // 완료 선관측은 활성 Hook과 별도로 보존하고, 복원은 이미 관측한 live 실행을 되감지 않는다.
  const hookLifecycle = (key: string, run: Record<string, unknown>, turnId: string, started: boolean, historical: boolean, seq: number): boolean => {
    const index = dedupeBucket(key);
    const previous = state.hookLifecycles[index]!.get(key);
    if (previous && seq <= previous.seq) return false;
    const retiredTurn = (id: string) => JSON.stringify(["retired-hook-turn", key, id]);
    if (previous && turnId) {
      const retiredKey = retiredTurn(turnId);
      if (state.dedupe.buckets[dedupeBucket(retiredKey)]!.has(retiredKey)) return false;
    }
    const rawTime = run.startedAt;
    const parsedTime = typeof rawTime === "number" ? rawTime : typeof rawTime === "string" ? Date.parse(rawTime) : NaN;
    const startedAt = Number.isFinite(parsedTime) ? parsedTime : null;
    const timeOrder = startedAt !== null && previous && previous.startedAt !== null
      ? Math.sign(startedAt - previous.startedAt) : 0;
    const newerStart = timeOrder > 0;
    const otherTurn = previous !== undefined && !!turnId && !!previous.turnId && turnId !== previous.turnId;
    if (previous) {
      if ((historical && !previous.historical) || timeOrder < 0) return false;
      if (otherTurn) {
        // 같은 handler의 버킷에 정확한 turn key를 두되 활성 상태를 완료로 덮어쓰지 않는다.
        const completionKey = JSON.stringify(["completed-hook-turn", key, turnId]);
        const completion = state.hookLifecycles[index]!.get(completionKey);
        if (started) {
          if (completion && ((historical && !completion.historical) || !(startedAt !== null && completion.startedAt !== null && startedAt > completion.startedAt))) return false;
        } else if (!newerStart) {
          if (!completion || !(historical && !completion.historical) && startedAt !== null && (completion.startedAt === null || startedAt > completion.startedAt)) {
            writeHookLifecycle(index, completionKey, { seq, turnId, startedAt, started: false, completed: true, historical });
          }
          return false;
        }
      } else if (started && !newerStart) return false;
    }
    if (otherTurn) remember(retiredTurn(previous.turnId));
    writeHookLifecycle(index, key, {
      seq,
      turnId: turnId || previous?.turnId || "",
      startedAt: startedAt ?? previous?.startedAt ?? null,
      started: started || (!newerStart && previous?.started === true),
      completed: !started,
      historical,
    });
    remember(key);
    return started;
  };
  for (const event of ordered) {
    const params = record(event.params);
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
      if (threadId && runId) hookLifecycle(`hook\u0000${threadId}\u0000${runId}`, record(params.run), text(params.turnId), false, options.historySnapshot === true || event.historical === true, event.seq);
      continue;
    }
    if (event.method === "item/started" && threadId) {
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
          observe(state, { threadId, kind: "skill", identity: path, at: event.at, seq: event.seq, label: "읽기" }, options.emitPulses === true);
        }
      }
    }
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
    if (!hookLifecycle(`hook\u0000${runKey}`, run, text(params.turnId), true, options.historySnapshot === true || event.historical === true, event.seq)) continue;
    const identity = hookTuple(run.eventName, run.sourcePath, run.displayOrder, run.handlerType);
    observe(state, { threadId, kind: "hook", identity, at: event.at, seq: event.seq, label: "시작" }, options.emitPulses === true);
  }
  state.pulses = state.pulses.slice(-MAX_PULSES);
  return state;
}

/** snapshot에 실제 포함된 사건만 복원하고 큐에만 있는 live 활동은 순번과 관계없이 새 반응으로 적용한다. */
export function updateActivitySidebarSnapshot(current: ActivitySidebarState, batch: ActivitySnapshotBatch): ActivitySidebarState {
  const snapshotSequences = new Set(batch.snapshot.map((event) => event.seq));
  const ordered           = orderedEvents([...batch.snapshot, ...batch.live]);
  const firstSequence     = ordered[0]?.seq;
  let state = current;
  if (firstSequence !== undefined && firstSequence > current.processedThrough + 1) {
    state = { ...state, historyTruncated: true };
  }
  for (const event of ordered) {
    const emitPulses = !snapshotSequences.has(event.seq) && event.historical !== true;
    state = updateActivitySidebarState(state, [event], { emitPulses, historySnapshot: snapshotSequences.has(event.seq), reconcileEarlierSequence: true });
  }
  return state;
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
