/**
 * @verifies RESP-CHAT-WORKSPACE
 * @verifies RESP-CHAT-ACTIVITY-VIEW
 * @verifies RESP-BLUEPRINT-VIEW
 * @verifies RESP-NATIVE-PROTOCOL
 */
import { panelWidth } from "../src/ecosystem/renderer/panel-divider";
import { expect, test } from "bun:test";
import type { ReactNode } from "react";
import { renderToStaticMarkup as render } from "react-dom/server";
import { projectAgentOverview } from "../src/activity/model/agent-overview";
import { AgentOverviewView } from "../src/activity/renderer/agent-overview-view";
import { SessionApiProvider, useSessionApi, useSessionId } from "../src/bridge/renderer/session-api";
import { EcosystemView } from "../src/ecosystem/renderer/ecosystem-view";
import { UnitDetail } from "../src/node-map/renderer/node-map-detail";
import { RpaStandardView } from "../src/node-map/renderer/rpa-standard-view";
import { OperationsView } from "../src/operations/renderer/operations-view";
import { DashboardSurface } from "../src/workspace/dashboard/dashboard-surface";
import { LineIcon } from "../src/sidebar/line-icon";
import { ProjectListView } from "../src/projects/project-list-view";
import { WorkspaceSurfaces } from "../src/workspace/layout/workspace-surfaces";
import type { MapNode } from "../src/contracts/model/node-map";
import type { WorkspaceSelection } from "../src/contracts/model/workspace";

const workspace: WorkspaceSelection = {
  workspaceKey: "w", processEpoch: "p", selectionEpoch: 3, sessionId: "tab",
  path: "/fixtures", name: "FTA원산지", branch: null, changes: 0,
};

function unexpected(): never { throw Error("초기 화면에서 사용자 동작을 실행했습니다."); }

function inTab(children: ReactNode, api: object = {}) {
  const previous = Object.getOwnPropertyDescriptor(globalThis, "window");
  Object.defineProperty(globalThis, "window", { configurable: true, value: { www: api } });
  try {
    return render(<SessionApiProvider id="tab">{children}</SessionApiProvider>);
  } finally {
    if (previous) Object.defineProperty(globalThis, "window", previous);
    else Reflect.deleteProperty(globalThis, "window");
  }
}

test("API 조회는 현재 탭 ID를 전달하고 다른 탭의 추가 지시는 브리지에 보내지 않는다", async () => {
  const calls: string[] = [];
  const apis: ReturnType<typeof useSessionApi>[] = [];
  function Reader() {
    apis.push(useSessionApi());
    return <span>{useSessionId()}</span>;
  }
  const output = inTab(<Reader/>, {
    workspace(id: string) { calls.push(id); return Promise.resolve(workspace); },
    steerTurn: unexpected,
  });
  expect(output).toBe("<span>tab</span>");
  const api = apis[0];
  expect(await api.workspace()).toBe(workspace);
  expect(calls).toEqual(["tab"]);
  await expect(api.steerTurn({ ...workspace, sessionId: "other" }, "thread", "turn", "text", "message"))
    .rejects.toThrow("다른 대화 탭");
});

test("공통 탐색기와 Agent 경계는 모든 활성 화면에서 열린 패널에만 나타난다", () => {
  const page = (view: React.ComponentProps<typeof WorkspaceSurfaces>["view"], active = true, open = true) => inTab(
    <WorkspaceSurfaces navigation={{ open, toggle: unexpected }} agent={{ open, toggle: unexpected }} {...{ active, view, workspace }} showRpaStandard={false} sessionId="tab" mapUnit=""/>
  );
  for (const view of ["start", "home", "dashboard", "chat", "work", "monitoring", "tests", "reports", "node-map", "rpa-standard", "fta-operations", "ecosystem"] as const) {
    const output = page(view);
    expect(output).toContain(view === "ecosystem" ? 'data-side="mapNavigation"' : 'data-side="navigation"');
    expect(output).toContain('data-side="agent"');
  }
  expect(page("work", false)).not.toContain("panel-divider");
  expect(page("work", true, false)).not.toContain("panel-divider");
});

test("비활성 탭이나 프로필 없는 프로젝트는 RPA 표준 화면을 만들지 않는다", () => {
  const page = (active: boolean, showRpaStandard: boolean) => inTab(
    <WorkspaceSurfaces navigation={{ open: true, toggle: unexpected }} agent={{ open: false, toggle: unexpected }} {...{ active, showRpaStandard, workspace }} view="rpa-standard" sessionId="tab" mapUnit=""/>
  );
  const pending = inTab(<RpaStandardView workspace={workspace}/>);
  expect(pending).toContain("RPA 표준을 불러오는 중");
  expect(page(true, true)).toContain(pending);
  expect(page(true, false)).not.toContain("RPA 표준을 불러오는 중");
  expect(page(false, true)).not.toContain("RPA 표준을 불러오는 중");
  const map = inTab(<EcosystemView hidden={false} namespace="tab"/>);
  expect(map).toContain("WWW 구조 지도를 불러오는 중입니다.");
  expect(map).not.toContain('class="ecosystem-shell" hidden');
  expect(page(true, true)).toContain('class="ecosystem-shell" hidden');
  expect(page(true, true)).not.toContain('aria-label="생태계 노드 검색"');
  expect(map).not.toContain('aria-label="생태계 노드 검색"');
});

