/**
 * @moduleApi
 * @architecture arch.chat.activity.projection
 * @implements RESP-CHAT-ACTIVITY-PROJECTION
 */
import type { AppEvent } from "../../../contracts/model/events";
import type { ResourceGap, ResourceObservationInput } from "../../../contracts/model/activity";
import { metadataName, nativeDocumentReads, nativeHookRun, nativeItemOutcome, nativeToolLabel, record, status, text, type ActivityStatus } from "./native-event";

export interface NativeResourceNormalization {
  threadId: string | null;
  observations: ResourceObservationInput[];
  gaps: ResourceGap[];
}

export interface NativeResourceOptions {
  /** 실제 Native에는 지정하지 않는다. 호출별 유일성을 입증한 합성 adapter 전용 경계다. */
  providerRunNamespace?: string;
  /** 정본 목록 밖 구조화 read 경로를 원문 없는 SHA-256 metadata로 바꾸는 main 경계다. */
  documentIdentity?: (path: string, cwd: string) => string;
}

function documentIdentity(path: string, cwd: string, identify?: (path: string, cwd: string) => string): string | null {
  try {
    const identity = identify?.(path, cwd);
    return typeof identity === "string" && identity.length === 80 && /^document-sha256:[a-f0-9]{64}$/.test(identity) ? identity : null;
  } catch {
    return null;
  }
}

function resourceStatus(outcome: ActivityStatus, historical: boolean): ResourceObservationInput["status"] {
  if (outcome === "completed" || outcome === "failed") return outcome;
  if (outcome === "running" && !historical) return "running";
  return "unknown";
}

/** 순수 입력 정규화. workspace 경계·선택·영속 ID·저장은 main과 원장이 소유한다. */
export function normalizeNativeResources(event: AppEvent, workspacePath: string, options: NativeResourceOptions = {}): NativeResourceNormalization {
  const data = record(event.params);
  const threadId = text(data.threadId).trim() ? text(data.threadId) : null;
  const result: NativeResourceNormalization = { threadId, observations: [], gaps: [] };
  if (event.kind === "request") return result;
  const hookEvent = event.method === "hook/started" || event.method === "hook/completed";
  const itemEvent = event.method === "item/started" || event.method === "item/completed";
  if (!hookEvent && !itemEvent) return result;
  if (!threadId) { result.gaps.push("native-missing"); return result; }
  const turnId = text(data.turnId).trim() ? text(data.turnId) : null;
  if (hookEvent) {
    const run = nativeHookRun(data);
    if (!run) { result.gaps.push("native-missing"); return result; }
    if (["pending", "declined", "blocked"].includes(text(run.status))) return result;
    const name = metadataName(run.eventName);
    if (!name) { result.gaps.push("native-missing"); return result; }
    // codex-cli 0.167.2의 run.id는 eventName:displayOrder:sourcePath로 재사용된다.
    const namespace = metadataName(options.providerRunNamespace);
    if (!namespace) { result.gaps.push("unstable-id"); return result; }
    result.observations.push({
      source: { kind: "hook", hookRunId: text(run.id), providerRunNamespace: namespace, turnId },
      resource: { kind: "hook", identity: name, label: name },
      action: "invoke",
      status: resourceStatus(status(run.status), event.historical === true),
    });
    return result;
  }
  return observeTool(event, data, turnId, result, workspacePath, options);
}

function observeTool(event: AppEvent, data: Record<string, unknown>, turnId: string | null,
  result: NativeResourceNormalization, workspacePath: string, options: NativeResourceOptions) {
  const item = record(data.item);
  const type = text(item.type);
  const toolLabel = nativeToolLabel(item);
  if (type !== "commandExecution" && type !== "fileChange" && !toolLabel) return result;
  if (["pending", "declined", "blocked"].includes(text(item.status))) return result;
  if (["skills/list", "hooks/list"].includes(text(item.tool))) return result;
  const itemId = text(item.id).trim() ? text(item.id) : null;
  if (!turnId || !itemId) { result.gaps.push("native-missing"); return result; }
  const source: ResourceObservationInput["source"] = { kind: "item", itemId, turnId };
  const invocationId = text(item.invocationId);
  if (invocationId) source.nativeInvocationId = invocationId;
  let identity = type;
  let label = type === "commandExecution" ? "명령 실행" : type === "fileChange" ? "파일 변경" : type;
  if (["mcpToolCall", "dynamicToolCall", "collabAgentToolCall"].includes(type)) {
    const tool = metadataName(item.tool);
    const server = type === "mcpToolCall" ? metadataName(item.server) : null;
    if (!tool || (type === "mcpToolCall" && !server)) { result.gaps.push("native-missing"); return result; }
    identity = JSON.stringify([type, server, tool]);
    label = server ? `${server}/${tool}` : tool;
  }
  const explicitFailure = status(item.status) === "failed" || item.success === false || Boolean(item.error);
  const outcome = explicitFailure ? "failed" : nativeItemOutcome(item, event.method === "item/completed");
  const observedStatus = resourceStatus(outcome, event.historical === true);
  result.observations.push({ source, resource: { kind: "tool", identity, label }, action: "invoke", status: observedStatus });
  if (type === "commandExecution") observeDocuments();

  function observeDocuments() {
    for (const { path, artifact } of nativeDocumentReads(item, workspacePath)) {
      const identity = artifact?.path ?? documentIdentity(path, text(item.cwd) || workspacePath, options.documentIdentity);
      if (!identity) {
        if (!result.gaps.includes("native-missing")) result.gaps.push("native-missing");
        continue;
      }
      if (result.observations.some((row) => row.action === "read" && row.resource.identity === identity)) continue;
      result.observations.push({ source, resource: { kind: "document", identity, label: artifact?.id ?? "SKILL.md" }, action: "read", status: observedStatus });
    }
  }
  return result;
}
