/**
 * 한 탭에서 채팅과 패널 상태를 소유하고 닫기 판정에 필요한 상태를 상위 탭에 알린다.
 * @architecture arch.chat.workspace
 * @implements RESP-CHAT-WORKSPACE
 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";
import type { MonitorDestination } from "../monitor/model/session-monitoring";
import      { useRendererProbe             } from "../diagnostics/renderer-probe" ;
import      { useProjectList               } from "../projects/project-list"      ;
import      { useWorkspaceChat             } from "./use-workspace-chat"          ;
import type { CloseInput, SessionTabsProps } from "../projects/session-tabs"      ;
import type { ChatTheme, NativeSessionSummary, SidebarPage, WorkspaceView, MonitorPanel } from "../shared";

export interface WorkspaceTabProps {
  panels: {
    navigationOpen: boolean;
    toggleNavigation(): void;
    expandNavigation(): void;
    agentOpen(view: WorkspaceView): boolean;
    setAgentOpen(open: boolean): void;
  };
  session: NativeSessionSummary; active: boolean; initial: boolean;
  theme: ChatTheme;
  themeReady: boolean;
  onThemeChange(theme: ChatTheme): Promise<void>;
  onCloseState: (id: string, state: CloseInput) => void;
  sessionTabs?: SessionTabsProps;
  monitorSessions?: readonly NativeSessionSummary[];
  onMonitorSelect?(id: string, destination: MonitorDestination): void;
  monitorRequest?: { id: string; destination: MonitorDestination; serial: number } | null;
}

function useMonitoring(
  view                 : WorkspaceView                         ,
  promptInput          : RefObject<HTMLTextAreaElement | null> ,
  visible              : boolean                               ,
  projectListOpen      : boolean                               ,
  setView              : (view: WorkspaceView) => void         ,
  agentToggleRef       : RefObject<HTMLButtonElement | null>   ,
  chatNavigationToggle : RefObject<HTMLButtonElement | null>   ,
) {
  const origin        = useRef<WorkspaceView | null>(null) ;
  const monitorButton = useRef<HTMLButtonElement>(null)    ;
  const [panel, setPanel] = useState<MonitorPanel>("activity");
  const [eventFilter, setEventFilter] = useState<"all" | "errors" | "warnings" | "failure">("all");
  const closeMonitor = useCallback(() => {
    const previous = origin.current;
    origin.current = null;
    setView(previous ?? "chat");
    requestAnimationFrame(() => {
      const trigger = previous && previous !== "chat" ? agentToggleRef.current : monitorButton.current;
      if (trigger?.checkVisibility()) trigger.focus();
      else chatNavigationToggle.current?.focus();
    });
  }, [setView, chatNavigationToggle, agentToggleRef]);
  useEffect(() => {
    if (!visible || projectListOpen) return;
    const handleEscape = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented || event.isComposing) return;
      event.preventDefault();
      closeMonitor();
    };
    window.addEventListener("keydown", handleEscape);
    return () => window.removeEventListener("keydown", handleEscape);
  }, [visible, projectListOpen, closeMonitor]);
  function openActivity() {
    if (view !== "monitoring") origin.current = view;
    setView("monitoring");
    setPanel("activity");
  }
  function navigate(page: SidebarPage) {
    origin.current = null;
    setView(page);
    if (page === "monitoring") setPanel("activity");
  }
  function returnChat() {
    origin.current = null;
    setView("chat");
    requestAnimationFrame(() => promptInput.current?.focus());
  }
  return { visible, monitorButton, panel, setPanel, eventFilter, setEventFilter, closeMonitor, openActivity, navigate, returnChat };
}

export function useWorkspaceTab(props: WorkspaceTabProps) {
  const { panels, session, active, initial, themeReady, onThemeChange, onCloseState } = props;
  const chatNavigationOpen = panels.navigationOpen   ;
  const sessionId          = session.id              ;
  const projectList        = useProjectList(initial) ;
  const [view              , setView             ] = useState<WorkspaceView>(initial ? "start" : "chat");
  const chatAgentOpen        = panels.agentOpen(view)          ;
  const chatNavigationToggle = useRef<HTMLButtonElement>(null) ;
  const agentToggleRef       = useRef<HTMLButtonElement>(null) ;
  const chat = useWorkspaceChat({
    session, active, view, agentToggleRef, themeReady, onThemeChange, setView,
    catalogVisible: active && chatNavigationOpen && !projectList.projectListOpen && (view === "chat" || view === "work" || view === "ecosystem"),
  });

  const monitoring = useMonitoring(view, chat.promptInput, active && view === "monitoring",
    projectList.projectListOpen, setView, agentToggleRef, chatNavigationToggle);

  const handledMonitorRequest = useRef<number | null>(null);
  const [revealApproval, setRevealApproval] = useState(false);
  const { sameSession, events } = chat.stream;
  const { switching: monitorSelectionChanging } = chat.stream.selection;
  useEffect(() => {
    const request = props.monitorRequest;
    if (!active || !request || request.id !== sessionId || handledMonitorRequest.current === request.serial
      || monitorSelectionChanging || (session.threadId && !sameSession)) return;
    handledMonitorRequest.current = request.serial;
    if (request.destination === "approval") {
      setView("chat");
      setRevealApproval(true);
    }
    else {
      monitoring.navigate("monitoring");
      monitoring.setPanel(request.destination === "failed" ? "events" : "activity");
      if (request.destination === "failed") monitoring.setEventFilter("failure");
    }
  }, [active, props.monitorRequest, sessionId, session.threadId, sameSession, monitorSelectionChanging, events]);
  useLayoutEffect(() => {
    if (!active || view !== "chat" || !revealApproval) return;
    const frame = requestAnimationFrame(() => {
      const input = chat.promptInput.current;
      const approval = input?.closest(".session-surface")?.querySelector<HTMLElement>('[data-testid="approval-card"].open');
      if (!approval && session.approvalCount > 0) return;
      if (approval) {
        approval.scrollIntoView({ block: "nearest" });
        approval.focus({ preventScroll: true });
      } else input?.focus();
      setRevealApproval(false);
    });
    return () => cancelAnimationFrame(frame);
  }, [active, view, revealApproval, session.approvalCount, events, chat.promptInput]);

  const { sending, setError } = chat;
  const { api, selection } = chat.stream;
  useRendererProbe({ api, initial, openActivity: () => monitoring.setPanel("activity"), onError: setError });
  const { failedDraft, hasDraft } = chat.draft;
  const { reading, chatInput, status } = chat.stream;
  const { working, approvals } = chatInput;
  const { switching } = selection;
  useEffect(() => {
    onCloseState(sessionId, {
      compacting: status.compacting, sending, switching, working, approvals,
      failed: failedDraft !== null, hasDraft, hasOtherDraft: reading.hasOtherDraft,
    });
  }, [sessionId, reading.currentKey, sending, switching, status.compacting, working, approvals, failedDraft, hasDraft, onCloseState]);

  // 사건 수신 등 다른 렌더가 먼저 끝나도 패널이 바뀔 때까지 읽기 위치를 보존한다.
  const { capturePanelAnchor, restorePanelAnchor } = chat.stream.reading.scroll;
  useLayoutEffect(restorePanelAnchor, [restorePanelAnchor, chatNavigationOpen, chatAgentOpen]);
  return {
    api, selection, chat, projectList, monitoring, view, setView,
    navigation: {
      open: chatNavigationOpen,
      button: chatNavigationToggle,
      toggle() { capturePanelAnchor(); panels.toggleNavigation(); },
      openProjects() {
        if (!chatNavigationOpen) {
          capturePanelAnchor();
          panels.expandNavigation();
        }
        projectList.setProjectListOpen(true);
      },
    },
    agent: {
      open: chatAgentOpen,
      button: agentToggleRef,
      toggle() { capturePanelAnchor(); panels.setAgentOpen(!chatAgentOpen); },
    },
  };
}
