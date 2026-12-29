/**
 * @architecture arch.chat.workspace
 * @implements RESP-CHAT-WORKSPACE
 */
import      { useCallback, useEffect, useRef, useState    } from "react"                      ;
import type { ComponentProps, RefObject                   } from "react"                      ;
import      { NativeActivityView, ResourceActivitySidebar } from "../../activity/renderer/native-activity-view" ;
import type { liveChatInput                               } from "../../chat/model/chat-state"           ;
import      { isVerificationCommand                       } from "../../chat/model/chat-status"          ;
import      { executionResultCounts                       } from "../../chat/model/projection"           ;
import type { Block, Projection, ExecutionResultCounts    } from "../../chat/model/projection"           ;
import type { ScopedAppEvent                              } from "../../contracts/model/events"               ;

import type { WorkspaceView } from "../sidebar/navigation";

export function useMonitoring(
  visible              : boolean                             ,
  projectListOpen      : boolean                             ,
  setView              : (view: WorkspaceView) => void              ,
  agentToggleRef       : RefObject<HTMLButtonElement | null> ,
  chatNavigationToggle : RefObject<HTMLButtonElement | null> ,
) {
  const origin = useRef<WorkspaceView | null>(null);
  const monitorButton = useRef<HTMLButtonElement>(null);
  const [panel, setPanel] = useState<"activity" | "overview" | "events">("activity");
  const closeMonitor = useCallback(() => {
    const previous = origin.current;
    origin.current = null;
    setView(previous ?? "chat");
    requestAnimationFrame(() => {
      const trigger = previous && previous !== "chat" ? agentToggleRef.current : monitorButton.current;
      if (trigger?.checkVisibility()) trigger.focus();
      else chatNavigationToggle.current?.focus();
    });
  }, [setView, chatNavigationToggle, agentToggleRef]);
  useEffect(() => {
    if (!visible || projectListOpen) return;
    const handleEscape = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented || event.isComposing) return;
      event.preventDefault();
      closeMonitor();
    };
    window.addEventListener("keydown", handleEscape);
    return () => window.removeEventListener("keydown", handleEscape);
  }, [visible, projectListOpen, closeMonitor]);
  return { origin, visible, monitorButton, panel, setPanel, closeMonitor };
}

type Monitoring = Omit<ReturnType<typeof useMonitoring>, "origin">;
type Activity = ComponentProps<typeof NativeActivityView>;

interface OverviewProps {
  activeBlocks  : readonly Block[]                                                                                     ;
  approvalCount : number                                                                                               ;
  projection    : Pick<Projection, "working" | "turn" | "historyTruncated">                                            ;
  chatInput     : Pick<ReturnType<typeof liveChatInput>, "transport" | "turn" | "interrupt" | "approvals" | "working"> ;
  statusText    : string                                                                                               ;
  testSummary?  : string                                                                                               ;
}

type MonitorActivity = Pick<Activity, "activityState" | "threadId" | "session" | "onOpenVerificationEvidence" | "verificationPending"> & { events: readonly ScopedAppEvent[] };
type MonitorSidebar = Pick<ComponentProps<typeof ResourceActivitySidebar>, "resources" | "projection" | "onOpenTests" | "sending">;

interface MonitoringProps {
  monitoring   : Monitoring                                                  ;
  theme        : string                                                      ;
  workspace    : { name: string; workspaceKey: string; path: string } | null ;
  sessionId    : string                                                      ;
  activity     : MonitorActivity                                             ;
  sidebar      : MonitorSidebar                                              ;
  overview     : OverviewProps                                               ;
  onReturnChat : () => void                                                  ;
}

export function MonitoringView({
  monitoring, theme, workspace, sessionId, activity, sidebar, overview, onReturnChat,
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
        대화로 돌아가기{overview.approvalCount ? ` · 승인 ${overview.approvalCount}건 처리` : ""}
      </button>
    </header>
    <ResourceActivitySidebar {...sidebar} events={events} hidden={!visible}
      testId="monitoring-overview" onOpenMonitor={() => setPanel("activity")}/>
    <NativeActivityView {...activity} key={workspace?.workspaceKey ?? "initial"} workspacePath={workspace?.path}
      hidden={!visible || panel !== "activity"} onClose={closeMonitor}
      onShowOverview={() => setPanel("overview")} onShowEvents={() => setPanel("events")}/>
    <MonitorDetails monitoring={monitoring} theme={theme} activity={activity} overview={overview}/>
  </section>;
}

function MonitorDetails({ monitoring, theme, activity, overview }: Pick<MonitoringProps, "monitoring" | "theme" | "activity" | "overview">) {
  const { visible, panel, setPanel, closeMonitor } = monitoring ;
  const { events, threadId                       } = activity   ;
  const hidden = !visible || panel === "activity";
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
        {events.map(event => <div className="entry" key={`${event.processEpoch}:${event.connectionGeneration}:${event.seq}`}>
          <span className="seq">{event.seq}</span><span className="prov">{event.kind}</span><span>{event.method}</span>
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

function verificationSummary(blocks: readonly Block[]) {
  const checks = blocks.filter(block => block.kind === "command").filter(block => isVerificationCommand(block.command));
  if (!checks.length) return "검사로 식별할 실행 근거 없음 · 미검증";
  const passed  = checks.filter(block => block.status === "completed"               ).length ;
  const failed  = checks.filter(block => block.status === "failed"                  ).length ;
  const unknown = checks.filter(block => block.status === "unknown" || block.running).length ;
  return `실제 검사 ${checks.length}개 · 성공 ${passed} · 실패 ${failed} · 미확인 ${unknown}`;
}

function MonitorOverview({ activeBlocks, approvalCount, projection, chatInput, statusText, testSummary }: OverviewProps) {
  const results      = executionResultCounts(activeBlocks)                            ;
  const explanations = activeBlocks.filter(block => block.kind === "explanation")     ;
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
        <span>{explanations.length ? explanations.map(block => block.text).filter(Boolean).join(" · ") : "Native 공개 설명 미제공"}</span>
      </div>
      <div className="entry">
        <span className="prov">관측 결과</span>
        <span>현재 턴 명령 {results.commands} · 파일 변경 {results.files} · 실패 {results.failed} · 거절 {results.declined} · 미확인 {results.unresolved}</span>
      </div>
      <div className="entry">
        <span className="prov">실제 검증</span><span>{testSummary ?? verificationSummary(activeBlocks)}</span>
      </div>
      <div className="entry">
        <span className="prov">미해결</span><span>{unresolvedText(approvalCount, results, chatInput.transport)}</span>
      </div>
    </div>
  </>;
}
