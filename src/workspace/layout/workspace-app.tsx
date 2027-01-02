/**
 * 한 탭의 프로젝트 선택과 대화 흐름을 연결하고 작업 화면을 조립한다.
 *
 * @moduleApi
 * @architecture arch.chat.workspace
 * @implements RESP-CHAT-WORKSPACE
 */
import { useLayoutEffect, useMemo, useState } from "react";
import { workMessageSources, workSourceTarget } from "../selection/conversation-stream";
import { WorkView, type WorkViewInput } from "../../dashboard/renderer/work-view";
import { acceptedFixRequests } from "../../dashboard/renderer/work-model";
import { AgentRail, MonitoringView } from "../../monitor/monitoring-view";
import { StatusBar } from "./status-bar";
import { VerificationPanel } from "../../verification/verification-panel";
import { ChatStage } from "../../chat/chat-stage";
import { WorkspaceSurfaces } from "./workspace-surfaces";
import { DashboardSurface } from "../dashboard/dashboard-surface";
import { useWorkspaceTab, type WorkspaceTabProps } from "../use-workspace-tab";
import { useProjectNavigation } from "../use-project-navigation";

interface PanelToggleProps {
  side: "navigation" | "agent";
  controls: string;
  panel: { open: boolean; button: React.RefObject<HTMLButtonElement | null>; toggle(): void };
}

function PanelToggle({ panel, side, controls }: PanelToggleProps) {
  const left = side === "navigation";
  const { open, button, toggle } = panel;
  const label = left ? (open ? "사이드바 접기" : "사이드바 펼치기") : (open ? "Agent 패널 닫기" : "Agent 패널 열기");
  return <button type="button" ref={button}
    className={left ? "sidebar-toggle" : "sidebar-toggle workspace-agent-toggle"}
    data-testid={left ? "sidebar-toggle" : undefined} title={label}
    aria-label={label} aria-expanded={open} aria-controls={controls}
    onClick={toggle}>
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
      <rect x="3" y="5" width="18" height="14" rx="2"/><path d={left ? "M9 5v14" : "M15 5v14"}/>
    </svg>
  </button>;
}

function WorkSurface(props: WorkViewInput) {
  const [opened, setOpened] = useState(props.active);
  useLayoutEffect(() => { if (props.active) setOpened(true); }, [props.active]);
  if (!opened && !props.active) return null;
  return <div className="workspace-work-screen" hidden={!props.active}><WorkView {...props}/></div>;
}

