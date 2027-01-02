/**
 * @verifies RESP-CHAT-MESSAGES-MARKDOWN
 * @verifies RESP-CHAT-MESSAGES-READING
 * @verifies RESP-CHAT-SESSIONS-READING
 * @verifies RESP-CHAT-WORKSPACE
 */
import { describe, expect, test } from "bun:test";
import { createChatDraft } from "../src/chat/renderer/chat-draft";
import type { SendDraft } from "../src/chat/renderer/chat-draft";
import { sendChat } from "../src/chat/renderer/chat-send";
import type { ChatSendContext } from "../src/chat/renderer/chat-send";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ChatMessage } from "../src/chat/renderer/chat-message";
import { reduceConversationEvents, type ConversationEventState, belongsToConversation, conversationKey, currentTurnEvents, eventTurnId } from "../src/chat/model/chat-state";
import { MAX_PROMPT_CHARS } from "../src/contracts/model/chat-input";
import { type ChatAttachment, type FoldedDraft, composerFull, draftWithQuote, editComposerText, expandComposerText, replaceComposerText, pasteOverflow } from "../src/chat/composer/input";
import { slashCommand } from "../src/chat/model/commands";
import { blankReadingState } from "../src/chat/reading/memory";
import { externalChatUrl } from "../src/chat/renderer/chat-message";
import { createActivitySidebarState, updateActivitySidebarSnapshot } from "../src/activity/model/activity-sidebar";
import { project, type Block, type Projection } from "../src/chat/model/projection";
import { ChatTranscript } from "../src/chat/transcript/transcript";
import type { ComponentProps } from "react";
import type { AppEvent, ScopedAppEvent, SelectionRef } from "../src/shared";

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
    const label  = "[Pasted Content 1001 chars]"                                                                   ;
    const first  = replaceComposerText("앞뒤", [], 1, 1, label, "a".repeat(1001))                                  ;
    const second = replaceComposerText(first.text, first.folds, first.caret, first.caret, label, "b".repeat(1001)) ;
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
      { seq : 1 , at : "2026-11-14T00:00:00Z" , kind : "notification" , method : "turn/userPrompt" , params : { threadId: "thread", text: "첫 요청" }                        },
      { seq : 2 , at : "2026-11-14T00:00:01Z" , kind : "notification" , method : "turn/started"    , params : { threadId: "thread", turn: { id: "turn-1" } }                 },
      { seq : 3 , at : "2026-11-14T00:01:00Z" , kind : "notification" , method : "turn/userPrompt" , params : { threadId: "thread", text: "둘째 요청" }                      },
      { seq : 4 , at : "2026-11-14T00:01:01Z" , kind : "notification" , method : "turn/started"    , params : { threadId: "thread", turn: { id: "turn-2" } }                 },
      { seq : 5 , at : "2026-11-14T00:01:02Z" , kind : "notification" , method : "item/started"    , params : { threadId: "thread", turnId: "turn-2", item: { id: "item" } } }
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

  test("절대 경로 링크와 참조형 링크의 원본 파일명을 보존한다", () => {
    const text = "[시안](</workspace/비교 #100%20.html>) [참조][시안]\n\n[시안]: </workspace/참조 100%20.html>";
    const html = renderToStaticMarkup(createElement(ChatMessage, { text }));
    expect(html).toContain('data-chat-link="/workspace/비교 #100%20.html"');
    expect(html).toContain('data-chat-link="/workspace/참조 100%20.html"');
  });
});


