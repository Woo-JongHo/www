/**
 * @architecture arch.chat.workspace
 * @implements RESP-CHAT-WORKSPACE
 */
import { useId } from "react";
import type { useWorkspaceChat } from "./use-workspace-chat";
import { SideQuestionView } from "../chat/commands/command-view";
import { FailedRequest } from "../chat/composer/failed-request";
import { ChatTranscript } from "../chat/transcript/transcript";
import { FeedbackControl } from "../feedback/renderer/feedback-view";
import { ChatComposer } from "../chat/composer/composer";

interface StageProps {
  chat: ReturnType<typeof useWorkspaceChat>;
  active: boolean;
  switching: boolean;
  sessionId: string;
  threadId: string | null;
  connected: boolean;
  projectName?: string;
}

export function ChatStage({ chat, active, switching, sessionId, threadId, connected, projectName }: StageProps) {
  const { draft, stream, commands, selectionBlocked, sending, pendingPrompt, promptInput, inputNotice,
    quote, decide, run, interrupt, attachImage, removeImage, restoreFailedDraft } = chat;
  const { composer, promptSnapshot, draftImage, imageReading, failedDraft, hasDraft } = draft;
  const { historyControls, reading, projection, events, agentOverview, visibleTurnId, chatInput, sendEventStart } = stream;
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
          active         = {active}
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
