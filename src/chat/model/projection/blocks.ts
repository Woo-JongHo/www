/**
 * @architecture arch.chat.messages.projection
 * @implements RESP-CHAT-MESSAGES-PROJECTION
 */
import type { ApprovalState, InterruptState, RequestState, RpcId, TransportState, TurnState } from "../../../contracts/model/events";
import type { TestObservation } from "../../../platform/model/test-observation.mts";

export const MAX_OUTPUT_CODE_UNITS = 32_768;

type ItemStatus = "running" | "completed" | "failed" | "declined" | "unknown";

export type Block =
  | {
      kind     : "user"        ;
      id       : string        ;
      threadId : string | null ;
      turnId   : string | null ;
      text     : string        ;
      state    : RequestState  ;
      error    : string | null ;
      steerStatus?: "pending" | "accepted" | "failed" | "uncertain";
      clientUserMessageId?: string;
      nativeItemId?: string;
    }
  | {
      kind              : "explanation"                                    ;
      id                : string                                           ;
      threadId          : string | null                                    ;
      turnId            : string | null                                    ;
      text              : string                                           ;
      streaming         : boolean                                          ;
      source            : "commentary" | "publicPlan" | "reasoningSummary" ;
      summaryTruncated? : boolean                                          ;
      summaryItemId?    : string                                           ;
      summaryText?      : string                                           ;
      summaryFirstSeq?  : number                                           ;
      summarySpanCount? : number                                           ;
      summaryPartStart? : true                                             ;
      summaryReceived?  : string                                           ;
    }
  | {
      kind      : "answer"      ;
      id        : string        ;
      threadId  : string | null ;
      turnId    : string | null ;
      text      : string        ;
      streaming : boolean       ;
      answerFirstSeq?: number;
    }
  | {
      kind            : "command"     ;
      id              : string        ;
      threadId        : string | null ;
      turnId          : string | null ;
      command         : string        ;
      cwd             : string | null ;
      output          : string        ;
      outputTruncated : boolean       ;
      earlierOutputOmitted?: boolean;
      running         : boolean       ;
      status          : ItemStatus    ;
      exitCode        : number | null ;
      startedAt       : number | null ;
      endedAt         : number | null ;
      turnInterrupted?: boolean;
      terminationConfirmed?: boolean;
      testObservation?: TestObservation;
    }
  | {
      kind     : "files"       ;
      id       : string        ;
      threadId : string | null ;
      turnId   : string | null ;
      changes  : {
        path      : string        ;
        diff      : string | null ;
        truncated : boolean       ;
      }[];
      running  : boolean        ;
      status   : ItemStatus     ;
    }
  | {
      kind      : "approval"    ;
      id        : string        ;
      requestId : RpcId         ;
      approvalToken: string | null;
      resolvedByServer?: boolean;
      threadId  : string | null ;
      turnId    : string | null ;
      method    : string        ;
      summary   : string        ;
      supported : boolean       ;
      state     : ApprovalState ;
      open      : boolean       ;
    };

export type ProcessBlock = Extract<Block, { kind: "explanation" | "command" | "files" }>;

export function isProcessBlock(block: Block): block is ProcessBlock {
  return block.kind === "explanation" || block.kind === "command" || block.kind === "files";
}

export function sameProcessTurn(first: Block, second: Block): boolean {
  return Boolean(first.threadId && first.turnId && first.threadId === second.threadId && first.turnId === second.turnId);
}

export interface Projection {
  blocks           : Block[]        ;
  terminalTurns    : ReadonlyMap<string, TurnState> ;
  working          : boolean        ;
  threadId         : string | null  ;
  turnId           : string | null  ;
  transport        : TransportState ;
  turn             : TurnState      ;
  authenticationFailed: boolean;
  interrupt        : InterruptState ;
  historyTruncated : boolean        ;
  historyGaps      : readonly { turnId: string; reason: "not_loaded" | "source_omitted" }[] ;
  historyNextCursor: string | null  ;
  historyReload    : boolean        ;
  viewingOlder     : boolean        ;
  protocolWarning: { at: string; message: string } | null;
}

export interface ExecutionResultCounts {
  commands   : number ;
  files      : number ;
  failed     : number ;
  declined   : number ;
  unresolved : number ;
}

export function executionResultCounts(blocks: readonly Block[]): ExecutionResultCounts {
  const commands = blocks.filter((block): block is Extract<Block, { kind: "command" }> => block.kind === "command");
  const files = blocks.filter((block): block is Extract<Block, { kind: "files" }> => block.kind === "files");
  return {
    commands   : commands.length                                                                                         ,
    files      : files.length                                                                                            ,
    failed     : [...commands, ...files].filter((block) => block.status === "failed").length                             ,
    declined   : [...commands, ...files].filter((block) => block.status === "declined").length,
    unresolved : [...commands, ...files].filter((block) => block.status === "unknown" || block.running).length
  };
}

export function hasUnresolvedApproval(blocks: readonly Block[]): boolean {
  return blocks.some(block => block.kind === "approval" && block.state !== "responded");
}
