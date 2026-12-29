/**
 * 프로젝트 선택 패널의 열림 상태와 포커스, 목록과 탭의 이동 규칙을 관리한다.
 *
 * @moduleApi
 * @architecture arch.chat.workspace
 * @implements RESP-CHAT-WORKSPACE
 */
import      { useEffect, useRef, useState } from "react"                 ;
import type { ProjectInfo, WorkspaceView } from "../contracts/model/workspace"          ;
import      { ProjectListView             } from "./project-list-view"   ;
import type { ProjectListViewProps        } from "./project-list-view"   ;
import      { groupCatalogProjects        } from "./session-tabs"        ;

export function useProjectList(initial: boolean) {
  const [projectListOpen, setProjectListOpen] = useState(initial);
  const projectListButton = useRef<HTMLButtonElement>(null) ;
  const listPanel         = useRef<HTMLElement>(null)       ;
  const closeProjectList = () => {
    setProjectListOpen(false);
    requestAnimationFrame(() => {
      if (document.activeElement === document.body) projectListButton.current?.focus();
    });
  };
  useEffect(() => { if (projectListOpen) listPanel.current?.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus(); }, [projectListOpen]);

  return { projectListOpen, setProjectListOpen, projectListButton, listPanel, closeProjectList };
}

interface ProjectTabsInput {
  projects         : readonly ProjectInfo[] ;
  workspaceKey?    : string                 ;
  selectionBlocked : boolean                ;
  onCurrent(): void;
  onChange(project: ProjectInfo): void;
}

// 등록 정보는 유지하되 종료한 프로젝트를 선택 가능한 후보에서 제외한다.
function selectableProjects(projects: readonly ProjectInfo[]) {
  return projects.filter(project => project.projectId !== "fta-origin");
}

export function projectTabsFor(input: ProjectTabsInput) {
  const { workspaceKey, selectionBlocked, onCurrent, onChange } = input;
  const projects = selectableProjects(input.projects);

  function onOpenProject(id: string) {
    const project = projects.find(item => item.projectId === id);
    if (!project?.path) return;
    if (project.workspaceKey === workspaceKey) onCurrent();
    else onChange(project);
  }

  return { projects, selectionBlocked, onOpenProject };
}

interface ProjectListProps extends Omit<ProjectListViewProps, "groups" | "empty" | "canClose"> {
  projects : readonly ProjectInfo[] ;
  loading  : boolean                ;
  view     : WorkspaceView          ;
}

export function ProjectList({ projects, loading, view, ...panel }: ProjectListProps) {
  const visible  = selectableProjects(projects);
  const groups   = groupCatalogProjects(visible);
  const empty    = panel.workspaceKey !== undefined && !panel.error && !loading && visible.length === 0;
  const canClose = view !== "home"                                                                       ;

  return <ProjectListView {...panel} groups={groups} empty={empty} canClose={canClose} />;
}
