/**
 * @architecture arch.chat.messages.projection
 * @implements RESP-CHAT-MESSAGES-PROJECTION
 */
import type { AppEvent } from "../../../shared";
import { MAX_OUTPUT_CODE_UNITS, isProcessBlock, sameProcessTurn, type Block, type Projection } from "./blocks";
import { object, string, type ProjectionEvent } from "./event";

function publicMessageKind(method: string, item: Record<string, unknown>, params: Record<string, unknown>): "answer" | "commentary" | "publicPlan" | null {
  if (method.startsWith("item/reasoning/")) return null;
  const type  = string(item.type)                          ;
  const phase = string(params.phase) || string(item.phase) ;
  if (type === "reasoning" || phase === "reasoning" || phase === "analysis"    ) return null;
  if (method.includes("publicPlan") || type === "publicPlan" || type === "plan") return "publicPlan";
  if (phase === "commentary"                                                   ) return "commentary";
  if (method.includes("agentMessage") || type === "agentMessage"               ) return "answer";
  return null;
}

function isSummary(value: unknown): value is string[] {
  if (!Array.isArray(value)) return false;
  for (const part of value) {
    if (typeof part !== "string") return false;
  }
  return true;
}

const transcriptUpdateMethods = new Set([
  "turn/userPrompt", "turn/startAccepted", "turn/startFailed", "turn/started", "turn/completed",
  "turn/steerPending", "turn/steerAccepted", "turn/steerFailed", "turn/steerUncertain",
  "item/commandExecution/outputDelta", "www/commandTerminationConfirmed",
  "item/commandExecution/requestApproval", "item/fileChange/requestApproval",
]);

export function isTranscriptUpdate(event: AppEvent): boolean {
  if (event.historical) return false;
  if (transcriptUpdateMethods.has(event.method)) return true;

  const params = object(event.params);
  const item = object(params.item);
  if (event.method === "item/started" || event.method === "item/completed") {
    if (item.type === "reasoning") {
      return item.phase !== "analysis" && params.phase !== "analysis"
        && isSummary(item.summary) && item.summary.some(text => text.trim().length > 0);
    }
    return item.type === "userMessage" || item.type === "commandExecution" || item.type === "fileChange"
      || publicMessageKind(event.method, item, params) !== null;
  }
  if (event.method === "item/reasoning/summaryTextDelta") return params.phase !== "analysis" && string(params.delta).length > 0;
  return event.method.startsWith("item/") && event.method.endsWith("/delta")
    && string(params.delta).length > 0 && publicMessageKind(event.method, item, params) !== null;
}

