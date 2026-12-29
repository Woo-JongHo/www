/**
 * @moduleApi
 * @architecture arch.chat.activity.projection
 * @implements RESP-CHAT-ACTIVITY-PROJECTION
 */
import { integer, record, text } from "./native-event";

export interface UsageBreakdown {
  inputTokens            : number ;
  outputTokens           : number ;
  cachedInputTokens      : number ;
  reasoningOutputTokens  : number ;
  totalTokens            : number ;
  cacheWriteInputTokens? : number ;
}

export interface LimitWindow {
  usedPercent        : number        ;
  windowDurationMins : number | null ;
  resetsAt           : number | null ;
}
export interface LimitBucket {
  id        : string             ;
  name      : string             ;
  model     : string | null      ;
  primary   : LimitWindow | null ;
  secondary : LimitWindow | null ;
}

function usage(value: unknown): UsageBreakdown | null {
  const data = record(value);

  const inputTokens           = integer(data.inputTokens          ) ;
  const outputTokens          = integer(data.outputTokens         ) ;
  const cachedInputTokens     = integer(data.cachedInputTokens    ) ;
  const reasoningOutputTokens = integer(data.reasoningOutputTokens) ;
  const totalTokens           = integer(data.totalTokens          ) ;
  if (inputTokens === null || outputTokens === null || cachedInputTokens === null || reasoningOutputTokens === null || totalTokens === null) return null;
  const result: UsageBreakdown = {
    inputTokens           ,
    outputTokens          ,
    cachedInputTokens     ,
    reasoningOutputTokens ,
    totalTokens
  };
  if (data.cacheWriteInputTokens !== undefined) {
    const cacheWrite = integer(data.cacheWriteInputTokens);
    if (cacheWrite === null) return null;
    result.cacheWriteInputTokens = cacheWrite;
  }
  return result;
}
function subtract(current: UsageBreakdown, baseline: UsageBreakdown): UsageBreakdown | null {
  const result: UsageBreakdown = {
    inputTokens           : current.inputTokens - baseline.inputTokens                     ,
    outputTokens          : current.outputTokens - baseline.outputTokens                   ,
    cachedInputTokens     : current.cachedInputTokens - baseline.cachedInputTokens         ,
    reasoningOutputTokens : current.reasoningOutputTokens - baseline.reasoningOutputTokens ,
    totalTokens           : current.totalTokens - baseline.totalTokens                     ,
  };
  if (current.cacheWriteInputTokens !== undefined && baseline.cacheWriteInputTokens !== undefined) {
    result.cacheWriteInputTokens = current.cacheWriteInputTokens - baseline.cacheWriteInputTokens;
  }
  return Object.values(result).every((value) => value >= 0) ? result : null;
}
function window(value: unknown, previous: LimitWindow | null = null): LimitWindow | null {
  if (value === null) return null;
  const data        = record (value           ) ;
  const usedPercent = integer(data.usedPercent) ;
  if (usedPercent === null) return previous;
  return {
    usedPercent,
    windowDurationMins: data.windowDurationMins === null ? null : integer(data.windowDurationMins) ?? previous?.windowDurationMins ?? null,
    resetsAt: data.resetsAt === null ? null : integer(data.resetsAt) ?? previous?.resetsAt ?? null,
  };
}
function mergeLimit(limits: LimitBucket[], value: unknown, key: string): void {
  const data = record(value);
  if (!Object.keys(data).length) return;
  const id       = text(data.limitId) || key               ;
  const previous = limits.find((entry) => entry.id === id) ;
  const bucket: LimitBucket = {
    id ,
    name      : text(data.limitName) || previous?.name || id                               ,
    model     : text(data.normalModelSlug) || previous?.model || null                      ,
    primary   : window(data.primary, previous?.primary)     ,
    secondary : window(data.secondary, previous?.secondary) ,
  };
  if (previous) Object.assign(previous, bucket);
  else limits.push(bucket);
}
export function mergeAccountLimits(limits: LimitBucket[], value: unknown): void {
  const data = record(value);
  mergeLimit(limits, data.rateLimits, "codex");
  for (const [key, bucket] of Object.entries(record(data.rateLimitsByLimitId))) mergeLimit(limits, bucket, key);
}

