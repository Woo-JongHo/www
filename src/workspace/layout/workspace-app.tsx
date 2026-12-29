/**
 * 한 탭의 프로젝트 선택과 대화 흐름을 연결하고 작업 화면을 조립한다.
 *
 * @moduleApi
 * @architecture arch.chat.workspace
 * @implements RESP-CHAT-WORKSPACE
 */
import { useEffect, useState } from "react";
import { MonitoringView } from "../../monitor/monitoring-view";
import { StatusBar } from "./status-bar";
import { VerificationPanel } from "../../verification/verification-panel";
import { ResourceActivitySidebar } from "../../activity/renderer/native-activity-view";
import { ChatStage } from "../../chat/chat-stage";
import { CommandPickers } from "../../chat/commands/command-view";
import { WorkspaceSurfaces } from "./workspace-surfaces";
import { DashboardSurface } from "../dashboard/dashboard-surface";
import { useWorkspaceTab, type WorkspaceTabProps } from "../use-workspace-tab";
import { useProjectNavigation } from "../use-project-navigation";

// 좌우 패널의 수동 선택과 화면 너비는 창당 한 번만 구독하고, 탭별 화면과 포커스는 유지한다.
export function useWindowPanels() {
  const [sidebarExpanded, setSidebarExpanded] = useState(true);
  const [agentOverride, onAgentChange] = useState<boolean | null>(null);
  const [compactChat        , setCompactChat       ] = useState(() => window.matchMedia("(max-width: 1040px)").matches);
  useEffect(() => {
    const media  = window.matchMedia("(max-width: 1040px)") ;
    const update = () => setCompactChat(media.matches)      ;
    update();
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);
  return {
    sidebarExpanded, onSidebarToggle: () => setSidebarExpanded(open => !open),
    agentOverride, onAgentChange, defaultAgentOpen: !compactChat,
  };
}

export function WorkspaceApp(props: WorkspaceTabProps) {
  const { session, active, theme } = props;
  const tab = useWorkspaceTab(props);
  const { chat, selection, view, setView, monitoring, agentToggleRef, chatAgentOpen, toggleChatPanel } = tab;
  const { dashboard, currentProject, projects, showRpaStandard, projectPanel, sidebar, chatTabs } = useProjectNavigation(tab, props);
  const { workspace, threadId, resources, projectStorageWarnings, switching } = selection;
  const { stream, sending, pendingPrompt, promptInput, error } = chat;
  const { events, activityState, projection, agentOverview, chatInput, sameSession } = stream;
  const { activeBlocks, approvalCount } = stream.turn;
  const { statusText } = stream.status;
  const { testSummary, verificationPending, openTests, openWorkVerification, panel } = chat.verification;
  const sessionId = session.id;
  const agentPanelId = `workspace-agent-${sessionId}`;

  return <>
    {active && <CommandPickers theme={theme} {...chat.commands.pickers}/>}
    {projectPanel}
    {sidebar}
    {view === "start" && <main className="workbench-start" aria-label="대화 시작" data-testid="workbench-start">
      <header><span>Codex Native</span><h1>새 대화</h1></header>
      <p>왼쪽에서 작업할 프로젝트를 선택하세요.</p>
    </main>}
    <DashboardSurface active={active} workspace={workspace} view={view} dashboard={dashboard}/>
    <main className="work" data-chat-theme={theme} hidden={view !== "chat"}>
      {chatTabs}
      <ChatStage chat={chat} active={active && view === "chat"} switching={switching} sessionId={sessionId}
        threadId={threadId} connected={!!workspace} projectName={currentProject?.name ?? workspace?.name}/>
    </main>
    <div className="workspace-agent-rail">
      <button type="button" ref={agentToggleRef} className="sidebar-toggle workspace-agent-toggle"
        aria-label="오른쪽 Agent 패널" aria-expanded={chatAgentOpen} aria-controls={agentPanelId}
        title={chatAgentOpen ? "Agent 패널 닫기" : "Agent 패널 열기"} onClick={() => toggleChatPanel("agent")}>
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
          <rect x="3" y="5" width="18" height="14" rx="2"/><path d="M15 5v14"/>
        </svg>
      </button>
    </div>
    <ResourceActivitySidebar events={events} resources={resources} projection={agentOverview}
      onOpenTests={openTests} sending={sending || pendingPrompt !== null}
      id={agentPanelId} hidden={!active || !chatAgentOpen}
      onOpenMonitor={() => {
        if (view !== "monitoring") monitoring.origin.current = view;
        setView("monitoring");
        monitoring.setPanel("activity");
      }}/>
    {active && <VerificationPanel theme={theme} panel={panel}/>}
    <MonitoringView
      monitoring = {monitoring}
      theme      = {theme     }
      workspace  = {workspace }
      sessionId  = {sessionId }
      activity={{
        activityState, events, threadId, session: sameSession ? session : undefined,
        onOpenVerificationEvidence: openWorkVerification, verificationPending,
      }}
      sidebar={{ resources, projection: agentOverview, onOpenTests: openTests, sending }}
      overview={{ activeBlocks, approvalCount, projection, chatInput, statusText, testSummary }}
      onReturnChat={() => {
        monitoring.origin.current = null;
        setView("chat");
        requestAnimationFrame(() => promptInput.current?.focus());
      }}
    />
    <WorkspaceSurfaces active={active} view={view} workspace={workspace} sessionId={sessionId}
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
