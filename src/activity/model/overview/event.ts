/**
 * @architecture arch.chat.activity.projection
 * @implements RESP-CHAT-ACTIVITY-PROJECTION
 */
import type { AppEvent } from "../../../contracts/model/events";

export function record(value: unknown): Record<string, unknown> {
  return isRecord(value) ? value : {};
}
function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}
export function text(value: unknown): string {
  return typeof value === "string" ? value : "";
}

export function connectionParts(event: AppEvent) {
  const fields = record(event);
  return [fields.sessionId, fields.workspaceKey, fields.selectionEpoch, fields.processEpoch, fields.connectionGeneration];
}

export function turnScope(threadId: string | null) {
  return (event: AppEvent, turnId: unknown) => JSON.stringify([threadId, turnId, ...connectionParts(event)]);
}

function identity(data: Record<string, unknown>) {
  const turn = record(data.turn);
  return {
    turnId   : text(data.turnId) || text(turn.id),
    threadId : text(data.threadId) || text(turn.threadId) || text(record(data.thread).id),
  };
}

/** 턴 시작으로 연결 범위를 고정하되 대화 소유자는 사건 도착 순서로만 추론한다. */
export function createTurnFilter(timeline: readonly AppEvent[], threadId: string | null) {
  const scope = turnScope(threadId);
  const scopes = new Map<string, string>();
  const owners = new Map<string, string | null>();
  const foreignTransport = new Set<number>();
  let connection: string | null = null;
  for (const event of timeline) {
    if (event.kind === "notification" && event.method === "turn/started") {
      const id = identity(record(event.params));
      if (id.turnId && threadId && id.threadId === threadId && !scopes.has(id.turnId)) {
        scopes.set(id.turnId, scope(event, id.turnId));
        connection = connectionParts(event).some(value => value != null) ? scope(event, null) : null;
      }
    }
    if (event.method.startsWith("transport/") && connection && connectionParts(event).some(value => value != null)
      && scope(event, null) !== connection) foreignTransport.add(event.seq);
  }

  function notification(event: AppEvent) {
    const data = record(event.params);
    const { turnId, threadId: explicit } = identity(data);
    if (turnId && explicit) {
      const known = owners.get(turnId);
      // 서로 다른 대화에서 같은 턴 ID를 쓰면 이후 소유자 생략을 허용하지 않는다.
      if (known === undefined) owners.set(turnId, explicit);
      else if (known !== explicit) owners.set(turnId, null);
    }
    const owner = explicit || owners.get(turnId);
    if (!threadId || owner !== threadId || event.kind !== "notification") return null;
    if (turnId) {
      const actual = scope(event, turnId);
      const expected = scopes.get(turnId);
      if (expected !== undefined && expected !== actual) return null;
      if (expected === undefined && event.method.startsWith("www/")) return null;
      if (expected === undefined) scopes.set(turnId, actual);
    }
    return { turnId, data };
  }

  return { foreignTransport, notification };
}

export function completedCommentary(event: AppEvent, item: Record<string, unknown>) {
  return event.method === "item/completed" && item.type === "agentMessage" && item.phase === "commentary"
    && (!event.historical || Number.isSafeInteger(item.completedAtMs));
}
