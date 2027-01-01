/** @verifies RESP-DEVELOPMENT-SERVICE */
import { expect, test } from "bun:test";
import { randomUUID } from "node:crypto";
import { mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openWork, readWork, verifyWork } from "../scripts/workflow/work.ts";
import { createSessionChannels } from "../src/bridge/main/channels";
import { readDashboardWork } from "../src/dashboard/main/dashboard";
import { registerWorkRetry } from "../src/work-panel/main/verification";
import { workPanelProject } from "../src/work-panel/main/work-panel-session";

test("승인된 동일 실패만 한 번 재실행하고 확인 중 변경·취소·다른 대화를 거부한다", async () => {
  const repo = await realpath(await mkdtemp(join(tmpdir(), "www-work-retry-")));
  try {
    await mkdir(join(repo, "docs/work"), { recursive: true });
    await mkdir(join(repo, "test"));
    await writeFile(join(repo, "docs/work/INDEX.md"), "# 작업 목차\n");
    const file = "test/sample.test.ts";
    const sample = 'import { test, expect } from "bun:test"; test("순서", () => expect("ACB").toBe("ABC"));';
    await writeFile(join(repo, file), sample);
    const args = ["test", file];
    const work = await openWork({
      repo, role: "www-dev", direct: true, requestId: "retry", request: "탭 순서 검증",
      decision: { intent: "build", area: "Work", title: "탭 순서 검증", criteria: [{ id: "AC-1", description: "탭 순서" }] },
      approval: { implementation: true, writePaths: ["test"], mutationSurfaces: ["edit"],
        verifierCommands: [JSON.stringify(["bun", ...args])], commit: false, publish: false },
      inputs: ["test"],
    });
    const workId = work.record.id;
    const criterionIds = ["AC-1"];
    const failed = await verifyWork({ repo, workId, command: "bun", args, criterionIds });
    expect(failed.result).toBe("failed");
    const detail = await readDashboardWork([workPanelProject(repo)], "www", workId);
    expect(detail.criteria[0]?.applicability).toMatchObject({ failureCurrent: true, failureRunId: failed.id });
    const channels = createSessionChannels(() => false, () => {});
    const threadId = "thread";
    const input = { workId, threadId, criterionIds, attemptId: failed.id, digest: detail.digest, requestId: randomUUID() };
    let confirmations = 0;
    let enabled = false;
    let action = "cancel";
    let client = {};
    const running: unknown[] = [];
    registerWorkRetry(channels.handle, expected => expect(expected).toBe(threadId), () => ({
      root: repo, threadId, bindingEpoch: 1, enabled, client,
      activeProject: async () => ({ workspace: repo, projectId: "www" }),
      beginRetry(target) {
        running.push(target);
        return () => { running.push(null); };
      },
      binding: { threadId, workId, state: "available", detail, reason: null, capturedAt: detail.capturedAt },
    }), async message => {
      confirmations++;
      expect(message).toContain("bun test " + file);
      if (action === "change") await writeFile(join(repo, file), sample + "\n");
      if (action === "reconnect") client = {};
      return action !== "cancel";
    });
    const invoke = (patch: Partial<typeof input> = {}) => channels.invoke("verification:retry", [threadId, { ...input, ...patch }]);
    await expect(invoke()).rejects.toThrow("실행 가능한");
    enabled = true;
    await expect(channels.invoke("verification:retry", [threadId, { ...input, command: "bun" }])).rejects.toThrow("재실행 요청");
    await expect(invoke({ threadId: "other" })).rejects.toThrow("현재 대화");
    await expect(invoke({ criterionIds: ["AC-2"] })).rejects.toThrow("현재 실패");
    expect(confirmations).toBe(0);
    await expect(invoke()).rejects.toThrow("취소");
    action = "reconnect";
    await expect(invoke()).rejects.toThrow("현재 대화");
    action = "change";
    await expect(invoke()).rejects.toThrow("현재 실패");
    await writeFile(join(repo, file), sample);
    expect(running).toEqual([]);
    action = "accept";
    const [first, second] = await Promise.all([invoke(), invoke()]);
    expect(first).toMatchObject({ result: "failed" });
    expect(second).toEqual(first);
    expect(await invoke()).toEqual(first);
    await expect(invoke({ criterionIds: ["AC-2"] })).rejects.toThrow("요청 ID");
    expect(confirmations).toBe(4);
    expect(running).toEqual([{ attemptId: failed.id, criterionIds }, null]);
    await expect(invoke({ requestId: randomUUID() })).rejects.toThrow("현재 실패");
    const { record } = await readWork({ repo, workId });
    if (record.schemaVersion !== 2) throw Error("원장 형식 오류");
    expect(record.workflow.verifications).toHaveLength(2);
    expect(record.workflow.verifications[1]?.id).not.toBe(failed.id);
  } finally {
    await rm(repo, { recursive: true, force: true });
  }
}, 30_000);
