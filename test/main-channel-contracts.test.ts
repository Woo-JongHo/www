/** @verifies RESP-NATIVE-LIFECYCLE */
import { expect, test } from "bun:test";
import { resolve } from "node:path";
import { createSessionChannels } from "../src/bridge/main/channels";
import { registerProjectQueries } from "../src/dashboard/main/queries";
import { commandFrom } from "../src/operations/main/operations";
import { registerSessionReports } from "../src/reports/main/session";

function unexpected(): never { throw Error("거절된 요청에서 외부 동작을 실행했습니다."); }

test("지도 조회 중 같은 경로를 다시 선택해도 이전 선택 세대의 결과는 폐기한다", async () => {
  let generation = 1;
  const channels = createSessionChannels(() => false, () => {});
  registerProjectQueries(channels.handle, {
    wwwRoot: "/www", workspace: () => "/rpa", projects: unexpected,
    assertSelection(value) {
      if (value !== generation) throw Error("이전 세대");
    },
    async nodeMap() {
      return { nodes: [], capturedAt: null, fingerprint: "old", error: null };
    },
  });
  const previous = channels.invoke("rpa:node-map", [generation]);
  generation++;
  await expect(previous).rejects.toThrow("이전 세대");
  await expect(channels.invoke("rpa:node-map", [generation])).resolves.toMatchObject({ fingerprint: "old" });
});

test("운영 요청은 전달받은 로컬 경로를 제거하고 잘못된 고정 값을 거부한다", () => {
  expect(commandFrom({ action: "choose", path: "/private" })).toEqual({ action: "choose" });
  expect(commandFrom({ action: "pin", id: "id", pinned: false })).toEqual({ action: "pin", id: "id", pinned: false });
  expect(() => commandFrom({ action: "pin", id: "id", pinned: "false" })).toThrow();
  expect(() => commandFrom({ action: "resolve", id: "x".repeat(2049) })).toThrow();
});

test("보고서 열람 위치를 바꿔도 자동 보고서 수집은 현재 프로젝트를 유지한다", async () => {
  const roots: string[] = [];
  const channels = createSessionChannels(() => false, () => {});
  const session = registerSessionReports(channels.handle, {
    workspace: "/project", reports: { enabled: false },
    reportHarness(root) {
      roots.push(root);
      return { enqueue: unexpected, retry: unexpected, list: async () => [] };
    },
    chooseDirectory: async () => "/archive",
    exportReport: unexpected, publish: unexpected, isCurrent: () => true,
  });
  await expect(channels.invoke("reports:choose", [])).resolves.toBe(true);
  session.useWorkspace("/next");
  await expect(channels.invoke("reports:native-enabled", ["true"])).rejects.toThrow("boolean");
  await expect(channels.invoke("reports:native-status", [])).resolves.toEqual({ enabled: false, jobs: [] });
  expect(roots).toEqual(["/project", "/next", resolve("/archive")]);
});
