/**
 * @verifies RESP-CHAT-MESSAGES-MARKDOWN
 * @verifies RESP-CHAT-MESSAGES-READING
 * @verifies RESP-CHAT-SESSIONS-READING
 * @verifies RESP-CHAT-WORKSPACE
 */
import type { ChatAttachment } from '../src/chat-state';
import { describe, expect, test } from "bun:test";
import { readFile } from "node:fs/promises";
import { runInNewContext } from "node:vm";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ChatMessage } from "../src/chat-message";
import { reduceConversationEvents, liveChatInput, slashCommand, type ConversationEventState, blankReadingState, belongsToConversation, composerFull, conversationKey, currentTurnEvents, draftWithQuote, editComposerText, expandComposerText, replaceComposerText, eventTurnId, externalChatUrl, MAX_PROMPT_CHARS, pasteOverflow } from "../src/chat-state";
import { createActivitySidebarState, updateActivitySidebarSnapshot } from "../src/activity-sidebar";
import { project } from "../src/projection";
import { chatStatus } from "../src/chat-status";
import type { AppEvent, ScopedAppEvent } from "../src/shared";

describe("Ovis에서 개작한 Chat 입력과 대화 경계", () => {
  test("인용은 기존 초안을 보존하고 모든 줄을 인용한 뒤 전송 없이 결합한다", () => {
    expect(draftWithQuote("기존 초안", "첫 줄\n둘째 줄")).toBe("기존 초안\n\n> 첫 줄\n> 둘째 줄\n\n") ;
    expect(draftWithQuote("초안\n"   , "답변"          )).toBe("초안\n\n> 답변\n\n"                 ) ;
    expect(draftWithQuote("보존"     , " \n"           )).toBe("보존"                               ) ;
  });

  test("붙여넣기 한도는 선택한 범위를 대체하는 실제 길이로 계산한다", () => {
    expect(pasteOverflow("12345", 1, 4, "abcdef", 7)           ).toBe(1    ) ;
    expect(pasteOverflow("12345", 4, 1, "abcdef", 7)           ).toBe(1    ) ;
    expect(pasteOverflow("12345", 0, 5, "abcdef", 7)           ).toBe(0    ) ;
    expect(composerFull(MAX_PROMPT_CHARS - 1, MAX_PROMPT_CHARS)).toBe(false) ;
    expect(composerFull(MAX_PROMPT_CHARS, MAX_PROMPT_CHARS)    ).toBe(true ) ;
  });

  test("같은 길이의 접힌 붙여넣기도 삽입 위치별로 다른 원문을 보존한다", () => {
    const label = "[Pasted Content 1001 chars]";
    const first = replaceComposerText("앞뒤", [], 1, 1, label, "a".repeat(1001));
    const second = replaceComposerText(first.text, first.folds, first.caret, first.caret, label, "b".repeat(1001));
    expect(expandComposerText(second.text, second.folds)).toBe("앞" + "a".repeat(1001) + "b".repeat(1001) + "뒤");
    const edited = editComposerText(second.text, second.folds, "앞" + label + "뒤", 1);
    expect(expandComposerText(edited.text, edited.folds)).toBe("앞" + "b".repeat(1001) + "뒤");
    const partial = replaceComposerText(second.text, second.folds, 2, 3, "!");
    expect(expandComposerText(partial.text, partial.folds)).toBe("앞" + "a".repeat(1001) + "!" + "b".repeat(1001) + "뒤");
  });

  test("사이드 질문 슬래시 명령은 질문 인자와 함께만 인식한다", () => {
    expect(slashCommand("/btw")).toBe("btw");
    expect(slashCommand("/btw 현재 작업은?")).toBe("btw");
    expect(slashCommand("/btw-not-command")).toBeNull();
  });

  test("대화 상태 키는 작업 폴더와 Native 스레드를 함께 격리한다", () => {
    expect(conversationKey("/repo-a", "thread")).not.toBe(conversationKey("/repo-b", "thread"));
    expect(conversationKey("/repo-a", null)).not.toBe(conversationKey("/repo-a", "null"));
    const first = blankReadingState();
    first.draft = "저장할 초안";
    expect(blankReadingState().draft).toBe("");
    expect(blankReadingState().image).toBeUndefined();
  });

  test("늦은 다른 스레드 사건을 버리고 연결 사건은 같은 세션 상태로 받는다", () => {
    const event: AppEvent = { seq: 1, at: "2026-11-12", kind: "notification", method: "turn/started", params: { threadId: "old" } };
    expect(belongsToConversation(event, "current")                                                  ).toBe(false) ;
    expect(belongsToConversation(event, "old")                                                      ).toBe(true ) ;
    expect(belongsToConversation({ ...event, method: "transport/connected", params: {} }, "current")).toBe(true ) ;
  });

  test("현재 턴의 경과 시간 입력은 바로 앞 요청부터 격리한다", () => {
    const events: AppEvent[] = [
      { seq: 1, at: "2026-11-14T00:00:00Z", kind: "notification", method: "turn/userPrompt", params: { threadId: "thread", text: "첫 요청" } },
      { seq: 2, at: "2026-11-14T00:00:01Z", kind: "notification", method: "turn/started", params: { threadId: "thread", turn: { id: "turn-1" } } },
      { seq: 3, at: "2026-11-14T00:01:00Z", kind: "notification", method: "turn/userPrompt", params: { threadId: "thread", text: "둘째 요청" } },
      { seq: 4, at: "2026-11-14T00:01:01Z", kind: "notification", method: "turn/started", params: { threadId: "thread", turn: { id: "turn-2" } } },
      { seq: 5, at: "2026-11-14T00:01:02Z", kind: "notification", method: "item/started", params: { threadId: "thread", turnId: "turn-2", item: { id: "item" } } }
    ];
    expect(eventTurnId(events[1]!)).toBe("turn-1");
    expect(currentTurnEvents(events, "turn-2").map((event) => event.seq)).toEqual([3, 4, 5]);
  });

  test("외부 링크는 완전한 HTTP(S) 주소만 허용한다", () => {
    expect(externalChatUrl("https://example.com/path")).toBe("https://example.com/path");
    expect(externalChatUrl("javascript:alert(1)")).toBeNull();
    expect(externalChatUrl("data:text/html,test")).toBeNull();
    expect(externalChatUrl("file:///etc/passwd")).toBeNull();
    expect(externalChatUrl("/repo/report.md")).toBeNull();
  });
});

