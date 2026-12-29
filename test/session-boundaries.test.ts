/**
 * @verifies RESP-NATIVE-LIFECYCLE
 */
import { expect, test } from "bun:test";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { createHash, randomUUID } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { publishWorkReport } from "../scripts/workflow/reports.ts";
import { developmentProject } from "../src/session/main/session-projects";
import { createTurnPanel } from "../src/session/main/turn-panel";
import { readWorkPanelBinding, saveWorkPanelBinding } from "../src/work-panel/main/work-panel-binding";
import { createNativeProcesses } from "../src/session/main/processes";
import { selected, setup, start } from "./fixtures/native-session-setup";

test("개발 도구는 선택한 프로젝트에서 유일한 작업과 일치하는 계획만 읽는다", async () => {
  const fixture = await setup();
  try {
    const workId = "work-" + randomUUID();
    const folder = join(fixture.first, "docs/work/Development/001-계획");
    const content = "선택한 프로젝트 계획";
    const hash = createHash("sha256").update(content).digest("hex");
    await mkdir(folder, { recursive: true });
    await writeFile(join(folder, "work.json"), JSON.stringify({
      schemaVersion: 2, id: workId, title: "계획", status: "verifying", blockedReason: null, areas: ["ui"], owner: "ui",
      criteria: [{ id: "AC-1", description: "선택 범위", required: true, result: "unverified", evidence: [] }],
    }));
    await writeFile(join(folder, "tasks.md"), content);
    const project = developmentProject("fixture", fixture.first);
    expect(await project.hasUniqueWork(workId)).toBe(true);
    expect(await developmentProject("other", fixture.second).hasUniqueWork(workId)).toBe(false);
    expect(await project.readPlan(workId, hash)).toMatchObject({ status: "available", content });
    await writeFile(join(folder, "tasks.md"), "수정된 계획");
    expect(await project.readPlan(workId, hash)).toMatchObject({ status: "changed", content: null });
  } finally { await fixture.close(); }
});

test("추가 지시가 거부되면 기존 연결을 복구하고 접수 불명은 준비 기록을 유지한다", async () => {
  const fixture = await setup();
  try {
    const root = fixture.first;
    const thread = "turn-panel-thread";
    const previous = "work-" + randomUUID();
    const next = "work-" + randomUUID();
    const states: string[] = [];
    const panel = createTurnPanel({
      publish: snapshot => states.push(snapshot.state),
      enabled: () => true, busy: () => false, switching: () => false,
      thread: () => thread, workspace: () => root, selectionGuard: () => () => true,
    });
    await saveWorkPanelBinding(root, thread, previous, () => true);
    const steer = () => panel.steer(thread, "/plan " + next, () => true, () => true, () => true);
    const rejected = steer();
    await rejected.prepare();
    expect(await readWorkPanelBinding(root, thread)).toMatchObject({ state: "pending", workId: next });
    await rejected.reject(false);
    expect(await readWorkPanelBinding(root, thread)).toMatchObject({ state: "bound", workId: previous });
    const unknown = steer();
    await unknown.prepare();
    await unknown.reject(true);
    expect(await readWorkPanelBinding(root, thread)).toMatchObject({ state: "pending", workId: next });
    expect(states).toEqual(["failed"]);
    await panel.restore(root, thread, () => false);
    expect(states).toEqual(["failed"]);
    panel.workPanel.reset();
  } finally { await fixture.close(); }
});

test("대시보드는 등록 프로젝트만 조회하고 경로 주입과 이전 선택의 검증 원문을 거부한다", async () => {
  const fixture = await setup();
  try {
    const session = fixture.add("queries", fixture.first);
    const selection = selected(session);
    await expect(session.invoke("dashboard:get", [selection])).resolves.toMatchObject({
      projects: [{ project: { path: fixture.first } }, { project: { path: fixture.second } }],
    });
    const detail = { projectKey: "www", workId: "work-" + randomUUID(), path: fixture.second };
    await expect(session.invoke("dashboard:get", [selection, detail])).rejects.toThrow("작업 식별자");
    await expect(session.invoke("verification:artifact", [selection, detail])).rejects.toThrow("현재 대화");
    await session.invoke("projects:switch", [selection, "second"]);
    await expect(session.invoke("dashboard:get", [selection])).rejects.toThrow();
    await expect(session.invoke("verification:artifact", [selection, detail])).rejects.toThrow();
    expect(fixture.children).toHaveLength(0);
  } finally { await fixture.close(); }
});

test("보고서 내보내기는 선택 저장소의 실제 UUID를 확인하고 대화 프로젝트를 변경하지 않는다", async () => {
  const fixture = await setup();
  try {
    const session = fixture.add("reports", fixture.first);
    const workId = "work-" + randomUUID();
    const directory = join(fixture.second, "docs/work/Reports/001-시험");
    await mkdir(directory, { recursive: true });
    await writeFile(join(directory, "work.json"), JSON.stringify({
      schemaVersion: 1, id: workId, title: "시험", status: "verifying", blockedReason: null,
      criteria: [{ id: "AC-1", description: "저장소 확인", required: true, result: "unverified", evidence: [] }],
    }));
    const { report } = await publishWorkReport({
      repo: fixture.second, workId,
      narrative: {
        summary: "보고서를 저장했습니다.", before: "고르기 전", after: "고른 후", changes: ["저장소 선택"],
        decisions: ["선택 범위 준수"], limitations: ["격리된 시험"], next: ["결과 확인"],
      },
    });
    await expect(session.invoke("reports:export", [report.id])).rejects.toThrow();
    await expect(session.invoke("reports:export", [directory])).rejects.toThrow("보고서 ID");
    fixture.choose(fixture.second);
    await expect(session.invoke("reports:choose", [])).resolves.toBe(true);
    await expect(session.invoke("reports:export", [report.id])).resolves.toBeNull();
    expect(session.workspaceInfo().path).toBe(fixture.first);
  } finally { await fixture.close(); }
});

test("탭을 반복 종료하면 동일한 종료 대기를 반환하고 자식 프로세스를 정리한다", async () => {
  const fixture = await setup();
  try {
    const session = fixture.add("cleanup", fixture.first);
    await start(session);
    const stopped = session.stop();
    expect(session.stop()).toBe(stopped);
    await stopped;
    expect(fixture.children).toHaveLength(1);
    const [child] = fixture.children;
    expect(child.exitCode !== null || child.signalCode !== null).toBe(true);
    await expect(session.invoke("workspace:get", [])).rejects.toThrow("닫고 있습니다");
  } finally { await fixture.close(); }
});

test("자식이 exit한 뒤에도 출력 파이프의 close까지 탭 정리를 기다린다", async () => {
  // 손자 프로세스가 출력 파이프를 물려받아 부모 종료 뒤에 닫는다.
  const processes = createNativeProcesses(() => spawn("node", ["-e", `
    require("node:child_process").spawn(process.execPath, ["-e", "setTimeout(() => {}, 400)"],
      { stdio: ["ignore", 1, 2] }).unref();
  `]));
  const child = processes.start(process.cwd());
  const order: string[] = [];
  const closed = once(child, "close").then(() => order.push("close"));
  await once(child, "exit");
  await processes.drain();
  order.push("drain");
  await closed;
  expect(order).toEqual(["close", "drain"]);
});
