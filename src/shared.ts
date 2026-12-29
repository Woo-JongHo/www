/**
 * @moduleApi
 * @architecture arch.native.protocol
 * @implements RESP-NATIVE-PROTOCOL
 */
import type { TestObservation } from "./platform/model/test-observation.mts";
import type architectureSnapshot from "./architecture.generated.json";

export type WwwMapSnapshot = typeof architectureSnapshot;
export type RpcId = string | number;
export const MAX_CHAT_IMAGES = 8;
export const MAX_CHAT_IMAGE_BYTES = 8 * 1024 * 1024;
export const CHAT_IMAGE_TYPES: readonly string[] = ["image/png", "image/jpeg", "image/webp"];

export function isNativeAuthenticationFailure(error: unknown): boolean {
  if (!error || typeof error !== "object" || !("codexErrorInfo" in error)) return false;
  const info = error.codexErrorInfo;
  if (info === "unauthorized") return true;
  if (!info || typeof info !== "object") return false;
  const httpErrorKinds = ["httpConnectionFailed", "responseStreamConnectionFailed", "responseStreamDisconnected", "responseTooManyFailedAttempts"];
  const entries: [string, unknown][] = Object.entries(info);
  return entries.some(([kind, value]) => httpErrorKinds.includes(kind)
    && value !== null && typeof value === "object" && "httpStatusCode" in value && value.httpStatusCode === 401);
}

export type NativeTimingPhase = "request" | "connect" | "initialize" | "thread/start" | "thread/read" | "thread/resume" | "thread/turns/list" | "turn/start" | "first-native";
export type NativeTimingStatus = "started" | "completed" | "failed" | "cancelled";
export interface NativeTimingEvent {
  traceId   : string             ;
  threadId  : string | null      ;
  phase     : NativeTimingPhase  ;
  status    : NativeTimingStatus ;
  elapsedMs : number             ;
  source    : "www" | "native"   ;
}

export type WorkStatus = "draft" | "ready" | "in_progress" | "verifying" | "done" | "cancelled";
export interface MapIO {
  id:string; label:string; direction:"input"|"output"; kind:"folder"|"file"|"external"|"data";
  guide?:{folder:string;format:string;owner:string};
  condition?:string; pathKey?:string; relative?:string; boundary?:boolean;
}
export interface FunctionContract {
  parameters:{name:string;value:string}[]; returns:string;
}
export interface MapLogExample {
  kind:MapLog["kind"]; level:string; message:string; source:"observed"|"illustrative"; path:string; line:number;
}
export interface MapStep {
  contract?:FunctionContract;
  title:string; condition:string; path:string; symbol:string; line:number; endLine:number; code:string;
}
export interface MapLog {
  condition:string; level:string; text:string; path:string; line:number;
  kind:"success"|"failure"|"summary"|"progress"|"warning"|"runner";
}
export interface UnitMapDetail {contract?:FunctionContract;io:MapIO[];steps:MapStep[];logs:MapLog[];unresolved:string[]}
export interface MapNode {
  detail?:UnitMapDetail;
  id: string; kind: "process" | "task" | "unit"; name: string; parent: string | null;
  policy?: RpaStandardUnit;
  code?: string;
  description?: string;
  descriptionLine?: number;
  path: string | null; symbol: string | null; line: number | null; endLine: number | null;
}
export interface FtaNodeMap {
  localPaths?:Record<string,string>;
  liveCheckedAt?: string;
  nodes: MapNode[]; capturedAt: string | null; fingerprint: string | null; error: string | null;
}
export interface RpaStandardUnit {
  id     : string                                             ;
  effect : "none" | "read" | "write_local" | "write_external" ;
  rerun  : boolean | "unknown"                                ;
  abort  : boolean | null                                     ;
}

export type RpaStandardRun =
  | { state: "missing" | "invalid" | "limit" }
  | { state: "unfinished"; id: string }
  | {
      state: "observed"; id: string; status: "completed" | "partial" | "incomplete" | "failed";
      finishedAt: string; exitCode: number;
      units: { id: string; status: "completed" | "failed" | "skipped"; seconds: number }[];
      logs: { name: string; present: boolean }[];
    };

