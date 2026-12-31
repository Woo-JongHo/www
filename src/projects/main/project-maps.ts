/**
 * 프로젝트 카탈로그와 FTA 지도의 같은 DB 사용 및 동시 갱신을 관리한다.
 * @moduleApi
 * @architecture arch.native.lifecycle
 * @implements RESP-NATIVE-LIFECYCLE
 */
import { constants, copyFileSync, existsSync, mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { createProjectRegistry } from "./projects.mts";
import { createCatalogProjects } from "./project-catalog";
import { openMapStore, prepareDevelopmentCatalog } from "../../node-map/main/node-map-store";
import { readWwwMap } from "../../node-map/main/www-map-store";
import { localMapPaths } from "../../node-map/main/node-map-resources";
import { loadFtaNodeMap, updateFtaNodeMap } from "../../node-map/main/node-map";

export function openProjectMaps(userData: string, root: string, dist: string, bundled: boolean) {
  const mapDatabase = bundled ? join(userData, "projects.sqlite3") : prepareDevelopmentCatalog(root);
  if (!existsSync(mapDatabase)) copyFileSync(join(dist, "projects.sqlite3"), mapDatabase, constants.COPYFILE_EXCL);
  openMapStore(mapDatabase).close();
  const projects = createCatalogProjects({ database: mapDatabase, local: createProjectRegistry({ userData }), wwwRoot: root });
  let mapRefresh: Promise<string | undefined> | undefined;

  function refreshFtaMap() {
    if (!mapRefresh) mapRefresh = (async () => {
      const registered = await projects.list();
      const fta = registered.find(project => project.projectId === "fta-origin");
      if (fta && existsSync(fta.path)) {
        const map = await updateFtaNodeMap(fta.path, mapDatabase);
        if (!map.error) return new Date().toISOString();
      }
    })().finally(() => { mapRefresh = undefined; });
    return mapRefresh;
  }

  async function ftaNodeMap() {
    const liveCheckedAt = await refreshFtaMap();
    const fta        = (await projects.list()).find(project => project.projectId === "fta-origin");
    const localPaths = fta?.path ? await localMapPaths(fta.path) : {};
    return { ...loadFtaNodeMap(mapDatabase), liveCheckedAt, localPaths };
  }

  return { projects, refreshFtaMap, ftaNodeMap };
}

export function loadWwwNodeMap(dist: string, archiveTemp?: string) {
  const source = join(dist, "projects.sqlite3");
  // SQLite는 ASAR 내부 파일을 직접 열 수 없어 현재 번들의 사본을 조회 동안만 유지한다.
  const directory = archiveTemp ? mkdtempSync(join(archiveTemp, "www-node-map-")) : undefined;
  try {
    const file = directory ? join(directory, "projects.sqlite3") : source;
    if (directory) copyFileSync(source, file);
    const db = new DatabaseSync(file, { readOnly: true });
    try { return readWwwMap(db); }
    finally { db.close(); }
  } finally {
    if (directory) {
      // Windows의 Bun은 close 후에도 준비된 SQL 문이 수거될 때까지 파일을 잠근다.
      if (process.platform === "win32" && typeof Bun !== "undefined") Bun.gc(true);
      rmSync(directory, { recursive: true, force: true, maxRetries: 3 });
    }
  }
}
