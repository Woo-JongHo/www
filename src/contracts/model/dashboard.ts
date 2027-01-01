/**
 * @moduleApi
 * @architecture arch.native.protocol
 * @implements RESP-NATIVE-PROTOCOL
 */
import type { TestObservation } from "../../platform/model/test-observation.mts";

export type WorkStatus = "draft" | "ready" | "in_progress" | "verifying" | "done" | "cancelled";

export interface DashboardProject { key: string; name: string; path: string; kind: "rpa" | "www" }

export interface DashboardApplicability { status: "current" | "stale" | "missing" | "unassessed"; reasons: string[]; failureCurrent?: boolean; failureRunId?: string }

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
  completedAt?: string;
  environment?: string;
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

export interface WorkDecision {
  id: string;
  version: number;
  previousVersion?: number;
  status: "draft" | "proposed" | "adopted" | "rejected" | "superseded";
  title: string;
  statement: string;
  reason: string;
  problem?: string;
  alternatives?: string;
  impact?: string;
  source: string | null;
  threadId?: string;
  criterionIds: string[];
  updatedAt: string;
  proposer: string;
  reviewer?: string;
  reviewReason?: string;
  adoptedAt?: string;
}

export interface WorkDecisionCommand {
  projectKey: string;
  workId: string;
  threadId: string;
  digest: string;
  expectedRevision: number;
  action: "draft" | "propose" | "adopt" | "reject";
  id: string;
  version: number;
  reason: string;
  title?: string;
  statement?: string;
  source?: string;
  problem?: string;
  alternatives?: string;
  impact?: string;
  criterionIds?: string[];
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
  decisions?: WorkDecision[];
  decisionEvents?: { id: string; version: number; action: WorkDecisionCommand["action"]; at: string; actor: string }[];
  decisionRevision?: number;
  decisionAccess?: "read" | "propose" | "review";
  decisionError?: string;
  documents: { kind: "spec" | "design" | "tasks" | "verification"; path: string; status: "available" | "missing" | "failed"; content: string | null; message: string | null }[];
}
