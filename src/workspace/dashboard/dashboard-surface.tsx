/**
 * @architecture arch.chat.workspace
 * @implements RESP-CHAT-WORKSPACE
 */
import      { DashboardView      } from "../../dashboard/renderer/dashboard-view"  ;
import      { OperationsView     } from "../../operations/renderer/operations-view" ;
import type { WorkspaceSelection } from "../../shared"          ;
import type { WorkspaceView      } from "../sidebar/navigation" ;
import type { useDashboard       } from "./use-dashboard"       ;

interface DashboardSurfaceProps {
  active         : boolean                         ;
  workspace      : WorkspaceSelection | null       ;
  view           : WorkspaceView                   ;
  targetKey      : string | null                   ;
  operationFocus : string                          ;
  dashboard      : ReturnType<typeof useDashboard> ;
  onFta(id: string): void;
  onMap(id: string): void;
}

export function DashboardSurface(props: DashboardSurfaceProps) {
  const { active, workspace, view, targetKey, operationFocus, onFta, onMap } = props           ;
  const { snapshot, loading, error, onLoadWork, refreshDashboard           } = props.dashboard ;
  const projectKey = view === "dashboard"
    ? targetKey ?? snapshot?.projects.find(item => item.project.path === workspace?.path)?.project.key ?? workspace?.workspaceKey
    : undefined;
  const operations = view === "home" || view === "fta-operations"
    || (view === "dashboard" && workspace?.name.toLowerCase() === "fta원산지");

  return <section className="dashboard-shell" hidden={!operations && view !== "dashboard"}
    data-testid={view === "home" ? "view-page" : "target-dashboard"}>
    {active && workspace && operations && <OperationsView
      key={workspace.workspaceKey + workspace.selectionEpoch + view} workspace={workspace}
      project={view !== "home"} focused={operationFocus} dashboard={snapshot} onFta={onFta} onMap={onMap}/>}
    {view !== "fta-operations" && <DashboardView
      key={`${workspace?.workspaceKey}:${workspace?.selectionEpoch}`} snapshot={snapshot}
      loading={loading} error={error || null} projectKey={projectKey}
      onRefresh={() => { void refreshDashboard(); }} onLoadWork={onLoadWork}/>}
    {view === "dashboard" && targetKey !== "www" && <p className="dashboard-scope-note">생태계는 현재 WWW 빌드의 구조를 표시합니다. 선택 프로젝트의 자동 분석은 제공하지 않습니다.</p>}
  </section>;
}
