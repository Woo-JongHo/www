/**
 * 원장의 기준별 증거 판정과 작업·결정·실행 연결을 Work 화면에서 공유한다.
 * @moduleApi
 * @architecture arch.chat.workspace
 * @implements RESP-CHAT-WORKSPACE
 */
import type { DashboardWorkDetail, WorkDecision as DashboardDecision, WorkVerificationRun } from "../../contracts/model/dashboard";
import type { AppEvent } from "../../contracts/model/events";

export type WorkDecision = DashboardDecision & { blocking?: boolean };

export interface WorkCase {
  id: string;
  workId: string;
  title: string;
  expected: string;
  actual: string | null;
  decisionId: string | null;
  decisionIds: string[];
  planIds: string[];
  version: number;
  required: boolean;
  owner: string;
  result: "passed" | "failed" | "not_run" | "blocked" | "unknown";
  runs: WorkVerificationRun[];
  failureRunId?: string;
  running: boolean;
  review?: boolean;
  reasons: string[];
}

export interface WorkAgent {
  id: string;
  task: string;
  status: string;
  owner?: string;
  criterionIds: string[];
}

export interface WorkEvent {
  id: string;
  at: string;
  type: string;
  subject: string;
  seq: number;
  role?: string;
  runId?: string;
  messageId?: string;
  version?: number;
  endedAt?: string;
  from?: string;
  to?: string;
  artifact?: string;
  acknowledgedAt?: string;
  rejectedReason?: string;
  previousId?: string;
  criterionIds?: string[];
}

export interface WorkSnapshot {
  projectId: string;
  workId: string;
  title: string;
  goal: string;
  branch: string;
  revision: string;
  environment: string;
  owner: string;
  capturedAt: string;
  status: string;
  blockedReason: string | null;
  nextAction: string | null;
  agents: WorkAgent[];
  dependencies: [string, string][];
  decisions: WorkDecision[];
  cases: WorkCase[];
  events: WorkEvent[];
  stale?: boolean;
  approval?: string;
}

export interface WorkFixRequest {
  marker: string;
  messageId: string;
  at: string;
}

const fixPrefix = "WWW-FIX ";

function markerFor(work: WorkSnapshot, id: string, runId: string) {
  return fixPrefix + JSON.stringify([work.projectId, work.workId, id, runId]);
}

export function fixRequestMarker(item: WorkCase, work: WorkSnapshot) {
  return item.workId === work.workId && item.result === "failed" && item.failureRunId
    ? markerFor(work, item.id, item.failureRunId) : null;
}

interface MessageSource {
  kind: string;
  id: string;
  threadId: string | null;
  turnId: string | null;
  text?: string;
  state?: string;
  error?: string | null;
  steerStatus?: string;
  clientUserMessageId?: string;
}

export function acceptedFixRequests(blocks: readonly MessageSource[], events: readonly AppEvent[], threadId: string | null): WorkFixRequest[] {
  if (!threadId) return [];
  const candidates = new Map<string, Pick<WorkFixRequest, "messageId" | "marker">>();
  for (const block of blocks) {
    if (block.kind !== "user" || block.threadId !== threadId || !block.turnId || block.state !== "accepted"
      || !block.text || block.error || block.steerStatus && block.steerStatus !== "accepted") continue;
    const text = block.text.trimEnd();
    const marker = text.slice(text.lastIndexOf("\n") + 1);
    if (!marker.startsWith(fixPrefix)) continue;
    const key = JSON.stringify([block.turnId, !!block.clientUserMessageId, block.clientUserMessageId || block.id]);
    candidates.set(key, { marker, messageId: block.id });
  }
  if (!candidates.size) return [];
  const requests: WorkFixRequest[] = [];
  for (const event of events) {
    const steer = event.method === "turn/steerAccepted";
    if (event.kind !== "notification" || !steer && event.method !== "turn/startAccepted") continue;
    const data = event.params;
    if (!data || typeof data !== "object" || !("threadId" in data) || data.threadId !== threadId || !("turnId" in data)) continue;
    const id = steer ? "clientUserMessageId" in data && data.clientUserMessageId : "clientRequestId" in data && data.clientRequestId;
    if (typeof id !== "string" || !id || typeof data.turnId !== "string") continue;
    const candidate = candidates.get(JSON.stringify([data.turnId, steer, id]));
    // 복원 알림의 시각은 이력을 읽은 때라서 실제 전송 시각으로 사용할 수 없다.
    if (candidate) requests.push({ ...candidate, at: event.historical ? "" : event.at });
  }
  return requests;
}

