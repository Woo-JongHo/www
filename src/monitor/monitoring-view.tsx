/**
 * @moduleApi
 * @architecture arch.chat.workspace
 * @implements RESP-CHAT-WORKSPACE
 */
import { useState, type ComponentProps } from "react";
import { SessionMonitoringList } from "./session-monitoring-list";
import { currentFailure, eventMessage, eventSeverity, type MonitorDestination } from "./model/session-monitoring";
import type { NativeSessionSummary } from "../shared";
import      { NativeActivityView, ResourceActivitySidebar } from "../activity/renderer/native-activity-view" ;
import type { ExecutionResultCounts, InterruptState, ScopedAppEvent, TransportState, TurnState, MonitorPanel } from "../shared";

export interface Monitoring {
  visible: boolean;
  panel: MonitorPanel;
  setPanel(panel: Monitoring["panel"]): void;
  closeMonitor(): void;
  eventFilter?: "all" | "errors" | "warnings" | "failure";
  setEventFilter?(filter: "all" | "errors" | "warnings" | "failure"): void;
}
type Activity = ComponentProps<typeof NativeActivityView>;

interface OverviewProps {
  turn: {
    approvalCount: number;
    readOverview(): {
      results: ExecutionResultCounts;
      explanations: readonly string[];
      checks: { total: number; passed: number; failed: number; unknown: number };
    };
  };
  projection: { working: boolean; turn: TurnState; historyTruncated: boolean };
  chatInput: { transport: TransportState; turn: TurnState; interrupt: InterruptState; approvals: number; working: boolean };
  statusText    : string                                                                                               ;
  testSummary?  : string                                                                                               ;
}

type MonitorActivity = Pick<Activity, "activityState" | "threadId" | "session" | "onOpenVerificationEvidence" | "workVerification"> & { events: readonly ScopedAppEvent[] };
type MonitorSidebar = Pick<ComponentProps<typeof ResourceActivitySidebar>, "resources" | "projection" | "onOpenTests" | "sending">;

/** 채팅 옆 패널은 발송 대기 중에도 검증 결과를 확정하지 않는다. */
export function AgentRail({ toggle, pending, ...sidebar }: ComponentProps<typeof ResourceActivitySidebar> & {
  toggle: React.ReactNode;
  pending: boolean;
}) {
  return <>
    <div className="workspace-agent-rail">{toggle}</div>
    <ResourceActivitySidebar {...sidebar} sending={sidebar.sending || pending}/>
  </>;
}

interface MonitoringProps {
  monitoring   : Monitoring                                                  ;
  theme        : string                                                      ;
  workspace    : { name: string; workspaceKey: string; path: string } | null ;
  sessionId    : string                                                      ;
  activity     : MonitorActivity                                             ;
  sidebar      : MonitorSidebar                                              ;
  overview     : OverviewProps                                               ;
  onReturnChat : () => void                                                  ;
  sessions: readonly NativeSessionSummary[];
  onSelectSession(id: string, destination: MonitorDestination): void;
}

export function MonitoringView({
  monitoring, theme, workspace, sessionId, activity, sidebar, overview, onReturnChat, sessions, onSelectSession,
}: MonitoringProps) {
  const { visible, panel, setPanel, closeMonitor } = monitoring ;
  const { events, threadId                       } = activity   ;
  return <section className="monitoring-work" data-chat-theme={theme} hidden={!visible}
    data-testid="session-monitoring" aria-label="현재 세션 모니터링">
    <header className="monitoring-identity">
      <h1>세션 모니터링</h1>
      <p>{workspace?.name ?? "프로젝트 준비 중"} · 세션 <code>{sessionId}</code> · 대화 <code>{threadId ?? "새 대화 · 아직 생성하지 않음"}</code></p>
      <p>현재 선택한 탭의 공개 관측입니다. 실행 종료와 업무 완료는 다릅니다.</p>
      <button className="secondary" data-testid="monitoring-return-chat" onClick={onReturnChat}>
        대화로 돌아가기{overview.turn.approvalCount ? ` · 승인 ${overview.turn.approvalCount}건 처리` : ""}
      </button>
    </header>
    <SessionMonitoringList sessions={sessions} currentId={sessionId} onSelect={onSelectSession} visible={visible}/>
    <ResourceActivitySidebar {...sidebar} events={events} hidden={!visible}
      testId="monitoring-overview" onOpenMonitor={() => setPanel("activity")}/>
    <NativeActivityView {...activity} agentDiagnostics={sidebar.projection} key={workspace?.workspaceKey ?? "initial"} workspacePath={workspace?.path}
      hidden={!visible || panel !== "activity"} onClose={closeMonitor}
      onShowOverview={() => setPanel("overview")} onShowEvents={() => setPanel("events")}/>
    <MonitorDetails failure={sessions.find(session => session.id === sessionId && session.threadId === threadId)?.failureEvent}
      monitoring={monitoring} theme={theme} activity={activity} overview={overview}/>
  </section>;
}

