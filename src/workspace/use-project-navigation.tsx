/**
 * 프로젝트 목록과 사이드바, 대화 탭에서 발생하는 선택 전환을 같은 정책으로 연결한다.
 * @architecture arch.chat.workspace
 * @implements RESP-CHAT-WORKSPACE
 */
import { appBuildInfo } from "../platform/model/build-info";
import { useProjectCatalog } from "../projects/use-project-catalog";
import type { SidebarPage } from "../sidebar/navigation";
import { WorkspaceSidebar } from "../sidebar/sidebar";
import { createTransitions } from "./selection/transitions";
import { useDashboard } from "./dashboard/use-dashboard";
import { ProjectList, projectTabsFor } from "../projects/project-list";
import { SessionSwitcher, SessionTabs } from "../projects/session-tabs";
import type { useWorkspaceTab, WorkspaceTabProps } from "./use-workspace-tab";

export function useProjectNavigation(tab: ReturnType<typeof useWorkspaceTab>,
  props: Pick<WorkspaceTabProps, "session" | "active" | "sessionTabs" | "sidebarExpanded" | "onSidebarToggle">) {
  const { session, active, sessionTabs, sidebarExpanded: chatNavigationOpen, onSidebarToggle } = props;
  const { api, selection, chat, view, setView, monitoring, chatNavigationToggle, toggleChatPanel } = tab;
  const { projectListOpen, setProjectListOpen, projectListButton, listPanel, closeProjectList } = tab.projectList;
  const { monitorButton, setPanel } = monitoring;
  const { workspace, threadId, switching } = selection;
  const { selectionRef, threadRef } = selection.transition;
  const { stream, selectionBlocked, setInputNotice, setError } = chat;
  const { failedDraft, hasDraft } = chat.draft;
  const { autoReportHint, clearReportHint, consumeEvents } = stream;
  const { list, refresh: refreshConversations, clear: clearConversations } = stream.catalog;
  const { rememberReading, restoreReading } = stream.reading;
  const { statusText } = stream.status;
  const sessionId = session.id;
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

  function openDashboardProject(project: (typeof projects)[number]) {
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
    onConnect    : (project: (typeof projects)[number]) => { void changeProject(project, "dashboard"); } ,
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

  return {
    dashboard, currentProject, projects, showRpaStandard,
    projectPanel : projectListOpen && <ProjectList {...projectList} />,
    sidebar      : <WorkspaceSidebar {...sidebar}/>,
    chatTabs     : sessionTabs && view === "chat" && <SessionTabs {...sessionTabs} {...projectTabs}/>,
  };
}
