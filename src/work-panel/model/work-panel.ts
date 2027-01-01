/**
 * 하네스 원장의 현재 상태를 Native 입력과 오른쪽 패널에 같은 형태로 전달한다.
 * @moduleApi
 * @architecture arch.chat.work.panel
 * @implements RESP-HARNESS-WORK-PANEL
 */
import type { AppEvent, DashboardWorkDetail } from "../../shared";

export type WorkPanelState = "available" | "unavailable" | "ambiguous" | "failed";
export type WorkPanelDetail = Pick<DashboardWorkDetail,
  "workId" | "title" | "status" | "blockedReason" | "nextAction" | "currentTaskId" | "plan" | "digest" | "capturedAt" | "criteria" | "verification">
  & { planExcerpt?: string };

export function workPanelDetail(work: DashboardWorkDetail): WorkPanelDetail {
  const { workId, title, status, blockedReason, nextAction, currentTaskId, plan, digest, capturedAt, criteria, verification } = work;
  const notes = work.documents.find(document => document.kind === "tasks" && document.status === "available");
  const planExcerpt = notes?.content ? excerpt(notes.content, 2_200) : undefined;
  return { workId, title, status, blockedReason, nextAction, currentTaskId, plan, digest, capturedAt, criteria, verification, planExcerpt };
}

function excerpt(value: string, limit: number): string {
  return value.length <= limit ? value : value.slice(0, limit) + "\n…";
}

export interface WorkPanelSnapshot {
  threadId: string;
  verificationPending?: boolean;
  retrying?: { attemptId: string; criterionIds: string[] };
  state: WorkPanelState;
  workId: string | null;
  detail: WorkPanelDetail | null;
  reason: string | null;
  capturedAt: string;
}

function record(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : null;
}

function detail(value: unknown): WorkPanelDetail | null {
  const item = record(value);
  if (!item || typeof item.workId !== "string" || typeof item.title !== "string" || typeof item.status !== "string"
    || typeof item.capturedAt !== "string" || typeof item.digest !== "string" || !Array.isArray(item.criteria) || !Array.isArray(item.plan)) return null;
  return item as unknown as WorkPanelDetail;
}

/** 현재 thread의 마지막 main-process snapshot만 사용한다. Native 답변은 작업 상태를 바꾸지 못한다. */
export function workVerificationState(panel: WorkPanelSnapshot | null, pending = false) {
  const checking = pending || panel?.verificationPending === true || !!panel?.retrying;
  const work = panel?.state === "available" ? panel.detail : null;
  const required = work?.criteria.filter(item => item.required) ?? [];
  const complete = !checking && work?.status === "done" && !!work.verification?.currentRunIds.length
    && required.length > 0 && required.every(item => item.result === "passed" && item.applicability?.status === "current");
  return { panel, work, checking, complete };
}

export function projectWorkPanel(events: readonly AppEvent[], threadId: string | null): WorkPanelSnapshot | null {
  if (!threadId) return null;
  for (let index = events.length - 1; index >= 0; index--) {
    const event = events[index];
    if (event?.method !== "www/workPanel") continue;
    const value = record(event.params);
    if (!value || value.threadId !== threadId || typeof value.state !== "string" || typeof value.capturedAt !== "string") continue;
    if (!["available", "unavailable", "ambiguous", "failed"].includes(value.state)) continue;
    const snapshot = detail(value.detail);
    if (value.state === "available" && (!snapshot || snapshot.workId !== value.workId)) continue;
    if (value.state !== "available" && snapshot !== null) continue;
    const retry = snapshot && !event.historical ? record(value.retrying) : null;
    const retrying = retry && typeof retry.attemptId === "string" && retry.attemptId
      && Array.isArray(retry.criterionIds) && retry.criterionIds.length
      && retry.criterionIds.every(id => typeof id === "string" && id.length)
      ? { attemptId: retry.attemptId, criterionIds: retry.criterionIds } : undefined;
    return { threadId, verificationPending: value.verificationPending === true, state: value.state as WorkPanelState, workId: typeof value.workId === "string" ? value.workId : null,
      ...(retrying ? { retrying } : {}),
      detail: snapshot, reason: typeof value.reason === "string" ? value.reason : null, capturedAt: value.capturedAt };
  }
  return null;
}

