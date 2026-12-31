/**
 * 열린 세션의 관측된 요약을 비교한다.
 * @architecture arch.chat.workspace
 * @implements RESP-CHAT-WORKSPACE
 */
import { useEffect, useState } from "react";
import type { NativeSessionSummary } from "../shared";
import type { MonitorDestination } from "./model/session-monitoring";

type Status = "approval" | "failed" | "working" | "idle";

function status(session: NativeSessionSummary): Status {
  if (session.approvalCount > 0) return "approval";
  if (session.failed) return "failed";
  if (session.busy) return "working";
  return "idle";
}

const labels: Record<Status, string> = { approval: "승인 대기", failed: "실패", working: "실행 중", idle: "대기" };

export function SessionMonitoringList({ sessions, currentId, onSelect, visible = true }: {
  sessions: readonly NativeSessionSummary[];
  currentId: string;
  visible?: boolean;
  onSelect(id: string, destination: MonitorDestination): void;
}) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!visible || !sessions.some(session => session.busy)) return;
    setNow(Date.now());
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [visible, sessions]);
  const [filter, setFilter] = useState<Status | "all">("all");
  const visibleSessions = sessions.filter(session => filter === "all" || status(session) === filter);
  return <section className="monitoring-sessions" aria-label="열린 대화 실행 현황">
    <h2>열린 대화 실행 현황</h2>
    <p>이 창에서 열린 탭만 표시합니다. 닫힌 탭과 관측되지 않은 작업은 포함하지 않습니다.</p>
    <div className="monitoring-session-filters" aria-label="상태 필터">
      {(["all", "approval", "failed", "working", "idle"] as const).map(value => <button key={value} type="button"
        aria-pressed={filter === value} onClick={() => setFilter(value)}>
        {value === "all" ? "전체" : labels[value]} {value === "all" ? sessions.length : sessions.filter(session => status(session) === value).length}
      </button>)}
    </div>
    {visibleSessions.length === 0 ? <p>해당 상태의 열린 대화가 없습니다.</p> : <ul>
      {visibleSessions.map(session => {
        const state = status(session);
        const timing = session.latestTurnTiming;
        const events = session.latestTurnEvents ?? [];
        const latest = events.reduce<typeof events[number] | undefined>((found, event) =>
          Number.isFinite(Date.parse(event.at)) && (!found || Date.parse(event.at) > Date.parse(found.at)) ? event : found, undefined);
        const start = timing ? Date.parse(timing.startedAt) : NaN;
        const end = timing?.endedAt ? Date.parse(timing.endedAt)
          : session.busy && session.activeTurnId === timing?.turnId ? now : NaN;
        const elapsed = Number.isFinite(start) && Number.isFinite(end) && end >= start
          ? `${Math.floor((end - start) / 1000)}초` : "미제공";
        return <li key={session.id}>
          <button type="button" onClick={() => onSelect(session.id, state === "approval" ? "approval" : state === "failed" ? "failed" : "activity")}
            aria-label={`${session.workspace.name} ${session.title} ${labels[state]} 열기`}>
            <strong>{session.title}</strong><span>{session.workspace.name} · {labels[state]}{session.id === currentId ? " · 현재 탭" : ""}</span>
            <small>{timing ? `최근 요청 시작 ${timing.startedAt}${timing.endedAt ? ` · 종료 ${timing.endedAt}` : ""}` : "최근 요청 시간 미제공"} · 경과 {elapsed}</small>
            <small>{latest ? `보관된 최근 사건 ${latest.method} · ${latest.at}` : "최근 사건 미제공"}</small>
          </button>
        </li>;
      })}
    </ul>}
  </section>;
}
