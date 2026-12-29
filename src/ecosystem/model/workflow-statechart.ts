/**
 * @architecture arch.blueprint.layout
 * @implements RESP-BLUEPRINT-LAYOUT
 */
import definition from "../../../docs/architecture/statecharts/development-work.json";
import { missingCompletionGuards } from "../../../scripts/workflow/statechart-guards.ts";

export const developmentStatechart = definition;
export type WorkflowStatechart = typeof definition;
export interface WorkflowEvidence {
  workId: string;
  status: string;
  canComplete: boolean;
  reasons: string[];
  sourceDigest: string | null;
}
export type WorkflowEvidenceState = "missing" | "unverified" | "failed" | "stale" | "current";
export function workflowEvidenceState(evidence: WorkflowEvidence | null): WorkflowEvidenceState {
  if (!evidence) return "missing";
  if (evidence.reasons.some(reason => /source_changed|scope_changed|criteria_changed|stale|오래|달라|바뀌/.test(reason))) return "stale";
  if (evidence.reasons.some(reason => /verification_failed|검증 실패/.test(reason))) return "failed";
  return evidence.canComplete ? "current" : "unverified";
}
export const workflowEvidenceLabels: Record<WorkflowEvidenceState, string> = {
  missing: "실행 근거 없음", unverified: "검증 미실행 또는 수용 미충족", failed: "검증 실패", stale: "오래된 검증", current: "현재 업무 완료 허용",
};
function object(value: unknown): value is Record<string, unknown> { return !!value && typeof value === "object" && !Array.isArray(value); }
function sameJsonValue(left: unknown, right: unknown): boolean {
  if (left === right) return true;
  if (Array.isArray(left)) {
    return Array.isArray(right) && left.length === right.length && left.every((item, index) => sameJsonValue(item, right[index]));
  }
  if (!object(left) || !object(right)) return false;
  const keys = Object.keys(left);
  return keys.length === Object.keys(right).length && keys.every(key => Object.hasOwn(right, key) && sameJsonValue(left[key], right[key]));
}

interface CompletionGuardViolation {
  transitionId: string;
  missingGuards: string[];
}
export type StatechartSnapshotStatus =
  | { state: "missing" | "stale" | "unverified"; modelDigest: string | null; sourceDigest: string | null }
  | { state: "violation"; modelDigest: string | null; sourceDigest: string | null; violations: CompletionGuardViolation[] };

interface StatechartFingerprints {
  modelDigest: string;
  sourceDigest: string;
  sources: { file: string; digest: string }[];
}
declare const __WWW_STATECHART_FINGERPRINTS__: StatechartFingerprints;

/** 번들의 모델과 생성 검사 식별값을 대조한다. */
export function statechartSnapshotState(snapshot: unknown, fingerprints?: StatechartFingerprints): StatechartSnapshotStatus {
  const expected = fingerprints ?? (typeof __WWW_STATECHART_FINGERPRINTS__ === "undefined" ? null : __WWW_STATECHART_FINGERPRINTS__);
  if (!object(snapshot) || !object(snapshot.statecharts)) return { state: "missing", modelDigest: null, sourceDigest: null };
  const data = snapshot.statecharts;

  const modelDigest = typeof data.modelDigest === "string" ? data.modelDigest : null;

  const sourceDigest = typeof data.sourceDigest === "string" ? data.sourceDigest : null;
  const model = Array.isArray(data.models)
    ? data.models.find((entry: unknown) => object(entry) && entry.id === definition.id && entry.structureId === definition.structureId)
    : undefined;
  if (object(model) && Array.isArray(model.transitions)) {
    const violations: CompletionGuardViolation[] = [];
    for (const transition of model.transitions) {
      if (!object(transition) || transition.to !== "work.done" || typeof transition.id !== "string") continue;
      const guards = Array.isArray(transition.guards) ? transition.guards.filter((guard: unknown): guard is string => typeof guard === "string") : [];
      const missingGuards = missingCompletionGuards(guards);
      if (missingGuards.length > 0) violations.push({ transitionId: transition.id, missingGuards });
    }
    if (violations.length > 0) return { state: "violation", modelDigest, sourceDigest, violations };
  }
  const matchingModel = sameJsonValue(model, definition);
  const matchingFingerprints = expected !== null
    && modelDigest === expected.modelDigest
    && sourceDigest === expected.sourceDigest
    && sameJsonValue(data.sources, expected.sources);
  return { state: matchingModel && matchingFingerprints ? "unverified" : "stale", modelDigest, sourceDigest };
}
function hasTextFields(value: unknown, fields: string[]): value is Record<string, unknown> {
  return object(value) && fields.every(key => typeof value[key] === "string");
}
function listOf(value: unknown, check: (entry: unknown) => boolean): boolean {
  return Array.isArray(value) && value.every(check);
}
function isReference(value: unknown): boolean { return hasTextFields(value, ["file", "symbol"]); }
function isText(value: unknown): boolean { return typeof value === "string"; }

