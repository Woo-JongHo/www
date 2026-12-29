/**
 * @architecture arch.development.records.protocol
 * @implements RESP-DEVELOPMENT-RECORDS-PROTOCOL
 */
import type { CapturedSource, VerificationAttempt, VerificationScope } from './evidence.ts';
import type { DocumentationAssessment, DocumentationReview } from './documentation-contract.ts';
import type { RepositoryCheckStatus } from './consistency.ts';
import type { ArtifactReview } from './artifact-contract.ts';
import type { DecompositionPlan } from './decomposition-contract.ts';
import type { GitHubCompletion } from './github-completion.ts';

export interface Approval {
  implementation   : boolean  ;
  writePaths       : string[] ;
  mutationSurfaces : string[] ;
  verifierCommands : string[] ;
  commit           : boolean  ;
  publish          : boolean  ;
}

export interface CriterionEvidence {
  attemptId? : string ;
  path       : string ;
  summary    : string ;
}

export interface Criterion {
  id               : string              ;
  description      : string              ;
  required         : boolean             ;
  result           : string              ;
  evidence         : CriterionEvidence[] ;
  requirementRefs? : string[]            ;
}

export interface RecordedReview {
  recordingRejection? : string[] ;
  id                  : string   ;
  verdict?            : unknown  ;
  failure?            : unknown  ;
}

export type WorkAuthorization = Approval & { source: string; requestHash: string };

export interface VerifierAuthorization {
  originalRequestId?  : string            ;
  version             : 1                 ;
  requestId           : string            ;
  requestHash         : string            ;
  originalRequestHash : string            ;
  payloadDigest       : string            ;
  authorizedAt        : string            ;
  command             : string            ;
  args                : string[]          ;
  added               : boolean           ;
  beforeDigest        : string            ;
  afterDigest         : string            ;
  before              : WorkAuthorization ;
  after               : WorkAuthorization ;
}

export interface AddVerifierOptions extends WorkOptions {
  expectedRequestId?          : string   ;
  role?                       : string   ;
  direct?                     : boolean  ;
  requestId                   : string   ;
  request                     : string   ;
  expectedRequestHash         : string   ;
  expectedAuthorizationDigest : string   ;
  command                     : string   ;
  args                        : string[] ;
}

export interface WorkRequestBinding {
  requestId     : string            ;
  authorization : WorkAuthorization ;
  inputs        : string[]          ;
}

export interface WorkContinuation {
  version            : 1 | 2                   ;
  authorizedAt       : string                  ;
  payloadDigest      : string                  ;
  before             : WorkRequestBinding      ;
  after              : WorkRequestBinding      ;
  previousVerifiers? : VerifierAuthorization[] ;
  verificationStart? : number                  ;
}

export interface ContinueWorkOptions extends WorkOptions {
  role?                       : string   ;
  direct?                     : boolean  ;
  requestId                   : string   ;
  request                     : string   ;
  expectedRequestId           : string   ;
  expectedRequestHash         : string   ;
  expectedAuthorizationDigest : string   ;
  approval                    : unknown  ;
  inputs                      : string[] ;
}

export interface WorkWorkflow {
  githubCompletion?       : GitHubCompletion         ;
  continuations?          : WorkContinuation[]      ;
  verifierAuthorizations? : VerifierAuthorization[] ;
  decomposition?          : DecompositionPlan       ;
  /** 계획에서 사람이 명시적으로 선택한 현재 단위다. 자동 추정하지 않는다. */
  currentTaskId?          : string | null          ;
  role                    : string                  ;
  requestId               : string                  ;
  requestHash             : string                  ;
  authorization           : WorkAuthorization       ;
  inputs                  : string[]                ;
  nextAction              : string                  ;
  reportingRequired?      : boolean                 ;
  verificationScopes?     : VerificationScope[]     ;
  verifications           : VerificationAttempt[]   ;
  reviews                 : RecordedReview[]        ;
  documentationReviews?   : DocumentationReview[]   ;
  artifactReviews?        : ArtifactReview[]        ;
  legacyRecord?           : WorkRecord              ;
}

interface WorkRecordBase {
  id            : string                             ;
  title         : string                             ;
  kind          : string                             ;
  areas         : string[]                           ;
  owner         : string                             ;
  status        : string                             ;
  blockedReason : string | null                      ;
  relations     : { type: string; target: string }[] ;
  criteria      : Criterion[]                        ;
}

export interface LegacyWorkRecord extends WorkRecordBase {
  schemaVersion : 1         ;
  workflow?     : undefined ;
}

export interface CurrentWorkRecord extends WorkRecordBase {
  schemaVersion : 2            ;
  workflow      : WorkWorkflow ;
}

export type WorkRecord = LegacyWorkRecord | CurrentWorkRecord;

export interface WorkLocation {
  rawSource? : string     ;
  path       : string     ;
  record     : WorkRecord ;
  created?   : boolean    ;
  legacy?    : boolean    ;
  adopted?   : boolean    ;
}

export interface CurrentWorkLocation extends WorkLocation {
  record : CurrentWorkRecord ;
}

export interface CriterionAssessment {
  id      : string   ;
  usable  : boolean  ;
  reasons : string[] ;
}

export interface ReportAssessment {
  usable    : boolean  ;
  reasons   : string[] ;
  reportId? : string   ;
}

export interface LegacyWorkAssessment extends WorkLocation {
  legacy   : true             ;
  complete : boolean          ;
  reasons  : string[]         ;
  report?  : ReportAssessment ;
}

export interface CurrentWorkAssessment extends CurrentWorkLocation {
  githubReasons?        : string[]                               ;
  legacy?               : false                                  ;
  complete              : boolean                                ;
  reasons               : string[]                               ;
  source                : CapturedSource                         ;
  criteria              : CriterionAssessment[]                  ;
  documentation         : DocumentationAssessment                ;
  review                : { usable: boolean; reasons: string[]; primaryProcess: boolean } ;
  repositoryConsistency : RepositoryCheckStatus                  ;
  report?               : ReportAssessment                       ;
  nextAction?           : string                                 ;
}

export type WorkAssessment = LegacyWorkAssessment | CurrentWorkAssessment;

export interface WorkOptions {
  repo?       : string ;
  workId      : string ;
  policyRoot? : string ;
}

export interface WorkDecision {
  githubCompletion?: GitHubCompletion;
  intent?      : string                                                                                ;
  area?        : string                                                                                ;
  title?       : string                                                                                ;
  kind?        : string                                                                                ;
  areas?       : string[]                                                                              ;
  owner?       : string                                                                                ;
  relations?   : { type: string; target: string }[]                                                    ;
  criteria?    : { id: string; description: string; required?: boolean; requirementRefs?: string[] }[] ;
  summary?     : string                                                                                ;
  workId?      : string                                                                                ;
  adoptLegacy? : boolean                                                                               ;
}

export interface NewWorkOptions {
  repo?      : string       ;
  role?      : string       ;
  direct?    : boolean      ;
  requestId? : string       ;
  request?   : string       ;
  decision?  : WorkDecision ;
  approval?  : unknown      ;
  inputs?    : string[]     ;
}

export type ReportHookResult = {
  status   : "written" ;
  reportId : string    ;
  created  : boolean   ;
} | {
  status  : "failed" ;
  message : string   ;
};

export { currentVerifications, latestVerificationGroup } from "./verification-order.ts";
