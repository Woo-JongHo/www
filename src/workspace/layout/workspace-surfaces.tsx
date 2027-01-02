/**
 * 작업 화면별 첫 열기와 숨김·해제 시점을 소유한다.
 * @architecture arch.chat.workspace
 * @implements RESP-CHAT-WORKSPACE
 */
import { useEffect, useState } from "react";
import { PanelDivider } from "../../ecosystem/renderer/panel-divider";
import { EcosystemView } from "../../ecosystem/renderer/ecosystem-view";
import { NodeMapView } from "../../node-map/renderer/node-map-view";
import { RpaStandardView } from "../../node-map/renderer/rpa-standard-view";
import { ReportsView } from "../../reports/renderer/reports-view";
import type { useWorkspaceTab } from "../use-workspace-tab";

type Tab = ReturnType<typeof useWorkspaceTab>;

interface Surfaces {
  active: boolean;
  navigation: Pick<Tab["navigation"], "open" | "toggle">;
  agent: Pick<Tab["agent"], "open" | "toggle">;
  view: Tab["view"];
  workspace: Tab["selection"]["workspace"];
  sessionId: string;
  chat?: Tab["chat"];
  mapUnit: string;
  showRpaStandard: boolean;
}

// 보고서는 처음 열 때만 준비하고 같은 프로젝트의 다른 화면을 보는 동안에도 유지한다.
function ProjectReports({ visible }: { visible: boolean }) {
  const [opened, setOpened] = useState(false);
  useEffect(() => { if (visible) setOpened(true); }, [visible]);
  return opened ? <div className="reports-screen" hidden={!visible}><ReportsView active={visible}/></div> : null;
}

function observeChat({ stream, sending, sendFailed }: Tab["chat"]) {
  const { chatInput, visibleTurnId, turn } = stream;
  const starting = chatInput.turn === "starting";
  const files = new Set<string>();
  // 새 전송을 준비하는 동안 화면에 남은 직전 턴의 결과는 집계하지 않는다.
  if (!sending && !starting && !sendFailed && visibleTurnId !== null) {
    for (const block of turn.activeBlocks) {
      if (block.kind !== "files" || block.status !== "completed" || block.running) continue;
      for (const change of block.changes) files.add(change.path);
    }
  }
  return {
    sending,
    sendFailed,
    turn: chatInput.turn,
    approvals: chatInput.approvals,
    files: files.size,
  };
}

export function WorkspaceSurfaces({ active, navigation, agent, view, workspace, sessionId, mapUnit, showRpaStandard, chat }: Surfaces) {
  const visible = active && view === "ecosystem";
  const observation = visible && chat?.stream.sameSession ? observeChat(chat) : undefined;
  return <>
    {active && navigation.open && <PanelDivider onCollapse={navigation.toggle} side={visible ? "mapNavigation" : "navigation"}/>}
    {active && agent.open && <PanelDivider onCollapse={agent.toggle} side="agent"/>}
    <EcosystemView hidden={!visible} namespace={sessionId} observation={observation}/>
    {active && view === "node-map" && workspace && <NodeMapView key={workspace.workspaceKey} workspace={workspace} initialUnit={mapUnit}/>}
    {active && view === "rpa-standard" && showRpaStandard && workspace && <RpaStandardView key={`${workspace.workspaceKey}:${workspace.selectionEpoch}`} workspace={workspace}/>}
    <ProjectReports key={workspace?.workspaceKey} visible={active && view === "reports"}/>
  </>;
}
