/**
 * @moduleApi
 * @architecture arch.native.protocol
 * @implements RESP-NATIVE-PROTOCOL
 */
import type { TestObservation } from "../../platform/model/test-observation.mts";

export type WorkStatus = "draft" | "ready" | "in_progress" | "verifying" | "done" | "cancelled";

export interface MapIO {
  id:string; label:string; direction:"input"|"output"; kind:"folder"|"file"|"external"|"data";
  guide?:{folder:string;format:string;owner:string};
  condition?:string; pathKey?:string; relative?:string; boundary?:boolean;
}

export interface FunctionContract {
  parameters:{name:string;value:string}[]; returns:string;
}

export interface MapLogExample {
  kind:MapLog["kind"]; level:string; message:string; source:"observed"|"illustrative"; path:string; line:number;
}

export interface MapStep {
  contract?:FunctionContract;
  title:string; condition:string; path:string; symbol:string; line:number; endLine:number; code:string;
}

export interface MapLog {
  condition:string; level:string; text:string; path:string; line:number;
  kind:"success"|"failure"|"summary"|"progress"|"warning"|"runner";
}

export interface UnitMapDetail {contract?:FunctionContract;io:MapIO[];steps:MapStep[];logs:MapLog[];unresolved:string[]}

export interface MapNode {
  detail?:UnitMapDetail;
  id: string; kind: "process" | "task" | "unit"; name: string; parent: string | null;
  policy?: RpaStandardUnit;
  code?: string;
  description?: string;
  descriptionLine?: number;
  path: string | null; symbol: string | null; line: number | null; endLine: number | null;
}

export interface FtaNodeMap {
  localPaths?:Record<string,string>;
  liveCheckedAt?: string;
  nodes: MapNode[]; capturedAt: string | null; fingerprint: string | null; error: string | null;
}

export interface RpaStandardUnit {
  id     : string                                             ;
  effect : "none" | "read" | "write_local" | "write_external" ;
  rerun  : boolean | "unknown"                                ;
  abort  : boolean | null                                     ;
}

export type RpaStandardRun =
  | { state: "missing" | "invalid" | "limit" }
  | { state: "unfinished"; id: string }
  | {
      state: "observed"; id: string; status: "completed" | "partial" | "incomplete" | "failed";
      finishedAt: string; exitCode: number;
      units: { id: string; status: "completed" | "failed" | "skipped"; seconds: number }[];
      logs: { name: string; present: boolean }[];
    };

export interface RpaStandardCase {
  id        : string                        ;
  unit      : string                        ;
  condition : string                        ;
  expected  : string                        ;
  handling  : string                        ;
  rerun     : "safe" | "unsafe" | "unknown" ;
}

export type RpaStandardSnapshot = {
  projectId: string;
  standardVersion: string;
  coreVersion: string;
  processes: { id: string; name: string; tasks: { id: string; name: string; units: RpaStandardUnit[] }[] }[];
  core: { status: "matched" | "different" | "missing" | "invalid"; matched: number; total: number; differences: string[] };
  cases: RpaStandardCase[] | null;
  run: RpaStandardRun;
} | null;

export interface DashboardProject { key: string; name: string; path: string; kind: "rpa" | "www" }

export interface DashboardApplicability { status: "current" | "stale" | "missing" | "unassessed"; reasons: string[] }

export type DashboardLegacyKind = "native-summary" | "legacy";

export interface DashboardWork {
  id: string; projectKey: string; title: string; status: WorkStatus; blockedReason: string | null;
  sourcePath: string; areas: string[]; owner: string; requiredCriteria: number; passedCriteria: number; currentCriteria?: number; unassessedCriteria?: number; assessmentReason?: string;
  nextAction?: string | null; legacyKind?: DashboardLegacyKind;
}

export interface DashboardIssue { code: string; path: string; message: string }

export interface DashboardProjectSnapshot {
  project: DashboardProject; coverage: "complete" | "empty" | "partial" | "failed";
  cards: DashboardWork[]; issues: DashboardIssue[]; canonicalKey?: string;
}

export interface DashboardGitHubIssues {
  repository: string | null;
  links: { number: number; workId: string }[];
  status: "available" | "missing" | "failed" | "invalid";
  checkedAt?: string;
  open?: number;
  unlinkedOpen?: number;
  missingWorkOpen?: number | null;
}

export interface DashboardSnapshot {
  capturedAt: string; projects: DashboardProjectSnapshot[]; githubIssues?: DashboardGitHubIssues;
}

export interface WorkVerificationRun {
  id: string;
  name: string;
  args: string[];
  result: "passed" | "failed";
  exitCode: number | null;
  signal: string | null;
  executionError: string | null;
  evidenceIssues: string[];
  startedAt: string;
  sourceHead: string | null;
  sourceDigest: string;
  criterionIds: string[];
  tests?: TestObservation;
  registeredTests?: TestObservation;
  testSource?: "process-output" | "registered-artifact";
  artifacts: { path: string; available: boolean; kind: "generated" | "registered" }[];
  reportPath?: string;
}

export interface WorkVerification {
  currentRunIds: string[];
  historyOmitted?: number;
  runs: WorkVerificationRun[];
}

export interface DashboardWorkDetail {
  projectKey: string; workId: string; title: string; sourcePath: string; status: WorkStatus;
  owner: string; areas: string[];
  blockedReason: string | null; nextAction: string | null; legacyKind?: DashboardLegacyKind; capturedAt: string;
  currentTaskId: string | null;
  digest: string;
  plan: { taskId: string; goal: string; dependencies: string[]; criterionIds: string[]; verification: string }[];
  criteria: { id: string; description: string; required: boolean; result: "unverified" | "passed" | "failed" | "blocked"; evidenceCount: number; applicability?: DashboardApplicability }[];
  verification?: WorkVerification;
  documents: { kind: "spec" | "design" | "tasks" | "verification"; path: string; status: "available" | "missing" | "failed"; content: string | null; message: string | null }[];
}

export interface FtaRun { runId: string; startedAt: string; endedAt: string | null; status: string; notes: string }

export interface FtaCase { runId: string; caseKey: string; save: string; archive: string }

export interface FtaAction {
  id: string; runId: string; caseKey: string; title: string; reason: string;
  at: string; resolvedAt: string | null; unit: string;
}

export interface FtaMonitoring {
  runs: FtaRun[]; cases: FtaCase[]; actions: FtaAction[]; lastChecked: string | null; error: string | null;
}

export interface TodoItem {
  id: string; projectId: string; projectName: string; sourceId: string; title: string; reason: string; at: string;
  kind: "fta" | "github" | "work"; workId: string | null; url: string | null; pinned: boolean; attention: boolean;
  localProjectKey: string | null;
}

export interface ItemSource {
  projectId: string; projectName: string; source: "work" | "github"; checkedAt: string; error: string | null;
}

export type OperationsCommand =
  | { action:"read"|"collect"|"choose"|"pull"|"publish" }
  | { action:"resolve"; id:string }
  | { action:"pin"; id:string; pinned:boolean };

export interface OperationsSnapshot {
  items: TodoItem[];
  sources: ItemSource[];
  fta: FtaMonitoring;
  hasDirectory:boolean;
  syncedAt:string|null;
  message:string|null;
}