export interface RpaStandardCase {
  id        : string                        ;
  unit      : string                        ;
  condition : string                        ;
  expected  : string                        ;
  handling  : string                        ;
  rerun     : "safe" | "unsafe" | "unknown" ;
}
export type RpaStandardSnapshot = {
  projectId: string;
  standardVersion: string;
  coreVersion: string;
  processes: { id: string; name: string; tasks: { id: string; name: string; units: RpaStandardUnit[] }[] }[];
  core: { status: "matched" | "different" | "missing" | "invalid"; matched: number; total: number; differences: string[] };
  cases: RpaStandardCase[] | null;
  run: RpaStandardRun;
} | null;

export interface DashboardProject { key: string; name: string; path: string; kind: "rpa" | "www" }
export interface DashboardApplicability { status: "current" | "stale" | "missing" | "unassessed"; reasons: string[] }
export type DashboardLegacyKind = "native-summary" | "legacy";
export interface DashboardWork {
  id: string; projectKey: string; title: string; status: WorkStatus; blockedReason: string | null;
  sourcePath: string; areas: string[]; owner: string; requiredCriteria: number; passedCriteria: number; currentCriteria?: number; unassessedCriteria?: number; assessmentReason?: string;
  nextAction?: string | null; legacyKind?: DashboardLegacyKind;
}
export interface DashboardIssue { code: string; path: string; message: string }
export interface DashboardProjectSnapshot {
  project: DashboardProject; coverage: "complete" | "empty" | "partial" | "failed";
  cards: DashboardWork[]; issues: DashboardIssue[]; canonicalKey?: string;
}
export interface DashboardGitHubIssues {
  repository: string | null;
  links: { number: number; workId: string }[];
  status: "available" | "missing" | "failed" | "invalid";
  checkedAt?: string;
  open?: number;
  unlinkedOpen?: number;
  missingWorkOpen?: number | null;
}
export interface DashboardSnapshot {
  capturedAt: string; projects: DashboardProjectSnapshot[]; githubIssues?: DashboardGitHubIssues;
}
export interface WorkVerificationRun {
  id: string;
  name: string;
  args: string[];
  result: "passed" | "failed";
  exitCode: number | null;
  signal: string | null;
  executionError: string | null;
  evidenceIssues: string[];
  startedAt: string;
  sourceHead: string | null;
  sourceDigest: string;
  criterionIds: string[];
  tests?: TestObservation;
  registeredTests?: TestObservation;
  testSource?: "process-output" | "registered-artifact";
  artifacts: { path: string; available: boolean; kind: "generated" | "registered" }[];
  reportPath?: string;
}

export interface WorkVerification {
  currentRunIds: string[];
  historyOmitted?: number;
  runs: WorkVerificationRun[];
}

export interface DashboardWorkDetail {
  projectKey: string; workId: string; title: string; sourcePath: string; status: WorkStatus;
  owner: string; areas: string[];
  blockedReason: string | null; nextAction: string | null; legacyKind?: DashboardLegacyKind; capturedAt: string;
  currentTaskId: string | null;
  digest: string;
  plan: { taskId: string; goal: string; dependencies: string[]; criterionIds: string[]; verification: string }[];
  criteria: { id: string; description: string; required: boolean; result: "unverified" | "passed" | "failed" | "blocked"; evidenceCount: number; applicability?: DashboardApplicability }[];
  verification?: WorkVerification;
  documents: { kind: "spec" | "design" | "tasks" | "verification"; path: string; status: "available" | "missing" | "failed"; content: string | null; message: string | null }[];
}

export interface AppEvent {
  seq                           : number                                   ;
  at                            : string                                   ;
  kind                          : "notification" | "request" | "transport" ;
  method                        : string                                   ;
  params                        : unknown                                  ;
  requestId?                    : RpcId                                    ;
  approvalToken?                : string                                   ;
  supported?                    : boolean                                  ;
  historical?                   : boolean                                  ;
  completedActiveTurn?          : true                                     ;
  retainedCommandOutputOmitted? : true                                     ;
}

