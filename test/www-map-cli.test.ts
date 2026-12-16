/** @verifies RESP-NATIVE-LIFECYCLE */
import { expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { copyFileSync, mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";

function expectCorruptCatalogRejected(check: string, corrupt: string) {
  const temp = mkdtempSync(join(tmpdir(), "www-map-integrity-"));
  try {
    const catalog = join(temp, "catalog.sqlite3");
    copyFileSync("data/projects.sqlite3", catalog);
    const db = new DatabaseSync(catalog);
    try {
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
    rmSync(temp, { recursive: true, force: true });
  }
}

test("다른 프로젝트의 외래 키 위반은 조회와 발행에서 거부한다", () => {
  expectCorruptCatalogRejected("foreign_key_check", "PRAGMA foreign_keys=OFF; UPDATE node_map_current SET snapshot_id=-1 WHERE project_id='fta-origin'");
});

test("FTA 노드 유형이 잘못되면 조회와 발행에서 거부한다", () => {
  expectCorruptCatalogRejected("integrity_check", "PRAGMA ignore_check_constraints=ON; UPDATE node_map_nodes SET kind='invalid' WHERE rowid=(SELECT MIN(rowid) FROM node_map_nodes)");
});
