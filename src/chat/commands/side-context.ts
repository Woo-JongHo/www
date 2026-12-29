/**
 * 현재 대화에서 확정된 최근 발화만 사이드 질문에 전달한다.
 *
 * @architecture arch.chat.workspace
 * @implements RESP-CHAT-WORKSPACE
 */
import type { Block               } from "../model/projection" ;
import type { SideQuestionContext } from "../../contracts/model/conversation"     ;

export function sideContext(blocks: readonly Block[], thread: string) {
  return blocks.flatMap<SideQuestionContext>(block => {
    if (block.threadId !== thread                                               ) return [];
    if (block.kind === "user" && block.state === "accepted" && block.text.trim()) return [{ role: "user" as const, text: block.text.slice(0, 2_000) }];
    if (block.kind === "answer" && !block.streaming && block.text.trim()        ) return [{ role: "assistant" as const, text: block.text.slice(0, 2_000) }];
    return [];
  }).slice(-8);
}
