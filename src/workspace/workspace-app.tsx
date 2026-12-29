/**
 * 한 탭의 프로젝트 선택과 대화 흐름을 연결하고 작업 화면을 조립한다.
 *
 * @moduleApi
 * @architecture arch.chat.workspace
 * @implements RESP-CHAT-WORKSPACE
 */
import { MonitoringView, useMonitoring } from "./monitoring/monitoring-view";
import { StatusBar } from "./status-bar";
import { FailedRequest } from "../chat/composer/failed-request";
import { afterTwoFrames } from "../chat/events/use-frame-timing";
import { appBuildInfo } from "../platform/model/build-info";
import { useRendererProbe } from "../diagnostics/renderer-probe";
import { useVerification } from "./verification/use-verification";
import { VerificationPanel } from "./verification/verification-panel";
import { useProjectCatalog } from "./switcher/use-project-catalog";
import { ResourceActivitySidebar } from "../activity/renderer/native-activity-view";
import { ChatTranscript } from "../chat/transcript/transcript";
import type { SidebarPage, WorkspaceView } from "./sidebar/navigation";
import { WorkspaceSidebar } from "./sidebar/sidebar";
import { useSelection } from "./selection/use-selection";
import { createTransitions } from "./selection/transitions";
import { useConversationStream } from "./selection/use-conversation-stream";
import { WorkspaceSurfaces } from "./workspace-surfaces";
import { FeedbackControl } from "../feedback/renderer/feedback-view";
import { CommandPickers, SideQuestionView } from "../chat/commands/command-view";
import { useCommands } from "../chat/commands/use-commands";
import { currentTurnEvents } from "../chat/model/chat-state";
import { DashboardSurface } from "./dashboard/dashboard-surface";
import { useDashboard } from "./dashboard/use-dashboard";
import { useSessionApi } from "../bridge/renderer/session-api";
import { ProjectList, projectTabsFor, useProjectList } from "./switcher/project-list";
import { SessionSwitcher, SessionTabs } from "./switcher/session-tabs";
import type { SessionCloseState, SessionTabsProps } from "./switcher/session-tabs";
import { ChatComposer, createChatThumbnail } from "../chat/composer/composer";
import { useChatDraft } from "../chat/renderer/chat-draft";
import { sendChat } from "../chat/renderer/chat-send";
import type { ChatSendState } from "../chat/renderer/chat-send";
import { chatStatus } from "../chat/model/chat-status";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import type { Block } from "../chat/model/projection";
import type { TurnState, SelectionRef, ResourceScope, ProjectInfo } from "../shared";
import type { ChatTheme, NativeSessionSummary } from "../shared";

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
  const [operationFocus , setOperationFocus] = useState("");
  const [mapUnit        , setMapUnit       ] = useState("");
  const [targetKey      , setTargetKey     ] = useState<string | null>(null);
  const selection = useSelection();
  const {
    workspace, threadId, resources, switching,
    requireSelection, matchesSelection, selectThread,
    beginResourceLoad,
  } = selection;
  const { selectionRef, threadRef, switchingRef, switchGeneration } = selection.transition;
  const [projectStorageWarnings , setProjectStorageWarnings] = useState<readonly ResourceScope[]>([]);
  const chatNavigationToggle = useRef<HTMLButtonElement>(null)  ;
  const agentToggleRef = useRef<HTMLButtonElement>(null);
  const monitoring = useMonitoring(active && view === "monitoring", projectListOpen, setView, agentToggleRef, chatNavigationToggle) ;
  const { monitorButton, setPanel } = monitoring;
  const draft = useChatDraft();
  const { composer, promptSnapshot, draftImage, imageReading, failedDraft, hasDraft } = draft;
  const [inputNotice, setInputNotice] = useState("");

  const promptInput = useRef<HTMLTextAreaElement>(null);

  const [error          , setError         ] = useState("");
  const [sending        , setSending       ] = useState(false);
  const [pendingPrompt  , setPendingPrompt ] = useState<string | null>(null);
  const sendState = useRef<ChatSendState>({ generation: 0, sending: false }).current;
  const {
    reading, events, historyControls, activityState, projection, agentOverview,
    chatInput, visibleTurnId, activeBlocks, sameSession, autoReportHint, clearReportHint,
    catalog, consumeEvents, transcriptState, currentSendInput, sendEventStart, markSendStart,
  } = useConversationStream({
    selection, session, sendState, draft, active, view, chatNavigationOpen, chatAgentOpen, setError,
  });
  const { list, refresh: refreshConversations, clear: clearConversations } = catalog;
  const { currentKey, rowMemory, editDraft, rememberReading, restoreReading, scroll } = reading;
  const {
    transcriptRef          ,
    readingEarlier         ,
    newContent             ,
    handleTranscriptScroll ,
    resumeTranscriptTail   ,
  } = scroll;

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

  const dashboard = useDashboard(api, selection, view);
  const { refreshDashboard } = dashboard;
  const {
    projects, projectError, setProjectError, projectLoading, favoritePending, refreshProjects, toggleFavorite,
  } = useProjectCatalog(api, selection, sessionId, active, projectListOpen);
  const currentProject  = projects.find(project => project.path && project.workspaceKey === workspace?.workspaceKey) ;
  const showRpaStandard = workspace?.hasRpaProfile === true && Boolean(currentProject)                               ;

  const { selectConversation, changeProject } = createTransitions({
    api,
    selectionBlocked,
    reopen: session.requiresReopen ? session : null,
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
        clearReportHint();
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
    return sendChat({
      api, composer,
      state      : sendState                                                                                           ,
      selection  : () => selectionRef.current                                                                          ,
      threadId   : threadRef.current                                                                                   ,
      ...currentSendInput(),
      model      : commands.modelChoice.current                                                                        ,
      switching  : switchingRef.current                                                                                ,
      runSlash   : commands.runSlash                                                                                   ,
      view: {
        setError, setInputNotice,
        onStart(pending) {
          markSendStart();
          performance.clearMarks("www:renderer-send");
          performance.mark("www:renderer-send");
          setSending(true);
          setPendingPrompt(pending);
          resetRequest();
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

  const {
    eligible, showTestSummary, testLinkTurn, testSummary, verificationPending,
    openTurnTests, openTests, openWorkVerification, resetRequest, panel,
  } = useVerification({
    selection, events, projection, visibleTurnId, activeBlocks, working: chatInput.working,
    sending, pending: pendingPrompt !== null, compacting, view, setView, scroll, agentToggleRef, promptInput,
  });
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
    if (page === "reports") clearReportHint();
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
    {active && <VerificationPanel theme={theme} panel={panel}/>}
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
    <WorkspaceSurfaces active={active} view={view} workspace={workspace} sessionId={sessionId}
      mapUnit={mapUnit} showRpaStandard={showRpaStandard}/>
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