function orderedEvents(events: WorkEvent[]) {
  return events.sort((a, b) => (a.at ? Date.parse(a.at) : Infinity) - (b.at ? Date.parse(b.at) : Infinity)
    || a.id.localeCompare(b.id)).map((event, index) => ({ ...event, seq: index + 1 }));
}

export function withFixRequests(snapshot: WorkSnapshot, requests: readonly WorkFixRequest[]): WorkSnapshot {
  if (!requests.length) return snapshot;
  const sent = new Map(requests.map(request => [request.marker, request]));
  const events = new Map(snapshot.events.map(event => [event.id, event]));
  for (const item of snapshot.cases) {
    for (const run of item.runs) {
      if (run.result !== "failed") continue;
      const request = sent.get(markerFor(snapshot, item.id, run.id));
      if (!request) continue;
      const id = `fix:${request.messageId}`;
      events.set(id, {
        id, seq: 0, type: "fix_requested", subject: `${item.id} 수정 요청`, from: "사용자",
        messageId: request.messageId, at: request.at, criterionIds: [item.id], runId: run.id,
      });
    }
  }
  return { ...snapshot, events: orderedEvents([...events.values()]) };
}

function goalOf(detail: DashboardWorkDetail) {
  const spec = detail.documents.find(item => item.kind === "spec" && item.status === "available")?.content;
  const goal = spec?.match(/^##[ \t]+(?:요청과 목적|목표|목적)[ \t]*\r?\n\s*([^#\r\n][^\r\n]*)/m)?.[1].trim();
  return goal || detail.title;
}

function byCriterion<T extends { criterionIds: string[] }>(rows: T[]) {
  const map = new Map<string, T[]>();
  for (const row of rows) {
    for (const id of new Set(row.criterionIds)) {
      const items = map.get(id) ?? [];
      items.push(row);
      map.set(id, items);
    }
  }
  return map;
}

function caseResult(item: DashboardWorkDetail["criteria"][number]): WorkCase["result"] {
  if (item.result === "blocked") return "blocked";
  if (item.result === "failed" && item.applicability?.failureCurrent) return "failed";
  if (item.applicability?.status === "missing") return "not_run";
  if (item.applicability?.status !== "current") return "unknown";
  if (item.result === "unverified") return "not_run";
  return item.result;
}

export function projectWork(detail: DashboardWorkDetail): WorkSnapshot {
  const { workId, title, owner, capturedAt, status, blockedReason, nextAction } = detail;
  const decisions = [...(detail.decisions ?? [])].sort((a, b) =>
    Number(b.status === "proposed") - Number(a.status === "proposed")
    || Date.parse(b.updatedAt) - Date.parse(a.updatedAt) || b.version - a.version || a.id.localeCompare(b.id));
  const adopted = byCriterion(decisions.filter(item => item.status === "adopted"));
  const plans = byCriterion(detail.plan);
  const runs = [...new Map(detail.verification?.runs.map(run => [run.id, run])).values()]
    .sort((a, b) => Date.parse(b.startedAt) - Date.parse(a.startedAt));
  const histories = byCriterion(runs);
  const cases = [...new Map(detail.criteria.map(item => [item.id, item])).values()].map((item): WorkCase => {
    const decisionIds = (adopted.get(item.id) ?? []).map(decision => decision.id);
    const result = caseResult(item);
    const history = histories.get(item.id) ?? [];
    const failureRunId = result === "failed" ? item.applicability?.failureRunId : undefined;
    const failed = history.find(run => run.id === failureRunId);
    return {
      id: item.id, workId, title: item.description, expected: item.description,
      actual: failed?.executionError ?? failed?.signal ?? (failed?.exitCode != null ? `종료 코드 ${failed.exitCode}` : null),
      decisionId: decisionIds[0] ?? null, decisionIds, planIds: (plans.get(item.id) ?? []).map(unit => unit.taskId),
      version: 0, required: item.required, owner, result, runs: history, running: false, failureRunId,
      review: item.applicability?.status === "stale" && !item.applicability.failureCurrent,
      reasons: item.applicability?.reasons ?? [],
    };
  });
  const results = new Map(cases.map(item => [item.id, item.result]));
  const agents = detail.plan.map(unit => {
    const states = unit.criterionIds.map(id => results.get(id));
    const state = states.includes("failed") ? "failed" : states.includes("blocked") ? "blocked"
      : states.length && states.every(result => result === "passed") ? "done"
      : unit.taskId === detail.currentTaskId ? "current" : "pending";
    return { id: unit.taskId, task: unit.goal, status: state, criterionIds: unit.criterionIds };
  });
  const transitions = { draft: "draft", propose: "proposed", adopt: "adopted", reject: "rejected" };
  const decisionEvents = detail.decisionEvents?.map(entry => ({
    id: `decision:${entry.id}:${entry.version}:${entry.action}`, at: entry.at, seq: 0,
    type: transitions[entry.action], subject: entry.id, version: entry.version, role: entry.actor,
  })) ?? decisions.filter(item => Number.isFinite(Date.parse(item.updatedAt))).map(item => ({
    id: `decision:${item.id}:${item.version}`, at: item.updatedAt, seq: 0, type: item.status, subject: item.id,
    version: item.version, criterionIds: item.criterionIds,
  }));
  const events: WorkEvent[] = [
    ...runs.map(run => ({
      id: run.id, at: run.startedAt, endedAt: run.completedAt, seq: 0, type: run.result, subject: run.name, runId: run.id,
      artifact: run.reportPath ?? run.artifacts.find(file => file.available)?.path, criterionIds: run.criterionIds,
    })),
    ...new Map(decisionEvents.map(event => [event.id, event])).values(),
  ];
  const active = new Set(detail.verification?.currentRunIds);
  for (const item of cases) if (item.failureRunId) active.add(item.failureRunId);
  const environments = new Set(runs.filter(run => active.has(run.id) && run.environment).map(run => run.environment));
  return {
    projectId: detail.projectKey, workId, title, goal: goalOf(detail), owner, capturedAt, status, blockedReason, nextAction,
    branch: "", revision: detail.digest, environment: [...environments].join(", "), agents, decisions, cases, events: orderedEvents(events),
    dependencies: detail.plan.flatMap(unit => unit.dependencies.map((id): [string, string] => [id, unit.taskId])),
  };
}

const priority = ["sync", "approval", "failure", "agent", "running", "missing", "review"] as const;

export interface WorkAction {
  kind: typeof priority[number];
  title: string;
  label: string;
  owner: string;
  targetId: string | null;
  version?: number;
}

interface Incident extends WorkAction {
  id: string;
  blocked: number;
  at: number;
}

function compareIncidents(a: Incident, b: Incident) {
  return priority.indexOf(a.kind) - priority.indexOf(b.kind) || b.blocked - a.blocked
    || a.at - b.at || a.id.localeCompare(b.id) || (a.targetId ?? "").localeCompare(b.targetId ?? "");
}

function nextAction(snapshot: WorkSnapshot, cases: WorkCase[]) {
  const { owner, events, agents, decisions, approval, blockedReason } = snapshot;
  const incidents = new Map<string, Incident>();
  const add = (action: WorkAction, id: string, blocked = 0, at?: string) => {
    const next = { ...action, id, blocked, at: at ? Date.parse(at) : Infinity };
    const previous = incidents.get(id);
    if (!previous || compareIncidents(next, previous) < 0) incidents.set(id, next);
  };
  if (snapshot.stale) add({ kind: "sync", title: "연결 상태 확인 필요", label: "다시 연결", owner: "사용자", targetId: null }, "sync");
  if (approval) add({ kind: "approval", title: approval, label: "승인 요청 보기", owner: "사용자", targetId: null }, "approval");
  const blockedIds = new Set(blockedReason?.match(/[A-Za-z0-9_-]+/g));
  let pending = 0;
  let decisionBlocked = false;
  for (const decision of decisions) {
    if (decision.status !== "proposed") continue;
    if (!decision.blocking && !blockedIds.has(decision.id)) {
      pending++;
      continue;
    }
    if (blockedIds.has(decision.id)) decisionBlocked = true;
    add({ kind: "approval", title: decision.title, label: "차단 결정 검토", owner: "사용자", targetId: decision.id,
      version: decision.version }, `decision:${decision.id}:${decision.version}`, 0, decision.updatedAt);
  }
  const required = cases.filter(item => item.required);
  const failed = required.filter(item => item.result === "failed");
  const failedIds = new Set(failed.map(item => item.id));
  const fix = agents.find(agent => agent.status === "awaiting_fix");
  const failures = new Map<string, WorkEvent>();
  for (const event of events) {
    if (event.type === "failed") {
      failures.set(event.runId ?? event.subject, event);
    } else if (event.type === "handoff_rejected") {
      add({ kind: "agent", title: event.rejectedReason || "인계 거절", label: "인계 보기", owner: event.to || owner,
        targetId: event.id }, event.id, 0, event.at);
    }
  }
  const blockedCounts = new Map<string, number>();
  for (const [id] of snapshot.dependencies) blockedCounts.set(id, (blockedCounts.get(id) ?? 0) + 1);
  for (const item of failed) {
    const event = failures.get(item.failureRunId ?? item.id);
    const blocked = item.planIds.reduce((sum, id) => sum + (blockedCounts.get(id) ?? 0), 0);
    add({ kind: "failure", title: fix ? `${fix.id} 수정 대기` : `필수 검증 ${failed.length}건 실패`,
      label: "실패 목록 보기", owner: fix?.id || item.owner, targetId: item.id },
    event?.id ?? `case:${item.id}`, blocked, event?.at);
  }
  for (const agent of agents) {
    if (agent.status === "failed" && !agent.criterionIds.some(id => failedIds.has(id))) {
      add({ kind: "agent", title: `${agent.task} 실패`, label: "실행 보기", owner: agent.owner || owner,
        targetId: agent.id }, `agent:${agent.id}`, blockedCounts.get(agent.id));
    } else if (agent.status === "running" || agent.status === "current" && !blockedReason && snapshot.status === "in_progress") {
      add({ kind: "running", title: agent.task, label: "진행 상황 보기", owner: agent.owner || owner,
        targetId: agent.id }, `agent:${agent.id}`);
    }
  }
  const missing = required.filter(item => item.result === "not_run" || item.result === "blocked" || item.result === "unknown");
  for (const item of missing) {
    add({ kind: "missing", title: blockedReason || (item.result === "unknown" ? "검증 근거 재확인 필요" : "필수 검증 대기"),
      label: "기준 보기", owner: item.owner, targetId: item.id }, `case:${item.id}`);
  }
  if (!required.length || blockedReason && !decisionBlocked && !missing.length && !failed.length) {
    add({ kind: "missing", title: blockedReason || (cases.length ? "필수 조건 없음" : "명세 없음"),
      label: "계획 보기", owner, targetId: null }, "plan");
  }
  const ordered = [...incidents.values()].sort(compareIncidents);
  const action: WorkAction = ordered[0] ?? {
    kind: "review", title: "필수 조건 충족", label: "완료 검토", owner, targetId: null,
  };
  const unresolved = pending + ordered.filter(item => item.kind !== "running").length;
  return { action, unresolved };
}

export function summarizeWork(snapshot: WorkSnapshot) {
  const cases = [...new Map(snapshot.cases.map(item => [item.id, item])).values()];
  const counts = { total: cases.length, passed: 0, failed: 0, not_run: 0, blocked: 0, unknown: 0 };
  for (const item of cases) counts[item.result]++;
  return { ...counts, ...nextAction(snapshot, cases) };
}
