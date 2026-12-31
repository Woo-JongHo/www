/**
 * 선택한 대화의 명령 관측을 요청별로 묶고 본문과 상단의 TEST 링크를 판정한다.
 * @architecture arch.chat.workspace
 * @implements RESP-CHAT-WORKSPACE
 */
import { conversationKey } from "../chat/model/chat-state";
import type { Block, Projection } from "../chat/model/projection";

export function isTestRun(block: Block): block is Extract<Block, { kind: "command" }> {
  if (block.kind !== "command") return false;
  if (block.testObservation?.recognized) return true;
  const shell = block.command.match(/^\s*(?:\S*\/)?(?:bash|zsh|sh)\s+-l?c\s+(["'])([\s\S]*)\1\s*$/);
  // 인용한 인수나 이스케이프한 구분자는 새 명령을 시작하지 않는다.
  const commands = (shell?.[2] ?? block.command).replace(/\\[\s\S]|'[^']*(?:'|$)|"(?:\\[\s\S]|[^"\\])*(?:"|$)/g, "_");
  return /(?:^|[;&|\n])\s*(?:bun(?:\s+run)?\s+test|npm\s+(?:run\s+)?test|node\s+--test)(?=\s|$|[;&|>])/.test(commands);
}

const REQUEST_LABEL_LIMIT = 80;

type TestRequest = { turnId: string; label: string; commands: Extract<Block, { kind: "command" }>[] };

export function testRequestsFor(
  blocks: readonly Block[],
  threadId: string | null,
  visibleTurnId: string | null,
  pending: boolean,
  working = false,
): TestRequest[] {
  const currentTurnId = pending ? null : visibleTurnId;
  const requests = new Map<string, TestRequest>();
  const prompts = new Map<string, string>();
  for (const block of blocks) {
    if (block.kind === "user" && block.threadId === threadId && block.turnId && !block.steerStatus) {
      prompts.set(block.turnId, block.text.trim());
    }
  }
  for (const block of blocks) {
    if (!isTestRun(block) || !block.turnId || block.threadId !== threadId) continue;
    let request = requests.get(block.turnId);
    if (!request) {
      const prompt = prompts.get(block.turnId);
      request = { turnId: block.turnId, label: prompt ? (prompt.length > REQUEST_LABEL_LIMIT ? `${prompt.slice(0, REQUEST_LABEL_LIMIT - 1)}…` : prompt) : `요청 ${requests.size + 1}`, commands: [] };
      requests.set(block.turnId, request);
    }
    request.commands.push(block);
  }
  const observed = [...requests.values()].reverse().map(request => ({
    ...request,
    label: `${request.turnId === currentTurnId ? "최근 요청" : "이전 요청"} · ${request.label}`,
  }));
  if (pending) observed.unshift({ turnId: "__pending__", label: "최근 요청 · 관측 결과 확인 중", commands: [] });
  else if (currentTurnId && !requests.has(currentTurnId)) observed.unshift({
    turnId: currentTurnId,
    label: working ? "최근 요청 · 실행 중" : "최근 요청 · 관측 결과 없음",
    commands: [],
  });
  return observed;
}

interface LinkContext {
  projection: Pick<Projection, "threadId" | "terminalTurns">;
  threadId: string | null;
  visibleTurnId: string | null;
  working: boolean;
  summaryBlocked: boolean;
}

export function testLinksFor(
  testRequests: readonly TestRequest[],
  { projection, threadId, visibleTurnId, working, summaryBlocked }: LinkContext,
) {
  const eligible = new Set(testRequests.filter(request =>
    threadId && projection.threadId === threadId && request.commands.length > 0
    && projection.terminalTurns.get(conversationKey(threadId, request.turnId)) === "completed"
    && !(working && request.turnId === visibleTurnId)
  ).map(request => request.turnId));

  // 본문 링크는 성공한 턴에만, 상단 상태 링크는 실패·중단한 최근 턴에도 제공한다.
  const showTestSummary = !summaryBlocked && !!threadId && projection.threadId === threadId;
  const terminalStatus = threadId && visibleTurnId
    ? projection.terminalTurns.get(conversationKey(threadId, visibleTurnId)) : undefined;
  const testLinkTurn = showTestSummary && !working && visibleTurnId
    && (terminalStatus === "completed" || terminalStatus === "failed" || terminalStatus === "interrupted")
    && testRequests.some(request => request.turnId === visibleTurnId && request.commands.length > 0)
    ? visibleTurnId : null;
  return { eligible, showTestSummary, testLinkTurn };
}

type TestObservation = NonNullable<Extract<Block, { kind: "command" }>["testObservation"]>;

export function hasTestCases(commands: TestRequest["commands"]): boolean {
  return commands.some(({ testObservation }) => testObservation && (testObservation.cases.length || testObservation.omitted));
}

export function summarizeTestRuns(runs: readonly (TestObservation | undefined)[]): string | undefined {
  if (!runs.length) return undefined;
  let missing = 0;
  const testCounts = { passed: 0, failed: 0, skipped: 0, todo: 0, omitted: 0 };
  for (const testObservation of runs) {
    if (!testObservation || !(testObservation.summary || testObservation.cases.length || testObservation.omitted)) {
      missing++;
      continue;
    }
    if (testObservation.summary) {
      testCounts.passed += testObservation.summary.passed;
      testCounts.failed += testObservation.summary.failed;
      testCounts.skipped += testObservation.summary.skipped;
      testCounts.todo += testObservation.summary.todo;
    } else for (const { status } of testObservation.cases) testCounts[status] += 1;
    testCounts.omitted += testObservation.omitted;
  }
  if (missing === runs.length) return "테스트 결과 출력 미수집";
  return [
    missing || runs.some(run => run?.partial) ? "부분 결과" : "",
    missing ? `명령 ${missing}개 출력 미수집` : "",
    `테스트 결과 통과 ${testCounts.passed}개`,
    `실패 ${testCounts.failed}개`,
    testCounts.skipped > 0 ? `건너뜀 ${testCounts.skipped}개` : "",
    testCounts.todo > 0 ? `TODO ${testCounts.todo}개` : "",
    testCounts.omitted > 0 ? `표시 한도 초과 ${testCounts.omitted}개` : ""
  ].filter(Boolean).join(" · ");
}
