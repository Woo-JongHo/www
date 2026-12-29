/**
 * 세션 탭마다 한 번 생성한다. 대화별 초안과 읽기 위치, 행 펼침 상태를 보관한다.
 *
 * @architecture arch.chat.workspace
 * @implements RESP-CHAT-WORKSPACE
 */
import type { ChatRowMemory                      } from "../renderer/chat-row-state" ;
import { conversationKey } from "../model/chat-state";
import type { ChatAttachment, FoldedDraft } from "../composer/input";

export interface ConversationReadingState {
  foldedDraft?: FoldedDraft;
  draft     : string  ;
  image?    : readonly ChatAttachment[];
  scrollTop : number  ;
  followTail: boolean ;
  newContent: boolean ;
}

export function blankReadingState(): ConversationReadingState {
  return { draft: "", scrollTop: 0, followTail: true, newContent: false };
}

export function createReadingMemory() {
  const states = new Map<string, ConversationReadingState>() ;
  const rows   = new Map<string, ChatRowMemory>()            ;

  function rowMemory(key: string): ChatRowMemory {
    let memory = rows.get(key);
    if (!memory) {
      memory = new Map();
      rows.set(key, memory);
    }
    return memory;
  }

  function save(key: string, state: ConversationReadingState) {
    states.set(key, state);
  }

  function restore(path: string, id: string | null) {
    return states.get(conversationKey(path, id)) ?? blankReadingState();
  }

  function hasOtherDraft(currentKey: string) {
    for (const [key, state] of states) {
      if (key !== currentKey && (state.draft.length > 0 || state.image?.length)) return true;
    }
    return false;
  }

  // 새 스레드의 임시 초안만 정리한다. 전송 중 입력한 내용은 composer가 유지한다.
  function adoptThread(path: string, id: string) {
    states.set(conversationKey(path, id), blankReadingState());
    states.delete(conversationKey(path, null));
  }

  function open(path: string, threadId: string | null) {
    const currentKey = conversationKey(path, threadId);
    return { currentKey, rowMemory: rowMemory(currentKey) };
  }

  return { open, save, restore, hasOtherDraft, adoptThread };
}
