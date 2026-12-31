#!/usr/bin/env bun
// 실제 Electron IPC·stdio 경계를 검사하는 합성 Native. 모델을 실행하지 않는다.
import { createInterface } from "node:readline";
import { randomUUID } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";

type Data = Record<string, unknown>;
const cwd = process.cwd();
if (process.argv.includes("exec")) {
  const input = JSON.parse(readFileSync(0, "utf8"));
  const argv = process.argv;
  if (!basename(cwd).startsWith("www-side-question-") || !argv.includes("read-only") || !argv.includes("--ignore-user-config")
    || !argv.includes("--ephemeral") || !argv.includes("mcp_servers={}") || !argv.includes("hooks") || !argv.includes("shell_tool")) process.exit(2);
  if (input.question === "사이드 실패 확인") process.exit(3);
  const context = JSON.stringify(input.context);
  if (!context.includes("저장된 작업 요청") || !context.includes("이어갈 작업") || context.includes("PRIVATE_REASONING_DO_NOT_RENDER") || context.includes("saved output")) process.exit(4);
  await new Promise(resolve => setTimeout(resolve, 120));
  console.log(JSON.stringify({ type: "item.completed", item: { type: "agent_message", text: "저장 대화 맥락에서 읽은 별도 답변" } }));
  console.log(JSON.stringify({ type: "turn.completed" }));
  process.exit(0);
}
const storePath = join(cwd, "fixture-history.json");
const callsPath = join(cwd, "fixture-calls.jsonl");
const goalsPath = join(cwd, "fixture-goals.json");
const initialItems = [
  { id: "saved-user", type: "userMessage", content: [{ type: "text", text: "저장된 작업 요청" }] },
  { id: "saved-summary", type: "reasoning", summary: ["공개 요약입니다."], content: ["PRIVATE_REASONING_DO_NOT_RENDER"] },
  { id: "saved-command", type: "commandExecution", command: "printf saved", cwd, status: "completed", exitCode: 0, aggregatedOutput: "saved output" },
  { id: "saved-files", type: "fileChange", status: "completed", changes: [{ path: "saved.ts", diff: "--- a/saved.ts\n+++ b/saved.ts\n+const saved = true;" }] },
  { id: "saved-answer", type: "agentMessage", phase: "final_answer", text: "## 저장된 답변\n\n**이어갈 작업**을 확인했습니다.\n\n| 항목 | 상태 |\n| --- | --- |\n| 저장 | 완료 |\n\n\`\`\`ts\nconst saved = true;\n\`\`\`\n\n[공식 문서](https://example.com/docs)\n\n" + Array.from({ length: 35 }, (_, i) => "기록 문단 " + i + "\n\n").join("") }
];
let histories: Record<string, unknown[]> = {
  "history-a": [{ id: "saved-turn-a", status: "completed", items: initialItems }],
  "history-b": [{ id: "saved-turn-b", status: "completed", items: [{ id: "b-user", type: "userMessage", content: [{ type: "text", text: "두 번째 작업" }] }, { id: "b-answer", type: "agentMessage", text: "두 번째 저장 대화" }] }]
};
try { histories = JSON.parse(readFileSync(storePath, "utf8")); } catch { writeFileSync(storePath, JSON.stringify(histories)); }
let turnCounter = 0;
let pending: { threadId: string; turnId: string; prompt: string } | null = null;
let performanceTimer: ReturnType<typeof setInterval> | null = null;
let boundaryApproval = 0;
let interruptTerminalItemId = "";
const loadedThreads = new Set<string>();

