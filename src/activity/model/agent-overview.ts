/**
 * @moduleApi
 * @architecture arch.chat.activity.projection
 * @implements RESP-CHAT-ACTIVITY-PROJECTION
 */
import { projectNativeActivity, type ActivityTurn, type PlanStep } from "./native-activity";
import { eventsBySequence, mergeRetainedEvents, type AppEvent } from "../../contracts/model/events";
import type { WwwDevelopmentStage, WwwPlanSnapshot } from "./www-activity";
import { completedCommentary, createTurnFilter, record, text } from "./overview/event";
import { activeIndex, displayPlan, nativePlan, publishedTodoRows, type AgentPlanStep } from "./overview/plans";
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
  currentTurnStartMissing: boolean;
  progress: { text: string; planIndex: number | null; source: "commentary" | "plan-explanation"; at: string } | null;
  judgment: { id: string; source: "reasoningSummary" | "answer"; text: string; streaming: boolean; truncated: boolean; planIndex: number | null } | null;
}

function publicJudgment(chatBlocks: readonly PublicChatBlock[], current: ActivityTurn | null, threadId: string | null) {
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
  return { judgment, firstSeq: summary?.summaryFirstSeq };
}

function createProgress() {
  let progress: AgentOverviewProjection["progress"] = null;
  let progressKey = "";
  let progressEpoch = 0;
  let messageId = "";
  let latestMessageId = "";
  let progressBoundary: "open" | "suspended" | "settled" = "open";
  let started = false;
  const definitiveCompletions = new Set<string>();
  const messageKeys = new Map<string, string>();
  const completedMessages = new Set<string>();
  const messageBodies = new Set<string>();

  function close() {
    if (!started) return;
    progressBoundary = "settled";
  }

  function settle(event: AppEvent, item: Record<string, unknown>, historical: boolean, index: number | null) {
    const id = text(item.id);
    if (!id || !completedCommentary(event, item)) return;
    if (progressBoundary === "settled" && typeof item.text !== "string") return;
    const canSettle = progressBoundary === "settled" ? !historical : !event.historical;
    if (canSettle && typeof item.text === "string" && progress?.source === "commentary"
      && id === messageId && !definitiveCompletions.has(id)) {
      progress = item.text ? { text: item.text, planIndex: index, source: "commentary", at: event.at } : null;
    }
    completedMessages.add(id);
    definitiveCompletions.add(id);
  }

  function accepts(event: AppEvent, data: Record<string, unknown>, historical: boolean, index: number | null) {
    started = true;
    if (event.method === "turn/completed") {
      if (!event.historical || record(data.turn).status !== "unknown") progressBoundary = "settled";
      else if (progressBoundary === "open") progressBoundary = "suspended";
      return false;
    }
    if (event.method === "turn/started") {
      if (!event.historical && progressBoundary === "suspended") {
        progressBoundary = "open";
        for (const id of completedMessages) if (!definitiveCompletions.has(id)) completedMessages.delete(id);
      }
      return false;
    }
    if (progressBoundary === "open") return true;
    settle(event, record(data.item), historical, index);
    return false;
  }

  function updatePlan(event: AppEvent, plan: PlanStep[], index: number | null, explanation: string) {
    const key = index === null ? "" : `${index}:${plan[index]?.step}`;
    if (key !== progressKey || explanation) {
      progressKey = key;
      progressEpoch++;
      messageId = "";
      progress = explanation ? { text: explanation, planIndex: index, source: "plan-explanation", at: event.at } : null;
    }
  }

  function observe(event: AppEvent, data: Record<string, unknown>, index: number | null) {
    const item = record(data.item);
    const delta = event.method === "item/agentMessage/delta" && data.phase === "commentary";
    const message = (event.method === "item/started" || event.method === "item/completed")
      && item.type === "agentMessage" && item.phase === "commentary";
    const id = delta ? text(data.itemId) : message ? text(item.id) : "";
    if (!id) return;
    if (completedMessages.has(id) && (event.method !== "item/completed" || messageId !== id)) return;
    if (messageBodies.has(id) && event.method === "item/started") return;
    if (event.method === "item/completed") {
      completedMessages.add(id);
      if (completedCommentary(event, item)) definitiveCompletions.add(id);
    }
    const contextKey = `${progressEpoch}:${progressKey || "unlinked"}`;
    if (!messageKeys.has(id)) {
      messageKeys.set(id, contextKey);
      latestMessageId = id;
    }
    const displayed = messageId === id && progress?.source === "commentary";
    if (latestMessageId !== id && (event.method === "item/started" || !displayed)) return;
    if (messageKeys.get(id) !== contextKey) return;
    const body = delta ? text(data.delta) : item.text;
    if (typeof body !== "string") return;
    if (!body) {
      if (event.method === "item/completed" && displayed) progress = null;
      return;
    }
    const prior = delta && displayed ? progress?.text ?? "" : "";
    progress = { text: prior + body, planIndex: index, source: "commentary", at: event.at };
    messageId = id;
    messageBodies.add(id);
  }

  return { close, accepts, updatePlan, observe, snapshot: () => progress };
}

