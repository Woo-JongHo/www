/**
 * @verifies RESP-NATIVE-PROJECTS
 * @verifies RESP-NATIVE-LIFECYCLE
 */
import { expect, test } from "bun:test";
import { randomUUID } from "node:crypto";
import { mkdir, mkdtemp, readFile, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { changeWorkDecision, readDashboardWork, readDashboardWorkPanel, withWorkDecisions } from "../src/dashboard/main/dashboard";
import { decisionCommand, type DecisionAccess } from "../src/dashboard/main/work-decisions";
import type { DashboardProject, WorkDecisionCommand } from "../src/contracts/model/dashboard";
import { selected, setup, start } from "./fixtures/native-session-setup";

const approved: DecisionAccess = { assertCurrent() {}, confirm: async () => true };

async function workspace(path = "") {
  if (!path) path = await realpath(await mkdtemp(join(tmpdir(), "www-decisions-")));
  const project: DashboardProject = { key: "www", name: "WWW", kind: "www", path };
  const folder = join(path, "docs", "work", "Chat", "001-이력");
  const workId = "work-" + randomUUID();
  await mkdir(folder, { recursive: true });
  const file = join(folder, "work.json");
  const original = JSON.stringify({
    schemaVersion: 2, id: workId, title: "작업 복원", status: "in_progress", owner: "ui", areas: ["ui"], blockedReason: null,
    criteria: ["A", "B"].map(id => ({ id, description: "탭 " + id, required: true, result: "passed", evidence: [] })),
    workflow: { role: "www-dev", requestHash: "b".repeat(64),
      authorization: { source: "direct_user_request", implementation: true, requestHash: "b".repeat(64) }, verifications: [{
      id: "attempt-" + randomUUID(), executor: "process", requestedCommand: "bun", result: "passed", startedAt: "2024-01-02T03:04:05.000Z",
      source: { digest: "a".repeat(64) }, criterionIds: ["A"], environment: { platform: "darwin", arch: "arm64" },
    }] },
  });
  await writeFile(file, original);
  const read = () => readDashboardWork([project], project.key, workId);
  async function command(action: WorkDecisionCommand["action"], version: number, fields: Partial<WorkDecisionCommand> = {}) {
    const detail = await read();
    return decisionCommand({
      action, version, workId, projectKey: project.key, threadId: "thread", id: "D-07", reason: "원래 순서를 유지",
      expectedRevision: detail.decisionRevision, digest: detail.digest, ...fields,
    });
  }
  const send = async (action: WorkDecisionCommand["action"], version: number, fields?: Partial<WorkDecisionCommand>) =>
    changeWorkDecision(project, await command(action, version, fields), approved);
  const draft = () => send("draft", 0, { title: "탭 순서", statement: "A-B-C", criterionIds: ["A"], source: "message" });
  return { project, workId, path, read, command, send, draft, file, original, close: () => rm(path, { recursive: true, force: true }) };
}

test("기각은 기존 채택본을 유지하고 다음 변경 채택은 버전·근거와 과거 검증을 보존한다", async () => {
  const w = await workspace();
  try {
    const before = await w.read();
    await w.draft();
    await w.send("propose", 1);
    await w.send("adopt", 1);
    await w.send("draft", 1, { statement: "B-A-C" });
    await w.send("propose", 2);
    await w.send("reject", 2, { reason: "순서 오류" });
    expect((await w.read()).decisions?.map(item => item.status)).toEqual(["adopted", "rejected"]);
    await w.send("draft", 1, { statement: "A-C-B", threadId: "other", criterionIds: ["B"] });
    await w.send("propose", 3);
    await w.send("adopt", 3);
    const detail = await w.read();
    expect(detail.decisions?.map(item => item.status)).toEqual(["superseded", "rejected", "adopted"]);
    expect(detail.decisions?.[1]?.reviewReason).toBe("순서 오류");
    expect(detail.decisions?.[2]).toMatchObject({ previousVersion: 1, source: "message", threadId: "thread", statement: "A-C-B" });
    expect(detail.decisionRevision).toBe(9);
    expect(detail.decisionEvents?.map(item => item.version)).toEqual([1, 1, 1, 2, 2, 2, 3, 3, 3]);
    expect(detail.criteria.map(item => item.applicability?.status)).toEqual(["stale", "stale"]);
    expect(detail.verification?.runs[0]).toMatchObject({ result: "passed", environment: "darwin/arm64" });
    expect(detail.digest).not.toBe(before.digest);
    expect((await readDashboardWorkPanel(w.project, w.workId)).digest).toBe(detail.digest);
    expect(await readFile(w.file, "utf8")).toBe(w.original);
  } finally { await w.close(); }
});

test("이전 실행과 무관한 늦은 성공은 보존하되 채택 이후의 현재 실행만 통과 근거로 쓴다", async () => {
  const w = await workspace();
  try {
    const before = await w.read();
    await w.draft();
    await w.send("propose", 1);
    const decision = await w.send("adopt", 1);
    const verification = before.verification!;
    const run = verification.runs[0]!;
    before.criteria[0]!.applicability = { status: "current", reasons: [] };
    const newer = { ...run, id: "attempt-" + randomUUID(), startedAt: new Date(Date.parse(decision.adoptedAt!) + 1).toISOString() };
    verification.runs.unshift(newer);
    verification.currentRunIds = [run.id];
    const old = await withWorkDecisions(w.path, structuredClone(before));
    expect(old.criteria[0]?.applicability?.status).toBe("stale");
    expect(old.verification?.currentRunIds).toEqual([]);
    expect(old.verification?.runs).toHaveLength(2);
    verification.currentRunIds = [newer.id];
    const refreshed = await withWorkDecisions(w.path, before);
    expect(refreshed.criteria[0]?.applicability?.status).toBe("current");
    expect(refreshed.verification?.currentRunIds).toEqual([newer.id]);
  } finally { await w.close(); }
});

test("A와 B를 함께 검증한 실행에서 A의 결정만 바뀌면 B의 근거를 유지한다", async () => {
  const w = await workspace();
  try {
    const before = await w.read();
    const verification = before.verification!;
    const run = verification.runs[0]!;
    run.criterionIds = ["A", "B"];
    verification.currentRunIds = [run.id];
    for (const item of before.criteria) item.applicability = { status: "current", reasons: [] };
    await w.draft();
    await w.send("propose", 1);
    await w.send("adopt", 1);
    const detail = await withWorkDecisions(w.path, before);
    expect(detail.criteria.map(item => item.applicability?.status)).toEqual(["stale", "current"]);
    expect(detail.verification?.currentRunIds).toEqual([run.id]);
  } finally { await w.close(); }
});

test("동일 버전을 두 창에서 채택하면 한 번만 성공하고 나머지는 충돌을 받는다", async () => {
  const w = await workspace();
  try {
    await w.draft();
    await w.send("propose", 1);
    const input = await w.command("adopt", 1);
    const commit = () => changeWorkDecision(w.project, input, approved);
    const results = await Promise.allSettled([commit(), commit()]);
    expect(results.filter(result => result.status === "fulfilled")).toHaveLength(1);
    const rejected = results.find(result => result.status === "rejected");
    expect(String(rejected?.reason)).toContain("충돌");
    await expect(commit()).rejects.toThrow("충돌");
    expect((await w.read()).decisionRevision).toBe(3);
  } finally { await w.close(); }
});

test("출처·작업·명세 범위·권한 및 승인 중 선택이나 작업 변경을 검사한다", async () => {
  const w = await workspace();
  try {
    const input = await w.command("draft", 0);
    expect(() => decisionCommand({ ...input, id: "../잘못" })).toThrow();
    expect(() => decisionCommand({ ...input, source: 33 })).toThrow();
    expect(() => decisionCommand({ ...input, reviewer: "승인자" })).toThrow();
    expect(() => decisionCommand({ ...input, action: "reject", reason: " " })).toThrow();
    await expect(w.send("draft", 0, { title: "탭", statement: "복원", criterionIds: ["없는 기준"] })).rejects.toThrow("명세");
    await w.draft();
    await expect(w.send("adopt", 1)).rejects.toThrow("충돌");
    await w.send("propose", 1);
    const adopt = await w.command("adopt", 1);
    const commit = (access: DecisionAccess) => changeWorkDecision(w.project, adopt, access);
    await expect(commit({ ...approved, confirm: undefined })).rejects.toThrow("권한");
    await expect(commit({ ...approved, confirm: async () => false })).rejects.toThrow("취소");
    let valid = true;
    await expect(commit({
      assertCurrent() { if (!valid) throw Error("대화 전환"); },
      async confirm() { valid = false; return true; },
    })).rejects.toThrow("대화 전환");
    await expect(commit({ ...approved, async confirm() {
      await writeFile(w.file, w.original.replace("작업 복원", "변경됨"));
      return true;
    } })).rejects.toThrow("충돌");
    expect((await w.read()).decisions?.[0]?.status).toBe("proposed");
  } finally { await w.close(); }
});

test("채택 확인 중 명세만 바뀌어도 변경 전 제안을 채택하지 않는다", async () => {
  const w = await workspace();
  try {
    const spec = join(w.file, "..", "spec.md");
    await writeFile(spec, "기대 순서 A-B-C");
    await w.draft();
    await w.send("propose", 1);
    const input = await w.command("adopt", 1);
    await expect(changeWorkDecision(w.project, input, {
      ...approved, async confirm() {
        await writeFile(spec, "기대 순서 C-B-A");
        return true;
      },
    })).rejects.toThrow("충돌");
    const detail = await w.read();
    expect(detail.decisions?.[0]?.status).toBe("proposed");
    expect(detail.decisionRevision).toBe(input.expectedRevision);
    expect(detail.digest).not.toBe(input.digest);
    expect((await readDashboardWorkPanel(w.project, w.workId)).digest).toBe(detail.digest);
  } finally { await w.close(); }
});

test("제안 권한으로는 확인창에 동의하더라도 채택·기각할 수 없고 요청 연결이 끊어지면 읽기만 허용한다", async () => {
  const w = await workspace();
  try {
    const proposal = w.original.replace('"implementation":true', '"implementation":false');
    await writeFile(w.file, proposal);
    expect((await w.read()).decisionAccess).toBe("propose");
    await w.draft();
    await w.send("propose", 1);
    await expect(w.send("adopt", 1)).rejects.toThrow("구현 권한");
    await expect(w.send("reject", 1)).rejects.toThrow("구현 권한");
    await writeFile(w.file, proposal.replace("b".repeat(64), "c".repeat(64)));
    expect((await w.read()).decisionAccess).toBe("read");
    await expect(w.send("draft", 0, { id: "D-08" })).rejects.toThrow("제안 권한");
  } finally { await w.close(); }
});

test("손상되거나 외부와 연결된 이력을 덮어쓰지 않고 결정 구역에 오류를 전달한다", async () => {
  const w = await workspace();
  try {
    const input = await w.command("draft", 0);
    const directory = join(w.path, ".www", "work-decisions");
    await mkdir(directory, { recursive: true });
    const path = join(directory, w.workId + ".json");
    await writeFile(path, "{");
    expect((await w.read()).decisionError).toContain("이력");
    await expect(changeWorkDecision(w.project, input, approved)).rejects.toThrow("충돌");
    expect(await readFile(path, "utf8")).toBe("{");
    await rm(path);
    await symlink(w.file, path);
    expect((await w.read()).decisionError).toContain("이력");
    expect(await readFile(w.file, "utf8")).toBe(w.original);
  } finally { await w.close(); }
});

test("Native 대화에서 연결과 네이티브 확인을 거쳐 채택한 결정이 다시 조회된다", async () => {
  const prompts: string[] = [];
  const fixture = await setup({ async confirmWorkAction(message) { prompts.push(message); return true; } });
  try {
    const w = await workspace(fixture.first);
    const session = fixture.add("decision", fixture.first);
    const threadId = await start(session);
    await session.invoke("dashboard:link", [selected(session), threadId, w.workId]);
    const send = async (action: WorkDecisionCommand["action"], version: number, fields = {}) =>
      session.invoke("dashboard:decision", [selected(session), await w.command(action, version, { ...fields, threadId })]);
    await send("draft", 0, { title: "탭 순서", statement: "A-B-C", criterionIds: ["A"] });
    await send("propose", 1);
    await expect(send("adopt", 1)).resolves.toMatchObject({ status: "adopted" });
    expect(prompts).toHaveLength(2);
    expect(prompts[1]).toContain("D-07 v1 채택");
    await expect(session.invoke("dashboard:get", [selected(session), { projectKey: "www", workId: w.workId }]))
      .resolves.toMatchObject({ decisionRevision: 3, decisions: [{ id: "D-07", status: "adopted" }] });
  } finally { await fixture.close(); }
});

test("세션에서 연결되지 않은 작업과 과거 선택 세대의 변경은 거부한다", async () => {
  const fixture = await setup();
  try {
    const session = fixture.add("decision", fixture.first);
    const selection = selected(session);
    const command = {
      projectKey: "www", workId: "work-" + randomUUID(), threadId: "other", digest: "a".repeat(64),
      id: "D-07", action: "draft", reason: "순서", version: 0, expectedRevision: 0,
    };
    const invoke = () => session.invoke("dashboard:decision", [selection, command]);
    await expect(invoke()).rejects.toThrow("현재 WWW 대화");
    await session.invoke("projects:switch", [selection, "second"]);
    await expect(invoke()).rejects.toThrow("프로젝트 선택");
    expect(fixture.children).toHaveLength(0);
  } finally { await fixture.close(); }
});
