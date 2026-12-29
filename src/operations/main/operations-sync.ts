/**
 * @architecture arch.native.lifecycle
 * @implements RESP-NATIVE-LIFECYCLE
 */
import { execFile } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";

const repo = "Woo-JongHo/www";
const branch = "www-dashboard-data";
const file = "operations.sqlite3";
const root = "repos/" + repo;
const endpoint = root + "/contents/" + file;
const byteLimit = 32 * 1024 * 1024;
const conflict = "로컬 또는 공유 운영 DB가 변경됐습니다. 두 사본을 보존했습니다.";
type Mode = "pull" | "publish";
type Cursor = { sha: string | null; digest: string; syncedAt: string | null };

export interface OperationsRemote {
  revision(): Promise<string | null>;
  download(sha: string): Promise<Buffer>;
  publish(expected: string | null, bytes: Buffer): Promise<string>;
}

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function revision(value: unknown): string {
  if (typeof value !== "string" || !/^[0-9a-f]{40}$/.test(value)) throw Error("공유 DB 버전을 확인할 수 없습니다.");
  return value;
}

function cursor(filePath: string): Cursor | null {
  const path = filePath + ".sync.json";
  if (!existsSync(path)) return null;
  const data: unknown = JSON.parse(readFileSync(path, "utf8"));
  if (!record(data) || typeof data.digest !== "string" || !/^[0-9a-f]{64}$/.test(data.digest)
      || !(data.syncedAt === null || typeof data.syncedAt === "string" && Number.isFinite(Date.parse(data.syncedAt)))) {
    throw Error("동기화 기록을 확인할 수 없습니다.");
  }
  return { digest: data.digest, sha: data.sha === null ? null : revision(data.sha), syncedAt: data.syncedAt };
}

function saveCursor(filePath: string, state: Cursor) {
  const path = filePath + ".sync.json";
  const temp = path + "." + randomUUID();
  try {
    writeFileSync(temp, JSON.stringify(state), { mode: 0o600, flag: "wx" });
    renameSync(temp, path);
  } finally { rmSync(temp, { force: true }); }
}

export function operationsSyncedAt(filePath: string): string | null {
  return cursor(filePath)?.syncedAt ?? null;
}

function checkedPath(filePath: string) {
  if (basename(filePath) !== file) throw Error("운영 대시보드 DB만 동기화할 수 있습니다.");
}

function compact(source: string, target: string): Buffer {
  const db = new DatabaseSync(source, { readOnly: true });
  try {
    if (!db.prepare("SELECT 1 FROM sqlite_master WHERE type='view' AND name='fta_pending_actions'").get()) {
      throw Error("운영 대시보드 DB 형식을 확인하세요.");
    }
    if (db.prepare("PRAGMA integrity_check(1)").get()?.integrity_check !== "ok") throw Error("운영 DB 무결성 검사 실패");
    const pageSize = Number(db.prepare("PRAGMA page_size").get()?.page_size);
    const pages = Number(db.prepare("PRAGMA page_count").get()?.page_count);
    if (pages * pageSize > byteLimit) throw Error("운영 DB가 동기화 한도 32 MiB를 넘었습니다.");
    db.prepare("VACUUM INTO ?").run(target);
  } finally { db.close(); }
  return readFileSync(target);
}

// VACUUM이 갱신하는 헤더 카운터는 로컬 변경 판정에서 제외한다.
function digest(bytes: Buffer): string {
  const normalized = Buffer.from(bytes);
  normalized.fill(0, 24, 28);
  normalized.fill(0, 40, 44);
  normalized.fill(0, 92, 100);
  return createHash("sha256").update(normalized).digest("hex");
}

function blobSha(bytes: Buffer) {
  return createHash("sha1").update(`blob ${bytes.length}\0`).update(bytes).digest("hex");
}

export function rememberEmptyOperations(filePath: string) {
  checkedPath(filePath);
  if (cursor(filePath)) return;
  const temp = mkdtempSync(join(dirname(filePath), ".ops-initial-"));
  try { saveCursor(filePath, {sha:null, digest:digest(compact(filePath,join(temp,"initial"))), syncedAt:null}); }
  finally { rmSync(temp,{recursive:true,force:true,maxRetries:4,retryDelay:75}); }
}