export function mergeRetainedEvents(events: readonly AppEvent[], retainedEvents: readonly AppEvent[] = []): readonly AppEvent[] {
  if (retainedEvents.length === 0) return events;
  const sequences = new Set(events.map(event => event.seq));
  const missing = retainedEvents.filter(event => {
    if (sequences.has(event.seq)) return false;
    sequences.add(event.seq);
    return true;
  });
  return missing.length > 0 ? [...events, ...missing].sort((a, b) => a.seq - b.seq) : events;
}

/** 실제 IPC 배달과 요청의 필수 선택 경계. */
export interface SelectionRef {
  sessionId?     : string ;
  workspaceKey   : string ;
  selectionEpoch : number ;
  processEpoch   : string ;
}
export interface ScopedAppEvent extends AppEvent, SelectionRef {
  connectionGeneration: number;
}
export interface WorkspaceSelection extends WorkspaceInfo, SelectionRef { hasRpaProfile?: boolean; isWww?: boolean; wwwWorkspaceKey?: string }
export interface ProjectInfo {
  projectId    : string  ;
  groupId      : string  ;
  group        : string  ;
  isWww?       : boolean ;
  workspaceKey : string  ;
  name         : string  ;
  path         : string  ;
  favorite     : boolean ;
}
export interface ConversationSelection {
  workspace                : WorkspaceSelection      ;
  threadId                 : string | null           ;
  events                   : ScopedAppEvent[]        ;
  resources                : ResourceSnapshot | null ;
  resourceStorageWarnings? : ResourceScope[]         ;
}

export type TransportState = "disconnected" | "connected" | "closed" | "error"                                    ;
export type TurnState      = "idle" | "starting" | "running" | "completed" | "interrupted" | "failed" | "unknown" ;
export type InterruptState = "idle" | "requested" | "accepted" | "acknowledged" | "uncertain"                     ;
export type ApprovalState  = "open" | "responding" | "responded" | "uncertain"                                    ;
export type RequestState   = "sending" | "accepted" | "failed"                                                    ;

export interface WorkspaceInfo {
  name    : string        ;
  path    : string        ;
  branch  : string | null ;
  changes : number        ;
}

export interface DevelopmentPolicyInfo {
  id            : string        ;
  version       : number        ;
  hash          : string        ;
  primaryModel  : string        ;
  fallbackModel : string | null ;
}

export interface DevelopmentWorkStatus {
  workId       : string        ;
  status       : string        ;
  canComplete  : boolean       ;
  reasons      : string[]      ;
  nextAction   : string        ;
  sourceDigest : string | null ;
}

export interface WorkReportSummary {
  id        : string                                                         ;
  workId    : string                                                         ;
  title     : string                                                         ;
  summary   : string                                                         ;
  outcome   : "completed" | "partial" | "blocked" | "failed" | "in_progress" ;
  kind      : "authored" | "snapshot"                                        ;
  createdAt : string                                                         ;
}

export interface WorkReportCatalog {
  repository : string              ;
  reports    : WorkReportSummary[] ;
  warnings   : string[]            ;
}

export interface WorkReportDocument {
  report  : WorkReportSummary ;
  html    : string            ;
  current : boolean           ;
  stale   : boolean           ;
  reasons : string[]          ;
}

export interface NativeReportJob {
  key             : string                                                                ;
  threadId        : string                                                                ;
  turnId          : string                                                                ;
  status          : "queued" | "judging" | "skipped" | "saved" | "failed" | "interrupted" ;
  reason          : string                                                                ;
  reportId        : string | null                                                         ;
  updatedAt       : string                                                                ;
  workId?         : string                                                                ;
  retryAvailable? : boolean                                                               ;
}

export interface ConversationSummary {
  id        : string                        ;
  title     : string                        ;
  preview   : string                        ;
  cwd       : string                        ;
  updatedAt : number | null                 ;
  status    : "idle" | "active" | "unknown" ;
}

export interface ConversationCatalog {
  threads    : ConversationSummary[] ;
  nextCursor : string | null         ;
}

export interface NativeModelOption {
  model: string;
  displayName: string;
  isDefault: boolean;

