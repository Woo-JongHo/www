/** @verifies RESP-NATIVE-LIFECYCLE */
import { expect, test } from "bun:test";
import { mkdirSync } from "node:fs";
import { mkdtemp, realpath } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openProjectHost } from "../src/host/main/project-host";
import { createSessionHost } from "../src/host/main/session-host";
import { openMapStore } from "../src/node-map/main/node-map-store";
import { removeSqliteFixture } from "./fixtures/remove-sqlite-fixture";

test("프로필에 연결한 프로젝트의 두 탭은 같은 원장 세대와 대화 소유권을 사용한다", async () => {
  const root     = await realpath(await mkdtemp(join(tmpdir(), "www-host-")));
  const userData = join(root, "profile");
  const queries: string[] = [];
  const host = createSessionHost("00000000-0000-4000-8000-000000000001", true, async (_path, args) => {
    queries.push(args[0]!);
    return args[0] === "branch" ? "main" : " M file";
  });
  mkdirSync(userData);
  const ledger = host.openLedger(userData);
  try {
    openMapStore(join(root, "projects.sqlite3")).close();
    const project = openProjectHost(userData, root, root, true);
    const projectId = await project.initialProject(root);
    expect(projectId).toBe("www");
    await expect(project.initialProject(userData)).rejects.toThrow("카탈로그");
    const snapshots: string[][] = [];
    const unexpected = () => { throw Error("탭 등록 중 외부 작업을 실행했습니다."); };
    const add = (id: string) => host.addSession({
      id, workspace: root, projectId, appVersion: "fixture", ledger,
      projects: project.projects, wwwRoot: root, dist: root, ftaNodeMap: project.ftaNodeMap,
      onChanged() { snapshots.push(host.sessions.list().map(tab => tab.id)); },
      chooseDirectory: unexpected, exportReport: unexpected, openExternal: unexpected,
      onEvent: unexpected, onResources: unexpected, spawnNative: unexpected,
    });
    const first = add("first");
    const other = add("other");
    expect(snapshots).toEqual([["first"], ["first", "other"]]);
    const both = await Promise.all([first.invoke("workspace:get", []), other.invoke("workspace:get", [])]);
    expect(queries).toEqual(["branch", "status"]);
    expect(both).toMatchObject([
      { sessionId: "first", branch: "main", changes: 1 },
      { sessionId: "other", branch: "main", changes: 1 },
    ]);
    await other.invoke("workspace:get", []);
    expect(queries).toEqual(["branch", "status", "branch", "status"]);
    const { workspaceKey } = first.workspaceInfo();
    expect(other.workspaceInfo()).toMatchObject({ workspaceKey, processEpoch: "00000000-0000-4000-8000-000000000001" });
    host.sessions.reserve(first.id, workspaceKey, "thread").commit();
    expect(() => host.sessions.reserve(other.id, workspaceKey, "thread")).toThrow("다른 탭");
    await first.stop();
    host.sessions.remove(first.id);
    host.sessions.reserve(other.id, workspaceKey, "thread").commit();
    expect(host.sessions.get().id).toBe(other.id);
    const rejectSelection = () => { throw Error("선택 만료"); };
    await expect(project.run({ action: "collect" }, {
      check: rejectSelection, choose: unexpected, dashboard: unexpected,
    })).rejects.toThrow("선택 만료");
  } finally {
    host.reportAbort.abort();
    await Promise.all(host.sessions.list().map(tab => tab.stop()));
    await ledger.close();
    await removeSqliteFixture(root);
  }
});
