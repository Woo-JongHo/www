/**
 * @verifies RESP-NATIVE-LIFECYCLE
 */
import { afterEach, expect, test } from "bun:test";
import { execFileSync } from "node:child_process";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createWorkspaceMetadataReader } from "../src/session/main/workspace-metadata";

const roots: string[] = [];
afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

function tempRoot(): string {
  const root = mkdtempSync(join(tmpdir(), "workspace metadata "));
  roots.push(root);
  return root;
}

test("공백 경로와 다른 저장소를 조회하고 완료 후 변경을 다시 읽는다", async () => {
  const root = tempRoot();
  const first = join(root, "first repo");
  const second = join(root, "second repo");
  for (const path of [first, second]) {
    mkdirSync(path);
    execFileSync("git", ["init", "-b", path === first ? "first" : "second", path]);
  }
  writeFileSync(join(first, "new file"), "content");
  const read = createWorkspaceMetadataReader();
  expect(await Promise.all([read(first), read(second)])).toEqual([
    { branch: "first", changes: 1 },
    { branch: "second", changes: 0 },
  ]);
  writeFileSync(join(first, "another"), "content");
  expect(await read(first)).toEqual({ branch: "first", changes: 2 });
  expect(await read(root)).toEqual({ branch: null, changes: 0 });
});

test("같은 경로의 두 Git 조회는 실행 중에만 공유하고 실패 뒤 새로 읽는다", async () => {
  const gate = Promise.withResolvers<void>();
  const calls: string[] = [];
  const read = createWorkspaceMetadataReader(async (_path, args) => {
    calls.push(args[0]!);
    await gate.promise;
    if (calls.length <= 2) throw new Error("일시적 조회 실패");
    return args[0] === "branch" ? "main" : " M file.ts";
  });
  const first = read("project");
  expect(read("project")).toBe(first);
  expect(calls).toEqual(["branch", "status"]);
  gate.resolve();
  await expect(first).rejects.toThrow("일시적 조회 실패");
  expect(await read("project")).toEqual({ branch: "main", changes: 1 });
  expect(calls).toEqual(["branch", "status", "branch", "status"]);
});
