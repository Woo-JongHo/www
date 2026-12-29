/**
 * 현재 앱을 보존한 채 확인된 후보 앱을 macOS Applications 디렉터리에 교체한다.
 */
import { randomUUID } from "node:crypto";
import { spawn } from "node:child_process";
import { cpSync, lstatSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { homedir, platform } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { readUpdateBuild } from "../src/platform/main/update-bundle.mts";

export interface UpdateRequest {
  currentApp: string;
  candidateApp: string;
  candidateSha: string;
  previousPid: number;
  healthFile: string;
}

export interface UpdateReceipt {
  status: "installed" | "rolled_back" | "failed";
  candidateSha: string;
  installedApp?: string;
  backupApp?: string;
  failedApp?: string;
  message?: string;
}

function record(value: unknown, label: string): Record<string, unknown> {
  if (value === null || typeof value !== "object" || Array.isArray(value)) throw new Error(`${label} 형식이 올바르지 않습니다.`);
  return value as Record<string, unknown>;
}

function text(value: unknown, label: string): string {
  if (typeof value !== "string" || !value || value.includes("\0")) throw new Error(`${label} 문자열이 필요합니다.`);
  return value;
}

function absolute(value: unknown, label: string): string {
  const path = text(value, label);
  if (resolve(path) !== path) throw new Error(`${label}은 절대 경로여야 합니다.`);
  return path;
}

function request(value: unknown): UpdateRequest {
  const input = record(value, "업데이트 입력");
  const keys = Object.keys(input);
  if (keys.some(key => !["currentApp", "candidateApp", "candidateSha", "previousPid", "healthFile"].includes(key))) throw new Error("알 수 없는 업데이트 입력이 있습니다.");
  const candidateSha = text(input.candidateSha, "candidateSha");
  if (!/^[a-f0-9]{40}$/.test(candidateSha)) throw new Error("candidateSha는 전체 Git SHA여야 합니다.");
  if (typeof input.previousPid !== "number" || !Number.isSafeInteger(input.previousPid) || input.previousPid < 1) throw new Error("previousPid가 필요합니다.");
  return {
    currentApp: absolute(input.currentApp, "currentApp"),
    candidateApp: absolute(input.candidateApp, "candidateApp"),
    candidateSha,
    previousPid: input.previousPid,
    healthFile: absolute(input.healthFile, "healthFile"),
  };
}

function directory(path: string, label: string): void {
  const stat = lstatSync(path);
  if (!stat.isDirectory() || stat.isSymbolicLink()) throw new Error(`${label}은 일반 디렉터리여야 합니다.`);
}

function absent(path: string, label: string): void {
  try { lstatSync(path); }
  catch (error) {
    if (error instanceof Error && "code" in error && error.code === "ENOENT") return;
    throw error;
  }
  throw new Error(`${label}이 이미 있습니다.`);
}

function candidateInfo(candidateApp: string, candidateSha: string) {
  directory(candidateApp, "후보 앱");
  const info = record(readUpdateBuild(candidateApp), "후보 빌드 식별");
  if (info.commit !== candidateSha || info.dirty !== false) throw new Error("후보 앱의 깨끗한 빌드 커밋이 CI 후보 SHA와 다릅니다.");
  const executable = join(candidateApp, "Contents", "MacOS", "WWW");
  if (!statSync(executable).isFile()) throw new Error("후보 앱 실행 파일을 찾지 못했습니다.");
  return executable;
}

function wait(milliseconds: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, milliseconds));
}

async function waitForExit(pid: number, timeoutMs: number): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    try { process.kill(pid, 0); }
    catch (error) {
      if (error instanceof Error && "code" in error && error.code === "ESRCH") return;
      throw error;
    }
    if (Date.now() >= deadline) throw new Error("현재 WWW 앱 종료를 기다리는 시간이 초과됐습니다.");
    await wait(200);
  }
}

function receiptPath(healthFile: string): string { return `${healthFile}.result.json`; }

function writeReceipt(healthFile: string, receipt: UpdateReceipt): void {
  const path = receiptPath(healthFile);
  absent(path, "업데이트 결과");
  const temporary = join(dirname(path), `.${basename(path)}.${randomUUID()}.tmp`);
  try {
    writeFileSync(temporary, JSON.stringify(receipt) + "\n", { flag: "wx", mode: 0o600 });
    renameSync(temporary, path);
  } finally { rmSync(temporary, { force: true }); }
}

function healthMatches(path: string, candidateSha: string): boolean {
  try {
    const health = record(JSON.parse(readFileSync(path, "utf8")), "새 앱 준비 상태");
    return health.commit === candidateSha;
  } catch { return false; }
}

async function waitForHealth(path: string, candidateSha: string, process: ReturnType<typeof spawn>): Promise<void> {
  const deadline = Date.now() + 30_000;
  while (Date.now() < deadline) {
    if (healthMatches(path, candidateSha)) return;
    if (process.exitCode !== null) throw new Error(`새 앱이 준비 전에 종료됐습니다. 종료 코드 ${process.exitCode}`);
    await wait(250);
  }
  throw new Error("새 앱의 준비 상태를 30초 안에 확인하지 못했습니다.");
}

