/**
 * 한 탭에서 채팅과 패널 상태를 소유하고 닫기 가능 여부를 상위 탭에 알린다.
 * @architecture arch.chat.workspace
 * @implements RESP-CHAT-WORKSPACE
 */
import { useEffect, useRef, useState } from "react";
import { useSessionApi } from "../bridge/renderer/session-api";
import { useSelection } from "./selection/use-selection";
import { useProjectList } from "./switcher/project-list";
import { useMonitoring } from "./monitoring/monitoring-view";
import { useWorkspaceChat } from "./use-workspace-chat";
import { useRendererProbe } from "../diagnostics/renderer-probe";
import type { SessionCloseState, SessionTabsProps } from "./switcher/session-tabs";
import type { ChatTheme } from "../contracts/model/chat";
import type { NativeSessionSummary } from "../contracts/model/session";
import type { WorkspaceView } from "./sidebar/navigation";

export interface WorkspaceTabProps {
  sidebarExpanded: boolean;
  onSidebarToggle(): void;
  agentOverride: boolean | null;
  onAgentChange(open: boolean): void;
  session: NativeSessionSummary; active: boolean; initial: boolean;
  theme: ChatTheme;
  themeReady: boolean;
  onThemeChange(theme: ChatTheme): Promise<void>;
  onCloseState: (id: string, state: SessionCloseState) => void;
  sessionTabs?: SessionTabsProps;
}

interface CloseInput {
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

export function useWorkspaceTab(props: WorkspaceTabProps) {
  const { sidebarExpanded: chatNavigationOpen, onSidebarToggle, agentOverride, onAgentChange,
    session, active, initial, themeReady, onThemeChange, onCloseState } = props;
  const api           = useSessionApi() ;
  const sessionId     = session.id      ;
  const projectList = useProjectList(initial);
  const [compactChat        , setCompactChat       ] = useState(() => window.matchMedia("(max-width: 1040px)").matches);
  useEffect(() => {
    const media  = window.matchMedia("(max-width: 1040px)") ;
    const update = () => setCompactChat(media.matches)      ;
    update();
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);
  const [view              , setView             ] = useState<WorkspaceView>(initial ? "start" : "chat");
  const chatAgentOpen = agentOverride ?? (view === "chat" && !compactChat);
  const selection = useSelection();
  const chatNavigationToggle = useRef<HTMLButtonElement>(null)  ;
  const agentToggleRef = useRef<HTMLButtonElement>(null);
  const monitoring = useMonitoring(active && view === "monitoring", projectList.projectListOpen, setView, agentToggleRef, chatNavigationToggle) ;
  const chat = useWorkspaceChat({
    api, selection, session, active, view, chatNavigationOpen, chatAgentOpen, agentToggleRef, themeReady, onThemeChange, setView,
  });

  const { sending, setError } = chat;
  const { failedDraft, hasDraft } = chat.draft;
  const { reading, chatInput, status } = chat.stream;
  const { working, approvals } = chatInput;
  const { switching } = selection;
  useEffect(() => {
    onCloseState(sessionId, tabCloseState({
      compacting: status.compacting, sending, switching, working, approvals,
      failed: failedDraft !== null, hasDraft, hasOtherDraft: reading.hasOtherDraft,
    }));
  }, [sessionId, reading.currentKey, sending, switching, status.compacting, working, approvals, failedDraft, hasDraft, onCloseState]);

  const toggleChatPanel = (panel: "navigation" | "agent") => {
    chat.stream.reading.scroll.capturePanelAnchor();
    if (panel === "navigation") onSidebarToggle();
    else onAgentChange(!chatAgentOpen);
  };

  useRendererProbe({ api, initial, openActivity: () => monitoring.setPanel("activity"), onError: setError });

  return {
    api, selection, chat, projectList, monitoring, view, setView,
    chatNavigationToggle, agentToggleRef, chatAgentOpen, toggleChatPanel,
  };
}
