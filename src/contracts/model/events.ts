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

/** 단조 증가하는 실시간 기록을 그대로 사용하고 역순인 경우에만 사본을 정렬한다. */
export function eventsBySequence(events: readonly AppEvent[]): readonly AppEvent[] {
  for (let i = 1; i < events.length; i++) {
    if (events[i - 1].seq > events[i].seq) return [...events].sort((a, b) => a.seq - b.seq);
  }
  return events;
}

export function mergeRetainedEvents(events: readonly AppEvent[], retainedEvents: readonly AppEvent[] = []): readonly AppEvent[] {
  if (retainedEvents.length === 0) return events;
  // 보관한 소수 사건만 색인한다. 같은 순번은 실시간 원본, 보관본끼리는 첫 번째가 우선이다.
  const missing = new Map<number, AppEvent>();
  for (const event of retainedEvents) if (!missing.has(event.seq)) missing.set(event.seq, event);
  for (const event of events) {
    if (missing.delete(event.seq) && missing.size === 0) return events;
  }
  return eventsBySequence([...events, ...missing.values()]);
}

export interface ScopedAppEvent extends AppEvent, SelectionRef {
  connectionGeneration: number;
}

/** Hook의 숫자 시각과 ISO 문자열을 같은 기준으로 비교한다. */
export function hookStartTime(rawTime: unknown): number | null {
  const parsed = typeof rawTime === "number" ? rawTime : typeof rawTime === "string" ? Date.parse(rawTime) : NaN;
  return Number.isFinite(parsed) ? parsed : null;
}
