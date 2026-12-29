/**
 * @moduleApi
 * @architecture arch.native.protocol
 * @implements RESP-NATIVE-PROTOCOL
 */

export interface DevelopmentPolicyInfo {
  id            : string        ;
  version       : number        ;
  hash          : string        ;
  primaryModel  : string        ;
  fallbackModel : string | null ;
}

export interface DevelopmentWorkStatus {
  workId       : string        ;
  status       : string        ;
  canComplete  : boolean       ;
  reasons      : string[]      ;
  nextAction   : string        ;
  sourceDigest : string | null ;
}

export interface WorkReportSummary {
  id        : string                                                         ;
  workId    : string                                                         ;
  title     : string                                                         ;
  summary   : string                                                         ;
  outcome   : "completed" | "partial" | "blocked" | "failed" | "in_progress" ;
  kind      : "authored" | "snapshot"                                        ;
  createdAt : string                                                         ;
}

export interface WorkReportCatalog {
  repository : string              ;
  reports    : WorkReportSummary[] ;
  warnings   : string[]            ;
}

export interface WorkReportDocument {
  report  : WorkReportSummary ;
  html    : string            ;
  current : boolean           ;
  stale   : boolean           ;
  reasons : string[]          ;
}

export interface NativeReportJob {
  key             : string                                                                ;
  threadId        : string                                                                ;
  turnId          : string                                                                ;
  status          : "queued" | "judging" | "skipped" | "saved" | "failed" | "interrupted" ;
  reason          : string                                                                ;
  reportId        : string | null                                                         ;
  updatedAt       : string                                                                ;
  workId?         : string                                                                ;
  retryAvailable? : boolean                                                               ;
}
