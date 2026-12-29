/**
 * 탭마다 턴의 준비, 추가 지시 중복 차단, 중단 응답과 작업 연결을 관리한다.
 * @architecture arch.native.lifecycle
 * @implements RESP-NATIVE-LIFECYCLE
 */
import type { RegisterChannel } from "../../bridge/main/channels";
import type { AppEvent, SelectionRef } from "../../shared";
import type { TurnEngineFactory } from "../../codex/main/turn-engine";
import { type JsonRpcClient, RpcClosedError, RpcResponseError } from "../../codex/main/rpc";
import { validateChatImages } from "../../codex/model/native-chat";
import { requestedWwwPlanWorkIds } from "../../activity/model/www-activity";
import { nativeWorkPanelContext } from "../../work-panel/model/work-panel";
import type { createWorkPanelSession } from "../../work-panel/main/work-panel-session";
import { readWorkPanelBinding, restoreWorkPanelBinding, saveWorkPanelTransition, type WorkPanelBinding } from "../../work-panel/main/work-panel-binding";
import type { registerDevelopment } from "./development-tools";

export interface StartInput {
  threadId: string;
  prompt: string;
  model?: string;
  image: string[];
  effort?: string;
}

interface TurnContext {
  createEngine: TurnEngineFactory;
  connect(): Promise<JsonRpcClient>;
  publish(event: Omit<AppEvent, "seq" | "at">): void;
  startTurn(expected: SelectionRef, input: StartInput): Promise<{ turnId: string }>;
  selection(value: unknown): SelectionRef;
  isCurrent(expected: SelectionRef): boolean;
  current(): {
    workspace: string;
    activeThreadId: string | null;
    activeTurnId: string | null;
    client: JsonRpcClient | null;
    busy: boolean;
    approvals: number;
  };
  assertConversationIdle(): void;
  cancelTiming(): void;
  workPanel: ReturnType<typeof createWorkPanelSession>;
  development: ReturnType<typeof registerDevelopment>;
  developmentAvailable(): boolean;
  publishPlanAmbiguity(turnId: string, reason?: "steer_uncertain"): void;
  showUnconfirmedWorkPanel(thread: string, reason: string): void;
}

function requiredString(value: unknown, name: string): string {
  if (typeof value !== "string" || !value) throw new Error("Invalid " + name);
  return value;
}

function optionalRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" ? value as Record<string, unknown> : null;
}

