/**
 * @verifies RESP-NATIVE-LIFECYCLE
 */
import { expect, test } from "bun:test";
import { createBoxboxUpdater, installedVersion, releaseNotes } from "../src/app/main/boxbox-update";

function fixture() {
  const actions: string[] = [];
  const state = { current: "0.3.9", latest: "0.3.10", accepted: true };
  const tools = {
    installed: async (): Promise<string | null> => state.current,
    latestVersion: async () => state.latest,
    notes: async (version: string): Promise<string | undefined> => "변경 " + version,
    install: async (version: string) => { actions.push("설치 " + version); state.current = version; },
  };
  const update = createBoxboxUpdater(async (_current, version, notes) => {
    actions.push("확인 " + version + " " + notes);
    return state.accepted;
  }, tools);
  return { state, tools, update, actions };
}

test("설치된 활성 Codex BoxBox만 선택한다", () => {
  const item = { pluginId: "boxbox@boxbox-plugins", enabled: true, installed: true, version: "0.3.1" };
  expect(installedVersion({ installed: [item] })).toBe("0.3.1");
  for (const changed of [{ enabled: false }, { installed: false }, { pluginId: "other" }]) {
    expect(installedVersion({ installed: [{ ...item, ...changed }] })).toBeNull();
  }
  expect(() => installedVersion({ installed: [{ ...item, version: "not-a-version" }] })).toThrow();
});

test("변경 사항을 표시할 때 지정한 정식 태그만 추출한다", () => {
  const text = "## [Unreleased]\n미출시\n## [0.3.10] - 2026-01-01\n### Added\n- **개선**\n## [0.3.9]\n이전";
  expect(releaseNotes(text, "0.3.10")).toBe("Added\n- 개선");
  expect(releaseNotes(text, "0.3.1")).toBeUndefined();
});

test("새 버전만 제안하며 취소와 오래된 버전 요청에는 설치하지 않는다", async () => {
  const { update, actions, state } = fixture();
  expect(await update()).toEqual({ current: "0.3.9", latest: "0.3.10", state: "available" });
  await update("0.4.1");
  expect(actions).toEqual([]);
  state.accepted = false;
  await update(state.latest);
  expect(actions).toEqual(["확인 0.3.10 변경 0.3.10"]);
  state.current = "0.4.0";
  expect((await update())?.state).toBe("current");
  state.current = "0.3.10-rc.1";
  expect((await update())?.state).toBe("available");
});

test("중복 요청은 확인한 하나의 버전만 설치하고 Codex 등록을 재조회한다", async () => {
  const { update, actions, state } = fixture();
  const [a, b] = await Promise.all([update(state.latest), update(state.latest)]);
  expect(a).toEqual({ state: "installed", current: "0.3.10" });
  expect(b).toEqual(a);
  expect(actions).toEqual(["확인 0.3.10 변경 0.3.10", "설치 0.3.10"]);
  expect((await update())?.state).toBe("installed");
});

test("조회·설치 실패와 등록 불일치, 변경 사항 누락을 구별한다", async () => {
  const { update, tools, actions } = fixture();
  tools.install = async () => { throw Error("설치 실패"); };
  tools.notes = async () => { throw Error("네트워크"); };
  expect((await update("0.3.10"))?.state).toBe("failed");
  expect(actions[0]).toContain("변경 사항을 불러오지 못했습니다");
  tools.install = async version => { actions.push("미등록 " + version); };
  expect((await update("0.3.10"))?.state).toBe("failed");
  tools.latestVersion = async () => "1.0.0 --invalid";
  expect((await update("1.0.0 --invalid"))?.state).toBe("offline");
  tools.latestVersion = async () => { throw Error("네트워크"); };
  expect((await update())?.state).toBe("offline");
  tools.installed = async () => null;
  expect(await update()).toBeNull();
});


test("첫 Codex 조회 오류는 재시도할 수 있고 재조회 시 복구한다", async () => {
  const { update, tools } = fixture();
  tools.installed = async () => { throw Error("Codex 조회 오류"); };
  expect(await update()).toEqual({ current: null, state: "offline" });
  tools.installed = async () => "0.3.10";
  expect(await update()).toEqual({ current: "0.3.10", state: "current" });
});
