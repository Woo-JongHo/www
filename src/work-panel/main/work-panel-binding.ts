/**
 * 대화 재개용 하네스 작업 바인딩. 사용자 입력·압축 로그에는 의존하지 않는다.
 * @moduleApi
 * @architecture arch.chat.work.panel
 * @implements RESP-HARNESS-WORK-PANEL
 */
import { createHash, randomUUID } from "node:crypto";
import { constants, promises as fs, renameSync, unlinkSync } from "node:fs";
import path from "node:path";

const DIRECTORY = ".www/work-panel";
const LIMIT = 2_000_000;

interface WorkPanelBindingBase { workspace: string; threadId: string; updatedAt: string }
export type WorkPanelBinding =
  | (WorkPanelBindingBase & { state: "bound"; workId: string })
  | (WorkPanelBindingBase & { state: "pending"; workId: string | null })
  | (WorkPanelBindingBase & { state: "ambiguous"; workId: null });
export type WorkPanelTransition =
  | { state: "pending"; workId: string | null }
  | { state: "ambiguous"; workId: null };

function validBase(value: unknown): value is WorkPanelBindingBase & { workId: unknown; state?: unknown } {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    && typeof (value as WorkPanelBindingBase).workspace === "string" && typeof (value as WorkPanelBindingBase).threadId === "string"
    && typeof (value as WorkPanelBindingBase).updatedAt === "string";
}

/** state가 없던 기존 JSON은 이미 확정된 bound 바인딩으로 읽는다. */
function binding(value: unknown): WorkPanelBinding | null {
  if (!validBase(value)) return null;
  const base = { workspace: value.workspace, threadId: value.threadId, updatedAt: value.updatedAt };
  if (value.state === undefined && typeof value.workId === "string") return { ...base, state: "bound", workId: value.workId };
  if (value.state === "bound" && typeof value.workId === "string") return { ...base, state: "bound", workId: value.workId };
  if (value.state === "pending" && (typeof value.workId === "string" || value.workId === null)) return { ...base, state: "pending", workId: value.workId };
  if (value.state === "ambiguous" && value.workId === null) return { ...base, state: "ambiguous", workId: null };
  return null;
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
      const value = binding(JSON.parse(bytes.subarray(0, bytesRead).toString("utf8")));
      if (!value || value.workspace !== workspace || value.threadId !== threadId) throw new Error("하네스 바인딩 형식이 올바르지 않습니다.");
      return value;
    } finally { await handle.close(); }
  } catch (error) {
    if (error && typeof error === "object" && (error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
}

async function writeOne(root: string, threadId: string, binding: WorkPanelBinding, canCommit?: () => boolean): Promise<WorkPanelBinding> {
  const target = path.join(await directory(root, true), file(root, threadId));
  const temporary = `${target}.${process.pid}.${randomUUID()}.tmp`;
  try {
    const handle = await fs.open(temporary, "wx", 0o600);
    try { await handle.writeFile(JSON.stringify(binding)); await handle.sync(); }
    finally { await handle.close(); }
    if (canCommit) {
      // 유효성 판단과 파일 교체 사이에 새로운 선택이 진입하지 못하게 한다.
      if (!canCommit()) throw new Error("저장 전에 작업판 선택이 변경됐습니다.");
      renameSync(temporary, target);
    } else {
      await fs.rename(temporary, target);
    }
    return binding;
  } finally {
    await fs.rm(temporary, { force: true });
  }
}

/** UUID·실제 workspace·thread를 함께 원자적으로 보존한다. */
export async function saveWorkPanelBinding(workspace: string, threadId: string, workId: string, canCommit?: () => boolean): Promise<WorkPanelBinding> {
  const root = await fs.realpath(workspace);
  return writeOne(root, threadId, { workspace: root, threadId, state: "bound", workId, updatedAt: new Date().toISOString() }, canCommit);
}

/** Native 접수 전에 확정되지 않은 선택 또는 UUID 모호성을 원자적으로 기록한다. */
export async function saveWorkPanelTransition(workspace: string, threadId: string, transition: WorkPanelTransition, canCommit?: () => boolean): Promise<WorkPanelBinding> {
  const root = await fs.realpath(workspace);
  const updatedAt = new Date().toISOString();
  const value: WorkPanelBinding = transition.state === "pending"
    ? { workspace: root, threadId, state: "pending", workId: transition.workId, updatedAt }
    : { workspace: root, threadId, state: "ambiguous", workId: null, updatedAt };
  return writeOne(root, threadId, value, canCommit);
}

/** 접수 실패 뒤 이전 상태를 그대로 되돌리고, 이전 바인딩이 없으면 파일 하나만 원자적으로 지운다. */
export async function restoreWorkPanelBinding(workspace: string, threadId: string, previous: WorkPanelBinding | null, canCommit?: () => boolean): Promise<void> {
  const root = await fs.realpath(workspace);
  if (previous) {
    if (previous.workspace !== root || previous.threadId !== threadId) throw new Error("복원할 하네스 바인딩의 workspace 또는 thread가 다릅니다.");
    await writeOne(root, threadId, previous, canCommit);
    return;
  }
  const target = path.join(await directory(root, true), file(root, threadId));
  try {
    const info = await fs.lstat(target);
    if (!info.isFile() || info.isSymbolicLink()) throw new Error("하네스 바인딩 파일이 안전하지 않습니다.");
    if (canCommit) {
      if (!canCommit()) throw new Error("복원 전에 작업판 선택이 변경됐습니다.");
      unlinkSync(target);
    } else {
      await fs.unlink(target);
    }
  } catch (error) {
    if (!(error && typeof error === "object" && "code" in error && error.code === "ENOENT")) throw error;
  }
}

export async function readWorkPanelBinding(workspace: string, threadId: string): Promise<WorkPanelBinding | null> {
  const root = await fs.realpath(workspace);
  return readOne(root, threadId);
}
