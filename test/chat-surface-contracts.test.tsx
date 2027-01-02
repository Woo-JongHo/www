/** @verifies RESP-CHAT-WORKSPACE */
import { expect, test } from "bun:test";
import { renderToStaticMarkup as render } from "react-dom/server";
import { SideQuestionView } from "../src/chat/commands/command-view";
import { ChatComposer } from "../src/chat/composer/composer";
import { ChatAttachmentPreview } from "../src/chat/composer/composer-view";
import { FailedRequest } from "../src/chat/composer/failed-request";
import { chatStatus } from "../src/chat/model/chat-status";
import { conversationKey } from "../src/chat/model/chat-state";
import type { Block } from "../src/chat/model/projection";
import { resultAnchors, transcriptProcessRows } from "../src/chat/transcript/rows";
import { preparationTrace, workTimes } from "../src/chat/transcript/timing";
import type { AppEvent } from "../src/contracts/model/events";

function unexpected(): never { throw Error("첫 화면에서 사용자 요청이 발생했습니다."); }

test("같은 턴 ID가 다른 대화에 있어도 작업 묶음과 완료 답변의 귀속은 분리한다", () => {
  const step = (id: string, threadId: string): Block => ({
    id, threadId, turnId: "t", kind: "explanation", source: "commentary", text: id, streaming: false,
  });
  const answer: Block = { id: "done", threadId: "a", turnId: "t", kind: "answer", text: "완료", streaming: false };
  const last = step("3", "b");
  const blocks = [step("1", "a"), step("2", "a"), last, answer, { ...answer, id: "pending", streaming: true }];
  const rows = transcriptProcessRows(blocks);
  expect(rows.map(row => row.process?.map(block => block.id))).toEqual([["1", "2"], ["3"], undefined, undefined]);
  const split = transcriptProcessRows([step("1", "a"), answer, step("2", "a"), last]);
  expect(split.map(row => row.block.id)).toEqual(["1", "done", "2", "3"]);
  const anchors = resultAnchors(blocks, new Map([[conversationKey("a", "t"), "completed"], [conversationKey("b", "t"), "failed"]]));
  expect(anchors.get(answer)?.turn).toBe("completed");
  expect(anchors.get(last)?.turn).toBe("failed");
  expect(anchors.size).toBe(2);
});

test("역전된 완료 시각과 저장 이력은 현재 턴의 소요 시간과 준비 추적을 바꾸지 않는다", () => {
  const turn = (seq: number, method: string, at: string): AppEvent => ({
    seq, method, at, kind: "notification", params: { threadId: "a", turn: { id: "t" } },
  });
  const start = turn(1, "turn/started", "2026-12-29T00:01:00Z");
  const early = turn(2, "turn/completed", "2026-12-29T00:00:00Z");
  const done  = turn(3, "turn/completed", "2026-12-29T00:02:12Z");
  expect(workTimes([start, early, done]).get(conversationKey("a", "t"))).toBe("1m 12s");
  const accepted = { ...done, method: "turn/startAccepted", params: { threadId: "a", turnId: "t", requestStartedMs: 50 } };
  const other    = { ...done, params: { ...accepted.params, threadId: "b", requestStartedMs: 80, requestEndedMs: 90 } };
  const ended    = { ...early, params: { threadId: "a", turnId: "t", requestEndedMs: 3_732_050 } };
  const times    = workTimes([start, ended, accepted, other]);
  expect(times.get(conversationKey("a", "t"))                         ).toBe("1h 2m 12s") ;
  expect(times.get(conversationKey("b", "t"))                         ).toBe("<1s"      ) ;
  expect(workTimes([start, early, { ...done, historical: true }]).size).toBe(0          ) ;
  expect(workTimes([start, accepted]).size                            ).toBe(0          ) ;
  expect(workTimes([done]).size                                       ).toBe(0          ) ;
  expect(workTimes([start, accepted, done]).size).toBe(0);
  expect(workTimes([start, done, accepted]).size).toBe(0);
  expect(workTimes([start, { ...done, params: ended.params }]).size).toBe(0);
  const observed = { ...done, params: { ...accepted.params, requestStartedMs: 3_731_000, requestEndedMs: 3_732_050 } };
  expect(workTimes([observed]).get(conversationKey("a", "t"))).toBe("1s");
  expect(workTimes([observed, accepted]).get(conversationKey("a", "t"))).toBe("1h 2m 12s");
  const uncertain = { ...observed, params: { ...observed.params, requestStartedMs: undefined } };
  expect(workTimes([start, uncertain]).size).toBe(0);
  expect(workTimes([accepted, uncertain]).get(conversationKey("a", "t"))).toBe("1h 2m 12s");
  const forward = { ...done, params: { ...accepted.params, requestEndedMs: 2_050 } };
  expect(workTimes([start, forward]).get(conversationKey("a", "t"))).toBe("2s");
  const delayed = { ...forward, params: { ...forward.params, receivedAtMs: 12_050 } };
  expect(workTimes([start, delayed]).get(conversationKey("a", "t"))).toBe("2s");
  const timing = (seq: number, traceId: string, elapsedMs: number): AppEvent => ({
    ...start, seq, method: "diagnostics/timing", params: { threadId: "a", traceId, elapsedMs, phase: "request", status: "started", source: "www" },
  });
  const current = timing(5, "new", 4);
  const interleaved = [timing(3, "new", 1), timing(4, "old", 2), current];
  expect(preparationTrace(interleaved, 3).map(item => item.elapsedMs)).toEqual([1, 4]);
  expect(preparationTrace(interleaved, Infinity)).toEqual([]);
  expect(preparationTrace(interleaved, NaN)).toEqual([]);
  expect(preparationTrace([timing(3, "new", 1), timing(4, "old", 2), current,
    timing(6, "broken", NaN), { ...timing(7, "saved", 8), historical: true }], 4)).toEqual([{ threadId: "a", traceId: "new", elapsedMs: 4, phase: "request", status: "started", source: "www" }]);
});

