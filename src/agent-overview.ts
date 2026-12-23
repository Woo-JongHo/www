/**
 * @architecture arch.chat.activity.projection
 * @implements RESP-CHAT-ACTIVITY-PROJECTION
 */
import { toString as markdownText } from "mdast-util-to-string";
import remarkGfm from "remark-gfm";
import remarkParse from "remark-parse";
import { unified } from "unified";
import { countFailedMcpCalls, projectNativeActivity, type ActivityTurn, type PlanStep } from "./native-activity";
import { mergeRetainedEvents, type AppEvent } from "./shared";
import { parseWwwDevelopmentStage, parseWwwHarnessAttempt, parseWwwPlanSnapshot, type WwwDevelopmentStage, type WwwPlanSnapshot } from "./www-activity";

export const WWW_AGENT_SKILLS = [
  { id: "www-spec", name: "spec", label: "명세" },
  { id: "www-design", name: "design", label: "설계" },
  { id: "www-build", name: "build", label: "구현" },
  { id: "www-diagnose", name: "diagnose", label: "진단" },
  { id: "www-verify", name: "verify", label: "검증" },
] as const;

type SkillId = typeof WWW_AGENT_SKILLS[number]["id"];
type AgentStatus = "pending" | "running" | "completed" | "failed" | "interrupted" | "unknown";
type AgentBoundary = "open" | "uncertain" | "settled";
interface TurnResultIssues {
  subagentIssue: string | null;
  mcpToolFailures: number;
}
interface PublicChatBlock {
  id: string;
  kind: string;
  threadId: string | null;
  turnId: string | null;
  source?: string;
  text?: string;
  streaming?: boolean;
  summaryTruncated?: boolean;
  summaryItemId?: string;
  summaryText?: string;
  summaryFirstSeq?: number;
  answerFirstSeq?: number;
}
interface Subagent {
  id: string;
  parentId: string | null;
  path: string | null;
  status: AgentStatus;
  message: string | null;
  model: string | null;
  historical: boolean;
}
export interface AgentOverviewProjection {
  threadId: string | null;
  current: ActivityTurn | null;
  selectedSkillId: SkillId | null;
  selectionBasis: string | null;
  stageConnection: string;
  skills: { id: SkillId; name: string; label: string; observed: boolean; read: boolean; selected: boolean; basis: string | null; declaration: WwwDevelopmentStage | null }[];
  subagents: Subagent[];
  currentSubagentIds: ReadonlySet<string>;
  subagentResultIssue: string | null;
  turnResultIssues: ReadonlyMap<string, TurnResultIssues>;
  plan: AgentPlanStep[];
  planFromDocument: boolean;
  planFromTodo: boolean;
  activePlanIndex: number | null;
  planState: "provided" | "empty" | "unprovided" | "invalid";
  nativePlanAt: string | null;
  todoPublishedAt: string | null;
  planDocument: WwwPlanSnapshot | null;
  planAmbiguous: boolean;
  planSteerUncertain: boolean;
  historyTruncated: boolean;
  progress: { text: string; planIndex: number | null; source: "commentary" | "plan-explanation"; at: string } | null;
  judgment: { id: string; source: "reasoningSummary" | "answer"; text: string; streaming: boolean; truncated: boolean; planIndex: number | null } | null;
}

export type AgentPlanStep = PlanStep & { description?: string; children?: PlanStep[] };

function record(value: unknown): Record<string, unknown> {
  return isRecord(value) ? value : {};
}
function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}
function text(value: unknown): string {
  return typeof value === "string" ? value : "";
}
function agentStatus(value: unknown): AgentStatus {
  switch (value) {
    case "pendingInit": return "pending";
    case "running": return "running";
    case "completed": return "completed";
    case "errored": return "failed";
    case "interrupted": case "shutdown": return "interrupted";
    default: return "unknown";
  }
}
function planRows(items: unknown[]): PlanStep[] {
  return items.flatMap(value => {
    const row = record(value);
    return text(row.step) && (row.status === "pending" || row.status === "inProgress" || row.status === "completed")
      ? [{ step: text(row.step), status: row.status }] : [];
  });
}

function publishedTodoRows(items: unknown[]): AgentPlanStep[] {
  if (items.length < 1 || items.length > 24) return [];
  const rows: AgentPlanStep[] = [];
  let rowCount = 0;
  let active = 0;
  for (const value of items) {
    const row = record(value);
    const keys = Object.keys(row);
    if (keys.length < 2 || keys.length > 4 || !keys.every(key => key === "step" || key === "status" || key === "description" || key === "children")
      || !text(row.step) || !["pending", "inProgress", "completed"].includes(text(row.status))) return [];
    if (row.description !== undefined && !text(row.description)) return [];
    if (row.status === "inProgress" && ++active > 1) return [];
    if (++rowCount > 24) return [];
    const children = row.children;
    if (children !== undefined && (!Array.isArray(children) || children.length < 1)) return [];
    let childActive = 0;
    const parsedChildren: PlanStep[] = [];
    for (const child of children ?? []) {
      const nested = record(child);
      if (Object.keys(nested).length !== 2 || !text(nested.step) || !["pending", "inProgress", "completed"].includes(text(nested.status))) return [];
      if (nested.status === "inProgress" && ++childActive > 1) return [];
      if (++rowCount > 24) return [];
      parsedChildren.push({ step: text(nested.step), status: nested.status as PlanStep["status"] });
    }
    const parsed = { step: text(row.step), status: row.status as PlanStep["status"],
      ...(row.description === undefined ? {} : { description: text(row.description) }) };
    rows.push(parsedChildren.length > 0 ? { ...parsed, children: parsedChildren } : parsed);
  }
  return rows;
}