export function registerTurnControl(handle: RegisterChannel, ctx: TurnContext) {
  const { createEngine, connect, publish, isCurrent, current, workPanel, development,
    developmentAvailable, publishPlanAmbiguity, showUnconfirmedWorkPanel } = ctx;
  const steerIds = new Set<string>();
  let turnStarting = false;
  let steering = false;
  let interruptingTurn: string | null = null;
  let pendingPlanSteer: Promise<void> | null = null;

  handle("turn:start", async (_event, rawSelection: unknown, threadId: unknown, text: unknown, model: unknown, image: unknown, effort: unknown) => {
    const expected = ctx.selection(rawSelection);
    const validThreadId = requiredString(threadId, "thread ID");
    ctx.assertConversationIdle();
    if (validThreadId !== current().activeThreadId) throw new Error("현재 선택한 대화에만 요청을 보낼 수 있습니다.");
    const chatImage = validateChatImages(image);
    if (typeof text !== "string" || (!text.trim() && !chatImage.length) || text.length > 100_000) throw new Error("Invalid prompt");
    if (model !== undefined && (typeof model !== "string" || !model.trim() || model.length > 200)) throw new Error("유효한 모델을 선택해 주세요.");
    if (effort !== undefined && (typeof model !== "string" || typeof effort !== "string" || !effort.trim() || effort.length > 64)) throw new Error("유효한 추론 노력을 선택해 주세요.");
    turnStarting = true;
    try {
      return await ctx.startTurn(expected, { threadId: validThreadId, prompt: text, model, image: chatImage, effort });
    } finally {
      turnStarting = false;
    }
  });

  handle("turn:steer", async (_event, rawSelection: unknown, threadId: unknown, turnId: unknown, text: unknown, messageId: unknown, image: unknown) => {
    const expected = ctx.selection(rawSelection);
    const thread    = requiredString    (threadId, "thread ID"              ) ;
    const turn      = requiredString    (turnId, "turn ID"                  ) ;
    const id        = requiredString    (messageId, "client user message ID") ;
    const chatImage = validateChatImages(image                              ) ;
    if (id.length > 200 || typeof text !== "string" || (!text.trim() && !chatImage.length) || text.length > 100_000) throw new Error("Invalid steer input");
    if (steerIds.has(id)) throw new Error("이미 전송한 추가 지시 ID입니다.");
    if (steering) throw new Error("이전 추가 지시의 접수를 확인하고 있습니다.");
    const blocked = () => current().busy || turnStarting || current().approvals > 0 || interruptingTurn !== null;
    if (blocked()) throw new Error("시작·승인·중단·압축 처리가 끝난 뒤 추가 지시를 보낼 수 있습니다.");
    const client = current().client;
    if (!client || thread !== current().activeThreadId || turn !== current().activeTurnId) throw new Error("현재 실행 중인 턴을 확인할 수 없습니다.");
    const params         = { threadId: thread, turnId: turn, clientUserMessageId: id, text }                         ;
    const planWorkIds    = requestedWwwPlanWorkIds(text)                                                             ;
    let releasePlanSteer = () => {}                                                                                  ;
    const planDecision   = planWorkIds.length ? new Promise<void>(resolve => { releasePlanSteer = resolve; }) : null ;
    steerIds.add(id);
    steering = true;
    let sent           = false              ;
    const root         = current().workspace          ;
    const panelSelected = workPanel.guard(() => isCurrent(expected) && current().workspace === root && current().activeThreadId === thread, true);
    const panelCurrent                                                = () => panelSelected() && current().client === client ;
    let preparedBinding: { previous: WorkPanelBinding | null } | null = null                                    ;
    try {
      publish({ kind: "notification", method: "turn/steerPending", params });
      ctx.selection(expected);
      if (current().client !== client || current().activeThreadId !== thread || current().activeTurnId !== turn || blocked()) throw new Error("추가 지시 전송 전에 실행 상태가 변경됐습니다.");
      const panelSnapshot = developmentAvailable() ? await workPanel.load(root, thread, planWorkIds) : null                        ;
      const panelContext  = nativeWorkPanelContext(panelSnapshot) ?? (panelSnapshot || workPanel.snapshot?.threadId === thread ? null : undefined) ;
      if (panelSnapshot && planWorkIds.length) {
        const previous = await readWorkPanelBinding(root, thread);
        if (previous?.state !== "bound" || previous.workId !== panelSnapshot.workId) {
          if (!panelCurrent() || current().activeTurnId !== turn) throw new Error("작업 연결을 준비하는 동안 실행 상태가 변경됐습니다.");
          await saveWorkPanelTransition(root, thread, { state: "pending", workId: panelSnapshot.workId }, () => panelCurrent() && current().activeTurnId === turn);
          preparedBinding = { previous };
        }
      }
      ctx.selection(expected);
      if (!panelCurrent() || current().activeTurnId !== turn) throw new Error("추가 지시 전송 전에 작업 연결이 변경됐습니다.");
      if (blocked()) throw new Error("추가 지시 전송 전에 실행 상태가 변경됐습니다.");
      if (planDecision) pendingPlanSteer = planDecision;
      sent = true;
      let timer: ReturnType<typeof setTimeout> | undefined;
      let value: unknown;
      try {
        value = await Promise.race([
          createEngine(client).steer({ ...params, image: chatImage, workContext: panelContext }),
          new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new RpcClosedError("추가 지시 응답 시간 초과", true)), 30_000); })
        ]);
      } finally { if (timer) clearTimeout(timer); }
      if (!isCurrent(expected) || current().client !== client) throw new RpcClosedError("추가 지시 접수 여부를 확인할 수 없습니다.", true);
      if (optionalRecord(value)?.turnId !== turn) throw new RpcClosedError("추가 지시 응답의 턴이 일치하지 않습니다.", true);
      if (panelSnapshot && panelCurrent()) {
        let saved = true;
        if (preparedBinding) {
          // 접수 후 저장에 실패하면 준비 기록을 보존해 재시작이 이전 작업을 현재로 복원하지 않게 한다.
          preparedBinding = null;
          try { await workPanel.store(root, panelSnapshot, panelCurrent); }
          catch (error) {
            saved = false;
            if (panelCurrent()) showUnconfirmedWorkPanel(thread, `추가 지시는 접수됐으나 작업 연결을 저장하지 못했습니다. /plan으로 다시 선택하세요. ${String(error)}`);
          }
        }
        if (saved && panelCurrent()) workPanel.apply(panelSnapshot);
      }
      if (current().activeThreadId === thread && current().activeTurnId === turn && planWorkIds.length) {
        if (development.acceptSteer(planWorkIds)) {
          publishPlanAmbiguity(turn);
        }
      }
      publish({ kind: "notification", method: "turn/steerAccepted", params });
      return { turnId: turn };
    } catch (error) {
      const uncertain = sent && error instanceof RpcClosedError && error.uncertain;
      if (preparedBinding && uncertain) {
        // 준비 기록은 접수 여부를 알 수 없는 동안에도 이전 작업의 자동 복원을 막는다.
        if (panelSelected()) showUnconfirmedWorkPanel(thread, "추가 지시의 작업 전환 접수를 확인하지 못했습니다. /plan으로 작업을 다시 선택하세요.");
      } else if (preparedBinding) {
        try { await restoreWorkPanelBinding(root, thread, preparedBinding.previous, panelSelected); }
        catch (restoreError) {
          if (panelSelected()) showUnconfirmedWorkPanel(thread, `기존 작업 연결을 복원하지 못했습니다. /plan으로 다시 선택하세요. ${String(restoreError)}`);
        }
      }
      if (isCurrent(expected) && current().activeThreadId === thread) {
        if (uncertain && current().client === client && current().activeTurnId === turn && development.hasNewPlan(planWorkIds)) {
          publishPlanAmbiguity(turn, "steer_uncertain");
        }
        publish({ kind: "notification", method: uncertain ? "turn/steerUncertain" : "turn/steerFailed", params: { ...params, message: String(error) } });
      }
      throw error;
    } finally {
      if (planDecision) {
        if (pendingPlanSteer === planDecision) pendingPlanSteer = null;
        releasePlanSteer();
      }
      steering = false;
    }
  });
  handle("turn:interrupt", async (_event, rawSelection: unknown, rawThreadId: unknown, rawTurnId: unknown) => {
    const expected = ctx.selection(rawSelection);
    const threadId = requiredString(rawThreadId, "thread ID");
    const turnId = requiredString(rawTurnId, "turn ID");
    if (threadId !== current().activeThreadId || turnId !== current().activeTurnId) throw new Error("현재 실행 중인 턴만 중단할 수 있습니다.");
    if (interruptingTurn !== null) throw new Error("중단 결과를 기다리고 있습니다.");
    interruptingTurn = turnId;
    ctx.cancelTiming();
    publish({ kind: "notification", method: "turn/interruptRequested", params: { threadId, turnId } });
    try {
      const client = await connect();
      ctx.selection(expected);
      await createEngine(client).interrupt({ threadId, turnId });
      ctx.selection(expected);
      publish({ kind: "notification", method: "turn/interruptAcknowledged", params: { threadId, turnId } });
    } catch (error) {
      ctx.selection(expected);
      const response = error instanceof RpcResponseError ? optionalRecord(error.response) : null;
      if (interruptingTurn === turnId && response?.code === -32600 && response.message === "no active turn to interrupt") {
        interruptingTurn = null;
      }
      publish({ kind: "notification", method: "turn/interruptUncertain", params: { threadId, turnId, message: String(error) } });
      throw error;
    }
  });

  return {
    get starting() { return turnStarting; },
    get steering() { return steering; },
    get interruptingTurn() { return interruptingTurn; },
    get pendingPlanSteer() { return pendingPlanSteer; },
    clearInterrupt() { interruptingTurn = null; },
  };
}