test("승인 대기 중 일반 지시와 사이드 질문의 전송 가능 여부를 구별한다", () => {
  const status = chatStatus({
    sending: false, switching: false, working: true, turn: "running", turnId: "t", transport: "connected", interrupt: "idle", approvals: 1,
  });
  const composer = (text: string, blocked = false) => render(<ChatComposer active
    snapshot={{ text, revision: 1 }} inputRef={{ current: null }} onDraft={unexpected}
    images={[]} imageReading={false} onImage={unexpected} onRemoveImage={unexpected}
    onSubmit={unexpected} onInterrupt={unexpected} status={status} disabled={false} blocked={blocked}
    sending={false} working interruptPending={false} notice="" startedAt={null} lastActivityAt={null}
  />);
  expect(composer("첨부")).toContain('accept="image/png,image/jpeg,image/webp"');
  expect(composer("그대로 진행")).toContain('data-can-submit="false"');
  expect(composer("/btw 지금 몇 시")).toContain('data-can-submit="true"');
  expect(composer("/btw 지금 몇 시", true)).toContain('data-can-submit="false"');
});

test("사이드 질문의 실패는 대기 문구를 대체하고 닫기 동작을 노출한다", () => {
  const selection = { workspaceKey: "w", selectionEpoch: 1, processEpoch: "p" };
  const question = { selection, thread: "thread", question: "진행률?" };
  const pending = render(<SideQuestionView question={question} onClose={unexpected}/>);
  const failed = render(<SideQuestionView question={{ ...question, error: "시간 초과" }} onClose={unexpected}/>);
  expect(pending).toContain("사이드 답변을 기다리는 중");
  expect(pending).not.toContain("닫기");
  expect(failed).toContain("시간 초과");
  expect(failed).toContain("닫기");
  expect(failed).not.toContain("기다리는 중");
});

test("초안이 남은 실패 요청은 복원만 막으며 이미지 바이트를 원문에 노출하지 않는다", () => {
  const file = new File(["private-content"], "hidden.png", { type: "image/png" });
  const draft = { text: "<질문>", images: [{ id: "a", file, thumbnail: file }] };
  const view = render(<FailedRequest draft={draft} hasDraft onRestore={unexpected} onDiscard={unexpected}/>);
  expect(view).toMatch(/data-testid="restore-failed-request"[^>]*disabled/);
  expect(view).not.toMatch(/data-testid="discard-failed-request"[^>]*disabled/);
  expect(view).toContain("&lt;질문&gt;");
  expect(view).not.toContain("private-content");
  const preview = render(<ChatAttachmentPreview thumbnail={file} alt="실패한 요청의 첨부 이미지 1"/>);
  expect(preview).not.toContain("src=");
  expect(view).toContain(preview);
});
