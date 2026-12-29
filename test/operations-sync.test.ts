import { afterEach, test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { mkdtempSync, mkdirSync, rmSync, existsSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { createHash } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { operationsSyncedAt, rememberEmptyOperations, syncOperations, type OperationsRemote } from "../src/operations/main/operations-sync.ts";

if (process.versions.bun) {
  test("Electron과 동일한 Node SQLite로 운영 동기화 검증", () => {
    execFileSync("node", ["--test",fileURLToPath(import.meta.url)], {stdio:"pipe",windowsHide:true});
  });
} else {
const folders: string[] = [];
function machine() {
  const folder = mkdtempSync(join(tmpdir(),"www-ops-test-"));
  folders.push(folder);
  const dir = join(folder,"user-data");
  mkdirSync(dir);
  return join(dir,"operations.sqlite3");
}

afterEach(()=>{ for (const folder of folders.splice(0)) rmSync(folder,{recursive:true,force:true,maxRetries:4,retryDelay:75}); });

function initialize(path:string) {
  const db = new DatabaseSync(path);
  try {
    db.exec("CREATE TABLE IF NOT EXISTS actions(title TEXT PRIMARY KEY); CREATE VIEW IF NOT EXISTS fta_pending_actions AS SELECT * FROM actions");
  } finally { db.close(); }
}

function add(path:string, value:string) {
  const db = new DatabaseSync(path);
  try { db.prepare("INSERT INTO actions VALUES (?)").run(value); }
  finally { db.close(); }
}

function titles(path:string) {
  const db = new DatabaseSync(path,{readOnly:true});
  try { return db.prepare("SELECT title FROM actions ORDER BY title").all().map(row=>row.title); }
  finally { db.close(); }
}

class MemoryRemote implements OperationsRemote {
  sha:string|null=null;
  bytes=Buffer.alloc(0);
  writes=0;
  async revision() { return this.sha; }
  async download() { return this.bytes; }
  async publish(expected:string|null, bytes:Buffer) {
    if (this.sha !== expected) throw Error("공유 충돌");
    this.bytes=Buffer.from(bytes);
    this.sha=createHash("sha1").update(`blob ${bytes.length}\0`).update(bytes).digest("hex");
    this.writes++;
    return this.sha;
  }
}

test("회사와 집의 초기화, 동일 버전 재게시, 미게시 변경 및 원격 충돌 보존",async()=>{
  const office=machine(), home=machine(), remote=new MemoryRemote();
  initialize(office);
  rememberEmptyOperations(office);
  add(office,"신고건");
  await syncOperations(office,"publish",remote);
  initialize(home);
  rememberEmptyOperations(home);
  await syncOperations(home,"pull",remote);
  assert.deepEqual(titles(home),["신고건"]);
  assert.ok(operationsSyncedAt(home));
  initialize(home);
  await syncOperations(home,"publish",remote);
  assert.equal(remote.writes,1);
  add(home,"처리 완료");
  add(office,"후속 작업");
  await syncOperations(office,"publish",remote);
  await assert.rejects(syncOperations(home,"pull",remote),/변경/);
  await assert.rejects(syncOperations(home,"publish",remote),/변경/);
  assert.deepEqual(titles(home),["신고건","처리 완료"]);
  const newMachine=machine();
  await syncOperations(newMachine,"pull",remote);
  assert.deepEqual(titles(newMachine),["신고건","후속 작업"]);
});

test("빈 원격, 오프라인 및 파일 검증 실패는 현재 DB와 마지막 성공 시각을 보존한다",async()=>{
  const path=machine(),remote=new MemoryRemote();
  initialize(path);rememberEmptyOperations(path);
  await assert.rejects(syncOperations(path,"pull",remote),/공유 DB가 없습니다/);
  assert.equal(operationsSyncedAt(path),null);
  await syncOperations(path,"publish",remote);
  const previous=operationsSyncedAt(path);
  const offline={...remote, revision:async()=>{throw Error("offline")}, download:async()=>Buffer.alloc(0),publish:async()=>""};
  await assert.rejects(syncOperations(path,"pull",offline),/offline/);
  remote.sha="0".repeat(40);
  await assert.rejects(syncOperations(path,"pull",remote),/검증 실패/);
  assert.equal(operationsSyncedAt(path),previous);
  assert.deepEqual(titles(path),[]);
  assert.equal(existsSync(path),true);
});

test("게시 직전 다른 PC가 같은 파일을 바꾸면 로컬과 마지막 성공 기록을 유지한다",async()=>{
  const home=machine(), other=machine(), remote=new MemoryRemote();
  initialize(home);
  await syncOperations(home,"publish",remote);
  await syncOperations(other,"pull",remote);
  add(home,"집 작업");add(other,"다른 PC 작업");
  const previous=operationsSyncedAt(home);
  const race: OperationsRemote={
    revision:()=>remote.revision(),
    download:()=>remote.download(),
    async publish(expected,bytes) {
      await syncOperations(other,"publish",remote);
      return remote.publish(expected,bytes);
    }
  };
  await assert.rejects(syncOperations(home,"publish",race),/공유 충돌/);
  assert.equal(operationsSyncedAt(home),previous);
  assert.deepEqual(titles(home),["집 작업"]);
  const reader=machine();
  await syncOperations(reader,"pull",remote);
  assert.deepEqual(titles(reader),["다른 PC 작업"]);
});

}
