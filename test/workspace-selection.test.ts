/** @verifies RESP-CHAT-WORKSPACE */
import      { expect, test            } from "bun:test"                               ;
import      { mergeCatalog            } from "../src/workspace/selection/catalog"     ;
import      { createTransitions       } from "../src/workspace/selection/transitions" ;
import type { TransitionContext       } from "../src/workspace/selection/transitions" ;
import type {
              ConversationSelection ,
              ConversationSummary   ,
              ScopedAppEvent        ,
              WorkspaceSelection
                                      } from "../src/shared"                          ;

function thread(id: string, title = id): ConversationSummary {
  return { id, title, preview: "", cwd: "/", updatedAt: null, status: "idle" };
}

test("이전 페이지를 합칠 때 중복 항목을 갱신하고 자동 갱신은 마지막 커서를 보존한다", () => {
  const first     = { threads: [thread("a"), thread("b")], nextCursor: "two", loadedEarlierPages: false }             ;
  const second    = mergeCatalog(first, { threads: [thread("b", "갱신"), thread("c")], nextCursor: "three" }, "more") ;
  const latest    = { threads: [thread("d"), thread("a")], nextCursor: "new" }                                        ;
  const refreshed = mergeCatalog(second, latest, "background")                                                        ;
  expect(second.threads.map(item => item.title)  ).toEqual(["a", "갱신", "c"]                      ) ;
  expect(refreshed.threads.map(item => item.id)  ).toEqual(["d", "a", "b", "c"]                    ) ;
  expect(refreshed.nextCursor                    ).toBe   ("three"                                 ) ;
  expect(mergeCatalog(refreshed, latest, "reset")).toEqual({ ...latest, loadedEarlierPages: false }) ;
  expect(first.threads.map(item => item.title)   ).toEqual(["a", "b"]                              ) ;
});

const before: WorkspaceSelection = {
  sessionId: "tab", workspaceKey: "a", selectionEpoch: 1, processEpoch: "host",
  path: "/a", name: "A", branch: null, changes: 0,
};
const after   = { ...before, workspaceKey: "b", path: "/b", selectionEpoch: 2 }                                              ;
const project = { workspaceKey: "b", path: "/b", group: "개발", groupId: "dev", name: "B", projectId: "b", favorite: false } ;

function event(seq: number, selection: WorkspaceSelection, threadId: string | null): ScopedAppEvent {
  return { ...selection, seq, at: "", kind: "notification", method: "item/started", params: { threadId }, connectionGeneration: 1 };
}

function fixture() {
  const calls   : string[]              = []                                                                ;
  const batches : number[][]            = []                                                                ;
  const result  : ConversationSelection = { workspace: after, events: [], threadId: null, resources: null } ;
  const ctx: TransitionContext = {
    selectionBlocked : false               ,
    selectionRef     : { current: before } ,
    threadRef        : { current: "old" }  ,
    switchingRef     : { current: false }  ,
    switchGeneration : { current: 0 }      ,
    queuedEvents     : { current: [] }     ,
    resourceQueue    : { current: [] }     ,
    api: {
      async switchProject() { calls.push("switch"); return result; },
      async connectProject() { calls.push("connect"); return null; },
      async openConversation(_, id) { calls.push("open"); return { ...result, workspace: before, threadId: id }; },
      async newConversation() { calls.push("new"); return { ...result, workspace: before }; },
    },
    rememberReading() { calls.push("save"); },
    setSwitching(value) { calls.push(value ? "lock" : "unlock"); },
    setError(message) { if (message) calls.push(message); },
    setProjectError(message) { if (message) calls.push("panel:" + message); },
    projectListOpen: () => true,
    applySelection(next) {
      ctx.selectionRef.current = next.workspace;
      ctx.threadRef.current = next.threadId;
    },
    restoreReadingState() { calls.push("restore"); },
    consumeEvents(_, live, reset, activity) {
      batches.push(live.map(item => item.seq));
      calls.push(activity ? "project" : reset ? "thread" : "replay");
    },
    acceptResources(snapshot) { calls.push("resource:" + snapshot.revision); },
    onProject(_, destination) { calls.push(destination); },
    onConversation() { calls.push("chat"); },
  };
  return { ctx, calls, batches, ...createTransitions(ctx) };
}

