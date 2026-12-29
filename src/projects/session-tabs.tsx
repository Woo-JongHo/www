/**
 * @moduleApi
 * @architecture arch.chat.workspace
 * @implements RESP-CHAT-WORKSPACE
 */
import type { KeyboardEvent                     } from "react"        ;
import      { ACTIVE_SUBAGENT_CLOSE_REASON      } from "../contracts/model/session" ;
import type { NativeSessionSummary } from "../contracts/model/session";
import type { ProjectInfo } from "../contracts/model/workspace";


export interface SessionCloseState {
  allowed: boolean;
  reason?: string;
}

export interface CloseInput {
  compacting    : boolean;
  sending       : boolean;
  switching     : boolean;
  working       : boolean;
  approvals     : number;
  failed        : boolean;
  hasDraft      : boolean;
  hasOtherDraft(): boolean;
}

export function tabCloseState(input: CloseInput): SessionCloseState {
  const { compacting, sending, switching, working, approvals, failed, hasDraft, hasOtherDraft } = input;
  if (compacting) return { allowed: false, reason: "대화 압축이 끝난 뒤 닫을 수 있습니다." };
  if (sending || switching) return { allowed: false, reason: "요청·대화 준비가 끝난 뒤 닫을 수 있습니다." };
  if (working) return { allowed: false, reason: "실행을 중단하고 결과를 확인한 뒤 닫아 주세요." };
  if (approvals > 0) return { allowed: false, reason: "승인 요청을 처리한 뒤 닫아 주세요." };
  if (failed) return { allowed: false, reason: "실패한 요청을 복원하거나 버린 뒤 닫아 주세요." };
  if (hasDraft || hasOtherDraft()) return { allowed: false, reason: "이 탭의 대화에 남은 초안을 보내거나 비운 뒤 닫아 주세요." };
  return { allowed: true };
}

export interface SessionTabsProps {
  tabs              : NativeSessionSummary[]            ;
  activeId          : string                            ;
  onSelect          : (id: string) => void              ;
  onCreate          : () => void                        ;
  onClose           : (id: string) => void              ;
  creating          : boolean                           ;
  canCreate?        : boolean                           ;
  error?            : string                            ;
  orientation?      : "horizontal" | "vertical"         ;
  projects?         : readonly ProjectInfo[]            ;
  selectionBlocked? : boolean                           ;
  onOpenProject?    : (key: string) => void             ;
  canClose?         : (id: string) => SessionCloseState ;
}

export function sessionTabDestination(key: string, index: number, count: number, orientation: "horizontal" | "vertical" = "horizontal"): number | null {
  if (count < 1                                                        ) return null;
  if (key === (orientation === "vertical" ? "ArrowDown" : "ArrowRight")) return (index + 1) % count;
  if (key === (orientation === "vertical" ? "ArrowUp" : "ArrowLeft")   ) return (index + count - 1) % count;
  if (key === "Home"                                                   ) return 0;
  if (key === "End"                                                    ) return count - 1;
  return null;
}

export function groupCatalogProjects(projects: readonly ProjectInfo[]) {
  const groups = new Map<string, { id: string; label: string; projects: ProjectInfo[] }>();
  for (const project of projects) {
    const existing = groups.get(project.groupId);
    if (existing) existing.projects.push(project);
    else groups.set(project.groupId, { id: project.groupId, label: project.group, projects: [project] });
  }
  return [...groups.values()];
}

export function sessionsInWorkspace(tabs: readonly NativeSessionSummary[], id: string) {
  const workspaceKey = tabs.find(tab => tab.id === id)?.workspace.workspaceKey;
  return workspaceKey === undefined ? [] : tabs.filter(tab => tab.workspace.workspaceKey === workspaceKey);
}

/** 대화 화면에서는 가로 탭을, 나머지 화면에서는 접을 수 있는 세로 탭을 쓴다. */
export function SessionSwitcher(props: SessionTabsProps) {
  return (
    <details className="session-tabs-switcher">
      <summary>대화 탭</summary>
      <SessionTabs {...props} orientation="vertical"/>
    </details>
  );
}

/** 버튼 설명과 실제 닫기 직전 검사가 같은 우선순위를 사용한다. */
export function closeReason(tab: NativeSessionSummary, last: boolean, permission?: SessionCloseState) {
  if (last                              ) return "마지막 탭은 닫을 수 없습니다.";
  if (tab.approvalCount > 0             ) return "승인 요청을 처리한 뒤 닫을 수 있습니다.";
  if ((tab.activeSubagentCount ?? 0) > 0) return ACTIVE_SUBAGENT_CLOSE_REASON;
  if (tab.busy                          ) return "실행이 끝난 뒤 닫을 수 있습니다.";
  if (permission && !permission.allowed ) return permission.reason || "이 탭은 지금 닫을 수 없습니다.";
  return "";
}