function move(path: string, target: string): void {
  absent(target, "업데이트 경로");
  renameSync(path, target);
}

function normalDirectory(path: string): boolean {
  try {
    const stat = lstatSync(path);
    return stat.isDirectory() && !stat.isSymbolicLink();
  } catch { return false; }
}

function guiEnvironment(healthFile?: string): NodeJS.ProcessEnv {
  const { ELECTRON_RUN_AS_NODE: _electronRunAsNode, WWW_UPDATE_HEALTH_FILE: _previousHealthFile, ...environment } = process.env;
  return healthFile ? { ...environment, WWW_UPDATE_HEALTH_FILE: healthFile } : environment;
}

function launchGui(app: string, healthFile?: string): ReturnType<typeof spawn> {
  const executable = join(app, "Contents", "MacOS", "WWW");
  if (!statSync(executable).isFile()) throw new Error("복구할 WWW 앱 실행 파일을 찾지 못했습니다.");
  const child = spawn(executable, [], { cwd: app, detached: true, stdio: "ignore", env: guiEnvironment(healthFile) });
  child.unref();
  return child;
}

function stopCandidate(pid: number | undefined): void {
  if (!pid) return;
  try { process.kill(pid, "SIGTERM"); }
  catch (error) {
    if (!(error instanceof Error) || !("code" in error) || error.code !== "ESRCH") throw error;
  }
}

export async function updateLocalApp(input: unknown, installRoot = join(homedir(), "Applications")): Promise<UpdateReceipt> {
  if (platform() !== "darwin") throw new Error("로컬 앱 교체는 macOS에서만 지원합니다.");
  const value = request(input);
  const root = resolve(installRoot);
  directory(root, "Applications 디렉터리");
  const expectedCurrent = join(root, "WWW.app");
  if (value.currentApp !== expectedCurrent) throw new Error("현재 앱은 사용자의 Applications/WWW.app 경로여야 합니다.");
  directory(value.currentApp, "현재 앱");
  absent(value.healthFile, "새 앱 준비 상태");
  directory(dirname(value.healthFile), "준비 상태 디렉터리");
  candidateInfo(value.candidateApp, value.candidateSha);
  const token = randomUUID();
  const staged = join(root, `WWW.staged-${token}.app`);
  const backup = join(root, `WWW.previous-${token}.app`);
  const failed = join(root, `WWW.failed-${token}.app`);
  cpSync(value.candidateApp, staged, { recursive: true, errorOnExist: true, preserveTimestamps: true, verbatimSymlinks: true });
  candidateInfo(staged, value.candidateSha);
  let candidatePid: number | undefined;
  try {
    await waitForExit(value.previousPid, 30_000);
    move(value.currentApp, backup);
    move(staged, value.currentApp);
    const app = launchGui(value.currentApp, value.healthFile);
    candidatePid = app.pid;
    await waitForHealth(value.healthFile, value.candidateSha, app);
    const installed: UpdateReceipt = { status: "installed", candidateSha: value.candidateSha, installedApp: value.currentApp, backupApp: backup };
    writeReceipt(value.healthFile, installed);
    return installed;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    let failedApp: string | undefined;
    try {
      stopCandidate(candidatePid);
      if (normalDirectory(backup)) {
        if (normalDirectory(value.currentApp)) {
          move(value.currentApp, failed);
          failedApp = failed;
        }
        move(backup, value.currentApp);
        launchGui(value.currentApp);
        const rolledBack: UpdateReceipt = { status: "rolled_back", candidateSha: value.candidateSha, installedApp: value.currentApp, backupApp: backup, failedApp, message };
        writeReceipt(value.healthFile, rolledBack);
        return rolledBack;
      }
      if (normalDirectory(staged)) {
        move(staged, failed);
        failedApp = failed;
      }
    } catch (rollbackError) {
      const rollbackMessage = rollbackError instanceof Error ? rollbackError.message : String(rollbackError);
      const failedReceipt: UpdateReceipt = { status: "failed", candidateSha: value.candidateSha, backupApp: backup, failedApp, message: `${message} 복구 실패: ${rollbackMessage}` };
      writeReceipt(value.healthFile, failedReceipt);
      return failedReceipt;
    }
    const failedReceipt: UpdateReceipt = { status: "failed", candidateSha: value.candidateSha, backupApp: backup, failedApp, message };
    writeReceipt(value.healthFile, failedReceipt);
    return failedReceipt;
  }
}

async function main(): Promise<void> {
  try {
    if (process.argv.length !== 3) throw new Error("업데이트 입력 JSON 하나가 필요합니다.");
    const result = await updateLocalApp(JSON.parse(process.argv[2] ?? ""));
    process.stdout.write(`${JSON.stringify(result)}\n`);
    if (result.status !== "installed") process.exitCode = 1;
  } catch (error) {
    process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
    process.exitCode = 1;
  }
}

const directEsm = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
const directCjs = typeof require !== "undefined" && require.main === module;
if (directEsm || directCjs) void main();
