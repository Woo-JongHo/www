/** @verifies RESP-CHAT-WORKSPACE */
import { restoreBuild } from "./fixtures/workspace-build";
import { expect, test } from "bun:test";
import { renderToStaticMarkup as render } from "react-dom/server";
import { SessionShell } from "../src/workspace/layout/session-shell";
import { WorkspaceApp } from "../src/workspace/layout/workspace-app";
import { StatusBar } from "../src/workspace/layout/status-bar";
import { useWorkspaceTab, type WorkspaceTabProps } from "../src/workspace/use-workspace-tab";
import { useProjectNavigation } from "../src/workspace/use-project-navigation";
import { WorkspaceSidebar } from "../src/sidebar/sidebar";
import { SidebarView } from "../src/sidebar/sidebar-view";
import { ChatStage } from "../src/chat/chat-stage";
import { VerificationPanel } from "../src/verification/verification-panel";
import { FeedbackControl } from "../src/feedback/renderer/feedback-view";
import { useProjectCatalog } from "../src/projects/use-project-catalog";
import { useRendererProbe } from "../src/diagnostics/renderer-probe";
import type { useWorkspaceChat } from "../src/workspace/use-workspace-chat";
import type { useConversationStream } from "../src/workspace/selection/use-conversation-stream";
import type { useConversationCatalog } from "../src/workspace/selection/use-conversation-catalog";
import type { useVerification } from "../src/verification/use-verification";
import type { useReading } from "../src/chat/reading/use-reading";
import type { useScroll } from "../src/chat/reading/use-scroll";
import type { useCommands } from "../src/chat/commands/use-commands";
restoreBuild();

const props: WorkspaceTabProps = {
  panels: { navigationOpen: true, toggleNavigation() {}, expandNavigation() {}, agentOpen: () => false, setAgentOpen() {} },
  session: {
    id: "tab", title: "현재 대화", threadId: "thread", busy: false, approvalCount: 0, failed: false,
    connectionGeneration: 3, transport: "connected", activeTurnId: null, turnStarting: false,
    interrupting: false, compaction: { state: "idle" },
    workspace: { name: "프로젝트", path: "/repo", branch: null, changes: 0, workspaceKey: "repo",
      selectionEpoch: 1, processEpoch: "host", sessionId: "tab" },
  },
  active: true, initial: true, theme: "www-workbench", themeReady: true, onThemeChange: async () => {}, onCloseState() {},
};

function withWindow(run: () => void) {
  const previous = Object.getOwnPropertyDescriptor(globalThis, "window");
  try {
    Object.defineProperty(globalThis, "window", { value: { www: {}, matchMedia: () => ({ matches: false }) }, configurable: true });
    run();
  } finally {
    if (previous) Object.defineProperty(globalThis, "window", previous);
    else Reflect.deleteProperty(globalThis, "window");
  }
}

test("시작 탭과 대화 탭은 서로 다른 화면을 열고 빌드 식별자를 유지한다", () => withWindow(() => {
  expect(render(<SessionShell/>)).toContain("대화 탭을 준비");
  const start = render(<WorkspaceApp {...props}/>);
  const chat = render(<WorkspaceApp {...props} initial={false}/>);
  expect(start).toContain("workbench-start");
  expect(chat).not.toContain("workbench-start");
  expect(chat).toContain("workspace-agent-tab");
  expect(chat).toContain("fixture-build");
  expect(render(<FeedbackControl active sessionId="tab" threadId={null} canApply={false}/>)).toBe("");
}));

test("패널 버튼은 선택한 쪽만 전환하고 현재 탭의 열림 상태를 반영한다", () => withWindow(() => {
  const calls: string[] = [];
  const panels = {
    ...props.panels,
    navigationOpen: false,
    toggleNavigation: () => { calls.push("navigation"); },
    agentOpen: (view: string) => view === "chat",
    setAgentOpen: (open: boolean) => { calls.push("agent:" + open); },
  };
  function View() {
    const tab = useWorkspaceTab({ ...props, panels, initial: false });
    expect(tab.navigation.open).toBe(false);
    expect(tab.agent.open).toBe(true);
    tab.navigation.toggle();
    tab.agent.toggle();
    return null;
  }
  render(<View/>);
  expect(calls).toEqual(["navigation", "agent:false"]);
  const markup = render(<WorkspaceApp {...props} panels={panels} initial={false}/>);
  expect(markup).toContain('aria-label="사이드바 펼치기" aria-expanded="false"');
  expect(markup).toContain('aria-label="오른쪽 Agent 패널" aria-expanded="true"');
}));

