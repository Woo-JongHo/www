/**
 * 작업 화면별 첫 열기와 숨김·해제 시점을 소유한다.
 * @architecture arch.chat.workspace
 * @implements RESP-CHAT-WORKSPACE
 */
import { useEffect, useState } from "react";
import { EcosystemView } from "../../ecosystem/renderer/ecosystem-view";
import { NodeMapView } from "../../node-map/renderer/node-map-view";
import { RpaStandardView } from "../../node-map/renderer/rpa-standard-view";
import { ReportsView } from "../../reports/renderer/reports-view";
import type { useWorkspaceTab } from "../use-workspace-tab";

type Tab = ReturnType<typeof useWorkspaceTab>;

interface Surfaces {
  active: boolean;
  view: Tab["view"];
  workspace: Tab["selection"]["workspace"];
  sessionId: string;
  mapUnit: string;
  showRpaStandard: boolean;
}

// 보고서는 처음 열 때만 준비하고 같은 프로젝트의 다른 화면을 보는 동안에도 유지한다.
function ProjectReports({ visible }: { visible: boolean }) {
  const [opened, setOpened] = useState(false);
  useEffect(() => { if (visible) setOpened(true); }, [visible]);
  return opened ? <div className="reports-screen" hidden={!visible}><ReportsView active={visible}/></div> : null;
}

export function WorkspaceSurfaces({ active, view, workspace, sessionId, mapUnit, showRpaStandard }: Surfaces) {
  return <>
    <EcosystemView hidden={!active || view !== "ecosystem"} namespace={sessionId}/>
    {active && view === "node-map" && workspace && <NodeMapView key={workspace.workspaceKey} workspace={workspace} initialUnit={mapUnit}/>}
    {active && view === "rpa-standard" && showRpaStandard && workspace && <RpaStandardView key={`${workspace.workspaceKey}:${workspace.selectionEpoch}`} workspace={workspace}/>}
    <ProjectReports key={workspace?.workspaceKey} visible={active && view === "reports"}/>
  </>;
}