export function SessionTabs(props: SessionTabsProps) {
  const {
    tabs, activeId, onSelect, onCreate, onClose, creating, canCreate = true, error, canClose,
    projects = [], selectionBlocked = false, onOpenProject, orientation = "horizontal",
  } = props;
  const groups   = groupCatalogProjects(projects)            ;
  const sessions = new Map<string, NativeSessionSummary[]>() ;
  for (const tab of tabs) {
    const key      = tab.workspace.workspaceKey ;
    const existing = sessions.get(key)          ;
    if (existing) existing.push(tab);
    else sessions.set(key, [tab]);
  }
  const connected   = new Set(projects.filter(project => project.workspaceKey).map(project => project.workspaceKey))                           ;
  const unassigned  = tabs.filter(tab => !connected.has(tab.workspace.workspaceKey))                                                           ;
  const orderedTabs = [...groups.flatMap(group => group.projects.flatMap(project => sessions.get(project.workspaceKey) ?? [])), ...unassigned] ;
  const visibleTabs = orientation === "horizontal" ? sessionsInWorkspace(tabs, activeId) : orderedTabs                                         ;
  function navigate(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    const destination = sessionTabDestination(event.key, index, visibleTabs.length, orientation);
    if (destination === null) return;
    event.preventDefault();
    const target = visibleTabs[destination];
    if (target) onSelect(target.id);
  }
  function renderTab(tab: NativeSessionSummary) {
    const permission      = canClose?.(tab.id)                                    ;
    const subagentRunning = (tab.activeSubagentCount ?? 0) > 0                    ;
    const reason          = closeReason(tab, sessionsInWorkspace(tabs, tab.id).length === 1, permission) ;
    const description     = reason ? `session-close-reason-${tab.id}` : undefined ;
    const closeLabel      = `${tab.title} 탭 닫기${reason ? `: ${reason}` : ""}`  ;

    return <div className={`session-tab-item${tab.id === activeId ? " is-active" : ""}`} key={tab.id}>
      <button
        type             = "button"
        role             = "tab"
        id               = {`session-tab-${tab.id}`                           }
        aria-controls    = {`session-panel-${tab.id}`                         }
        aria-describedby = {description                                       }
        aria-selected    = {tab.id === activeId                               }
        tabIndex         = {tab.id === activeId ? 0 : -1                      }
        onClick          = {()    => onSelect(tab.id)                         }
        onKeyDown        = {event => navigate(event, visibleTabs.indexOf(tab))}
      >
        <span className="session-tab-title" title={tab.title}>{tab.title}</span>
        {tab.busy && <span className="session-tab-state running">실행 중</span>}
        {!tab.busy && subagentRunning && <span className="session-tab-state running">하위 작업 중</span>}
        {tab.approvalCount > 0 && <span className="session-tab-state approval">승인 {tab.approvalCount}</span>}
        {tab.failed && <span className="session-tab-state failed">실패</span>}
      </button>
      <button
        type       = "button"
        className  = "session-tab-close"
        aria-label = {closeLabel           }
        title      = {reason || closeLabel }
        disabled   = {Boolean(reason)      }
        onClick    = {() => onClose(tab.id)}
      >
        ×
      </button>
      {reason && <span className="sr-only" id={`session-close-reason-${tab.id}`}>{reason}</span>}
    </div>;
  }
  const createTitle = creating ? "탭을 추가하는 중" : !canCreate ? "작업 폴더를 선택해 주세요" : "새 대화 탭 추가";

  return <div className="session-tabs-bar">
    <div className="session-tabs-list" role="tablist" aria-label="Codex 대화 탭" aria-orientation={orientation}>
      {orientation === "horizontal" && visibleTabs.map(renderTab)}
      {orientation === "vertical" && groups.map(group => <div key={group.id} className="tab-project-group" role="group" aria-label={group.label}>
        <strong className="tab-group-label">{group.label}</strong>
        {group.projects.map(project => {
          const projectTabs = sessions.get(project.workspaceKey) ?? []     ;
          const current     = projectTabs.some(tab => tab.id === activeId) ;
          return <div key={project.projectId} data-project-id={project.projectId} className="tab-project">
            <button type="button" className="tab-project-name" disabled={!project.path || !onOpenProject || (selectionBlocked && !current)}
              onClick={() => onOpenProject?.(project.projectId)}>{project.name}</button>
            {projectTabs.map(renderTab)}
          </div>;
        })}
      </div>)}
      {orientation === "vertical" && unassigned.map(renderTab)}
    </div>
    <button
      type       = "button"
      className  = "session-tab-create"
      onClick    = {onCreate              }
      disabled   = {creating || !canCreate}
      aria-label = "새 대화 탭 추가"
      title      = {createTitle           }
    >
      ＋
    </button>
    {error && <span className="session-tabs-error" role="alert">{error}</span>}
  </div>;
}