  reasoningEfforts?      : { value: string; description: string }[] ;
  defaultReasoningEffort?: string                                   ;
}

export function nativeModelOption(raw: unknown): NativeModelOption | null {
  if (!raw || typeof raw !== "object" || !("model" in raw) || typeof raw.model !== "string" || !raw.model
    || !("displayName" in raw) || typeof raw.displayName !== "string" || ("hidden" in raw && raw.hidden === true)) return null;
  const model: NativeModelOption = { model: raw.model, displayName: raw.displayName, isDefault: "isDefault" in raw && raw.isDefault === true };
  if (!("supportedReasoningEfforts" in raw) || !Array.isArray(raw.supportedReasoningEfforts)) return model;

  const supported: unknown[] = raw.supportedReasoningEfforts;

  const options = new Map<string, { value: string; description: string }>();
  for (const option of supported) {
    if (option && typeof option === "object" && "reasoningEffort" in option && "description" in option
      && typeof option.reasoningEffort === "string" && option.reasoningEffort.trim()
      && typeof option.description === "string" && !options.has(option.reasoningEffort)) {
      options.set(option.reasoningEffort, { value: option.reasoningEffort, description: option.description });
    }
  }
  if (options.size === 0) return model;
  model.reasoningEfforts = [...options.values()];
  if ("defaultReasoningEffort" in raw && typeof raw.defaultReasoningEffort === "string" && options.has(raw.defaultReasoningEffort)) {
    model.defaultReasoningEffort = raw.defaultReasoningEffort;
  }
  return model;
}

export type NativeGoalAction = { operation: "get" | "pause" | "resume" | "clear" } | { operation: "set"; objective: string };

export type NativeGoalStatus = "active" | "paused" | "blocked" | "usageLimited" | "budgetLimited" | "complete";

export type NativeGoalResult = { goal: { objective: string; status: NativeGoalStatus } | null } | { cleared: boolean };

export type SideQuestionContext = { role: "user" | "assistant"; text: string };

export type NativeCompaction =
  | { state: "idle" | "pending" | "running" | "completed" }
  | { state: "failed" | "unknown" | "timed_out"; message: string };

export interface NativeCompactionRecord {
  id                  : string                                  ;
  threadId            : string                                  ;
  observedAt          : string                                  ;
  startedAt           : string | null                           ;
  completedAt         : string | null                           ;
  cause               : "manual" | "auto" | "unknown"        ;
  outcome             : "completed" | "failed" | "timed_out" | "unknown" ;
  beforeContextTokens : number | null                           ;
  afterContextTokens  : number | null                           ;
  message?            : string                                  ;
}

export const ACTIVE_SUBAGENT_CLOSE_REASON = "하위 작업이 진행 중입니다. 종료된 뒤 탭을 닫아 주세요.";

export interface NativeSessionSummary {
  id                     : string                                                        ;
  title                  : string                                                        ;
  workspace              : WorkspaceSelection                                            ;
  threadId               : string | null                                                 ;
  busy                   : boolean                                                       ;
  requiresReopen?        : boolean                                                       ;
  activeSubagentCount?   : number                                                        ;
  approvalCount          : number                                                        ;
  pendingApprovalEvents? : ScopedAppEvent[]                                              ;
  failed                 : boolean                                                       ;
  connectionGeneration   : number                                                        ;
  transport              : TransportState                                                ;
  activeTurnId           : string | null                                                 ;
  configuredModel?       : { name: string; provider: string | null }                     ;
  latestTurnTiming?      : { turnId: string; startedAt: string; endedAt: string | null } ;
  latestTurnEvents?      : ScopedAppEvent[]                                              ;
  turnStarting           : boolean                                                       ;
  interrupting           : boolean                                                       ;
  compaction             : NativeCompaction                                              ;
  compactionHistory?     : NativeCompactionRecord[]                                      ;
}

export type ChatTheme = "www-workbench" | "terminal-basic" | "www-mint";
export const DEFAULT_CHAT_THEME: ChatTheme = "www-workbench";

export function isChatTheme(value: unknown): value is ChatTheme {
  return value === "www-workbench" || value === "terminal-basic" || value === "www-mint";
}