test("프로젝트 변경 중 재선택을 막고 새 작업 공간의 사건만 한 번 반영한다", async () => {
  const { ctx, calls, batches, changeProject, selectConversation } = fixture();
  const pending   = changeProject     (project, "dashboard") ;
  const duplicate = selectConversation("other"             ) ;
  ctx.queuedEvents.current.push(event(1, before, "old"), event(2, after, null), event(3, after, "other"));
  await Promise.all([pending, duplicate]);
  expect(batches                 ).toEqual([[2]]                                                                  ) ;
  expect(calls                   ).toEqual(["save", "lock", "switch", "restore", "project", "dashboard", "unlock"]) ;
  expect(ctx.switchingRef.current).toBe   (false                                                                  ) ;
});

test("폴더 연결 취소와 전환 실패는 원래 대화에 보류한 사건을 되돌린다", async () => {
  for (const failed of [true, false]) {
    const { ctx, calls, batches, changeProject } = fixture();
    if (failed) ctx.api.connectProject = async () => { throw new Error("Error invoking remote method 'connect': Error: 거부"); };
    const pending = changeProject({ ...project, path: "" });
    ctx.queuedEvents.current.push(event(1, before, "old"), event(2, after, null));
    await pending;
    expect(batches                     )    .toEqual  ([[1]]    ) ;
    expect(ctx.selectionRef.current    )    .toBe     (before   ) ;
    expect(ctx.switchingRef.current    )    .toBe     (false    ) ;
    expect(calls.includes("panel:거부"))    .toBe     (failed   ) ;
    expect(calls                       ).not.toContain("restore") ;
  }
});

test("저장 대화와 새 대화는 각각의 사건을 복원하고 같은 대화를 다시 열지 않는다", async () => {
  const { ctx, calls, batches, selectConversation } = fixture();
  await selectConversation("old");
  const pending = selectConversation("next");
  ctx.queuedEvents.current.push(event(1, before, "old"), event(2, before, "next"));
  await pending;
  await selectConversation(null);
  expect(batches                                ).toEqual     ([[2], []]) ;
  expect(ctx.switchGeneration.current           ).toBe        (2        ) ;
  expect(calls.filter(item => item === "thread")).toHaveLength(2        ) ;
  expect(ctx.threadRef.current).toBeNull();
});

test("조회 도중 선택 세대가 바뀌면 이전 응답으로 새 선택을 덮지 않는다", async () => {
  const { ctx, calls, selectConversation } = fixture();
  const pending = selectConversation("next");
  ctx.selectionRef.current = { ...before, selectionEpoch: 10 };
  await pending;
  expect(ctx.selectionRef.current.selectionEpoch)    .toBe     (10       ) ;
  expect(calls                                  ).not.toContain("restore") ;
  expect(ctx.switchingRef.current               )    .toBe     (false    ) ;
});

test("선택이 바뀐 뒤 도착한 오류는 새 대화에 표시하지 않는다", async () => {
  const { ctx, calls, selectConversation } = fixture();
  ctx.api.openConversation = async () => { throw new Error("이전 대화 오류"); };
  const pending = selectConversation("next");
  ctx.selectionRef.current = after;
  await pending;
  expect(calls).toEqual(["save", "lock", "unlock"]);
});

test("복원이 필요한 현재 대화만 다시 열며 다른 선택의 미확정 표시와 중복 클릭은 무시한다", async () => {
  const { ctx, calls, selectConversation } = fixture();
  ctx.reopen = { workspace: after, threadId: "old" };
  await selectConversation("old");
  ctx.reopen = { workspace: before, threadId: "other" };
  await selectConversation("old");
  expect(calls).toEqual([]);
  ctx.reopen = { workspace: before, threadId: "old" };
  const pending = selectConversation("old");
  await selectConversation("old");
  await pending;
  expect(calls).toEqual(["save", "lock", "open", "restore", "thread", "chat", "unlock"]);
});
