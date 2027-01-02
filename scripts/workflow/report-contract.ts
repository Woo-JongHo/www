/**
 * @architecture arch.development.reporting.storage
 * @implements RESP-DEVELOPMENT-REPORTING-STORAGE
 */
export interface ReportReader {
  input?       : string | null ;
  request?     : string | null ;
  intent?      : string | null ;
  design?      : string | null ;
  story        : string ;
  requirements : {
    requirement : string        ;
    result      : string        ;
    evidence    : string | null ;
    limitations : string | null ;
  }[];
  checks       : {
    target      : string        ;
    method      : string        ;
    expected    : string | null ;
    observed    : string | null ;
    limitations : string | null ;
  }[];
  decisions    : {
    problem      : string        ;
    basis        : string | null ;
    alternatives : string[]      ;
    choice       : string        ;
    tradeoff     : string | null ;
  }[];
  references   : {
    path    : string ;
    purpose : string ;
  }[];
  nextActions  : {
    action   : string        ;
    owner    : string | null ;
    doneWhen : string | null ;
    impact   : string | null ;
  }[];
}

export interface ReportNarrative {
  summary     : string       ;
  before      : string       ;
  after       : string       ;
  changes     : string[]     ;
  decisions   : string[]     ;
  limitations : string[]     ;
  next        : string[]     ;
  reader?     : ReportReader ;
}

export type ReportOutcome = "completed" | "partial" | "blocked" | "failed" | "in_progress";

export interface ReportSource {
  recordPath     : string        ;
  workRecordHash : string        ;
  sourceDigest   : string | null ;
  criteriaDigest : string | null ;
}

export interface ReportSummary {
  id             : string                  ;
  workId         : string                  ;
  title          : string                  ;
  summary        : string                  ;
  outcome        : ReportOutcome           ;
  kind           : "authored" | "snapshot" ;
  createdAt      : string                  ;
  event          : string                  ;
  workRecordHash : string                  ;
  sourceDigest   : string | null           ;
  criteriaDigest : string | null           ;
  source         : ReportSource            ;
}

export interface WorkReport extends ReportSummary {
  schemaVersion : 1                      ;
  semanticHash  : string                 ;
  narrative     : ReportNarrative | null ;
  work : {
    status        : string        ;
    blockedReason : string | null ;
    criteria : {
      id          : string  ;
      description : string  ;
      required    : boolean ;
      result      : string  ;
      evidence : {
        path    : string ;
        summary : string ;
      }[];
    }[];
    verifications : {
      id      : string          ;
      command : string          ;
      args    : string[] | null ;
      environment : {
        platform : string ;
        arch     : string ;
        node     : string ;
      } | null;
      result       : string        ;
      executor     : string        ;
      exitCode     : number | null ;
      sourceStable : boolean       ;
      completedAt  : string | null ;
    }[];
    reviews : {
      id          : string        ;
      verdict     : string        ;
      model       : string | null ;
      executor    : string        ;
      receiptPath : string        ;
      findings    : string[]      ;
    }[];
    omitted? : {
      criteria      : number ;
      evidence      : number ;
      verifications : number ;
      reviews       : number ;
      arguments     : number ;
      findings?     : number ;
      unresolved    : number ;
    };
  };
}

export interface ReportBundle {
  schemaVersion : 2            ;
  workId        : string       ;
  title         : string       ;
  entries       : WorkReport[] ;
}

export interface ReportResult {
  report  : WorkReport ;
  html    : string     ;
  created : boolean    ;
}

export interface ReportReadResult {
  report  : WorkReport ;
  html    : string     ;
  current : boolean    ;
  stale   : boolean    ;
  reasons : string[]   ;
}
