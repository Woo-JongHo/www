/**
 * @architecture arch.chat.messages.projection
 * @implements RESP-CHAT-MESSAGES-PROJECTION
 */
import type { AppEvent } from "../../../contracts/model/events";
import { createTestOutputReader, mergeTestObservations, readTestOutput } from "../../../platform/model/test-observation.mts";
import { MAX_OUTPUT_CODE_UNITS, type Block } from "./blocks";
import { eventThreadId, nullableString, object, string, type ProjectionEvent } from "./event";

function limitOutput(value: string): { output: string; truncated: boolean } {
  if (value.length <= MAX_OUTPUT_CODE_UNITS) return { output: value, truncated: false };
  return { output: value.slice(-MAX_OUTPUT_CODE_UNITS), truncated: true };
}

function observedTime(event: AppEvent): number | null {
  if (event.historical) return null;
  const timestamp = Date.parse(event.at);
  return Number.isFinite(timestamp) ? timestamp : null;
}

function itemStatus(item: Record<string, unknown>): Extract<Block, { kind: "command" }>["status"] {
  if (item.status === "declined") return "declined";
  const exitCode = item.exitCode;
  if (typeof exitCode === "number") return exitCode === 0 ? "completed" : "failed";
  const status = string(item.status);
  if (status === "failed")          return "failed";
  if (status === "completed")       return "completed";
  return "unknown";
}

function fileChanges(item: Record<string, unknown>): Extract<Block, { kind: "files" }>["changes"] | null {
  const changes: Extract<Block, { kind: "files" }>["changes"] = [];
  if (!Array.isArray(item.changes)) return null;
  for (const value of item.changes) {
    const change = object(value      ) ;
    const path   = string(change.path) ;
    if (!path || change.diff !== undefined && change.diff !== null && typeof change.diff !== "string") return null;
    const diff    = typeof change.diff === "string" ? change.diff : null ;
    const limited = limitOutput(diff ?? "")                              ;
    changes.push({ path, diff: diff === null ? null : limited.output, truncated: limited.truncated });
  }
  return changes;
}

function fileApprovalKey(scope: string, params: Record<string, unknown>, itemId: string): string | null {
  const threadId = string(params.threadId);
  const turnId = string(params.turnId);
  return threadId && turnId && itemId ? JSON.stringify([scope, threadId, turnId, itemId]) : null;
}

function approvalSummary(method: string, params: Record<string, unknown>, targetPaths?: string[]): string {
  if (params.duplicateRequestId === true) return "중복된 승인 ID를 수신해 응답하지 않았습니다.";
  if (method === "item/commandExecution/requestApproval") return string(params.command) || string(params.reason) || "명령 실행 요청";
  if (method === "item/fileChange/requestApproval") {
    const target = targetPaths?.join(", ") || "대상 파일 미제공";
    const reason = string(params.reason);
    const label = `파일 변경 요청 · ${target}`;
    return reason ? `${label}\n${reason}` : label;
  }
  return `지원하지 않는 구조화 요청: ${method}`;
}

