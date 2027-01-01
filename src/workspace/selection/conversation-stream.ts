/**
 * 한 번에 받은 기록과 실시간 사건을 같은 선택으로 거른 뒤 대화와 활동 표시를 함께 갱신한다.
 * @architecture arch.chat.workspace
 * @implements RESP-CHAT-WORKSPACE
 */
import { createActivitySidebarState, updateActivitySidebarSnapshot } from "../../activity/model/activity-sidebar";
import { currentTurnEvents, isSubagentStateEvent, reduceConversationEvents, type ConversationEventState } from "../../chat/model/chat-state";
import { chatStatus, isVerificationCommand, type ChatStatusInput } from "../../chat/model/chat-status";
import { executionResultCounts, isProcessBlock, type Block } from "../../chat/model/projection/blocks";
import { isTranscriptUpdate } from "../../chat/model/projection/public-messages";
import type { AppEvent, ScopedAppEvent, TurnState, NativeCompaction, SelectionRef } from "../../shared";

interface ConversationStream extends ConversationEventState {
  activity: ReturnType<typeof createActivitySidebarState>;
}

export function initialConversationStream(): ConversationStream {
  return { events: [], reconnect: null, activity: createActivitySidebarState() };
}

export function workMessageSources(blocks: readonly Block[], threadId: string | null) {
  const sources: { id: string; label: string }[] = [];
  if (!threadId) return sources;
  for (let index = blocks.length - 1; index >= 0; index--) {
    const block = blocks[index];
    if (!block || block.threadId !== threadId || (block.kind !== "user" && block.kind !== "answer")) continue;
    if (block.kind === "user" ? block.state !== "accepted" : block.streaming) continue;
    let id = block.id;
    if (block.kind === "user") {
      // 추가 지시는 첫 질문과 턴을 공유한다.
      if (block.nativeItemId && block.turnId) id = `history:${threadId}:${block.turnId}:${block.nativeItemId}`;
      else if (!block.clientUserMessageId && block.turnId) id = block.turnId;
    }
    const preview = block.text.trim().slice(0, 80).replace(/\s+/g, " ");
    if (preview) sources.push({ id, label: (block.kind === "user" ? "질문 · " : "답변 · ") + preview });
  }
  return sources;
}

export function workSourceTarget(blocks: readonly Block[], threadId: string | null, source: string) {
  if (!threadId || !source) return null;
  const current = blocks.filter(block => block.threadId === threadId);
  const matches = current.filter(block => {
    if (block.id === source) return true;
    if (!block.turnId) return false;
    if (block.kind === "answer") return block.id === `${threadId}:${block.turnId}:${source}`;
    return block.kind === "user" && !!block.nativeItemId && (block.nativeItemId === source
      || source === `history:${threadId}:${block.turnId}:${block.nativeItemId}`);
  });
  if (matches.length) return matches.length === 1 ? matches[0]!.id : null;
  return current.find(block => block.turnId === source)?.id ?? null;
}

interface Arrival {
  selection: SelectionRef;
  threadId: string | null;
  snapshot: readonly ScopedAppEvent[];
  live: readonly ScopedAppEvent[];
  reset: boolean;
  resetActivity: boolean;
  following: boolean;
}

export function advanceConversationStream(current: ConversationStream, arrival: Arrival) {
  const { selection, threadId, snapshot, live, reset, resetActivity, following } = arrival;
  const previous = reset ? { events: [], reconnect: null } : current;
  const batch = reduceConversationEvents(previous, snapshot, live, selection, threadId);
  const activity = resetActivity || batch.replaced ? createActivitySidebarState() : current.activity;
  if (batch.events === current.events && batch.reconnect === current.reconnect && activity === current.activity) {
    return { next: current, newContent: false, generation: batch.generation };
  }
  const next: ConversationStream = {
    events: batch.events,
    reconnect: batch.reconnect,
    activity: updateActivitySidebarSnapshot(activity, batch),
  };
  const newContent = !following && batch.hasNewLive(event => isTranscriptUpdate(event) || isSubagentStateEvent(event));
  return { next, newContent, generation: batch.generation };
}

const turnLabels: Record<TurnState, string> = {
  idle        : "요청 전",
  starting    : "요청 접수 확인 중",
  running     : "실행 중",
  completed   : "실행 종료",
  interrupted : "중단 확인",
  failed      : "실행 실패",
  unknown     : "실행 결과 미확인",
};

const compactionLabels = {
  idle      : "",
  pending   : "대화 압축 접수 대기",
  running   : "대화 압축 중",
  completed : "대화 압축 완료",
};

export function conversationStatus(input: ChatStatusInput, compaction: NativeCompaction | null, approvalCount: number) {
  const compacting = compaction?.state === "pending" || compaction?.state === "running";
  const compactionNotice = !compaction ? "" : "message" in compaction ? compaction.message : compactionLabels[compaction.state];
  const composerStatus = chatStatus(input);
  const topStatus = compacting && composerStatus.tone === "idle" ? { label: "대화 압축 중", tone: "waiting" } : composerStatus;
  const statusText = input.approvals || approvalCount ? "사용자 결정 대기" : turnLabels[input.turn];
  return { compacting, compactionNotice, composerStatus, topStatus, statusText };
}

/** 대화·모니터·입력창이 같은 턴의 답변과 승인, 실시간 활동 시각을 함께 사용한다. */
export function visibleTurnSummary(events: readonly AppEvent[], blocks: readonly Block[], turnId: string | null) {
  const activeBlocks: Block[] = [];
  let finalAnswer: Extract<Block, { kind: "answer" }> | undefined;
  let approvalCount = 0;
  let hasProcess = false;
  for (const block of blocks) {
    if (block.turnId !== turnId && (block.kind !== "user" || block.state === "accepted")) continue;
    activeBlocks.push(block);
    if (block.kind === "answer" && turnId !== null && !block.streaming && block.text.trim()) finalAnswer = block;
    if (block.kind === "approval" && block.open) approvalCount++;
    if (isProcessBlock(block)) hasProcess = true;
  }
  const showAnswerJump = !!finalAnswer && hasProcess;

  let startedAt      : number | null = null;
  let lastActivityAt : number | null = null;
  for (const event of currentTurnEvents(events, turnId)) {
    if (event.historical) continue;
    const at = Date.parse(event.at);
    if (!Number.isFinite(at)) continue;
    if (event.method === "turn/started") startedAt ??= at;
    lastActivityAt = at;
  }
  // 턴 요약의 수명은 해당 사건 묶음과 같다. 개요를 열기 전에는 추가 집계를 하지 않는다.
  let overview: ReturnType<typeof summarizeOverview> | undefined;
  return {
    activeBlocks, finalAnswer, showAnswerJump, approvalCount, startedAt, lastActivityAt,
    readOverview: () => overview ??= summarizeOverview(activeBlocks),
  };
}

function summarizeOverview(blocks: readonly Block[]) {
  const explanations: string[] = [];
  const checks = { total: 0, passed: 0, failed: 0, unknown: 0 };
  for (const block of blocks) {
    if (block.kind === "explanation") explanations.push(block.text);
    if (block.kind !== "command" || !isVerificationCommand(block.command)) continue;
    checks.total++;
    if (block.status === "completed") checks.passed++;
    if (block.status === "failed") checks.failed++;
    if (block.status === "unknown" || block.running) checks.unknown++;
  }
  return { results: executionResultCounts(blocks), explanations, checks };
}
