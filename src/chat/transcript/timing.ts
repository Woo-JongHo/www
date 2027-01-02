/**
 * 실시간 작업의 경과 시간을 계산하고 요청 준비 이벤트를 검증한다.
 *
 * @architecture arch.chat.workspace
 * @implements RESP-CHAT-WORKSPACE
 */
import type { AppEvent, NativeTimingEvent } from "../../shared";
import      { conversationKey, eventThreadId, eventTurnId } from "../model/chat-state" ;

/** 저장 이력에는 실제 시작 시간이 없을 수 있어 실시간 사건끼리만 짝짓는다. */
export function workTimes(events: readonly AppEvent[]) {
  const started   = new Map<string, number>() ;
  const requests  = new Map<string, number>() ;
  const completed = new Map<string, number>() ;
  const elapsed   = new Map<string, string>() ;
  for (const event of events) {
    if (event.historical || !["turn/started", "turn/startAccepted", "turn/completed"].includes(event.method)) continue;
    const threadId = eventThreadId(event   ) ;
    const turnId   = eventTurnId  (event   ) ;
    const at       = Date.parse   (event.at) ;
    if (!threadId || !turnId) continue;
    const key = conversationKey(threadId, turnId);
    if (event.method === "turn/started") {
      if (!started.has(key) && Number.isFinite(at)) started.set(key, at);
      continue;
    }
    // 종료가 수락보다 먼저 도착할 수도 있다.
    const params = event.params;
    if (!params || typeof params !== "object") continue;
    if ("requestStartedMs" in params && isFiniteNumber(params.requestStartedMs) && params.requestStartedMs >= 0) {
      requests.set(key, Math.min(requests.get(key) ?? Infinity, params.requestStartedMs));
    }
    if (event.method === "turn/completed" && "requestEndedMs" in params && isFiniteNumber(params.requestEndedMs)) {
      if (!completed.has(key)) completed.set(key, params.requestEndedMs);
    }
    const start = requests.get (key) ;
    const end   = completed.get(key) ;
    if (start !== undefined || end !== undefined) {
      if (start !== undefined && end !== undefined && end >= start) elapsed.set(key, elapsedLabel(end - start));
      else elapsed.delete(key);
      continue;
    }
    // 요청 추적을 지원하지 않는 실시간 턴만 기존 시작·종료 사건을 사용한다.
    const fallback = started.get(key);
    if (event.method === "turn/completed" && fallback !== undefined && at >= fallback && !elapsed.has(key)) {
      elapsed.set(key, elapsedLabel(at - fallback));
    }
  }
  return elapsed;
}

function elapsedLabel(milliseconds: number): string {
  if (milliseconds < 1000) return "<1s";
  const seconds = Math.floor(milliseconds / 1000) ;
  const minutes = Math.floor(seconds / 60       ) ;
  if (!minutes) return `${seconds}s`;
  const hours = Math.floor(minutes / 60);
  return `${hours ? hours + "h " : ""}${minutes % 60}m ${seconds % 60}s`;
}

// ── 요청 준비 시간 ─────────────────────────────────────────

export function timingParams(event: AppEvent): NativeTimingEvent | null {
  if (event.method !== "diagnostics/timing" || !event.params || typeof event.params !== "object") return null;
  const value = event.params as Record<string, unknown>;
  if (
       !isString        (value.traceId  )
    || !isString        (value.phase    )
    || !isTraceStatus   (value.status   )
    || !isFiniteNumber  (value.elapsedMs)
    || !isTraceSource   (value.source   )
    || !isNullableString(value.threadId )
  ) return null;

  // main의 고정 메타데이터만 읽는다. 이 값으로 다른 프로세스 시계를 빼지 않는다.
  return event.params as NativeTimingEvent;
}

function isString(value: unknown) {
  return typeof value === "string";
}

function isNullableString(value: unknown) {
  return value === null || isString(value);
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function isTraceStatus(value: unknown) {
  return ["started", "completed", "failed", "cancelled"].includes(String(value));
}

function isTraceSource(value: unknown) {
  return ["www", "native"].includes(String(value));
}

export function preparationTrace(events: readonly AppEvent[], sinceSeq: number) {
  if (sinceSeq === Infinity) return [];
  const trace: NativeTimingEvent[] = [];
  let latest: string | undefined;
  for (let i = events.length - 1; i >= 0; i--) {
    const event = events[i];
    if (event.historical || !(event.seq >= sinceSeq)) continue;
    const timing = timingParams(event);
    if (!timing) continue;
    latest ??= timing.traceId;
    if (timing.traceId === latest) trace.push(timing);
  }
  return trace.reverse();
}