type ApiResponse = Record<string, unknown> | null;
function gh(endpoint: string, method = "GET", body?: unknown, allowMissing = false): Promise<ApiResponse> {
  const args = ["api", "--hostname", "github.com", "--method", method, endpoint];
  if (body !== undefined) args.push("--input", "-");
  return new Promise((resolve,reject) => {
    const child = execFile("gh", args, {windowsHide:true,timeout:90000,maxBuffer:byteLimit*2, encoding:"utf8"}, (error, stdout, stderr) => {
      if (error) {
        if (allowMissing && /\(HTTP 404\)/.test(stderr)) return resolve(null);
        if (/\(HTTP (409|422)\)/.test(stderr)) return reject(Error(conflict));
        return reject(Error("GitHub 동기화 실패. 네트워크와 gh 로그인 및 비공개 저장소 접근 권한을 확인하세요."));
      }
      try {
        const result: unknown = JSON.parse(stdout);
        if (!record(result)) throw Error("GitHub 응답 형식 오류");
        resolve(result);
      } catch (cause) { reject(cause); }
    });
    child.stdin?.on("error", () => {});
    child.stdin?.end(body === undefined ? undefined : JSON.stringify(body));
  });
}

async function githubRemote(): Promise<OperationsRemote> {
  const repository = await gh(root);
  if (repository?.private !== true || repository.full_name !== repo || typeof repository.default_branch !== "string") {
    throw Error("WWW 비공개 저장소를 확인한 뒤 동기화할 수 있습니다.");
  }
  const defaultBranch = repository.default_branch;
  return {
    async revision() {
      const result = await gh(endpoint + "?ref=" + branch, "GET", undefined, true);
      if (!result) return null;
      if (result.type !== "file" || typeof result.size !== "number" || result.size > byteLimit) throw Error("공유 DB 크기 또는 형식 오류");
      return revision(result.sha);
    },
    async download(sha) {
      const result = await gh(root + "/git/blobs/" + sha);
      if (result?.encoding !== "base64" || typeof result.content !== "string") throw Error("공유 DB 다운로드 오류");
      return Buffer.from(result.content,"base64");
    },
    async publish(expected, bytes) {
      if (!expected && !await gh(root+"/git/ref/heads/"+branch,"GET",undefined,true)) {
        const base = await gh(root+"/branches/"+encodeURIComponent(defaultBranch));
        if (!record(base?.commit)) throw Error("공유 브랜치 기준 버전 확인 실패");
        await gh(root+"/git/refs","POST",{ref:"refs/heads/"+branch,sha:revision(base.commit.sha)});
      }
      const result = await gh(endpoint,"PUT",{message:"운영 대시보드 요약 동기화", branch,
        content:bytes.toString("base64"), ...(expected ? {sha:expected} : {})});
      if (!record(result?.content)) throw Error("공유 DB 저장 결과 확인 실패");
      return revision(result.content.sha);
    }
  };
}

export async function syncOperations(filePath:string, mode:Mode, remote?:OperationsRemote): Promise<string> {
  checkedPath(filePath);
  if (mode !== "pull" && mode !== "publish") throw Error("동기화 방향 오류");
  const transport = remote ?? await githubRemote();
  const head = await transport.revision();
  const state = cursor(filePath);
  const temp = mkdtempSync(join(dirname(filePath), ".ops-sync-"));
  try {
    const local = existsSync(filePath) ? compact(filePath,join(temp,"local")) : null;
    const hash = local && digest(local);
    if (mode === "publish") {
      if (!local || !hash) throw Error("게시할 운영 DB가 없습니다.");
      const localBlob = blobSha(local);
      if (head !== (state?.sha ?? null) && head !== localBlob) throw Error(conflict);
      const alreadyShared = head === localBlob || (head !== null && head === state?.sha && hash === state.digest);
      const sha = alreadyShared ? revision(head) : await transport.publish(head,local);
      if (!alreadyShared && sha !== localBlob) throw Error("공유 DB 저장 버전이 예상과 다릅니다.");
      saveCursor(filePath,{sha,digest:hash,syncedAt:new Date().toISOString()});
      return "공유 DB에 반영했습니다.";
    }
    if (!head) throw Error("저장된 공유 DB가 없습니다.");
    if (head === state?.sha && local) {
      saveCursor(filePath,{...state,syncedAt:new Date().toISOString()});
      return "현재 공유 버전을 이미 받았습니다.";
    }
    const bytes = await transport.download(head);
    if (bytes.length > byteLimit || blobSha(bytes) !== head) throw Error("공유 DB 파일 검증 실패");
    const received = join(temp,"received");
    writeFileSync(received,bytes,{mode:0o600});
    const canonical = compact(received,join(temp,"validated"));
    const receivedHash = digest(canonical);
    if (local && hash !== state?.digest && hash !== receivedHash) throw Error(conflict);
    // 열려 있는 WAL이 교체 뒤 새 DB에 적용되는 상황을 막는다.
    if (["-wal","-shm","-journal"].some(suffix=>existsSync(filePath+suffix))) throw Error("운영 DB가 사용 중입니다.");
    renameSync(received,filePath);
    saveCursor(filePath,{sha:head,digest:receivedHash,syncedAt:new Date().toISOString()});
    return "공유 DB를 받았습니다.";
  } finally { rmSync(temp,{recursive:true,force:true,maxRetries:4,retryDelay:75}); }
}
