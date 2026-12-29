/**
 * @moduleApi
 * @architecture arch.chat.sessions.requests
 * @implements RESP-CHAT-SESSIONS-REQUESTS
 */
import { nativeTurnStartParams, nativeTurnSteerParams } from "../model/native-chat";

type TurnClient = { request(method: string, params: unknown): Promise<unknown> };

export interface TurnStartRequest {
  threadId: string;
  prompt: string;
  model?: string;
  image?: string | readonly string[];
  effort?: string;
  workContext?: string | null;
}

export interface TurnEngine {
  start(params: TurnStartRequest): Promise<unknown>;
  steer(params: { threadId: string; turnId: string; text: string; clientUserMessageId: string; image?: string | readonly string[]; workContext?: string | null }): Promise<unknown>;
  interrupt(params: { threadId: string; turnId: string }): Promise<unknown>;
}

export type TurnEngineFactory = (client: TurnClient) => TurnEngine;

export function createCodexTurnEngine(client: TurnClient): TurnEngine {
  return {
    start: params => client.request("turn/start", nativeTurnStartParams(params.threadId, params.prompt, params.model, params.image, params.effort, params.workContext)),
    steer: params => client.request("turn/steer", nativeTurnSteerParams(params.threadId, params.turnId, params.text, params.clientUserMessageId, params.image, params.workContext)),
    interrupt: params => client.request("turn/interrupt", params),
  };
}
