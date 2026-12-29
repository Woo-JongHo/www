/**
 * SQLite가 정한 프로젝트에 이 기기의 검증된 폴더를 연결한다.
 * @moduleApi
 * @architecture arch.native.projects
 * @implements RESP-NATIVE-PROJECTS
 */
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { realpath, stat } from "node:fs/promises";
import { homedir } from "node:os";
import { DatabaseSync } from "node:sqlite";
import { promisify } from "node:util";
import type { createProjectRegistry } from "./projects.mts";
import type { ProjectInfo } from "../../contracts/model/workspace";

const PROJECT_NOT_FOUND = "등록된 프로젝트가 없습니다.";
const git = promisify(execFile);
type Local = ReturnType<typeof createProjectRegistry>;
type Folder = Awaited<ReturnType<Local["list"]>>[number];
interface ProjectRow { projectId: string; groupId: string; group: string; name: string; repositoryUrl: string | null }

function rows(file: string): ProjectRow[] {
  const db = new DatabaseSync(file, { readOnly: true });
  try {
    return db.prepare(`SELECT p.project_id, p.group_id, p.display_name, p.repository_url, g.display_name AS group_name
      FROM projects p JOIN project_groups g USING(group_id) ORDER BY g.sort_order, p.sort_order`).all().map(row => ({
      projectId: String(row.project_id), groupId: String(row.group_id), group: String(row.group_name),
      name: String(row.display_name), repositoryUrl: row.repository_url === null ? null : String(row.repository_url),
    }));
  } finally { db.close(); }
}

function githubRepository(url: string) {
  const match = /^(?:https:\/\/github\.com\/|git@github\.com:|ssh:\/\/git@github\.com\/)([\w.-]+\/[\w.-]+?)\/?$/i.exec(url);
  return match?.[1].replace(/\.git$/i, "").toLowerCase() ?? null;
}

async function checkoutOrigin(path: string) {
  try {
    const args = { cwd: path, timeout: 2500, maxBuffer: 65536, windowsHide: true };
    const root = await git("git", ["rev-parse", "--show-toplevel"], args);
    if (await realpath(root.stdout.trimEnd()) !== path) return null;
    const origin = await git("git", ["config", "--local", "--get", "remote.origin.url"], args);
    const primary = githubRepository(origin.stdout.trim());
    if (primary) return primary;
    // 사내 origin과 공개 GitHub 미러를 함께 둔 체크아웃은 명시된 github 원격만 확인한다.
    const mirror = await git("git", ["config", "--local", "--get", "remote.github.url"], args);
    return githubRepository(mirror.stdout.trim());
  } catch { return null; }
}

export function createCatalogProjects({ database, wwwRoot, local }: { database: string; wwwRoot: string; local: Local }) {
  function requireRow(id: unknown) {
    const row = rows(database).find(project => project.projectId === id);
    if (!row) throw Error(PROJECT_NOT_FOUND);
    return row;
  }

  async function list(): Promise<ProjectInfo[]> {
    const catalog = rows(database);
    const folders = await local.list();
    const bound = new Map<string, Folder>();
    for (const folder of folders) {
      if (folder.path === wwwRoot || folder.path === homedir()) continue;
      const candidates = catalog.filter(row => row.projectId !== "www" &&
        (folder.projectId ? row.projectId === folder.projectId : row.repositoryUrl !== null));
      if (candidates.length === 0) continue;
      let path: string;
      try {
        path = await realpath(folder.path);
        if (path !== folder.path || !(await stat(path)).isDirectory()) continue;
      } catch { continue; }
      const origin = candidates.some(row => row.repositoryUrl !== null) ? await checkoutOrigin(path) : null;
      const matches = candidates.filter(row => row.repositoryUrl === null || origin !== null && origin === githubRepository(row.repositoryUrl));
      if (matches.length !== 1) continue;
      const id = matches[0].projectId;
      if (!bound.has(id) || folder.projectId) bound.set(id, folder);
    }
    return catalog.map(({ projectId, groupId, group, name }) => {
      const isWww = projectId === "www";
      const folder = isWww ? folders.find(item => item.path === wwwRoot) : bound.get(projectId);
      const path = isWww ? wwwRoot : folder?.path ?? "";
      return { projectId, groupId, group, name, isWww, path, favorite: folder?.favorite ?? false,
        workspaceKey: path ? createHash("sha256").update(path).digest("hex") : "" };
    });
  }

  async function connect(id: unknown, directory: string) {
    const row = requireRow(id);
    const path = await realpath(directory);
    if (row.projectId === "www" ? path !== wwwRoot : path === wwwRoot || path === await realpath(homedir())) {
      throw Error("이 프로젝트에 연결할 수 없는 폴더입니다.");
    }
    if (row.projectId !== "www" && row.repositoryUrl !== null) {
      const expected = githubRepository(row.repositoryUrl);
      if (!expected || await checkoutOrigin(path) !== expected) throw Error("선택한 Git 저장소의 루트 또는 origin이 등록된 저장소와 일치하지 않습니다.");
    }
    if (requireRow(id).repositoryUrl !== row.repositoryUrl) throw Error("프로젝트 저장소 주소가 변경됐습니다.");
    try { await local.register(path, row.projectId); }
    catch (cause) { throw new Error("프로젝트 폴더 연결·저장에 실패했습니다. 기존 선택을 유지합니다.", { cause }); }
    return path;
  }

  async function resolve(id: unknown) {
    if (id === "www") { requireRow(id); return wwwRoot; }
    const project = (await list()).find(row => row.projectId === id);
    if (!project) throw Error(PROJECT_NOT_FOUND);
    if (!project.path) throw Error("먼저 등록된 프로젝트의 폴더를 연결하세요.");
    return project.path;
  }

  async function setFavorite(key: string, favorite: boolean) {
    const project = (await list()).find(row => row.path && row.workspaceKey === key);
    if (!project) throw Error("연결된 프로젝트가 없습니다.");
    await connect(project.projectId, project.path);
    await local.setFavorite(key, favorite);
  }

  return { list, resolve, connect, requireRow, setFavorite };
}
