/**
 * 한 탭의 프로젝트 선택과 대화 흐름을 연결하고 작업 화면을 조립한다.
 *
 * @moduleApi
 * @architecture arch.chat.workspace
 * @implements RESP-CHAT-WORKSPACE
 */
import { MonitoringView, useMonitoring } from "./monitoring/monitoring-view";
import { StatusBar } from "./status-bar";
import { appBuildInfo } from "../platform/model/build-info";
import { useRendererProbe } from "../diagnostics/renderer-probe";
import { VerificationPanel } from "./verification/verification-panel";
import { useProjectCatalog } from "./switcher/use-project-catalog";
import { ResourceActivitySidebar } from "../activity/renderer/native-activity-view";
import type { SidebarPage, WorkspaceView } from "./sidebar/navigation";
import { WorkspaceSidebar } from "./sidebar/sidebar";
import { useSelection } from "./selection/use-selection";
import { createTransitions } from "./selection/transitions";
import { useWorkspaceChat } from "./use-workspace-chat";
import { ChatStage } from "./chat-stage";
import { CommandPickers } from "../chat/commands/command-view";
import { WorkspaceSurfaces } from "./workspace-surfaces";
import { DashboardSurface } from "./dashboard/dashboard-surface";
import { useDashboard } from "./dashboard/use-dashboard";
import { useSessionApi } from "../bridge/renderer/session-api";
import { ProjectList, projectTabsFor, useProjectList } from "./switcher/project-list";
import { SessionSwitcher, SessionTabs, type SessionCloseState, type SessionTabsProps } from "./switcher/session-tabs";
import { useEffect, useRef, useState } from "react";
import type { ChatTheme, NativeSessionSummary, ProjectInfo } from "../shared";

