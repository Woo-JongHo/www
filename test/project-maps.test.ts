/** @verifies RESP-NATIVE-LIFECYCLE */
import { expect, test } from "bun:test";
import { mkdirSync, readdirSync } from "node:fs";
import { mkdtemp, realpath } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import snapshot from "../src/architecture.generated.json";
import { openMapStore } from "../src/node-map/main/node-map-store";
import { publishWwwMap } from "../src/node-map/main/www-map-store";
import { loadWwwNodeMap, openProjectMaps } from "../src/projects/main/project-maps";
import { removeSqliteFixture } from "./fixtures/remove-sqlite-fixture";

test("번들 지도는 임시 사본에서 읽고 동시 FTA 조회는 같은 갱신을 기다린다", async () => {
  const root = await realpath(await mkdtemp(join(tmpdir(), "www-map-profile-")));
  try {
    const profile = join(root, "profile");
    const scratch = join(root, "scratch");
    mkdirSync(profile);
    mkdirSync(scratch);
    const db = openMapStore(join(root, "projects.sqlite3"));
    try { publishWwwMap(db, snapshot); } finally { db.close(); }
    expect(loadWwwNodeMap(root, scratch)).toEqual(loadWwwNodeMap(root));
    expect(readdirSync(scratch)).toEqual([]);

    const maps = openProjectMaps(profile, root, root, true);
    const first = maps.refreshFtaMap();
    expect(maps.refreshFtaMap()).toBe(first);
    await first;
    const next = maps.refreshFtaMap();
    expect(next).not.toBe(first);
    await next;
  } finally {
    await removeSqliteFixture(root);
  }
});
