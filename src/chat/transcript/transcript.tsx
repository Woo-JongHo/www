/**
 * 세션 상태에서 대화 기록 화면에 필요한 입력을 구성한다.
 *
 * @moduleApi
 * @architecture arch.chat.workspace
 * @implements RESP-CHAT-WORKSPACE
 */
import      { useMemo        } from "react"                ;
import type { ChatRowMemory  } from "../renderer/chat-row-state" ;
import type { Block          } from "../model/projection"     ;
import      { resultAnchors  } from "./rows"               ;
import      { TranscriptView } from "./transcript-view"    ;
import type { RowProps       } from "./transcript-view"    ;

interface TranscriptProps extends RowProps {
  activeBlocks   : readonly Block[] ;
  rowMemory      : ChatRowMemory    ;
  active         : boolean          ;
  switching      : boolean          ;
  pendingPrompt  : string | null    ;
  sendEventStart : number           ;
}

export function ChatTranscript(props: TranscriptProps) {
  const {
    activeBlocks   ,
    rowMemory      ,
    active         ,
    pendingPrompt  ,
    switching      ,
    sendEventStart ,
    ...rows
  } = props;

  const { projection, currentKey, visibleTurnId, agentOverview } = rows       ;
  const { blocks, terminalTurns                                } = projection ;

  const anchors = useMemo(
    () => resultAnchors(blocks, terminalTurns),
    [blocks, terminalTurns],
  );

  const view = {
    history     : { historyTruncated: projection.historyTruncated, historyGaps: projection.historyGaps, historyNextCursor: projection.historyNextCursor, historyReload: projection.historyReload, viewingOlder: projection.viewingOlder } ,
    content     : { currentKey, memory: rowMemory, active }                                  ,
    pending     : { text: pendingPrompt, blocks }                                            ,
    body: {
      rows: { ...rows, turnTests: switching || pendingPrompt !== null ? undefined : rows.turnTests },
      anchors, switching, empty: blocks.length === 0 && !pendingPrompt,
    },
    preparation : { events: rows.events, sinceSeq: sendEventStart }                          ,
    status      : { projection, activeBlocks, agentOverview, visibleTurnId, anchors }        ,
  };

  return <TranscriptView {...view} />;
}
