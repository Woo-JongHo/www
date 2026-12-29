/**
 * @moduleApi
 * @architecture arch.native.protocol
 * @implements RESP-NATIVE-PROTOCOL
 */
import type { SelectionRef } from "./workspace";

export type RpcId = string | number;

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

export interface ExecutionResultCounts {
  commands   : number ;
  files      : number ;
  failed     : number ;
  declined   : number ;
  unresolved : number ;
}

export type TransportState = "disconnected" | "connected" | "closed" | "error"                                    ;

export type TurnState      = "idle" | "starting" | "running" | "completed" | "interrupted" | "failed" | "unknown" ;

export type InterruptState = "idle" | "requested" | "accepted" | "acknowledged" | "uncertain"                     ;

export type ApprovalState  = "open" | "responding" | "responded" | "uncertain"                                    ;

export type RequestState   = "sending" | "accepted" | "failed"                                                    ;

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

/** Hook의 숫자 시각과 ISO 문자열을 같은 기준으로 비교한다. */
export function hookStartTime(rawTime: unknown): number | null {
  const parsed = typeof rawTime === "number" ? rawTime : typeof rawTime === "string" ? Date.parse(rawTime) : NaN;
  return Number.isFinite(parsed) ? parsed : null;
}
