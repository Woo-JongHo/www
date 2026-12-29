/**
 * 탭별 슬래시 명령 실행과 선택창 상태, 입력창 포커스 복귀를 관리한다.
 *
 * @moduleApi
 * @architecture arch.chat.workspace
 * @implements RESP-CHAT-WORKSPACE
 */
import { useLayoutEffect, useRef, useState } from "react";
import type { RefObject } from "react";
import { goalAction } from "../model/chat-state";
import type { ConversationEventState } from "../model/chat-state";
import type { ChatSendContext, ChatSendState, ModelChoice } from "../renderer/chat-send";
import type { Block } from "../model/projection";
import type { ChatTheme, NativeGoalStatus, NativeModelOption, SelectionRef, WwwApi } from "../../shared";
import { sideContext } from "./side-context";

type Command      = Parameters<ChatSendContext["runSlash"]>[0]                          ;
type SideRequest  = { selection: SelectionRef; thread: string }                         ;
type SideQuestion = SideRequest & { question: string; answer?: string; error?: string } ;

interface CommandSelection {
  threadId   : string | null;
  transition : { threadRef: Readonly<RefObject<string | null>> };
  requireSelection(): SelectionRef;
  matchesSelection(value: SelectionRef): boolean;
}

interface CommandInput {
  api             : Pick<WwwApi, "startThread" | "askSideQuestion" | "controlGoal" | "compactThread" | "listModels">;
  selection       : CommandSelection                      ;
  sendState       : ChatSendState                         ;
  transcriptState : RefObject<ConversationEventState>     ;
  promptInput     : RefObject<HTMLTextAreaElement | null> ;
  blocks          : readonly Block[]                      ;
  active          : boolean                               ;
  busy            : boolean                               ;
  themeReady      : boolean                               ;
  onThemeChange       (theme: ChatTheme                  ): Promise<void>;
  setInputNotice      (text: string                      ): void;
  setPrompt           (text: string                      ): void;
  setSending          (value: boolean                    ): void;
  adoptThread         (id: string, selected: SelectionRef): void;
  refreshConversations()                                  : void;
}

const goalStatusLabels: Record<NativeGoalStatus, string> = {
  active: "활성", paused: "일시정지", blocked: "차단", usageLimited: "사용량 제한", budgetLimited: "예산 제한", complete: "호스트 완료 보고 (조건 미확인)",
};