function activeIndex(plan: PlanStep[]): number | null {
  const indexes = plan.flatMap((step, index) => step.status === "inProgress" ? [index] : []);
  return indexes.length === 1 ? indexes[0] ?? null : null;
}

function summarizeSubagentIssues(statuses: Iterable<AgentStatus>): string | null {
  const counts = { pending: 0, running: 0, failed: 0, interrupted: 0, unknown: 0 };
  for (const status of statuses) {
    if (status !== "completed") counts[status]++;
  }
  const descriptions = [
    counts.running > 0 ? `진행 중 ${counts.running}개` : "",
    counts.pending > 0 ? `시작 대기 ${counts.pending}개` : "",
    counts.interrupted > 0 ? `중단 ${counts.interrupted}개` : "",
    counts.failed > 0 ? `실패 ${counts.failed}개` : "",
    counts.unknown > 0 ? `결과 미확인 ${counts.unknown}개` : "",
  ].filter(Boolean);
  return descriptions.length > 0 ? `하위 작업 ${descriptions.join(" · ")}` : null;
}

const checklistParser = unified().use(remarkParse).use(remarkGfm);
type MarkdownList = Extract<ReturnType<typeof checklistParser.parse>["children"][number], { type: "list" }>;

function documentChecklist(document: WwwPlanSnapshot | null): PlanStep[] {
  if (document?.status !== "available" || !document.content) return [];
  const plan: PlanStep[] = [];
  function readList(list: MarkdownList): void {
    for (const item of list.children) {
      if (typeof item.checked === "boolean") {
        const label = item.children.find(child => child.type === "paragraph");
        const step = markdownText(label, { includeHtml: false }).trim();
        if (step) plan.push({ step, status: item.checked ? "completed" : "pending" });
      }
      for (const child of item.children) if (child.type === "list") readList(child);
    }
  }
  for (const child of checklistParser.parse(document.content).children) {
    if (child.type === "list") readList(child);
  }
  return plan;
}