interface UsageTurn {
  readonly threadId : string;
  readonly endedAt  : string | null;
  usage             : UsageBreakdown | null;
  usageBasis        : "total_delta" | "unavailable";
  lastRequestUsage  : UsageBreakdown | null;
  usageSeries       : number[];
}

/** 한 투영의 턴 순서만 읽고 스레드별 누적량, 기준값, 안전 여부를 소유한다. */
export function createTurnUsage(turns: readonly UsageTurn[], historyTruncated: boolean) {
  const totals             = new Map<string, UsageBreakdown>()              ;
  const baselines          = new Map<UsageTurn, UsageBreakdown | null>() ;
  const turnTotals         = new Map<UsageTurn, UsageBreakdown>()        ;
  const unsafeUsageThreads = new Set<string>()                              ;

  function startThread(threadId: string) {
    if (historyTruncated || totals.has(threadId)) return;
    totals.set(threadId, { inputTokens: 0, outputTokens: 0, cachedInputTokens: 0, reasoningOutputTokens: 0, totalTokens: 0, cacheWriteInputTokens: 0 });
  }

  function latestTurn(threadId: string) {
    for (let index = turns.length - 1; index >= 0; index--) {
      const turn = turns[index];
      if (turn?.threadId === threadId) return turn;
    }
    return undefined;
  }

  function begin(turn: UsageTurn) {
    const { threadId } = turn;
    const previous = latestTurn(threadId);
    const baseline = previous ? (previous.endedAt ? turnTotals.get(previous) ?? null : null) : totals.get(threadId) ?? null ;
    baselines.set(turn, historyTruncated || unsafeUsageThreads.has(threadId) ? null : baseline);
  }

  function mergePending(pending: UsageTurn, existing: UsageTurn) {
    baselines.set(existing, baselines.get(pending) ?? null);
    const observed = turnTotals.get(existing) ;
    const baseline = baselines .get(existing) ;
    existing.usage = observed && baseline ? subtract(observed, baseline) : null;
    existing.usageBasis = existing.usage ? "total_delta" : "unavailable";
    if (existing.usage && !existing.usageSeries.length) existing.usageSeries.push(existing.usage.totalTokens);
  }

  function observe(turn: UsageTurn, value: unknown): boolean {
    const { threadId } = turn;
    const tokenUsage = record(value);
    const total      = usage (tokenUsage.total) ;
    const last       = usage (tokenUsage.last ) ;
    if (!total || !last) return false;
    const previous  = turnTotals.get(turn)                                                                             ;
    const latest    = latestTurn(threadId);
    const reference = previous ?? (latest === turn ? totals.get(threadId) : undefined)                                 ;
    turnTotals.set(turn, total);
    turn.lastRequestUsage = last;
    if (reference && !subtract(total, reference)) {
      unsafeUsageThreads.add(threadId);
      if (latest === turn) totals.set(threadId, total);
      for (const affected of turns.slice(turns.indexOf(turn))) {
        if (affected.threadId !== threadId) continue;
        baselines.set(affected, null);
        affected.usage       = null          ;
        affected.usageBasis  = "unavailable" ;
        affected.usageSeries = []            ;
      }
      return false;
    }
    if (latest === turn) totals.set(threadId, total);
    else if (!previous || Object.values(subtract(total, previous) ?? {}).some((value) => value > 0)) {
      // 이전 턴 증가가 섞인 이후 snapshot은 다음 턴의 안전 기준도 될 수 없다.
      unsafeUsageThreads.add(threadId);
      const index = turns.indexOf(turn);
      for (const subsequent of turns.slice(index + 1)) {
        if (subsequent.threadId !== threadId) continue;
        baselines.set(subsequent, null);
        turnTotals.delete(subsequent);
        subsequent.usage       = null          ;
        subsequent.usageBasis  = "unavailable" ;
        subsequent.usageSeries = []            ;
      }
    }
    const baseline = baselines.get(turn);
    turn.usage = baseline ? subtract(total, baseline) : null;
    turn.usageBasis = turn.usage ? "total_delta" : "unavailable";
    if (turn.usage && turn.usageSeries.at(-1) !== turn.usage.totalTokens) turn.usageSeries.push(turn.usage.totalTokens);
    return true;
  }

  return { startThread, begin, mergePending, observe, total: (threadId: string) => totals.get(threadId) ?? null };
}