describe("실제 Markdown/GFM 메시지 렌더러", () => {
  test("제목·표·코드와 복사/인용 동작을 렌더링하고 원시 HTML은 실행 표면으로 만들지 않는다", () => {
    const html = renderToStaticMarkup(createElement(ChatMessage, {
      text: "## 저장된 답변\n\n| 항목 | 값 |\n| --- | --- |\n| 검사 | 통과 |\n\n\`\`\`ts\nconst value = 1;\n\`\`\`\n\n<script>alert(1)</script>",
      onQuote: () => undefined
    }));
    expect(html)    .toContain("<h2>저장된 답변</h2>") ;
    expect(html)    .toContain("<table>"             ) ;
    expect(html)    .toContain("const value = 1;"    ) ;
    expect(html)    .toContain("코드 복사"           ) ;
    expect(html)    .toContain("인용하여 질문"       ) ;
    expect(html).not.toContain("<script>"            ) ;
  });

  test("이미지 URL을 자동으로 불러오지 않고 위험 링크를 활성화하지 않는다", () => {
    const html = renderToStaticMarkup(createElement(ChatMessage, { text: "![민감 이미지](https://example.com/track)\n\n[위험](javascript:alert(1))" }));
    expect(html).not.toContain("<img"       ) ;
    expect(html).not.toContain("href="      ) ;
    expect(html)    .toContain("민감 이미지") ;
  });
});


