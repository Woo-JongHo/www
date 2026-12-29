/**
 * 한 번에 받은 기록과 실시간 사건을 같은 선택으로 거른 뒤 대화와 활동 표시를 함께 갱신한다.
 * @architecture arch.chat.workspace
 * @implements RESP-CHAT-WORKSPACE
 */
import { createActivitySidebarState, updateActivitySidebarSnapshot } from "../../activity/model/activity-sidebar";
import { isSubagentStateEvent, reduceConversationEvents, type ConversationEventState } from "../../chat/model/chat-state";
import { isTranscriptUpdate } from "../../chat/model/projection";
import type { ScopedAppEvent, SelectionRef } from "../../shared";

interface ConversationStream extends ConversationEventState {
  activity: ReturnType<typeof createActivitySidebarState>;
}

export function initialConversationStream(): ConversationStream {
  return { events: [], reconnect: null, activity: createActivitySidebarState() };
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
  const next: ConversationStream = {
    events: batch.events,
    reconnect: batch.reconnect,
    activity: updateActivitySidebarSnapshot(activity, batch),
  };
  const newContent = !following && batch.live.some(event =>
    (isTranscriptUpdate(event) || (!event.historical && isSubagentStateEvent(event))) && !previous.events.some(known =>
      known.seq === event.seq && known.connectionGeneration === event.connectionGeneration
      && known.selectionEpoch === event.selectionEpoch && known.processEpoch === event.processEpoch));
  const generation = batch.events.reduce((max, event) => Math.max(max, event.connectionGeneration),
    batch.reconnect?.connectionGeneration ?? 0);
  return { next, newContent, generation };
}
