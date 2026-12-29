/**
 * @moduleApi
 * @architecture arch.chat.activity.projection
 * @implements RESP-CHAT-ACTIVITY-PROJECTION
 */
import { projectNativeActivity, type ActivityTurn, type PlanStep } from "./native-activity";
import { mergeRetainedEvents, type AppEvent } from "../../shared";
import type { WwwDevelopmentStage, WwwPlanSnapshot } from "./www-activity";
import { connectionParts, record, text, turnScope } from "./overview/event";
import { activeIndex, documentChecklist, planRows, publishedTodoRows, type AgentPlanStep } from "./overview/plans";
import { createStageTracker, type SkillId } from "./overview/stages";
import { createSubagentTracker, type Subagent, type TurnResultIssues } from "./overview/subagents";

export { WWW_AGENT_SKILLS } from "./overview/stages";
export type { AgentPlanStep } from "./overview/plans";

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

/** 공개 이벤트의 근거만 사용해 WWW 개요를 만든다. */
export function projectAgentOverview(events: readonly AppEvent[], threadId: string | null, workspacePath?: string, retainedEvents: readonly AppEvent[] = [], chatBlocks: readonly PublicChatBlock[] = []): AgentOverviewProjection {
  const operationScope = turnScope(threadId);
  const ordered = [...events].sort((a, b) => a.seq - b.seq);
  const timeline = mergeRetainedEvents(ordered, retainedEvents);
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
  const stages = createStageTracker(current, native.historyTruncated);
  const subagents = createSubagentTracker(threadId, current?.turnId ?? null);
  let publishedTodo: AgentPlanStep[] = [];
  let todoPublishedAt: string | null = null;
  let planState: AgentOverviewProjection["planState"] = "unprovided";
  let nativePlanAt: string | null = null;
  let nativePlanSeq: number | null = null;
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
      if (!event.historical) subagents.connect();
      continue;
    }
    if (event.method === "transport/closed") {
      if (!event.historical) {
        subagents.close();
        stages.close();
        if (progressScope !== null) { progressBoundary = "settled"; progressVisibilityClosed = true; }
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
    if (event.method === "thread/configured") stages.configure(data);
    subagents.observe(event, eventTurnId, data);
    if (event.method === "www/subagentTurnOutcome" || event.method === "www/subagentObserved") continue;
    const item = record(data.item);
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
    if (event.method === "www/developmentStage" || event.method === "www/planLinked"
      || event.method === "www/planAmbiguous" || event.method === "www/harnessObserved") {
      stages.observe(event, data);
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
  const stage = stages.snapshot();
  const { planDocument: connectedPlan, planAmbiguous, planSteerUncertain } = stage;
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
  const displayedProgress = planFromTodo && progress && progress.planIndex !== null ? { ...progress, planIndex: null } : progress;
  return {
    threadId, current, ...stage, ...subagents.snapshot(),
    plan: finalPlan, planFromDocument: !planFromTodo && documentPlan.length > 0, planFromTodo, activePlanIndex,
    planState: effectivePlanState, nativePlanAt, todoPublishedAt, historyTruncated: native.historyTruncated,
    progress: displayedProgress, judgment,
  };
}