describe("재연결 snapshot과 실제 renderer 대화 경계", () => {
  const selection = { sessionId: "session", workspaceKey: "repo", selectionEpoch: 2, processEpoch: "process" }                                                                                                                                   ;
  const event     = (seq: number, method: string, params: unknown = { threadId: "thread" }, generation = 2): ScopedAppEvent => ({ ...selection, seq, method, params, at: "2026-11-15", kind: "notification", connectionGeneration: generation }) ;
  const history = () => [
    { ...event(10, "transport/status", { state: "connected", connectionGeneration: 2 }), historical: true },
    { ...event(11, "thread/configured"), historical: true },
    { ...event(12, "item/completed", { threadId: "thread", turnId: "old", item: { id: "answer", type: "agentMessage", text: "복원 답변" } }), historical: true },
  ];
  const marker = (seq = 20, events: unknown = history()) => event(seq, "conversation/reconnected", { threadId: "thread", events })                                                            ;
  const empty  = (): ConversationEventState => ({ events: [], reconnect: null })                                                                                                              ;
  const reduce = (current: ConversationEventState, incoming: ScopedAppEvent[], snapshot: ScopedAppEvent[] = []) => reduceConversationEvents(current, snapshot, incoming, selection, "thread") ;
  const fresh  = () => event(21, "turn/userPrompt", { threadId: "thread", text: "새 요청" })                                                                                                  ;

  test("정렬된 기록은 거른 사건만 받으면 보존하고 역순·중복은 마지막 값으로 병합한다", () => {
    const first = event(1, "turn/started");
    const last  = event(3, "turn/completed");
    const state = { events: [first, last], reconnect: null };
    const other = { ...fresh(), selectionEpoch: 1 };
    expect(reduce(state, [other]).events).toBe(state.events);
    const middle = event(2, "item/started");
    const edited = event(2, "item/completed");
    const merged = reduce(state, [middle, edited]);
    expect(merged.events).toEqual([first, edited, last]);
    expect(merged.live).toEqual([edited]);
    expect(state.events).toEqual([first, last]);
    expect(reduce({ events: [last, first, last], reconnect: null }, []).events).toEqual([first, last]);
    const newer = event(1, "turn/started", { threadId: "thread" }, 3);
    expect(reduce(state, [newer]).events).toEqual([first, last, newer]);
  });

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
      const success = reduce(empty(), queued, [event(1, "turn/started", {}, 1)]                       ) ;
      const failed  = reduce({ events: [event(1, "turn/started", {}, 1)], reconnect: null }, queued   ) ;
      const waiting = reduce(reduce(empty(), [fresh()]), [marker()], [event(1, "turn/started", {}, 1)]) ;
      expect(success.events                          ).toEqual(failed.events   ) ;
      expect(waiting.events                          ).toEqual(success.events  ) ;
      expect(success.events.map((value) => value.seq)).toEqual([10, 11, 12, 21]) ;
    }
  });

  test("main의 복원 큐가 marker 뒤에 배출한 live만 보존하며 임의 pre-marker·옛 세대 승인을 되살리지 않는다", () => {
    const params          = { threadId: "thread", turnId: "window", item: { id: "window-item", type: "agentMessage", text: "복원 중 live" } }                                                                      ;
    const rawBeforeMarker = event(15, "item/completed", params)                                                                                                                                                    ;
    const drained         = event(21, "item/completed", params)                                                                                                                                                    ;
    const oldApproval     = { ...event(19, "item/commandExecution/requestApproval", { threadId: "thread", turnId: "window" }, 1), kind: "request" as const, requestId: 42, approvalToken: "old", supported: true } ;
    const result          = reduce({ events: [rawBeforeMarker, oldApproval], reconnect: null }, [drained, marker(), drained])                                                                                      ;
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
    const many = Array.from({ length: 2_100 }, (_, index) => event(index + 22, "account/updated", {})) ;
    const full = reduce    (current, many                                                            ) ;
    expect(full.events).toHaveLength(2_000);
    expect(full.events[0]).toMatchObject({ method: "conversation/restored", params: { reload: true } });
    expect(full.events.at(-1)).toEqual(many.at(-1));
    expect(reduce(full, [marker()]).events).toEqual(full.events);
    const nextGeneration = { ...fresh(), seq: 41, connectionGeneration: 3 } ;
    const newer          = reduce(current, [nextGeneration])                ;
    expect(newer.events.at(-1)).toEqual(nextGeneration);
    expect(reduce(newer, [fresh(), marker()]).events).toEqual(newer.events);
  });

  test("재연결 활동 snapshot은 pulse 없이 복원하고 marker 이후 live Hook만 반응한다", () => {
    const run = { id: "handler", eventName: "preToolUse", sourcePath: "/hooks.json", displayOrder: 2, handlerType: "command", executionMode: "sync", status: "running", startedAt: 100 };
    const snapshot = [...history(),
      { ...event(13, "hook/started", { threadId: "thread", turnId: "old", run }), historical: true },
      { ...event(14, "hook/completed", { threadId: "thread", turnId: "old", run }), historical: true },
    ];
    const live     = event                        (22, "hook/started", { threadId: "thread", turnId: "new", run }) ;
    const batch    = reduce                       (empty(), [live, marker(20, snapshot)]                         ) ;
    const activity = updateActivitySidebarSnapshot(createActivitySidebarState(), batch                           ) ;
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
    const current       = reduce(empty(), [marker(), fresh()])                                                                       ;
    const nextSelection = { ...selection, selectionEpoch: 3 }                                                                        ;
    const next          = reduceConversationEvents(current, [], [{ ...fresh(), ...nextSelection, seq: 1 }], nextSelection, "thread") ;
    expect(next.reconnect).toBeNull();
    expect(next.events.map((value) => value.seq)).toEqual([1]);
    const colliding = reduce(empty(), [event(1, "account/updated", {}, 2)], [event(1, "account/updated", {}, 1)]);
    expect(colliding.events).toHaveLength(2);
  });
});


