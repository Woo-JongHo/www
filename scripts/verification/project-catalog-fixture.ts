// Electron 검증 전용 프로필에 카탈로그 행과 기기별 경로를 함께 준비한다.
import { createHash, randomUUID } from "node:crypto";
import { constants } from "node:fs";
import { copyFile, mkdir, readFile, realpath, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

export async function seedProbeProjects(root: string, profile: string, paths: readonly string[]) {
  await mkdir(profile, { recursive: true });
  const database = path.join(profile, "projects.sqlite3");
  try { await copyFile(path.join(root, "dist/projects.sqlite3"), database, constants.COPYFILE_EXCL); }
  catch (error) { if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error; }

  const scope = await realpath(profile);
  const index = path.join(scope, "projects-v1.json");
  const sha256 = (value: string) => createHash("sha256").update(value).digest("hex");
  type DeviceFolder = { workspaceKey: string; name: string; path: string; favorite: boolean; lastOpened: number; projectId?: string };
  let folders: DeviceFolder[] = [];
  try { folders = JSON.parse(await readFile(index, "utf8")).projects; }
  catch (error) { if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error; }
  const www = await realpath(root);
  const db = new DatabaseSync(database);
  try {
    const insert = db.prepare(`INSERT INTO projects(project_id, group_id, display_name, sort_order, repository_url)
      SELECT ?, 'rpa', ?, COALESCE(MAX(sort_order), 0) + 1, NULL FROM projects WHERE group_id = 'rpa'
      ON CONFLICT(project_id) DO NOTHING`);
    for (const directory of paths) {
      const resolved = await realpath(directory);
      if (resolved === www) continue;
      const name = path.basename(resolved);
      const id = "probe-" + name;
      insert.run(id, name);
      if (folders.some(row => row.path === resolved)) continue;
      folders.push({ workspaceKey: sha256(resolved), name, path: resolved, favorite: false,
        lastOpened: folders.reduce((max, item) => Math.max(max, item.lastOpened), 0) + 1, projectId: id });
    }
  } finally { db.close(); }
  const body = { schemaVersion: 1, scope, projects: folders };
  const next = index + "." + randomUUID();
  await writeFile(next, JSON.stringify({ ...body, checksum: sha256(JSON.stringify(body)) }), { mode: 0o600 });
  await rename(next, index);
}
