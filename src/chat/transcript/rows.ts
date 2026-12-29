/**
 * 연속된 작업을 묶고 종료 결과를 붙일 행을 결정한다.
 *
 * @architecture arch.chat.workspace
 * @implements RESP-CHAT-WORKSPACE
 */
import      { conversationKey                 } from "../model/chat-state" ;
import      { isProcessBlock, sameProcessTurn } from "../model/projection/blocks" ;
import type { Block, ProcessBlock, Projection } from "../model/projection/blocks" ;
import type { TurnState                       } from "../../contracts/model/events"     ;

type TranscriptRow = { block: Block; process?: ProcessBlock[]; elapsedKey?: string };

export function transcriptProcessRows(blocks: readonly Block[]): TranscriptRow[] {
  const rows: TranscriptRow[] = [];
  const timedTurns = new Set<string>();
  for (const block of blocks) {
    const previous = rows.at(-1);
    if (isProcessBlock(block) && block.threadId && block.turnId) {
      if (previous?.process && sameProcessTurn(previous.block, block)) {
        previous.process.push(block);
      } else {
        // 승인 등으로 같은 턴이 나뉘어도 첫 작업 묶음에만 소요 시간을 표시한다.
        const key = conversationKey(block.threadId, block.turnId);
        rows.push({ block, process: [block], elapsedKey: timedTurns.has(key) ? undefined : key });
        timedTurns.add(key);
      }
    } else {
      rows.push({ block });
    }
  }
  return rows;
}

export interface TurnResult {
  blocks  : Block[]   ;
  turn    : TurnState ;
  answer? : Block     ;
}

/** 종료 상태는 마지막 완성 답변에 붙인다. 답변이 없으면 턴의 마지막 행에 붙인다. */
export function resultAnchors(blocks: readonly Block[], terminalTurns: Projection["terminalTurns"]) {
  const turns = new Map<string, TurnResult>();
  for (const block of blocks) {
    if (!block.turnId || !block.threadId) continue;
    const key    = conversationKey  (block.threadId, block.turnId) ;
    const status = terminalTurns.get(key                         ) ;
    if (!status) continue;

    const entry: TurnResult = turns.get(key) ?? { blocks: [], turn: status };
    entry.blocks.push(block);
    if (block.kind === "answer" && !block.streaming && block.text.trim()) entry.answer = block;
    turns.set(key, entry);
  }
  return new Map([...turns.values()].map(entry => [entry.answer ?? entry.blocks.at(-1)!, entry] as const));
}
