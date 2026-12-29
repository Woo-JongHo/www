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
  const started = new Map<string, number>() ;
  const elapsed = new Map<string, string>() ;
  for (const event of events) {
    if (event.historical || (event.method !== "turn/started" && event.method !== "turn/completed")) continue;
    const threadId = eventThreadId(event   ) ;
    const turnId   = eventTurnId  (event   ) ;
    const at       = Date.parse   (event.at) ;
    if (!threadId || !turnId || !Number.isFinite(at)) continue;
    const turn = conversationKey(threadId, turnId);
    if (event.method === "turn/started") {
      if (!started.has(turn)) started.set(turn, at);
    } else {
      const start = started.get(turn);
      if (start !== undefined && at >= start && !elapsed.has(turn)) elapsed.set(turn, elapsedLabel(at - start));
    }
  }
  return elapsed;
}

function elapsedLabel(milliseconds: number): string {
  const seconds = Math.max(0, Math.floor(milliseconds / 1_000));
  if (seconds < 60) return `${seconds}초`;
  const minutes = Math.floor(seconds / 60);
  return `${minutes}분 ${seconds % 60}초`;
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

function isFiniteNumber(value: unknown) {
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
