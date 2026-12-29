/**
 * @architecture arch.chat.activity.projection
 * @implements RESP-CHAT-ACTIVITY-PROJECTION
 */
import type { AppEvent } from "../../../contracts/model/events";
import { identifyWwwArtifact, type WwwArtifact } from "../www-activity";

export type ActivityStatus = "pending" | "running" | "completed" | "failed" | "blocked" | "interrupted" | "unknown";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
export function record(value: unknown): Record<string, unknown> {
  if (isRecord(value)) return value;
  return {};
}
export function text(value: unknown): string {
  return typeof value === "string" ? value : "";
}
export function integer(value: unknown): number | null {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0 ? value : null;
}
export function list(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}
export function status(value: unknown): ActivityStatus {
  switch (value) {
    case "pending": return "pending";
    case "running": case "inProgress": return "running";
    case "completed": return "completed";
    case "failed": case "declined": return "failed";
    case "blocked": return "blocked";
    case "interrupted": case "stopped": return "interrupted";
    default: return "unknown";
  }
}

/** Native 실행 결과를 투영과 원장 입력에서 같은 근거로 해석한다. */
export function nativeItemOutcome(item: Record<string, unknown>, complete: boolean): ActivityStatus {
  if (!complete) return "running";
  let outcome = status(item.status);
  if (outcome !== "failed" && item.type === "commandExecution" && typeof item.exitCode === "number" && Number.isSafeInteger(item.exitCode)) {
    outcome = item.exitCode === 0 ? "completed" : "failed";
  }
  if (item.success === false || item.error) outcome = "failed";
  return outcome;
}

export function countFailedMcpCalls(turnEvents: readonly AppEvent[]): number {
  const outcomes = new Map<string, ActivityStatus>();
  for (const event of turnEvents) {
    if (event.method !== "item/completed") continue;
    const item = record(record(event.params).item);
    const id = text(item.id);
    if (item.type !== "mcpToolCall" || !id || !metadataName(item.server) || !metadataName(item.tool)) continue;
    outcomes.set(id, nativeItemOutcome(item, true));
  }
  return [...outcomes.values()].filter(outcome => outcome === "failed").length;
}

export function nativeDocumentReads(item: Record<string, unknown>, workspacePath?: string): { path: string; artifact: WwwArtifact | null }[] {
  return list(item.commandActions).flatMap((value) => {
    const action = record(value);
    const path = text(action.path);
    if (action.type !== "read") return [];
    const artifact = identifyWwwArtifact(path, workspacePath, text(item.cwd));
    if (!artifact && !/(^|[\\/])SKILL\.md$/.test(path)) return [];
    return [{ path, artifact: artifact ?? null }];
  });
}

export function nativeToolLabel(item: Record<string, unknown>): string | null {
  const type = text(item.type);
  return ["mcpToolCall", "dynamicToolCall", "collabAgentToolCall", "webSearch", "imageGeneration", "sleep"].includes(type)
    ? text(item.tool) || type : null;
}

export function nativeHookRun(data: Record<string, unknown>): Record<string, unknown> | null {
  const run = record(data.run);
  return text(run.id) && run.executionMode === "sync" ? run : null;
}

export function metadataName(value: unknown): string | null {
  const name = text(value);
  return /^[A-Za-z0-9_.:/-]{1,120}$/.test(name) ? name : null;
}