describe("세션별 초안과 첨부 관리", () => {
  const file      = new File(["image"], "image.png", { type: "image/png" }) ;
  const thumbnail = async () => file                                        ;

  test("직접 입력과 이미지 변경은 입력창을 재설정하지 않고 마지막 이미지 삭제는 빈 초안으로 반영한다", async () => {
    const snapshots : object[]  = [] ;
    const occupied  : boolean[] = [] ;
    const draft = createChatDraft(view => {
      snapshots.push(view.promptSnapshot);
      occupied.push(view.hasDraft);
    });
    draft.edit("ㅎ");
    draft.edit("하");
    expect(draft.read().text).toBe("하");
    await draft.attach(file, () => true, thumbnail);
    draft.edit("");
    expect(occupied.at(-1)).toBe(true);
    draft.removeImage(0);
    expect(occupied.at(-1)).toBe(false);
    expect(new Set(snapshots).size).toBe(1);
  });

  test("대화 복원 후 인용해도 본문·접힘·첨부와 화면의 커서 위치를 보존한다", async () => {
    const draft = createChatDraft(() => {})                      ;
    const folds = [{ start: 0, end: 3, original: "원문입니다" }] ;
    draft.edit("원문입니다", { text: "접힌글", folds });
    await draft.attach(file, () => true, thumbnail);
    const saved = draft.save();
    draft.restore({ draft: "다른 대화" });
    expect(draft.read().images).toHaveLength(0);
    draft.restore(saved);
    const caret = draft.quote("인용");
    expect(draft.read().text           ).toBe   ("원문입니다\n\n> 인용\n\n"             ) ;
    expect(draft.read().folded         ).toEqual({ text: "접힌글\n\n> 인용\n\n", folds }) ;
    expect(draft.read().images[0]?.file).toBe   (file                                   ) ;
    expect(caret                       ).toBe   (draft.read().folded?.text.length ?? -1 ) ;
  });

  test("인용 한도를 초과하면 입력 원문을 바꾸지 않는다", () => {
    const draft = createChatDraft(() => {});
    draft.edit("a".repeat(MAX_PROMPT_CHARS));
    const original = draft.read();
    expect(draft.quote("추가")).toBeNull();
    expect(draft.read()).toBe(original);
  });

  test("Work 수정 요청은 기존 초안·접힌 본문·첨부를 보존하며 한도 초과 시 변경하지 않는다", async () => {
    const draft = createChatDraft(() => {});
    const folds = [{ start: 0, end: 3, original: "원문입니다" }];
    draft.edit("원문입니다", { text: "접힌글", folds });
    await draft.attach(file, () => true, thumbnail);
    expect(draft.appendWorkDraft("수정 요청")).toBe("접힌글\n\n수정 요청".length);
    expect(draft.read().text).toBe("원문입니다\n\n수정 요청");
    expect(draft.read().folded).toEqual({ text: "접힌글\n\n수정 요청", folds });
    expect(draft.read().images[0]?.file).toBe(file);
    const original = draft.read();
    expect(draft.appendWorkDraft("a".repeat(MAX_PROMPT_CHARS))).toBeNull();
    expect(draft.read()).toBe(original);
  });

  test("전환 중 끝난 썸네일은 버리고 새 이미지 처리 중에는 실패한 초안을 덮어쓰지 않는다", async () => {
    const draft   = createChatDraft(() => {})                    ;
    let current   = true                                         ;
    const pending = draft.attach(file, () => current, thumbnail) ;
    current = false;
    draft.recover({ text: "이전 요청", images: [] });
    expect(draft.restoreFailed()                          ).toBe        (false      ) ;
    expect(await draft.attach(file, () => true, thumbnail)).toBe        (false      ) ;
    expect(await pending                                  ).toBe        (false      ) ;
    expect(draft.read().images                            ).toHaveLength(0          ) ;
    expect(draft.restoreFailed()                          ).toBe        (true       ) ;
    expect(draft.read().text                              ).toBe        ("이전 요청") ;
    expect(draft.blocked()                                ).toBe        (false      ) ;
  });

  test("이미지 변환에 실패해도 잠금이 풀리고 삭제한 첨부가 되살아나지 않는다", async () => {
    const draft = createChatDraft(() => {});
    await expect(draft.attach(file, () => true, async () => { throw new Error("변환 실패"); })).rejects.toThrow("변환 실패");
    expect(draft.blocked()).toBe(false);
    await draft.attach(file, () => true, thumbnail);
    const pending = draft.attach(file, () => true, thumbnail);
    draft.removeImage(0);
    await pending;
    expect(draft.read().images).toHaveLength(1);
  });
});

