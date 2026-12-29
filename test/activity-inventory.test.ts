/** @verifies RESP-NATIVE-LIFECYCLE */
import { test, expect } from "bun:test";
import { createActivityInventory } from "../src/activity/main/inventory";

test("카탈로그는 범위별 최신 요청만 게시하고 연결이 바뀌면 실패도 폐기한다", async () => {
  const results: unknown[] = [];
  let current = true;
  const inventory = createActivityInventory(() => ({ cwd: "/work", current: () => current }), event => results.push(event.params));
  const first = Promise.withResolvers<unknown>();
  const client = { request: () => first.promise };
  const stale = inventory.loadHooks(client);
  const thread = inventory.loadHooks(client, "thread-1");
  const failed = { request: async () => { throw Error("closed"); } };
  await inventory.loadHooks(failed);
  first.reject(Error("late"));
  await Promise.all([thread, stale]);
  expect(results).toEqual([
    { cwd: "/work", scope: "workspace", threadId: null, requestGeneration: 3, complete: false, hooks: [] },
    { cwd: "/work", scope: "thread", threadId: "thread-1", requestGeneration: 2, complete: false, hooks: [] },
  ]);
  const switched = inventory.loadSkills(failed);
  current = false;
  await switched;
  expect(results).toHaveLength(2);
  current = true;
  const cleared = inventory.loadSkills(failed);
  inventory.clear();
  await cleared;
  expect(results).toHaveLength(2);
});