/** 공개 이벤트의 근거만 사용해 WWW 개요를 만든다. */
export function projectAgentOverview(events: readonly AppEvent[], threadId: string | null, workspacePath?: string, retainedEvents: readonly AppEvent[] = [], chatBlocks: readonly PublicChatBlock[] = []): AgentOverviewProjection {
  const connectionParts = (event: AppEvent) => {
    const fields = record(event);
    return [fields.sessionId, fields.workspaceKey, fields.selectionEpoch, fields.processEpoch, fields.connectionGeneration];
  };
  const operationScope = (event: AppEvent, turnId: unknown): string => JSON.stringify([threadId, turnId, ...connectionParts(event)]);
  const recent = [...events].sort((a, b) => a.seq - b.seq).slice(-2_000);
  const timeline = mergeRetainedEvents(recent, retainedEvents);
  const turnScopes = new Map<string, string>();
  const foreignTransport = new Set<number>();
  let connection: string | null = null;
  for (const event of timeline) {
    if (event.kind === "notification" && event.method === "turn/started") {
      const data = record(event.params);
      const turn = record(data.turn);
      const owner = text(data.threadId) || text(turn.threadId) || text(record(data.thread).id);
      const id = text(data.turnId) || text(turn.id);
      if (id && threadId && owner === threadId && !turnScopes.has(id)) {
        turnScopes.set(id, operationScope(event, id));
        connection = connectionParts(event).some(value => value != null) ? operationScope(event, null) : null;
      }
    }
    if (event.method.startsWith("transport/") && connection && connectionParts(event).some(value => value != null)
      && operationScope(event, null) !== connection) foreignTransport.add(event.seq);
  }
  // WWW 관측 사건은 Native 턴을 만들거나 현재 요청을 바꾸지 않는다.
  const nativeEvents = (rows: readonly AppEvent[]) => rows.filter(event => !foreignTransport.has(event.seq) && !event.method.startsWith("www/"));
  const native = projectNativeActivity(nativeEvents(events), threadId, workspacePath, nativeEvents(retainedEvents));
  const current = threadId ? native.turns.at(-1) ?? null : null;
  let summary: PublicChatBlock | undefined;
  let answer: PublicChatBlock | undefined;
  if (current?.turnId) {
    for (let index = chatBlocks.length - 1; index >= 0; index--) {
      const block = chatBlocks[index];
      if (!block || block.threadId !== threadId || block.turnId !== current.turnId) continue;
      if (block.kind === "explanation" && block.source === "reasoningSummary" && (block.summaryText ?? block.text)?.trim()
        && (current.endedSeq === null || (block.summaryFirstSeq ?? Infinity) <= current.endedSeq)) {
        summary = block;
        break;
      }
      if (block.kind === "answer" && block.text?.trim()
        && (current.endedSeq === null || (block.answerFirstSeq ?? Infinity) <= current.endedSeq)) answer ??= block;
    }
  }
  const publicText = summary ?? answer;
  const sidebarText = summary?.summaryText ?? publicText?.text;
  const judgment: AgentOverviewProjection["judgment"] = publicText && sidebarText ? {
    id: summary?.summaryItemId ?? publicText.id,
    source: summary ? "reasoningSummary" : "answer",
    text: sidebarText,
    streaming: publicText.streaming === true,
    truncated: publicText.summaryTruncated === true,
    planIndex: null,
  } : null;
  const live = current && !current.historical && !current.endedAt && ["running", "pending", "blocked"].includes(current.status);
  const requested = live ? current.entries.filter((entry) => entry.source === "request" && entry.wwwArtifact?.kind === "skill") : [];
  const selectedSkills = WWW_AGENT_SKILLS.filter((skill) => requested.some((entry) => entry.wwwArtifact?.id === skill.id));
  let selectedSkillId = selectedSkills.length === 1 ? selectedSkills[0]?.id ?? null : null;
  let selectionBasis = selectedSkillId ? "구조화된 Skill 요청" : selectedSkills.length > 1 ? "복수 Skill 요청 · 현재 단계 모호" : null;
  let stageConnectionState: "unknown" | "available" | "resume_unavailable" | "resume_unconfirmed" | "other_workspace" | "closed" = "unknown";
  const missingConfiguration = native.historyTruncated ? " · 설정 사건 미보관" : "";
  let stageConnection = `단계 관측 연결 설정 미확인${missingConfiguration} · 외부 개발 세션 미연결`;
  const declarations = new Map<SkillId, WwwDevelopmentStage>();
  const stageAttempts = new Map<string, string>();
  const latestStageAttempts = new Map<string, string>();
  const harnessReceipts = new Map<string, { outcome: "passed" | "failed"; completedAt: string }>();
  const stageWorks = new Set<string>();
  let latestStage: WwwDevelopmentStage | null = null;
  let publishedTodo: AgentPlanStep[] = [];
  let todoPublishedAt: string | null = null;
  let planState: AgentOverviewProjection["planState"] = "unprovided";
  let nativePlanAt: string | null = null;
  let nativePlanSeq: number | null = null;
  let planDocument: WwwPlanSnapshot | null = null;
  let planAmbiguous = false;
  let planSteerUncertain = false;
  const agents = new Map<string, Subagent>();
  const currentSubagentIds = new Set<string>();
  const currentAgentIds = new Set<string>();
  const agentStatusesByTurn = new Map<string, Map<string, AgentStatus>>();
  const observedTurnsByAgent = new Map<string, Set<string>>();
  const mcpCompletionsByTurn = new Map<string, AppEvent[]>();
  const settleRecordedAgent = (agentId: string, status: AgentStatus) => {
    for (const turnId of observedTurnsByAgent.get(agentId) ?? []) {
      agentStatusesByTurn.get(turnId)?.set(agentId, status);
    }
  };
  const rememberAgentStatus = (turnId: string | null, agent: Subagent, newOperation = false) => {
    if (!turnId) return;
    const statuses = agentStatusesByTurn.get(turnId) ?? new Map<string, AgentStatus>();
    agentStatusesByTurn.set(turnId, statuses);
    const prior = observedTurnsByAgent.get(agent.id);
    if (newOperation && prior) {
      for (const earlierTurn of prior) {
        const earlier = agentStatusesByTurn.get(earlierTurn);
        const status = earlier?.get(agent.id);
        if (status === "running" || status === "pending") earlier?.set(agent.id, "unknown");
      }
    }
    const related = newOperation || !prior ? new Set<string>() : prior;
    related.add(turnId);
    observedTurnsByAgent.set(agent.id, related);
    settleRecordedAgent(agent.id, agent.status);
    if (turnId === current?.turnId) currentAgentIds.add(agent.id);
  };
  const boundaries = new Map<string, AgentBoundary>();
  const operations = new Set<string>();
  const operationStarts = new Map<string, number>();
  const currentOperations = new Map<string, { key: string; seq: number; firstSpawn: boolean }>();
  const agentStarts = new Map<string, { activityId: string; scope: string; connection: string; operation: string | null }>();
  const agentFollowups = new Map<string, { attempt: string; operation: string | null }>();
  const observedFollowups = new Set<string>();
  const unboundFollowups = new Map<string, Set<string>>();
  const completedFollowupScopes = new Map<string, string>();
  const activityOperations = new Map<string, string | null>();
  const observationOperations = new Map<string, Map<string, string | null>>();
  let transportClosed = false;
  // 두 Native 표면에 같은 규칙을 적용한다. 작업 결과와 연결 가시성 종료를 구분한다.
  const observeAgent = (agent: Subagent, status: AgentStatus, conclusive: boolean, historical: boolean, newOperation = false, visibilityClosed = false): boolean => {
    let boundary = boundaries.get(agent.id) ?? (transportClosed ? "uncertain" : "open");
    if (newOperation) { boundary = "open"; agent.message = null; }
    if (boundary === "settled" || (boundary === "uncertain" && !conclusive)) {
      boundaries.set(agent.id, boundary);
      return false;
    }
    if (historical && (status === "running" || status === "pending")) {
      status = "unknown";
      boundary = "uncertain";
    }
    if (visibilityClosed) boundary = "uncertain";
    agent.status = status;
    agent.historical = historical;
    if (conclusive) agent.message = null;
    boundaries.set(agent.id, conclusive ? "settled" : boundary);
    return true;
  };
  let plan: PlanStep[] = [];
  let progress: AgentOverviewProjection["progress"] = null;
  let progressKey = "";
  let progressEpoch = 0;
  let messageId = "";
  let latestMessageId = "";
  let progressBoundary: "open" | "suspended" | "settled" = "open";
  let progressScope: string | null = null;
  let progressVisibilityClosed = false;
  const turnThreads = new Map<string, Set<string>>();
  const definitiveCompletions = new Set<string>();
  const messageKeys = new Map<string, string>();
  const completedMessages = new Set<string>();
  const messageBodies = new Set<string>();
  const seen = new Set<number>();
  for (const event of timeline) {
    if (seen.has(event.seq) || foreignTransport.has(event.seq)) continue;
    seen.add(event.seq);
    if (event.method === "transport/connected") {
      if (!event.historical) transportClosed = false;
      continue;
    }
    if (event.method === "transport/closed") {
      if (!event.historical) {
        transportClosed = true;
        if (progressScope !== null) { progressBoundary = "settled"; progressVisibilityClosed = true; }
        stageConnectionState = "closed";
        stageConnection = "Native 연결 종료 · 단계 관측 미연결 · 마지막 선언의 현재 상태 미확인";
        for (const agent of agents.values()) if (boundaries.get(agent.id) !== "settled") {
          agent.status = "unknown";
          agent.message = null;
          boundaries.set(agent.id, "uncertain");
          settleRecordedAgent(agent.id, agent.status);
        }
      }
      continue;
    }
    const data = record(event.params);
    const turnData = record(data.turn);
    const eventTurnId = text(data.turnId) || text(turnData.id);
    let eventThreadId = text(data.threadId) || text(turnData.threadId) || text(record(data.thread).id);
    if (eventThreadId && eventTurnId) {
      const owners = turnThreads.get(eventTurnId) ?? new Set<string>();
      owners.add(eventThreadId);
      turnThreads.set(eventTurnId, owners);
    }
    if (!eventThreadId && eventTurnId) {
      const owners = turnThreads.get(eventTurnId);
      if (owners?.size === 1) eventThreadId = [...owners][0] ?? "";
    }
    if (!threadId || eventThreadId !== threadId) continue;
    if (event.kind !== "notification") continue;
    if (eventTurnId) {
      const scope = operationScope(event, eventTurnId);
      const owner = turnScopes.get(eventTurnId);
      if (owner !== undefined && owner !== scope) continue;
      // WWW 보조 관측은 턴의 연결 범위를 소유할 수 없다.
      if (owner === undefined && event.method.startsWith("www/")) continue;
      if (owner === undefined) turnScopes.set(eventTurnId, scope);
    }
    if (event.method === "thread/configured") {
      if (data.developmentStage === "available" || data.developmentStage === "resume_unavailable" || data.developmentStage === "resume_unconfirmed"
        || data.developmentStage === "other_workspace") stageConnectionState = data.developmentStage;
      stageConnection = data.developmentStage === "available" ? "현재 새 WWW 대화에 역할 선언 도구 연결 · 하네스 실행 미연결"
        : data.developmentStage === "resume_unavailable" ? "복원 대화의 단계 관측 미연결"
        : data.developmentStage === "resume_unconfirmed" ? "복원 대화의 단계 도구 미확인"
        : data.developmentStage === "other_workspace" ? "다른 프로젝트의 단계 관측 미연결" : stageConnection;
    }
    const item = record(data.item);
    if (eventTurnId && event.method === "item/completed" && item.type === "mcpToolCall") {
      const completions = mcpCompletionsByTurn.get(eventTurnId) ?? [];
      completions.push(event);
      mcpCompletionsByTurn.set(eventTurnId, completions);
    }
    if ((event.method === "item/started" || event.method === "item/completed") && item.type === "collabAgentToolCall" && text(item.senderThreadId) === threadId) {
      const states = record(item.agentsStates);
      const receivers = Array.isArray(item.receiverThreadIds) ? item.receiverThreadIds.filter((id): id is string => typeof id === "string" && !!id) : [];
      const scope = operationScope(event, data.turnId);
      const callId = text(item.id);
      const callKey = JSON.stringify([scope, callId]);
      const tool = text(item.tool);
      const workOperation = !!callId && ["spawnAgent", "sendInput", "resumeAgent", "followupTask"].includes(tool);
      if (workOperation && event.method === "item/started" && !operationStarts.has(callKey)) operationStarts.set(callKey, event.seq);
      if (!workOperation && callId && event.method === "item/started" && !observationOperations.has(callKey)) {
        observationOperations.set(callKey, new Map([...agents.keys()].map(id => [id, currentOperations.get(id)?.key ?? null])));
      }
      const startSeq = operationStarts.get(callKey);
      for (const id of new Set(receivers)) {
        const state = record(states[id]);
        const existing = agents.get(id);
        if (!existing && !workOperation) continue;
        const agent: Subagent = existing ?? { id, parentId: threadId, path: null, status: "unknown", message: null, model: null, historical: event.historical === true };
        const explicit = text(state.status);
        const operationKey = JSON.stringify([scope, callId, id]);
        const currentOperation = currentOperations.get(id);
        // 대상이 늦게 확인된 호출도 최초 시작 순서로 귀속한다.
        if (workOperation && !event.historical && currentOperation
          && currentOperation.key !== operationKey && !operations.has(operationKey)
          && (startSeq === undefined || startSeq <= currentOperation.seq)) continue;
        // 저장 이력의 새 호출도 앞선 결과를 대체한다. 실행 중 이력은 observeAgent에서 미확인으로 바꾼다.
        const newOperation = workOperation && !operations.has(operationKey) && !transportClosed && (!event.historical || !existing || existing.historical);
        if (workOperation) operations.add(operationKey);
        if (newOperation && tool !== "spawnAgent" && !event.historical) {
          const unbound = unboundFollowups.get(id) ?? new Set<string>();
          unbound.add(operationKey);
          unboundFollowups.set(id, unbound);
        }
        if (newOperation || (workOperation && !currentOperation)) currentOperations.set(id, {
          key: operationKey, seq: startSeq ?? event.seq, firstSpawn: !currentOperation && tool === "spawnAgent",
        });
        // 이전 호출의 재전송은 현재 후속 작업의 상태 근거가 아니다.
        if (workOperation && currentOperations.get(id)?.key !== operationKey) continue;
        if (!workOperation) {
          const operation = currentOperations.get(id)?.key ?? null;
          // wait 등의 관측 호출은 시작 시점의 작업만 정산할 수 있다.
          const observed = observationOperations.get(callKey)?.get(id);
          if (operation !== null && (event.method !== "item/completed" || observed !== operation)) continue;
          if (observed !== undefined && observed !== operation) continue;
        }
        const reopening = newOperation && !!existing && boundaries.get(id) !== "open";
        // started의 agentsStates는 마지막 상태다. 새 작업을 이전 결과로 완료시키지 않는다.
        const priorResult = newOperation && (reopening || tool !== "spawnAgent") && event.method === "item/started"
          && !["running", "pendingInit"].includes(explicit);
        const conclusive = !priorResult && ["completed", "errored", "interrupted"].includes(explicit);
        const status = priorResult ? "pending" : explicit ? agentStatus(explicit)
          : event.method === "item/completed" && item.status === "failed" ? "unknown"
          : newOperation || (!existing && event.method === "item/started") ? "pending" : agent.status;
        if (observeAgent(agent, status, conclusive, event.historical === true, newOperation, !priorResult && ["shutdown", "notFound"].includes(explicit))) {
          // 호출이 확정한 현재 결과를 기준으로 앞선 미귀속 호출의 경계를 닫는다.
          if (conclusive && !event.historical && event.method === "item/completed") {
            unboundFollowups.delete(id);
            if (workOperation && tool !== "spawnAgent") completedFollowupScopes.set(operationKey, scope);
          }
          agent.parentId = threadId;
          if (!priorResult) agent.message = text(state.message) || agent.message;
          if (workOperation || explicit) rememberAgentStatus(eventTurnId, agent, newOperation);
        } else if (!workOperation && event.method === "item/completed" && conclusive && agent.status === status) {
          // 같은 작업의 확정 결과를 확인한 턴에도 관측을 남긴다.
          rememberAgentStatus(eventTurnId, agent);
        }
        agents.set(id, agent);
        if (eventTurnId && eventTurnId === current?.turnId) currentSubagentIds.add(id);
      }
    }
    const nestedBirth = event.method === "www/subagentObserved" && item.kind === "started";
    const parentId = nestedBirth ? text(data.parentThreadId) : threadId;
    if (nestedBirth && (!text(data.parentTurnId) || !agents.has(parentId) || agentStarts.get(parentId)?.connection !== operationScope(event, null))) continue;
    if ((event.method === "item/started" || event.method === "item/completed" || nestedBirth) && item.type === "subAgentActivity") {
      const id = text(item.agentThreadId);
      if (id && id !== threadId && id !== parentId) {
        const agent: Subagent = agents.get(id) ?? { id, parentId: null, path: null, status: "unknown", message: null, model: null, historical: event.historical === true };
        const kind = text(item.kind);
        const activityId = text(item.id);
        const activityKey = JSON.stringify([operationScope(event, data.turnId), id, activityId]);
        const currentOperation = currentOperations.get(id);
        const operation = currentOperation?.key ?? null;
        if (activityId && !activityOperations.has(activityKey)) activityOperations.set(activityKey, operation);
        // 처음 관측한 호출에 귀속한 activity는 후속 호출을 정산하지 못한다.
        const currentActivity = !!activityId && activityOperations.get(activityKey) === operation;
        const terminal = kind === "completed" || kind === "interrupted";
        // 첫 생성의 시작이 같은 턴에 확인된 경우에만 식별자가 없는 완료를 귀속한다.
        const birth = agentStarts.get(id);
        const firstSpawn = currentOperation?.firstSpawn && birth?.operation === operation && birth.scope === operationScope(event, eventTurnId);
        const ambiguous = terminal && operation !== null && !firstSpawn;
        const conclusive = terminal && !ambiguous;
        const status = ambiguous ? "unknown" : kind === "completed" ? "completed" : kind === "interrupted" ? "interrupted"
          : kind === "started" || kind === "interacted" ? "running" : agent.status;
        const startingFirstSpawn = kind === "started" && currentOperation?.firstSpawn && !birth;
        if (currentActivity && !agentFollowups.has(id) && (operation === null || terminal || startingFirstSpawn) && observeAgent(agent, status, conclusive, event.historical === true)) {
          agent.path = text(item.agentPath) || agent.path;
          agent.model = text(item.model) || agent.model;
          rememberAgentStatus(eventTurnId, agent);
        }
        // 결과 경계가 닫혀도 처음 제공된 실제 식별 정보는 보존한다.
        if (kind === "started" && currentActivity && eventTurnId && text(data.threadId) === threadId) {
          agent.parentId ??= parentId;
          if (!agentStarts.has(id)) agentStarts.set(id, { activityId, scope: operationScope(event, eventTurnId), connection: operationScope(event, null), operation });
        }
        agent.path ??= text(item.agentPath) || null;
        agent.model ??= text(item.model) || null;
        agents.set(id, agent);
        if (eventTurnId && eventTurnId === current?.turnId) currentSubagentIds.add(id);
      }
    }
    if (event.method === "www/subagentTurnOutcome" && text(data.agentTurnId)) {
      const id = text(data.agentThreadId);
      const agent = agents.get(id);
      const start = agentStarts.get(id);
      if (!agent || !start || start.activityId !== data.activityId) continue;
      const operation = currentOperations.get(id)?.key ?? null;
      if (data.followup === true && start.connection === operationScope(event, null)) {
        const status = data.status;
        if (status !== "running" && status !== "completed" && status !== "interrupted" && status !== "failed" && status !== "unknown") continue;
        if (status === "running" && transportClosed) continue;
        const attempt = JSON.stringify([id, operationScope(event, eventTurnId), data.agentTurnId]);
        const previous = agentFollowups.get(id);
        const isCurrent = previous?.attempt === attempt && previous.operation === operation;
        if (!isCurrent && observedFollowups.has(attempt)) continue;
        if (event.historical ? !agent.historical : (status === "running" ? isCurrent : !isCurrent || status === "unknown")) continue;
        const unbound = unboundFollowups.get(id);
        const sameSettledScope = operation !== null && completedFollowupScopes.get(operation) === operationScope(event, eventTurnId);
        // 호출 식별자가 없는 시작은 이미 완료된 호출이나 복수 후보에 귀속하지 않는다.
        if (!isCurrent && status === "running" && (sameSettledScope || (unbound?.size ?? 0) > 1)) {
          observedFollowups.add(attempt);
          continue;
        }
        if (!isCurrent && status === "running" && operation !== null) unbound?.delete(operation);
        observedFollowups.add(attempt);
        agentFollowups.set(id, { attempt, operation });
        const finished = status === "completed" || status === "interrupted" || status === "failed";
        if (observeAgent(agent, status, finished, event.historical === true, !isCurrent)) rememberAgentStatus(eventTurnId, agent, !isCurrent);
      } else if (data.followup !== true && !agentFollowups.has(id) && start.operation === operation
        && start.scope === operationScope(event, eventTurnId)
        && (data.status === "failed" || (agent.parentId && agent.parentId !== threadId && (data.status === "completed" || data.status === "interrupted")))
        && observeAgent(agent, data.status, true, event.historical === true)) rememberAgentStatus(eventTurnId, agent);
      continue;
    }
    if (!current?.turnId || eventTurnId !== current.turnId) continue;
    const scope = operationScope(event, eventTurnId);
    progressScope ??= scope;
    if (event.method === "turn/completed") {
      if (!event.historical || record(data.turn).status !== "unknown") progressBoundary = "settled";
      else if (progressBoundary === "open") progressBoundary = "suspended";
      continue;
    }
    if (event.method === "turn/started") {
      if (!event.historical && progressBoundary === "suspended" && !progressVisibilityClosed) {
        progressBoundary = "open";
        for (const id of completedMessages) if (!definitiveCompletions.has(id)) completedMessages.delete(id);
      }
      continue;
    }
    if (progressBoundary !== "open" || progressVisibilityClosed) {
      const id = text(item.id);
      if (event.method === "item/completed" && item.type === "agentMessage" && item.phase === "commentary" && id
        && (!event.historical || (typeof item.completedAtMs === "number" && Number.isSafeInteger(item.completedAtMs)))) {
        if (progressBoundary === "settled" && typeof item.text !== "string") continue;
        const canSettleDisplayed = progressBoundary === "settled" ? !current.historical : !event.historical && !progressVisibilityClosed;
        if (canSettleDisplayed && typeof item.text === "string" && progress?.source === "commentary"
          && id === messageId && !definitiveCompletions.has(id)) {
          progress = item.text ? { text: item.text, planIndex: activeIndex(plan), source: "commentary", at: event.at } : null;
        }
        completedMessages.add(id);
        definitiveCompletions.add(id);
      }
      continue;
    }
    if (event.method === "www/developmentStage" && data.source === "role_declaration" && !event.historical && !current.historical) {
      if (stageConnectionState === "resume_unavailable" || stageConnectionState === "other_workspace" || stageConnectionState === "closed") continue;
      const { threadId: _thread, turnId: _turn, source: _source, ...input } = data;
      const declaration = parseWwwDevelopmentStage(input);
      if (!declaration) continue;
      const key = JSON.stringify([declaration.workId, declaration.phase, declaration.attemptId]);
      const prior = stageAttempts.get(key);
      if (prior && latestStageAttempts.get(declaration.workId) !== key) continue;
      if (prior && !["selected", "running"].includes(prior)) continue;
      if (prior === "running" && declaration.status === "selected") continue;
      stageAttempts.set(key, declaration.status);
      latestStageAttempts.set(declaration.workId, key);
      declarations.set(`www-${declaration.phase}`, declaration);
      stageWorks.add(declaration.workId);
      latestStage = declaration;
      if (stageConnectionState === "unknown") stageConnection = `단계 관측 연결 설정 미확인${missingConfiguration} · 현재 턴의 역할 선언 수신 · 하네스 실행 미연결`;
      if (stageConnectionState === "resume_unconfirmed") stageConnection = "복원 대화에서 현재 턴의 역할 선언 수신 · 하네스 실행 미연결";
      continue;
    }
    if ((event.method === "www/planLinked" || event.method === "www/planAmbiguous") && data.source === "work_document" && !event.historical && !current.historical) {
      if (stageConnectionState !== "resume_unavailable" && stageConnectionState !== "other_workspace" && stageConnectionState !== "closed") {
        if (event.method === "www/planAmbiguous") {
          if (data.reason === "steer_uncertain") planSteerUncertain = true;
          else planAmbiguous = true;
        } else {
          const linked = parseWwwPlanSnapshot(data, event.at);
          if (linked) {
            if (planDocument && planDocument.workId !== linked.workId) planAmbiguous = true;
            planDocument = linked;
          }
        }
      }
      continue;
    }
    if (event.method === "www/harnessObserved" && data.source === "workflow_receipt" && !event.historical && !current.historical) {
      if (stageConnectionState === "resume_unavailable" || stageConnectionState === "other_workspace" || stageConnectionState === "closed") continue;
      const attempt = parseWwwHarnessAttempt({ workId: data.workId, phase: data.phase, attemptId: data.attemptId });
      if (!attempt || (data.outcome !== "passed" && data.outcome !== "failed") || typeof data.completedAt !== "string"
        || !Number.isFinite(Date.parse(data.completedAt))) continue;
      const key = JSON.stringify([attempt.workId, attempt.phase, attempt.attemptId]);
      if (stageAttempts.has(key) && latestStageAttempts.get(attempt.workId) === key && !harnessReceipts.has(key)) {
        harnessReceipts.set(key, { outcome: data.outcome, completedAt: data.completedAt });
      }
      continue;
    }
    if ((event.method === "www/planLinked" || event.method === "www/planAmbiguous") && data.source === "work_document" && !event.historical && !current.historical) {
      if (stageConnectionState !== "resume_unavailable" && stageConnectionState !== "other_workspace" && stageConnectionState !== "closed") {
        if (event.method === "www/planAmbiguous") {
          if (data.reason === "steer_uncertain") planSteerUncertain = true;
          else planAmbiguous = true;
        } else {
          const linked = parseWwwPlanSnapshot(data, event.at);
          if (linked) {
            if (planDocument && planDocument.workId !== linked.workId) planAmbiguous = true;
            planDocument = linked;
          }
        }
      }
      continue;
    }
    if (event.method === "www/harnessObserved" && data.source === "workflow_receipt" && !event.historical && !current.historical) {
      if (stageConnectionState === "resume_unavailable" || stageConnectionState === "other_workspace" || stageConnectionState === "closed") continue;
      const attempt = parseWwwHarnessAttempt({ workId: data.workId, phase: data.phase, attemptId: data.attemptId });
      if (!attempt || (data.outcome !== "passed" && data.outcome !== "failed") || typeof data.completedAt !== "string"
        || !Number.isFinite(Date.parse(data.completedAt))) continue;
      const key = JSON.stringify([attempt.workId, attempt.phase, attempt.attemptId]);
      if (stageAttempts.has(key) && latestStageAttempts.get(attempt.workId) === key && !harnessReceipts.has(key)) {
        harnessReceipts.set(key, { outcome: data.outcome, completedAt: data.completedAt });
      }
      continue;
    }
    if (event.method === "www/todoPublished" && !event.historical && !current.historical) {
      if (Array.isArray(data.items)) {
        const items = publishedTodoRows(data.items);
        if (items.length > 0 && items.length === data.items.length) {
          publishedTodo = items;
          todoPublishedAt = event.at;
        }
      }
      continue;
    }
    if (event.method === "turn/plan/updated") {
      nativePlanAt = event.at;
      nativePlanSeq = event.seq;
      planState = !Array.isArray(data.plan) ? "invalid" : data.plan.length ? "provided" : "empty";
      plan = Array.isArray(data.plan) ? planRows(data.plan) : [];
      if (Array.isArray(data.plan) && plan.length !== data.plan.length) planState = "invalid";
      // 일부 유효 행도 손상된 계획의 활성 항목으로 사용하지 않는다.
      if (planState === "invalid") plan = [];
      const index = activeIndex(plan);
      const key = index === null ? "" : `${index}:${plan[index]?.step}`;
      if (key !== progressKey) { progress = null; messageId = ""; progressEpoch++; }
      progressKey = key;
      const explanation = text(data.explanation);
      if (explanation) { progress = { text: explanation, planIndex: index, source: "plan-explanation", at: event.at }; messageId = ""; progressEpoch++; }
      continue;
    }
    const index = activeIndex(plan);
    const commentaryId = event.method === "item/agentMessage/delta" && data.phase === "commentary" ? text(data.itemId)
      : (event.method === "item/started" || event.method === "item/completed") && item.type === "agentMessage" && item.phase === "commentary" ? text(item.id) : "";
    if (commentaryId && completedMessages.has(commentaryId) && (event.method !== "item/completed" || messageId !== commentaryId)) continue;
    if (commentaryId && messageBodies.has(commentaryId) && event.method === "item/started") continue;
    if (commentaryId && event.method === "item/completed") {
      completedMessages.add(commentaryId);
      if (!event.historical || (typeof item.completedAtMs === "number" && Number.isSafeInteger(item.completedAtMs))) definitiveCompletions.add(commentaryId);
    }
    const contextKey = `${progressEpoch}:${progressKey || "unlinked"}`;
    if (commentaryId && !messageKeys.has(commentaryId)) {
      messageKeys.set(commentaryId, contextKey);
      latestMessageId = commentaryId;
    }
    const updatesDisplayedCommentary = event.method !== "item/started" && messageId === commentaryId && progress?.source === "commentary";
    if (commentaryId && latestMessageId !== commentaryId && !updatesDisplayedCommentary) continue;
    if (event.method === "item/agentMessage/delta" && data.phase === "commentary" && text(data.delta) && text(data.itemId)) {
      const id = text(data.itemId);
      if (messageKeys.get(id) !== contextKey) continue;
      const prior = messageId === id && progress?.source === "commentary" ? progress.text : "";
      progress = { text: prior + text(data.delta), planIndex: index, source: "commentary", at: event.at };
      messageId = id;
      messageBodies.add(id);
    } else if ((event.method === "item/started" || event.method === "item/completed") && item.type === "agentMessage" && item.phase === "commentary" && typeof item.text === "string") {
      const id = text(item.id);
      if (!id || messageKeys.get(id) !== contextKey) continue;
      if (item.text) {
        progress = { text: item.text, planIndex: index, source: "commentary", at: event.at };
        messageId = id;
        messageBodies.add(id);
      } else if (event.method === "item/completed" && messageId === id && progress?.source === "commentary") {
        progress = null;
        messageId = id;
      }
    }
  }
  if (planDocument && (stageWorks.size > 1 || (stageWorks.size === 1 && !stageWorks.has(planDocument.workId)))) planAmbiguous = true;
  const connectedPlan = planAmbiguous || planSteerUncertain ? null : planDocument;
  const documentPlan = planState === "unprovided" ? documentChecklist(connectedPlan) : [];
  const publishedDetail = publishedTodo.some(item => item.description || item.children?.length);
  // 공개 설명과 하위 항목은 문서 연결의 모호성과 독립된 현재 턴 공개 상태다.
  const planFromTodo = publishedDetail || (!planAmbiguous && !planSteerUncertain && publishedTodo.length > 0
    && planState === "unprovided" && !connectedPlan);
  const finalPlan = planFromTodo ? publishedTodo : plan.length ? plan : documentPlan;
  const effectivePlanState = planFromTodo ? "provided" : planState;
  const activePlanIndex = activeIndex(finalPlan);
  // 계획 변경 이후 수신한 공개 요약만 해당 단계에서 관측한 것으로 표시한다.
  if (!planFromTodo && judgment && summary?.summaryFirstSeq !== undefined && nativePlanSeq !== null && summary.summaryFirstSeq > nativePlanSeq) {
    judgment.planIndex = activeIndex(plan);
  }
  const receiptFor = (stage: WwwDevelopmentStage) => {
    const key = JSON.stringify([stage.workId, stage.phase, stage.attemptId]);
    return harnessReceipts.get(key);
  };
  if (latestStage) {
    selectedSkillId = live && stageWorks.size === 1 && ["selected", "running"].includes(latestStage.status) ? `www-${latestStage.phase}` : null;
    const receipt = receiptFor(latestStage);
    selectionBasis = stageWorks.size > 1 ? "복수 작업의 역할 선언 · 현재 단계 모호"
      : receipt ? "역할의 단계 선언 · 하네스 실행 확인" : "역할의 단계 선언 · 하네스 실행 미연결";
    if (receipt && (stageConnectionState === "available" || stageConnectionState === "unknown" || stageConnectionState === "resume_unconfirmed")) {
      stageConnection = "같은 턴의 공식 하네스 영수증 확인 · 업무 수용 미확인";
    }
  }
  const skills = WWW_AGENT_SKILLS.map((skill) => {
    const observations = current?.entries.filter((entry) => entry.wwwArtifact?.id === skill.id && (entry.source === "file_read" || entry.source === "command_reference")) ?? [];
    const declaration = declarations.get(skill.id) ?? null;
    const read = !current?.historical && observations.some(entry => entry.source === "file_read" && entry.status === "completed" && !entry.historical);
    const reading = observations.some((entry) => entry.source === "file_read") ? "구조화된 문서 읽기 관측 · 적용 미확인" : observations.length ? "명령의 문서 참조 · 읽기·적용 미확인" : null;
    const receipt = declaration ? receiptFor(declaration) : undefined;
    const execution = receipt ? `하네스 실행 확인 · ${receipt.outcome === "passed" ? "성공" : "실패"} · ${receipt.completedAt}` : "하네스 실행 미연결";
    const declared = declaration ? `역할의 단계 선언 · ${declaration.workId} · 시도 ${declaration.attemptId} · ${execution} · 업무 수용 미확인` : null;
    const basis = declared ? [declared, reading].filter(Boolean).join(" · ") : skill.id === selectedSkillId ? selectionBasis : reading;
    return { ...skill, observed: observations.length > 0, read, selected: skill.id === selectedSkillId, basis, declaration };
  });
  const subagentResultIssue = summarizeSubagentIssues([...currentAgentIds].flatMap(id => {
    const agent = agents.get(id);
    return agent ? [agent.status] : [];
  }));
  const turnResultIssues = new Map<string, TurnResultIssues>();
  for (const id of new Set([...agentStatusesByTurn.keys(), ...mcpCompletionsByTurn.keys()])) {
    turnResultIssues.set(id, {
      subagentIssue: id === current?.turnId ? subagentResultIssue : summarizeSubagentIssues(agentStatusesByTurn.get(id)?.values() ?? []),
      mcpToolFailures: countFailedMcpCalls(mcpCompletionsByTurn.get(id) ?? []),
    });
  }
  const displayedProgress = planFromTodo && progress && progress.planIndex !== null ? { ...progress, planIndex: null } : progress;
  return { threadId, current, selectedSkillId, selectionBasis, stageConnection, skills, subagents: [...agents.values()], currentSubagentIds, subagentResultIssue, turnResultIssues, plan: finalPlan, planFromDocument: !planFromTodo && documentPlan.length > 0, planFromTodo, activePlanIndex, planState: effectivePlanState, nativePlanAt, todoPublishedAt, planDocument: connectedPlan, planAmbiguous, planSteerUncertain, historyTruncated: native.historyTruncated, progress: displayedProgress, judgment };
}
