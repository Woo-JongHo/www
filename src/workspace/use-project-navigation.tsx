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
  props: Pick<WorkspaceTabProps, "session" | "active" | "sessionTabs" | "panels">,
  renderToggle: (id: string) => React.ReactNode) {
  const { session, active, sessionTabs, panels } = props;
  const { api, selection, chat, view, setView, monitoring, chatNavigationOpen } = tab;
  const { projectListOpen, setProjectListOpen, projectListButton, listPanel, closeProjectList } = tab.projectList;
  const { monitorButton } = monitoring;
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
  const brand = <div className="brand" title={`커밋 ${appBuildInfo.commit} · 소스 ${appBuildInfo.sourceDigest}`}>
    <span>WWW <small data-testid={projectListOpen ? undefined : "build-version"}>{appBuildInfo.label}</small></span>
    {renderToggle(sidebarId)}
  </div>;
  const projectList = {
    id           : `project-list-${sessionId}` ,
    sidebarMode, brand,
    hidden       : false        ,
    panelRef     : listPanel                   ,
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
    monitoring.navigate(page);
    if (page === "reports") clearReportHint();
  };

  const sidebar = {
    id            : `workspace-sidebar-${sessionId}`        ,
    sidebarMode,
    hidden        : projectListOpen ,
    header        : {
      brand: !projectListOpen && brand,
      projectButton   : projectListButton                   ,
      openProjects    : () => { if (!chatNavigationOpen) panels.expandNavigation(); setProjectListOpen(true); }      ,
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
