/**
 * 탭의 구독과 대화 기록, 읽는 위치를 같은 수명으로 관리한다.
 * @moduleApi
 * @architecture arch.chat.workspace
 * @implements RESP-CHAT-WORKSPACE
 */
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { subscribeSessionEvents } from "../../chat/events/session-events";
import { useFrameTiming } from "../../chat/events/use-frame-timing";
import { useReading } from "../../chat/reading/use-reading";
import type { NativeSessionSummary, ScopedAppEvent, WorkspaceView } from "../../shared";
import { useHistoryPage } from "./use-history-page";
import { advanceConversationStream, initialConversationStream } from "./conversation-stream";
import { useConversationProjection } from "./use-conversation-projection";
import { useConversationCatalog } from "./use-conversation-catalog";
import { useSessionApi } from "../../bridge/renderer/session-api";
import { useSelection } from "./use-selection";

interface StreamInput {
  session: NativeSessionSummary;
  sendState: { sending: boolean };
  draft: Parameters<typeof useReading>[0]["draft"];
  sending: boolean;
  active: boolean;
  view: WorkspaceView;
  chatNavigationOpen: boolean;
  chatAgentOpen: boolean;
  setError(message: string): void;
}

export function useConversationStream(input: StreamInput) {
  const api = useSessionApi();
  const selection = useSelection();
  const { session, sendState, draft, active, view, chatNavigationOpen, chatAgentOpen, setError } = input;
  const { workspace, threadId, liveConnection, requireSelection } = selection;
  const { selectionRef, threadRef, switchingRef } = selection.transition;
  const latestSession = useRef(session);
  latestSession.current = session;
  const [stream, setStream] = useState(initialConversationStream);
  // 렌더 전에 연달아 도착하는 사건도 직전 묶음의 결과부터 처리한다.
  const transcriptState = useRef(stream);
  const [autoReportHint, setAutoReportHint] = useState("");
  const [sendEventStart, setSendEventStart] = useState(Infinity);
  const timingReceipts = useRef(new Map<string, number | null>());
  const { events, historyControls, viewedPage } = useHistoryPage(api, workspace, threadId, stream.events);
  const reading = useReading({
    path: workspace?.path ?? "", chatVisible: view === "chat", threadId, draft, active,
    switchingRef, events, chatNavigationOpen, chatAgentOpen,
  });
  const { currentKey, scroll } = reading;
  const { transcriptRef, handleTranscriptScroll, resumeTranscriptTail } = scroll;
  const previousPage = useRef({ page: viewedPage, key: currentKey });
  useLayoutEffect(() => {
    const element = transcriptRef.current;
    if (viewedPage && element) {
      element.scrollTop = 0;
      handleTranscriptScroll(element);
    } else if (previousPage.current.page && previousPage.current.key === currentKey && !switchingRef.current) {
      resumeTranscriptTail();
    }
    previousPage.current = { page: viewedPage, key: currentKey };
  }, [viewedPage]);

  function consumeEvents(snapshot: readonly ScopedAppEvent[], live: readonly ScopedAppEvent[], reset = false, resetActivity = false) {
    const selected = selectionRef.current;
    if (!selected) return;
    const { next, newContent, generation } = advanceConversationStream(transcriptState.current, {
      selection: selected, threadId: threadRef.current, snapshot, live, reset, resetActivity, following: scroll.isFollowing(),
    });
    transcriptState.current = next;
    if (newContent) scroll.markNewContent();
    // 같은 선택의 재연결은 진행 중 전송의 성공·실패 처리를 취소하지 않는다.
    liveConnection.current = generation;
    setStream(next);
  }

  const catalog = useConversationCatalog({
    api, workspace, current: () => selectionRef.current, chatVisible: view === "chat",
    mapVisible: view === "ecosystem" && chatNavigationOpen,
  });
  useEffect(() => {
    if (!workspace || view !== "chat") return;
    void api.refreshActivity(requireSelection()).catch((failure: unknown) => setError(String(failure)));
  }, [workspace?.workspaceKey, workspace?.selectionEpoch, view === "chat"]);

  // 탭마다 한 번 구독한다. 전환 중에는 같은 구독이 최신 선택을 참조한다.
  useEffect(() => subscribeSessionEvents({
    api, selection, latestSession, sendState, timingReceipts, consumeEvents,
    refreshConversations: catalog.refresh, setAutoReportHint, setError,
  }), []);
  useFrameTiming(timingReceipts, events, sendEventStart, view === "chat");

  const projected = useConversationProjection(session, latestSession, selection, events, input.sending);

  return {
    api, selection, ...projected, reading, events, historyControls, activityState: stream.activity, autoReportHint,
    clearReportHint: () => setAutoReportHint(""),
    catalog, consumeEvents, transcriptState, sendEventStart,
    markSendStart: () => setSendEventStart((transcriptState.current.events.at(-1)?.seq ?? 0) + 1),
  };
}
