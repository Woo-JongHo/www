/**
 * 한 탭의 프로젝트 선택과 대화 흐름을 연결하고 작업 화면을 조립한다.
 *
 * @moduleApi
 * @architecture arch.chat.workspace
 * @implements RESP-CHAT-WORKSPACE
 */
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

  return <>
    {projectPanel}
    {sidebar}
    {view === "start" && <main className="workbench-start" aria-label="대화 시작" data-testid="workbench-start">
      <header><span>Codex Native</span><h1>새 대화</h1></header>
      <p>왼쪽에서 작업할 프로젝트를 선택하세요.</p>
    </main>}
    <DashboardSurface active={active} workspace={workspace} view={view} dashboard={dashboard}/>
    <ChatStage chat={chat} active={active} visible={view === "chat"} theme={theme} tabs={chatTabs}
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
