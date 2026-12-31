/**
 * @moduleApi
 * @architecture arch.native.protocol
 * @implements RESP-NATIVE-PROTOCOL
 */
import type { ResourceSnapshot, ResourceScope } from "./activity";
import type { ScopedAppEvent, TransportState } from "./events";
import type { WorkspaceSelection } from "./workspace";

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
  failureEvent?: ScopedAppEvent;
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

export interface ConversationSelection {
  workspace                : WorkspaceSelection      ;
  threadId                 : string | null           ;
  events                   : ScopedAppEvent[]        ;
  resources                : ResourceSnapshot | null ;
  resourceStorageWarnings? : ResourceScope[]         ;
}
