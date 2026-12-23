/**
 * @architecture arch.chat.activity.projection
 * @implements RESP-CHAT-ACTIVITY-PROJECTION
 */
import type { AppEvent, NativeCompactionRecord } from "./shared";

export interface ContextHistoryProjection {
  occupiedTokens : null                         ;
  limitTokens    : number | null                ;
  completedCount : number                       ;
  records        : readonly NativeCompactionRecord[] ;
  partial        : boolean                      ;
}

function record(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

function timestamp(value: unknown): string | null {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0) return null;
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? date.toISOString() : null;
}

function tokens(value: unknown): number | null {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0 ? value : null;
}

function eventRecord(event: AppEvent, threadId: string): NativeCompactionRecord | null {
  if (event.method !== "item/started" && event.method !== "item/completed") return null;
  const params = record(event.params);
  const item   = record(params.item);
  if (params.threadId !== threadId || item.type !== "contextCompaction" || typeof item.id !== "string" || !item.id) return null;
  const completed = event.method === "item/completed";
  return {
    id                  : item.id,
    threadId,
    observedAt          : event.at,
    startedAt           : timestamp(item.startedAtMs),
    completedAt         : completed ? timestamp(item.completedAtMs) ?? (event.historical ? null : event.at) : null,
    cause               : "unknown",
    outcome             : completed ? item.success === false || item.error ? "failed" : "completed" : "unknown",
    beforeContextTokens : null,
    afterContextTokens  : null,
    ...(item.error ? { message: typeof item.error === "string" ? item.error : "압축 실패" } : {}),
  };
}

function mergeRecord(previous: NativeCompactionRecord | undefined, next: NativeCompactionRecord): NativeCompactionRecord {
  if (!previous) return next;
  const completed = previous.outcome === "unknown" && next.outcome !== "unknown" ? next : previous;
  return {
    ...completed,
    cause               : previous.cause !== "unknown" ? previous.cause : next.cause,
    startedAt           : previous.startedAt ?? next.startedAt,
    completedAt         : previous.completedAt ?? next.completedAt,
    beforeContextTokens : previous.beforeContextTokens ?? next.beforeContextTokens,
    afterContextTokens  : previous.afterContextTokens ?? next.afterContextTokens,
    message             : previous.message ?? next.message,
  };
}

export function projectContextHistory(
  events          : readonly AppEvent[],
  threadId        : string | null,
  sessionRecords  : readonly NativeCompactionRecord[] = [],
  partialOverride?: boolean,
): ContextHistoryProjection {
  if (!threadId) return { occupiedTokens: null, limitTokens: null, completedCount: 0, records: [], partial: false };
  const rows = new Map<string, NativeCompactionRecord>();
  for (const row of sessionRecords) {
    if (row.threadId !== threadId) continue;
    rows.set(row.id, mergeRecord(rows.get(row.id), row));
  }
  let limitTokens: number | null = null;
  for (const event of [...events].sort((left, right) => left.seq - right.seq)) {
    const params = record(event.params);
    if (event.method === "thread/tokenUsage/updated" && params.threadId === threadId) {
      const value = tokens(record(params.tokenUsage).modelContextWindow);
      if (value !== null) limitTokens = value;
    }
    const row = eventRecord(event, threadId);
    if (row) rows.set(row.id, mergeRecord(rows.get(row.id), row));
  }
  const restored = [...events].reverse().find((event) => event.method === "conversation/restored" && event.historical);
  const restoredParams = record(restored?.params);
  const partial = partialOverride ?? (restored
    ? restoredParams.complete !== true || typeof restoredParams.nextCursor === "string" && Boolean(restoredParams.nextCursor) || restoredParams.reload === true
    : false);
  const records = [...rows.values()].sort((left, right) => Date.parse(right.completedAt ?? right.observedAt) - Date.parse(left.completedAt ?? left.observedAt));
  return {
    occupiedTokens : null,
    limitTokens,
    completedCount : records.filter((row) => row.outcome === "completed").length,
    records,
    partial,
  };
}
