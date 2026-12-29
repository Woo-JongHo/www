/**
 * 대화 표시와 전송에 같은 세션 경계를 적용하고 다른 연결의 승인·턴을 제외한다.
 * @architecture arch.chat.workspace
 * @implements RESP-CHAT-WORKSPACE
 */
import { useMemo, type RefObject } from "react";
import { projectAgentOverview } from "../../activity/model/agent-overview";
import { liveChatInput } from "../../chat/model/chat-state";
import { project } from "../../chat/model/projection";
import type { NativeSessionSummary, ScopedAppEvent } from "../../shared";
import { conversationStatus, visibleTurnSummary } from "./conversation-stream";
import type { useSelection } from "./use-selection";

type Selection = Pick<ReturnType<typeof useSelection>, "workspace" | "threadId" | "switching" | "liveConnection" | "matchesSelection" | "transition">;

export function useConversationProjection(
  session       : NativeSessionSummary,
  latestSession : RefObject<NativeSessionSummary>,
  selection     : Selection,
  events        : readonly ScopedAppEvent[],
  sending       : boolean,
) {
  const { workspace, threadId, liveConnection, matchesSelection } = selection;
  const { selectionRef, threadRef } = selection.transition;
  const sameThread = matchesSelection(session.workspace, workspace) && session.threadId === threadId;
  const sameSession = sameThread && session.connectionGeneration >= liveConnection.current;
  const retainedApprovals  = sameSession ? session.pendingApprovalEvents : undefined ;
  const retainedTurnEvents = sameSession ? session.latestTurnEvents : undefined      ;
  const projection = useMemo(() => project(events, [...(retainedApprovals ?? []), ...(retainedTurnEvents ?? [])]),
    [events, retainedApprovals, retainedTurnEvents]);
  const agentOverview = useMemo(() => projectAgentOverview(events, threadId, workspace?.path, retainedTurnEvents, projection.blocks),
    [events, threadId, workspace?.path, retainedTurnEvents, projection.blocks]);
  const chatInput  = liveChatInput(session, workspace, threadId, liveConnection.current, projection);
  const visibleTurnId = chatInput.turnId ?? projection.turnId;

  const turn = useMemo(() => visibleTurnSummary(events, projection.blocks, visibleTurnId),
    [events, projection.blocks, visibleTurnId]);
  const status = conversationStatus({ ...chatInput, sending, switching: selection.switching },
    sameThread ? session.compaction : null, turn.approvalCount);

  function currentSendInput() {
    const latest = latestSession.current;
    return {
      input: liveChatInput(latest, selectionRef.current, threadRef.current, liveConnection.current, projection),
      compacting: latest.compaction.state === "pending" || latest.compaction.state === "running",
    };
  }

  return { projection, agentOverview, chatInput, visibleTurnId, turn, status, sameSession, currentSendInput };
}
