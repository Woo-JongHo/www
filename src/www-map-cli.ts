/**
 * @architecture arch.native.lifecycle
 * @implements RESP-NATIVE-LIFECYCLE
 */
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { backup, DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";
import { checkWwwMap, publishWwwMap, type WwwMapSnapshot } from "./www-map-store.ts";

function verifyCatalog(db: DatabaseSync): void {
  const integrity = db.prepare("PRAGMA integrity_check").all();
  if (integrity.length !== 1 || integrity[0].integrity_check !== "ok") {
    throw Error(`SQLite integrity_check 실패: ${JSON.stringify(integrity)}`);
  }
  const violation = db.prepare("PRAGMA foreign_key_check").get();
  if (violation) throw Error(`SQLite foreign_key_check 실패: ${JSON.stringify(violation)}`);
}

async function verifyReadOnlyCatalog(source: DatabaseSync, snapshot: WwwMapSnapshot): Promise<void> {
  // SQLite는 읽기 전용 파일의 integrity_check에서 CHECK 제약 검사를 생략한다.
  const directory = mkdtempSync(join(tmpdir(), "www-map-check-"));
  try {
    const copy = join(directory, "projects.sqlite3");
    await backup(source, copy);
    const db = new DatabaseSync(copy);
    try {
      db.exec("PRAGMA query_only=ON");
      verifyCatalog(db);
      checkWwwMap(db, snapshot);
    } finally {
      db.close();
    }
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const [command, databasePath, ...extra] = process.argv.slice(2);
if ((command !== "publish" && command !== "check") || extra.length) {
  throw Error("사용법: www-map-cli.ts <publish|check> [projects.sqlite3 경로]");
}
const file = databasePath ? resolve(databasePath) : join(root, "data", "projects.sqlite3");
if (!existsSync(file)) throw Error(`프로젝트 카탈로그가 없습니다: ${file}`);
const snapshot = JSON.parse(readFileSync(join(root, "src", "architecture.generated.json"), "utf8")) ;
const db       = new DatabaseSync(file, { readOnly: command === "check" })                          ;
try {
  if (command === "check") {
    await verifyReadOnlyCatalog(db, snapshot);
  } else {
    verifyCatalog(db);
    publishWwwMap(db, snapshot);
    verifyCatalog(db);
    checkWwwMap(db, snapshot);
  }
  console.log(`SQLite WWW 지도 ${command === "publish" ? "게시" : "검사"} 완료 · ${snapshot.digest}`);
} finally {
  db.close();
}
