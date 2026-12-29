/**
 * 입력창과 스크롤 상태를 같은 대화 키로 저장하고 전환 성공 시 함께 복원한다.
 *
 * @moduleApi
 * @architecture arch.chat.workspace
 * @implements RESP-CHAT-WORKSPACE
 */
import      { useEffect, useState         } from "react"            ;
import type { useChatDraft                } from "../renderer/chat-draft" ;
import      { conversationKey             } from "../model/chat-state" ;
import type { FoldedDraft                 } from "../model/chat-state" ;
import      { createReadingMemory         } from "./memory"         ;
import      { useScroll                   } from "./use-scroll"     ;
import type { ScrollInput, ScrollPosition } from "./use-scroll"     ;

interface ReadingInput extends ScrollInput {
  path     : string                          ;
  threadId : string | null                   ;
  draft    : ReturnType<typeof useChatDraft> ;
}

export function useReading({ path, threadId, draft, ...viewport }: ReadingInput) {
  const [memory] = useState(createReadingMemory);
  const currentKey = conversationKey(path, threadId);
  const { composer, promptSnapshot, draftImage } = draft;
  const scroll = useScroll(viewport, currentKey, save);

  function save(position: ScrollPosition) {
    memory.save(currentKey, { ...composer.save(), ...position });
  }

  useEffect(() => {
    save(scroll.position());
  }, [currentKey, promptSnapshot, draftImage]);

  function editDraft(text: string, folded?: FoldedDraft) {
    // 한글 조합 중 직접 입력은 snapshot을 갱신하지 않으므로 여기서 바로 저장한다.
    composer.edit(text, folded);
    save(scroll.position());
  }

  function rememberReading() {
    save(scroll.position(scroll.transcriptRef.current?.scrollTop));
  }

  function restoreReading(id: string | null, selectedPath: string) {
    const state = memory.restore(selectedPath, id);
    scroll.restorePosition(state);
    composer.restore(state);
  }

  const rowMemory     = memory.rowMemory(currentKey)                 ;
  const hasOtherDraft = () => memory.hasOtherDraft(currentKey)       ;
  const adoptThread   = (id: string) => memory.adoptThread(path, id) ;

  return {
    currentKey      ,
    rowMemory       ,
    hasOtherDraft   ,
    adoptThread     ,
    editDraft       ,
    rememberReading ,
    restoreReading  ,
    scroll          ,
  };
}
