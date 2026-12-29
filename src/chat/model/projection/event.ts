/**
 * @architecture arch.chat.messages.projection
 * @implements RESP-CHAT-MESSAGES-PROJECTION
 */
import type { AppEvent } from "../../../contracts/model/events";

/** 턴 소유권을 확인한 뒤 출력 종류별로 전달하는 한 사건의 해석 결과. */
export interface ProjectionEvent {
  event: AppEvent;
  params: Record<string, unknown>;
  item: Record<string, unknown>;
  relatedThreadId: string | null;
  relatedTurnId: string | null;
  blockId: string;
  closed: boolean;
}

function isObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object";
}
export const object = (value: unknown) => isObject(value) ? value : {};
export const string         = (value: unknown): string => typeof value === "string" ? value : "" ;
export const nullableString = (value: unknown): string | null => string(value) || null           ;
export const eventTurnId = (params: Record<string, unknown>, fallback: string | null): string | null =>
  nullableString(params.turnId) ?? nullableString(object(params.turn).id) ?? nullableString(object(params.item).turnId) ?? fallback;
export const eventThreadId = (params: Record<string, unknown>, fallback: string | null): string | null =>
  nullableString(params.threadId) ?? nullableString(object(params.thread).id) ?? nullableString(object(params.turn).threadId) ?? fallback;
