/**
 * @architecture arch.chat.workspace
 * @implements RESP-CHAT-WORKSPACE
 */
import type { DashboardWorkDetail, WorkDecision, WorkDecisionCommand } from "../../contracts/model/dashboard";
import type { WorkSnapshot } from "./work-model";

export interface WorkRoute {
  view: "overview" | "flow" | "timeline" | "decision" | "test";
  caseId?: string;
  decisionId?: string;
  version?: number;
  runId?: string;
  eventId?: string;
  scope?: "project" | "work";
  status?: string;
  query?: string;
  owner?: string;
  page?: number;
  workId?: string;
  role?: string;
  from?: string;
  to?: string;
}

export interface WorkViewProps {
  snapshot: WorkSnapshot;
  detail: DashboardWorkDetail;
  route: WorkRoute;
  threadId: string | null;
  messageSources?: { id: string; label: string }[];
  navigate(next: WorkRoute): void;
  update(patch: Partial<WorkRoute>): void;
  back(): void;
  refresh(): void;
  openChat(source?: string, threadId?: string): void;
  draft(text: string): void;
  execution: boolean;
  bound?: boolean;
  stale: boolean;
  projectCases: WorkSnapshot[] | null;
  projectError: string | null;
  readEvidence?(workId: string, attemptId: string, path: string): Promise<string>;
  changeDecision?(command: Omit<WorkDecisionCommand, "projectKey" | "workId" | "threadId" | "digest">): Promise<WorkDecision>;
  retryFailed?(attemptId: string, criterionIds: string[], requestId: string): Promise<{ attemptId: string; result: "passed" | "failed" }>;
}

export interface Visit {
  route: WorkRoute;
  top: number;
  focus?: number;
}

export function restoreVisit(container: HTMLElement, visit: Visit) {
  const selected = visit.route.view === "test" && visit.route.caseId
    ? container.querySelector<HTMLElement>("[data-case-id][aria-expanded=true]")
    : visit.route.view === "decision" && visit.route.decisionId
      ? container.querySelector<HTMLElement>("[data-decision-id]") : null;
  const target = visit.focus === undefined ? selected : controls(container).item(visit.focus);
  (target ?? container).focus({ preventScroll: true });
  container.scrollTop = visit.top;
  if (visit.focus === undefined) selected?.scrollIntoView({ block: "nearest" });
}

function controls(container: HTMLElement) {
  return container.querySelectorAll<HTMLElement>("button,a,input,select,textarea,summary,[tabindex]");
}

export function captureVisit(container: HTMLElement, route: WorkRoute): Visit {
  const focus = Array.from(controls(container)).findIndex(element => element === document.activeElement);
  return { route, top: container.scrollTop, focus: focus < 0 ? undefined : focus };
}