test("프로젝트 목록은 접힌 탐색만 한 번 펼치고 Agent 선택을 건드리지 않는다", () => withWindow(() => {
  const changes: string[] = [];
  function View({ open }: { open: boolean }) {
    const panels = {
      ...props.panels,
      navigationOpen: open,
      expandNavigation: () => changes.push("expand"),
      setAgentOpen: () => changes.push("agent"),
    };
    const tab = useWorkspaceTab({ ...props, panels, initial: false });
    if (!tab.projectList.projectListOpen) tab.navigation.openProjects();
    return <span>{String(tab.projectList.projectListOpen)}</span>;
  }
  expect(render(<View open={true}/>)).toContain("true");
  expect(changes).toEqual([]);
  expect(render(<View open={false}/>)).toContain("true");
  expect(changes).toEqual(["expand"]);
}));

test("탭 구성은 현재 대화의 초안·스크롤·명령과 비어 있는 검증 목록을 구분한다", () => withWindow(() => {
  function View() {
    const tab = useWorkspaceTab({ ...props, initial: false });
    const nav = useProjectNavigation(tab, props, () => null);
    const chat: ReturnType<typeof useWorkspaceChat> = tab.chat;
    const stream: ReturnType<typeof useConversationStream> = chat.stream;
    const catalog: ReturnType<typeof useConversationCatalog> = stream.catalog;
    const reading: ReturnType<typeof useReading> = stream.reading;
    const scroll: ReturnType<typeof useScroll> = reading.scroll;
    const commands: ReturnType<typeof useCommands> = chat.commands;
    const verification: ReturnType<typeof useVerification> = chat.verification;
    expect(catalog.list.items).toEqual([]);
    expect(commands.pickers.themePickerOpen).toBe(false);
    expect(reading.hasOtherDraft()).toBe(false);
    expect(scroll.position()).toEqual({ scrollTop: 0, followTail: true, newContent: false });
    expect(verification.panel.visible).toBe(false);
    expect(nav.sidebar.type).toBe(WorkspaceSidebar);
    const sidebar = WorkspaceSidebar(nav.sidebar.props);
    expect(sidebar.type).toBe(SidebarView);
    return <>
      {sidebar}
      <ChatStage chat={chat} active visible theme={props.theme} tabs={nav.chatTabs} switching={false}
        sessionId="tab" threadId={null} connected={false}/>
      <VerificationPanel theme={props.theme} panel={{ ...verification.panel, visible: true }}/>
    </>;
  }
  const html = render(<View/>);
  for (const id of ["workspace-sidebar-tab", "prompt-input", "test-view"]) expect(html).toContain(id);
}));

test("프로젝트 목록은 선택이 없으면 IPC 전송을 막고 서버 렌더링에서는 진단을 시작하지 않는다", async () => {
  let refresh!: () => Promise<void>;
  let requests = 0;
  function View() {
    const tab = useWorkspaceTab(props);
    const catalog = useProjectCatalog({ listProjects: async () => { requests++; return []; },
      setProjectFavorite: async () => {} }, tab.selection, "tab", true, true);
    refresh = catalog.refreshProjects;
    useRendererProbe({ api: tab.api, initial: true, onError: () => requests++, openActivity: () => requests++ });
    return null;
  }
  withWindow(() => render(<View/>));
  await expect(refresh()).rejects.toThrow("프로젝트 선택");
  expect(requests).toBe(0);
});

test("상태 표시줄은 통신 경고와 세션 오류를 별도로 표시한다", () => {
  const html = render(<StatusBar statusText="준비" transport="closed" events={[]} projects={[]}
    warning={{ at: "2026-01-01T00:00:00Z", message: "protocol" }} projectStorageWarnings={[]} error="session failed"/>);
  for (const text of ["protocol", "session failed", "closed", "커밋 abc"]) expect(html).toContain(text);
});