describe("재연결 snapshot과 실제 renderer 대화 경계", () => {
  const selection = { sessionId: "session", workspaceKey: "repo", selectionEpoch: 2, processEpoch: "process" };
  const event = (seq: number, method: string, params: unknown = { threadId: "thread" }, generation = 2): ScopedAppEvent => ({ ...selection, seq, method, params, at: "2026-11-15", kind: "notification", connectionGeneration: generation });
  const history = () => [
    { ...event(10, "transport/status", { state: "connected", connectionGeneration: 2 }), historical: true },
    { ...event(11, "thread/configured"), historical: true },
    { ...event(12, "item/completed", { threadId: "thread", turnId: "old", item: { id: "answer", type: "agentMessage", text: "복원 답변" } }), historical: true },
  ];
  const marker = (seq = 20, events: unknown = history()) => event(seq, "conversation/reconnected", { threadId: "thread", events });
  const empty = (): ConversationEventState => ({ events: [], reconnect: null });
  const reduce = (current: ConversationEventState, incoming: ScopedAppEvent[], snapshot: ScopedAppEvent[] = []) => reduceConversationEvents(current, snapshot, incoming, selection, "thread");
  const fresh = () => event(21, "turn/userPrompt", { threadId: "thread", text: "새 요청" });

  test("이전 연결의 미결 승인·진행 명령·턴을 원자 교체하고 새 live만 유지한다", () => {
    const old: ConversationEventState = { reconnect: null, events: [
      event(1, "turn/started", { threadId: "thread", turn: { id: "old" } }, 1),
      event(4, "turn/userPrompt", { threadId: "thread", text: "이전 미결 입력" }, 1),
      event(2, "item/started", { threadId: "thread", turnId: "old", item: { id: "cmd", type: "commandExecution", command: "old command" } }, 1),
      { ...event(3, "item/commandExecution/requestApproval", { threadId: "thread", turnId: "old", itemId: "cmd", command: "old command" }, 1), kind: "request", requestId: 42, approvalToken: "old", supported: true },
    ] };
    expect(project(old.events).blocks.some((block) => block.kind === "approval" && block.open)).toBe(true);
    const next = reduce(old, [marker(), fresh()]);
    expect(next.events.map((value) => value.seq)                                                                ).toEqual     ([10, 11, 12, 21]) ;
    expect(next.replaced                                                                                        ).toBe        (true            ) ;
    expect(next.snapshot.every((value) => value.historical)                                                     ).toBe        (true            ) ;
    expect(next.live.map((value) => value.seq)                                                                  ).toEqual     ([21]            ) ;
    expect(project(next.events).blocks.some((block) => block.kind === "approval" || block.kind === "command")   ).toBe        (false           ) ;
    expect(project(next.events).working                                                                         ).toBe        (false           ) ;
    expect(project(next.events).blocks.some((block) => block.kind === "user" && block.text === "이전 미결 입력")).toBe        (false           ) ;
    expect(old.events                                                                                           ).toHaveLength(4               ) ;
  });

  test("marker보다 먼저 받은 freshlive와 순서가 뒤섞인 외부 큐도 같은 reducer로 보존한다", () => {
    for (const queued of [[marker(), fresh()], [fresh(), marker()]]) {
      const success = reduce(empty(), queued, [event(1, "turn/started", {}, 1)]);
      const failed = reduce({ events: [event(1, "turn/started", {}, 1)], reconnect: null }, queued);
      const waiting = reduce(reduce(empty(), [fresh()]), [marker()], [event(1, "turn/started", {}, 1)]);
      expect(success.events                          ).toEqual(failed.events   ) ;
      expect(waiting.events                          ).toEqual(success.events  ) ;
      expect(success.events.map((value) => value.seq)).toEqual([10, 11, 12, 21]) ;
    }
  });

  test("main의 복원 큐가 marker 뒤에 배출한 live만 보존하며 임의 pre-marker·옛 세대 승인을 되살리지 않는다", () => {
    const params = { threadId: "thread", turnId: "window", item: { id: "window-item", type: "agentMessage", text: "복원 중 live" } };
    const rawBeforeMarker = event(15, "item/completed", params);
    const drained = event(21, "item/completed", params);
    const oldApproval = { ...event(19, "item/commandExecution/requestApproval", { threadId: "thread", turnId: "window" }, 1), kind: "request" as const, requestId: 42, approvalToken: "old", supported: true };
    const result = reduce({ events: [rawBeforeMarker, oldApproval], reconnect: null }, [drained, marker(), drained]);
    expect(result.events.filter(value => (value.params as { item?: { id?: string } })?.item?.id === "window-item")).toHaveLength(1    ) ;
    expect(result.events.some(value => value.seq === 15 || value.kind === "request")                              ).toBe        (false) ;
    expect(project(result.events).blocks.filter(block => block.kind === "answer" && block.text === "복원 중 live")).toHaveLength(1    ) ;
  });

  test("중복·stale marker와 늦은 bootstrap snapshot은 현재 transcript를 되감지 않는다", () => {
    const current = reduce(empty(), [marker(), fresh()]);
    for (const stale of [marker(), marker(19), { ...marker(30), connectionGeneration: 1 }]) {
      const next = reduce(current, [stale], [event(1, "turn/started", {}, 1)]);
      expect(next.events   ).toEqual(current.events   ) ;
      expect(next.replaced ).toBe   (false            ) ;
      expect(next.reconnect).toBe   (current.reconnect) ;
    }
    const many = Array.from({ length: 2_100 }, (_, index) => event(index + 22, "account/updated", {}));
    const capped = reduce(current, many);
    expect(capped.events).toHaveLength(2_000);
    expect(reduce(capped, [marker()]).events).toEqual(capped.events);
    const nextGeneration = { ...fresh(), seq: 41, connectionGeneration: 3 };
    const newer = reduce(current, [nextGeneration]);
    expect(newer.events.at(-1)).toEqual(nextGeneration);
    expect(reduce(newer, [fresh(), marker()]).events).toEqual(newer.events);
  });

  test("재연결 활동 snapshot은 pulse 없이 복원하고 marker 이후 live Hook만 반응한다", () => {
    const run = { id: "handler", eventName: "preToolUse", sourcePath: "/hooks.json", displayOrder: 2, handlerType: "command", executionMode: "sync", status: "running", startedAt: 100 };
    const snapshot = [...history(),
      { ...event(13, "hook/started", { threadId: "thread", turnId: "old", run }), historical: true },
      { ...event(14, "hook/completed", { threadId: "thread", turnId: "old", run }), historical: true },
    ];
    const live = event(22, "hook/started", { threadId: "thread", turnId: "new", run });
    const batch = reduce(empty(), [live, marker(20, snapshot)]);
    const activity = updateActivitySidebarSnapshot(createActivitySidebarState(), batch);
    expect(activity.pulses.map((pulse) => pulse.seq)).toEqual([22]);
    expect(batch.events.map((value) => value.seq)).toEqual([10, 11, 12, 13, 14, 22]);
  });

  test("다른 scope·thread·generation과 손상 snapshot은 교체를 일으키지 않는다", () => {
    const current = reduce(empty(), [fresh()]);
    const invalid = [
      { ...marker(), workspaceKey: "other" }, { ...marker(), selectionEpoch: 1 }, { ...marker(), processEpoch: "old" },
      event(20, "conversation/reconnected", { threadId: "other", events: history() }),
      marker(20, []), marker(20, null), marker(20, [{ seq: 1 }]),
      marker(20, [{ ...history()[0]!, historical: false }]),
      marker(20, [{ ...history()[0]!, connectionGeneration: 1 }]),
      marker(20, [{ ...history()[0]!, workspaceKey: "other" }]),
      marker(20, [{ ...history()[0]!, selectionEpoch: 1 }]),
      marker(20, [{ ...history()[0]!, processEpoch: "old" }]),
      marker(20, [{ ...history()[0]!, seq: 20 }]),
      marker(20, [{ ...history()[0]!, params: { threadId: "other" } }]),
      marker(20, [{ ...history()[0]!, method: "conversation/reconnected" }]),
    ];
    for (const value of invalid) {
      const next = reduce(current, [value]);
      expect(next.events).toEqual(current.events);
      expect(next.replaced).toBe(false);
    }
  });

  test("scope 전환은 이전 marker를 버리고 scoped seq 키는 충돌하지 않는다", () => {
    const current = reduce(empty(), [marker(), fresh()]);
    const nextSelection = { ...selection, selectionEpoch: 3 };
    const next = reduceConversationEvents(current, [], [{ ...fresh(), ...nextSelection, seq: 1 }], nextSelection, "thread");
    expect(next.reconnect).toBeNull();
    expect(next.events.map((value) => value.seq)).toEqual([1]);
    const colliding = reduce(empty(), [event(1, "account/updated", {}, 2)], [event(1, "account/updated", {}, 1)]);
    expect(colliding.events).toHaveLength(2);
  });
});