const object = (value: unknown): Data => value && typeof value === "object" && !Array.isArray(value) ? value as Data : {};
const send = (value: unknown) => process.stdout.write(JSON.stringify(value) + "\n");
const result = (id: unknown, value: unknown) => send({ jsonrpc: "2.0", id, result: value });
const notify = (method: string, params: unknown) => send({ jsonrpc: "2.0", method, params });
function releaseAfter(file: string, action: () => void) {
  const deadline = Date.now() + 30_000;
  const timer = setInterval(() => {
    if (existsSync(join(cwd, file))) { clearInterval(timer); action(); }
    else if (Date.now() > deadline) { clearInterval(timer); process.stderr.write("경계 fixture release 제한 시간: " + file + "\n"); process.exit(1); }
  }, 20);
}
function boundaryRequest() {
  if (!pending) return;
  send({ jsonrpc: "2.0", id: boundaryApproval < 2 ? 42 : "42", method: "item/commandExecution/requestApproval", params: { ...pending, command: "printf boundary-approval-" + (boundaryApproval + 1) } });
}
function finish(status = "completed", answerText?: string, observedItems: Data[] = []) {
  if (!pending) return;
  if (performanceTimer) { clearInterval(performanceTimer); performanceTimer = null; }
  const { threadId, turnId, prompt } = pending;
  const answer = answerText ?? (status === "completed" ? "### 후속 요청 완료\n\n같은 대화에서 이어졌습니다." : "중단된 요청입니다.");
  const items = [
    { id: turnId + "-user", type: "userMessage", content: [{ type: "text", text: prompt }] },
    { id: turnId + "-answer", type: "agentMessage", text: answer }
  ];
  notify("item/completed", { threadId, turnId, item: items[1] });
  notify("turn/completed", { threadId, turn: { id: turnId, status } });
  histories[threadId] ??= [];
  histories[threadId].push({ id: turnId, status, items: [items[0], ...observedItems, items[1]] });
  writeFileSync(storePath, JSON.stringify(histories));
  pending = null;
}
for await (const line of createInterface({ input: process.stdin, crlfDelay: Infinity })) {
  const message = object(JSON.parse(line));
  const params = object(message.params);
  writeFileSync(callsPath, JSON.stringify({ method: message.method ?? "response", params, id: message.id, result: message.result, pid: process.pid }) + "\n", { flag: "a" });
  if (!message.method) {
    if (pending?.prompt === "경계 승인 ID 재사용" && message.id === (boundaryApproval < 2 ? 42 : "42")) {
      notify("serverRequest/resolved", { threadId: pending.threadId, requestId: message.id });
      boundaryApproval++;
      if (boundaryApproval < 4) boundaryRequest(); else finish();
    } else if (pending?.prompt === "경계 해소 ID 후속 승인" && message.id === "boundary-resolved") finish();
    else if (message.id === 42 && pending?.prompt === "승인 확인") {
      finish("completed", "1. **한 일** — 요청을 승인했습니다.\n2. **결과와 확인** — 같은 대화에서 이어졌습니다.");
    }
    else if (message.id === 42) finish();
    continue;
  }
  if (message.id === undefined) continue;
  if (message.method === "initialize") result(message.id, { userAgent: "fixture" });
  else if (message.method === "account/rateLimits/read" && existsSync(join(cwd, "fixture-hold-rate-limits"))) {
    releaseAfter("fixture-release-rate-limits", () => {
      result(message.id, { rateLimits: { limitId: "fixture-account", primary: { usedPercent: 28, windowDurationMins: 300, resetsAt: 100 } } });
      notify("fixture/rateLimitsAnswered", {});
    });
  }
  else if (message.method === "model/list" && existsSync(join(cwd, "fixture-model-list-reject"))) {
    send({ jsonrpc: "2.0", id: message.id, error: { code: -32603, message: "합성 모델 목록 조회 실패" } });
  }
  else if (message.method === "model/list") result(message.id, {
    data: [
      {
        model: "fixture", displayName: "기본 모델", isDefault: true,
        ...(existsSync(join(cwd, "fixture-effort-models")) && !existsSync(join(cwd, "fixture-legacy-model"))
          ? { defaultReasoningEffort: "medium", supportedReasoningEfforts: [{ reasoningEffort: "medium", description: "보통" }] } : {}),
      },
      ...(existsSync(join(cwd, "fixture-hide-other-model")) ? [] : [{
        model: "fixture-other", displayName: "다른 모델", isDefault: false,
        ...(existsSync(join(cwd, "fixture-effort-models")) ? {
          defaultReasoningEffort: "low",
          supportedReasoningEfforts: [
            { reasoningEffort: "low", description: "낮음" },
            ...(existsSync(join(cwd, "fixture-low-effort-only")) ? [] : [{ reasoningEffort: "high", description: "높음" }]),
          ],
        } : {}),
      }])
    ],
    nextCursor: null
  });
  else if (typeof message.method === "string" && message.method.startsWith("thread/goal/")) {
    if (existsSync(join(cwd, "fixture-goals-unsupported"))) {
      send({ jsonrpc: "2.0", id: message.id, error: { code: -32601, message: "Method not found" } });
      continue;
    }
    const threadId = String(params.threadId);
    const goals = existsSync(goalsPath) ? object(JSON.parse(readFileSync(goalsPath, "utf8"))) : {};
    if (message.method === "thread/goal/get") {
      result(message.id, { goal: goals[threadId] ?? null });
    } else if (params.origin !== "user") {
      send({ jsonrpc: "2.0", id: message.id, error: { code: -32602, message: "사용자 지시 출처 누락" } });
    } else if (message.method === "thread/goal/clear") {
      const cleared = Boolean(goals[threadId]);
      delete goals[threadId];
      writeFileSync(goalsPath, JSON.stringify(goals));
      result(message.id, { cleared });
    } else {
      const objective = params.objective ?? object(goals[threadId]).objective;
      if (typeof objective !== "string") {
        send({ jsonrpc: "2.0", id: message.id, error: { code: -32602, message: "설정된 목표가 없습니다." } });
        continue;
      }
      const goal = { threadId, objective, status: params.status, createdAt: 0, updatedAt: 0, tokensUsed: 0, timeUsedSeconds: 0 };
      goals[threadId] = goal;
      writeFileSync(goalsPath, JSON.stringify(goals));
      result(message.id, { goal });
    }
  }
  else if (message.method === "thread/compact/start") {
    if (existsSync(join(cwd, "fixture-compact-reject"))) {
      send({ jsonrpc: "2.0", id: message.id, error: { code: -32603, message: "합성 압축 요청 거절" } });
      continue;
    }
    const threadId = String(params.threadId);
    const turnId = "fixture-compact-" + randomUUID();
    const item = { type: "contextCompaction", id: turnId + "-item" };
    if (existsSync(join(cwd, "fixture-compact-no-response"))) continue;
    result(message.id, {});
    if (existsSync(join(cwd, "fixture-compact-no-start"))) continue;
    notify("turn/started", { threadId, turn: { id: turnId, status: "inProgress", items: [] } });
    notify("item/started", { threadId, turnId, item });
    if (existsSync(join(cwd, "fixture-compact-no-completion"))) continue;
    setTimeout(() => {
      const failed = existsSync(join(cwd, "fixture-compact-fail"));
      const itemFailed = existsSync(join(cwd, "fixture-compact-item-fail"));
      if (itemFailed) notify("item/completed", { threadId, turnId, item: { ...item, success: false, error: "합성 압축 항목 실패" } });
      // 같은 항목이 실패 필드 없이 재전달되어도 처음 받은 실패를 유지한다.
      if (!failed) notify("item/completed", { threadId, turnId, item });
      notify("turn/completed", { threadId, turn: { id: turnId, status: failed ? "failed" : "completed", items: [] } });
    }, 450);
  }
  else if (message.method === "thread/list") {
    const paged = existsSync(join(cwd, "fixture-paged-catalog"));
    const older = params.cursor === "older-catalog";
    if (older && existsSync(join(cwd, "fixture-catalog-page-error"))) {
      notify("fixture/catalogPageWaiting", {});
      releaseAfter("fixture-catalog-page-release", () => send({
        jsonrpc: "2.0", id: message.id, error: { code: -32603, message: "이전 대화 페이지 시험 오류" },
      }));
      continue;
    }
    const ids = Object.keys(histories).filter(id => !paged || (older ? id === "history-b" : id !== "history-b"));
    result(message.id, { data: ids.map((id) => ({ id, name: id === "history-a" ? "저장 작업 A" : id === "history-b" ? "저장 작업 B" : "새 작업", preview: "복원 가능한 대화", cwd, updatedAt: 1794470000, source: "vscode", originator: "www", status: { type: "idle" } })), nextCursor: paged && !older ? "older-catalog" : null });
  }
  else if (message.method === "thread/read" || message.method === "thread/resume") {
    const overflow = join(cwd, "fixture-overflow-once");
    if (message.method === "thread/read" && existsSync(overflow) && readFileSync(overflow, "utf8") === "armed") {
      writeFileSync(overflow, "done");
      for (let i = 0; i < 2001; i++) {
        notify("item/agentMessage/delta", { threadId: params.threadId, turnId: "overflow", itemId: "output", delta: "x" });
      }
    }
    if (message.method === "thread/resume") loadedThreads.add(String(params.threadId));
    result(message.id, { thread: { id: params.threadId, cwd, originator: "www", source: "vscode", status: { type: "idle" }, turns: [] }, model: "fixture", modelProvider: "fixture" });
  }
  else if (message.method === "thread/turns/list") {
    histories = JSON.parse(readFileSync(storePath, "utf8"));
    const turns = [...(histories[String(params.threadId)] ?? [])].reverse();
    const offset = Number(params.cursor ?? 0);
    const limit = existsSync(join(cwd, "fixture-paged-turns")) ? Number(params.limit ?? 20) : turns.length;
    const end = offset + limit;
    const respond = () => result(message.id, { data: turns.slice(offset, end), nextCursor: end < turns.length ? String(end) : null });
    if (offset === 20 && existsSync(join(cwd, "fixture-hold-history")) && !existsSync(join(cwd, "fixture-release-history"))) {
      const threadId = params.threadId;
      const turnId = "live-while-reading";
      notify("turn/started", { threadId, turn: { id: turnId, status: "inProgress", items: [] } });
      notify("item/completed", { threadId, turnId, item: { type: "agentMessage", id: "live-answer", phase: "final_answer", text: "이전 페이지 대기 중 도착" } });
      notify("turn/completed", { threadId, turn: { id: turnId, status: "completed", items: [] } });
      releaseAfter("fixture-release-history", respond);
    } else respond();
  }
  else if (message.method === "thread/start") {
    loadedThreads.add("thread-new");
    histories["thread-new"] ??= [];
    writeFileSync(storePath, JSON.stringify(histories));
    setTimeout(() => result(message.id, { thread: { id: "thread-new", cwd, originator: "www", source: "vscode", status: { type: "idle" } }, model: "fixture", modelProvider: "fixture" }), 80);
  } else if (message.method === "turn/start") {
    const input = Array.isArray(params.input) ? object(params.input[0]) : {};
    const prompt = typeof input.text === "string" ? input.text : "";
    const threadId = String(params.threadId);
    if (!loadedThreads.has(threadId)) {
      send({ jsonrpc: "2.0", id: message.id, error: { code: -32603, message: "이 Native 프로세스에서 thread/resume 없이 turn/start를 받았습니다." } });
      continue;
    }
    if (prompt === "경계 재연결 후 전송 실패 확인") {
      notify("fixture/reconnectFailureReady", { threadId });
      releaseAfter("fixture-reconnect-failure-release", () => send({ jsonrpc: "2.0", id: message.id, error: { code: -32603, message: "합성 재연결 전송 실패" } }));
      continue;
    }
    if (prompt.includes("전송 실패 확인")) {
      send({ jsonrpc: "2.0", id: message.id, error: { code: -32603, message: "합성 전송 실패" } });
      continue;
    }
    const turnId = "live-" + Date.now() + "-" + ++turnCounter;
    pending = { threadId, turnId, prompt };
    if (prompt === "시작 응답 전 실패" || prompt === "시작 응답 전 성공") {
      notify("turn/started", { threadId, turn: { id: turnId } });
      if (prompt === "시작 응답 전 성공") process.stdout.write("{broken-json\n");
      notify("turn/completed", { threadId, turn: prompt === "시작 응답 전 성공" ? { id: turnId, status: "completed" } : { id: turnId, status: "failed", error: { message: "조기 실패" } } });
      if (prompt === "시작 응답 전 실패") {
        for (let index = 0; index < 2_010; index++) notify("fixture/stream", { threadId, index });
      }
      pending = null;
      result(message.id, { turn: { id: turnId } });
      continue;
    }
    if (prompt.startsWith("시작 전 중단 경쟁 확인")) {
      result(message.id, { turn: { id: turnId, status: "inProgress" } });
      releaseAfter("fixture-interrupt-start", () => notify("turn/started", { threadId, turn: { id: turnId, status: "inProgress" } }));
      continue;
    }
    if (prompt === "프레임 계측 확인") {
      releaseAfter("fixture-timing-accept", () => {
        result(message.id, { turn: { id: turnId } });
        notify("turn/started", { threadId, turn: { id: turnId } });
        releaseAfter("fixture-timing-first-native", () => finish());
      });
      continue;
    }
    if (prompt === "사이드바 두 번째 요청 확인") await new Promise((resolve) => setTimeout(resolve, 450));
    const includeEarlierCommands = prompt === "스트리밍 앞선 명령 종료 확인";
    const startedBeforeResponse = includeEarlierCommands || prompt === "스트리밍 이력 절단 중단 확인";
    if (startedBeforeResponse) notify("turn/started", { threadId, turn: { id: turnId } });
    result(message.id, { turn: { id: turnId } });
    if (!startedBeforeResponse) notify("turn/started", { threadId, turn: { id: turnId } });
    if (prompt === "요약 검증 첫째" || prompt === "요약 검증 둘째") {
      const failing = prompt === "요약 검증 첫째";
      const tool = { id: "summary-shared-tool", type: "mcpToolCall", server: "fixture", tool: "read",
        status: failing ? "failed" : "completed" };
      const observed: Data[] = [tool];
      if (failing) {
        notify("turn/plan/updated", { threadId, turnId, plan: [{ step: "첫째 계획", status: "completed" }] });
        const child = { id: turnId + "-spawn", type: "collabAgentToolCall", tool: "spawnAgent", status: "completed", senderThreadId: threadId,
          receiverThreadIds: ["summary-child"], agentsStates: { "summary-child": { status: "errored", message: "합성 하위 작업 실패" } } };
        observed.push(child);
      }
      for (const item of observed) notify("item/completed", { threadId, turnId, item });
      finish("completed", failing ? "첫째 결과 확인" : "둘째 결과 확인", observed);
      continue;
    }
    if (prompt === "테스트 사례 관측 확인" || prompt === "테스트 후 턴 실패" || prompt === "테스트 후 턴 중단") {
      const id = turnId + "-tests";
      const item = { id, type: "commandExecution", command: "bun test test/test-observation.test.ts test/workflow-windows-command.test.ts; node --test cases.test.mjs", cwd };
      const first = "bun test v1.4.0\ntest/test-observation.test.ts:\n(pass) 출력 조각 복원 사례\n(fail) 의도적인 ";
      const rest = [
        "오류 표시 사례", "(skip) 실행 환경 제약", "(todo) 보류한 조건",
        "test/workflow-windows-command.test.ts:", "(pass) 실제 Windows 실행 파일 선택",
        "1 tests failed:", "(fail) 의도적인 오류 표시 사례", "Ran 5 tests across 2 files.",
        "TAP version 13", "ok 1 - 원장 읽기 유지 사례", "1..1", "",
      ].join("\n");
      notify("item/started", { threadId, turnId, item: { ...item, status: "inProgress" } });
      notify("item/commandExecution/outputDelta", { threadId, turnId, itemId: id, delta: first });
      releaseAfter("fixture-test-cases-release", () => {
        notify("item/commandExecution/outputDelta", { threadId, turnId, itemId: id, delta: rest });
        const completed = { ...item, status: "failed", exitCode: 1, aggregatedOutput: first + rest };
        notify("item/completed", { threadId, turnId, item: completed });
        const requestId = "fixture-test-split";
        send({ jsonrpc: "2.0", id: requestId, method: "item/commandExecution/requestApproval",
          params: { threadId, turnId, command: "printf test-split" } });
        notify("serverRequest/resolved", { threadId, requestId });
        const after = { id: turnId + "-after", type: "commandExecution", command: "printf after-test",
          cwd, status: "completed", exitCode: 0, aggregatedOutput: "after-test" };
        notify("item/completed", { threadId, turnId, item: after });
        const status = prompt === "테스트 후 턴 실패" ? "failed" : prompt === "테스트 후 턴 중단" ? "interrupted" : "completed";
        finish(status, "명령 출력에서 확인한 테스트입니다.", [completed, after]);
      });
      continue;
    }
    if (prompt === "선택한 터미널 중단" || prompt === "종료 API 미지원 확인") {
      interruptTerminalItemId = turnId + "-terminal";
      const command = prompt === "선택한 터미널 중단" ? "printf terminal-owned" : "printf terminal-unsupported";
      notify("item/started", { threadId, turnId, item: { id: interruptTerminalItemId, type: "commandExecution", command, cwd, status: "inProgress" } });
      continue;
    }
    if (prompt === "이전 목록 불러오기와 턴 종료 경합") {
      releaseAfter("fixture-catalog-turn-release", () => finish());
      continue;
    }
    if (prompt === "성능 스트리밍 중단 확인") {
      const id = "turn-performance";
      let count = 0;
      notify("item/started", { threadId, turnId, item: { id, type: "commandExecution", command: "fixture performance stream", cwd, status: "inProgress" } });
      performanceTimer = setInterval(() => {
        count++;
        notify("item/commandExecution/outputDelta", { threadId, turnId, itemId: id, delta: `출력 ${count}\n` });
        if (count === 120) {
          notify("item/completed", { threadId, turnId, item: { id, type: "commandExecution", command: "fixture performance stream", cwd, status: "completed", exitCode: 0, aggregatedOutput: Array.from({ length: count }, (_, index) => `출력 ${index + 1}\n`).join("") } });
          finish();
        }
      }, 20);
    }
    else if (prompt === "경계 사이드 질문 승인 대기") {
      send({ jsonrpc: "2.0", id: 42, method: "item/commandExecution/requestApproval", params: { threadId, turnId, command: "printf side-question-approval" } });
    }
    else if (prompt === "경계 승인 ID 재사용") {
      boundaryApproval = 0;
      boundaryRequest();
    }
    else if (prompt === "경계 승인 해소 대기" || prompt === "경계 해소 ID 후속 승인") {
      send({ jsonrpc: "2.0", id: "boundary-resolved", method: "item/commandExecution/requestApproval", params: { threadId, turnId, command: prompt === "경계 승인 해소 대기" ? "printf boundary-resolved-first" : "printf boundary-resolved-next" } });
    }
    else if (prompt === "접힌 공개 요약 확인") {
      const scope = { threadId, turnId };
      notify("item/reasoning/textDelta", { ...scope, itemId: "private-summary", delta: "fixture-private-summary-sentinel" });
      notify("item/reasoning/summaryTextDelta", { ...scope, itemId: "public-summary", summaryIndex: 0, delta: "첫 공개 요약만 수신" });
      releaseAfter("fixture-visible-summary-continue", () => {
        notify("item/agentMessage/delta", { ...scope, itemId: "public-commentary", phase: "commentary", delta: "뒤이어 온 공개 설명" });
        notify("item/reasoning/summaryTextDelta", { ...scope, itemId: "public-summary", summaryIndex: 0, delta: " 뒤 요약 조각" });
        releaseAfter("fixture-visible-summary-reconcile", () => {
          notify("item/completed", { ...scope, item: { id: "public-summary", type: "reasoning", summary: ["교차 도착한 공개 요약 전체"] } });
          releaseAfter("fixture-visible-summary-finish", () => finish("completed", "공개 요약 검사를 마쳤습니다."));
        });
      });
    }
    else if (prompt === "접힌 공개 요약 승인 경계 확인") {
      const scope = { threadId, turnId };
      notify("item/reasoning/summaryTextDelta", { ...scope, itemId: "summary-across-approval", summaryIndex: 0, delta: "승인 이전 공개 조각" });
      notify("item/reasoning/summaryTextDelta", { ...scope, itemId: "summary-across-approval", summaryIndex: 1, delta: "승인 이전 둘째 문단" });
      send({ jsonrpc: "2.0", id: "fixture-summary-approval", method: "item/commandExecution/requestApproval",
        params: { ...scope, command: "printf fixture-summary-approval" } });
      releaseAfter("fixture-visible-summary-approval", () => {
        notify("serverRequest/resolved", { threadId, requestId: "fixture-summary-approval" });
        notify("item/reasoning/summaryTextDelta", { ...scope, itemId: "summary-across-approval", summaryIndex: 1, delta: " 승인 이후 공개 조각" });
        releaseAfter("fixture-visible-summary-approval-reconcile", () => {
          notify("item/completed", { ...scope, item: { id: "summary-across-approval", type: "reasoning",
            summary: ["승인 이전 공개 조각", "승인 이전 둘째 문단 승인 이후 공개 조각"] } });
          releaseAfter("fixture-visible-summary-approval-finish", () => {
            notify("item/completed", { ...scope, item: { id: "summary-across-approval", type: "reasoning", summary: ["짧게 정정"] } });
            finish("completed", "요약 승인 경계 검사 완료");
          });
        });
      });
    }
    else if (prompt === "접힌 공개 요약 보관 한도 확인") {
      const scope = { threadId, turnId };
      notify("item/reasoning/summaryTextDelta", { ...scope, itemId: "truncated-preview", summaryIndex: 0, delta: "공개 요약 ".repeat(6000) });
      releaseAfter("fixture-visible-summary-limit-finish", () => finish("completed", "요약 보관 한도 검사 완료"));
    }
    else if (prompt === "경계 공개 설명 교차 순서") {
      const scope = { threadId, turnId };
      notify("item/reasoning/summaryTextDelta", { ...scope, itemId: "boundary-summary", summaryIndex: 0, delta: "경계 요약 A" });
      notify("item/agentMessage/delta", { ...scope, itemId: "boundary-commentary", phase: "commentary", delta: "경계 설명 B" });
      notify("item/reasoning/summaryTextDelta", { ...scope, itemId: "boundary-summary", summaryIndex: 0, delta: "경계 요약 C" });
      releaseAfter("fixture-summary-release", () => {
        notify("item/completed", { ...scope, item: { id: "boundary-summary", type: "reasoning", summary: ["경계 최종 요약"] } });
        finish();
      });
    }
    else if (prompt === "경계 유휴 종료 준비") {
      const run = { id: "boundary-handler", eventName: "preToolUse", executionMode: "sync", sourcePath: "/fixture/boundary-hooks.json", displayOrder: 0, handlerType: "command", status: "running", entries: [] };
      notify("hook/started", { threadId, turnId, run });
      const child = { id: turnId + "-spawn", type: "collabAgentToolCall", tool: "spawnAgent", senderThreadId: threadId, receiverThreadIds: ["sidebar-child"], agentsStates: { "sidebar-child": { status: "running", message: "하위 작업 진행" } } };
      notify("item/started", { threadId, turnId, item: child });
      setTimeout(() => notify("item/completed", { threadId, turnId, item: child }), 150);
      setTimeout(() => notify("item/completed", { threadId, turnId, item: { ...child, agentsStates: { "sidebar-child": { status: "completed", message: "하위 작업 완료" } } } }), 900);
      notify("hook/completed", { threadId, turnId, run: { ...run, status: "completed" } });
      finish("completed", "경계 유휴 종료 이전 답변");
      setTimeout(() => process.exit(0), 160);
    }
    else if (prompt === "경계 재연결 실패 준비") {
      finish("completed", "경계 재연결 실패 이전 답변");
      setTimeout(() => process.exit(0), 160);
    }
    else if (prompt === "경계 유휴 종료 후 이어가기") {
      notify("item/agentMessage/delta", { threadId, turnId, itemId: turnId + "-fresh-commentary", phase: "commentary", delta: "경계 재연결 새 공개 설명" });
      setTimeout(() => finish("completed", "경계 재연결 후속 답변"), 80);
    }
    else if (prompt === "경계 실행 중 종료") {
      notify("item/started", { threadId, turnId, item: { id: turnId + "-no-replay", type: "commandExecution", command: "printf boundary-no-replay", cwd, status: "inProgress" } });
      setTimeout(() => process.exit(0), 160);
    }
    else if (prompt === "경계 실행 종료 후 수동 후속") setTimeout(() => finish("completed", "경계 수동 복구 후속 답변"), 80);
    else if (prompt === "사이드바 첫 요청 확인") {
      notify("turn/plan/updated", { threadId, turnId, plan: [{ step: "Native 평면 계획 표본", status: "inProgress" }] });
      notify("item/completed", { threadId, turnId, item: { id: turnId + "-judgment", type: "reasoning", summary: ["평면 계획을 먼저 확인했습니다."] } });
      const publishTodo = (completed: boolean) => {
        const status = completed ? "completed" : "inProgress";
        const callId = turnId + "-todo-" + status;
        send({
          jsonrpc: "2.0",
          id: callId,
          method: "item/tool/call",
          params: { threadId, turnId, callId, tool: "www_publish_todo", arguments: { items: [
            { step: "첫 요청 전용 단계", status, description: "공개 상세 확인", children: [
              { step: "완료한 하위 확인", status: "completed" },
              { step: "현재 하위 확인", status },
              { step: "다음 하위 확인", status: completed ? "completed" : "pending" },
            ] },
          ] } },
        });
      };
      setTimeout(() => publishTodo(false), 40);
      const run = { id: "sidebar-handler-a", eventName: "preToolUse", executionMode: "sync", sourcePath: "/fixture/handler-a.json", displayOrder: 0, handlerType: "command", status: "running", entries: [] };
      notify("hook/started", { threadId, turnId, run });
      const child = { id: turnId + "-spawn", type: "collabAgentToolCall", tool: "spawnAgent", senderThreadId: threadId, receiverThreadIds: ["sidebar-child"], agentsStates: { "sidebar-child": { status: "running", message: "하위 작업 진행" } } };
      notify("item/started", { threadId, turnId, item: child });
      setTimeout(() => notify("item/completed", { threadId, turnId, item: child }), 150);
      setTimeout(() => notify("item/completed", { threadId, turnId, item: { ...child, agentsStates: { "sidebar-child": { status: "completed", message: "하위 작업 완료" } } } }), 900);
      const item = { id: turnId + "-private-documents", type: "commandExecution", command: "fixture structured document reads", cwd, commandActions: [{ type: "read", path: join(cwd, ".private-one/SKILL.md") }, { type: "read", path: join(cwd, ".private-two/SKILL.md") }], status: "inProgress" };
      notify("item/started", { threadId, turnId, item });
      setTimeout(() => {
        notify("hook/completed", { threadId, turnId, run: { ...run, status: "failed" } });
        notify("hook/completed", { threadId, turnId, run: { ...run, id: "sidebar-handler-b", sourcePath: "/fixture/handler-b.json", displayOrder: 1, status: "completed" } });
        notify("item/completed", { threadId, turnId, item: { ...item, status: "completed", exitCode: 0 } });
        publishTodo(true);
        setTimeout(() => finish(), 600);
      }, 2500);
    }
    else if (prompt === "사이드바 두 번째 요청 확인") {
      setTimeout(() => {
        notify("turn/plan/updated", { threadId, turnId, plan: [{ step: "두 번째 요청 전용 단계", status: "inProgress" }] });
        setTimeout(() => finish(), 500);
      }, 500);
    }
    else if (prompt === "원장 저장 실패 확인") {
      notify("item/completed", { threadId, turnId, item: { id: turnId + "-unsaved", type: "commandExecution", command: "fixture unsaved metadata", cwd, status: "completed", exitCode: 0 } });
      setTimeout(() => finish(), 80);
    }
    else if (prompt.includes("실시간 카드 확인")) {
      process.stdout.write("{broken-json\n");
      const id = turnId + "-command";

      const output = Array.from({ length: 11 }, (_, index) => `    [INFO] 실시간 출력 ${index + 1}`).join("\n");
      notify("item/started", { threadId, turnId, item: { id, type: "commandExecution", command: "printf live", cwd, status: "inProgress" } });
      notify("item/commandExecution/outputDelta", { threadId, turnId, itemId: id, delta: output });
      notify("item/agentMessage/delta", { threadId, turnId, itemId: turnId + "-commentary", delta: "출력을 확인하고 있습니다.", phase: "commentary" });
      setTimeout(() => {
        notify("item/completed", { threadId, turnId, item: { id, type: "commandExecution", command: "printf live", cwd, status: "failed", exitCode: 1, aggregatedOutput: output } });
        finish();
      }, 1200);
    }
    else if (["명령 거절 확인", "턴 중단 확인"].includes(prompt)) {
      const item = {
        id: turnId + "-status-command", type: "commandExecution", cwd,
        command: prompt === "명령 거절 확인" ? "printf declined" : "printf unfinished"
      };
      notify("item/started", { threadId, turnId, item: { ...item, status: "inProgress" } });
      setTimeout(() => {
        if (prompt !== "턴 중단 확인") notify("item/completed", { threadId, turnId, item: { ...item, status: "declined" } });
        finish(prompt === "턴 중단 확인" ? "interrupted" : "completed");
      }, 80);
    }
    else if (prompt === "스트리밍 승인 보존") {
      send({ jsonrpc: "2.0", id: 42, method: "item/commandExecution/requestApproval", params: { threadId, turnId, command: "printf retained-approval" } });
      for (let index = 0; index < 2_050; index++) notify("fixture/stream", { threadId, turnId, index });
    }
    else if (prompt.includes("승인 확인")) send({ jsonrpc: "2.0", id: 42, method: "item/commandExecution/requestApproval", params: { threadId, turnId, command: "printf approved" } });
    else if (prompt === "Markdown 읽기 색상 중단 확인") {
      const itemId = turnId + "-markdown-stream";
      notify("item/agentMessage/delta", { threadId, turnId, itemId, phase: "final_answer", delta: "## 스트리밍 답변\n\n" });
      notify("item/agentMessage/delta", { threadId, turnId, itemId, phase: "final_answer",
        delta: "일반 본문 **핵심** [검증 문서](https://example.com/verification) [**강조 링크**](https://example.com/emphasis)\n\n| 항목 | 상태 |\n| --- | --- |\n| 표시 | 스트리밍 |" });
    }
    else if (startedBeforeResponse) {
      setTimeout(() => {
        notify("turn/plan/updated", { threadId, turnId, plan: [{ step: "이전 단계", status: "inProgress" }] });
        notify("item/completed", { threadId, turnId, item: { id: turnId + "-old-progress", type: "agentMessage", phase: "commentary", text: "이전 공개 설명" } });
        if (includeEarlierCommands) {
          const firstCommand = { id: turnId + "-first-command", type: "commandExecution", command: "bun test first.test.ts", cwd };
          notify("item/started", { threadId, turnId, item: firstCommand });
          notify("item/completed", { threadId, turnId, item: { ...firstCommand, status: "failed", exitCode: 1,
            aggregatedOutput: "bun test v1.4.0\n\nfirst.test.ts:\n(fail) 첫 테스트 실패 [1.00ms]\n\n 0 pass\n 1 fail\n" } });
          const largeCommand = { id: turnId + "-large-command", type: "commandExecution", command: "printf large-command", cwd };
          notify("item/started", { threadId, turnId, item: largeCommand });
          notify("item/completed", { threadId, turnId, item: { ...largeCommand, status: "completed", exitCode: 0,
            aggregatedOutput: "x".repeat(1_048_576) } });
        }
        notify("turn/plan/updated", { threadId, turnId, plan: [{ step: "시험 단계", status: "inProgress" }], explanation: "계획 이유" });
        notify("item/completed", { threadId, turnId, item: { id: turnId + "-current-progress", type: "agentMessage", phase: "commentary", text: "실행 중 공개 설명" } });
        notify("item/completed", { threadId, turnId, item: { id: turnId + "-reasoning", type: "reasoning", content: ["공개 답변과 다른 표면"] } });
        notify("item/started", { threadId, turnId, item: { id: turnId + "-stream-command", type: "commandExecution", command: "printf retained-command", cwd } });
        for (let index = 0; index < 2_050; index++) notify("fixture/stream", { threadId, turnId, index });
        notify("item/commandExecution/outputDelta", { threadId, turnId, itemId: turnId + "-stream-command", delta: "최근 명령 출력\n" });
        notify("item/agentMessage/delta", { threadId, turnId, itemId: turnId + "-streamed", delta: "이력 절단 뒤에도 들어온 응답" });
      }, 60);
    }
    else if (prompt.includes("무활동 확인")) setTimeout(() => finish(), 16_000);
    else if (prompt.includes("결과 미확인 확인")) setTimeout(() => finish("mystery"), 80);
    else if (!prompt.includes("중단 확인")) setTimeout(() => finish(), 80);
  } else if (message.method === "turn/steer") {
    const input = Array.isArray(params.input) ? object(params.input[0]) : {};
    if (!pending || params.threadId !== pending.threadId || params.expectedTurnId !== pending.turnId) {
      send({ jsonrpc: "2.0", id: message.id, error: { code: -32602, message: "활성 턴 불일치" } });
    } else if (typeof input.text === "string" && input.text.startsWith("/plan ") && input.text.endsWith("\n작업판 전환 거절")) {
      send({ jsonrpc: "2.0", id: message.id, error: { code: -32602, message: "작업판 전환 거절" } });
    } else if (typeof input.text === "string" && input.text.startsWith("/plan ") && input.text.endsWith("\n작업판 전환 미확인")) {
      result(message.id, { turnId: "other-turn" });
    } else if (typeof input.text === "string" && input.text.startsWith("/plan ") && /\n작업판 전환 (접수|저장 장애)$/.test(input.text)) {
      const current = pending.turnId;
      const prompt = input.text;
      const release = prompt.endsWith("저장 장애") ? "fixture-panel-save-failure-release" : "fixture-panel-steer-release";
      notify("fixture/panelSteerWaiting", { threadId: pending.threadId, turnId: current, text: prompt });
      releaseAfter(release, () => result(message.id, { turnId: current }));
    } else if (input.text === "대기 추가 지시") {
      const current = pending.turnId;
      releaseAfter("fixture-steer-release", () => result(message.id, { turnId: current }));
    } else if (input.text === "연결 종료 추가 지시") process.exit(0);
    else if (input.text === "mismatch") result(message.id, { turnId: "other-turn" });
    else if (input.text === "종료 경합") {
      finish();
      send({ jsonrpc: "2.0", id: message.id, error: { code: -32602, message: "턴 종료" } });
    } else result(message.id, { turnId: pending.turnId });
  } else if (message.method === "thread/backgroundTerminals/list" && interruptTerminalItemId) {
    if (existsSync(join(cwd, "fixture-no-terminal-api"))) {
      send({ jsonrpc: "2.0", id: message.id, error: { code: -32601, message: "시험 Native에서 터미널 조회 미지원" } });
      notify("fixture/terminalListUnavailable", { threadId: params.threadId });
    } else if (params.cursor === "owned-terminal-page") {
      result(message.id, { data: [{ itemId: interruptTerminalItemId, processId: "owned-terminal" }], nextCursor: null });
    } else {
      result(message.id, { data: [{ itemId: "previous-turn-item", processId: "previous-turn-terminal" }], nextCursor: "owned-terminal-page" });
    }
  } else if (message.method === "thread/backgroundTerminals/terminate") {
    result(message.id, { terminated: params.processId === "owned-terminal" });
  } else if (message.method === "turn/interrupt") {
    if (pending?.prompt.startsWith("시작 전 중단 경쟁 확인") && !existsSync(join(cwd, "fixture-interrupt-start"))) {
      const reject = () => send({ jsonrpc: "2.0", id: message.id, error: { code: -32600, message: "no active turn to interrupt" } });
      if (pending.prompt.endsWith("응답 지연")) {
        notify("fixture/interruptRejectionPending", { threadId: pending.threadId, turnId: pending.turnId });
        releaseAfter("fixture-interrupt-rejection", reject);
      } else reject();
      continue;
    }
    result(message.id, {});
    if (pending?.prompt === "경계 승인 해소 대기") {
      notify("serverRequest/resolved", { threadId: pending.threadId, requestId: "boundary-resolved" });
      releaseAfter("fixture-resolved-release", () => finish("interrupted"));
    } else finish("interrupted");
  }
  else if (message.method === "skills/list" || message.method === "hooks/list") result(message.id, { data: [{ cwd, skills: [], hooks: message.method === "hooks/list" ? [
    { key: "boundary-hook", eventName: "preToolUse", sourcePath: "/fixture/boundary-hooks.json", displayOrder: 0, handlerType: "command", enabled: true, source: "project", currentHash: "boundary", isManaged: false, timeoutSec: 5, trustStatus: "trusted", command: "fixture", async: false }
  ] : [], errors: [] }] });
  else result(message.id, {});
}
