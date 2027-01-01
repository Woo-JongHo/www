/**
 * @verifies RESP-NATIVE-PROJECTS
 * @verifies RESP-NATIVE-LIFECYCLE
 */
import { expect, test } from "bun:test";
import { randomUUID } from "node:crypto";
import { mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createSessionChannels } from "../src/bridge/main/channels";
import { readDashboardWork, readWorkCatalog } from "../src/dashboard/main/dashboard";
import { registerProjectQueries } from "../src/dashboard/main/queries";
import type { DashboardProject } from "../src/contracts/model/dashboard";

async function fixture(run: (project: DashboardProject) => Promise<void>) {
  const path = await realpath(await mkdtemp(join(tmpdir(), "www-work-catalog-")));
  try { await run({ key: "www", path, name: "WWW", kind: "www" }); }
  finally { await rm(path, { recursive: true, force: true }); }
}

async function save(root: string, folder: string, count: number, id = "work-" + randomUUID()) {
  const path = join(root, "docs", "work", folder);
  await mkdir(path, { recursive: true });
  const criteria = Array.from({ length: count }, (_, i) => ({
    id: "AC-" + i, description: "명세 " + i, required: true, result: "unverified", evidence: [],
  }));
  await writeFile(join(path, "work.json"), JSON.stringify({
    schemaVersion: 2, id, title: folder, status: "ready", owner: "dev", areas: ["dev"], blockedReason: null, criteria,
    workflow: { verifications: [{
      id: "attempt-" + randomUUID(), startedAt: "2026-12-25T00:00:00.000Z", executor: "process", source: { digest: "a".repeat(64) },
      requestedCommand: "비공개 실행 원문", result: "failed", criterionIds: ["AC-0"],
    }] },
  }));
  await writeFile(join(path, "verification.md"), "비공개 문서 원문");
  return id;
}

test("프로젝트 1,938개와 개별 5개의 명세는 같은 상태와 결정을 사용하고 목록에서 원문을 제외한다", () => fixture(async project => {
  const workId = await save(project.path, "작업", 5);
  for (const count of [480, 481, 482, 490]) await save(project.path, String(count), count);
  const directory = join(project.path, ".www", "work-decisions");
  await mkdir(directory, { recursive: true });
  const entries = ["draft", "propose", "adopt"].map((action, expectedRevision) => ({
    at: "2026-12-24T00:00:00.000Z", actor: "검토자",
    command: {
      action, expectedRevision, workId, projectKey: project.key, threadId: "대화", digest: "b".repeat(64),
      id: "D-06", version: expectedRevision ? 1 : 0, title: "탭", statement: "순서 유지", reason: "복구", criterionIds: ["AC-0"],
    },
  }));
  await writeFile(join(directory, workId + ".json"), JSON.stringify(entries));
  const catalog = await readWorkCatalog(project);
  const detail = await readDashboardWork([project], project.key, workId);
  expect(detail.criteria).toHaveLength(5);
  expect(detail.verification?.runs[0]?.name).toBe("비공개 실행 원문");
  expect(catalog.flatMap(work => work.criteria)).toHaveLength(1938);
  const item = catalog.find(work => work.workId === workId);
  expect(item?.criteria).toEqual(detail.criteria);
  expect(item?.decisions).toEqual(detail.decisions);
  expect(item?.decisions?.[0]?.status).toBe("adopted");
  expect(catalog.every(work => !work.verification && !work.decisionEvents && !work.documents.length)).toBe(true);
  expect(JSON.stringify(catalog)).not.toContain("비공개");
}));

test("작업이 없는 프로젝트와 중복 UUID로 불완전한 프로젝트를 구분한다", () => fixture(async project => {
  expect(await readWorkCatalog(project)).toEqual([]);
  const id = await save(project.path, "원본", 1);
  await save(project.path, "중복", 1, id);
  await expect(readWorkCatalog(project)).rejects.toThrow("중복");
}));

test("등록되지 않은 프로젝트, 다른 선택, 금지된 범위, 조회 중 세대 변경을 거부한다", () => fixture(async project => {
  let generation = 1;
  const channels = createSessionChannels(() => false, () => {});
  const current = { projectId: project.key, workspaceKey: "wk", groupId: "g", group: "그룹", name: "WWW", path: project.path, favorite: false };
  registerProjectQueries(channels.handle, {
    wwwRoot: project.path, workspace: () => project.path,
    async projects() { return [current, { ...current, projectId: "other", path: "/other" }, { ...current, projectId: "fta-origin" }]; },
    assertSelection(value) { if (value !== generation) throw Error("이전 세대"); },
  });
  const query = (key: unknown) => channels.invoke("dashboard:catalog", [generation, key]);
  for (const key of ["other", "unknown", "fta-origin", { projectKey: "www" }]) await expect(query(key)).rejects.toThrow("프로젝트");
  const pending = query(project.key);
  generation++;
  await expect(pending).rejects.toThrow("이전 세대");
  await expect(query(project.key)).resolves.toEqual([]);
}));
