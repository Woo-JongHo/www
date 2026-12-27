/**
 * 한 탭의 프로젝트 선택과 대화 흐름을 연결하고 작업 화면을 조립한다.
 *
 * @architecture arch.chat.workspace
 * @implements RESP-CHAT-WORKSPACE
 */
import { MonitoringView, useMonitoring } from "./monitoring/monitoring-view";
import { StatusBar } from "./status-bar";
import { FailedRequest } from "../chat/composer/failed-request";
import { afterTwoFrames, useFrameTiming } from "../chat/events/use-frame-timing";
import { appBuildInfo } from "../build-info";
import { projectAgentOverview } from "../agent-overview";
import { useRendererProbe } from "../renderer-probe";
import { summarizeTestRuns, ObservedTests, WorkVerificationResults } from "../command-card";
import { projectWorkPanel } from "../work-panel";
import { workVerificationComplete } from "../work-panel-view";
import { ResourceActivitySidebar } from "../native-activity-view";
import { conversationKey } from "../chat-state";
import { ChatTranscript } from "../chat/transcript/transcript";
import type { SidebarPage, WorkspaceView } from "./sidebar/navigation";
import { WorkspaceSidebar } from "./sidebar/sidebar";
import { useSelection } from "./selection/use-selection";
import { createTransitions } from "./selection/transitions";
import { useConversationCatalog } from "./selection/use-conversation-catalog";
import { FeedbackControl } from "../feedback-view";
import { subscribeSessionEvents } from "../chat/events/session-events";
import { CommandPickers, SideQuestionView } from "../chat/commands/command-view";
import { useCommands } from "../chat/commands/use-commands";
import { useReading } from "../chat/reading/use-reading";
import { reduceConversationEvents, liveChatInput, type ConversationEventState, currentTurnEvents, isSubagentStateEvent } from "../chat-state";
import { createActivitySidebarState, updateActivitySidebarSnapshot } from "../activity-sidebar";
import { ReportsView } from "../reports-view";
import { EcosystemView } from "../ecosystem-view";
import { NodeMapView } from "../node-map-view";
import { RpaStandardView } from "../rpa-standard-view";
import { DashboardSurface } from "./dashboard/dashboard-surface";
import { useDashboard } from "./dashboard/use-dashboard";
import { useHistoryPage } from "./use-history-page";
import { useSessionApi } from "../session-api";
import { ProjectList, projectTabsFor, useProjectList } from "./switcher/project-list";
import { SessionSwitcher, SessionTabs } from "./switcher/session-tabs";
import type { SessionCloseState, SessionTabsProps } from "./switcher/session-tabs";
import { ChatComposer, createChatThumbnail } from "../chat/composer/composer";
import { useChatDraft } from "../chat-draft";
import { sendChat } from "../chat-send";
import type { ChatSendState } from "../chat-send";
import { chatStatus } from "../chat-status";
import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { isTranscriptUpdate, project, type Block } from "../projection";
import type { TurnState, SelectionRef, ScopedAppEvent, ResourceScope, ProjectInfo } from "../shared";
import type { ChatTheme, NativeSessionSummary } from "../shared";