export function useCommands(input: CommandInput) {
  const {
    api, selection, sendState, transcriptState, promptInput, blocks,
    active, busy, themeReady, onThemeChange, setInputNotice,
    setPrompt, setSending, adoptThread, refreshConversations,
  } = input;
  const { matchesSelection, requireSelection } = selection            ;
  const { threadRef                          } = selection.transition ;

  const [modelPicker , setModelPicker] = useState<{ models: NativeModelOption[]; current: ModelChoice | null } | null>(null);
  const modelChoice = useRef<ModelChoice | undefined>(undefined);
  const [themePickerOpen , setThemePickerOpen] = useState(false);
  const [sideQuestion    , setSideQuestion   ] = useState<SideQuestion | null>(null);
  const sidePending = useRef<SideRequest | null>(null);
  const [savingTheme, setSavingTheme] = useState(false);
  const returnPromptFocus = useRef(false);
  useLayoutEffect(() => {
    if (active && modelPicker === null && !themePickerOpen && returnPromptFocus.current) {
      returnPromptFocus.current = false;
      promptInput.current?.focus();
    }
  }, [active, modelPicker, themePickerOpen]);

  const closeModelPicker = () => {
    returnPromptFocus.current = true;
    setModelPicker(null);
  };

  const closeThemePicker = () => {
    returnPromptFocus.current = true;
    setThemePickerOpen(false);
  };

  const selectTheme = async (selected: ChatTheme) => {
    setSavingTheme(true);
    try {
      await onThemeChange(selected);
    } catch (failure) {
      setInputNotice(`테마를 저장하지 못했습니다. ${failure instanceof Error ? failure.message : String(failure)}`);
    } finally {
      setSavingTheme(false);
      closeThemePicker();
    }
  };

  const startSelectedThread = async (selected: SelectionRef, currentRequest: () => boolean) => {
    const id = (await api.startThread(selected)).threadId;
    if (!currentRequest()) return null;
    adoptThread(id, selected);
    return id;
  };

  // 대화를 바꿔 새 질문을 보낸 경우, 이전 요청이 새 잠금을 풀지 않도록 한다.
  const runSideQuestion = async (text: string) => {
    const question = text.slice("/btw".length).trim();
    if (!question) {
      setInputNotice("/btw 뒤에 짧은 질문을 입력해 주세요.");
      setPrompt("/btw ");
      return;
    }
    const thread = threadRef.current;
    if (!thread) { setInputNotice("사이드 질문을 할 대화를 먼저 시작하거나 열어 주세요."); return; }
    if (question.length > 4_000) { setInputNotice("사이드 질문은 4,000자 이내로 입력해 주세요."); return; }

    if (sidePending.current?.thread === thread && matchesSelection(sidePending.current.selection)) {
      setInputNotice("현재 탭의 사이드 질문이 진행 중입니다.");
      return;
    }
    const selected = requireSelection()              ;
    const request  = { selection: selected, thread } ;
    sidePending.current = request;
    setSideQuestion({ ...request, question });
    setInputNotice("");
    setPrompt("");
    try {
      const context = sideContext(blocks, thread)                                    ;
      const answer  = await api.askSideQuestion(selected, thread, question, context) ;
      if (matchesSelection(selected) && threadRef.current === thread) setSideQuestion({ ...request, question, answer });
    } catch (error) {
      if (matchesSelection(selected) && threadRef.current === thread) setSideQuestion({ ...request, question, error: error instanceof Error ? error.message : String(error) });
    } finally {
      if (sidePending.current === request) sidePending.current = null;
    }
  };
  async function openModelPicker(selected: SelectionRef, isCurrent: () => boolean) {
    setInputNotice("모델 목록을 불러오는 중");
    const models = await api.listModels(selected);
    if (!isCurrent()) return;
    const configured      = [...transcriptState.current.events].reverse().find(event => event.method === "thread/configured")?.params                               ;
    const configuredModel = configured && typeof configured === "object" && "model" in configured && typeof configured.model === "string" ? configured.model : null ;

    const currentModel = configuredModel ?? models.find(item => item.isDefault)?.model          ;
    const current      = modelChoice.current ?? (currentModel ? { model: currentModel } : null) ;
    if (!models.length && current === null) throw new Error("선택할 수 있는 모델이 없습니다.");
    setModelPicker({ models, current });
    setInputNotice("");
  }


  const runSlash = async (command: Command, text: string) => {
    if (command === "btw"  ) {
      await runSideQuestion(text);
      return;
    }
    if (command === "theme") {
      if (!themeReady) { setInputNotice("테마 설정을 불러오는 중입니다."); return; }
      setInputNotice("");
      setPrompt("");
      setThemePickerOpen(true);
      return;
    }
    if (busy               ) {
      setInputNotice("현재 실행이 끝난 뒤 명령을 실행해 주세요.");
      return;
    }
    const selected = requireSelection()                           ;
    let thread     = threadRef.current                            ;
    const action   = command === "goal" ? goalAction(text) : null ;
    if (command === "compact" && thread === null) {
      setInputNotice("압축할 이력이 있는 대화를 먼저 열어 주세요.");
      return;
    }
    const isCurrent = () => matchesSelection(selected) && threadRef.current === thread;
    sendState.sending = true;
    setSending(true);
    setInputNotice("");
    setPrompt("");
    async function applyGoal(action: NonNullable<ReturnType<typeof goalAction>>) {
      if (thread === null && action.operation === "set") {
        thread = await startSelectedThread(selected, () => matchesSelection(selected));
        if (!isCurrent()) return;
      }
      if (thread === null) {
        setInputNotice("설정된 대화 목표가 없습니다. /goal <목표>로 설정할 수 있습니다.");
        return;
      }
      const result = await api.controlGoal(selected, thread, action);
      if (!isCurrent()) return;
      const notice = "cleared" in result && result.cleared ? "대화 목표를 해제했습니다."
        : "goal" in result && result.goal ? `대화 목표 · ${goalStatusLabels[result.goal.status]} · ${result.goal.objective}`
        : "설정된 대화 목표가 없습니다.";
      setInputNotice(notice);
      if (action.operation === "set") void refreshConversations();
    }

    try {
      if (action) {
        await applyGoal(action);
        return;
      }
      if (command === "compact" && thread !== null) {
        await api.compactThread(selected, thread);
        return;
      }
      await openModelPicker(selected, isCurrent);
    } catch (failure) {
      if (isCurrent()) setInputNotice(failure instanceof Error ? failure.message : String(failure));
    } finally {
      sendState.sending = false;
      setSending(false);
    }
  };

  const visibleQuestion = sideQuestion && sideQuestion.thread === selection.threadId && matchesSelection(sideQuestion.selection)
    ? sideQuestion
    : null;

  return {
    runSlash                                    ,
    modelChoice                                 ,
    sideQuestion  : visibleQuestion             ,
    closeQuestion : () => setSideQuestion(null) ,
    pickers       : {
      themePickerOpen  ,
      savingTheme      ,
      modelPicker      ,
      closeThemePicker ,
      closeModelPicker ,
      selectTheme      ,
      applyModel(choice: ModelChoice) {
        modelChoice.current = choice;
        closeModelPicker();
      },
    },
  };
}