function serializeCriteria(work: WorkPanelDetail    ): string {
  const groups: DashboardWorkDetail["criteria"][] = [[], [], []];
  for (const item of work.criteria) {
    const priority = !item.required ? 2 : item.result !== "passed" || item.applicability?.status !== "current" ? 0 : 1;
    groups[priority]!.push(item);
  }
  const totalReasons = work.criteria.reduce((sum, item) => sum + (item.applicability?.reasons.length ?? 0), 0);
  const quoted = (value: string) => JSON.stringify(value).replace(/[\u007f-\u009f\u2028\u2029]/g, character =>
    `\\u${character.charCodeAt(0).toString(16).padStart(4, "0")}`);
  const idText = (id: string) => /^[A-Za-z0-9_-]+$/.test(id) ? id : quoted(id);
  const statusRow = (item: DashboardWorkDetail["criteria"][number]) =>
    `${idText(item.id)}:${item.result}/${item.applicability?.status ?? "unassessed"} (${item.required ? "필수" : "선택"})`;
  const reasonRow = (item: DashboardWorkDetail["criteria"][number], reason: string) =>
    `${idText(item.id)} 사유: ${/[\x00-\x1f\x7f-\x9f\u2028\u2029\\"]/.test(reason) ? quoted(reason) : reason}`;
  const allRows = groups.flatMap(group => [
    ...group.map(statusRow),
    ...group.flatMap(item => (item.applicability?.reasons ?? []).map(reason => reasonRow(item, reason)))
  ]);
  const fullLength = allRows.reduce((sum, row) => sum + row.length, 0) + Math.max(0, allRows.length - 1);
  if (fullLength <= 1_500) return allRows.join("\n") || "없음";

  const rows: string[] = [];
  let length = 0;
  let criteriaCount = 0;
  let reasonCount = 0;
  const summary = (criteria: number, reasons: number) =>
    `생략: 기준 ${work.criteria.length - criteria}개, 사유 ${totalReasons - reasons}개 (docs/work에서 ${work.workId}의 work.json 참조)`;
  const add = (row: string, criteria: number, reasons: number) => {
    const nextLength = length + (rows.length ? 1 : 0) + row.length;
    if (nextLength + 1 + summary(criteria, reasons).length <= 1_500) {
      rows.push(row);
      length = nextLength;
      return true;
    }
    return false;
  };
  for (const group of groups) {
    const included: DashboardWorkDetail["criteria"] = [];
    for (const item of group) {
      if (add(statusRow(item), criteriaCount + 1, reasonCount)) {
        included.push(item);
        criteriaCount++;
      }
    }
    for (const item of included) {
      for (const reason of item.applicability?.reasons ?? []) {
        if (add(reasonRow(item, reason), criteriaCount, reasonCount + 1)) reasonCount++;
      }
    }
  }
  rows.push(summary(criteriaCount, reasonCount));
  return rows.join("\n");
}

/** Native에는 판단에 필요한 현재 사실만 전달한다. 이 문장은 원장 전이나 완료 권한이 아니다. */
export function nativeWorkPanelContext(snapshot: WorkPanelSnapshot | null): string | null {
  if (!snapshot || snapshot.state !== "available" || !snapshot.detail) return null;
  const work = snapshot.detail;
  const criteria = serializeCriteria(work);
  const plan = work.plan.map(unit => `${unit.taskId}:${unit.goal}`).join(" | ") || work.planExcerpt || "기록 없음";
  return [
    "[WWW 하네스 작업 컨텍스트]",
    `작업 UUID: ${work.workId}`,
    `원장 digest: ${work.digest}`,
    `목표: ${excerpt(work.title, 300)}`,
    `원장 상태: ${work.status}`,
    `다음 행동: ${work.nextAction ?? "기록 없음"}`,
    `현재 작업: ${work.currentTaskId ?? "명시되지 않음"}`,
    `계획: ${excerpt(plan, 2_500)}`,
    `차단 사유: ${excerpt(work.blockedReason ?? "없음", 700)}`,
    `수용 기준(기록 결과/현재성): ${criteria}`,
    "이 정보는 하네스가 읽은 스냅샷입니다. 답변·계획·명령 종료 코드로 원장 상태나 기준 결과를 바꾸거나 완료로 선언하지 마세요."
  ].join("\n");
}
