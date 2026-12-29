/**
 * 하네스 원장의 현재 상태를 Native 입력과 오른쪽 패널에 같은 형태로 전달한다.
 * @moduleApi
 * @architecture arch.chat.work.panel
 * @implements RESP-HARNESS-WORK-PANEL
 */
import type { AppEvent } from "../../contracts/model/events";
import type { DashboardWorkDetail } from "../../contracts/model/dashboard";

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
  const checking = pending || panel?.verificationPending === true;
  const work = panel?.state === "available" ? panel.detail : null;
  const required = work?.criteria.filter(item => item.required) ?? [];
  const complete = !checking && work?.status === "done" && !!work.verification?.currentRunIds.length
    && required.length > 0 && required.every(item => item.result === "passed" && item.applicability?.status === "current");
  return { hasPanel: panel !== null, work, checking, complete };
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
    return { threadId, verificationPending: value.verificationPending === true, state: value.state as WorkPanelState, workId: typeof value.workId === "string" ? value.workId : null,
      detail: snapshot, reason: typeof value.reason === "string" ? value.reason : null, capturedAt: value.capturedAt };
  }
  return null;
}

/** Native에는 판단에 필요한 현재 사실만 전달한다. 이 문장은 원장 전이나 완료 권한이 아니다. */
export function nativeWorkPanelContext(snapshot: WorkPanelSnapshot | null): string | null {
  if (!snapshot || snapshot.state !== "available" || !snapshot.detail) return null;
  const work = snapshot.detail;
  const criteria = work.criteria.map(item => `${item.id}:${item.result}/${item.applicability?.status ?? "unassessed"}`).join(", ");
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
    `수용 기준(기록 결과/현재성): ${excerpt(criteria || "없음", 1_500)}`,
    "이 정보는 하네스가 읽은 스냅샷입니다. 답변·계획·명령 종료 코드로 원장 상태나 기준 결과를 바꾸거나 완료로 선언하지 마세요."
  ].join("\n");
}
