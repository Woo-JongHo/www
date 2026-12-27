/** @verifies RESP-NATIVE-LIFECYCLE */
import { removeSqliteFixture } from "./fixtures/remove-sqlite-fixture";
import { expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";

function createCatalog(file: string) {
  const result = spawnSync("node", ["src/www-map-cli.ts", "create", file], { encoding: "utf8" });
  if (result.status !== 0) throw Error(result.stderr);
}

test("배포 카탈로그는 로컬 저장 지도 없이 생성하고 기존 파일을 덮어쓰지 않는다", { timeout: 30_000 }, async () => {
  const temp = mkdtempSync(join(tmpdir(), "www-catalog-"));
  try {
    const file = join(temp, "projects.sqlite3");
    createCatalog(file);
    const db = new DatabaseSync(file, { readOnly: true });
    try {
      expect(db.prepare("SELECT project_id FROM projects ORDER BY project_id").all().map(row => row.project_id)).toEqual(["boxbox", "www"]);
      expect(db.prepare("SELECT project_id FROM node_map_snapshots").all()).toEqual([{ project_id: "www" }]);
      expect(db.prepare("SELECT * FROM node_map_unit_code").all()).toHaveLength(0);
    } finally { db.close(); }
    const original = readFileSync(file);
    expect(() => createCatalog(file)).toThrow();
    expect(readFileSync(file).equals(original)).toBe(true);
  } finally {
    await removeSqliteFixture(temp);
  }
});

async function expectCorruptCatalogRejected(check: string, corrupt: string) {
  const temp = mkdtempSync(join(tmpdir(), "www-map-integrity-"));
  try {
    const catalog = join(temp, "catalog.sqlite3");
    createCatalog(catalog);
    const db = new DatabaseSync(catalog);
    try {
      db.exec(`
        INSERT INTO projects(project_id,group_id,display_name,sort_order) VALUES('fta-origin','rpa','FTA원산지',1);
        INSERT INTO node_map_snapshots(project_id,digest,captured_at) VALUES('fta-origin','fixture','2026-01-01');
        INSERT INTO node_map_current SELECT project_id,id FROM node_map_snapshots WHERE digest='fixture';
        INSERT INTO node_map_nodes SELECT id,'test','unit','test',0 FROM node_map_snapshots WHERE digest='fixture';
      `);
      db.exec(corrupt);
    } finally {
      db.close();
    }
    const original = readFileSync(catalog);
    for (const command of ["check", "publish"]) {
      const result = spawnSync("node", ["src/www-map-cli.ts", command, catalog], {
        env: { ...process.env, TMPDIR: temp, TMP: temp, TEMP: temp },
        encoding: "utf8",
      });
      expect(result).toMatchObject({
        status: 1,
        stderr: expect.stringContaining(`${check} 실패`),
      });
      expect(readFileSync(catalog).equals(original)).toBe(true);
      expect(readdirSync(temp)).toEqual(["catalog.sqlite3"]);
    }
  } finally {
    await removeSqliteFixture(temp);
  }
}

test("다른 프로젝트의 외래 키 위반은 조회와 발행에서 거부한다", { timeout: 30_000 }, async () => {
  await expectCorruptCatalogRejected("foreign_key_check", "PRAGMA foreign_keys=OFF; UPDATE node_map_current SET snapshot_id=-1 WHERE project_id='fta-origin'");
});

test("FTA 노드 유형이 잘못되면 조회와 발행에서 거부한다", { timeout: 30_000 }, async () => {
  await expectCorruptCatalogRejected("integrity_check", "PRAGMA ignore_check_constraints=ON; UPDATE node_map_nodes SET kind='invalid' WHERE rowid=(SELECT MIN(rowid) FROM node_map_nodes)");
});
