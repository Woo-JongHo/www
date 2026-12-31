/**
 * TEST 화면의 대상·스크롤·복귀 위치를 탭별로 소유하고 전환 중 만료되는 대상을 차단한다.
 * @moduleApi
 * @architecture arch.chat.workspace
 * @implements RESP-CHAT-WORKSPACE
 */
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject } from "react";
import { projectWorkPanel, workVerificationState } from "../work-panel/model/work-panel";
import type { AppEvent, SelectionRef, WorkspaceView } from "../shared";
import type { Block, Projection } from "../chat/model/projection";
import { hasTestCases, summarizeTestRuns, isTestRun, testLinksFor, testRequestsFor } from "./requests";

interface VerificationInput {
  selection: {
    threadId: string | null;
    switching: boolean;
    matchesSelection(value: SelectionRef): boolean;
    transition: { selectionRef: RefObject<SelectionRef | null>; threadRef: RefObject<string | null> };
  };
  readEvidence(selection: SelectionRef, thread: string, work: string, attempt: string, path: string): Promise<string>;
  events: readonly AppEvent[];
  projection: Pick<Projection, "blocks" | "threadId" | "terminalTurns">;
  visibleTurnId: string | null;
  activeBlocks: readonly Block[];
  working: boolean;
  sending: boolean;
  pending: boolean;
  compacting: boolean;
  view: WorkspaceView;
  setView(view: WorkspaceView): void;
  scroll: { rememberTranscript(): void; revealCommand(id: string): void };
  agentToggleRef: RefObject<HTMLButtonElement | null>;
  promptInput: RefObject<HTMLTextAreaElement | null>;
}

