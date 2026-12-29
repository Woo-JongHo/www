/** @verifies RESP-HARNESS-WORK-PANEL */
import { expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { renderToStaticMarkup } from "react-dom/server";
import { createElement } from "react";
import { nativeWorkPanelContext, projectWorkPanel, workVerificationState, type WorkPanelSnapshot } from "../src/work-panel/model/work-panel";
import { createSessionChannels } from "../src/bridge/main/channels";
import { registerVerificationRead } from "../src/work-panel/main/verification";
import { createWorkPanelSession } from "../src/work-panel/main/work-panel-session";
import { WorkPanelVerification, WorkPanelView } from "../src/work-panel/renderer/work-panel-view";
import type { AppEvent, DashboardWorkDetail } from "../src/shared";
import { mkdtemp, mkdir, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { readWorkPanelBinding, restoreWorkPanelBinding, saveWorkPanelBinding, saveWorkPanelTransition } from "../src/work-panel/main/work-panel-binding";

const detail: DashboardWorkDetail = {
  projectKey: "www", workId: "work-36d312bc-a767-4e3e-a581-01898b35f75f", title: "하네스 패널", sourcePath: "docs/work/Chat/143/work.json",
  status: "verifying", owner: "ui", areas: ["ui"], blockedReason: "실행본 확인 필요", nextAction: "verify", capturedAt: "2026-12-15T00:00:00.000Z",
  currentTaskId: "panel", digest: "a".repeat(64), plan: [{ taskId: "panel", goal: "패널을 확인한다.", dependencies: [], criterionIds: ["WORK-3"], verification: "bun test" }],
  criteria: [{ id: "WORK-3", description: "현재성", required: true, result: "passed", evidenceCount: 1, applicability: { status: "stale", reasons: ["소스 변경"] } }], documents: [],
};
const event = (seq: number, params: unknown): AppEvent => ({ seq, at: `2026-12-15T00:00:0${seq}.000Z`, kind: "notification", method: "www/workPanel", params });

test("대화를 바꾸면 늦게 끝난 작업판 조회는 이전 연결을 저장하거나 게시하지 않는다", async () => {
  const delayed = Promise.withResolvers<DashboardWorkDetail>();
  const published: string[] = [];
  const stored: string[] = [];
  const panel = createWorkPanelSession({
    publish: snapshot => { published.push(snapshot.threadId); },
    store: async (_root, snapshot) => { stored.push(snapshot.threadId); },
    verificationPending: () => false,
    canRefresh: () => false,
    refresh: async () => {},
    read: async project => project.path === "/a" ? delayed.promise : detail,
  });
  try {
    const previous = panel.select("/a", "a", [detail.workId], true, () => true);
    panel.reset();
    await panel.select("/b", "b", [detail.workId], true, () => true);
    delayed.resolve(detail);
    expect(await previous).toBeNull();
    expect(panel.snapshot?.threadId).toBe("b");
    expect(stored).toEqual(["b"]);
    expect(published).toEqual(["b"]);
  } finally {
    panel.reset();
  }
});

test("패널은 같은 대화의 마지막 하네스 snapshot만 표시하고 Native 답변을 상태로 해석하지 않는다", () => {
  const rows = [event(1, { threadId: "a", state: "available", workId: detail.workId, detail, reason: null, capturedAt: detail.capturedAt }),
    { seq: 2, at: "2026-12-15T00:00:02.000Z", kind: "notification" as const, method: "item/completed", params: { threadId: "a", text: "완료했습니다" } },
    event(3, { threadId: "b", state: "failed", workId: null, detail: null, reason: "읽기 실패", capturedAt: detail.capturedAt })];
  expect(projectWorkPanel(rows, "a")?.detail?.status).toBe("verifying");
  expect(projectWorkPanel(rows, "b")?.state).toBe("failed");
  expect(projectWorkPanel(rows, "missing")).toBeNull();
});

test("저장 중 새 작업을 선택하면 이전 요청은 같은 대화의 영구 연결을 덮지 않는다", async () => {
  const root = await realpath(await mkdtemp(join(tmpdir(), "www-work-panel-stale-write-")));
  const enteredStore = Promise.withResolvers<void>();
  const resumeStore = Promise.withResolvers<void>();
  const oldId = detail.workId;
  const newId = "work-ef8c37ca-d7b1-46a8-91f4-88280915169d";
  const published: (string | null)[] = [];
  const threadId = "same-thread";
  const panel = createWorkPanelSession({
    publish: snapshot => { published.push(snapshot.workId); },
    verificationPending: () => false,
    canRefresh: () => false,
    refresh: async () => {},
    read: async (_project, workId) => ({ ...detail, workId }),
    store: async (workspace, snapshot, canCommit) => {
      if (!snapshot.workId) throw Error("이 시나리오에는 작업 UUID가 필요합니다.");
      if (snapshot.workId === oldId) {
        enteredStore.resolve();
        await resumeStore.promise;
      }
      await saveWorkPanelBinding(workspace, snapshot.threadId, snapshot.workId, canCommit);
    },
  });
  const previous = panel.select(root, threadId, [oldId], true, () => true);
  try {
    await enteredStore.promise;
    expect((await panel.select(root, threadId, [newId], true, () => true))?.workId).toBe(newId);
    resumeStore.resolve();
    expect(await previous).toBeNull();
    expect(await readWorkPanelBinding(root, threadId)).toMatchObject({ state: "bound", workId: newId });
    expect(published).toEqual([newId]);
  } finally {
    resumeStore.resolve();
    await previous.catch(() => undefined);
    panel.reset();
    await rm(root, { recursive: true, force: true });
  }
});

test("완료 표시는 현재 실행과 필수 기준이 유효하고 확인이 끝난 경우로 제한한다", () => {
  const done: DashboardWorkDetail = {
    ...detail, status: "done", verification: { currentRunIds: ["run"], runs: [] },
    criteria: [{ ...detail.criteria[0], applicability: { status: "current", reasons: [] } }],
  };
  const panel: WorkPanelSnapshot = { threadId: "a", state: "available", workId: done.workId, detail: done, reason: null, capturedAt: done.capturedAt };
  expect(workVerificationState(panel).complete).toBe(true);
  expect(workVerificationState(panel, true)).toMatchObject({ checking: true, complete: false });
  expect(workVerificationState({ ...panel, verificationPending: true }).complete).toBe(false);
  expect(workVerificationState({ ...panel, detail: { ...done, criteria: detail.criteria } }).complete).toBe(false);
  expect(workVerificationState({ ...panel, detail: { ...done, verification: { currentRunIds: [], runs: [] } } }).complete).toBe(false);
});

test("현재성·차단 상태를 고정 검증 영역과 다음 Native 입력에 함께 보존한다", () => {
  const snapshot = projectWorkPanel([event(1, { threadId: "a", state: "available", workId: detail.workId, detail, reason: null, capturedAt: detail.capturedAt })], "a");
  const context = nativeWorkPanelContext(snapshot);
  expect(context).toContain("다음 행동: verify");
  expect(context).toContain("현재 작업: panel");
  expect(context).toContain("계획: panel:패널을 확인한다.");
  expect(context).toContain("차단 사유: 실행본 확인 필요");
  expect(context).toContain("WORK-3:passed/stale");
  const verification = renderToStaticMarkup(createElement(WorkPanelVerification, { verification: workVerificationState(snapshot) }));
  expect(verification).toContain("재검증 필요");
  expect(renderToStaticMarkup(createElement(WorkPanelView, { panel: snapshot }))).toContain("실행본 확인 필요");
});

test("추가 지시 실패의 오래된 복원과 삭제는 새 작업 연결을 보존한다", async () => {
  const root = await realpath(await mkdtemp(join(tmpdir(), "www-work-panel-stale-rollback-")));
  try {
    for (const hadBinding of [true, false]) {
      const threadId = hadBinding ? "restore-old" : "remove-first";
      const previous = hadBinding ? await saveWorkPanelBinding(root, threadId, "old-work") : null;
      await saveWorkPanelTransition(root, threadId, { state: "pending", workId: "rejected-work" });
      let selected = true;
      const rollback = restoreWorkPanelBinding(root, threadId, previous, () => selected)
        .then(() => null, (error: unknown) => error);
      selected = false;
      const current = await saveWorkPanelBinding(root, threadId, "new-work");
      expect(String(await rollback)).toContain("작업판 선택이 변경");
      expect(await readWorkPanelBinding(root, threadId)).toEqual(current);
    }
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("잘못된 snapshot은 추정해 표시하지 않고 실패 상태는 사유를 보인다", () => {
  const malformed = event(1, { threadId: "a", state: "available", workId: detail.workId, detail: null, reason: null, capturedAt: detail.capturedAt });
  expect(projectWorkPanel([malformed], "a")).toBeNull();
  const failure = projectWorkPanel([event(2, { threadId: "a", state: "failed", workId: detail.workId, detail: null, reason: "읽기 실패", capturedAt: detail.capturedAt })], "a");
  const html = renderToStaticMarkup(createElement(WorkPanelView, { panel: failure }));
  expect(html).toContain("읽기 실패");
});

test("서로 다른 대화의 원자 바인딩은 병렬 저장에도 서로 잃지 않으며 .www 별칭을 거부한다", async () => {
  const root = await mkdtemp(join(tmpdir(), "www-work-panel-binding-"));
  await Promise.all([
    saveWorkPanelBinding(root, "thread-a", "work-36d312bc-a767-4e3e-a581-01898b35f75f"),
    saveWorkPanelBinding(root, "thread-b", "work-36d312bc-a767-4e3e-a581-01898b35f75f"),
  ]);
  expect((await readWorkPanelBinding(root, "thread-a"))?.threadId).toBe("thread-a");
  expect((await readWorkPanelBinding(root, "thread-b"))?.threadId).toBe("thread-b");
  const unsafe = await mkdtemp(join(tmpdir(), "www-work-panel-unsafe-"));
  const outside = await mkdtemp(join(tmpdir(), "www-work-panel-outside-"));
  await symlink(outside, join(unsafe, ".www"));
  await expect(saveWorkPanelBinding(unsafe, "thread", "work-36d312bc-a767-4e3e-a581-01898b35f75f")).rejects.toThrow("상위 .www");
});

test("이전 JSON은 bound로 읽고 pending·ambiguous 전이와 이전 상태 복원을 원자적으로 보존한다", async () => {
  const root = await realpath(await mkdtemp(join(tmpdir(), "www-work-panel-transition-")));
  const thread = "thread-transition";
  const legacyWork = "work-36d312bc-a767-4e3e-a581-01898b35f75f";
  const hash = createHash("sha256").update(`${root}\0${thread}`).digest("hex");
  await mkdir(join(root, ".www", "work-panel"), { recursive: true });
  await writeFile(join(root, ".www", "work-panel", `binding-${hash}.json`), JSON.stringify({ workspace: root, threadId: thread, workId: legacyWork, updatedAt: "2026-12-15T00:00:00.000Z" }));
  const legacy = await readWorkPanelBinding(root, thread);
  expect(legacy).toMatchObject({ state: "bound", workId: legacyWork });
  const pending = await saveWorkPanelTransition(root, thread, { state: "pending", workId: legacyWork });
  expect(await readWorkPanelBinding(root, thread)).toEqual(pending);
  const pendingWithoutWork = await saveWorkPanelTransition(root, thread, { state: "pending", workId: null });
  expect(pendingWithoutWork).toMatchObject({ state: "pending", workId: null });
  const ambiguous = await saveWorkPanelTransition(root, thread, { state: "ambiguous", workId: null });
  expect(ambiguous).toMatchObject({ state: "ambiguous", workId: null });
  await restoreWorkPanelBinding(root, thread, legacy);
  expect(await readWorkPanelBinding(root, thread)).toEqual(legacy);
  await restoreWorkPanelBinding(root, thread, null);
  expect(await readWorkPanelBinding(root, thread)).toBeNull();
});

test("원문을 읽는 동안 같은 작업의 패널 갱신이 실패하면 이전 결과를 반환하지 않는다", async () => {
  const root = "/workspace";
  const threadId = "thread";
  let failRefresh = false;
  const panel = createWorkPanelSession({
    publish() {}, verificationPending: () => false, canRefresh: () => false,
    refresh: async () => null,
    read: async () => {
      if (failRefresh) throw new Error("read failed");
      return detail;
    },
  });
  const refresh = () => panel.select(root, threadId, [detail.workId], false, () => true);
  const channels = createSessionChannels(() => false, () => {});
  const request = { threadId, workId: detail.workId, attemptId: "attempt", path: "output" };
  const invoke = () => channels.invoke("verification:artifact", [threadId, request]);
  let reads = 0;
  registerVerificationRead(channels.handle, expected => expect(expected).toBe(threadId),
    () => ({ root, threadId, binding: panel.snapshot, bindingEpoch: panel.bindingEpoch }),
    async () => {
      reads++;
      await refresh();
      return "원문";
    });
  try {
    await refresh();
    await expect(invoke()).resolves.toBe("원문");
    failRefresh = true;
    await expect(invoke()).rejects.toThrow("작업이 바뀌었습니다");
    expect(panel.snapshot).toMatchObject({ state: "failed", threadId, workId: detail.workId });
    await expect(invoke()).rejects.toThrow("현재 대화");
    expect(reads).toBe(2);
  } finally { panel.reset(); }
});

test("조회 중 실패·다른 작업·초기화를 거쳐 같은 연결로 돌아와도 이전 원문을 폐기한다", async () => {
  const threadId = "thread";
  const panel = createWorkPanelSession({
    publish() {}, verificationPending: () => false, canRefresh: () => false,
    refresh: async () => null, read: async () => detail,
  });
  const channels = createSessionChannels(() => false, () => {});
  const request = { threadId, workId: detail.workId, attemptId: "attempt", path: "output" };
  const invoke = () => channels.invoke("verification:artifact", [threadId, request]);
  const root = "/workspace";
  registerVerificationRead(channels.handle, expected => expect(expected).toBe(threadId),
    () => ({ root, threadId, binding: panel.snapshot, bindingEpoch: panel.bindingEpoch }), async () => "원문");
  try {
    const initial = await panel.select(root, threadId, [detail.workId], false, () => true);
    if (!initial) throw Error("작업 패널이 필요합니다.");
    for (const transition of [
      () => panel.apply({ ...initial, state: "failed", detail: null }),
      () => panel.apply({ ...initial, workId: "another" }),
      () => panel.reset(),
    ]) {
      const pending = invoke();
      transition();
      panel.publish(initial);
      await expect(pending).rejects.toThrow("작업이 바뀌었습니다");
      await expect(invoke()).resolves.toBe("원문");
    }
  } finally { panel.reset(); }
});
