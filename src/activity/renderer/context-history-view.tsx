/**
 * @architecture arch.chat.activity.view
 * @implements RESP-CHAT-ACTIVITY-VIEW
 */
import { projectContextHistory } from "../model/context-history";
import type { AppEvent } from "../../contracts/model/events";
import type { NativeCompaction, NativeCompactionRecord } from "../../contracts/model/session";

function number(value: number | null): string {
  return value === null ? "미확인" : value.toLocaleString("ko-KR");
}

function time(value: string | null): string {
  if (!value) return "시각 미확인";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "시각 미확인" : date.toLocaleString("ko-KR", { hour12: false });
}

function cause(value: NativeCompactionRecord["cause"]): string {
  if (value === "manual") return "수동";
  if (value === "auto") return "자동";
  return "원인 미확인";
}

function outcome(value: NativeCompactionRecord["outcome"]): string {
  if (value === "completed") return "완료";
  if (value === "failed") return "실패";
  if (value === "timed_out") return "시간 초과";
  return "결과 미확인";
}

function comparison(row: NativeCompactionRecord): string {
  if (row.beforeContextTokens === null || row.afterContextTokens === null) return "전후 점유량 비교값 미제공";
  const delta = row.afterContextTokens - row.beforeContextTokens;
  return `${number(row.beforeContextTokens)} → ${number(row.afterContextTokens)} (${delta > 0 ? "+" : ""}${delta.toLocaleString("ko-KR")})`;
}

export function ContextHistoryView({ events, threadId, records = [], compaction, partial }: {
  events      : readonly AppEvent[]               ;
  threadId    : string | null                     ;
  records?    : readonly NativeCompactionRecord[] ;
  compaction? : NativeCompaction                  ;
  partial?    : boolean                           ;
}) {
  const projection = projectContextHistory(events, threadId, records, partial);
  const currentNotice = compaction && "message" in compaction ? compaction : null;
  return <details className="na-secondary-usage na-context-history" data-testid="context-history">
    <summary>컨텍스트·압축 이력 · 완료 {projection.completedCount}회</summary>
    <section aria-label="현재 컨텍스트"><div className="na-section-heading"><h3>현재 컨텍스트</h3><span className="na-subtle">확인된 값만 표시</span></div>
      <dl className="na-usage-rows"><div><dt>점유량</dt><dd>{number(projection.occupiedTokens)}</dd></div><div><dt>한도</dt><dd>{number(projection.limitTokens)}</dd></div></dl>
      <p className="na-subtle">누적 토큰과 최근 요청 토큰은 현재 점유량으로 사용하지 않습니다.</p>
    </section>
    {currentNotice && <p className="na-monitor-warning" role="status">최근 수동 압축 {outcome(currentNotice.state)} · {currentNotice.message}</p>}
    {projection.partial && <p className="na-warning" data-testid="context-history-partial">보관 범위 안의 부분 이력입니다. 이전 압축은 완료 횟수에 포함되지 않을 수 있습니다.</p>}
    {projection.records.length > 0 ? <ol className="na-track" aria-label="압축 이력">{projection.records.map((row) => <li className="na-entry" key={`${row.threadId}:${row.id}`}>
      <div className="na-entry-title"><strong>{cause(row.cause)}</strong><span className="na-entry-status">{outcome(row.outcome)}</span></div>
      <p><span>시작 <time dateTime={row.startedAt ?? undefined}>{time(row.startedAt)}</time></span> · <span>완료 <time dateTime={row.completedAt ?? undefined}>{time(row.completedAt)}</time></span> · {comparison(row)}</p>
      {row.message && <p>{row.message}</p>}
    </li>)}</ol> : <p className="na-empty">현재 대화에서 관측한 압축 이력이 없습니다.</p>}
  </details>;
}