/** 공개 이벤트의 근거만 사용해 WWW 개요를 만든다. */
export function projectAgentOverview(events: readonly AppEvent[], threadId: string | null, workspacePath?: string, retainedEvents: readonly AppEvent[] = [], chatBlocks: readonly PublicChatBlock[] = []): AgentOverviewProjection {
  const ordered = eventsBySequence(events);
  const timeline = mergeRetainedEvents(ordered, retainedEvents);
  const { foreignTransport, notification } = createTurnFilter(timeline, threadId);
  // WWW 관측 사건은 Native 턴을 만들거나 현재 요청을 바꾸지 않는다.
  const nativeEvents = (rows: readonly AppEvent[]) => rows.filter(event => !foreignTransport.has(event.seq) && !event.method.startsWith("www/"));
  const native = projectNativeActivity(nativeEvents(events), threadId, workspacePath, nativeEvents(retainedEvents));
  const current = threadId ? native.turns.at(-1) ?? null : null;
  const stages = createStageTracker(current, native.historyTruncated);
  const subagents = createSubagentTracker(threadId, current?.turnId ?? null);
  let publishedTodo: AgentPlanStep[] = [];
  let todoPublishedAt: string | null = null;
  let planState: AgentOverviewProjection["planState"] = "unprovided";
  let nativePlanAt: string | null = null;
  let nativePlanSeq: number | null = null;
  let currentTurnStartMissing = current !== null && native.historyTruncated;
  let plan: PlanStep[] = [];
  const progress = createProgress();
  let planIndex: number | null = null;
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
        progress.close();
      }
      continue;
    }
    const context = notification(event);
    if (!context) continue;
    const { data, turnId: eventTurnId } = context;
    if (event.method === "thread/configured") stages.configure(data);
    subagents.observe(event, eventTurnId, data);
    if (event.method === "www/subagentTurnOutcome" || event.method === "www/subagentObserved") continue;
    if (!current?.turnId || eventTurnId !== current.turnId) continue;
    // 복원·별도 보관한 시작 사건만으로 현재 턴 전체가 남았다고 판단하지 않는다.
    if (currentTurnStartMissing && event.method === "turn/started" && !event.historical && events.includes(event)) {
      currentTurnStartMissing = false;
    }
    if (!progress.accepts(event, data, current.historical, planIndex)) continue;
    updateProgress(event, data, current.historical);
  }

  function updateProgress(event: AppEvent, data: Record<string, unknown>, historical: boolean) {
    if (event.method === "www/developmentStage" || event.method === "www/planLinked"
      || event.method === "www/planAmbiguous" || event.method === "www/harnessObserved") {
      stages.observe(event, data);
      return;
    }
    if (event.method === "www/todoPublished" && !event.historical && !historical) {
      if (Array.isArray(data.items)) {
        const items = publishedTodoRows(data.items);
        if (items.length > 0) {
          publishedTodo = items;
          todoPublishedAt = event.at;
        }
      }
      return;
    }
    if (event.method === "turn/plan/updated") {
      nativePlanAt = event.at;
      nativePlanSeq = event.seq;
      const parsed = nativePlan(data.plan);
      planState = parsed.state;
      plan = parsed.rows;
      planIndex = activeIndex(plan);
      progress.updatePlan(event, plan, planIndex, text(data.explanation));
      return;
    }
    progress.observe(event, data, planIndex);
  }
  const stage = stages.snapshot();
  const display = displayPlan(planState, plan, publishedTodo, stage);
  const { judgment, firstSeq } = publicJudgment(chatBlocks, current, threadId);
  // 계획 변경 이후 수신한 공개 요약만 해당 단계에서 관측한 것으로 표시한다.
  if (!display.planFromTodo && judgment && firstSeq !== undefined && nativePlanSeq !== null && firstSeq > nativePlanSeq) {
    judgment.planIndex = planIndex;
  }
  const latest = progress.snapshot();
  return {
    threadId, current, ...stage, ...subagents.snapshot(), ...display,
    nativePlanAt, todoPublishedAt, historyTruncated: native.historyTruncated, currentTurnStartMissing,
    progress: display.planFromTodo && latest && latest.planIndex !== null ? { ...latest, planIndex: null } : latest,
    judgment,
  };
}
