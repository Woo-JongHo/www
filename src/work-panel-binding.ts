/**
 * 대화 재개용 하네스 작업 바인딩. 사용자 입력·압축 로그에는 의존하지 않는다.
 * @architecture arch.chat.work.panel
 * @implements RESP-HARNESS-WORK-PANEL
 */
import { createHash, randomUUID } from "node:crypto";
import { constants, promises as fs } from "node:fs";
import path from "node:path";

const DIRECTORY = ".www/work-panel";
const LIMIT = 2_000_000;

export interface WorkPanelBinding { workspace: string; threadId: string; workId: string; updatedAt: string }

function valid(value: unknown): value is WorkPanelBinding {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    && typeof (value as WorkPanelBinding).workspace === "string" && typeof (value as WorkPanelBinding).threadId === "string"
    && typeof (value as WorkPanelBinding).workId === "string" && typeof (value as WorkPanelBinding).updatedAt === "string";
}

async function makePrivateDirectory(target: string): Promise<void> {
  try { await fs.mkdir(target, { mode: 0o700 }); }
  catch (error) { if (!(error && typeof error === "object" && "code" in error && error.code === "EEXIST")) throw error; }
}

async function directory(workspace: string, create: boolean): Promise<string> {
  const root = await fs.realpath(workspace);
  const parent = path.join(root, ".www");
  if (create) await makePrivateDirectory(parent);
  const parentInfo = await fs.lstat(parent);
  if (!parentInfo.isDirectory() || parentInfo.isSymbolicLink() || await fs.realpath(parent) !== parent) throw new Error("하네스 바인딩 상위 .www 경로가 안전한 실제 디렉터리가 아닙니다.");
  const target = path.join(root, DIRECTORY);
  if (create) await makePrivateDirectory(target);
  const info = await fs.lstat(target);
  if (!info.isDirectory() || info.isSymbolicLink() || await fs.realpath(target) !== target) throw new Error("하네스 바인딩 저장소가 안전한 실제 디렉터리가 아닙니다.");
  return target;
}

function file(workspace: string, threadId: string): string {
  return `binding-${createHash("sha256").update(`${workspace}\0${threadId}`).digest("hex")}.json`;
}

async function readOne(workspace: string, threadId: string): Promise<WorkPanelBinding | null> {
  try {
    const target = path.join(await directory(workspace, false), file(workspace, threadId));
    const info = await fs.lstat(target);
    if (!info.isFile() || info.isSymbolicLink() || info.size > LIMIT) throw new Error("하네스 바인딩 파일이 안전하지 않습니다.");
    const handle = await fs.open(target, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
    try {
      const opened = await handle.stat();
      if (!opened.isFile() || opened.dev !== info.dev || opened.ino !== info.ino || opened.nlink !== 1 || opened.size > LIMIT) throw new Error("하네스 바인딩 파일이 변경되었습니다.");
      const bytes = Buffer.alloc(opened.size + 1);
      const { bytesRead } = await handle.read(bytes, 0, bytes.length, 0);
      if (bytesRead !== opened.size) throw new Error("하네스 바인딩 파일의 크기가 변경되었습니다.");
      const value: unknown = JSON.parse(bytes.subarray(0, bytesRead).toString("utf8"));
      if (!valid(value) || value.workspace !== workspace || value.threadId !== threadId) throw new Error("하네스 바인딩 형식이 올바르지 않습니다.");
      return value;
    } finally { await handle.close(); }
  } catch (error) {
    if (error && typeof error === "object" && (error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
}

/** UUID·실제 workspace·thread를 함께 원자적으로 보존한다. */
export async function saveWorkPanelBinding(workspace: string, threadId: string, workId: string): Promise<WorkPanelBinding> {
  const root = await fs.realpath(workspace);
  const target = path.join(await directory(root, true), file(root, threadId));
  const binding: WorkPanelBinding = { workspace: root, threadId, workId, updatedAt: new Date().toISOString() };
  const temporary = `${target}.${process.pid}.${randomUUID()}.tmp`;
  try {
    const handle = await fs.open(temporary, "wx", 0o600);
    try { await handle.writeFile(JSON.stringify(binding)); await handle.sync(); }
    finally { await handle.close(); }
    await fs.rename(temporary, target);
    return binding;
  } finally {
    await fs.rm(temporary, { force: true });
  }
}

export async function readWorkPanelBinding(workspace: string, threadId: string): Promise<WorkPanelBinding | null> {
  const root = await fs.realpath(workspace);
  return readOne(root, threadId);
}