/** 명령 출력, 파일 경로, 승인 식별자의 수명은 같은 사건열 안에서만 유효하다. */
export function createExecutionBlocks(blocks: Block[]) {
  const testReaders = new Map<string, ReturnType<typeof createTestOutputReader>>();
  const approvalScopes = new Map<string, { generation: unknown; process: unknown }>();
  const fileApprovalPaths = new Map<string, string[]>();

  function close(event: AppEvent, turn?: { threadId: string | null; turnId: string | null; interrupted: boolean }) {
    for (const block of blocks) {
      if (turn && (block.threadId !== turn.threadId || block.turnId !== turn.turnId)) continue;
      if (block.kind === "command") {
        if (turn?.interrupted && block.status === "unknown") block.turnInterrupted = true;
        if (!block.running) continue;
        block.running = false;
        block.status = "unknown";
        block.endedAt = observedTime(event);
        if (turn) block.turnInterrupted = turn.interrupted;
      } else if (block.kind === "files" && block.running) {
        block.running = false;
        block.status = "unknown";
      }
    }
  }

  type Command = Extract<Block, { kind: "command" }>;

  function findCommand(id: string) {
    return blocks.find((block): block is Command => block.kind === "command" && block.id === id);
  }

  function commandFor({ item, blockId, relatedThreadId, relatedTurnId }: ProjectionEvent, existing: Command | undefined): Command {
    if (existing) {
      existing.command ||= string(item.command);
      existing.cwd ||= nullableString(item.cwd);
      return existing;
    }
    const command: Command = {
      kind            : "command"                ,
      id              : blockId                  ,
      threadId        : relatedThreadId          ,
      turnId          : relatedTurnId            ,
      command         : string(item.command)     ,
      cwd             : nullableString(item.cwd) ,
      output          : ""                       ,
      outputTruncated : false                    ,
      running         : false                    ,
      status          : "unknown"                ,
      exitCode        : null                     ,
      startedAt       : null,
      endedAt         : null,
    };
    blocks.push(command);
    return command;
  }

  function appendOutput(command: Command, delta: string) {
    const blockId = command.id;
    let testReader = testReaders.get(blockId);
    if (!testReader) {
      testReader = createTestOutputReader();
      testReaders.set(blockId, testReader);
    }
    testReader.push(delta);
    if (testReader.observation.recognized) command.testObservation = testReader.observation;
    const limited = limitOutput(command.output + delta);
    command.output = limited.output;
    command.outputTruncated ||= limited.truncated;
  }

  function finishCommand({ event, item, blockId }: ProjectionEvent, command: Command) {
    command.endedAt ??= observedTime(event);
    command.running  = false                                                    ;
    command.exitCode = typeof item.exitCode === "number" ? item.exitCode : null ;
    command.status   = itemStatus(item)                                         ;
    command.earlierOutputOmitted = event.retainedCommandOutputOmitted === true || undefined;
    const streamedTests = testReaders.get(blockId)?.finish();
    testReaders.delete(blockId);
    const aggregatedOutput = string(item.aggregatedOutput);
    if (typeof item.aggregatedOutput === "string") {
      const observedTests = readTestOutput(aggregatedOutput);
      if (observedTests.recognized) command.testObservation = mergeTestObservations(streamedTests, observedTests);
      const limited = limitOutput(aggregatedOutput);
      command.output = limited.output;
      command.outputTruncated = limited.truncated;
    }
    if (!command.testObservation && streamedTests?.recognized) command.testObservation = streamedTests;
  }

  function observeCommand(input: ProjectionEvent, mayResume: boolean) {
    const { event, params, blockId, closed } = input;
    const existing = findCommand(blockId);
    if (event.method === "item/completed") {
      finishCommand(input, commandFor(input, existing));
      return true;
    }
    if (closed) return false;
    if (existing && !existing.running && !(mayResume && existing.status === "unknown")) return false;
    const command = commandFor(input, existing);
    command.running = true;
    command.status = "running";
    command.endedAt = null;
    if (event.method === "item/started") command.startedAt ??= observedTime(event);
    else appendOutput(command, string(params.delta));
    return true;
  }

  function observeFiles({ event, params, item, relatedThreadId, relatedTurnId, blockId, closed }: ProjectionEvent,
    scope: string, mayResume: boolean) {
    const starting = event.method === "item/started";
    if (starting && closed) return false;
    let files = blocks.find(
      (block): block is Extract<Block, { kind: "files" }> =>
        block.kind === "files" && block.id === blockId
    );
    if (starting && files && !files.running && !(mayResume && files.status === "unknown")) return false;
    if (!files) {
      files = { kind: "files", id: blockId, threadId: relatedThreadId, turnId: relatedTurnId, changes: [], running: false, status: "unknown" };
      blocks.push(files);
    }
    const changes = fileChanges(item);
    if (changes !== null) {
      files.changes = changes;
      if (starting && !event.historical) {
        const fileKey = fileApprovalKey(scope, params, string(item.id));
        if (fileKey !== null) fileApprovalPaths.set(fileKey, [...new Set(changes.map(change => change.path))]);
      }
    }
    files.running = starting;
    files.status = starting ? "running" : item.status === "completed" || item.status === "failed" || item.status === "declined" ? item.status : "unknown";
    return true;
  }

  function observeApproval({ event, params, relatedThreadId, relatedTurnId }: ProjectionEvent, scope: string, threadId: string | null) {
    const approvalToken = "approvalToken" in event && typeof event.approvalToken === "string" && event.approvalToken ? event.approvalToken : null;
    const approvalScope = {
      generation: "connectionGeneration" in event ? event.connectionGeneration : undefined,
      process: "processEpoch" in event ? event.processEpoch : undefined,
    };
    if (event.kind === "request" && event.requestId !== undefined && !event.historical) {
      const fileKey = event.method === "item/fileChange/requestApproval" ? fileApprovalKey(scope, params, string(params.itemId)) : null;
      const targetPaths = fileKey === null ? undefined : fileApprovalPaths.get(fileKey);
      blocks.push({
        kind      : "approval"                                                                   ,
        id        : `approval-${typeof event.requestId}-${String(event.requestId)}-${event.seq}` ,
        approvalToken,
        requestId : event.requestId                                                              ,
        threadId  : relatedThreadId                                                              ,
        turnId    : relatedTurnId                                                                ,
        method    : event.method                                                                 ,
        summary   : approvalSummary(event.method, params, targetPaths)                                        ,
        supported : event.supported === true                                                     ,
        state     : "open"                                                                       ,
        open      : event.supported === true && approvalToken !== null                                                     ,
      });
      approvalScopes.set(blocks.at(-1)!.id, approvalScope);
    }
    if (["approval/responding", "approval/responded", "approval/uncertain"].includes(event.method) && event.requestId !== undefined) {
      const terminal = event.method === "approval/responded" || event.method === "approval/uncertain";
      const approval = [...blocks].reverse().find(
        (block): block is Extract<Block, { kind: "approval" }> => {
          if (block.kind !== "approval" || !block.supported || block.state === "responded" || block.requestId !== event.requestId) return false;
          if (block.approvalToken !== approvalToken || (!approvalToken && !terminal)) return false;
          const notificationThread = eventThreadId(params, approvalToken ? null : threadId);
          if (notificationThread !== null && block.threadId !== notificationThread) return false;
          if (block.state === "uncertain" && event.method === "approval/responding") return false;
          const scope = approvalScopes.get(block.id);
          if (approvalScope.generation !== undefined && approvalScope.generation !== scope?.generation) return false;
          if (approvalScope.process !== undefined && approvalScope.process !== scope?.process) return false;
          // token 없는 과거 이벤트는 scoped 요청의 identity를 대신할 수 없다.
          if (!approvalToken && (scope?.generation !== undefined || scope?.process !== undefined)) return false;
          return true;
        }
      );
      if (approval) {
        approval.state = event.method === "approval/responding" ? "responding" : event.method === "approval/responded" ? "responded" : "uncertain";
        if (event.method === "approval/responded" && params.resolvedByServer === true) approval.resolvedByServer = true;
        approval.open = false;
      }
    }
  }

  function observe(input: ProjectionEvent, scope: string, threadId: string | null, mayResume: boolean) {
    const { event, params, item, blockId } = input;
    const itemUpdate = event.method === "item/started" || event.method === "item/completed";
    if (itemUpdate && item.type === "commandExecution" || event.method === "item/commandExecution/outputDelta") {
      if (!observeCommand(input, mayResume)) return;
    }
    if (itemUpdate && item.type === "fileChange" && !observeFiles(input, scope, mayResume)) return;
    if (event.method === "www/commandTerminationConfirmed" && !event.historical && params.threadId && params.turnId && params.itemId) {
      const command = findCommand(blockId);
      if (command) command.terminationConfirmed = true;
    }
    observeApproval(input, scope, threadId);
  }

  return { close, observe };
}
