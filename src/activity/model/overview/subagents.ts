/**
 * @architecture arch.chat.activity.projection
 * @implements RESP-CHAT-ACTIVITY-PROJECTION
 */
import { countFailedMcpCalls } from "../resources/native-event";
import type { AppEvent } from "../../../contracts/model/events";
import { record, text, turnScope } from "./event";

type AgentStatus = "pending" | "running" | "completed" | "failed" | "interrupted" | "unknown";
type AgentBoundary = "open" | "uncertain" | "settled";
export interface TurnResultIssues {
  subagentIssue: string | null;
  mcpToolFailures: number;
}
export interface Subagent {
  id: string;
  parentId: string | null;
  path: string | null;
  status: AgentStatus;
  message: string | null;
  model: string | null;
  historical: boolean;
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

/** 호출, 독립 활동, 후속 작업의 상태를 소유한다. 종료된 연결은 성공 근거가 아니다. */
export function createSubagentTracker(threadId: string | null, currentTurnId: string | null) {
  const operationScope = turnScope(threadId);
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
    if (turnId === currentTurnId) currentAgentIds.add(agent.id);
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

  function close() {
    transportClosed = true;
    for (const agent of agents.values()) if (boundaries.get(agent.id) !== "settled") {
      agent.status = "unknown";
      agent.message = null;
      boundaries.set(agent.id, "uncertain");
      settleRecordedAgent(agent.id, agent.status);
    }
  }

  function observe(event: AppEvent, eventTurnId: string, data: Record<string, unknown>) {
    if (!threadId) return;
    const item = record(data.item);
    if (eventTurnId && event.method === "item/completed" && item.type === "mcpToolCall") {
      const completions = mcpCompletionsByTurn.get(eventTurnId) ?? [];
      completions.push(event);
      mcpCompletionsByTurn.set(eventTurnId, completions);
    }
    observeCall(event, eventTurnId, data, item);
    observeActivity(event, eventTurnId, data, item, threadId);
    observeOutcome(event, eventTurnId, data);
  }

  function observeCall(event: AppEvent, eventTurnId: string, data: Record<string, unknown>, item: Record<string, unknown>) {
    if (event.method !== "item/started" && event.method !== "item/completed") return;
    if (item.type !== "collabAgentToolCall" || text(item.senderThreadId) !== threadId) return;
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
    for (const id of new Set(receivers)) observeReceiver(id);

    function observeReceiver(id: string) {
      const existing = agents.get(id);
      if (!existing && !workOperation) return;
      const agent: Subagent = existing ?? { id, parentId: threadId, path: null, status: "unknown", message: null, model: null, historical: event.historical === true };
      const operationKey = JSON.stringify([scope, callId, id]);
      const currentOperation = currentOperations.get(id);
      // 대상이 늦게 확인된 호출도 최초 시작 순서로 귀속한다.
      if (workOperation && !event.historical && currentOperation
        && currentOperation.key !== operationKey && !operations.has(operationKey)
        && (startSeq === undefined || startSeq <= currentOperation.seq)) return;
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
      if (workOperation && currentOperations.get(id)?.key !== operationKey) return;
      if (!workOperation) {
        const operation = currentOperations.get(id)?.key ?? null;
        // wait 등의 관측 호출은 시작 시점의 작업만 정산할 수 있다.
        const observed = observationOperations.get(callKey)?.get(id);
        if (operation !== null && (event.method !== "item/completed" || observed !== operation)) return;
        if (observed !== undefined && observed !== operation) return;
      }
      settleReceiver(agent, operationKey, newOperation, !!existing);
    }

    function settleReceiver(agent: Subagent, operationKey: string, newOperation: boolean, existing: boolean) {
      const id = agent.id;
      const state = record(states[id]);
      const explicit = text(state.status);
      const reopening = newOperation && existing && boundaries.get(id) !== "open";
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
      if (eventTurnId && eventTurnId === currentTurnId) currentSubagentIds.add(id);
    }
  }

  function observeActivity(event: AppEvent, eventTurnId: string, data: Record<string, unknown>, item: Record<string, unknown>, threadId: string) {
    const nestedBirth = event.method === "www/subagentObserved" && item.kind === "started";
    const parentId = nestedBirth ? text(data.parentThreadId) : threadId;
    if (nestedBirth && (!text(data.parentTurnId) || !agents.has(parentId) || agentStarts.get(parentId)?.connection !== operationScope(event, null))) return;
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
        if (eventTurnId && eventTurnId === currentTurnId) currentSubagentIds.add(id);
      }
    }
  }

  function observeOutcome(event: AppEvent, eventTurnId: string, data: Record<string, unknown>) {
    if (event.method === "www/subagentTurnOutcome" && text(data.agentTurnId)) {
      const id = text(data.agentThreadId);
      const agent = agents.get(id);
      const start = agentStarts.get(id);
      if (!agent || !start || start.activityId !== data.activityId) return;
      const operation = currentOperations.get(id)?.key ?? null;
      if (data.followup === true && start.connection === operationScope(event, null)) {
        const status = data.status;
        if (status !== "running" && status !== "completed" && status !== "interrupted" && status !== "failed" && status !== "unknown") return;
        if (status === "running" && transportClosed) return;
        const attempt = JSON.stringify([id, operationScope(event, eventTurnId), data.agentTurnId]);
        const previous = agentFollowups.get(id);
        const isCurrent = previous?.attempt === attempt && previous.operation === operation;
        if (!isCurrent && observedFollowups.has(attempt)) return;
        if (event.historical ? !agent.historical : (status === "running" ? isCurrent : !isCurrent || status === "unknown")) return;
        const unbound = unboundFollowups.get(id);
        const sameSettledScope = operation !== null && completedFollowupScopes.get(operation) === operationScope(event, eventTurnId);
        // 호출 식별자가 없는 시작은 이미 완료된 호출이나 복수 후보에 귀속하지 않는다.
        if (!isCurrent && status === "running" && (sameSettledScope || (unbound?.size ?? 0) > 1)) {
          observedFollowups.add(attempt);
          return;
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
      return;
    }
  }

  function snapshot() {
    const subagentResultIssue = summarizeSubagentIssues([...currentAgentIds].flatMap(id => {
      const agent = agents.get(id);
      return agent ? [agent.status] : [];
    }));
    const turnResultIssues = new Map<string, TurnResultIssues>();
    for (const id of new Set([...agentStatusesByTurn.keys(), ...mcpCompletionsByTurn.keys()])) {
      turnResultIssues.set(id, {
        subagentIssue: id === currentTurnId ? subagentResultIssue : summarizeSubagentIssues(agentStatusesByTurn.get(id)?.values() ?? []),
        mcpToolFailures: countFailedMcpCalls(mcpCompletionsByTurn.get(id) ?? []),
      });
    }
    return { subagents: [...agents.values()], currentSubagentIds, subagentResultIssue, turnResultIssues };
  }

  return { observe, close, connect() { transportClosed = false; }, snapshot };
}
