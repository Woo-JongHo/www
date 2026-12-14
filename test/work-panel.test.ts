/** @verifies RESP-HARNESS-WORK-PANEL */
import { expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { renderToStaticMarkup } from "react-dom/server";
import { createElement } from "react";
import { nativeWorkPanelContext, projectWorkPanel } from "../src/work-panel";
import { WorkPanelVerification, WorkPanelView } from "../src/work-panel-view";
import type { AppEvent, DashboardWorkDetail } from "../src/shared";
import { mkdtemp, mkdir, realpath, symlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { readWorkPanelBinding, restoreWorkPanelBinding, saveWorkPanelBinding, saveWorkPanelTransition } from "../src/work-panel-binding";

const detail: DashboardWorkDetail = {
  projectKey: "www", workId: "work-36d312bc-a767-4e3e-a581-01898b35f75f", title: "하네스 패널", sourcePath: "docs/work/Chat/143/work.json",
  status: "verifying", owner: "ui", areas: ["ui"], blockedReason: "실행본 확인 필요", nextAction: "verify", capturedAt: "2026-12-15T00:00:00.000Z",
  currentTaskId: "panel", digest: "a".repeat(64), plan: [{ taskId: "panel", goal: "패널을 확인한다.", dependencies: [], criterionIds: ["WORK-3"], verification: "bun test" }],
  criteria: [{ id: "WORK-3", description: "현재성", required: true, result: "passed", evidenceCount: 1, applicability: { status: "stale", reasons: ["소스 변경"] } }], documents: [],
};
const event = (seq: number, params: unknown): AppEvent => ({ seq, at: `2026-12-15T00:00:0${seq}.000Z`, kind: "notification", method: "www/workPanel", params });

test("패널은 같은 대화의 마지막 하네스 snapshot만 표시하고 Native 답변을 상태로 해석하지 않는다", () => {
  const rows = [event(1, { threadId: "a", state: "available", workId: detail.workId, detail, reason: null, capturedAt: detail.capturedAt }),
    { seq: 2, at: "2026-12-15T00:00:02.000Z", kind: "notification" as const, method: "item/completed", params: { threadId: "a", text: "완료했습니다" } },
    event(3, { threadId: "b", state: "failed", workId: null, detail: null, reason: "읽기 실패", capturedAt: detail.capturedAt })];
  expect(projectWorkPanel(rows, "a")?.detail?.status).toBe("verifying");
  expect(projectWorkPanel(rows, "b")?.state).toBe("failed");
  expect(projectWorkPanel(rows, "missing")).toBeNull();
});

test("현재성·차단 상태를 고정 검증 영역과 다음 Native 입력에 함께 보존한다", () => {
  const snapshot = projectWorkPanel([event(1, { threadId: "a", state: "available", workId: detail.workId, detail, reason: null, capturedAt: detail.capturedAt })], "a");
  const context = nativeWorkPanelContext(snapshot);
  expect(context).toContain("다음 행동: verify");
  expect(context).toContain("현재 작업: panel");
  expect(context).toContain("계획: panel:패널을 확인한다.");
  expect(context).toContain("차단 사유: 실행본 확인 필요");
  expect(context).toContain("WORK-3:passed/stale");
  const verification = renderToStaticMarkup(createElement(WorkPanelVerification, { panel: snapshot }));
  expect(verification).toContain("재검증 필요");
  expect(renderToStaticMarkup(createElement(WorkPanelView, { panel: snapshot }))).toContain("실행본 확인 필요");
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