function isTestRun(block: Block): block is Extract<Block, { kind: "command" }> {
  if (block.kind !== "command") return false;
  if (block.testObservation?.recognized) return true;
  return /(?:^|[;&|\n]|\s-c\s+["']?)\s*(?:bun(?:\s+run)?\s+test|npm\s+(?:run\s+)?test|node\s+--test)(?=\s|$|[;&|>])/.test(block.command);
}

function turnLabel(turn: TurnState): string {
  if (turn === "idle"       ) return "요청 전";
  if (turn === "starting"   ) return "요청 접수 확인 중";
  if (turn === "running"    ) return "실행 중";
  if (turn === "completed"  ) return "실행 종료";
  if (turn === "interrupted") return "중단 확인";
  if (turn === "failed"     ) return "실행 실패";
  return "실행 결과 미확인";
}

export function WorkspaceApp({ sidebarExpanded: chatNavigationOpen, onSidebarToggle, agentOverride, onAgentChange, session, active, initial, theme, themeReady, onThemeChange, onCloseState, sessionTabs }: {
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
}) {
  const api           = useSessionApi() ;
  const sessionId     = session.id      ;
  const latestSession = useRef(session) ;
  latestSession.current = session;
  const { projectListOpen, setProjectListOpen, projectListButton, listPanel, closeProjectList } = useProjectList(initial);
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
  const [reportsOpened     , setReportsOpened    ] = useState(false);
  useEffect(() => { if (view === "reports") setReportsOpened(true); }, [view]);
  const [operationFocus , setOperationFocus] = useState("");
  const [mapUnit        , setMapUnit       ] = useState("");
  const [targetKey      , setTargetKey     ] = useState<string | null>(null);
  const [autoReportHint , setAutoReportHint] = useState("");
  const selection = useSelection();
  const {
    workspace, threadId, resources, switching,
    requireSelection, matchesSelection, selectThread,
    beginResourceLoad, liveConnection,
  } = selection;
  const { selectionRef, threadRef, switchingRef, switchGeneration } = selection.transition;
  const [projects, setProjects] = useState<readonly ProjectInfo[]>([]);
  const projectTabFocus = useRef<string | null>(null);
  useLayoutEffect(() => {
    const tabId = projectTabFocus.current;
    projectTabFocus.current = null;
    if (active && tabId && document.activeElement === document.body) document.getElementById(tabId)?.focus({ preventScroll: true });
  }, [active, projects]);
  const projectGeneration = useRef(0);

  const currentProject  = projects.find(project => project.path && project.workspaceKey === workspace?.workspaceKey) ;
  const showRpaStandard = workspace?.hasRpaProfile === true && Boolean(currentProject)                               ;
  const [projectError           , setProjectError          ] = useState("");
  const [projectStorageWarnings , setProjectStorageWarnings] = useState<readonly ResourceScope[]>([]);
  const [projectLoading         , setProjectLoading        ] = useState(false);
  const [favoritePending        , setFavoritePending       ] = useState(false);
  const chatNavigationToggle = useRef<HTMLButtonElement>(null)  ;
  const testHeading          = useRef<HTMLHeadingElement>(null) ;
  const [testWorkScope, setTestWorkScope] = useState<{ selection: SelectionRef; threadId: string; workId: string } | null>(null);
  type TurnTarget = { selection: SelectionRef; threadId: string; turnId: string; trigger: HTMLButtonElement; fromStatus: boolean };
  const [turnTarget, setTurnTarget] = useState<TurnTarget | null>(null);
  const testScroll = useRef<{ target: TurnTarget; top: number } | null>(null);
  const testPanel = useRef<HTMLElement>(null);
  const [testTurnId, setTestTurnId] = useState<string | null>(null);
  useEffect(() => setTestTurnId(null), [threadId]);
  const agentToggleRef = useRef<HTMLButtonElement>(null);
  const testOrigin = useRef<{ view: WorkspaceView; trigger: HTMLButtonElement } | null>(null)               ;
  const monitoring = useMonitoring(active && view === "monitoring", projectListOpen, setView, agentToggleRef, chatNavigationToggle) ;
  const { monitorButton, setPanel } = monitoring;
  const [latestEvents, setEvents] = useState<ScopedAppEvent[]>([]);
  const { events, historyControls, viewedPage } = useHistoryPage(api, workspace, threadId, latestEvents);
  const [activityState , setActivityState] = useState(createActivitySidebarState);
  const draft = useChatDraft();
  const { composer, promptSnapshot, draftImage, imageReading, failedDraft, hasDraft } = draft;
  const [inputNotice, setInputNotice] = useState("");

  const reading = useReading({
    path        : workspace?.path ?? "" ,
    chatVisible : view === "chat"       ,
    threadId                            ,
    draft                               ,
    active                              ,
    switchingRef                        ,
    events                              ,
    chatNavigationOpen                  ,
    chatAgentOpen                       ,
  });
  const { currentKey, rowMemory, editDraft, rememberReading, restoreReading, scroll } = reading;
  const {
    transcriptRef          ,
    readingEarlier         ,
    newContent             ,
    handleTranscriptScroll ,
    resumeTranscriptTail   ,
  } = scroll;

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

  const transcriptState = useRef<ConversationEventState>({ events: [], reconnect: null });
  const consumeEvents = (snapshot: readonly ScopedAppEvent[], live: readonly ScopedAppEvent[], reset = false, resetActivity = false) => {
    const selected = selectionRef.current;
    if (!selected) return;
    const previous = reset ? { events: [], reconnect: null } : transcriptState.current;

    const batch = reduceConversationEvents(previous, snapshot, live, selected, threadRef.current);
    transcriptState.current = batch;
    if (!scroll.isFollowing() && batch.live.some(event =>
      (isTranscriptUpdate(event) || (!event.historical && isSubagentStateEvent(event))) && !previous.events.some(known =>
        known.seq === event.seq && known.connectionGeneration === event.connectionGeneration
        && known.selectionEpoch === event.selectionEpoch && known.processEpoch === event.processEpoch))) {
      scroll.markNewContent();
    }
    // 같은 선택의 재연결은 진행 중 전송의 성공·실패 처리를 취소하지 않는다.
    liveConnection.current = batch.events.reduce((max, event) => Math.max(max, event.connectionGeneration), batch.reconnect?.connectionGeneration ?? 0);
    setEvents(batch.events);
    setActivityState((current) => updateActivitySidebarSnapshot(resetActivity || batch.replaced ? createActivitySidebarState() : current, batch));
  };

  const promptInput = useRef<HTMLTextAreaElement>(null);

  const [error          , setError         ] = useState("");
  const [sending        , setSending       ] = useState(false);
  const [pendingPrompt  , setPendingPrompt ] = useState<string | null>(null);
  const [sendEventStart , setSendEventStart] = useState<number>(Infinity);
  const timingReceipts = useRef(new Map<string, number | null>());

  const sendState = useRef<ChatSendState>({ generation: 0, sending: false }).current;

  const sameSession = matchesSelection(session.workspace, workspace) && session.threadId === threadId
    && session.connectionGeneration >= liveConnection.current;
  const retainedApprovals  = sameSession ? session.pendingApprovalEvents : undefined ;
  const retainedTurnEvents = sameSession ? session.latestTurnEvents : undefined      ;
  const projection = useMemo(() => project(events, [...(retainedApprovals ?? []), ...(retainedTurnEvents ?? [])]),
    [events, retainedApprovals, retainedTurnEvents]);
  const agentOverview = useMemo(() => projectAgentOverview(events, threadId, workspace?.path, retainedTurnEvents, projection.blocks),
    [events, threadId, workspace?.path, retainedTurnEvents, projection.blocks]);
  const chatInput  = liveChatInput(session, workspace, threadId, liveConnection.current, projection)                             ;
  const compaction = matchesSelection(session.workspace, workspace) && session.threadId === threadId ? session.compaction : null ;
  const compacting = compaction?.state === "pending" || compaction?.state === "running"                                          ;
  const compactionNotice = compaction && "message" in compaction ? compaction.message
    : compaction?.state === "completed" ? "대화 압축 완료"
      : compaction?.state === "pending" ? "대화 압축 접수 대기"
        : compaction?.state === "running" ? "대화 압축 중" : "";
  const selectionBlocked = failedDraft !== null || chatInput.working || sending || switching || compacting || chatInput.approvals > 0;

  useEffect(() => {
    const reason = compacting ? "대화 압축이 끝난 뒤 닫을 수 있습니다."
      : sending || switching ? "요청·대화 준비가 끝난 뒤 닫을 수 있습니다."
      : chatInput.working ? "실행을 중단하고 결과를 확인한 뒤 닫아 주세요."
        : chatInput.approvals > 0 ? "승인 요청을 처리한 뒤 닫아 주세요."
          : failedDraft !== null ? "실패한 요청을 복원하거나 버린 뒤 닫아 주세요."
            : hasDraft || reading.hasOtherDraft()
              ? "이 탭의 대화에 남은 초안을 보내거나 비운 뒤 닫아 주세요." : undefined;
    onCloseState(sessionId, { allowed: reason === undefined, ...(reason ? { reason } : {}) });
  }, [sessionId, currentKey, sending, switching, compacting, chatInput.working, chatInput.approvals, failedDraft, hasDraft, onCloseState]);

  const { list, refresh: refreshConversations, clear: clearConversations } = useConversationCatalog({
    api       ,
    workspace ,
    current     : () => selectionRef.current                ,
    chatVisible : view === "chat"                           ,
    mapVisible  : view === "ecosystem" && chatNavigationOpen ,
  });

  useEffect(() => {
    if (!workspace || view !== "chat") return;
    void api.refreshActivity(requireSelection()).catch((failure: unknown) => setError(String(failure)));
  }, [workspace?.workspaceKey, workspace?.selectionEpoch, view === "chat"]);

  const quote = useCallback((text: string) => {
    const caret = composer.quote(text);
    if (caret === null) {
      setInputNotice("인용문이 입력 한도를 넘어 추가하지 않았습니다.");
      return;
    }
    requestAnimationFrame(() => {
      promptInput.current?.focus();
      promptInput.current?.setSelectionRange(caret, caret);
    });
  }, [composer]);

  // 탭마다 한 번 구독한다. 전환 중에는 같은 구독이 최신 선택을 참조한다.
  useEffect(() => subscribeSessionEvents({
    api                  ,
    selection            ,
    latestSession        ,
    sendState            ,
    timingReceipts       ,
    consumeEvents        ,
    refreshConversations ,
    setAutoReportHint    ,
    setError             ,
  }), []);

  useFrameTiming(timingReceipts, events, sendEventStart, view);

  const refreshProjects = async () => {
    const selected   = requireSelection()                                                           ;
    const generation = ++projectGeneration.current                                                  ;
    const isCurrent  = () => generation === projectGeneration.current && matchesSelection(selected) ;
    setProjectLoading(true);
    setProjectError("");
    try {
      const result = await api.listProjects(selected);
      if (isCurrent()) {
        const focused = document.activeElement;
        projectTabFocus.current = focused?.matches(".session-tab-item [role=tab]")
          && focused.closest(".session-surface")?.id === `session-panel-${sessionId}` ? focused.id : null;
        setProjects(result);
      }
    } catch (failure) {
      if (isCurrent()) {
        setProjects([]);
        setProjectError(String(failure));
      }
    } finally { if (isCurrent()) setProjectLoading(false); }
  };
  const dashboard = useDashboard(api, selection, view);
  const { refreshDashboard } = dashboard;
  useEffect(() => { if (active && workspace) void refreshProjects(); }, [workspace?.workspaceKey, workspace?.selectionEpoch, active, projectListOpen]);

  const { selectConversation, changeProject } = createTransitions({
    api,
    selectionBlocked,
    ...selection.transition,
    rememberReading                                   ,
    setError                                          ,
    setProjectError                                   ,
    consumeEvents                                     ,
    projectListOpen: () => listPanel.current !== null ,

    restoreReadingState(result, projectChanged) {
      if (projectChanged) {
        if (result.resourceStorageWarnings?.length) setProjectStorageWarnings(result.resourceStorageWarnings);
        clearConversations();
        setAutoReportHint("");
        setReportsOpened(false);
      }
      restoreReading(threadRef.current, result.workspace.path);
      setInputNotice("");
    },

    onProject(project, destination) {
      setError("");
      setProjectError("");
      setTargetKey(project.projectId);
      setView(destination);
      setProjectListOpen(false);
    },

    onConversation() {
      setView("chat");
      void refreshConversations();
      void refreshProjects();
    },
  });

  const openDashboardProject = (project: ProjectInfo) => {
    if (!workspace || !selectionRef.current) return;
    if (project.workspaceKey === workspace.workspaceKey) {
      if (view === "home" || view === "start") {
        setTargetKey(project.projectId);
        setView("dashboard");
        if (view === "home") void refreshDashboard();
      }
      closeProjectList();
    } else { void changeProject(project, "dashboard"); }
  };
  const toggleFavorite = async (item: ProjectInfo) => {
    if (favoritePending) return;
    const selected = requireSelection();
    setFavoritePending(true);
    setProjectError("");
    try {
      await api.setProjectFavorite(selected, item.workspaceKey, !item.favorite);
      if (matchesSelection(selected)) await refreshProjects();
    } catch (failure) { if (matchesSelection(selected)) setProjectError(`즐겨찾기 저장 실패: ${String(failure)}`); }
    finally { setFavoritePending(false); }
  };

  const toggleChatPanel = (panel: "navigation" | "agent") => {
    scroll.capturePanelAnchor();
    if (panel === "navigation") onSidebarToggle();
    else onAgentChange(!chatAgentOpen);
  };

  const adoptThread = (id: string, selected: SelectionRef) => {
    selectThread(id);
    reading.adoptThread(id);
    const restore = beginResourceLoad(selected);
    void api.activityResources(selected).then(restore).catch((failure: unknown) => {
      if (matchesSelection(selected)) setError(`리소스 복원 실패: ${String(failure)}`);
    });
  };

  const commands = useCommands({
    api                                                                    ,
    selection                                                              ,
    sendState                                                              ,
    transcriptState                                                        ,
    promptInput                                                            ,
    blocks    : projection.blocks                                          ,
    active                                                                 ,
    busy      : chatInput.working || chatInput.approvals > 0 || compacting ,
    themeReady                                                             ,
    onThemeChange                                                          ,
    setInputNotice                                                         ,
    setPrompt : composer.setPrompt                                         ,
    setSending                                                             ,
    adoptThread                                                            ,
    refreshConversations                                                   ,
  });

  const run = () => {
    const session = latestSession.current;
    return sendChat({
      api, composer,
      state      : sendState                                                                                           ,
      selection  : () => selectionRef.current                                                                          ,
      threadId   : threadRef.current                                                                                   ,
      input      : liveChatInput(session, selectionRef.current, threadRef.current, liveConnection.current, projection) ,
      model      : commands.modelChoice.current                                                                        ,
      switching  : switchingRef.current                                                                                ,
      compacting : session.compaction.state === "pending" || session.compaction.state === "running"                    ,
      runSlash   : commands.runSlash                                                                                   ,
      view: {
        setError, setInputNotice,
        onStart(pending) {
          setSendEventStart((transcriptState.current.events.at(-1)?.seq ?? 0) + 1);
          performance.clearMarks("www:renderer-send");
          performance.mark("www:renderer-send");
          setSending(true);
          setPendingPrompt(pending);
          setTestTurnId(null);
          setError("");
        },
        onThread: adoptThread,
        onSent() { void refreshConversations(); },
        onFinish() {
          setPendingPrompt(null);
          setSending(false);
        },
      },
    });
  };

  // 화면이 선택한 대화와 전송 시점이 그대로일 때만 썸네일을 받는다.
  const attachImage = async (file: File) => {
    const selected = selectionRef.current;
    if (!selected || switchingRef.current) return false;
    const generation  = switchGeneration.current ;
    const sendAtStart = sendState.generation     ;
    return composer.attach(file, createChatThumbnail, () =>
      matchesSelection(selected) && switchGeneration.current === generation && sendState.generation === sendAtStart);
  };

  const removeImage = (index: number) => {
    composer.removeImage(index);
    promptInput.current?.focus();
  };

  const restoreFailedDraft = () => {
    if (composer.restoreFailed()) promptInput.current?.focus();
  };

  const decide = useCallback(async (id: string | number, decision: string, approvalToken: string | null) => {
    if (approvalToken === null) return;
    const selected = requireSelection();
    try { await api.respond(selected, id, decision, approvalToken); }
    catch (failure) { if (matchesSelection(selected)) setError(String(failure)); }
  }, [api]);
  const interrupt = async () => {
    if (!threadId || !chatInput.turnId) return;
    const selected = requireSelection();
    setError("");
    try { await api.interrupt(selected, threadId, chatInput.turnId); }
    catch (failure) { if (matchesSelection(selected)) setError(String(failure)); }
  };

  useRendererProbe({
    api                                       ,
    initial                                   ,
    afterTwoFrames                            ,
    openActivity : () => setPanel("activity") ,
    onError      : setError
  });

  const visibleTurnId = chatInput.turnId ?? projection.turnId;

  const activeBlocks = useMemo(() => projection.blocks.filter((block) => {
    if (block.kind === "user") return block.turnId === visibleTurnId || block.state !== "accepted";
    return block.turnId === visibleTurnId;
  }), [projection.blocks, visibleTurnId]);
  const linkedWork          = useMemo(() => projectWorkPanel(events, threadId), [events, threadId])         ;
  const verificationPending = sending || pendingPrompt !== null || linkedWork?.verificationPending === true ;
  const testWorkDetail = testWorkScope && !switching && testWorkScope.threadId === threadId
    && matchesSelection(testWorkScope.selection) && linkedWork?.detail?.workId === testWorkScope.workId
    ? linkedWork.detail : null;
  const testRequests = useMemo(() => {
    const currentTurnId = pendingPrompt === null ? visibleTurnId : null;
    const requests = new Map<string, { turnId: string; label: string; commands: Extract<Block, { kind: "command" }>[] }>();
    const prompts = new Map(projection.blocks.filter((block): block is Extract<Block, { kind: "user" }> => block.kind === "user" && Boolean(block.turnId))
      .map(block => [block.turnId!, block.text.trim()]));
    for (const block of projection.blocks) {
      if (!isTestRun(block) || !block.turnId || block.threadId !== projection.threadId) continue;
      let request = requests.get(block.turnId);
      if (!request) {
        const prompt = prompts.get(block.turnId);
        request = { turnId: block.turnId, label: prompt ? (prompt.length > 80 ? `${prompt.slice(0, 79)}…` : prompt) : `요청 ${requests.size + 1}`, commands: [] };
        requests.set(block.turnId, request);
      }
      request.commands.push(block);
    }
    const observed = [...requests.values()].reverse().map(request => ({
      ...request,
      label: `${request.turnId === currentTurnId ? "최근 요청" : "이전 요청"} · ${request.label}`,
    }));
    if (pendingPrompt !== null) observed.unshift({ turnId: "__pending__", label: "최근 요청 · 관측 결과 확인 중", commands: [] });
    else if (currentTurnId && !requests.has(currentTurnId)) observed.unshift({
      turnId: currentTurnId,
      label: "최근 요청 · 관측 결과 없음",
      commands: [],
    });
    return observed;
  }, [pendingPrompt, projection.blocks, projection.threadId, visibleTurnId]);
  const eligible = useMemo(() => new Set(testRequests.filter(request =>
    threadId && projection.threadId === threadId && request.commands.length > 0
    && projection.terminalTurns.get(conversationKey(threadId, request.turnId)) === "completed"
    && !(chatInput.working && request.turnId === visibleTurnId)
  ).map(request => request.turnId)), [testRequests, threadId, projection.threadId, projection.terminalTurns, chatInput.working, visibleTurnId]);

  const showTestSummary = !switching && !compacting && !sending && pendingPrompt === null
    && !!threadId && projection.threadId === threadId;
  const terminalStatus = threadId && visibleTurnId
    ? projection.terminalTurns.get(conversationKey(threadId, visibleTurnId)) : undefined;
  const testLinkTurn = showTestSummary && !chatInput.working && visibleTurnId
    && (terminalStatus === "completed" || terminalStatus === "failed" || terminalStatus === "interrupted")
    && testRequests.some(request => request.turnId === visibleTurnId && request.commands.length > 0)
    ? visibleTurnId : null;

  const validTarget = (target: TurnTarget) => !switching && pendingPrompt === null
    && matchesSelection(target.selection) && target.threadId === threadId && threadRef.current === threadId
    && (target.fromStatus ? target.turnId === testLinkTurn : eligible.has(target.turnId));
  const currentTargetValid = useRef(validTarget);
  useLayoutEffect(() => {
    currentTargetValid.current = validTarget;
  });
  const strictRequest = turnTarget && validTarget(turnTarget)
    ? testRequests.find(request => request.turnId === turnTarget.turnId) : undefined;

  useLayoutEffect(() => {
    if (!turnTarget || (view === "tests" && strictRequest)) return;
    setTurnTarget(null);
    testOrigin.current = null;
    testScroll.current = null;
    if (view === "tests") setView("chat");
  }, [turnTarget, view, strictRequest]);

  const selectedTestRequest = turnTarget ? strictRequest : pendingPrompt !== null ? testRequests[0] : testRequests.find(request => request.turnId === testTurnId)
    ?? testRequests.find(request => request.turnId === visibleTurnId) ?? testRequests[0];
  const testCommands = selectedTestRequest?.commands ?? [];
  const recentTestCommands = activeBlocks.filter(isTestRun);

  const testSummary = pendingPrompt !== null ? undefined
    : summarizeTestRuns(recentTestCommands.map(command => command.testObservation));
  const composerStatus = chatStatus({ ...chatInput, sending, switching });
  const topStatus = compacting && composerStatus.tone === "idle"
    ? { label: "대화 압축 중", tone: "waiting" }
    : composerStatus;

  const answerId = useId();
  const finalAnswer = visibleTurnId === null
    ? undefined
    : activeBlocks.filter((block) => block.kind === "answer" && !block.streaming && block.text.trim()).at(-1);

  const visibleTurnEvents = currentTurnEvents(events, visibleTurnId);

  const approvals    = activeBlocks.filter  ((block): block is Extract<Block, { kind: "approval" }> => block.kind === "approval" && block.open) ;

  const canApplyFeedback = !sending && !chatInput.working && chatInput.approvals === 0 && approvals.length === 0
    && !hasDraft && failedDraft === null && !switching && !compacting;

  const openTestOutput = (id: string) => {
    setView("chat");
    const cardSelector = `[data-command-id="${CSS.escape(id)}"]`;
    requestAnimationFrame(() => {
      const card    = transcriptRef.current?.querySelector<HTMLElement>(cardSelector) ;
      const process = card?.closest("details")                                        ;
      if (process instanceof HTMLDetailsElement) process.open = true;
      card?.querySelector<HTMLButtonElement>('.command-heading[aria-expanded="false"]')?.click();
      requestAnimationFrame(() => {
        const output = card?.querySelector<HTMLElement>('[data-testid="command-preview"]');
        output?.scrollIntoView({ block: "nearest" });
        output?.focus({ preventScroll: true });
      });
    });
  };
  const focusTestHeading = () => requestAnimationFrame(() => testHeading.current?.focus());
  const openTurnTests = (turnId: string, trigger: HTMLButtonElement, fromStatus = false) => {
    const selection = selectionRef.current;
    if (!selection || !threadId || view !== "chat") return;
    const target = { selection, threadId, turnId, trigger, fromStatus };
    if (!validTarget(target) || !trigger.checkVisibility()) return;
    const transcript = transcriptRef.current;
    if (transcript) {
      const position = reading.scroll.position(transcript.scrollTop);
      const atTail = transcript.scrollHeight - transcript.clientHeight - transcript.scrollTop <= 1;
      reading.scroll.restorePosition({ ...position, followTail: position.followTail && atTail });
    }
    testOrigin.current = null;
    setTestWorkScope(null);
    setTestTurnId(null);
    setTurnTarget(target);
    setView("tests");
    requestAnimationFrame(() => {
      if (!currentTargetValid.current(target)) return;
      testHeading.current?.focus({ preventScroll: true });
      const saved = testScroll.current;
      if (saved && saved.target.trigger === trigger && saved.target.turnId === turnId
        && matchesSelection(saved.target.selection) && saved.target.threadId === threadId && testPanel.current) {
        testPanel.current.scrollTop = saved.top;
      }
    });
  };
  const openTests = (trigger: HTMLButtonElement) => {
    setTurnTarget(null);
    testOrigin.current = { view, trigger };
    const detail = linkedWork?.detail;
    if (!recentTestCommands.length && pendingPrompt === null && !switching && detail?.verification?.runs.length) {
      openWorkVerification(detail.workId, trigger);
      return;
    }
    setTestWorkScope(null);
    setTestTurnId(null);
    setView("tests");
    focusTestHeading();
  };
  const openWorkVerification = (workId: string, trigger: HTMLButtonElement) => {
    const selection = selectionRef.current;
    if (!selection || !threadId || switching || linkedWork?.detail?.workId !== workId) return;
    if (view !== "tests") testOrigin.current = { view, trigger };
    setTurnTarget(null);
    setTestWorkScope({ selection, threadId, workId });
    setView("tests");
    focusTestHeading();
  };
  const closeTests = () => {
    if (turnTarget) {
      testScroll.current = { target: turnTarget, top: testPanel.current?.scrollTop ?? 0 };
      setTurnTarget(null);
      setView("chat");
      requestAnimationFrame(() => {
        if (currentTargetValid.current(turnTarget) && turnTarget.trigger.checkVisibility()) {
          turnTarget.trigger.focus({ preventScroll: true });
        }
      });
      return;
    }
    const origin = testOrigin.current;
    testOrigin.current = null;
    setTestWorkScope(null);
    setView(origin?.view ?? "chat");
    requestAnimationFrame(() => {
      if (origin?.trigger.checkVisibility()) origin.trigger.focus();
      else if (origin && origin.view !== "chat") agentToggleRef.current?.focus();
      else promptInput.current?.focus();
    });
  };

  const liveTurnEvents = visibleTurnEvents.filter((event) => !event.historical && Number.isFinite(Date.parse(event.at))) ;
  const startedEvent   = liveTurnEvents.find     ((event) => event.method === 'turn/started'                           ) ;

  const hasPendingApproval = chatInput.approvals > 0 || approvals.length > 0;

  const statusText = hasPendingApproval ? "사용자 결정 대기" : turnLabel(chatInput.turn);

  const projectTabs = projectTabsFor({
    projects,
    workspaceKey     : workspace?.workspaceKey                               ,
    selectionBlocked : !workspace || selectionBlocked || hasDraft            ,
    onCurrent        : () => { setView("chat"); setProjectListOpen(false); } ,
    onChange         : project => { void changeProject(project, "chat"); }   ,
  });
  const sessionSwitcher = sessionTabs && view !== "chat" && <SessionSwitcher {...sessionTabs} {...projectTabs}/>;

  const sidebarId = `${projectListOpen ? "project-list" : "workspace-sidebar"}-${sessionId}`;
  const sidebarMode = chatNavigationOpen ? "expanded" : "rail";
  const sidebarToggleLabel = chatNavigationOpen ? "사이드바 접기" : "사이드바 펼치기";
  const sidebarToggle = <button type="button" className="sidebar-toggle" ref={chatNavigationToggle}
    aria-label={sidebarToggleLabel} title={sidebarToggleLabel} aria-controls={sidebarId}
    aria-expanded={chatNavigationOpen} data-testid="sidebar-toggle" onClick={() => toggleChatPanel("navigation")}>
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
      <rect x="3" y="5" width="18" height="14" rx="2"/><path d="M9 5v14"/>
    </svg>
  </button>;
  const agentPanelId = `workspace-agent-${sessionId}`;

  const projectList = {
    id           : `project-list-${sessionId}` ,
    sidebarMode, sidebarToggle,
    hidden       : false        ,
    panelRef     : listPanel                   ,
    buildLabel   : appBuildInfo.label          ,
    workspaceKey : workspace?.workspaceKey     ,
    loading      : projectLoading              ,
    error        : projectError                ,
    view             ,
    projects         ,
    sessionSwitcher  ,
    selectionBlocked ,
    favoritePending  ,
    onClose      : closeProjectList                                                        ,
    onHome       : () => { setView("home"); setProjectListOpen(true); }                    ,
    onOpen       : openDashboardProject                                                    ,
    onFavorite   : toggleFavorite                                                          ,
    onConnect    : (project: ProjectInfo) => { void changeProject(project, "dashboard"); } ,
    onOperations : () => { setOperationFocus(""); setView("fta-operations"); }             ,
    onMap        : () => { setMapUnit(""); setView("node-map"); }                          ,
  };

  const navigate = (page: SidebarPage) => {
    monitoring.origin.current = null;
    setView(page);
    if (page === "reports") setAutoReportHint("");
    if (page === "monitoring") setPanel("activity");
  };

  const sidebar = {
    id            : `workspace-sidebar-${sessionId}`        ,
    sidebarMode,
    hidden        : projectListOpen ,
    header        : {
      sidebarToggle: !projectListOpen && sidebarToggle,
      projectButton   : projectListButton                   ,
      openProjects    : () => { if (!chatNavigationOpen) onSidebarToggle(); setProjectListOpen(true); }      ,
      sessionSwitcher : !projectListOpen && sessionSwitcher ,
    },
    navigation    : {
      projectName : currentProject?.name      ,
      branch      : workspace?.branch         ,
      projectId   : currentProject?.projectId ,
      failedDraft : failedDraft !== null      ,
      reportHint  : autoReportHint            ,
      view            ,
      showRpaStandard ,
      monitorButton   ,
      navigate        ,
    },
    status        : statusText                              ,
    conversations : {
      ...list,
      threadId                     ,
      selectionBlocked             ,
      switching                    ,
      onSelect: selectConversation ,
    },
    workspace                                               ,
  };

  return <>
    {active && <CommandPickers theme={theme} {...commands.pickers}/>}
    {projectListOpen && <ProjectList {...projectList} />}
    <WorkspaceSidebar {...sidebar}/>
    {view === "start" && <main className="workbench-start" aria-label="대화 시작" data-testid="workbench-start">
      <header><span>Codex Native</span><h1>새 대화</h1></header>
      <p>왼쪽에서 작업할 프로젝트를 선택하세요.</p>
    </main>}
    <DashboardSurface
      active         = {active                                                     }
      workspace      = {workspace                                                  }
      view           = {view                                                       }
      targetKey      = {targetKey                                                  }
      operationFocus = {operationFocus                                             }
      dashboard      = {dashboard                                                  }
      onFta          = {id => { setOperationFocus(id); setView("fta-operations"); }}
      onMap          = {id => { setMapUnit(id); setView("node-map"); }             }
    />
    <main className="work" data-chat-theme={theme} hidden={view !== "chat"}>
      {sessionTabs && view === "chat" && <SessionTabs {...sessionTabs} {...projectTabs}/>}
      <section className="stage"><div className="pane focused"><div className="title chat-pane-title">
        <span className="name">Codex</span><span className="path">{currentProject?.name ?? workspace?.name}</span>{finalAnswer && activeBlocks.some((block) => block.kind === "command" || block.kind === "explanation" || block.kind === "files") && <button type="button" className="chat-answer-jump" aria-controls={answerId} onClick={() => {
        const answer = document.getElementById(answerId);
        answer?.scrollIntoView({ block: "start", inline: "nearest" });
        answer?.focus({ preventScroll: true });
      }}>최종 답변으로 이동</button>}
        {historyControls}
      </div>
      <div className="chat-top-status">
        <div role="status" className="chat-top-status-text">
          <strong data-tone={topStatus.tone}>{topStatus.label}</strong>
          {!switching && chatInput.approvals > 0 && <span>미결 승인 {chatInput.approvals}건</span>}
          {showTestSummary && testSummary && <span>{testSummary}</span>}
        </div>
        {testLinkTurn && <button type="button" className="secondary"
          onClick={event => openTurnTests(testLinkTurn, event.currentTarget, true)}>TEST 보기</button>}
      </div>
      <div className="body conversation">
        <div className="transcript" tabIndex={0} aria-label="대화 내용" ref={transcriptRef}
          data-reading-earlier={readingEarlier} onScroll={event => handleTranscriptScroll(event.currentTarget)}>
          <ChatTranscript
            turnTests={{ eligible, open: openTurnTests }}
            projection     = {projection               }
            events         = {events                   }
            agentOverview  = {agentOverview            }
            activeBlocks   = {activeBlocks             }
            visibleTurnId  = {visibleTurnId            }
            working        = {chatInput.working        }
            finalAnswer    = {finalAnswer              }
            answerId       = {answerId                 }
            currentKey     = {currentKey               }
            rowMemory      = {rowMemory                }
            active         = {active && view === "chat"}
            switching      = {switching                }
            pendingPrompt  = {pendingPrompt            }
            sendEventStart = {sendEventStart           }
            decide         = {decide                   }
            quote          = {quote                    }
          />
        </div>
        {newContent && <button className="secondary new-content" onClick={resumeTranscriptTail}>새 내용으로 이동</button>}
        {failedDraft && (
          <FailedRequest
            draft     = {failedDraft           }
            hasDraft  = {hasDraft              }
            onRestore = {restoreFailedDraft    }
            onDiscard = {composer.discardFailed}
          />
        )}
        <SideQuestionView question={commands.sideQuestion} onClose={commands.closeQuestion}/>
        <FeedbackControl sessionId={sessionId} threadId={threadId} canApply={canApplyFeedback}/>
        <ChatComposer
          snapshot         = {promptSnapshot                                                           }
          inputRef         = {promptInput                                                              }
          images           = {draftImage                                                               }
          imageReading     = {imageReading                                                             }
          onImage          = {attachImage                                                              }
          onRemoveImage    = {removeImage                                                              }
          onDraft          = {editDraft                                                                }
          onSubmit         = {() => { void run(); }                                                    }
          onInterrupt      = {() => { void interrupt(); }                                              }
          status           = {composerStatus                                                           }
          disabled         = {switching || compacting                                                  }
          blocked          = {!workspace || failedDraft !== null                                       }
          sending          = {sending                                                                  }
          working          = {chatInput.working                                                        }
          interruptPending = {chatInput.interrupt === 'requested' || chatInput.interrupt === 'accepted'}
          notice           = {inputNotice || compactionNotice                                          }
          startedAt        = {startedEvent ? Date.parse(startedEvent.at) : null                        }
          lastActivityAt   = {liveTurnEvents.length ? Date.parse(liveTurnEvents.at(-1)!.at) : null     }
        />
      </div></div></section></main>
    <div className="workspace-agent-rail">
      <button type="button" ref={agentToggleRef} className="sidebar-toggle workspace-agent-toggle"
        aria-label="오른쪽 Agent 패널" aria-expanded={chatAgentOpen} aria-controls={agentPanelId}
        title={chatAgentOpen ? "Agent 패널 닫기" : "Agent 패널 열기"} onClick={() => toggleChatPanel("agent")}>
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
          <rect x="3" y="5" width="18" height="14" rx="2"/><path d="M15 5v14"/>
        </svg>
      </button>
    </div>
    <ResourceActivitySidebar events={events} resources={resources} projection={agentOverview}
      onOpenTests={openTests} sending={sending || pendingPrompt !== null}
      id={agentPanelId} hidden={!active || !chatAgentOpen}
      onOpenMonitor={() => {
        if (view !== "monitoring") monitoring.origin.current = view;
        setView("monitoring");
        setPanel("activity");
      }}/>
    {active && view === "tests" && (!turnTarget || strictRequest) && <section className="monitoring-work" data-chat-theme={theme} data-testid="test-view" ref={testPanel}
      data-test-scope={testWorkScope ? "work" : "turn"} data-test-request={testWorkScope ? undefined : selectedTestRequest?.turnId}
      aria-label="TEST" onKeyDown={event => { if (event.key === "Escape") closeTests(); }}>
      <header className="monitoring-identity">
        <h1 ref={testHeading} tabIndex={-1}>TEST</h1>
        <p>{testWorkScope ? testWorkDetail?.title ?? "작업 검증" : "선택한 대화에서 요청별로 관측한 테스트"}</p>
        <button type="button" className="secondary" onClick={closeTests}>돌아가기</button>
        {!turnTarget && (testWorkScope ? <button type="button" className="secondary" onClick={() => { setTestWorkScope(null); focusTestHeading(); }}>최근 요청</button>
          : linkedWork?.detail?.verification?.runs.length && !switching ? <button type="button" className="secondary"
            onClick={event => linkedWork.detail && openWorkVerification(linkedWork.detail.workId, event.currentTarget)}>작업 검증</button> : null)}
      </header>
      <div className="native-activity-panel">
        {!turnTarget && !testWorkScope && testRequests.length > 0 && <label>요청
          <select data-testid="observed-test-request-select" disabled={pendingPrompt !== null} value={selectedTestRequest?.turnId ?? ""}
            onChange={event => setTestTurnId(event.currentTarget.value)}>
            {testRequests.map(request => <option key={request.turnId} value={request.turnId}>{request.label}</option>)}
          </select>
        </label>}
        {testWorkScope ? testWorkDetail?.verification
          ? <WorkVerificationResults key={testWorkDetail.digest} verification={verificationPending ? { ...testWorkDetail.verification, currentRunIds: [] } : testWorkDetail.verification}
            pending={verificationPending} complete={!verificationPending && workVerificationComplete(linkedWork)} readArtifact={async (attemptId, path) => {
              const { selection, threadId, workId } = testWorkScope;
              const content = await api.workVerificationArtifact(selection, threadId, workId, attemptId, path);
              if (!matchesSelection(selection) || threadRef.current !== threadId) throw new Error("선택한 대화가 변경되었습니다.");
              return content;
            }}/>
          : <p className="na-empty" role="status">선택한 대화에서 작업 검증을 확인할 수 없습니다.</p>
          : pendingPrompt !== null || switching ? <p className="na-empty" role="status">현재 요청을 확인하는 중입니다.</p>
          : testCommands.length ? <ObservedTests commands={testCommands} onOpenOutput={openTestOutput}/>
          : <p className="na-empty" role="status">최근 요청에서 관측한 테스트 항목이 없습니다. 연결한 작업에 공식 검증 실행이 기록되면 작업 검증에서 볼 수 있습니다.</p>}
      </div>
    </section>}
    <MonitoringView
      monitoring = {monitoring}
      theme      = {theme     }
      workspace  = {workspace }
      sessionId  = {sessionId }
      activity={{
        activityState, events, threadId, session: sameSession ? session : undefined,
        onOpenVerificationEvidence: openWorkVerification, verificationPending,
      }}
      sidebar={{ resources, projection: agentOverview, onOpenTests: openTests, sending }}
      overview={{ activeBlocks, approvalCount: approvals.length, projection, chatInput, statusText, testSummary }}
      onReturnChat={() => {
        monitoring.origin.current = null;
        setView("chat");
        requestAnimationFrame(() => promptInput.current?.focus());
      }}
    />
    <EcosystemView hidden={!active || view !== "ecosystem"} namespace={sessionId}/>
    {active && view === "node-map" && workspace && <NodeMapView key={workspace.workspaceKey} workspace={workspace} initialUnit={mapUnit}/>}
    {active && view === "rpa-standard" && showRpaStandard && workspace && <RpaStandardView key={`${workspace.workspaceKey}:${workspace.selectionEpoch}`} workspace={workspace}/>}
    {reportsOpened && <div key={workspace?.workspaceKey} className="reports-screen" hidden={view !== "reports"}><ReportsView/></div>}
    <StatusBar
      statusText             = {statusText                }
      transport              = {chatInput.transport       }
      events                 = {events                    }
      warning                = {projection.protocolWarning}
      projects               = {projects                  }
      projectStorageWarnings = {projectStorageWarnings    }
      error                  = {error                     }
    />
  </>;
}
