/**
 * @moduleApi
 * @architecture arch.native.protocol
 * @implements RESP-NATIVE-PROTOCOL
 */

export interface ConversationSummary {
  id        : string                        ;
  title     : string                        ;
  preview   : string                        ;
  cwd       : string                        ;
  updatedAt : number | null                 ;
  status    : "idle" | "active" | "unknown" ;
}

export interface ConversationCatalog {
  threads    : ConversationSummary[] ;
  nextCursor : string | null         ;
}

export type SideQuestionContext = { role: "user" | "assistant"; text: string };
