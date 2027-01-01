/**
 * 대화 본문과 입력창이 소비하는 값만 받고 선택과 화면 전환은 호출자에게 맡긴다.
 * @moduleApi
 * @architecture arch.chat.workspace
 * @implements RESP-CHAT-WORKSPACE
 */
import { useId, type ComponentProps, type ReactNode, type RefObject } from "react";
import { CommandPickers, SideQuestionView } from "./commands/command-view";
import { FailedRequest } from "./composer/failed-request";
import { ChatTranscript } from "./transcript/transcript";
import { FeedbackControl } from "../feedback/renderer/feedback-view";
import { ChatComposer } from "./composer/composer";
import type { ChatStatusInput } from "./model/chat-status";
import { ChatLinkSelection } from "./renderer/chat-message";
import type { SelectionRef } from "../contracts/model/workspace";

type Transcript = ComponentProps<typeof ChatTranscript>;
type Composer   = ComponentProps<typeof ChatComposer>;
type Failure    = ComponentProps<typeof FailedRequest>;

interface StageStream extends Pick<Transcript, "projection" | "events" | "agentOverview" | "visibleTurnId"> {
  historyControls: ReactNode;
  chatInput: Pick<ChatStatusInput, "working" | "interrupt" | "approvals">;
  turn: Pick<Transcript, "activeBlocks" | "finalAnswer"> & Pick<Composer, "startedAt" | "lastActivityAt"> & {
    showAnswerJump: boolean;
    approvalCount: number;
  };
  status: {
    compacting: boolean;
    compactionNotice: string;
    composerStatus: Composer["status"];
    topStatus: Pick<Composer["status"], "label" | "tone">;
  };
  reading: Pick<Transcript, "currentKey" | "rowMemory"> & {
    editDraft: Composer["onDraft"];
    scroll: {
      transcriptRef: RefObject<HTMLDivElement | null>;
      readingEarlier: boolean;
      newContent: boolean;
      handleTranscriptScroll(element: HTMLDivElement): void;
      resumeTranscriptTail(): void;
    };
  };
}

interface StageChat extends Pick<Transcript, "pendingPrompt" | "quote" | "decide"> {
  stream: StageStream;
  draft: {
    composer: { discardFailed: Failure["onDiscard"] };
    promptSnapshot: Composer["snapshot"];
    draftImage: Composer["images"];
    imageReading: boolean;
    failedDraft: Failure["draft"] | null;
    hasDraft: boolean;
  };
  commands: {
    pickers: Omit<ComponentProps<typeof CommandPickers>, "theme">;
    sideQuestion: ComponentProps<typeof SideQuestionView>["question"];
    closeQuestion(): void;
  };
  verification: {
    eligible: ReadonlySet<string>;
    showTestSummary: boolean;
    testLinkTurn: string | null;
    testSummary: string | undefined;
    openTurnTests(turnId: string, trigger: HTMLButtonElement, fromStatus?: boolean): void;
  };
  selectionBlocked: boolean;
  sending: boolean;
  promptInput: Composer["inputRef"];
  inputNotice: string;
  attachImage: Composer["onImage"];
  removeImage: Composer["onRemoveImage"];
  restoreFailedDraft: Failure["onRestore"];
  run(): void;
  interrupt(): void;
}

interface StageProps {
  chat: StageChat;
  active: boolean;
  visible: boolean;
  theme: ComponentProps<typeof CommandPickers>["theme"];
  tabs: ReactNode;
  switching: boolean;
  sessionId: string;
  threadId: string | null;
  connected: boolean;
  linkSelection?: SelectionRef | null;
  projectName?: string;
  returnToWork?: () => void;
}

export function ChatStage({ active, visible, theme, tabs, ...props }: StageProps) {
  return <>
    {active && <CommandPickers theme={theme} {...props.chat.commands.pickers}/>}
    <main className="work" data-chat-theme={theme} hidden={!visible}>
      {tabs}
      <ChatBody {...props} active={active && visible}/>
    </main>
  </>;
}

function ChatBody({ chat, active, switching, sessionId, threadId, connected, linkSelection, projectName, returnToWork }:
  Omit<StageProps, "visible" | "theme" | "tabs">) {
  const { draft, stream, commands, selectionBlocked, sending, pendingPrompt, promptInput, inputNotice,
    quote, decide, run, interrupt, attachImage, removeImage, restoreFailedDraft } = chat;
  const { composer, promptSnapshot, draftImage, imageReading, failedDraft, hasDraft } = draft;
  const { historyControls, reading, projection, events, agentOverview, visibleTurnId, chatInput } = stream;
  const { currentKey, rowMemory, editDraft, scroll } = reading;
  const {
    transcriptRef          ,
    readingEarlier         ,
    newContent             ,
    handleTranscriptScroll ,
    resumeTranscriptTail   ,
  } = scroll;

  const { activeBlocks, finalAnswer, showAnswerJump, approvalCount, startedAt, lastActivityAt } = stream.turn;
  const { compacting, compactionNotice, composerStatus, topStatus } = stream.status;
  const { eligible, showTestSummary, testLinkTurn, testSummary, openTurnTests } = chat.verification;
  const canApplyFeedback = !selectionBlocked && !hasDraft && approvalCount === 0;
  const answerId = useId();

  return (
    <section className="stage"><div className="pane focused"><div className="title chat-pane-title">
      <span className="name">Codex</span><span className="path">{projectName}</span>{showAnswerJump && <button type="button" className="chat-answer-jump" aria-controls={answerId} onClick={() => {
      const answer = document.getElementById(answerId);
      answer?.scrollIntoView({ block: "start", inline: "nearest" });
      answer?.focus({ preventScroll: true });
    }}>최종 답변으로 이동</button>}
      {historyControls}
    </div>
    <div className="chat-top-status">
      {returnToWork && <button type="button" className="secondary" onClick={returnToWork}>← Work로 돌아가기</button>}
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
        <ChatLinkSelection.Provider value={linkSelection ?? null}><ChatTranscript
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
          active         = {active}
          switching      = {switching                }
          pendingPrompt  = {pendingPrompt            }
          decide         = {decide                   }
          quote          = {quote                    }
        /></ChatLinkSelection.Provider>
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
      <FeedbackControl active={active} sessionId={sessionId} threadId={threadId} canApply={canApplyFeedback}/>
      <ChatComposer
        active           = {active                                                                   }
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
        blocked          = {!connected || failedDraft !== null                                       }
        sending          = {sending                                                                  }
        working          = {chatInput.working                                                        }
        interruptPending = {chatInput.interrupt === 'requested' || chatInput.interrupt === 'accepted'}
        notice           = {inputNotice || compactionNotice                                          }
        startedAt        = {startedAt                                                                }
        lastActivityAt   = {lastActivityAt                                                           }
      />
    </div></div></section>
  );
}
