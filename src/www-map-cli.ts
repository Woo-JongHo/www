/**
 * @architecture arch.native.lifecycle
 * @implements RESP-NATIVE-LIFECYCLE
 */
import { closeSync, existsSync, openSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { backup, DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";
import { openMapStore, prepareDevelopmentCatalog } from "./node-map/main/node-map-store.ts";
import { checkWwwMap, publishWwwMap, type WwwMapSnapshot } from "./node-map/main/www-map-store.ts";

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
const [command, databasePath, option, ...extra] = process.argv.slice(2);
const create = command === "create";
if ((!create && command !== "publish" && command !== "check") || (create && !databasePath)
  || (option !== undefined && (!create || option !== "--stdin")) || extra.length) {
  throw Error("사용법: www-map-cli.ts create <경로> [--stdin] | <publish|check> [경로]");
}
const file = databasePath ? resolve(databasePath) : join(root, command === "check" ? "dist" : "data", "projects.sqlite3");
const snapshot: WwwMapSnapshot = JSON.parse(readFileSync(option === "--stdin" ? 0 : join(root, "src", "architecture.generated.json"), "utf8"));

function createCatalog(target: string) {
  closeSync(openSync(target, "wx", 0o600));
  try {
    const db = openMapStore(target);
    try {
      publishWwwMap(db, snapshot);
      verifyCatalog(db);
      checkWwwMap(db, snapshot);
    } finally { db.close(); }
  } catch (error) {
    rmSync(target, { force: true });
    throw error;
  }
}

if (command === "publish" && !databasePath) prepareDevelopmentCatalog(root);
if (create) {
  createCatalog(file);
} else if (!databasePath && !existsSync(file) && command === "publish") {
  createCatalog(file);
} else {
  if (!existsSync(file)) throw Error(`프로젝트 카탈로그가 없습니다. 먼저 빌드하세요: ${file}`);
  const db = new DatabaseSync(file, { readOnly: command === "check" });
  try {
    if (command === "check") {
      await verifyReadOnlyCatalog(db, snapshot);
    } else {
      verifyCatalog(db);
      publishWwwMap(db, snapshot);
      verifyCatalog(db);
      checkWwwMap(db, snapshot);
    }
  } finally { db.close(); }
}
console.log(`SQLite WWW 지도 ${create ? "생성" : command === "publish" ? "게시" : "검사"} 완료 · ${snapshot.digest}`);
