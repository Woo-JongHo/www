/** @verifies RESP-CHAT-WORKSPACE */
import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import type { NativeSessionSummary } from "../src/contracts/model/session";
import { useConversationProjection } from "../src/workspace/selection/use-conversation-projection";
import { useSelection } from "../src/workspace/selection/use-selection";
import { tabCloseState } from "../src/workspace/use-workspace-tab";

test("탭 닫기 사유는 압축·준비·실행·승인·복원 순이며 이전 대화의 초안도 보호한다", () => {
  const idle = {
    compacting: false, sending: false, switching: false, working: false, approvals: 0,
    failed: false, hasDraft: false, hasOtherDraft: () => false,
  };
  const blocked = { ...idle, failed: true, hasDraft: true, approvals: 1 };
  expect(tabCloseState({ ...blocked, compacting: true, sending: true }).reason).toContain("압축");
  expect(tabCloseState({ ...blocked, switching: true, working: true }).reason).toContain("준비");
  expect(tabCloseState({ ...blocked, working: true }).reason).toContain("실행");
  expect(tabCloseState(blocked).reason).toContain("승인");
  expect(tabCloseState({ ...blocked, approvals: 0 }).reason).toContain("복원");
  expect(tabCloseState({ ...idle, hasOtherDraft: () => true }).allowed).toBe(false);
  expect(tabCloseState(idle)).toEqual({ allowed: true });
});

const session: NativeSessionSummary = {
  id: "tab", title: "현재 대화", threadId: "thread", busy: true, approvalCount: 1, failed: false,
  connectionGeneration: 3, transport: "connected", activeTurnId: "turn", turnStarting: false,
  interrupting: false, compaction: { state: "idle" },
  workspace: {
    name: "프로젝트", path: "/repo", branch: null, changes: 0, workspaceKey: "repo",
    selectionEpoch: 1, processEpoch: "host", sessionId: "tab",
  },
};

function observe(generation: number) {
  const latest = { current: session };
  function View() {
    const selection = useSelection();
    const { threadId, workspace } = session;
    selection.liveConnection.current = generation;
    selection.transition.selectionRef.current = workspace;
    selection.transition.threadRef.current = threadId;
    const shown = useConversationProjection(session, latest, { ...selection, threadId, workspace }, [], false);
    latest.current = { ...session, activeTurnId: "next", approvalCount: 0 };
    const sent = shown.currentSendInput();
    return <span>{[shown.sameSession, shown.visibleTurnId, shown.chatInput.approvals, sent.input.turnId, sent.input.approvals].join("/")}</span>;
  }
  return renderToStaticMarkup(<View/>);
}

test("현재 연결의 전송은 화면을 그린 뒤 도착한 턴을 반영하며 오래된 연결의 승인과 턴은 버린다", () => {
  expect(observe(3)).toBe("<span>true/turn/1/next/0</span>");
  expect(observe(4)).toBe("<span>false//0//0</span>");
});
