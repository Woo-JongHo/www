/**
 * @architecture arch.reports.collection
 * @implements RESP-REPORTS-COLLECTION
 */
import { project } from "../../chat/model/projection";
import type { AppEvent } from "../../contracts/model/events";
import type { NativeReportInput } from "./report-judge";

function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  return Object.fromEntries(Object.entries(value));
}

type Completion = { threadId: string; turnId: string };
type Projection = ReturnType<typeof project>;

// 같은 배열에 늦은 접수나 답변이 추가될 수 있으므로 한 번의 관측 안에서만 공유한다.
function readProjection(events: readonly AppEvent[]) {
  let projection: Projection | undefined;
  return () => projection ??= project(events);
}

function completionIds(read: () => Projection, completed: AppEvent): Completion | null {
  const params = object(completed.params) ;
  const turn   = object(params.turn)      ;
  const turnId = params.turnId ?? turn.id ;
  if (typeof turnId !== "string" || !turnId || turnId.length > 200) return null;
  let threadId = params.threadId ?? turn.threadId;
  if (threadId === undefined || threadId === null) {
    // 옛 완료 사건은 같은 턴에 속한 스레드가 하나일 때만 연결한다.
    for (const block of read().blocks) {
      if (block.turnId !== turnId || !block.threadId) continue;
      if (threadId && threadId !== block.threadId) return null;
      threadId = block.threadId;
    }
  }
  if (typeof threadId !== "string" || !threadId || threadId.length > 200) return null;
  return { threadId, turnId };
}

export function completedNativeReportInput(events: readonly AppEvent[], completed: AppEvent): NativeReportInput | null {
  if (completed.method !== "turn/completed") return null;
  const read = readProjection(events);
  const ids  = completionIds(read, completed);
  return ids ? reportInput(read(), ids) : null;
}

function reportInput(projection: Projection, { threadId, turnId }: Completion): NativeReportInput | null {
  const blocks = projection.blocks.filter(block => block.threadId === threadId && block.turnId === turnId);
  const prompts = blocks.flatMap((block) => block.kind === "user"                       ? [block.text] : []) ;
  const answers = blocks.flatMap((block) => block.kind === "answer" && !block.streaming ? [block.text] : []) ;
  if (!prompts.length || !answers.some((answer) => answer.trim())) return null;
  const prompt = prompts.join("\n"  ) ;
  const answer = answers.join("\n\n") ;
  const commands = blocks
    .filter((block) => block.kind === "command")
    .slice(-100)
    .map((block) => ({
      command  : block.command.slice(0, 1000) ,
      exitCode : block.exitCode               ,
      status   : block.status
    }));
  const files = [
    ...new Set(
      blocks
        .filter((block) => block.kind === "files")
        .flatMap((block) => block.changes.map((change) => change.path))
    )
  ].slice(0, 100).map((file) => file.slice(0, 400));
  const boundedCommands = commands.slice(-20  ) ;
  const boundedFiles    = files   .slice(0, 30) ;
  const input: NativeReportInput = {
    threadId ,
    turnId   ,
    prompt   : prompt.slice(0, 16_000) ,
    answer   : answer.slice(0, 40_000) ,
    commands : boundedCommands         ,
    files    : boundedFiles            ,
    truncated:
         projection.historyTruncated
      || prompt.length > 16_000
      || answer.length > 40_000
      || commands.length > 20
      || files.length > 30
      || blocks.some((block) =>
        block.kind === "command" && block.command.length > 1000
        || block.kind === "files" && block.changes.some((change) => change.path.length > 400)),
  };
  while (new TextEncoder().encode(JSON.stringify(input)).byteLength > 90_000) {
    input.truncated = true;
    if (input.answer.length) input.answer = input.answer.slice(0, Math.floor(input.answer.length * 0.8));
    else if (input.prompt.length) input.prompt = input.prompt.slice(0, Math.floor(input.prompt.length * 0.8));
    else if (input.commands.length) input.commands.pop();
    else if (input.files.length) input.files.pop();
    else return null;
  }
  return input;
}

export class NativeCompletionCollector {
  private pending = new Map<string, Completion>();
  private seen = new Set<string>();

  observe(events: readonly AppEvent[], event: AppEvent): NativeReportInput[] {
    if (!["turn/completed", "turn/startAccepted", "item/completed"].includes(event.method)) return [];
    const read = readProjection(events);
    if (event.method === "turn/completed") {
      const ids = completionIds(read, event);
      if (ids) {
        const { threadId, turnId } = ids;
        const key = JSON.stringify([threadId, turnId]);
        if (!this.seen.has(key)) this.pending.set(key, ids);
      }
    }
    const ready: NativeReportInput[] = [];
    for (const [key, completed] of this.pending) {
      const input = reportInput(read(), completed);
      if (!input) continue;
      this.pending.delete(key);
      this.seen.add(key);
      ready.push(input);
    }
    while (this.pending.size > 20) {
      const first = this.pending.keys().next().value;
      if (first !== undefined) this.pending.delete(first);
    }
    while (this.seen.size > 2000) {
      const first = this.seen.values().next().value;
      if (first !== undefined) this.seen.delete(first);
    }
    return ready;
  }
}