export function WorkspaceApp(props: WorkspaceTabProps) {
  const { session, active, theme } = props;
  const tab = useWorkspaceTab(props);
  const { chat, selection, view, monitoring, navigation, agent } = tab;
  const { dashboard, currentProject, projects, showRpaStandard, projectPanel, sidebar, chatTabs } =
    useProjectNavigation(tab, props, id => <PanelToggle panel={navigation} side="navigation" controls={id}/>);
  const { workspace, threadId, resources, projectStorageWarnings, switching } = selection;
  const { stream, sending, pendingPrompt, error } = chat;
  const { events, activityState, projection, agentOverview, chatInput, sameSession } = stream;
  const { statusText } = stream.status;
  const { testSummary, workVerification, openTests, openWorkVerification, panel } = chat.verification;
  const sessionId = session.id;
  const agentPanelId = `workspace-agent-${sessionId}`;
  const workKey = JSON.stringify([workspace?.workspaceKey, workspace?.selectionEpoch, workspace?.processEpoch, threadId]);
  const [origin, setOrigin] = useState<{ key: string; trigger: Element | null } | null>(null);
  const workPanel = switching ? null : workVerification.panel;
  const workActive = active && view === "work" && !switching;
  const messageSources = useMemo(() => workActive && workPanel?.state === "available"
    ? workMessageSources(projection.blocks, threadId) : [], [workActive, workPanel?.state, projection.blocks, threadId]);
  const fixRequests = useMemo(() => workActive && sameSession && workPanel?.state === "available"
    ? acceptedFixRequests(projection.blocks, events, threadId) : [], [workActive, sameSession, workPanel?.state, projection.blocks, events, threadId]);
  const fromWork = origin?.key === workKey && !switching && view === "chat";
  useLayoutEffect(() => {
    if (!fromWork) setOrigin(null);
  }, [fromWork]);

  function openChat(source?: string, sourceThread?: string) {
    if (switching || !workspace || !selection.matchesSelection(workspace) || selection.transition.threadRef.current !== threadId) return;
    setOrigin({ key: workKey, trigger: document.activeElement });
    tab.setView("chat");
    requestAnimationFrame(() => {
      const transcript = stream.reading.scroll.transcriptRef.current;
      if (!transcript?.checkVisibility() || !selection.matchesSelection(workspace) || selection.transition.threadRef.current !== threadId) return;
      if (!source) {
        const approval = transcript.querySelector<HTMLElement>('[data-testid="approval-card"].open');
        (approval ?? chat.promptInput.current)?.focus();
        return;
      }
      const id = sourceThread && sourceThread !== threadId ? null : workSourceTarget(projection.blocks, threadId, source);
      const target = id && transcript.querySelector<HTMLElement>(`[data-work-message="${CSS.escape(id)}"]`);
      if (!target) {
        chat.setInputNotice("현재 불러온 대화에서 근거 메시지를 찾지 못했습니다. 이전 이력과 출처를 확인하세요.");
        transcript.focus();
        return;
      }
      const process = target.closest("details");
      if (process) process.open = true;
      target.tabIndex = -1;
      target.scrollIntoView({ block: "center" });
      target.focus({ preventScroll: true });
    });
  }

  function returnToWork() {
    tab.setView("work");
    requestAnimationFrame(() => {
      if (origin?.trigger instanceof HTMLElement && origin.trigger.checkVisibility()) origin.trigger.focus({ preventScroll: true });
    });
  }

  function draft(text: string) {
    if (switching || !workspace || !selection.matchesSelection(workspace) || selection.transition.threadRef.current !== threadId) return;
    const caret = chat.draft.composer.appendWorkDraft(text);
    chat.setInputNotice(caret === null ? "입력 한도를 넘어 Work 초안을 추가하지 않았습니다." : "Work 초안을 추가했습니다. 검토 후 직접 전송하세요.");
    openChat();
    if (caret !== null) requestAnimationFrame(() => chat.promptInput.current?.setSelectionRange(caret, caret));
  }

  return <>
    {projectPanel}
    {sidebar}
    {view === "start" && <main className="workbench-start" aria-label="대화 시작" data-testid="workbench-start">
      <header><span>Codex Native</span><h1>새 대화</h1></header>
      <p>왼쪽에서 작업할 프로젝트를 선택하세요.</p>
    </main>}
    <DashboardSurface active={active} workspace={workspace} view={view} dashboard={dashboard}/>
    <WorkSurface key={workKey} active={workActive} workspace={workspace} threadId={threadId} messageSources={messageSources} fixRequests={fixRequests}
      api={tab.api} panel={workPanel} snapshot={dashboard.snapshot} loading={dashboard.loading} error={dashboard.error}
      onLoadWork={dashboard.onLoadWork} refresh={dashboard.refreshDashboard} openChat={openChat} draft={draft}
      execution={!!workspace?.isWww && sameSession && workPanel?.state === "available" && !chat.selectionBlocked && chatInput.transport === "connected"}
      approval={sameSession && chatInput.approvals > 0 ? `사용자 승인 ${chatInput.approvals}건 대기` : undefined}/>
    <ChatStage chat={chat} active={active} visible={view === "chat"} theme={theme} tabs={chatTabs}
      returnToWork={fromWork ? returnToWork : undefined}
      switching={switching} sessionId={sessionId} threadId={threadId} connected={!!workspace}
      linkSelection={switching ? null : workspace}
      projectName={currentProject?.name ?? workspace?.name}/>
    <AgentRail events={events} resources={resources} projection={agentOverview}
      toggle={<PanelToggle panel={agent} side="agent" controls={agentPanelId}/>}
      onOpenTests={openTests} sending={sending} pending={pendingPrompt !== null}
      id={agentPanelId} hidden={!active || !agent.open}
      onOpenMonitor={monitoring.openActivity}/>
    {active && <VerificationPanel theme={theme} panel={panel}/>}
    <MonitoringView
      monitoring = {monitoring}
      theme      = {theme     }
      workspace  = {workspace }
      sessionId  = {sessionId }
      sessions   = {props.monitorSessions ?? [session]}
      onSelectSession = {props.onMonitorSelect ?? (() => {})}
      activity={{
        activityState, events, threadId, session: sameSession ? session : undefined,
        onOpenVerificationEvidence: openWorkVerification, workVerification,
      }}
      sidebar={{ resources, projection: agentOverview, onOpenTests: openTests, sending }}
      overview={{ turn: stream.turn, projection, chatInput, statusText, testSummary }}
      onReturnChat={() => monitoring.returnChat()}
    />
    <WorkspaceSurfaces active={active} view={view} workspace={workspace} sessionId={sessionId}
      navigationOpen={navigation.open} agentOpen={agent.open}
      chat={switching ? undefined : chat}
      mapUnit={dashboard.mapUnit} showRpaStandard={showRpaStandard}/>
    <StatusBar
      statusText             = {statusText                }
      transport              = {chatInput.transport       }
      events                 = {events                    }
      warning                = {projection.protocolWarning}
      projects               = {projects                  }
      projectStorageWarnings = {projectStorageWarnings    }
      error                  = {error                     }
    />
  </>;
}
