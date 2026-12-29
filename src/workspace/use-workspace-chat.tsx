/**
 * @architecture arch.chat.workspace
 * @implements RESP-CHAT-WORKSPACE
 */
import { useCallback, useRef, useState, type RefObject } from "react";
import type { ChatTheme } from "../contracts/model/chat";
import type { SelectionRef } from "../contracts/model/workspace";
import { createChatThumbnail } from "../chat/composer/composer";
import { useCommands } from "../chat/commands/use-commands";
import { useChatDraft } from "../chat/renderer/chat-draft";
import { sendChat, type ChatSendState } from "../chat/renderer/chat-send";
import { useVerification } from "../verification/use-verification";
import { useConversationStream } from "./selection/use-conversation-stream";

type ChatInput = Pick<Parameters<typeof useConversationStream>[0],
  "api" | "selection" | "session" | "active" | "view" | "chatNavigationOpen" | "chatAgentOpen"> & {
  agentToggleRef: RefObject<HTMLButtonElement | null>;
  themeReady: boolean;
  onThemeChange(theme: ChatTheme): Promise<void>;
  setView: Parameters<typeof useVerification>[0]["setView"];
};

/** 한 탭의 입력, 전송, 승인과 검증 동작은 같은 선택과 사건 흐름을 사용한다. */
export function useWorkspaceChat(input: ChatInput) {
  const { selection, session, active, view, chatNavigationOpen, chatAgentOpen, agentToggleRef, themeReady, onThemeChange, setView } = input;
  const { api } = input;
  const { threadId, switching, requireSelection, matchesSelection, selectThread, beginResourceLoad } = selection;
  const { selectionRef, threadRef, switchingRef, switchGeneration } = selection.transition;
  const draft = useChatDraft();
  const { composer, failedDraft } = draft;
  const [inputNotice, setInputNotice] = useState("");

  const promptInput = useRef<HTMLTextAreaElement>(null);

  const [error          , setError         ] = useState("");
  const [sending        , setSending       ] = useState(false);
  const [pendingPrompt  , setPendingPrompt ] = useState<string | null>(null);
  const sendState = useRef<ChatSendState>({ generation: 0, sending: false }).current;
  const stream = useConversationStream({
    api, selection, session, sendState, sending, draft, active, view, chatNavigationOpen, chatAgentOpen, setError,
  });
  const { reading, events, projection, chatInput, visibleTurnId, transcriptState, currentSendInput, markSendStart } = stream;
  const { compacting } = stream.status;
  const busy = chatInput.working || chatInput.approvals > 0 || compacting;
  const selectionBlocked = failedDraft !== null || busy || sending || switching;
  const refreshConversations = stream.catalog.refresh;
  const verification = useVerification({
    readEvidence: (...args) => api.workVerificationArtifact(...args),
    selection, events, projection, visibleTurnId, activeBlocks: stream.turn.activeBlocks, working: chatInput.working,
    sending, pending: pendingPrompt !== null, compacting, view, setView, scroll: reading.scroll, agentToggleRef, promptInput,
  });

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
    busy                                                                   ,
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
          verification.resetRequest();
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

  return {
    draft, stream, verification, commands, selectionBlocked, sending, pendingPrompt,
    promptInput, inputNotice, setInputNotice, error, setError,
    quote, decide, run, interrupt, attachImage, removeImage, restoreFailedDraft,
  };
}
