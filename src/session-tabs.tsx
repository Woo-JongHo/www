/**
 * @architecture arch.chat.workspace
 * @implements RESP-CHAT-WORKSPACE
 */
import type { KeyboardEvent } from "react";
import { ACTIVE_SUBAGENT_CLOSE_REASON, type NativeSessionSummary, type ProjectInfo } from "./shared";

interface ClosePermission { allowed: boolean; reason?: string }
export interface SessionTabsProps {
  tabs: NativeSessionSummary[];
  activeId: string;
  onSelect: (id: string) => void;
  onCreate: () => void;
  onClose: (id: string) => void;
  creating: boolean;
  canCreate?: boolean;
  error?: string;
  orientation?: "horizontal" | "vertical";
  projects?: readonly ProjectInfo[];
  selectionBlocked?: boolean;
  onOpenProject?: (key: string) => void;
  canClose?: (id: string) => ClosePermission;
}

export function sessionTabDestination(key: string, index: number, count: number, orientation: "horizontal" | "vertical" = "horizontal"): number | null {
  if (count < 1) return null;
  if (key === (orientation === "vertical" ? "ArrowDown" : "ArrowRight")) return (index + 1) % count;
  if (key === (orientation === "vertical" ? "ArrowUp" : "ArrowLeft")) return (index + count - 1) % count;
  if (key === "Home") return 0;
  if (key === "End") return count - 1;
  return null;
}

export function SessionTabs({ tabs, activeId, onSelect, onCreate, onClose, creating, canCreate = true, error, canClose, projects = [], selectionBlocked = false, onOpenProject, orientation = "horizontal" }: SessionTabsProps) {
  const entries = new Map<string, { key: string; label: string; group: string; sessions: NativeSessionSummary[] }>();
  entries.set("www", { key: "www", label: "www", group: "WOO", sessions: [] });
  for (const project of projects) {
    entries.set(project.workspaceKey, { key: project.workspaceKey, label: project.name, group: "RPA", sessions: [] });
  }
  const unassigned: NativeSessionSummary[] = [];
  for (const tab of tabs) {
    const key = tab.workspace.isWww ? "www" : tab.workspace.workspaceKey;
    const entry = entries.get(key);
    if (entry) entry.sessions.push(tab);
    else unassigned.push(tab);
  }
  const groups = ["WOO", "RPA"].map(label => ({
    label, projects: [...entries.values()].filter(entry => entry.group === label),
  }));
  const orderedTabs = [...groups.flatMap(group => group.projects.flatMap(project => project.sessions)), ...unassigned];
  function navigate(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    const destination = sessionTabDestination(event.key, index, tabs.length, orientation);
    if (destination === null) return;
    event.preventDefault();
    const target = orderedTabs[destination];
    if (target) onSelect(target.id);
  }
  function renderTab(tab: NativeSessionSummary) {
    const permission = canClose?.(tab.id);
    const subagentRunning = (tab.activeSubagentCount ?? 0) > 0;
    const reason = tabs.length === 1 ? "마지막 탭은 닫을 수 없습니다." : tab.approvalCount > 0 ? "승인 요청을 처리한 뒤 닫을 수 있습니다." : subagentRunning ? ACTIVE_SUBAGENT_CLOSE_REASON : tab.busy ? "실행이 끝난 뒤 닫을 수 있습니다." : permission && !permission.allowed ? permission.reason || "이 탭은 지금 닫을 수 없습니다." : "";
    return <div className={`session-tab-item${tab.id === activeId ? " is-active" : ""}`} key={tab.id}>
      <button type="button" role="tab" id={`session-tab-${tab.id}`} aria-controls={`session-panel-${tab.id}`} aria-describedby={reason ? `session-close-reason-${tab.id}` : undefined} aria-selected={tab.id === activeId} tabIndex={tab.id === activeId ? 0 : -1} onClick={() => onSelect(tab.id)} onKeyDown={(event) => navigate(event, orderedTabs.indexOf(tab))}>
        <span className="session-tab-title" title={tab.title}>{tab.title}</span><span className="session-tab-project" title={tab.workspace.path}>{tab.workspace.name}</span>
        {tab.busy && <span className="session-tab-state running">실행 중</span>}
        {!tab.busy && subagentRunning && <span className="session-tab-state running">하위 작업 중</span>}
        {tab.approvalCount > 0 && <span className="session-tab-state approval">승인 {tab.approvalCount}</span>}
        {tab.failed && <span className="session-tab-state failed">실패</span>}
      </button>
      <button type="button" className="session-tab-close" aria-label={`${tab.title} 탭 닫기${reason ? `: ${reason}` : ""}`} title={reason || `${tab.title} 탭 닫기`} disabled={Boolean(reason)} onClick={() => onClose(tab.id)}>×</button>
      {reason && <span className="sr-only" id={`session-close-reason-${tab.id}`}>{reason}</span>}
    </div>;
  }
  return <div className="session-tabs-bar">
    <div className="session-tabs-list" role="tablist" aria-label="Codex 대화 탭" aria-orientation={orientation}>
      {groups.map(group => <div key={group.label} className="tab-project-group" role="group" aria-label={group.label}>
        <strong className="tab-group-label">{group.label}</strong>
        {group.projects.map(project => <div key={project.key} className="tab-project">
          <button type="button" className="tab-project-name" disabled={!onOpenProject || (selectionBlocked && !project.sessions.some(tab => tab.id === activeId))}
            onClick={() => onOpenProject?.(project.key)}>{project.label}</button>
          {project.sessions.map(renderTab)}
        </div>)}
      </div>)}
      {unassigned.map(renderTab)}
    </div>
    <button type="button" className="session-tab-create" onClick={onCreate} disabled={creating || !canCreate} aria-label="새 대화 탭 추가" title={creating ? "탭을 추가하는 중" : !canCreate ? "작업 폴더를 선택해 주세요" : "새 대화 탭 추가"}>＋</button>
    {error && <span className="session-tabs-error" role="alert">{error}</span>}
  </div>;
}
