/** @verifies RESP-NATIVE-PROJECTS */
import { removeSqliteFixture } from "./fixtures/remove-sqlite-fixture";
import { expect, test } from "bun:test";
import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, realpath } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { createCatalogProjects } from "../src/projects/main/project-catalog";
import { createProjectRegistry } from "../src/projects/main/projects.mts";
import { openMapStore } from "../src/node-map/main/node-map-store";

async function fixture() {
  const root = await realpath(await mkdtemp(join(tmpdir(), "www-project-catalog-")));
  const wwwRoot = join(root, "www");
  const profile = join(root, "profile");
  const localPath = join(root, "local");
  const checkout = join(root, "checkout");
  const database = join(profile, "projects.sqlite3");
  await Promise.all([wwwRoot, profile, localPath, checkout].map(path => mkdir(path)));
  const db = openMapStore(database);
  db.exec("INSERT INTO projects VALUES ('fta-origin','rpa','FTA원산지',1,'https://github.com/woo-world/GMBKOREA-FTA')");
  db.prepare("INSERT INTO projects(project_id,group_id,display_name,sort_order) VALUES ('manual','rpa','수동 항목',2)").run();
  db.close();
  const local = createProjectRegistry({ userData: profile });
  const catalog = createCatalogProjects({ database, wwwRoot, local });
  return { catalog, local, localPath, checkout, database, close: () => removeSqliteFixture(root) };
}

test("SQLite 목록을 순서대로 반환하고 이전 폴더 이름과 키로 미등록 프로젝트를 열 수 없다", async () => {
  const f = await fixture();
  try {
    const old = await f.local.register(f.localPath);
    expect((await f.catalog.list()).map(project => project.projectId)).toEqual(["www", "boxbox", "fta-origin", "manual"]);
    await expect(f.catalog.resolve("manual")).rejects.toThrow("폴더를 연결");
    await expect(f.catalog.resolve(old.workspaceKey)).rejects.toThrow("등록된 프로젝트가 없습니다");
    await expect(f.catalog.connect("missing", f.localPath)).rejects.toThrow("등록된 프로젝트가 없습니다");
    await expect(f.catalog.setFavorite(old.workspaceKey, true)).rejects.toThrow("연결된 프로젝트가 없습니다");
    await f.catalog.connect("manual", f.localPath);
    expect(await f.catalog.resolve("manual")).toBe(f.localPath);
    const db = new DatabaseSync(f.database);
    try { db.exec("DELETE FROM projects WHERE project_id='manual'"); } finally { db.close(); }
    await expect(f.catalog.resolve("manual")).rejects.toThrow("등록된 프로젝트가 없습니다");
  } finally { await f.close(); }
});

test("이전 로컬 연결은 체크아웃 루트의 origin이 일치해야 복원되고 원격 변경 후 해제된다", async () => {
  const f = await fixture();
  try {
    const git = (...args: string[]) => execFileSync("git", ["-C", f.checkout, ...args], { stdio: "ignore" });
    git("init", "--quiet");
    git("remote", "add", "origin", "git@github.com:woo-world/GMBKOREA-FTA.git");
    await f.local.register(f.checkout);
    expect(await f.catalog.resolve("fta-origin")).toBe(f.checkout);
    const child = join(f.checkout, "child");
    await mkdir(child);
    await expect(f.catalog.connect("fta-origin", child)).rejects.toThrow("origin");
    git("remote", "set-url", "origin", "https://github.com/other/unregistered");
    await expect(f.catalog.resolve("fta-origin")).rejects.toThrow("폴더를 연결");
    await expect(f.catalog.connect("fta-origin", f.checkout)).rejects.toThrow("origin");
  } finally { await f.close(); }
});


test("사내 origin이 있는 BoxBox는 등록된 GitHub 미러와 일치할 때만 연결한다", async () => {
  const f = await fixture();
  try {
    const git = (...args: string[]) => execFileSync("git", ["-C", f.checkout, ...args], { stdio: "ignore" });
    git("init", "--quiet");
    git("remote", "add", "origin", "internal:git/boxbox.git");
    git("remote", "add", "github", "https://github.com/Woo-JongHo/boxbox.git");
    await f.catalog.connect("boxbox", f.checkout);
    expect(await f.catalog.resolve("boxbox")).toBe(f.checkout);
    git("remote", "set-url", "github", "https://github.com/other/unregistered");
    await expect(f.catalog.resolve("boxbox")).rejects.toThrow("폴더를 연결");
  } finally { await f.close(); }
});