function MonitorDetails({ monitoring, theme, activity, overview, failure }: Pick<MonitoringProps, "monitoring" | "theme" | "activity" | "overview"> & { failure?: ScopedAppEvent }) {
  const { visible, panel, setPanel, closeMonitor } = monitoring ;
  const { events, threadId                       } = activity   ;
  const hidden = !visible || panel === "activity";
  const [localFilter, setLocalFilter] = useState<"all" | "errors" | "warnings" | "failure">("all");
  const eventFilter = monitoring.eventFilter ?? localFilter;
  const setEventFilter = monitoring.setEventFilter ?? setLocalFilter;
  const filteredEvents = eventFilter === "failure" ? currentFailure(failure ? [failure] : events) : eventFilter === "all" ? events : events.filter(event => eventSeverity(event) === eventFilter);
  return <aside className="panel" data-chat-theme={theme} hidden={hidden}
    onKeyDown={event => { if (event.key === "Escape") closeMonitor(); }}>
    <div className="phead">
      <span className="logo"/><span className="title">Codex</span><span className="pill">{threadId ?? "새 스레드"}</span>
    </div>
    <div className="ptabs">
      <button aria-label="상세 모니터 닫기" onClick={closeMonitor}>닫기</button>
      <button className="ptab" onClick={() => setPanel("activity")}>흐름</button>
      <button className={`ptab ${panel === "overview" ? "active" : ""}`} onClick={() => setPanel("overview")}>개요</button>
      <button className={`ptab ${panel === "events" ? "active" : ""}`} onClick={() => setPanel("events")}>이벤트</button>
      <span className="aside">{events.length}{overview.projection.historyTruncated ? "+" : ""}</span>
    </div>
    <div className="pbody">
      {!hidden && panel === "overview" && <MonitorOverview {...overview}/>}
      {!hidden && panel === "events" && <div className="ledger">
        {overview.projection.historyTruncated && <div className="history-warning">이벤트 앞부분이 없어 완전한 기록이 아닙니다.</div>}
        <div className="monitoring-event-filters" aria-label="이벤트 필터">
          {(["all", "errors", "warnings"] as const).map(value => <button key={value} type="button"
            aria-pressed={eventFilter === value} onClick={() => setEventFilter(value)}>{value === "all" ? "전체" : value === "errors" ? "오류" : "경고"}</button>)}
        </div>
        {eventFilter === "failure" && <p>현재 요청의 실패 기록</p>}
        {filteredEvents.length === 0 && <p>해당하는 관측 사건이 없습니다.</p>}
        {filteredEvents.map(event => <div className="entry" key={`${event.processEpoch}:${event.connectionGeneration}:${event.seq}`}>
          <span className="seq">{event.seq}</span><span className="prov">{event.kind}</span><span>{event.method}</span><span style={{ overflowWrap: "anywhere" }}>{eventMessage(event)}</span>
        </div>)}
      </div>}
    </div>
    <div className="pfooter">
      <span className="src">로컬 Codex CLI · Native 출력은 신뢰하지 않는 데이터 · 승인 UI는 OS sandbox 보장이 아님</span>
    </div>
  </aside>;
}

function unresolvedText(approvals: number, results: ExecutionResultCounts, transport: string) {
  if (approvals                ) return `승인 ${approvals}건 대기`;
  if (results.failed           ) return `실패 실행 ${results.failed}건`;
  if (results.declined         ) return `거절된 실행 ${results.declined}건`;
  if (results.unresolved       ) return `결과 미확인 실행 ${results.unresolved}건`;
  if (transport !== "connected") return `연결 ${transport}`;
  return "현재 턴에서 관측된 차단 없음";
}

function MonitorOverview({ turn, projection, chatInput, statusText, testSummary }: OverviewProps) {
  const { approvalCount } = turn;
  const { results, explanations, checks } = turn.readOverview();
  const verification = checks.total
    ? `실제 검사 ${checks.total}개 · 성공 ${checks.passed} · 실패 ${checks.failed} · 미확인 ${checks.unknown}`
    : "검사로 식별할 실행 근거 없음 · 미검증";
  const blocked      = chatInput.approvals > 0 || approvalCount > 0                   ;
  const failed       = chatInput.turn === "failed" || chatInput.transport === "error" ;
  const statusTone = blocked ? "blocked"
    : failed ? "failed"
    : chatInput.working ? "working" : "idle";
  const glyph = approvalCount ? "!"
    : projection.working ? "·"
    : projection.turn === "failed" ? "×" : "○";
  return <>
    <div className={`headline t-${statusTone}`}>
      <span className="glyph">{glyph}</span>
      <div>
        <div className="h">{statusText}</div>
        <div className="sub">연결 {chatInput.transport} · 중단 {chatInput.interrupt === "accepted" ? "접수됨 · 최종 결과 대기" : chatInput.interrupt} · 턴 {chatInput.turn}</div>
      </div>
    </div>
    <div className="counts">
      <div className="count"><div className="n">{results.commands}</div><div className="l">현재 명령</div></div>
      <div className="count blocked"><div className="n">{approvalCount}</div><div className="l">현재 요청</div></div>
      <div className="count"><div className="n">{results.files}</div><div className="l">현재 변경</div></div>
    </div>
    <div className="ledger">
      <div className="entry">
        <span className="prov">공개 설명</span>
        <span>{explanations.length ? explanations.filter(Boolean).join(" · ") : "Native 공개 설명 미제공"}</span>
      </div>
      <div className="entry">
        <span className="prov">관측 결과</span>
        <span>현재 턴 명령 {results.commands} · 파일 변경 {results.files} · 실패 {results.failed} · 거절 {results.declined} · 미확인 {results.unresolved}</span>
      </div>
      <div className="entry">
        <span className="prov">실제 검증</span><span>{testSummary ?? verification}</span>
      </div>
      <div className="entry">
        <span className="prov">미해결</span><span>{unresolvedText(approvalCount, results, chatInput.transport)}</span>
      </div>
    </div>
  </>;
}
