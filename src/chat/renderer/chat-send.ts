/**
 * 대화 메시지 전송
 *
 * 입력 한 건을 명령, 실행 중인 턴의 추가 지시, 새 턴 중 하나로 보낸다.
 * 응답을 기다리는 동안 작성한 내용이 있으면 실패한 초안을 따로 보관한다.
 * 화면 갱신과 새 대화의 읽기 위치·리소스 초기화는 renderer가 맡는다.
 *
 * @moduleApi
 * @architecture arch.chat.workspace
 * @implements RESP-CHAT-WORKSPACE
 */
import      { readAttachmentDataUrl   } from "./chat-draft"  ;
import type { SendComposer, SendDraft } from "./chat-draft"  ;
import { sameSelection, type liveChatInput } from "../model/chat-state";
import { MAX_PROMPT_CHARS } from "../../contracts/model/chat-input";
import { slashCommand } from "../model/commands";
import      { steeringDecision        } from "../model/chat-status" ;
import type { SelectionRef, WwwApi    } from "../../shared"      ;

// ── 전송 흐름 ──────────────────────────────────────────────

/** 명령은 입력창에서 처리하고, 메시지는 전송 시작 시 정한 턴에 한 번만 보낸다. */
export async function sendChat(ctx: ChatSendContext): Promise<void> {
  const request = prepareRequest(ctx);
  if (!request) return;
  if (request.kind === "command") return ctx.runSlash(request.command, request.text);

  const started = performance.now();
  const send = beginSend(ctx, request);
  try {
    ctx.view.onStart(request.pending);
    ctx.composer.write({ text: "", images: [] });

    const images = request.draft.images.length ? await prepareAttachments(send) : [];
    if (!isCurrent(send)) return;

    if (request.target) await steerTurn(send, request.target, images);
    else await startNewTurn(send, images, started);
  } catch (failure) {
    if (!isCurrent(send)) return;
    ctx.composer.recover(request.draft);
    ctx.view.setError(String(failure));
  } finally {
    finishSend(send);
  }
}

// ── 입력과 화면의 역할 ─────────────────────────────────────

export type ModelChoice = { model: string; effort?: string };

/** 세션마다 하나씩 유지한다. React가 다시 그리기 전의 연속 입력도 여기서 차단한다. */
export interface ChatSendState {
  generation : number           ;
  sending    : boolean          ;
}

type Command = NonNullable<ReturnType<typeof slashCommand>>;

interface SendView {
  onStart (pending: string | null            ): void;
  onThread(id: string, selected: SelectionRef): void;
  onSent  ()                                  : void;
  onFinish()                                  : void;

  setError(message: string): void;
  setInputNotice(message: string): void;
}

export interface ChatSendContext {
  api      : Pick<WwwApi, "listModels" | "startThread" | "startTurn" | "steerTurn">;
  state    : ChatSendState                                                          ;
  composer : SendComposer                                                           ;
  view     : SendView                                                               ;

  selection(): SelectionRef | null;
  threadId   : string | null                    ;
  input      : ReturnType<typeof liveChatInput> ;
  model?     : ModelChoice                      ;
  switching  : boolean                          ;
  compacting : boolean                          ;

  readImage?(file: File): Promise<string>;
  runSlash(command: Command, text: string): Promise<void>;
}

// ── 입력 판정과 전송 대상 확정 ─────────────────────────────

type SteerTarget = { threadId: string; turnId: string; messageId: string };

interface MessageRequest {
  kind     : "message"          ;
  selected : SelectionRef       ;
  draft    : SendDraft          ;
  target   : SteerTarget | null ;
  outgoing : string             ;
  pending  : string | null      ;
}

type SendRequest = MessageRequest | { kind: "command"; command: Command; text: string };

