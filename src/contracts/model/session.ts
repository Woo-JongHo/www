/**
 * @moduleApi
 * @architecture arch.native.protocol
 * @implements RESP-NATIVE-PROTOCOL
 */
import type { ResourceSnapshot, ResourceScope } from "./activity";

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

export type NativeCompaction =
  | { state: "idle" | "pending" | "running" | "completed" }
  | { state: "failed" | "unknown" | "timed_out"; message: string };

export function compactionTimestamp(value: unknown): string | null {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0) return null;
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? date.toISOString() : null;
}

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

/** 실제 IPC 배달과 요청의 필수 선택 경계. */
export interface SelectionRef {
  sessionId?     : string ;
  workspaceKey   : string ;
  selectionEpoch : number ;
  processEpoch   : string ;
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

export interface ScopedAppEvent extends AppEvent, SelectionRef {
  connectionGeneration: number;
}

export interface ConversationSelection {
  workspace                : WorkspaceSelection      ;
  threadId                 : string | null           ;
  events                   : ScopedAppEvent[]        ;
  resources                : ResourceSnapshot | null ;
  resourceStorageWarnings? : ResourceScope[]         ;
}
