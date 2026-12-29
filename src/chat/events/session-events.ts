/**
 * 탭의 실시간 구독을 먼저 열고 초기 대화 기록과 대기 중인 이벤트를 병합한다.
 *
 * @moduleApi
 * @architecture arch.chat.workspace
 * @implements RESP-CHAT-WORKSPACE
 */
import { belongsToConversation, eventThreadId } from "../model/chat-state";
import type { NativeSessionSummary, ResourceSnapshot, ScopedAppEvent, SelectionRef, WorkspaceSelection, WwwApi } from "../../shared";
import { timingParams } from "../transcript/timing";

interface EventSelection {
  liveConnection: { readonly current: number };
  transition: {
    selectionRef  : { readonly current: WorkspaceSelection | null };
    threadRef     : { current: string | null };
    switchingRef  : { readonly current: boolean };
    queuedEvents  : { current: ScopedAppEvent[] };
    resourceQueue : { current: ResourceSnapshot[] };
  };
  matchesSelection(value: SelectionRef, selected?: WorkspaceSelection): boolean;
  selectWorkspace(next: WorkspaceSelection): void;
  selectThread(id: string | null): void;
  acceptResources(snapshot: ResourceSnapshot): boolean;
  beginResourceLoad(selected: SelectionRef): (snapshot: ResourceSnapshot | null) => boolean;
}

type SessionEvents = {
  api: Pick<WwwApi, "onEvent" | "onActivityResources" | "workspace" | "events" | "activityResources">;
  selection: EventSelection;
  latestSession  : { current: Pick<NativeSessionSummary, "workspace" | "threadId"> } ;
  sendState      : { sending: boolean }                                              ;
  timingReceipts : { current: Map<string, number | null> }                           ;
  consumeEvents(snapshot: readonly ScopedAppEvent[], live: readonly ScopedAppEvent[]): void;
  refreshConversations(): void;
  setAutoReportHint(hint: string): void;
  setError(message: string): void;
};

function reportHint(status: unknown) {
  switch (status) {
    case "saved"  : return "새 보고서";
    case "judging": return "판단 중";
    case "failed" : return "확인 필요";
    default: return "";
  }
}

export function subscribeSessionEvents(options: SessionEvents) {
  const {
    api, selection, latestSession, sendState, timingReceipts,
    consumeEvents, refreshConversations, setAutoReportHint, setError,
  } = options;
  const {
    matchesSelection, selectWorkspace, selectThread, acceptResources,
    beginResourceLoad, liveConnection,
  } = selection;
  const { selectionRef, threadRef, switchingRef, queuedEvents, resourceQueue } = selection.transition;
  let bootstrapPending = true  ;
  let disposed         = false ;
  const acceptEvent = (event: ScopedAppEvent) => {
    if (disposed) return;
    const timing = timingParams(event);
    if (timing && !event.historical) {
      const key      = timing.traceId + ":" + event.seq ;
      const receipts = timingReceipts.current           ;
      if (!receipts.has(key)) receipts.set(key, performance.now());
      if (receipts.size > 128) {
        const oldest = receipts.keys().next().value;
        if (oldest !== undefined) receipts.delete(oldest);
      }
    }
    if (switchingRef.current || bootstrapPending || !selectionRef.current) {
      queuedEvents.current.push(event);
      return;
    }
    if (!matchesSelection(event) || event.connectionGeneration < liveConnection.current) return;
    if (event.method === "thread/configured" && sendState.sending && threadRef.current === null) threadRef.current = eventThreadId(event);
    if (!belongsToConversation(event, threadRef.current)) return;
    consumeEvents([], [event]);
    const { method, params } = event;
    if (method === "turn/completed") void refreshConversations();
    if (method === "activity/resourcesUnavailable") setError("리소스 복원 실패 · 채팅은 계속 사용할 수 있습니다.");
    if (!params || typeof params !== "object") return;
    if (method === "reports/autoState" && "status" in params) setAutoReportHint(reportHint(params.status));
    if (method === "reports/autoError" && "message" in params) setError(`자동 보고서: ${String(params.message)}`);
  };
  // 두 구독을 먼저 설치한 뒤 초기 상태를 요청한다.
  const unsubscribe = api.onEvent(acceptEvent);
  const unsubscribeResources = api.onActivityResources((snapshot) => {
    if (disposed) return;
    if (switchingRef.current || !selectionRef.current) {
      resourceQueue.current.push(snapshot);
      return;
    }
    acceptResources(snapshot);
  });

  async function bootstrap() {
    const selected = await api.workspace();
    if (disposed) return;
    selectWorkspace(selected);

    const snapshot = await api.events(selected);
    bootstrapPending = false;
    if (disposed || switchingRef.current || !matchesSelection(selected)) return;
    const configured = [...snapshot].reverse().find((event) => event.method === "thread/configured");

    const currentSession = latestSession.current;
    const id = matchesSelection(currentSession.workspace, selected)
      ? currentSession.threadId
      : configured ? eventThreadId(configured) : null;
    if (threadRef.current === null && !sendState.sending) selectThread(id);
    const current = snapshot.filter((event) => matchesSelection(event) && belongsToConversation(event, threadRef.current));

    const queued = queuedEvents.current;
    queuedEvents.current = [];
    consumeEvents(current, queued);
    for (const resource of resourceQueue.current) acceptResources(resource);
    resourceQueue.current = [];

    const restore = beginResourceLoad(selected)           ;
    const initial = await api.activityResources(selected) ;
    if (!disposed) restore(initial);
  }

  void bootstrap().catch((failure: unknown) => {
    bootstrapPending = false;
    if (disposed) return;
    consumeEvents([], queuedEvents.current);
    queuedEvents.current = [];
    setError(String(failure));
  });
  return () => {
    disposed = true;
    timingReceipts.current = new Map();
    unsubscribe();
    unsubscribeResources();
  };
}
