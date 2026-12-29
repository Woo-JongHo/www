/**
 * @architecture arch.chat.activity.projection
 * @implements RESP-CHAT-ACTIVITY-PROJECTION
 */
import type { AppEvent } from "../../../shared";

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
