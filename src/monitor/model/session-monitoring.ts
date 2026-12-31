/**
 * @moduleApi
 * @architecture arch.chat.workspace
 * @implements RESP-CHAT-WORKSPACE
 */
import type { ScopedAppEvent } from "../../shared";

export type MonitorDestination = "approval" | "failed" | "activity";
type MonitorEvent = Pick<ScopedAppEvent, "method" | "params" | "completedActiveTurn">;

/** 세션 실패를 일으킨 사건만 찾는다. 개별 명령 실패는 세션 실패가 아니다. */
export function currentFailure<T extends MonitorEvent>(events: readonly T[]): T[] {
  let warning: T | undefined;
  for (let index = events.length - 1; index >= 0; index--) {
    const event = events[index];
    if (event.method === "transport/connected" || event.method === "turn/userPrompt") break;
    if (event.method === "turn/startAccepted") {
      const params = event.params;
      if (!params || typeof params !== "object" || !("alreadyEnded" in params) || params.alreadyEnded !== true) break;
    }
    if (event.method === "transport/error") warning ??= event;
    if (event.method === "transport/closed" || event.method === "turn/startFailed"
      || (event.completedActiveTurn && eventSeverity(event) === "errors")) return [event];
  }
  return warning ? [warning] : [];
}

export function eventMessage({ method, params }: MonitorEvent): string {
  if (method === "turn/completed") {
    const turn = params && typeof params === "object" && "turn" in params ? params.turn : null;
    if (!turn || typeof turn !== "object" || !("status" in turn) || turn.status !== "failed") return "";
    const error = "error" in turn ? turn.error : null;
    return error && typeof error === "object" && "message" in error && typeof error.message === "string"
      ? error.message.slice(0, 500) : "요청 실패 · 사유 미수집";
  }
  if (method !== "turn/startFailed" && method !== "transport/error" && method !== "transport/closed") return "";
  if (!params || typeof params !== "object" || !("message" in params) || typeof params.message !== "string") return "";
  return params.message.slice(0, 500);
}

/** 명시된 결과를 오류로 분류하고, 별도 확인이 필요한 통신 진단을 경고로 표시한다. */
export function eventSeverity(event: MonitorEvent): "errors" | "warnings" | null {
  if (event.method === "transport/error") return "warnings";
  if (event.method === "turn/startFailed" || event.method === "transport/closed") return "errors";
  const params = event.params;
  if (!params || typeof params !== "object" || Array.isArray(params)) return null;
  for (const [key, value] of Object.entries(params)) {
    if (key !== "turn" && key !== "item") continue;
    if (value && typeof value === "object" && "status" in value && value.status === "failed") return "errors";
  }
  return null;
}
