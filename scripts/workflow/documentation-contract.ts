/**
 * @architecture arch.development.evidence.documentation
 * @implements RESP-DEVELOPMENT-EVIDENCE-DOCUMENTATION
 */
export type DocumentDecision = 'updated' | 'unchanged' | 'not_applicable';
export interface DocumentationDocument {
  path     : string           ;
  decision : DocumentDecision ;
  reason   : string           ;
}
export interface DocumentationReview {
  id              : string                  ;
  version         : 1                       ;
  reviewedAt      : string                  ;
  sourceDigest    : string                  ;
  criteriaDigest  : string                  ;
  documentsDigest : string                  ;
  documents       : DocumentationDocument[] ;
}
export interface DocumentationAssessment {
  usable  : boolean  ;
  reasons : string[] ;
  paths   : string[] ;
  id?     : string   ;
}