export function useVerification({
  selection, events, projection, visibleTurnId, activeBlocks, working, sending, pending, compacting,
  view, setView, readEvidence, scroll, agentToggleRef, promptInput,
}: VerificationInput) {
  const { threadId, switching, matchesSelection, transition: { selectionRef, threadRef } } = selection;
  const testHeading          = useRef<HTMLHeadingElement>(null) ;
  const [testWorkScope, setTestWorkScope] = useState<{ selection: SelectionRef; threadId: string; workId: string } | null>(null);
  type TurnTarget = { selection: SelectionRef; threadId: string; turnId: string; trigger: HTMLButtonElement; fromStatus: boolean };
  const [turnTarget, setTurnTarget] = useState<TurnTarget | null>(null);
  const testScroll = useRef<{ target: TurnTarget; top: number } | null>(null);
  const testPanel = useRef<HTMLElement>(null);
  const [testTurnId, setTestTurnId] = useState<string | null>(null);
  useEffect(() => setTestTurnId(null), [threadId]);
  const testOrigin = useRef<{ view: WorkspaceView; trigger: HTMLButtonElement } | null>(null)               ;

  const linkedWork          = useMemo(() => projectWorkPanel(events, threadId), [events, threadId])         ;
  const workVerification = useMemo(() => workVerificationState(linkedWork, sending || pending), [linkedWork, sending, pending]);
  const { checking: verificationPending, complete: verificationComplete } = workVerification;
  const testWorkDetail = testWorkScope && !switching && testWorkScope.threadId === threadId
    && matchesSelection(testWorkScope.selection) && linkedWork?.detail?.workId === testWorkScope.workId
    ? linkedWork.detail : null;
  const testRequests = useMemo(() => testRequestsFor(projection.blocks, projection.threadId, visibleTurnId, pending, working),
    [projection.blocks, projection.threadId, visibleTurnId, pending, working]);
  const summaryBlocked = switching || compacting || sending || pending;
  const { eligible, showTestSummary, testLinkTurn } = useMemo(() => testLinksFor(testRequests, {
    projection, threadId, visibleTurnId, working, summaryBlocked,
  }), [testRequests, projection.threadId, projection.terminalTurns, threadId, visibleTurnId, working, summaryBlocked]);

  const validTarget = (target: TurnTarget) => !switching && !pending
    && matchesSelection(target.selection) && target.threadId === threadId && threadRef.current === threadId
    && (target.fromStatus ? target.turnId === testLinkTurn : eligible.has(target.turnId));
  const currentTargetValid = useRef(validTarget);
  useLayoutEffect(() => {
    currentTargetValid.current = validTarget;
  });
  const strictRequest = turnTarget && validTarget(turnTarget)
    ? testRequests.find(request => request.turnId === turnTarget.turnId) : undefined;

  useLayoutEffect(() => {
    if (!turnTarget || (view === "tests" && strictRequest)) return;
    setTurnTarget(null);
    testOrigin.current = null;
    testScroll.current = null;
    if (view === "tests") setView("chat");
  }, [turnTarget, view, strictRequest]);

  const selectedTestRequest = turnTarget ? strictRequest : pending ? testRequests[0] : testRequests.find(request => request.turnId === testTurnId)
    ?? testRequests.find(request => request.turnId === visibleTurnId) ?? testRequests[0];
  const testCommands = selectedTestRequest?.commands ?? [];
  const recentTestCommands = activeBlocks.filter(isTestRun);

  const testSummary = pending ? undefined
    : summarizeTestRuns(recentTestCommands.map(command => command.testObservation));

  const openTestOutput = (id: string) => {
    setView("chat");
    scroll.revealCommand(id);
  };
  const focusTestHeading = () => requestAnimationFrame(() => testHeading.current?.focus());
  const openTurnTests = (turnId: string, trigger: HTMLButtonElement, fromStatus = false) => {
    const selection = selectionRef.current;
    if (!selection || !threadId || view !== "chat") return;
    const target = { selection, threadId, turnId, trigger, fromStatus };
    if (!validTarget(target) || !trigger.checkVisibility()) return;
    scroll.rememberTranscript();
    testOrigin.current = null;
    setTestWorkScope(null);
    setTestTurnId(null);
    setTurnTarget(target);
    setView("tests");
    requestAnimationFrame(() => {
      if (!currentTargetValid.current(target)) return;
      testHeading.current?.focus({ preventScroll: true });
      const saved = testScroll.current;
      if (saved && saved.target.trigger === trigger && saved.target.turnId === turnId
        && matchesSelection(saved.target.selection) && saved.target.threadId === threadId && testPanel.current) {
        testPanel.current.scrollTop = saved.top;
      }
    });
  };
  const openTests = (trigger: HTMLButtonElement) => {
    setTurnTarget(null);
    testOrigin.current = { view, trigger };
    const detail = linkedWork?.detail;
    if (!hasTestCases(recentTestCommands) && !pending && !switching && detail?.verification?.runs.length) {
      openWorkVerification(detail.workId, trigger);
      return;
    }
    setTestWorkScope(null);
    setTestTurnId(null);
    setView("tests");
    focusTestHeading();
  };
  const openWorkVerification = (workId: string, trigger: HTMLButtonElement) => {
    const selection = selectionRef.current;
    if (!selection || !threadId || switching || linkedWork?.detail?.workId !== workId) return;
    if (view !== "tests") testOrigin.current = { view, trigger };
    setTurnTarget(null);
    setTestWorkScope({ selection, threadId, workId });
    setView("tests");
    focusTestHeading();
  };
  const closeTests = () => {
    if (turnTarget) {
      testScroll.current = { target: turnTarget, top: testPanel.current?.scrollTop ?? 0 };
      setTurnTarget(null);
      setView("chat");
      requestAnimationFrame(() => {
        if (currentTargetValid.current(turnTarget) && turnTarget.trigger.checkVisibility()) {
          turnTarget.trigger.focus({ preventScroll: true });
        }
      });
      return;
    }
    const origin = testOrigin.current;
    testOrigin.current = null;
    setTestWorkScope(null);
    setView(origin?.view ?? "chat");
    requestAnimationFrame(() => {
      if (origin?.trigger.checkVisibility()) origin.trigger.focus();
      else if (origin && origin.view !== "chat") agentToggleRef.current?.focus();
      else promptInput.current?.focus();
    });
  };

  const readArtifact = async (attemptId: string, path: string) => {
    if (!testWorkScope) throw new Error("선택한 대화에서 작업 검증을 확인할 수 없습니다.");
    const { selection, threadId, workId } = testWorkScope;
    const content = await readEvidence(selection, threadId, workId, attemptId, path);
    if (!matchesSelection(selection) || threadRef.current !== threadId) throw new Error("선택한 대화가 변경되었습니다.");
    return content;
  };

  return {
    eligible, showTestSummary, testLinkTurn, testSummary, workVerification,
    openTurnTests, openTests, openWorkVerification,
    resetRequest: () => setTestTurnId(null),
    panel: {
      visible: view === "tests" && (!turnTarget || !!strictRequest),
      testPanel, testHeading, testWorkScope, testWorkDetail, turnTarget, linkedWork, switching,
      pending, working, verificationPending, verificationComplete, testRequests, selectedTestRequest, testCommands,
      openWorkVerification, openTestOutput, closeTests, readArtifact,
      selectRequest: setTestTurnId,
      showRecent() { setTestWorkScope(null); focusTestHeading(); },
    },
  };
}