export function WorkspaceApp({ sidebarExpanded: chatNavigationOpen, onSidebarToggle, agentOverride, onAgentChange, session, active, initial, theme, themeReady, onThemeChange, onCloseState, sessionTabs }: {
  sidebarExpanded: boolean;
  onSidebarToggle(): void;
  agentOverride: boolean | null;
  onAgentChange(open: boolean): void;
  session: NativeSessionSummary; active: boolean; initial: boolean;
  theme: ChatTheme;
  themeReady: boolean;
  onThemeChange(theme: ChatTheme): Promise<void>;
  onCloseState: (id: string, state: SessionCloseState) => void;
  sessionTabs?: SessionTabsProps;
}) {
  const api           = useSessionApi() ;
  const sessionId     = session.id      ;
  const { projectListOpen, setProjectListOpen, projectListButton, listPanel, closeProjectList } = useProjectList(initial);
  const [compactChat        , setCompactChat       ] = useState(() => window.matchMedia("(max-width: 1040px)").matches);
  useEffect(() => {
    const media  = window.matchMedia("(max-width: 1040px)") ;
    const update = () => setCompactChat(media.matches)      ;
    update();
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);
  const [view              , setView             ] = useState<WorkspaceView>(initial ? "start" : "chat");
  const chatAgentOpen = agentOverride ?? (view === "chat" && !compactChat);
  const selection = useSelection();
  const { workspace, threadId, resources, projectStorageWarnings, switching } = selection;
  const { selectionRef, threadRef } = selection.transition;
  const chatNavigationToggle = useRef<HTMLButtonElement>(null)  ;
  const agentToggleRef = useRef<HTMLButtonElement>(null);
  const monitoring = useMonitoring(active && view === "monitoring", projectListOpen, setView, agentToggleRef, chatNavigationToggle) ;
  const { monitorButton, setPanel } = monitoring;
  const chat = useWorkspaceChat({
    api, selection, session, active, view, chatNavigationOpen, chatAgentOpen, agentToggleRef, themeReady, onThemeChange, setView,
  });
  const { stream, selectionBlocked, sending, pendingPrompt, promptInput, setInputNotice, error, setError } = chat;
  const { failedDraft, hasDraft } = chat.draft;
  const { reading, events, activityState, projection, agentOverview, chatInput, sameSession, autoReportHint, clearReportHint, catalog, consumeEvents } = stream;
  const { list, refresh: refreshConversations, clear: clearConversations } = catalog;
  const { currentKey, rememberReading, restoreReading, scroll } = reading;
  const { activeBlocks, approvalCount } = stream.turn;
  const { compacting, statusText } = stream.status;
  const { testSummary, verificationPending, openTests, openWorkVerification, panel } = chat.verification;

  useEffect(() => {
    const reason = compacting ? "대화 압축이 끝난 뒤 닫을 수 있습니다."
      : sending || switching ? "요청·대화 준비가 끝난 뒤 닫을 수 있습니다."
      : chatInput.working ? "실행을 중단하고 결과를 확인한 뒤 닫아 주세요."
        : chatInput.approvals > 0 ? "승인 요청을 처리한 뒤 닫아 주세요."
          : failedDraft !== null ? "실패한 요청을 복원하거나 버린 뒤 닫아 주세요."
            : hasDraft || reading.hasOtherDraft()
              ? "이 탭의 대화에 남은 초안을 보내거나 비운 뒤 닫아 주세요." : undefined;
    onCloseState(sessionId, { allowed: reason === undefined, ...(reason ? { reason } : {}) });
  }, [sessionId, currentKey, sending, switching, compacting, chatInput.working, chatInput.approvals, failedDraft, hasDraft, onCloseState]);

  const dashboard = useDashboard(api, selection, view, setView);
  const { refreshDashboard, setTargetKey, openOperations, openMap } = dashboard;
  const {
    projects, projectError, setProjectError, projectLoading, favoritePending, refreshProjects, toggleFavorite,
  } = useProjectCatalog(api, selection, sessionId, active, projectListOpen);
  const currentProject  = projects.find(project => project.path && project.workspaceKey === workspace?.workspaceKey) ;
  const showRpaStandard = workspace?.hasRpaProfile === true && Boolean(currentProject)                               ;

  const { selectConversation, changeProject } = createTransitions({
    api, selectionBlocked, reopen: session.requiresReopen ? session : null,
    ...selection.transition,
    rememberReading, setError, setProjectError, consumeEvents,
    projectListOpen: () => listPanel.current !== null,
    restoreReadingState(result, projectChanged) {
      if (projectChanged) {
        clearConversations();
        clearReportHint();
      }
      restoreReading(threadRef.current, result.workspace.path);
      setInputNotice("");
    },
    onProject(project, destination) {
      setError("");
      setProjectError("");
      setTargetKey(project.projectId);
      setView(destination);
      setProjectListOpen(false);
    },
    onConversation() {
      setView("chat");
      void refreshConversations();
      void refreshProjects();
    },
  });

  function openDashboardProject(project: ProjectInfo) {
    if (!workspace || !selectionRef.current) return;
    if (project.workspaceKey === workspace.workspaceKey) {
      if (view === "home" || view === "start") {
        setTargetKey(project.projectId);
        setView("dashboard");
        if (view === "home") void refreshDashboard();
      }
      closeProjectList();
    } else { void changeProject(project, "dashboard"); }
  }

  const toggleChatPanel = (panel: "navigation" | "agent") => {
    scroll.capturePanelAnchor();
    if (panel === "navigation") onSidebarToggle();
    else onAgentChange(!chatAgentOpen);
  };

  useRendererProbe({
    api                                       ,
    initial                                   ,
    openActivity : () => setPanel("activity") ,
    onError      : setError
  });

  const projectTabs = projectTabsFor({
    projects,
    workspaceKey     : workspace?.workspaceKey                               ,
    selectionBlocked : !workspace || selectionBlocked || hasDraft            ,
    onCurrent        : () => { setView("chat"); setProjectListOpen(false); } ,
    onChange         : project => { void changeProject(project, "chat"); }   ,
  });
  const sessionSwitcher = sessionTabs && view !== "chat" && <SessionSwitcher {...sessionTabs} {...projectTabs}/>;

  const sidebarId = `${projectListOpen ? "project-list" : "workspace-sidebar"}-${sessionId}`;
  const sidebarMode = chatNavigationOpen ? "expanded" : "rail";
  const sidebarToggleLabel = chatNavigationOpen ? "사이드바 접기" : "사이드바 펼치기";
  const sidebarToggle = <button type="button" className="sidebar-toggle" ref={chatNavigationToggle}
    aria-label={sidebarToggleLabel} title={sidebarToggleLabel} aria-controls={sidebarId}
    aria-expanded={chatNavigationOpen} data-testid="sidebar-toggle" onClick={() => toggleChatPanel("navigation")}>
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
      <rect x="3" y="5" width="18" height="14" rx="2"/><path d="M9 5v14"/>
    </svg>
  </button>;
  const agentPanelId = `workspace-agent-${sessionId}`;

  const projectList = {
    id           : `project-list-${sessionId}` ,
    sidebarMode, sidebarToggle,
    hidden       : false        ,
    panelRef     : listPanel                   ,
    buildLabel   : appBuildInfo.label          ,
    workspaceKey : workspace?.workspaceKey     ,
    loading      : projectLoading              ,
    error        : projectError                ,
    view             ,
    projects         ,
    sessionSwitcher  ,
    selectionBlocked ,
    favoritePending  ,
    onClose      : closeProjectList                                                        ,
    onHome       : () => { setView("home"); setProjectListOpen(true); }                    ,
    onOpen       : openDashboardProject                                                    ,
    onFavorite   : toggleFavorite                                                          ,
    onConnect    : (project: ProjectInfo) => { void changeProject(project, "dashboard"); } ,
    onOperations : () => openOperations("")                                                ,
    onMap        : () => openMap("")                                                       ,
  };

  const navigate = (page: SidebarPage) => {
    monitoring.origin.current = null;
    setView(page);
    if (page === "reports") clearReportHint();
    if (page === "monitoring") setPanel("activity");
  };

  const sidebar = {
    id            : `workspace-sidebar-${sessionId}`        ,
    sidebarMode,
    hidden        : projectListOpen ,
    header        : {
      sidebarToggle: !projectListOpen && sidebarToggle,
      projectButton   : projectListButton                   ,
      openProjects    : () => { if (!chatNavigationOpen) onSidebarToggle(); setProjectListOpen(true); }      ,
      sessionSwitcher : !projectListOpen && sessionSwitcher ,
    },
    navigation    : {
      projectName : currentProject?.name      ,
      branch      : workspace?.branch         ,
      projectId   : currentProject?.projectId ,
      failedDraft : failedDraft !== null      ,
      reportHint  : autoReportHint            ,
      view            ,
      showRpaStandard ,
      monitorButton   ,
      navigate        ,
    },
    status        : statusText                              ,
    conversations : {
      ...list,
      threadId                     ,
      selectionBlocked             ,
      switching                    ,
      onSelect: selectConversation ,
    },
    workspace                                               ,
  };

  return <>
    {active && <CommandPickers theme={theme} {...chat.commands.pickers}/>}
    {projectListOpen && <ProjectList {...projectList} />}
    <WorkspaceSidebar {...sidebar}/>
    {view === "start" && <main className="workbench-start" aria-label="대화 시작" data-testid="workbench-start">
      <header><span>Codex Native</span><h1>새 대화</h1></header>
      <p>왼쪽에서 작업할 프로젝트를 선택하세요.</p>
    </main>}
    <DashboardSurface active={active} workspace={workspace} view={view} dashboard={dashboard}/>
    <main className="work" data-chat-theme={theme} hidden={view !== "chat"}>
      {sessionTabs && view === "chat" && <SessionTabs {...sessionTabs} {...projectTabs}/>}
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
        setPanel("activity");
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