export interface WwwApi {
  feedback?: import("./platform/model/feedback-contract").FeedbackApi;
  chatTheme(): Promise<ChatTheme>;
  setChatTheme(theme: ChatTheme): Promise<ChatTheme>;
  listSessions(): Promise<NativeSessionSummary[]>;
  createSession(selection?: SelectionRef): Promise<NativeSessionSummary>;
  closeSession(sessionId: string): Promise<void>;
  onSessions(listener: (sessions: NativeSessionSummary[]) => void): () => void;
  listConversations(selection: SelectionRef, cursor?: string): Promise<ConversationCatalog>;
  olderConversation(selection: SelectionRef, threadId: string, cursor: string | null): Promise<{ events: ScopedAppEvent[]; nextCursor: string | null }>;
  openConversation(selection: SelectionRef, threadId: string): Promise<ConversationSelection>;
  newConversation(selection: SelectionRef): Promise<ConversationSelection>;
  openExternal(url: string, sessionId?: string): Promise<void>;
  connectProject(selection: SelectionRef, projectId: string): Promise<ConversationSelection | null>;
  workspace(sessionId?: string): Promise<WorkspaceSelection>;
  listProjects(selection: SelectionRef): Promise<readonly ProjectInfo[]>;
  dashboard(selection: SelectionRef): Promise<DashboardSnapshot>;
  wwwNodeMap(): Promise<WwwMapSnapshot>;
  operations(selection:SelectionRef, command:OperationsCommand):Promise<OperationsSnapshot>;
  ftaNodeMap(selection: SelectionRef): Promise<FtaNodeMap>;
  rpaStandard(selection: SelectionRef): Promise<RpaStandardSnapshot>;
  dashboardWork(selection: SelectionRef, projectKey: string, workId: string): Promise<DashboardWorkDetail>;
  workVerificationArtifact(selection: SelectionRef, threadId: string, workId: string, attemptId: string, path: string): Promise<string>;
  selectWww(selection: SelectionRef): Promise<ConversationSelection>;
  setProjectFavorite(selection: SelectionRef, workspaceKey: string, favorite: boolean): Promise<void>;
  switchProject(selection: SelectionRef, projectId: string): Promise<ConversationSelection>;
  startThread(selection: SelectionRef): Promise<{ threadId: string }>;
  startTurn(selection: SelectionRef, threadId: string, text: string, model?: string, image?: string | readonly string[], effort?: string): Promise<{ turnId: string }>;
  listModels(selection: SelectionRef): Promise<NativeModelOption[]>;
  compactThread(selection: SelectionRef, threadId: string): Promise<void>;
  controlGoal(selection: SelectionRef, threadId: string, action: NativeGoalAction): Promise<NativeGoalResult>;
  askSideQuestion(selection: SelectionRef, threadId: string, question: string, context: SideQuestionContext[]): Promise<string>;
  steerTurn(selection: SelectionRef, threadId: string, expectedTurnId: string, text: string, clientUserMessageId: string, image?: string | readonly string[]): Promise<{ turnId: string }>;
  interrupt(selection: SelectionRef, threadId: string, turnId: string): Promise<void>;
  respond(selection: SelectionRef, requestId: RpcId, decision: string, approvalToken: string): Promise<void>;
  events(selection: SelectionRef): Promise<ScopedAppEvent[]>;
  refreshActivity(selection: SelectionRef): Promise<void>;
  activityResources(selection: SelectionRef): Promise<ResourceSnapshot | null>;
  onActivityResources(listener: (snapshot: ResourceSnapshot) => void): () => void;
  onEvent(listener: (event: ScopedAppEvent) => void): () => void;
  probeReady             ()                                   : Promise<{ enabled: boolean; windowVisible?: boolean; readinessMs?: number; developmentPolicyAvailable?: boolean; developmentWorkId?: string; expectDevelopmentComplete?: boolean; checkInterruptPending?: boolean; checkReports?: boolean; checkNativeReports?: boolean; checkActivity?: boolean }>;
  probeFinish            (result: Record<string, unknown>    ): Promise<void>;
  developmentPolicy      (sessionId?: string)                                   : Promise<DevelopmentPolicyInfo>;
  developmentStatus      (workId: string, sessionId?: string): Promise<DevelopmentWorkStatus>;
  completeDevelopmentWork(workId: string, sessionId?: string): Promise<{ workId: string; status: string }>;
  listReports            (sessionId?: string)                                   : Promise<WorkReportCatalog>;
  readReport             (reportId: string, sessionId?: string): Promise<WorkReportDocument>;
  chooseReportRepository (sessionId?: string)                                   : Promise<boolean>;
  exportReport           (reportId: string, sessionId?: string): Promise<string | null>;
  nativeReportStatus     (sessionId?: string)                                   : Promise<{ enabled: boolean; jobs: NativeReportJob[] }>;
  setNativeReportEnabled (enabled: boolean, sessionId?: string): Promise<boolean>;
  retryNativeReport      (key: string, sessionId?: string): Promise<NativeReportJob>;
}