function isWorkflowStatechart(value: unknown): value is WorkflowStatechart {
  return hasTextFields(value, ["id", "structureId", "title", "initial"]) && value.schemaVersion === 1
    && listOf(value.states, state => hasTextFields(state, ["id", "title"]))
    && listOf(value.rules, rule => hasTextFields(rule, ["id", "description"]))
    && listOf(value.transitions, item => hasTextFields(item, ["id", "from", "to", "event", "effect"])
      && listOf(item.guards, isText) && listOf(item.code, isReference) && listOf(item.tests, isReference))
    && listOf(value.counterexamples, item => hasTextFields(item, ["id", "rejectedBy"])
      && listOf(item.events, isText) && isReference(item.test));
}
export function workflowModelFor(models: unknown, structureId: string): WorkflowStatechart | null {
  if (!Array.isArray(models)) return null;
  const candidate: unknown = models.find(model => object(model) && model.structureId === structureId);
  return isWorkflowStatechart(candidate) ? candidate : null;
}

export interface WorkflowReportDocument {
  report: { id: string; workId: string; title: string; kind: string; createdAt: string };
  html: string;
  current: boolean;
  stale: boolean;
  reasons: string[];
}
interface WorkflowReportApi {
  workspace(): Promise<{ path: string; workspaceKey: string; selectionEpoch: number; processEpoch: string }>;
  listReports(): Promise<{ repository: string; reports: { id: string; workId: string; kind: string; createdAt: string }[]; warnings: string[] }>;
  readReport(id: string): Promise<WorkflowReportDocument>;
}
/** 같은 작업의 저작 보고서를 우선 읽고, 없으면 실행 snapshot을 출처와 함께 제공한다. */
export async function readWorkflowReport(api: WorkflowReportApi, workId: string): Promise<{ document: WorkflowReportDocument | null; repository: string; warnings: string[] }> {
  const scope = await api.workspace();
  const catalog = await api.listReports();
  if (catalog.repository !== scope.path) throw new Error("보고서에서 선택한 프로젝트가 현재 탭의 프로젝트와 다릅니다. 현재 프로젝트의 실행 근거로 읽을 수 없습니다.");
  const reports = catalog.reports.filter(report => report.workId === workId).sort((a, b) => Number(b.kind === "authored") - Number(a.kind === "authored") || b.createdAt.localeCompare(a.createdAt));
  const selected = reports[0];
  if (!selected) return { document: null, repository: catalog.repository, warnings: catalog.warnings };
  const document = await api.readReport(selected.id);
  if (document.report.workId !== workId || document.report.id !== selected.id) throw new Error("선택한 작업과 보고서 연결이 다릅니다.");
  const [afterScope, afterCatalog] = await Promise.all([api.workspace(), api.listReports()]);
  if (afterScope.path !== scope.path || afterScope.workspaceKey !== scope.workspaceKey || afterScope.selectionEpoch !== scope.selectionEpoch || afterScope.processEpoch !== scope.processEpoch
    || afterCatalog.repository !== catalog.repository || !afterCatalog.reports.some(report => report.id === selected.id && report.workId === workId && report.createdAt === selected.createdAt)) throw new Error("보고서를 읽는 동안 프로젝트 또는 보고서 선택이 바뀌었습니다. 다시 조회하세요.");
  return { document, repository: catalog.repository, warnings: [...new Set([...catalog.warnings, ...afterCatalog.warnings])] };
}
