/** @verifies RESP-TOOLING-MAP-VALIDATION */
import { expect, test } from "bun:test";
import { readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { managedArchitectureSources } from "../scripts/architecture-contract.ts";

const root = join(import.meta.dir, "..");
const guide = readFileSync(join(root, "docs/architecture/modules.md"), "utf8");

test("기능별 안내가 모든 제품 모듈과 실제 진입점·집중 검사를 포함한다", () => {
  const files = managedArchitectureSources(root);
  const features = new Set(files.filter(file => /^src\/[^/]+\//.test(file)).map(file => file.split("/")[1]));
  const documented = guide.split("\n").filter(line => line.startsWith("|") && line.includes("|src/")).map(line => {
    const [, feature, entry, , check] = line.split("|");
    expect(entry.startsWith("src/" + feature + "/")).toBe(true);
    expect(files).toContain(entry);
    expect(check).toMatch(/^test\/[\w-]+\.test\.tsx?$/);
    expect(statSync(join(root, check)).isFile()).toBe(true);
    return feature;
  });
  expect(documented.sort()).toEqual([...features].sort());
});

test("대시보드 상세, 보고서 내보내기와 연결 시도는 서로 다른 소유 파일에만 등록된다", () => {
  const handlers = [
    ['handle("dashboard:get"', "src/dashboard/main/queries.ts"],
    ['handle("reports:export"', "src/reports/main/session.ts"],
    ["function connectNative(", "src/session/main/connection.ts"],
    ["function createThreadTransition(", "src/session/main/thread-transition.ts"],
  ];
  const files = managedArchitectureSources(root).filter(file => file.startsWith("src/"));
  const sources = files.map(file => ({ file, text: readFileSync(join(root, file), "utf8") }));
  for (const [marker, owner] of handlers) {
    expect(sources.filter(source => source.text.includes(marker)).map(source => source.file)).toEqual([owner]);
  }
});

test("연결과 대화 화면의 변경 안내가 실제 소유 파일과 실행 가능한 검사를 가리킨다", () => {
  const section = guide.split("## 연결과 대화 화면의 변경 지점")[1]?.split("\n## ")[0] ?? "";
  const files = managedArchitectureSources(root);
  const rows = section.split("\n").filter(line => line.startsWith("|") && line.includes("]("));
  const owners = rows.map(row => {
    const owner = row.match(/\]\(\.\.\/\.\.\/(src\/[^)]+)\)/)?.[1];
    if (!owner) throw Error("소유 파일 누락 " + row);
    expect(files).toContain(owner);
    const command = row.match(/`(bun test|node) ([^`]+)`/)?.[2];
    if (!command) throw Error("집중 검사 경로 누락 " + row);
    for (const path of command.split(" ")) {
      expect(path).toMatch(/^(test\/[\w-]+\.test|scripts\/verify-[\w-]+)\.ts$/);
      expect(statSync(join(root, path)).isFile()).toBe(true);
    }
    return owner;
  });
  for (const path of [
    "session/main/connection.ts", "session/main/thread-transition.ts",
    "workspace/selection/conversation-stream.ts", "workspace/selection/use-conversation-stream.ts",
    "workspace/layout/workspace-surfaces.tsx",
  ]) expect(owners).toContain("src/" + path);
});