describe("메시지 전송과 재연결 실패 초안 복구", () => {
  async function sending(draft = "재연결 뒤 실패해도 보존할 초안", images: readonly ChatAttachment[] = []) {
    let reject!: (failure: Error) => void;
    let finish!: (result: { turnId: string }) => void;
    const request = new Promise<{ turnId: string }>((resolve, fail) => { finish = resolve; reject = fail; });
    let markStarted!: () => void;
    const started                                               = new Promise<void>(resolve => { markStarted = resolve; })                  ;
    const selected                                              = { workspaceKey: "workspace", selectionEpoch: 1, processEpoch: "process" } ;
    let active            : SelectionRef                        = selected                                                                  ;
    const transcriptState : { current: ConversationEventState } = { current: { events: [], reconnect: null } }                              ;
    let failedDraft       : SendDraft | null                    = null                                                                      ;
    const composer                                              = createChatDraft(view => { failedDraft = view.failedDraft; })              ;
    composer.write({ text: draft, images });
    const state = {
      get prompt() { return composer.read().text; },
      set prompt(text: string) { composer.edit(text); },
      get images() { return composer.read().images; },
      set images(value: readonly ChatAttachment[]) { composer.write({ ...composer.read(), images: value }); },
      get folded() { return composer.read().folded; },
      set folded(value: FoldedDraft | undefined) { composer.edit(composer.read().text, value); },
      preparedAt: undefined as number | undefined,
      pending: null as string | null, sending: false, error: "", notice: "", calls: 0,
      sent: [] as string[], lastPayload: [] as readonly string[], events: [] as string[],
      get failed() { return failedDraft?.text ?? null; },
      get failedImages() { return failedDraft?.images ?? []; },
    };
    const ctx: ChatSendContext = {
      api   : {
        async listModels() { state.events.push("models"); return []; },
        async startThread() { state.events.push("thread"); return { threadId: "new" }; },
        startTurn(_selection, id, text, _model, files, _effort, preparedAt) {
          state.preparedAt = preparedAt;
          state.events.push("turn:" + id);
          state.lastPayload = typeof files === "string" ? [files] : files ?? [];
          state.calls++;
          state.sent.push(text);
          markStarted();
          return request;
        },
        async steerTurn(_selection, id, turnId, text) {
          state.events.push("steer:" + id + ":" + turnId);
          state.sent.push(text);
          return { turnId };
        },
      },
      state : { generation: 0, sending: false } ,
      composer                                  ,
      selection  : () => active                                                                                            ,
      threadId   : "thread"                                                                                                ,
      input      : { working: false, turn: "idle", turnId: null, transport: "connected", interrupt: "idle", approvals: 0 } ,
      switching  : false                                                                                                   ,
      compacting : false                                                                                                   ,
      readImage  : file => file.text()                                                                                     ,
      async runSlash(command) { state.events.push(command); },
      view: {
        onStart(pending) { state.sending = true; state.pending = pending; state.error = ""; },
        onThread(id) { state.events.push("selected:" + id); },
        onSent() { state.events.push("refresh"); },
        onFinish() { state.sending = false; state.pending = null; },
        setError(message) { state.error = message; },
        setInputNotice(message) { state.notice = message; },
      },
    };
    const renderer = {
      run                : () => sendChat(ctx)    ,
      restoreFailedDraft : composer.restoreFailed ,
      discardFailedDraft : composer.discardFailed ,
      select(value: SelectionRef) { active = value; },
      consumeEvents(snapshot: ScopedAppEvent[], live: ScopedAppEvent[]) {
        transcriptState.current = reduceConversationEvents(transcriptState.current, snapshot, live, active, ctx.threadId);
      },
      transcriptState,
    };
    const snapshot: ScopedAppEvent[] = [
      { ...selected, connectionGeneration: 2, seq: 10, at: "", kind: "transport", method: "transport/status", params: { state: "connected" }, historical: true },
      { ...selected, connectionGeneration: 2, seq: 11, at: "", kind: "notification", method: "thread/configured", params: { threadId: "thread" }, historical: true }
    ];
    const marker: ScopedAppEvent = { ...selected, connectionGeneration: 2, seq: 12, at: "", kind: "notification", method: "conversation/reconnected", params: { threadId: "thread", events: snapshot } };
    return { renderer, state, selected, marker, reject, started, ctx, finish };
  }

  test("대화 생성이 지연돼도 화면 전송 시작 시점을 전달한다", async () => {
    const s = await sending();
    s.ctx.threadId = null;
    let opening = 0;
    s.ctx.api.startThread = async () => {
      opening = performance.now();
      await Bun.sleep(30);
      return { threadId: "new" };
    };
    const before = performance.now();
    const pending = s.renderer.run();
    await s.started;
    s.finish({ turnId: "first" });
    await pending;
    expect(s.state.preparedAt).toBeGreaterThanOrEqual(before);
    expect(s.state.preparedAt).toBeLessThanOrEqual(opening);
  });

  test("새 대화를 선택한 뒤 한 번만 전송하고 성공 후 목록을 갱신한다", async () => {
    const s = await sending();
    s.ctx.threadId = null;
    const pending = s.renderer.run();
    s.state.prompt = "다음 초안";
    await s.renderer.run();
    await s.started;
    s.finish({ turnId: "first" });
    await pending;
    expect(s.state.events ).toEqual(["thread", "selected:new", "turn:new", "refresh"]) ;
    expect(s.state.prompt ).toBe   ("다음 초안"                                      ) ;
    expect(s.state.sending).toBe   (false                                            ) ;
  });

  test("추론 수준을 더 이상 지원하지 않으면 빈 대화도 만들지 않고 접힌 원문을 복구한다", async () => {
    const s      = await sending("  원문  ")   ;
    const folded = { text: "원문", folds: [] } ;
    s.state.folded = folded                            ;
    s.ctx.model    = { model: "gone", effort: "high" } ;
    s.ctx.threadId = null                              ;
    await s.renderer.run();
    expect(s.state.events).toEqual  (["models"]) ;
    expect(s.state.error ).toContain("/model"  ) ;
    expect(s.state.folded).toBe     (folded    ) ;
    expect(s.state.prompt).toBe     ("  원문  ") ;
  });

  test("모델 목록을 기다리다 세션이 바뀌면 대화 생성과 실패 복구를 건너뛴다", async () => {
    const s = await sending();
    s.ctx.model = { model: "selected", effort: "high" };
    s.ctx.threadId = null;
    const pending = s.renderer.run();
    s.renderer.select({ ...s.selected, sessionId: "next" });
    s.state.prompt = "새 입력";
    await pending;
    expect(s.state.events).toEqual(["models"]) ;
    expect(s.state.prompt).toBe   ("새 입력" ) ;
    expect(s.state.error ).toBe   (""        ) ;
  });

  test("대화 생성 응답 전에 선택이 바뀌면 이전 대화를 화면에 연결하거나 턴을 시작하지 않는다", async () => {
    const s = await sending();
    s.ctx.threadId = null;
    const pending = s.renderer.run();
    s.renderer.select({ ...s.selected, selectionEpoch: 2 });
    s.finish({ turnId: "unused" });
    await pending;
    expect(s.state.events).toEqual(["thread"]);
    expect(s.state.sending).toBe(false);
  });

  test("추가 지시는 원문 그대로 대상 턴에만 보내고 접수 턴이 달라도 재시도하지 않는다", async () => {
    const s = await sending("  추가 지시  ");
    s.ctx.input = { ...s.ctx.input, working: true, turn: "running", turnId: "active" };
    const steer = s.ctx.api.steerTurn;
    s.ctx.api.steerTurn = async (...args) => {
      await steer(...args);
      return { turnId: "other" };
    };
    await s.renderer.run();
    expect(s.state.events).toEqual  (["steer:thread:active"]) ;
    expect(s.state.sent  ).toEqual  (["  추가 지시  "]      ) ;
    expect(s.state.error ).toContain("접수 여부 미확인"     ) ;
    expect(s.state.prompt).toBe     ("  추가 지시  "        ) ;
  });

  test("첨부를 읽는 사이 세션이 바뀌면 이전 요청을 보내지 않는다", async () => {
    const s       = await sending("", [{ id: "1", file: new File(["x"], "one"), thumbnail: new Blob() }]) ;
    const pending = s.renderer.run()                                                                      ;
    s.renderer.select({ ...s.selected, sessionId: "next" });
    s.state.prompt = "새 세션";
    await pending;
    expect(s.state.events     ).toEqual([]       ) ;
    expect(s.state.prompt     ).toBe   ("새 세션") ;
    expect(s.ctx.state.sending).toBe   (false    ) ;
    expect(s.state.sending    ).toBe   (false    ) ;
  });

  test("이전 전송의 늦은 실패가 이후 요청의 잠금과 대기 표시를 해제하지 않는다", async () => {
    const s       = await sending()  ;
    const pending = s.renderer.run() ;
    s.ctx.state.generation++;
    s.state.pending = "다음 요청";
    s.reject(new Error("이전 실패"));
    await pending;
    expect(s.ctx.state.sending).toBe(true       ) ;
    expect(s.state.pending    ).toBe("다음 요청") ;
    expect(s.state.error      ).toBe(""         ) ;
  });

  test("명령은 전송에서 분리하고 승인 대기 중에는 입력을 보존한다", async () => {
    const s = await sending("/model");
    await s.renderer.run();
    s.ctx.input.approvals = 1;
    s.state.prompt = "대기";
    await s.renderer.run();
    expect(s.state.events).toEqual  (["model"]) ;
    expect(s.state.notice).toContain("승인"   ) ;
    expect(s.state.prompt).toBe     ("대기"   ) ;
  });

  test("이미지 단독 요청의 실패도 순서를 보존하고 새 첨부와 충돌하면 별도 복원한다", async () => {
    const payload   = ["data:image/png;base64,first", "data:image/png;base64,second"]                                                 ;
    const makeImage = (id: string, content: string): ChatAttachment => ({ id, file: new File([content], id), thumbnail: new Blob() }) ;
    const images    = payload.map((url, index) => makeImage(String(index), url))                                                      ;
    const newImage  = makeImage("new", "new-image")                                                                                   ;
    const s         = await sending("", images)                                                                                       ;
    const pending   = s.renderer.run()                                                                                                ;
    expect(s.state.images).toEqual([]);
    s.state.images = [newImage];
    await s.started;
    s.reject(new Error("이미지 전송 실패"));
    await pending;
    expect(s.state.images      ).toEqual([newImage]) ;
    expect(s.state.failed      ).toBe   (""        ) ;
    expect(s.state.failedImages).toEqual(images    ) ;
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
    const s       = await sending()  ;
    const pending = s.renderer.run() ;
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
    const draft   = "  공백과 줄바꿈도 보존할 초안\n" ;
    const s       = await sending(draft)              ;
    const pending = s.renderer.run()                  ;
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
    const s       = await sending()  ;
    const pending = s.renderer.run() ;
    s.renderer.consumeEvents([], [s.marker]);
    s.state.prompt = "  사용자가 새로 작성한 초안\n";
    s.reject(new Error("늦은 실패"));
    await pending;
    expect(s.state.prompt).toBe("  사용자가 새로 작성한 초안\n");
    expect(s.state.sending).toBe(false);
  });

  test("새 초안과 충돌한 실패 원문은 공백·줄바꿈 그대로 별도로 보존한다", async () => {
    const draft   = "  실패한 원문\n"    ;
    const s       = await sending(draft) ;
    const pending = s.renderer.run()     ;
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
    const s       = await sending("  실패 원문\n") ;
    const pending = s.renderer.run()               ;
    s.state.prompt = "새 초안";
    s.reject(new Error("충돌 실패"));
    await pending;
    s.renderer.discardFailedDraft();
    expect(s.state.failed).toBeNull();
    expect(s.state.prompt).toBe("새 초안");
    expect(s.state.calls).toBe(1);
  });

  for (const changed of [{ sessionId: "other" }, { selectionEpoch: 2 }, { workspaceKey: "other" }, { processEpoch: "other" }]) {
    test(`선택이 바뀐 뒤 이전 전송 실패는 새 초안을 덮지 않는다: ${JSON.stringify(changed)}`, async () => {
      const s       = await sending()  ;
      const pending = s.renderer.run() ;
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

describe("대화 기록 표시", () => {
  type TranscriptProps = ComponentProps<typeof ChatTranscript>;
  const scope            = { threadId: "thread", turnId: "turn" }                                              ;
  const question : Block = { ...scope, kind: "user", id: "user", text: "질문", state: "sending", error: null } ;
  const answer   : Block = { ...scope, kind: "answer", id: "answer", text: "최종 본문", streaming: false }     ;
  const approval: Block = {
    ...scope, kind: "approval", id: "approve", requestId: 1, supported: true, open: true,
    approvalToken: "token", method: "requestApproval", state: "open", summary: "승인 요청",
  };
  const process = (id: string): Block => ({
    ...scope, id, kind: "explanation", source: "commentary", text: id, streaming: false,
  });

  function render(blocks: Block[], options: Partial<TranscriptProps> = {}) {
    const projection: Projection = {
      ...project([]), ...scope, blocks, turn: "failed",
      terminalTurns: new Map([[conversationKey(scope.threadId, scope.turnId), "failed"]]),
    };
    const props: TranscriptProps = {
      projection, events: [], activeBlocks: blocks, visibleTurnId: scope.turnId, working: false,
      agentOverview: { current: null, threadId: scope.threadId, turnResultIssues: new Map(), subagentResultIssue: null },
      finalAnswer: answer, answerId: "answer-target", currentKey: "session", rowMemory: new Map(),
      active: true, switching: false, pendingPrompt: null,
      decide: () => {}, quote: () => {}, ...options,
    };
    return renderToStaticMarkup(createElement(ChatTranscript, props));
  }

  test("빈 화면과 전환 안내는 전송 대기 질문과 동시에 나타나지 않는다", () => {
    const empty   = render([]                                            ) ;
    const loading = render([], { switching: true }                       ) ;
    const pending = render([], { switching: true, pendingPrompt: "질문" }) ;

    expect(empty  )    .toContain("저장된 대화를 여세요."             ) ;
    expect(loading)    .toContain("대화를 불러오는 중입니다."         ) ;
    expect(loading).not.toContain("저장된 대화를 여세요."             ) ;
    expect(pending).not.toContain('class="empty"'                     ) ;
    expect(pending)    .toContain('data-testid="pending-user-request"') ;
  });

  test("실제 전송 행을 받으면 같은 질문의 임시 행을 표시하지 않는다", () => {
    const pending = { pendingPrompt: "질문" };
    expect(render([], pending)).toContain('data-testid="pending-user-request"');
    const html = render([question], pending);
    expect(html).toContain('data-testid="user-request"');
    expect(html).not.toContain('data-testid="pending-user-request"');
  });

  test("Work 출처는 질문의 원본 식별자, 답변, 접힌 작업 과정과 턴을 각각 찾을 수 있다", () => {
    const html = render([{ ...question, nativeItemId: "native-user" }, process("step"), answer]);
    expect(html).toContain('data-work-native="native-user"');
    expect(html).toContain('data-work-message="answer"');
    expect(html).toContain('data-work-message="step"');
    expect(html).toContain('data-work-turn="turn"');
  });

  test("관측 TEST는 완료 턴의 결과 앵커에만 한 번 표시한다", () => {
    const other = { ...process("다른 작업"), turnId: "other" };
    const blocks = [process("첫 작업"), approval, process("승인 뒤"), answer, other];
    const projection: Projection = {
      ...project([]), ...scope, blocks, turn: "completed",
      terminalTurns: new Map([
        [conversationKey(scope.threadId, scope.turnId), "completed"],
        [conversationKey(scope.threadId, other.turnId), "completed"],
      ]),
    };
    const options = { projection, turnTests: { eligible: new Set([scope.turnId]), open: () => {} } };
    const html = render(blocks, options);
    expect(html.match(/data-testid="turn-test"/g)).toHaveLength(1);
    expect(html).toContain('data-testid="turn-test" data-turn="turn"');
    expect(html.indexOf("승인 뒤")).toBeLessThan(html.indexOf("최종 본문"));
    expect(html.indexOf("최종 본문")).toBeLessThan(html.indexOf('data-testid="turn-test"'));
    expect(html.indexOf('data-testid="turn-test"')).toBeLessThan(html.indexOf("다른 작업"));
    for (const state of [{ working: true }, { switching: true }, { pendingPrompt: "전송 중" }]) {
      expect(render(blocks, { ...options, ...state })).not.toContain('data-testid="turn-test"');
    }
  });

  test("작업을 승인 전후로 나누고 같은 턴의 작업 시간과 결과는 한 번만 표시한다", () => {
    const events: AppEvent[] = ["turn/started", "turn/completed"].map((method, index) => ({
      method, seq: index + 1, at: new Date(65_000 * index).toISOString(), kind: "notification", params: scope,
    }));
    const html = render([process("첫 작업"), process("다음 작업"), approval, process("승인 뒤")], { events });
    expect(html.match(/data-testid="turn-process"/g)).toHaveLength(2                                           ) ;
    expect(html.match(/Worked for 1m 5s/g)          ).toHaveLength(1                                           ) ;
    expect(html.match(/data-testid="turn-status"/g) ).toHaveLength(1                                           ) ;
    expect(html.indexOf("승인 뒤")                  ).toBeLessThan(html.indexOf("최종 답변을 받지 못했습니다.")) ;
    expect(html                                     ).toContain   ('data-decision="acceptForSession"'          ) ;
  });

  test("작업 묶음 유무와 관계없이 마지막 답변 아래에만 요청 총 시간을 표시한다", () => {
    const events: AppEvent[] = [{
      method: "turn/completed", seq: 9, at: new Date(222_000).toISOString(), kind: "notification",
      params: { ...scope, requestStartedMs: 50, requestEndedMs: 222_050 },
    }];
    const projection: Projection = {
      ...project([]), ...scope, blocks: [], turn: "completed",
      terminalTurns: new Map([[conversationKey(scope.threadId, scope.turnId), "completed"]]),
    };
    expect(render([], { events, projection }).match(/Worked for 3m 42s/g)).toHaveLength(1);
    for (const blocks of [[answer], [process("도구"), approval, process("계속"), { ...answer, id: "first", text: "앞" }, answer, process("뒤")]]) {
      const html = render(blocks, { events, projection: { ...projection, blocks } });
      expect(html.match(/Worked for 3m 42s/g)).toHaveLength(1);
      expect(html.indexOf("최종 본문")).toBeLessThan(html.indexOf("Worked for"));
      if (blocks.length > 1) expect(html.indexOf("Worked for")).toBeLessThan(html.indexOf("뒤"));
    }
    expect(render([answer], { events: [{ ...events[0]!, historical: true }] })).not.toContain("Worked for");
  });

  test("최종 답변을 이동 대상으로 지정하고 뒤에 작업이 와도 결과를 답변 옆에 둔다", () => {
    const html = render([answer, process("후속 작업")]);
    expect(html                                    )    .toContain   ('id="answer-target"'                ) ;
    expect(html                                    )    .toContain   ('aria-label="Codex 최종 답변"'      ) ;
    expect(html.match(/data-testid="turn-status"/g))    .toHaveLength(1                                   ) ;
    expect(html.indexOf("최종 본문")               )    .toBeLessThan(html.indexOf("요청이 실패했습니다.")) ;
    expect(html.indexOf("요청이 실패했습니다.")    )    .toBeLessThan(html.indexOf("후속 작업")           ) ;
    expect(html                                    ).not.toContain   ("최종 답변을 받지 못했습니다."      ) ;
  });

  test("턴 ID가 같아도 다른 대화의 작업과 종료 상태를 합치지 않는다", () => {
    const other = { ...process("다른 대화"), threadId: "other" } ;
    const html  = render([process("현재 대화"), other])          ;
    expect(html.match(/data-testid="turn-process"/g)).toHaveLength(2                        ) ;
    expect(html.match(/data-testid="turn-status"/g) ).toHaveLength(1                        ) ;
    expect(html.indexOf("요청이 실패했습니다.")     ).toBeLessThan(html.indexOf("다른 대화")) ;
  });

  test("종료 사건이 잘렸어도 현재 턴의 실패 안내를 한 번만 표시한다", () => {
    const projection: Projection = { ...project([]), ...scope, blocks: [question], historyTruncated: true, turn: "failed" } ;
    const html                   = render([question], { projection })                                                       ;
    expect(html                                    ).toContain   ("원본 이력의 일부를 복원할 수 없습니다.") ;
    expect(html.match(/data-testid="turn-status"/g)).toHaveLength(1                                       ) ;
    expect(html                                    ).toContain   ('data-current-turn="true"'              ) ;
  });

  test("승인 토큰이 없는 저장 이력은 결정 버튼을 노출하지 않는다", () => {
    const html = render([{ ...approval, approvalToken: null }]);
    expect(html).toContain('data-testid="approval-card"');
    expect(html).not.toContain("data-decision=");
  });

  test("준비 시간 trace를 본문에서 숨겨도 요청 실패 상태를 유지한다", () => {
    const events: AppEvent[] = [{
      method: "diagnostics/timing", seq: 1, at: "2026-12-30T00:00:00Z", kind: "notification",
      params: { traceId: "trace", phase: "request", status: "failed", elapsedMs: 2_100, source: "www", threadId: "thread" },
    }];
    const html = render([], { events });
    expect(html).not.toContain("준비 시간 확인");
    expect(html).not.toContain("Native 요청 준비");
    expect(html).toContain('data-testid="turn-status"');
    expect(html).toContain("요청이 실패했습니다.");
  });
});
