/**
 * @moduleApi
 * @architecture arch.native.protocol
 * @implements RESP-NATIVE-PROTOCOL
 */

/** main이 검증한 실제 workspace와 Native thread의 원장 경계. */
export interface ResourceScope {
  workspaceKey: string;
  threadId: string;
}

export type ResourceSource =
  | { kind: "hook"; hookRunId: string; turnId: string | null; providerRunNamespace: string }
  | { kind: "item"; itemId: string; turnId: string; nativeInvocationId?: string };

export interface ResourceObservation {
  id         : string                                                                            ;
  source     : ResourceSource                                                                    ;
  resource   : { kind: "skill" | "hook" | "document" | "tool"; identity: string; label: string } ;
  action     : "invoke" | "read"                                                                 ;
  status     : "observed" | "running" | "completed" | "failed" | "unknown"                       ;
  conflicts? : { turn?: true; terminal?: true }                                                  ;
}

/** 검증·정규화한 관측만 전달한다. namespace의 실제 유일성 근거는 caller가 소유한다. */
export type ResourceObservationInput = Omit<ResourceObservation, "id" | "conflicts">;

export type ResourceGap = "native-missing" | "unstable-id" | "disconnect" | "unclean-exit"
  | "retention-limit" | "corrupt" | "unsupported-version" | "read-failed" | "write-failed";

export interface ResourceCoverage {
  startedAt    : string | null                            ;
  completeness : "partial" | "complete-for-covered-range" ;
  gaps         : ResourceGap[]                            ;
}

export interface ResourceSnapshot {
  sessionId?      : string                                                               ;
  scope           : ResourceScope                                                        ;
  processEpoch    : string                                                               ;
  selectionEpoch  : number                                                               ;
  revision        : number                                                               ;
  durableRevision : number                                                               ;
  observations    : ResourceObservation[]                                                ;
  coverage        : ResourceCoverage                                                     ;
  storage         : "saved" | "saving" | "volatile" | "full" | "corrupt" | "unavailable" ;
}