/** 한 번의 투영에서만 요약 섹션과 설명 조각의 동일성을 보존한다. */
export function createPublicMessages(blocks: Block[]) {
  const summaries   = new Map<string, { sections: Map<number, string>; completed: boolean; truncated: boolean; firstTextSeq: number | null; lastPart?: number }>() ;
  // fragment 소유권은 공개 Block 타입 대신 투영 내부에서 항목·섹션에 연결한다.
  const fragments = new Map<string, { owner: string; section: number }>();
  const messages = new Map<string, { source: "answer" | "commentary" | "publicPlan"; completed: boolean }>();
  const removeFragments = (owner: string) => {
    for (let index = blocks.length - 1; index >= 0; index--) {
      const block = blocks[index]!;
      if (fragments.get(block.id)?.owner !== owner) continue;
      fragments.delete(block.id);
      blocks.splice(index, 1);
    }
  };
  const appendFragment = (owner: string, section: number, seq: number, source: Extract<Block, { kind: "explanation" }>["source"],
    thread: string | null, turn: string | null, text: string, streaming: boolean, truncated = false, summaryPartStart = false) => {
    if (!text) return;
    const last = blocks.at(-1);
    const identity = last && fragments.get(last.id);
    if (last?.kind === "explanation" && identity?.owner === owner && identity.section === section && last.source === source) {
      last.text += text;
      if (last.summaryReceived !== undefined) last.summaryReceived += text;
      last.streaming = streaming;
    } else {
      const id = `fragment:${JSON.stringify([owner, seq])}`;
      blocks.push({ kind: "explanation", id, source, threadId: thread, turnId: turn, text, streaming,
        ...(source === "reasoningSummary" ? { summaryTruncated: truncated, summaryItemId: owner,
          ...(summaryPartStart ? { summaryPartStart: true } : {}) } : {}) });
      fragments.set(id, { owner, section });
    }
  };

  function resume(ids: ReadonlySet<string>) {
    for (const id of ids) {
        const message = messages.get(id);
        if (message) message.completed = false;
        const summary = summaries.get(id);
        if (summary) summary.completed = false;
    }
  }

  function observe({ event, params, item, relatedThreadId, relatedTurnId, blockId, closed }: ProjectionEvent) {
    let protocolWarning: Projection["protocolWarning"] = null;
    const summaryDelta    = event.method === "item/reasoning/summaryTextDelta"                                                  ;
    const summaryPart     = event.method === "item/reasoning/summaryPartAdded"                                                  ;
    const summarySnapshot = (event.method === "item/started" || event.method === "item/completed") && item.type === "reasoning" ;
    if ((summaryDelta || summaryPart || summarySnapshot) && params.phase !== "analysis" && item.phase !== "analysis") {
      // 공개 필드만 읽고 식별 metadata는 본문에 섞지 않는다.
      const explicitItemId = string(item.id) || string(params.itemId)                                               ;
      const explicitScope  = !!string(params.threadId) && !!string(params.turnId)                                   ;
      const summaryId      = `reasoningSummary:${JSON.stringify([relatedThreadId, relatedTurnId, explicitItemId])}` ;
      const prior      = summaries.get(summaryId)                                                   ;
      const index      = typeof params.summaryIndex === "number" ? params.summaryIndex : -1         ;
      const validIndex = Number.isSafeInteger(index) && index >= 0 && index < MAX_OUTPUT_CODE_UNITS ;
      const snapshot   = isSummary(item.summary) ? item.summary : null                              ;
      if (explicitScope && explicitItemId && summarySnapshot && event.method === "item/completed" && snapshot === null) {
        const state = prior ?? { sections: new Map<number, string>(), completed: false, truncated: false, firstTextSeq: null };
        state.completed = true;
        summaries.set(summaryId, state);
        for (const block of blocks) {
          if (block.kind === "explanation" && fragments.get(block.id)?.owner === summaryId) block.streaming = false;
        }
      }
      if (explicitScope && explicitItemId && ((summarySnapshot && snapshot !== null && (event.method === "item/completed" || (!closed && !prior?.completed))) ||
          (summaryDelta && validIndex && typeof params.delta === "string" && !closed && !prior?.completed))) {
        const state = prior ?? { sections: new Map<number, string>(), completed: false, truncated: false, firstTextSeq: null };
        let acceptedDelta = "";
        if (summarySnapshot) {
          // 완료 snapshot은 빈 배열도 포함해 이전 공개 요약을 대체한다.
          if (event.method === "item/completed" || !state.completed) {
            state.sections.clear();
            state.truncated = false;
            let remaining = MAX_OUTPUT_CODE_UNITS;
            for (const [section, value] of (snapshot ?? []).entries()) {
              const separator = state.sections.size ? 2 : 0        ;
              const available = Math.max(0, remaining - separator) ;
              if (value.length > available) state.truncated = true;
              const text = value.slice(0, available);
              if (text) {
                state.sections.set(section, text);
                remaining -= separator + text.length;
              }
            }
          }
          if (event.method === "item/completed") state.completed = true;
        } else {
          const used      = [...state.sections.values()].reduce((total, text) => total + text.length + 2, -2)                                    ;
          const available = Math.max(0, MAX_OUTPUT_CODE_UNITS - Math.max(0, used) - (!state.sections.has(index) && state.sections.size ? 2 : 0)) ;
          const delta     = string(params.delta)                                                                                                 ;
          if (delta.length > available) state.truncated = true;
          acceptedDelta = delta.slice(0, available);
          if (acceptedDelta) state.sections.set(index, (state.sections.get(index) ?? "") + acceptedDelta);
        }
        summaries.set(summaryId, state);
        if (summarySnapshot) {
          const text = [...state.sections.values()].join("\n\n");
          state.lastPart = [...state.sections.keys()].at(-1);
          const owned = blocks.filter((block): block is Extract<Block, { kind: "explanation" }> => block.kind === "explanation" && fragments.get(block.id)?.owner === summaryId);
          if (text.trim()) state.firstTextSeq ??= event.seq;
          if (!text.trim()) removeFragments(summaryId);
          else if (!owned.length) appendFragment(summaryId, -1, event.seq, "reasoningSummary", relatedThreadId, relatedTurnId, text, !closed && !state.completed, state.truncated);
          else {
            const previous = owned.map(block => block.text).join("");
            if (previous !== text && !text.startsWith(previous) && owned.length > 1) protocolWarning = { at: event.at, message: "공개 요약 완료 내용이 정정되어 조각별 시간 위치의 대응은 미확인입니다." };
            const first = owned[0]!;
            const last = owned.at(-1)!;
            const crossesProcess = first !== last && blocks.slice(blocks.indexOf(first), blocks.indexOf(last))
              .some(block => !isProcessBlock(block) || !sameProcessTurn(first, block));
            let offset = 0;
            for (const [position, block] of owned.entries()) {
              // 완료 요약에는 작업 과정별 경계가 없으므로 구간이 나뉘면 수신 조각을 유지한다.
              block.summaryReceived ??= block.text;
              block.streaming = !closed && !state.completed;
              if (crossesProcess) {
                block.text = block.summaryReceived;
                continue;
              }
              const end = position === owned.length - 1 ? text.length : Math.min(text.length, offset + block.text.length);
              block.text = text.slice(offset, end);
              offset = end;
            }
            for (let position = blocks.length - 1; position >= 0; position--) {
              const block = blocks[position]!;
              if (block.kind === "explanation" && fragments.get(block.id)?.owner === summaryId && !block.text) {
                fragments.delete(block.id);
                blocks.splice(position, 1);
              }
            }
          }
        } else {
          if (acceptedDelta.trim()) state.firstTextSeq ??= event.seq;
          const startsPart = state.lastPart !== undefined && state.lastPart !== index;
          if (acceptedDelta) state.lastPart = index;
          appendFragment(summaryId, index, event.seq, "reasoningSummary", relatedThreadId, relatedTurnId, acceptedDelta, true, state.truncated, startsPart);
        }
        for (const block of blocks) {
          if (block.kind === "explanation" && fragments.get(block.id)?.owner === summaryId) block.summaryTruncated = state.truncated;
        }
      }
    }

    const messageKind = publicMessageKind(event.method, item, params);
    const isDelta = event.method.endsWith("/delta");
    const isCompleted = event.method === "item/completed";
    const isMessageStarted = event.method === "item/started" && (item.type === "agentMessage" || item.type === "publicPlan" || item.type === "plan");
    if (messageKind && (isDelta || isCompleted || isMessageStarted)) {
      const prior = messages.get(blockId);
      if (isCompleted || (!closed && !prior?.completed)) {
        const phase = string(params.phase) || string(item.phase);
        const explicitPlan = item.type === "publicPlan" || item.type === "plan" || event.method.includes("publicPlan");
        const preservesSource = !phase && !explicitPlan && !(prior?.source === "publicPlan" && item.type === "agentMessage");
        const explicitText = typeof item.text === "string" || typeof item.content === "string";
        const source = !isDelta && !explicitText && prior ? prior.source : preservesSource ? prior?.source ?? messageKind : messageKind;
        let existingIndex = blocks.findIndex((block) => block.kind === "answer" && block.id === blockId);
        if (prior && prior.source !== source) {
          removeFragments(blockId);
          if (existingIndex >= 0) blocks.splice(existingIndex, 1);
          existingIndex = -1;
        }
        messages.set(blockId, { source, completed: isCompleted });
        const text = isDelta ? string(params.delta) : typeof item.text === "string" ? item.text : string(item.content);
        if (source !== "answer") {
          const owned = blocks.filter((block): block is Extract<Block, { kind: "explanation" }> =>
            block.kind === "explanation" && fragments.get(block.id)?.owner === blockId);
          if (!isDelta && explicitText && (!isMessageStarted || !prior || prior.source !== source)) {
            if (!text.trim()) removeFragments(blockId);
            else if (!owned.length) appendFragment(blockId, 0, event.seq, source, relatedThreadId, relatedTurnId, text, !isCompleted);
            else {
              const previous = owned.map(block => block.text).join("");
              // 정정 snapshot의 조각별 대응은 알 수 없다. 기존 시간 위치를 유지하고 경계를 알린다.
              if (previous !== text && !text.startsWith(previous) && owned.length > 1) {
                protocolWarning = { at: event.at, message: "설명 완료 내용이 정정되어 조각별 시간 위치의 대응은 미확인입니다." };
              }
              let offset = 0;
              for (const [index, block] of owned.entries()) {
                const end = index === owned.length - 1 ? text.length : Math.min(text.length, offset + block.text.length);
                block.text = text.slice(offset, end);
                block.streaming = !isCompleted;
                offset = end;
              }
              for (let index = blocks.length - 1; index >= 0; index--) {
                const block = blocks[index]!;
                if (block.kind === "explanation" && fragments.get(block.id)?.owner === blockId && !block.text) {
                  fragments.delete(block.id);
                  blocks.splice(index, 1);
                }
              }
            }
          } else if (isDelta) {
            appendFragment(blockId, 0, event.seq, source, relatedThreadId, relatedTurnId, text, true);
          }
          if (isCompleted) for (const block of owned) block.streaming = false;
        } else {
          const block = blocks[existingIndex];
          const existing = block?.kind === "answer" ? block : undefined;
          const replacement: Block = { kind: "answer", id: blockId, threadId: relatedThreadId, turnId: relatedTurnId,
            text: isMessageStarted && existing ? existing.text : isDelta ? (existing?.text ?? "") + text : explicitText ? text : existing?.text ?? "",
            streaming: !isCompleted, answerFirstSeq: existing?.answerFirstSeq ?? event.seq };
          if (existingIndex < 0) blocks.push(replacement);
          else blocks[existingIndex] = replacement;
        }
      }
    }
    return protocolWarning;
  }

  function finish() {
    // 개요는 표시 조각의 길이와 무관하게 같은 공개 요약 항목의 원래 섹션을 읽는다.
    const latestFragments = new Map<string, { block: Extract<Block, { kind: "explanation" }>; count: number }>();
    for (const block of blocks) {
      if (block.kind === "explanation" && block.summaryItemId) {
        const count = (latestFragments.get(block.summaryItemId)?.count ?? 0) + 1;
        latestFragments.set(block.summaryItemId, { block, count });
      }
    }
    for (const [id, { block, count }] of latestFragments) {
      const summary = summaries.get(id);
      if (summary) {
        block.summaryText = [...summary.sections.values()].join("\n\n");
        block.summarySpanCount = count;
        if (summary.firstTextSeq !== null) block.summaryFirstSeq = summary.firstTextSeq;
      }
    }
  }

  return { observe, resume, finish };
}
