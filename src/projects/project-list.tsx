/**
 * 프로젝트 선택 패널의 열림 상태와 포커스, 목록과 탭의 이동 규칙을 관리한다.
 *
 * @moduleApi
 * @architecture arch.chat.workspace
 * @implements RESP-CHAT-WORKSPACE
 */
import      { useEffect, useRef, useState } from "react"                 ;
import type { ProjectInfo                 } from "../contracts/model/workspace"          ;
import type { WorkspaceView               } from "../sidebar/navigation" ;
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

export function projectTabsFor(input: ProjectTabsInput) {
  const { projects, workspaceKey, selectionBlocked, onCurrent, onChange } = input;

  function onOpenProject(id: string) {
    const project = projects.find(item => item.projectId === id);
    if (!project?.path) return;
    if (project.workspaceKey === workspaceKey) onCurrent();
    else onChange(project);
  }

  return { projects, selectionBlocked, onOpenProject };
}

interface ProjectListProps extends Omit<ProjectListViewProps, "groups" | "ftaName" | "empty" | "canClose"> {
  projects : readonly ProjectInfo[] ;
  loading  : boolean                ;
  view     : WorkspaceView          ;
}

export function ProjectList({ projects, loading, view, ...panel }: ProjectListProps) {
  const groups   = groupCatalogProjects(projects)                                                        ;
  const ftaName  = projects.find(project => project.projectId === "fta-origin")?.name                    ;
  const empty    = panel.workspaceKey !== undefined && !panel.error && !loading && projects.length === 0 ;
  const canClose = view !== "home"                                                                       ;

  return <ProjectListView {...panel} groups={groups} ftaName={ftaName} empty={empty} canClose={canClose} />;
}