describe("실제 renderer 전송의 재연결 실패 초안 복구", () => {
  async function sending(draft = "재연결 뒤 실패해도 보존할 초안", images: ChatAttachment[] = []) {
    const source = await readFile(new URL("../src/renderer.tsx", import.meta.url), "utf8");
    const part = (from: string, to: string) => {
      const start = source.indexOf(from);
      const end = source.indexOf(to, start);
      if (start < 0 || end < 0) throw new Error(`renderer 경계 없음: ${from}`);
      return source.slice(start, end);
    };
    let reject!: (failure: Error) => void;
    const request = new Promise<void>((_resolve, fail) => { reject = fail; });
    let markStarted!: () => void;
    const started = new Promise<void>(resolve => { markStarted = resolve; });
    const selected = { workspaceKey: "workspace", selectionEpoch: 1, processEpoch: "process" };
    const state = { images, failedImages: [] as ChatAttachment[], lastPayload: [] as string[], prompt: draft, pending: null as string | null, sending: false, error: "", calls: 0, sent: [] as string[], failed: null as string | null };
    const code = `
      const selectionRef = { current: selected };
      const requireSelection = () => selectionRef.current;
      ${part("  const matchesSelection =", "\n  const acceptResources =")}
      const threadRef = { current: "thread" };
      const threadId = "thread";
      const latestSession = { current: { workspace: selected, threadId, connectionGeneration: 1, transport: "connected", activeTurnId: null, turnStarting: false, interrupting: false, approvalCount: 0, compaction: { state: "idle" } } };
      const modelChoice = { current: undefined };
      const projection = { working: false, turn: "idle", turnId: null, transport: "connected", interrupt: "idle", blocks: [] };
      const setInputNotice = () => {};
      const prompt = state.prompt;
      const promptRef = { get current() { return state.prompt; }, set current(value) { state.prompt = value; } };
      const failedDraftRef = { get current() { return state.failed; }, set current(value) { state.failed = value; } };
      const imageRef = { get current() { return state.images; }, set current(value) { state.images = value; } };
      const foldedDraftRef = { current: undefined };
      const failedFoldedDraftRef = { current: undefined };
      const failedImageRef = { get current() { return state.failedImages; }, set current(value) { state.failedImages = value; } };
      const imageReader = { current: null };
      const setImage = value => { imageRef.current = value ?? []; };
      const setImageReading = () => {};
      const setHasDraft = () => {};
      const setFailedDraft = value => { state.failed = value; };
      const sendingRef = { current: false };
      const switchingRef = { current: false };
      const sendGeneration = { current: 0 };
      const transcriptState = { current: { events: [], reconnect: null } };
      const liveConnection = { current: 1 };
      const followTail = { current: true };
      const setEvents = () => {};
      const setActivityState = () => {};
      const setPrompt = value => { state.prompt = typeof value === "function" ? value(state.prompt) : value; };
      const setPendingPrompt = value => { state.pending = value; };
      const setSending = value => { state.sending = value; };
      const setSendEventStart = () => {};
      const setError = value => { state.error = value; };
      const window = { www: { startTurn(_selection, _threadId, text, _model, files) { state.lastPayload = files; markStarted(); state.calls++; state.sent.push(text); return request; } } };
      const api = window.www;
      const refreshConversations = () => {};
      const promptInput = { current: null };
      ${part("  const consumeEvents =", "\n  const listGeneration =")}
      ${part("  const run = async () =>", "\n  const decide =")}
      globalThis.rendererSend = { run, consumeEvents, restoreFailedDraft, discardFailedDraft, select(value) { selectionRef.current = value; }, transcriptState };
    `;
    const renderer: {
      run(): Promise<void>;
      restoreFailedDraft(): void;
      discardFailedDraft(): void;
      consumeEvents(snapshot: ScopedAppEvent[], live: ScopedAppEvent[]): void;
      select(selection: typeof selected): void;
      transcriptState: { current: ConversationEventState };
    } = runInNewContext(new Bun.Transpiler({ loader: "ts" }).transformSync(code), { state, selected, request, markStarted, reduceConversationEvents, liveChatInput, slashCommand, MAX_PROMPT_CHARS, performance, chatStatus, readAttachmentDataUrl: (file: File) => file.text() });
    const snapshot: ScopedAppEvent[] = [
      { ...selected, connectionGeneration: 2, seq: 10, at: "", kind: "transport", method: "transport/status", params: { state: "connected" }, historical: true },
      { ...selected, connectionGeneration: 2, seq: 11, at: "", kind: "notification", method: "thread/configured", params: { threadId: "thread" }, historical: true }
    ];
    const marker: ScopedAppEvent = { ...selected, connectionGeneration: 2, seq: 12, at: "", kind: "notification", method: "conversation/reconnected", params: { threadId: "thread", events: snapshot } };
    return { renderer, state, selected, marker, reject, started };
  }

  test("이미지 단독 요청의 실패도 순서를 보존하고 새 첨부와 충돌하면 별도 복원한다", async () => {
    const payload = ["data:image/png;base64,first", "data:image/png;base64,second"];
    const makeImage = (id: string, content: string): ChatAttachment => ({ id, file: new File([content], id), thumbnail: new Blob() });
    const images = payload.map((url, index) => makeImage(String(index), url));
    const newImage = makeImage("new", "new-image");
    const s = await sending("", images);
    const pending = s.renderer.run();
    expect(s.state.images).toEqual([]);
    s.state.images = [newImage];
    await s.started;
    s.reject(new Error("이미지 전송 실패"));
    await pending;
    expect(s.state.images).toEqual([newImage]);
    expect(s.state.failed).toBe("");
    expect(s.state.failedImages).toEqual(images);
    s.renderer.restoreFailedDraft();
    expect(s.state.images).toEqual([newImage]);
    s.state.images = [];
    s.renderer.restoreFailedDraft();
    expect(s.state.images).toEqual(images);
    expect(s.state.failedImages).toEqual([]);
    expect(s.state.failed).toBeNull();
    expect(s.state.calls).toBe(1);
    expect(s.state.lastPayload).toEqual(payload);
  });

  test("같은 전송의 resume snapshot 수용 뒤 turn/start 실패도 초안을 복구하고 재전송하지 않는다", async () => {
    const s = await sending();
    const pending = s.renderer.run();
    expect(s.state.prompt).toBe("");
    s.renderer.consumeEvents([], [s.marker]);
    expect(s.renderer.transcriptState.current.reconnect?.seq).toBe(12                              ) ;
    expect(s.state.sending                                  ).toBe(true                            ) ;
    expect(s.state.pending                                  ).toBe("재연결 뒤 실패해도 보존할 초안") ;
    s.reject(new Error("재연결 뒤 합성 전송 실패"));
    await pending;
    expect(s.state.prompt).toBe("재연결 뒤 실패해도 보존할 초안");
    expect(s.state.error).toContain("재연결 뒤 합성 전송 실패");
    expect(s.state.pending).toBeNull();
    expect(s.state.sending).toBe(false);
    expect(s.state.calls).toBe(1);
  });

  test("전송은 trim하되 같은 재연결 실패는 앞뒤 공백과 줄바꿈을 원문 그대로 복원한다", async () => {
    const draft = "  공백과 줄바꿈도 보존할 초안\n";
    const s = await sending(draft);
    const pending = s.renderer.run();
    s.renderer.consumeEvents([], [s.marker]);
    expect(s.state.sent).toEqual([draft.trim()]);
    expect(s.state.pending).toBe(draft.trim());
    s.reject(new Error("공백 초안 전송 실패"));
    await pending;
    expect(s.state.prompt).toBe(draft);
    expect(s.state.failed).toBeNull();
    expect(s.state.sending).toBe(false);
    expect(s.state.calls).toBe(1);
  });

  test("복구 대기 중 작성한 새 초안은 늦은 같은 전송 실패로 덮지 않는다", async () => {
    const s = await sending();
    const pending = s.renderer.run();
    s.renderer.consumeEvents([], [s.marker]);
    s.state.prompt = "  사용자가 새로 작성한 초안\n";
    s.reject(new Error("늦은 실패"));
    await pending;
    expect(s.state.prompt).toBe("  사용자가 새로 작성한 초안\n");
    expect(s.state.sending).toBe(false);
  });

  test("새 초안과 충돌한 실패 원문은 공백·줄바꿈 그대로 별도로 보존한다", async () => {
    const draft = "  실패한 원문\n";
    const s = await sending(draft);
    const pending = s.renderer.run();
    s.renderer.consumeEvents([], [s.marker]);
    s.state.prompt = "  새 초안\n";
    s.reject(new Error("충돌 실패"));
    await pending;
    expect(s.state.prompt).toBe("  새 초안\n");
    expect(s.state.failed).toBe(draft);
    await s.renderer.run();
    expect(s.state.calls).toBe(1);
    s.renderer.restoreFailedDraft();
    expect(s.state.prompt).toBe("  새 초안\n");
    expect(s.state.failed).toBe(draft);
    s.state.prompt = "";
    s.renderer.restoreFailedDraft();
    expect(s.state.prompt).toBe(draft);
    expect(s.state.failed).toBeNull();
    expect(s.state.calls).toBe(1);
  });

  test("실패한 원문을 명시적으로 버려도 새 초안은 유지하고 자동 전송하지 않는다", async () => {
    const s = await sending("  실패 원문\n");
    const pending = s.renderer.run();
    s.state.prompt = "새 초안";
    s.reject(new Error("충돌 실패"));
    await pending;
    s.renderer.discardFailedDraft();
    expect(s.state.failed).toBeNull();
    expect(s.state.prompt).toBe("새 초안");
    expect(s.state.calls).toBe(1);
  });

  for (const changed of [{ selectionEpoch: 2 }, { workspaceKey: "other" }, { processEpoch: "other" }]) {
    test(`선택이 바뀐 뒤 이전 전송 실패는 새 초안을 덮지 않는다: ${JSON.stringify(changed)}`, async () => {
      const s = await sending();
      const pending = s.renderer.run();
      s.renderer.consumeEvents([], [s.marker]);
      s.renderer.select({ ...s.selected, ...changed });
      s.state.prompt = "다른 선택의 초안";
      s.reject(new Error("이전 선택의 늦은 실패"));
      await pending;
      expect(s.state.prompt).toBe("다른 선택의 초안");
      expect(s.state.error).toBe("");
      expect(s.state.failed).toBeNull();
      expect(s.state.calls).toBe(1);
    });
  }
});