function prepareRequest(ctx: ChatSendContext): SendRequest | null {
  const { state, composer, input, switching, threadId } = ctx;
  const selected = ctx.selection();

  const draft = composer.read()   ;
  const text  = draft.text.trim() ;
  if (!selected || (!text && !draft.images.length) || composer.blocked()
    || state.sending || switching || draft.text.length > MAX_PROMPT_CHARS) return null;

  // 첨부가 있는 메시지의 슬래시 문자는 본문으로 보낸다.
  const command = draft.images.length ? null : slashCommand(text);
  if (command) return { kind: "command", command, text };
  if (ctx.compacting) return null;

  const status = steeringDecision({ ...input, sending: state.sending, switching });
  if ((input.working && !status.steer) || input.approvals > 0) {
    ctx.view.setInputNotice(status.reason);
    return null;
  }

  const target = status.steer && input.turnId && threadId
    ? { threadId, turnId: input.turnId, messageId: crypto.randomUUID() } : null;
  const outgoing = draft.folded ? draft.text : text                ;
  const pending  = target ? null : text ? outgoing : "이미지 첨부" ;
  return { kind: "message", selected, draft, target, outgoing, pending };
}

// ── 중복 전송과 늦은 응답 관리 ─────────────────────────────

type ActiveSend = { ctx: ChatSendContext; request: MessageRequest; generation: number };

function beginSend(ctx: ChatSendContext, request: MessageRequest): ActiveSend {
  ctx.state.sending = true;
  return { ctx, request, generation: ++ctx.state.generation };
}

/** 같은 대화의 재연결은 허용하지만, 다른 선택이나 다음 요청에는 응답을 반영하지 않는다. */
function isCurrent({ ctx, request, generation }: ActiveSend): boolean {
  const active = ctx.selection();
  return generation === ctx.state.generation && active !== null && sameSelection(request.selected, active);
}

function finishSend({ ctx, generation }: ActiveSend) {
  // 선택이 바뀌었어도 이 요청이 잡은 잠금만 해제한다.
  if (generation !== ctx.state.generation) return;
  ctx.state.sending = false;
  ctx.view.onFinish();
}

// ── 첨부 변환과 턴 전송 ────────────────────────────────────

async function prepareAttachments(send: ActiveSend): Promise<string[]> {
  const read             = send.ctx.readImage ?? readAttachmentDataUrl ;
  const images: string[] = []                                          ;
  for (const attachment of send.request.draft.images) {
    images.push(await read(attachment.file));
    if (!isCurrent(send)) break;
  }
  return images;
}

/** 추가 지시는 공백을 포함한 원문을 보낸다. 접수 턴이 다르면 새 턴으로 재시도하지 않는다. */
async function steerTurn(send: ActiveSend, target: SteerTarget, images: string[]) {
  const { selected, draft } = send.request;
  const { threadId, turnId, messageId } = target;
  const response = await send.ctx.api.steerTurn(selected, threadId, turnId, draft.text, messageId, images);
  if (isCurrent(send) && response.turnId !== turnId) {
    throw new Error("추가 지시의 접수 턴이 일치하지 않습니다. 접수 여부 미확인");
  }
}

/** 선택한 추론 수준이 사라졌다면 빈 대화를 만들기 전에 중단한다. */
async function validateModel(send: ActiveSend, model: ModelChoice) {
  const models = await send.ctx.api.listModels(send.request.selected);
  if (!isCurrent(send)) return;
  const advertised = models.find(option => option.model === model.model);
  if (!advertised?.reasoningEfforts?.some(option => option.value === model.effort)) {
    throw new Error("현재 모델 또는 추론 노력을 호스트가 더 이상 지원하지 않습니다. /model에서 설정을 다시 적용해 주세요.");
  }
}

async function startNewTurn(send: ActiveSend, images: string[], started: number) {
  const { api, model, view } = send.ctx;
  const { selected, outgoing } = send.request;
  if (model?.effort !== undefined) {
    await validateModel(send, model);
    if (!isCurrent(send)) return;
  }

  let id = send.ctx.threadId;
  if (!id) {
    id = (await api.startThread(selected)).threadId;
    if (!isCurrent(send)) return;
    view.onThread(id, selected);
  }
  await api.startTurn(selected, id, outgoing, model?.model, images, model?.effort, started);
  if (isCurrent(send)) view.onSent();
}