test("FTA 프로젝트의 작업 화면은 전체 운영 목록과 프로젝트별 운영 화면을 구분한다", () => {
  const dashboard = {
    snapshot: null, loading: false, error: "", targetKey: "fta-origin", operationFocus: "", mapUnit: "",
    onLoadWork: unexpected, refreshDashboard: unexpected, setTargetKey: unexpected, openOperations: unexpected, openMap: unexpected,
  };
  const operation = inTab(<OperationsView workspace={workspace} project focused="" dashboard={null} onFta={unexpected} onMap={unexpected}/>);
  const page = (active: boolean, view: "home" | "dashboard") => inTab(<DashboardSurface {...{ active, view, workspace, dashboard }}/>);
  expect(operation).toContain("FTA 원산지 운영");
  expect(page(true, "dashboard")).toContain(operation);
  expect(page(true, "home")).toContain("전체 프로젝트 대시보드");
  expect(page(false, "dashboard")).not.toContain("FTA 원산지 운영");
});

test("전환 제한 중에는 현재 프로젝트만 다시 열 수 있고 접힌 메뉴도 이름을 제공한다", () => {
  const current = { projectId: "p", isWww: false, groupId: "g", group: "G", name: "현재", path: "/current", favorite: false, workspaceKey: "w" };
  const other = { ...current, projectId: "other", workspaceKey: "o", name: "다른", path: "/other" };
  const output = render(<ProjectListView
    id="projects" hidden={false} panelRef={null} brand="test" canClose={false} sessionSwitcher={null}
    sidebarMode="rail" groups={[{ id: "g", label: "G", projects: [current, other] }]} empty={false} error=""
    workspaceKey="w" selectionBlocked favoritePending={false}
    onOpen={unexpected} onFavorite={unexpected} onConnect={unexpected} onClose={unexpected}
    onHome={unexpected}
  />);
  const selectedButton = output.match(/data-project-id="p"><button([^>]*)>/)?.[1];
  const otherButton    = output.match(/data-project-id="other"><button([^>]*)>/)?.[1];
  expect(selectedButton).toContain('aria-current="true"');
  expect(selectedButton).not.toContain("disabled");
  expect(otherButton).toContain("disabled");
  expect(output).toContain(render(<LineIcon kind="folder"/>) + "<span>현재</span>");
  const icon = render(<LineIcon kind="dashboard"/>);
  expect(icon).toContain('aria-hidden="true"');
  expect(icon).toContain('focusable="false"');
  expect(output).toContain('aria-label="전체 대시보드">' + icon);
});

test("정책이 없는 이전 지도에서는 재실행 가능 여부를 확정하지 않는다", () => {
  const task: MapNode = { id: "task", kind: "task", name: "신고", parent: null, path: null, symbol: null, line: null, endLine: null };
  const unit: MapNode = { ...task, id: "step", name: "제출", parent: task.id, kind: "unit" };
  const output = render(<UnitDetail task={task} unit={unit} anchor={null} siblings={[unit]} onChoose={unexpected} onClose={unexpected}/>);
  expect(output).toContain("<dt>재실행</dt><dd>확인 필요</dd>");
  expect(output).toContain("저장된 함수 본문이 없습니다.");
  expect(output).not.toContain("<select");
});

test("전송 중에는 직전 턴의 계획을 현재 요청처럼 노출하지 않는다", () => {
  const event = { kind: "notification", at: "2026-12-29T00:00:00Z" } as const;
  const projection = projectAgentOverview([
    { ...event, seq: 1, method: "turn/started", params: { threadId: "a", turn: { id: "turn" } } },
    { ...event, seq: 2, method: "turn/plan/updated", params: { threadId: "a", turnId: "turn", plan: [{ step: "직전 계획", status: "inProgress" }] } },
  ], "a");
  const view = (sending: boolean) => render(<AgentOverviewView projection={projection} sending={sending} showActivityContext/>);
  expect(view(false)).toContain("직전 계획");
  expect(view(true)).not.toContain("직전 계획");
  expect(view(true)).toContain("전송 중");
});

test("사이드바는 0까지 줄이고 상세 패널 최소 폭과 본문 공간은 유지한다", () => {
  expect(panelWidth("detail", 200, 560)).toBe(280);
  expect(panelWidth("mapNavigation", 800, 500)).toBe(500);
  expect(panelWidth("navigation", 50, 380)).toBe(50);
  expect(panelWidth("agent", 50, 380)).toBe(50);
  expect(panelWidth("mapNavigation", -10, 380)).toBe(0);
  expect(panelWidth("agent", 0, 380)).toBe(0);
  expect(panelWidth("agent", 850, 380)).toBe(380);
  expect(panelWidth("navigation", 298.8, 380)).toBe(299);
});