/** main이 검증한 실제 workspace와 Native thread의 원장 경계. */
export interface ResourceScope {
  workspaceKey: string;
  threadId: string;
}

export type ResourceSource =
  | { kind: "hook"; hookRunId: string; turnId: string | null; providerRunNamespace: string }
  | { kind: "item"; itemId: string; turnId: string; nativeInvocationId?: string };

export interface ResourceObservation {
  id         : string                                                                            ;
  source     : ResourceSource                                                                    ;
  resource   : { kind: "skill" | "hook" | "document" | "tool"; identity: string; label: string } ;
  action     : "invoke" | "read"                                                                 ;
  status     : "observed" | "running" | "completed" | "failed" | "unknown"                       ;
  conflicts? : { turn?: true; terminal?: true }                                                  ;
}

/** 검증·정규화한 관측만 전달한다. namespace의 실제 유일성 근거는 caller가 소유한다. */
export type ResourceObservationInput = Omit<ResourceObservation, "id" | "conflicts">;
export type ResourceGap = "native-missing" | "unstable-id" | "disconnect" | "unclean-exit"
  | "retention-limit" | "corrupt" | "unsupported-version" | "read-failed" | "write-failed";

export interface ResourceCoverage {
  startedAt    : string | null                            ;
  completeness : "partial" | "complete-for-covered-range" ;
  gaps         : ResourceGap[]                            ;
}

export interface ResourceSnapshot {
  sessionId?      : string                                                               ;
  scope           : ResourceScope                                                        ;
  processEpoch    : string                                                               ;
  selectionEpoch  : number                                                               ;
  revision        : number                                                               ;
  durableRevision : number                                                               ;
  observations    : ResourceObservation[]                                                ;
  coverage        : ResourceCoverage                                                     ;
  storage         : "saved" | "saving" | "volatile" | "full" | "corrupt" | "unavailable" ;
}

export interface FtaRun { runId: string; startedAt: string; endedAt: string | null; status: string; notes: string }
export interface FtaCase { runId: string; caseKey: string; save: string; archive: string }
export interface FtaAction {
  id: string; runId: string; caseKey: string; title: string; reason: string;
  at: string; resolvedAt: string | null; unit: string;
}
export interface FtaMonitoring {
  runs: FtaRun[]; cases: FtaCase[]; actions: FtaAction[]; lastChecked: string | null; error: string | null;
}


export interface TodoItem {
  id: string; projectId: string; projectName: string; sourceId: string; title: string; reason: string; at: string;
  kind: "fta" | "github" | "work"; workId: string | null; url: string | null; pinned: boolean; attention: boolean;
  localProjectKey: string | null;
}
export interface ItemSource {
  projectId: string; projectName: string; source: "work" | "github"; checkedAt: string; error: string | null;
}

export type OperationsCommand =
  | { action:"read"|"collect"|"choose"|"pull"|"publish" }
  | { action:"resolve"; id:string }
  | { action:"pin"; id:string; pinned:boolean };


export interface OperationsSnapshot {
  items: TodoItem[];
  sources: ItemSource[];
  fta: FtaMonitoring;
  hasDirectory:boolean;
  syncedAt:string|null;
  message:string|null;
}
