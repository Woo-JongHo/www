import { randomUUID, createHash } from "node:crypto";
import { spawn, spawnSync } from "node:child_process";
import { constants, promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { inspectWorkLock, recoverWorkLock, withWorkLock, WorkLockBusyError, type WorkExecutionHost } from "../workflow/lock.ts";
import { createOutputSpool } from "../workflow/adapters/gjc.ts";
import type { ReviewRunner } from "../workflow/review.ts";
import { resolveExecutionEnvironment } from "../workflow/evidence.ts";
import { assertEvaluationSelection, assertEvaluationSubjectRoles, evaluationArgumentValue, evaluationCommand, evaluationSearchPath, runEvaluationCheck, type CheckObservation } from "./evaluation.ts";
import { evaluatorImplementationDigest, runtimeBinaryDigest, volatileEnvironment } from "./environment.ts";
import { loadHarnessReviewPolicy, pendingReview, performReview, prepareReview, reviewCriteriaDigest, reviewEvidenceCurrent, validReviewGate, type ReviewGate } from "./review.ts";
import { readReviewAccess, rememberReview403, reviewAccessBlocked, type AnthropicAccess } from "./review-provider.ts";
import { captureDirectorySnapshot, captureProjectSnapshot, copyDirectorySnapshot, copyProjectSnapshot, projectHead, verifyProjectSnapshot, type Entry } from "./snapshot.ts";

type Mode = "QUICK" | "EXPLORE" | "VERIFY";
type WriteScope = "read-only" | "isolated-copy";
type Phase = "PREPARING" | "READY" | "RUNNING" | "VERIFYING" | "BLOCKED" | "COMPLETED";
interface SnapshotManifest { digest: string; entries: Entry[] }
interface Baseline extends SnapshotManifest { fullDigest?: string; dependency?: SnapshotManifest | null }
export interface EvaluationPlan {
  cases: { id: string; input: string; expected: string }[];
  checks: { id: string; command: string; args: string[]; expectedTestIds?: string[]; subjectPaths?: string[]; verifierPaths?: string[] }[];
  environment?: { toolsDirectory?: string; npmCache?: string };
}
interface FrozenEvaluationPlan {
  digest: string;
  plan: EvaluationPlan;
  environmentDigest?: string;
  environmentVersion?: 2 | 3;
  productPathsDigest?: string;
}
interface NativeAttempt {
  id: string;
  status: "started" | "passed" | "failed" | "interrupted";
  startedAt: number;
  finishedAt: number | null;
  pid: number | null;
  outcome: string | null;
  stdout: string | null;
  stderr: string | null;
  stdoutDigest?: string;
  stderrDigest?: string;
  answer: string | null;
  candidateChanged: boolean | null;
  skills: string[];
  skillDigest: string;
}
interface VerificationState {
  candidateDigest: string;
  evaluationDigest: string;
  environmentDigest: string;
  active: string | null;
  observations: CheckObservation[];
  verdict: "PENDING" | "ACCEPTABLE" | "REJECTED" | "CLEAN";
  reason: string | null;
}
export interface RunOptions {
  store: string;
  project: string;
  request: string;
  mode: Mode;
  acceptance: string[];
  minutes?: number;
  nativeLimit?: number;
  evaluationPlan?: EvaluationPlan;
  writeScope?: WriteScope;
  requireReview?: boolean;
  automaticEvaluation?: boolean;
  automaticEnvironment?: EvaluationPlan["environment"];
  approvedProductPaths?: readonly string[];
}
export interface RunRecord {
  version: 1;
  id: string;
  request: string;
  project: string;
  mode: Mode;
  writeScope?: WriteScope;
  acceptance: string[];
  phase: Phase;
  createdAt: number;
  deadline: number;
  nativeLimit: number;
  nativeCalls: number;
  baseline: Baseline | null;
  approvedProductPaths?: string[];
  evaluation: FrozenEvaluationPlan | null;
  pendingEvaluation?: FrozenEvaluationPlan;
  automaticEvaluation?: boolean;
  automaticEnvironment?: EvaluationPlan["environment"];
  discovery?: NativeAttempt;
  native: NativeAttempt | null;
  review?: ReviewGate;
  reviewHistory?: ReviewGate[];
  verifications?: VerificationState[];
  reason: string | null;
}

const runIdPattern = /^run-[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const digestPattern = /^[a-f0-9]{64}$/;
function object(value: unknown): value is Record<string, unknown> { return value !== null && typeof value === "object" && !Array.isArray(value); }
function nonempty(value: unknown): value is string { return typeof value === "string" && value.trim().length > 0; }
function validEntry(value: unknown): value is Entry {
  if (!object(value) || !nonempty(value.path) || path.isAbsolute(value.path) || value.path.includes("\\")
    || value.path.split("/").some(part => !part || part === "." || part === ".." || part === ".git")) return false;
  if (value.kind === "link") {
    if (typeof value.target !== "string" || !value.target || value.target.includes("\\") || path.isAbsolute(value.target)) return false;
    const resolved = path.posix.normalize(path.posix.join(path.posix.dirname(value.path), value.target));
    return resolved !== ".." && !resolved.startsWith("../");
  }
  return value.kind === "file" && typeof value.digest === "string" && digestPattern.test(value.digest)
    && typeof value.mode === "number" && Number.isInteger(value.mode) && value.mode >= 0 && value.mode <= 0o777;
}
function validManifest(value: unknown): value is SnapshotManifest {
  if (!object(value) || typeof value.digest !== "string" || !digestPattern.test(value.digest)
    || !Array.isArray(value.entries) || !value.entries.length || !value.entries.every(validEntry)) return false;
  if (new Set(value.entries.map(entry => entry.path)).size !== value.entries.length) return false;
  return createHash("sha256").update(JSON.stringify(value.entries)).digest("hex") === value.digest;
}
function validBaseline(value: unknown): value is Baseline {
  return object(value) && validManifest(value)
    && (value.fullDigest === undefined || typeof value.fullDigest === "string" && digestPattern.test(value.fullDigest))
    && (value.dependency === undefined || value.dependency === null || validManifest(value.dependency));
}
function validPlanPath(value: unknown): value is string {
  return nonempty(value) && !path.isAbsolute(value) && !value.includes("\\") && !value.includes("\0") && !value.split("/").some(part => !part || part === "." || part === "..");
}
function validProductPaths(value: unknown): value is string[] {
  return Array.isArray(value) && value.every(item => validPlanPath(item) && !item.split("/").includes(".git"))
    && new Set(value).size === value.length;
}
function productPathsDigest(paths: readonly string[]): string {
  return createHash("sha256").update(JSON.stringify(paths)).digest("hex");
}
export function evaluationSubjectError(plan: EvaluationPlan, approvedPaths: readonly string[] = [], entries?: readonly Entry[]): string | null {
  const verifierPaths = plan.checks.flatMap(check => check.verifierPaths ?? []);
  for (const check of plan.checks) {
    for (const subject of check.subjectPaths ?? []) {
      if (!approvedPaths.includes(subject)) return `실행 등록에서 승인한 제품 파일이 아닙니다: ${subject}`;
      if (protectedEvaluationPath(subject, verifierPaths)) {
        return `보호된 검사기나 설정 경로는 제품 입력 인자로 지정할 수 없습니다: ${subject}`;
      }
      if (entries && !entries.some(entry => entry.path === subject && entry.kind === "file")) {
        return `제품 파일은 등록한 경로에 일반 파일로 있어야 합니다: ${subject}`;
      }
    }
  }
  return null;
}
function argReferencesPath(arg: unknown, relative: string): boolean {
  if (typeof arg !== "string") return false;
  const value = evaluationArgumentValue(arg);
  return value === relative || value === `./${relative}`;
}
function validEvaluationPlan(value: unknown): value is EvaluationPlan {
  if (!object(value) || !Array.isArray(value.cases) || !Array.isArray(value.checks) || !value.checks.length) return false;
  if (!value.cases.every(item => object(item) && nonempty(item.id) && typeof item.input === "string" && typeof item.expected === "string")) return false;
  if (!value.checks.every(item => object(item) && nonempty(item.id) && nonempty(item.command) && !item.command.includes("\0")
    && Array.isArray(item.args) && item.args.every(arg => typeof arg === "string" && !arg.includes("\0"))
    && (item.subjectPaths === undefined || Array.isArray(item.subjectPaths) && item.subjectPaths.every(subject => validPlanPath(subject) && [item.command, ...(Array.isArray(item.args) ? item.args : [])].some(arg => argReferencesPath(arg, subject))) && new Set(item.subjectPaths).size === item.subjectPaths.length)
    && (item.verifierPaths === undefined || Array.isArray(item.verifierPaths) && item.verifierPaths.every(validPlanPath) && new Set(item.verifierPaths).size === item.verifierPaths.length)
    && !(Array.isArray(item.subjectPaths) && Array.isArray(item.verifierPaths) && item.subjectPaths.some(subject => typeof subject === "string" && Array.isArray(item.verifierPaths) && item.verifierPaths.some(verifier => typeof verifier === "string" && (subject === verifier || subject.startsWith(`${verifier}/`) || verifier.startsWith(`${subject}/`)))))
    && (item.expectedTestIds === undefined || Array.isArray(item.expectedTestIds) && item.expectedTestIds.length > 0
      && item.expectedTestIds.every(id => nonempty(id) && id.includes("::") && !id.includes("\0"))
      && new Set(item.expectedTestIds).size === item.expectedTestIds.length
      && path.basename(item.command) === "bun" && (item.args[0] === "test" || item.args[0] === "run" && item.args[1] === "check")))) return false;
  if (value.environment !== undefined) {
    if (!object(value.environment) || Object.keys(value.environment).some(key => key !== "toolsDirectory" && key !== "npmCache")) return false;
    for (const item of Object.values(value.environment)) if (!nonempty(item) || !path.isAbsolute(item) || item.includes("\0") || item.includes(path.delimiter)) return false;
  }
  const ids = [...value.cases.map(item => item.id), ...value.checks.map(item => item.id)];
  return new Set(ids).size === ids.length && Buffer.byteLength(JSON.stringify(value)) <= 4 * 1024 * 1024;
}
function validEvaluation(value: unknown): value is FrozenEvaluationPlan {
  return object(value) && typeof value.digest === "string" && digestPattern.test(value.digest) && validEvaluationPlan(value.plan)
    && (value.environmentDigest === undefined || typeof value.environmentDigest === "string" && digestPattern.test(value.environmentDigest))
    && (value.environmentVersion === undefined || value.environmentVersion === 2 || value.environmentVersion === 3)
    && (value.productPathsDigest === undefined || typeof value.productPathsDigest === "string" && digestPattern.test(value.productPathsDigest))
    && createHash("sha256").update(JSON.stringify(value.plan)).digest("hex") === value.digest;
}

export async function evaluationEnvironment(project: string, plan: EvaluationPlan, version: 1 | 2 | 3 = 3): Promise<string> {
  await assertIsolatedEvaluationPaths([project], plan);
  const resolved = [];
  const toolsPath = evaluationSearchPath(plan.environment?.toolsDirectory);
  const launches = [{ command: "codex", searchPath: evaluationSearchPath(undefined) }];
  for (const check of plan.checks) {
    const invocation = evaluationCommand(check, toolsPath);
    if (!invocation) throw new Error("해석할 수 없는 env 옵션의 검사 명령은 동결하지 않습니다.");
    await assertEvaluationSelection(project, invocation);
    assertEvaluationSubjectRoles(check, invocation);
    launches.push({ command: check.command, searchPath: toolsPath });
    if (path.basename(check.command) === "env") launches.push({ command: invocation.command, searchPath: invocation.searchPath });
  }
  const seen = new Set<string>();
  for (const { command, searchPath } of launches) {
    const key = JSON.stringify([command, searchPath]);
    if (seen.has(key)) continue;
    seen.add(key);
    const observation = await resolveExecutionEnvironment(project, command, searchPath);
    if (!observation.executable) throw new Error(`평가 실행 파일을 찾을 수 없습니다: ${command}`);
    resolved.push({ command, observation });
  }
  const ignored = version === 3 ? volatileEnvironment : ["_", "PWD", "OLDPWD", "SHLVL", ...(version === 2 ? ["CODEX_TOOL_CALL_ID"] : [])];
  const environment = Object.entries(process.env).filter(([key]) => !ignored.includes(key)).sort(([a], [b]) => a.localeCompare(b));
  const dependencyDirectory = await dependencies(project);
  const dependencyDigest = dependencyDirectory ? (await captureDirectorySnapshot(dependencyDirectory)).digest : null;
  const assets = plan.environment ? await Promise.all(Object.entries(plan.environment).sort(([a], [b]) => a.localeCompare(b)).map(async ([name, directory]) => {
    if (!directory) throw new Error("평가 환경 경로가 비어 있습니다.");
    const real = await fs.realpath(directory);
    if (real !== path.resolve(directory)) throw new Error("평가 환경 경로에는 심볼릭 링크가 없어야 합니다.");
    await assertProtectedStore(real);
    return { name, path: real, digest: (await captureDirectorySnapshot(real)).digest };
  })) : undefined;
  const evaluatorDigest = version === 3 ? await evaluatorImplementationDigest() : undefined;
  const runtime = version === 3 ? await runtimeBinaryDigest() : undefined;
  const copyTool = version === 3 && process.platform === "darwin" ? await runtimeBinaryDigest("/bin/cp") : undefined;
  return createHash("sha256").update(JSON.stringify({ resolved, environment, dependencyDirectory, dependencyDigest, head: await projectHead(project), ...(assets ? { assets } : {}), ...(evaluatorDigest ? { evaluatorDigest, typescript: ts.version } : {}), ...(runtime ? { runtime } : {}), ...(copyTool ? { copyTool } : {}) })).digest("hex");
}

async function dependencies(project: string): Promise<string | null> {
  const directory = path.join(project, "node_modules");
  try {
    if (!(await fs.lstat(directory)).isDirectory()) throw new Error("의존성 경로는 심볼릭 링크가 아닌 실제 디렉터리여야 합니다.");
    return await fs.realpath(directory);
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "ENOENT") return null;
    throw error;
  }
}
function validNative(value: unknown): value is NativeAttempt {
  if (!object(value) || typeof value.id !== "string" || !/^native-[a-f0-9-]{36}$/.test(value.id)
    || !["started", "passed", "failed", "interrupted"].includes(String(value.status))
    || typeof value.startedAt !== "number" || !Number.isSafeInteger(value.startedAt)
    || !(value.finishedAt === null || typeof value.finishedAt === "number" && Number.isSafeInteger(value.finishedAt))
    || !(value.pid === null || typeof value.pid === "number" && Number.isSafeInteger(value.pid) && value.pid > 0)
    || !(value.outcome === null || nonempty(value.outcome))
    || !(value.stdout === null || nonempty(value.stdout)) || !(value.stderr === null || nonempty(value.stderr))
    || !(value.stdoutDigest === undefined && value.stderrDigest === undefined
      || typeof value.stdoutDigest === "string" && digestPattern.test(value.stdoutDigest)
      && typeof value.stderrDigest === "string" && digestPattern.test(value.stderrDigest))
    || !(value.answer === null || typeof value.answer === "string")
    || !(value.candidateChanged === null || typeof value.candidateChanged === "boolean")
    || !Array.isArray(value.skills) || !value.skills.every(nonempty)
    || typeof value.skillDigest !== "string" || !digestPattern.test(value.skillDigest)) return false;
  return value.status === "started" ? value.finishedAt === null : value.finishedAt !== null;
}
function validObservation(value: unknown): value is CheckObservation {
  return object(value) && nonempty(value.checkId) && (value.caseId === null || nonempty(value.caseId))
    && (value.target === undefined || value.target === "candidate" || value.target === "baseline")
    && nonempty(value.command) && Array.isArray(value.args) && value.args.every(item => typeof item === "string")
    && typeof value.startedAt === "number" && Number.isSafeInteger(value.startedAt)
    && typeof value.durationMs === "number" && Number.isSafeInteger(value.durationMs) && value.durationMs >= 0
    && (value.code === null || typeof value.code === "number" && Number.isInteger(value.code))
    && (value.signal === null || typeof value.signal === "string") && typeof value.candidateDigest === "string" && digestPattern.test(value.candidateDigest)
    && (value.testCount === undefined || value.testCount === null || typeof value.testCount === "number" && Number.isSafeInteger(value.testCount) && value.testCount >= 0)
    && typeof value.passed === "boolean" && (value.reason === null || nonempty(value.reason))
    && nonempty(value.stdout) && nonempty(value.stderr) && typeof value.stdoutDigest === "string" && digestPattern.test(value.stdoutDigest)
    && typeof value.stderrDigest === "string" && digestPattern.test(value.stderrDigest);
}
function validVerification(value: unknown): value is VerificationState {
  return object(value) && typeof value.candidateDigest === "string" && digestPattern.test(value.candidateDigest)
    && typeof value.evaluationDigest === "string" && digestPattern.test(value.evaluationDigest)
    && typeof value.environmentDigest === "string" && digestPattern.test(value.environmentDigest)
    && (value.active === null || nonempty(value.active)) && Array.isArray(value.observations) && value.observations.every(validObservation)
    && ["PENDING", "ACCEPTABLE", "REJECTED", "CLEAN"].includes(String(value.verdict)) && (value.reason === null || nonempty(value.reason));
}
function validRun(value: unknown): value is RunRecord {
  if (!object(value) || value.version !== 1 || typeof value.id !== "string" || !runIdPattern.test(value.id)
    || !nonempty(value.request) || !nonempty(value.project) || !path.isAbsolute(value.project)
    || (value.mode !== "QUICK" && value.mode !== "EXPLORE" && value.mode !== "VERIFY")
    || !(value.writeScope === undefined || value.writeScope === "read-only" || value.writeScope === "isolated-copy")
    || value.mode === "VERIFY" && value.writeScope === "isolated-copy"
    || !["PREPARING", "READY", "RUNNING", "VERIFYING", "BLOCKED", "COMPLETED"].includes(String(value.phase))
    || !Array.isArray(value.acceptance) || !value.acceptance.length || !value.acceptance.every(nonempty)
    || typeof value.createdAt !== "number" || !Number.isSafeInteger(value.createdAt)
    || typeof value.deadline !== "number" || !Number.isSafeInteger(value.deadline) || value.deadline <= value.createdAt
    || typeof value.nativeLimit !== "number" || !Number.isSafeInteger(value.nativeLimit) || value.nativeLimit < 1
    || typeof value.nativeCalls !== "number" || !Number.isSafeInteger(value.nativeCalls) || value.nativeCalls < 0 || value.nativeCalls > value.nativeLimit
    || !(value.reason === null || nonempty(value.reason)) || !(value.baseline === null || validBaseline(value.baseline))
    || !(value.evaluation === null || validEvaluation(value.evaluation))
    || !(value.approvedProductPaths === undefined || validProductPaths(value.approvedProductPaths))
    || !(value.pendingEvaluation === undefined || validEvaluation(value.pendingEvaluation) && value.pendingEvaluation.environmentDigest === undefined && value.pendingEvaluation.environmentVersion === undefined && value.pendingEvaluation.productPathsDigest === undefined)
    || !(value.automaticEvaluation === undefined || typeof value.automaticEvaluation === "boolean")
    || !(value.automaticEnvironment === undefined || value.automaticEvaluation === true && validAutomaticEnvironment(value.automaticEnvironment))
    || !(value.discovery === undefined || validNative(value.discovery))
    || !(value.native === null || validNative(value.native)) || !(value.review === undefined || validReviewGate(value.review))
    || !(value.reviewHistory === undefined || Array.isArray(value.reviewHistory) && value.reviewHistory.length <= 3 && value.reviewHistory.every(item => validReviewGate(item) && item.status === "BLOCKED"))
    || !(value.verifications === undefined || Array.isArray(value.verifications) && value.verifications.every(validVerification))) return false;
  if (value.evaluation && value.evaluation.productPathsDigest !== (value.approvedProductPaths === undefined ? undefined : productPathsDigest(value.approvedProductPaths))) return false;
  if (value.phase === "READY" && value.baseline === null) return false;
  if (value.discovery !== undefined && (!value.automaticEvaluation || value.nativeCalls < 1)) return false;
  if (value.automaticEvaluation && value.evaluation !== null && (!validNative(value.discovery) || value.discovery.status !== "passed" || !value.discovery.answer)) return false;
  if (Array.isArray(value.reviewHistory)) {
    const review = value.review;
    if (!validReviewGate(review) || value.reviewHistory.some(item => !validReviewGate(item) || item.attempts > review.attempts)) return false;
  }
  if (object(value.review) && typeof value.review.attempts === "number" && value.nativeCalls + value.review.attempts > value.nativeLimit) return false;
  if (value.pendingEvaluation !== undefined && (value.evaluation !== null || value.nativeCalls !== 0)) return false;
  if (value.phase === "RUNNING") return value.baseline !== null && value.evaluation !== null && value.native !== null && value.native.status === "started";
  if (value.phase === "VERIFYING") return value.baseline !== null && value.native !== null && value.native.status !== "started";
  if (value.phase === "COMPLETED") return (value.review === undefined || object(value.review) && value.review.status === "PASSED") && Array.isArray(value.verifications) && (value.verifications.at(-1)?.verdict === "ACCEPTABLE"
    || value.mode === "EXPLORE" && value.writeScope === "read-only" && ["PENDING", "CLEAN"].includes(String(value.verifications.at(-1)?.verdict))
      && object(value.native) && value.native.status === "passed" && value.native.candidateChanged === false);
  return true;
}

async function withRunLease<T>(root: string, id: string, eventId: string, action: (host: WorkExecutionHost | null) => Promise<T>): Promise<T> {
  const workId = `work-${id.slice(4)}`;
  const execute = () => withWorkLock(root, (_root, host) => action(host), { workId, eventId });
  try { return await execute(); }
  catch (error) {
    if (!(error instanceof WorkLockBusyError)) throw error;
    const lock = await inspectWorkLock({ repo: root, workId });
    if (lock.status !== "owner_exited" || !lock.owner || !("token" in lock.owner) || typeof lock.owner.token !== "string") throw error;
    await recoverWorkLock({ repo: root, workId, token: lock.owner.token });
    return execute();
  }
}

async function recordFile(store: string, id: string): Promise<string> {
  if (!runIdPattern.test(id)) throw new Error("유효한 실행 ID가 필요합니다.");
  const root = await fs.realpath(store);
  const folder = path.join(root, id);
  if (!(await fs.lstat(folder)).isDirectory()) throw new Error("실행 경로는 실제 디렉터리여야 합니다.");
  return path.join(folder, "run.json");
}

async function verifyBaselineContent(directory: string, baseline: Baseline): Promise<boolean> {
  if (!await verifyProjectSnapshot(directory, baseline.entries, { ignoreDependencies: Boolean(baseline.dependency) })) return false;
  if (!baseline.dependency) return true;
  try { return (await captureDirectorySnapshot(path.join(directory, "node_modules"))).digest === baseline.dependency.digest; }
  catch { return false; }
}

async function ensureDependencies(candidate: string, project: string, baseline: Baseline): Promise<void> {
  if (!baseline.dependency) return;
  const source = await dependencies(project);
  if (!source || (await captureDirectorySnapshot(source)).digest !== baseline.dependency.digest) throw new Error("원본 의존성이 동결 이후 변경됐습니다.");
  const target = path.join(candidate, "node_modules");
  let exists = false;
  try { await fs.lstat(target); exists = true; }
  catch (error) { if (!(error instanceof Error && "code" in error && error.code === "ENOENT")) throw error; }
  if (!exists) await copyDirectorySnapshot(source, target);
  if ((await captureDirectorySnapshot(target)).digest !== baseline.dependency.digest) throw new Error("사본 의존성이 동결된 내용과 다릅니다.");
}

async function ensureBaselineCopy(directory: string, candidate: string, baseline: Baseline): Promise<string> {
  const target = path.join(directory, "baseline");
  let exists = false;
  try { await fs.lstat(target); exists = true; }
  catch (error) { if (!(error instanceof Error && "code" in error && error.code === "ENOENT")) throw error; }
  if (!exists) await copyDirectorySnapshot(candidate, target);
  if (!await verifyBaselineContent(target, baseline)) throw new Error("기준 사본이 동결된 원본 지문과 다릅니다.");
  const digest = (await captureDirectorySnapshot(target)).digest;
  if (baseline.fullDigest && baseline.fullDigest !== digest) throw new Error("기준 사본의 Git 메타데이터 또는 파일이 변경됐습니다.");
  return digest;
}

async function save(file: string, record: RunRecord, initial = false): Promise<void> {
  if (!validRun(record)) throw new Error("실행 기록 형식이 올바르지 않습니다.");
  const temporary = `${file}.${randomUUID()}.tmp`;
  const handle = await fs.open(temporary, "wx", 0o600);
  try { await handle.writeFile(`${JSON.stringify(record)}\n`); await handle.sync(); }
  finally { await handle.close(); }
  if (initial) { await fs.link(temporary, file); await fs.unlink(temporary); }
  else await fs.rename(temporary, file);
}

/** 실행 상태는 파일을 바꾸지 않고 읽는다. */
export async function readRun(store: string, id: string): Promise<RunRecord> {
  const file = await recordFile(store, id);
  const handle = await fs.open(file, constants.O_RDONLY | constants.O_NOFOLLOW);
  let bytes: Buffer;
  try {
    const stat = await handle.stat();
    if (!stat.isFile() || stat.size > 16 * 1024 * 1024) throw new Error("실행 기록 크기 또는 파일 형식 오류");
    bytes = await handle.readFile();
  } finally { await handle.close(); }
  const source = bytes.toString("utf8");
  if (!Buffer.from(source, "utf8").equals(bytes)) throw new Error("실행 기록은 UTF-8이어야 합니다.");
  const parsed: unknown = JSON.parse(source);
  if (!validRun(parsed) || parsed.id !== id) throw new Error("실행 기록이 손상됐거나 ID가 다릅니다.");
  return parsed;
}

/** 기존 잠금을 재사용해 사본 준비를 직렬화하고 불확실한 사본은 다시 쓰지 않는다. */
export async function prepareRun(store: string, id: string): Promise<RunRecord> {
  const root = await fs.realpath(store);
  return withRunLease(root, id, "snapshot-prepare", async () => {
    let current = await readRun(root, id);
    const file = await recordFile(root, id);
    const candidate = path.join(path.dirname(file), "candidate");
    if (current.phase !== "PREPARING" && current.phase !== "READY") return current;
    if (current.phase === "READY") {
      let reason = "준비 후 사본이 변경돼 재실행을 보류합니다.";
      try {
        if (current.baseline && await verifyBaselineContent(candidate, current.baseline)) {
          const fullDigest = await ensureBaselineCopy(path.dirname(file), candidate, current.baseline);
          if ((await captureDirectorySnapshot(candidate)).digest !== fullDigest) throw new Error("후보의 Git 메타데이터 또는 파일이 기준 사본과 다릅니다.");
          if (!current.baseline.fullDigest) {
            current = { ...current, baseline: { ...current.baseline, fullDigest } };
            await save(file, current);
          }
          return current;
        }
      }
      catch (error) { reason = `사본을 확인할 수 없어 재실행을 보류합니다: ${error instanceof Error ? error.message : String(error)}`; }
      const blocked: RunRecord = { ...current, phase: "BLOCKED", reason };
      await save(file, blocked);
      return blocked;
    }
    if (Date.now() >= current.deadline) {
      const blocked: RunRecord = { ...current, phase: "BLOCKED", reason: "시간 예산이 소진됐습니다. 새 예산과 안전한 재개 방법을 별도로 확정하기 전에는 재실행하지 않습니다." };
      await save(file, blocked);
      return blocked;
    }
    try {
      if (!current.baseline) {
        try { await fs.lstat(candidate); throw new Error("고정된 지문 없이 사본이 있어 복구를 보류합니다."); }
        catch (error) { if (!(error instanceof Error && "code" in error && error.code === "ENOENT")) throw error; }
        const captured = await captureProjectSnapshot(current.project);
        if (captured.entries.some(entry => entry.path.startsWith("node_modules/"))) throw new Error("Git 추적 의존성 폴더는 자동 격리할 수 없습니다.");
        const sourceDependencies = await dependencies(current.project);
        const dependency = sourceDependencies ? await captureDirectorySnapshot(sourceDependencies) : null;
        const baseline: Baseline = { ...captured, dependency };
        current = { ...current, baseline };
        await save(file, current);
      }
      const baseline = current.baseline;
      if (!baseline) throw new Error("고정된 사본 지문이 없습니다.");
      if ((await captureProjectSnapshot(current.project)).digest !== baseline.digest) throw new Error("사본 준비 이후 원본이 변경됐습니다.");
      let exists = false;
      try { await fs.lstat(candidate); exists = true; }
      catch (error) { if (!(error instanceof Error && "code" in error && error.code === "ENOENT")) throw error; }
      if (exists) {
        if (!await verifyProjectSnapshot(candidate, baseline.entries, { ignoreDependencies: Boolean(baseline.dependency) })) throw new Error("중단된 사본이 고정 지문과 일치하지 않습니다.");
      } else {
        const copied = await copyProjectSnapshot(current.project, candidate);
        if (copied.digest !== baseline.digest) throw new Error("사본이 고정된 원본 지문과 일치하지 않습니다.");
      }
      await ensureDependencies(candidate, current.project, baseline);
      const fullDigest = await ensureBaselineCopy(path.dirname(file), candidate, baseline);
      if ((await captureDirectorySnapshot(candidate)).digest !== fullDigest) throw new Error("후보의 Git 메타데이터 또는 파일이 기준 사본과 다릅니다.");
      const ready: RunRecord = { ...current, phase: "READY", baseline: { ...baseline, fullDigest }, reason: null };
      await save(file, ready);
      return ready;
    } catch (error) {
      const blocked: RunRecord = { ...current, phase: "BLOCKED", reason: error instanceof Error ? error.message : String(error) };
      await save(file, blocked);
      return blocked;
    }
  });
}

/** 원래 평가 입력과 명령은 첫 동결 후 같은 실행 안에서 바꿀 수 없다. */
export async function freezeEvaluation(store: string, id: string, plan: EvaluationPlan): Promise<RunRecord> {
  if (!validEvaluationPlan(plan)) throw new Error("중복 없는 평가 입력과 하나 이상의 검사 명령이 필요합니다.");
  const root = await fs.realpath(store);
  return withRunLease(root, id, "evaluation-freeze", async () => {
    const current = await readRun(root, id);
    const scopeError = evaluationSubjectError(plan, current.approvedProductPaths);
    if (scopeError) throw new Error(scopeError);
    const digest = createHash("sha256").update(JSON.stringify(plan)).digest("hex");
    if (current.evaluation) {
      if (current.evaluation.digest !== digest) throw new Error("이미 동결된 평가 기준을 변경할 수 없습니다.");
      return current;
    }
    if (current.pendingEvaluation && current.pendingEvaluation.digest !== digest) throw new Error("등록된 평가 입력을 변경할 수 없습니다.");
    const discovery = current.automaticEvaluation && current.discovery?.status === "passed" && current.discovery.answer ? parseDiscovery(current.discovery.answer) : null;
    const discoveredPlan = discovery && current.automaticEnvironment ? { ...discovery.plan, environment: current.automaticEnvironment } : discovery?.plan;
    if (current.automaticEvaluation && (!discovery || JSON.stringify(discoveredPlan) !== JSON.stringify(plan) || !await discoveryEvidenceCurrent(path.dirname(await recordFile(root, id)), current))) throw new Error("읽기 전용 발견 결과와 일치하는 평가만 동결할 수 있습니다.");
    if ((current.phase !== "PREPARING" && current.phase !== "READY") || current.nativeCalls !== (discovery ? 1 : 0)) throw new Error("편집 전인 작업만 평가 기준을 동결할 수 있습니다.");
    const entries = current.baseline?.entries ?? (await captureProjectSnapshot(current.project)).entries;
    const pathError = evaluationSubjectError(plan, current.approvedProductPaths, entries);
    if (pathError) throw new Error(pathError);
    if (plan.checks.some(check => (check.verifierPaths ?? []).some(verifier => !entries.some(entry => entry.path === verifier || entry.path.startsWith(`${verifier}/`))))) throw new Error("고정할 검사기 경로가 원본에 없습니다.");
    await assertIsolatedEvaluationPaths([path.dirname(await recordFile(root, id))], plan);
    const environmentDigest = await evaluationEnvironment(current.project, plan);
    const frozen: RunRecord = { ...current, acceptance: discovery ? [...current.acceptance, ...discovery.acceptance] : current.acceptance,
      evaluation: { digest, plan, environmentDigest, environmentVersion: 3, productPathsDigest: current.approvedProductPaths && productPathsDigest(current.approvedProductPaths) }, pendingEvaluation: undefined, reason: null };
    await save(await recordFile(root, id), frozen);
    return frozen;
  });
}

export async function freezeDiscoveredEvaluation(store: string, id: string): Promise<RunRecord> {
  const current = await readRun(store, id);
  const discovery = current.discovery?.answer ? parseDiscovery(current.discovery.answer) : null;
  if (!current.automaticEvaluation || !discovery) throw new Error("동결할 발견 결과가 없습니다.");
  return freezeEvaluation(store, id, current.automaticEnvironment ? { ...discovery.plan, environment: current.automaticEnvironment } : discovery.plan);
}

function validAutomaticEnvironment(value: unknown): value is NonNullable<EvaluationPlan["environment"]> {
  return validEvaluationPlan({ cases: [], checks: [{ id: "environment", command: "node", args: [] }], environment: value });
}

/** 검사 도구와 캐시는 발견 뒤 동결 전까지 한 번만 지정한다. */
export async function configureDiscoveredEnvironment(store: string, id: string, environment: NonNullable<EvaluationPlan["environment"]>): Promise<RunRecord> {
  if (!validAutomaticEnvironment(environment) || !Object.keys(environment).length) throw new Error("유효한 검사 도구 또는 캐시 경로가 필요합니다.");
  const root = await fs.realpath(store);
  return withRunLease(root, id, "evaluation-environment", async () => {
    const current = await readRun(root, id);
    if (!current.automaticEvaluation || current.phase !== "READY" || current.evaluation || current.discovery?.status !== "passed") throw new Error("발견 후 평가 동결 전인 실행이 필요합니다.");
    if (current.automaticEnvironment) {
      if (JSON.stringify(current.automaticEnvironment) !== JSON.stringify(environment)) throw new Error("지정된 검사 환경을 변경할 수 없습니다.");
      return current;
    }
    if (!await discoveryEvidenceCurrent(path.dirname(await recordFile(root, id)), current)) throw new Error("평가 발견 원문이 다릅니다.");
    const next = { ...current, automaticEnvironment: environment };
    await save(await recordFile(root, id), next);
    return next;
  });
}

function inside(root: string, target: string): boolean {
  const relative = path.relative(root, target);
  return relative === "" || (!path.isAbsolute(relative) && relative !== ".." && !relative.startsWith(`..${path.sep}`));
}

async function assertIsolatedEvaluationPaths(roots: string[], plan: EvaluationPlan): Promise<void> {
  const searchPath = evaluationSearchPath(plan.environment?.toolsDirectory);
  const paths = new Set(searchPath.split(path.delimiter));
  for (const check of plan.checks) {
    paths.add(check.command);
    const invocation = evaluationCommand(check, searchPath);
    if (invocation) {
      for (const directory of invocation.searchPath.split(path.delimiter)) paths.add(directory);
      for (const preload of invocation.preloads) paths.add(preload);
    }
    for (const arg of check.args) {
      paths.add(/^(?:--[a-zA-Z0-9-]+|[A-Za-z_][A-Za-z0-9_]*)=/.test(arg) ? arg.slice(arg.indexOf("=") + 1) : arg);
    }
  }
  for (const value of paths) {
    const file = /^file:/i.test(value) ? fileURLToPath(value) : value;
    if (!path.isAbsolute(file)) continue;
    let target = file;
    for (;;) {
      try {
        const real = await fs.realpath(target);
        if (roots.some(root => inside(root, real) || inside(root, file))) throw new Error(`검사에는 원본 또는 저장된 사본의 절대경로를 지정할 수 없습니다: ${file}`);
        break;
      } catch (error) {
        if (!(error instanceof Error && "code" in error && ["ENOENT", "ENOTDIR"].includes(String(error.code)))) throw error;
        target = path.dirname(target);
      }
    }
  }
}

async function assertProtectedStore(root: string): Promise<void> {
  const temporary = new Set([os.tmpdir(), "/tmp"]);
  if (process.env.TMPDIR) temporary.add(process.env.TMPDIR);
  for (const directory of temporary) {
    try { if (inside(await fs.realpath(directory), root)) throw new Error("Native 실행 기록과 평가 기준은 시스템 임시 폴더 밖에 있어야 합니다."); }
    catch (error) { if (!(error instanceof Error && "code" in error && error.code === "ENOENT")) throw error; }
  }
}

async function nativeContext(mode: Mode): Promise<{ names: string[]; content: string; digest: string }> {
  const names = mode === "EXPLORE" ? ["woo-intent", "woo-explore", "woo-verification"] : ["woo-verification"];
  const content: string[] = [];
  for (const name of names) {
    const location = fileURLToPath(new URL(`../../skills/${name}/SKILL.md`, import.meta.url));
    content.push(await fs.readFile(location, "utf8"));
  }
  const text = content.join("\n\n");
  return { names, content: text, digest: createHash("sha256").update(text).digest("hex") };
}

function nativeSchema(mode: Mode): string {
  const required = mode === "EXPLORE" ? ["summary", "problem", "hypothesis", "refutation", "experiment"] : ["summary", "experiment"];
  const properties = Object.fromEntries(required.map(name => [name, { type: "string" }]));
  return JSON.stringify({ type: "object", properties, required, additionalProperties: false });
}

function nativeAnswer(events: Record<string, unknown>[], mode: Mode): string | null {
  const messages = events.filter(event => event.type === "item.completed" && object(event.item)
    && event.item.type === "agent_message" && event.item.phase === "final_answer" && typeof event.item.text === "string");
  const item = messages.at(-1)?.item;
  if (!object(item) || typeof item.text !== "string") return null;
  try {
    const answer: unknown = JSON.parse(item.text);
    const fields = mode === "EXPLORE" ? ["summary", "problem", "hypothesis", "refutation", "experiment"] : ["summary", "experiment"];
    if (!object(answer) || Object.keys(answer).length !== fields.length || !fields.every(field => nonempty(answer[field]))) return null;
    return item.text;
  } catch { return null; }
}

interface DiscoveryResult { summary: string; problem: string; hypothesis: string; refutation: string; acceptance: string[]; plan: EvaluationPlan }

function parseDiscovery(answer: string): DiscoveryResult | null {
  try {
    const value: unknown = JSON.parse(answer);
    if (!object(value) || Object.keys(value).sort().join(",") !== "acceptance,hypothesis,plan,problem,refutation,summary"
      || ![value.summary, value.problem, value.hypothesis, value.refutation].every(nonempty)
      || !Array.isArray(value.acceptance) || !value.acceptance.length || !value.acceptance.every(nonempty)
      || !validEvaluationPlan(value.plan) || !value.plan.cases.length || value.plan.environment !== undefined
      || !value.plan.checks.some(check => check.args.includes("{case}"))) return null;
    return { summary: String(value.summary), problem: String(value.problem), hypothesis: String(value.hypothesis), refutation: String(value.refutation), acceptance: value.acceptance, plan: value.plan };
  } catch { return null; }
}

function discoverySchema(): string {
  const text = { type: "string" };
  const testCase = { type: "object", properties: { id: text, input: text, expected: text }, required: ["id", "input", "expected"], additionalProperties: false };
  const check = { type: "object", properties: { id: text, command: text, args: { type: "array", items: text }, subjectPaths: { type: "array", items: text }, verifierPaths: { type: "array", items: text } }, required: ["id", "command", "args", "subjectPaths", "verifierPaths"], additionalProperties: false };
  const plan = { type: "object", properties: { cases: { type: "array", items: testCase }, checks: { type: "array", items: check } }, required: ["cases", "checks"], additionalProperties: false };
  return JSON.stringify({ type: "object", properties: { summary: text, problem: text, hypothesis: text, refutation: text, acceptance: { type: "array", items: text }, plan }, required: ["summary", "problem", "hypothesis", "refutation", "acceptance", "plan"], additionalProperties: false });
}

function discoveryAnswer(events: Record<string, unknown>[]): string | null {
  const messages = events.filter(event => event.type === "item.completed" && object(event.item)
    && event.item.type === "agent_message" && event.item.phase === "final_answer" && typeof event.item.text === "string");
  const item = messages.at(-1)?.item;
  return object(item) && typeof item.text === "string" && parseDiscovery(item.text) ? item.text : null;
}

interface NativeLogs { stdout: string; stderr: string; stdoutDigest: string; stderrDigest: string }

async function readNativeLog(file: string): Promise<Buffer> {
  const handle = await fs.open(file, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const limit = 16 * 1024 * 1024;
    const stat = await handle.stat();
    if (!stat.isFile() || stat.size > limit) throw new Error("Native 원문 파일의 형식 또는 크기가 범위를 벗어났습니다.");
    const bytes = Buffer.alloc(stat.size + 1);
    let offset = 0;
    while (offset < bytes.length) {
      const { bytesRead } = await handle.read(bytes, offset, bytes.length - offset, null);
      if (!bytesRead) break;
      offset += bytesRead;
    }
    if (offset !== stat.size) throw new Error("Native 원문 크기가 확인 중 변경됐습니다.");
    return bytes.subarray(0, offset);
  } finally { await handle.close(); }
}

function matchesNativeLogs(current: NativeLogs, recorded: { stdout: string | null; stderr: string | null; stdoutDigest?: string | null; stderrDigest?: string | null }): boolean {
  return current.stdout === recorded.stdout && current.stderr === recorded.stderr
    && current.stdoutDigest === recorded.stdoutDigest && current.stderrDigest === recorded.stderrDigest;
}

async function recoverNativeOutput(directory: string, mode: Mode, parser: (events: Record<string, unknown>[]) => string | null = events => nativeAnswer(events, mode)): Promise<(NativeLogs & { answer: string }) | null> {
  try {
    if (!(await fs.lstat(directory)).isDirectory()) return null;
    const files = await fs.readdir(directory);
    const stdout = files.filter(name => /^[a-f0-9-]{36}\.stdout\.log$/.test(name));
    const stderr = files.filter(name => /^[a-f0-9-]{36}\.stderr\.log$/.test(name));
    if (stdout.length !== 1 || stderr.length !== 1 || stdout[0].slice(0, 36) !== stderr[0].slice(0, 36)) return null;
    const stdoutPath = path.join(directory, stdout[0]);
    const stderrPath = path.join(directory, stderr[0]);
    const bytes = await readNativeLog(stdoutPath);
    const source = bytes.toString("utf8");
    if (!Buffer.from(source, "utf8").equals(bytes)) return null;
    const events: Record<string, unknown>[] = [];
    for (const line of source.split("\n")) {
      if (!line.trim()) continue;
      const event: unknown = JSON.parse(line);
      if (!object(event) || typeof event.type !== "string") return null;
      events.push(event);
    }
    const start = events.findIndex(event => event.type === "thread.started");
    const completed = events.findIndex(event => event.type === "turn.completed");
    const final = events.findIndex(event => event.type === "item.completed" && object(event.item)
      && event.item.type === "agent_message" && event.item.phase === "final_answer");
    if (start < 0 || final <= start || completed <= final || events.some(event => event.type === "turn.failed" || event.type === "error")) return null;
    const answer = parser(events);
    if (!answer) return null;
    return { answer, stdout: stdoutPath, stderr: stderrPath,
      stdoutDigest: createHash("sha256").update(bytes).digest("hex"),
      stderrDigest: createHash("sha256").update(await readNativeLog(stderrPath)).digest("hex") };
  } catch { return null; }
}

export async function discoveryEvidenceCurrent(directory: string, run: RunRecord): Promise<boolean> {
  if (!run.discovery || run.discovery.status !== "passed" || !run.discovery.answer) return false;
  const recovered = await recoverNativeOutput(path.join(directory, run.discovery.id), run.mode, discoveryAnswer);
  return recovered !== null && recovered.answer === run.discovery.answer && matchesNativeLogs(recovered, run.discovery);
}

/** 완료 응답은 보호된 원문의 마지막 결과와 다시 대조한다. */
export async function nativeEvidenceCurrent(directory: string, run: RunRecord): Promise<boolean> {
  if (!run.native || run.native.status !== "passed" || !run.native.answer) return false;
  const recovered = await recoverNativeOutput(path.join(directory, run.native.id), run.mode);
  return recovered !== null && recovered.answer === run.native.answer && matchesNativeLogs(recovered, run.native);
}

interface NativeReceipt { ok: boolean; outcome: string; stdout: string | null; stderr: string | null; stdoutDigest: string | null; stderrDigest: string | null }

async function nativeReceipt(directory: string): Promise<NativeReceipt | null> {
  try {
    const handle = await fs.open(path.join(directory, "native-receipt.json"), constants.O_RDONLY | constants.O_NOFOLLOW);
    let value: unknown;
    try {
      const stat = await handle.stat();
      if (!stat.isFile() || stat.size > 64 * 1024) return null;
      value = JSON.parse(await handle.readFile("utf8"));
    } finally { await handle.close(); }
    if (!object(value) || value.version !== 2 || typeof value.ok !== "boolean" || !nonempty(value.outcome) || value.ok !== (value.outcome === "passed")) return null;
    const validLog = (item: unknown, stream: string) => item === null || typeof item === "string" && path.dirname(item) === directory && new RegExp(`^[a-f0-9-]{36}\\.${stream}\\.log$`).test(path.basename(item));
    if (!validLog(value.stdout, "stdout") || !validLog(value.stderr, "stderr")) return null;
    const stdout = typeof value.stdout === "string" ? value.stdout : null;
    const stderr = typeof value.stderr === "string" ? value.stderr : null;
    const stdoutDigest = typeof value.stdoutDigest === "string" && digestPattern.test(value.stdoutDigest) ? value.stdoutDigest : null;
    const stderrDigest = typeof value.stderrDigest === "string" && digestPattern.test(value.stderrDigest) ? value.stderrDigest : null;
    if (value.ok && (!stdout || !stderr || !stdoutDigest || !stderrDigest)) return null;
    return { ok: value.ok, outcome: value.outcome, stdout, stderr, stdoutDigest, stderrDigest };
  } catch { return null; }
}

async function verifiedNativeOutput(directory: string, mode: Mode, receipt: NativeReceipt | null, parser?: (events: Record<string, unknown>[]) => string | null): ReturnType<typeof recoverNativeOutput> {
  if (!receipt?.ok) return null;
  const logs = await recoverNativeOutput(directory, mode, parser);
  return logs && matchesNativeLogs(logs, receipt) ? logs : null;
}

async function launchNativeSupervisor(options: { directory: string; candidate: string; request: string; instruction: string; readOnly: boolean; fixedEnvironment: boolean; deadline: number; nodePath: string; host: WorkExecutionHost; started: (pid: number) => Promise<void> }): Promise<NativeReceipt> {
  const config = path.join(options.directory, "native-config.json");
  const handle = await fs.open(config, "wx", 0o600);
  try { await handle.writeFile(`${JSON.stringify({ candidate: options.candidate, request: options.request, instruction: options.instruction, readOnly: options.readOnly, fixedEnvironment: options.fixedEnvironment, deadline: options.deadline, nodePath: options.nodePath })}\n`); await handle.sync(); }
  finally { await handle.close(); }
  await options.host.beforeSpawn();
  let child;
  try { child = spawn(process.execPath, [fileURLToPath(new URL("./native-process.ts", import.meta.url)), config], { cwd: options.candidate, detached: true, stdio: ["ignore", "ignore", "pipe"] }); }
  catch (error) { await options.host.finished(); throw error; }
  let failure: string | null = null;
  let stderr = "";
  child.stderr.on("data", (chunk: Buffer) => { stderr = (stderr + chunk.toString("utf8")).slice(-8192); });
  const completed = new Promise<{ code: number | null; signal: NodeJS.Signals | null }>(resolve => {
    child.on("error", error => { failure = error.message; });
    child.once("close", (code, signal) => resolve({ code, signal }));
  });
  const timer = setTimeout(() => { if (child.pid !== undefined) { try { process.kill(-child.pid, "SIGKILL"); } catch { child.kill("SIGKILL"); } } }, Math.min(2_147_483_647, Math.max(1, options.deadline - Date.now())));
  try {
    if (child.pid !== undefined) { await options.host.register(child.pid); await options.started(child.pid); }
    const result = await completed;
    if (failure || result.code !== 0 || result.signal) {
      if (Date.now() >= options.deadline) throw new Error("Native 시간 예산이 소진됐습니다. 별도로 예산을 정하기 전에는 재호출하지 않습니다.");
      throw new Error(failure ?? (stderr.trim() || `Native 감시 프로세스 종료: ${result.signal ?? result.code}`));
    }
    const receipt = await nativeReceipt(options.directory);
    if (!receipt) throw new Error("Native 종료 영수증을 확인할 수 없습니다.");
    return receipt;
  } finally {
    clearTimeout(timer);
    if (child.pid !== undefined && child.exitCode === null && child.signalCode === null) {
      try { process.kill(-child.pid, "SIGKILL"); } catch { child.kill("SIGKILL"); }
    }
    await completed;
    await options.host.finished();
  }
}

/** 문제 선택과 평가 제안은 쓰기 전 별도 읽기 전용 Native에서 수행한다. */
export async function discoverEvaluation(store: string, id: string): Promise<RunRecord> {
  const root = await fs.realpath(store);
  await assertProtectedStore(root);
  if (process.platform !== "darwin") throw new Error("현재 Native 읽기 경계는 macOS에서만 실측했습니다.");
  return withRunLease(root, id, "evaluation-discovery", async host => {
    let current = await readRun(root, id);
    if (!current.automaticEvaluation || current.evaluation || current.phase !== "READY") return current;
    const file = await recordFile(root, id);
    const directory = path.dirname(file);
    const candidate = path.join(directory, "candidate");
    if (current.discovery?.status === "passed") return current;
    if (current.discovery) {
      const outputDirectory = path.join(directory, current.discovery.id);
      const receipt = await nativeReceipt(outputDirectory);
      const recovered = await verifiedNativeOutput(outputDirectory, current.mode, receipt, discoveryAnswer);
      if (receipt?.ok && recovered && current.baseline?.fullDigest
        && (await captureProjectSnapshot(current.project)).digest === current.baseline.digest
        && (await captureDirectorySnapshot(candidate)).digest === current.baseline.fullDigest
        && (await captureDirectorySnapshot(path.join(directory, "baseline"))).digest === current.baseline.fullDigest) {
        const discovery: NativeAttempt = { ...current.discovery, ...recovered, status: "passed", finishedAt: Date.now(), outcome: receipt.outcome, candidateChanged: false };
        const resumed: RunRecord = { ...current, discovery, reason: null };
        await save(file, resumed);
        return resumed;
      }
      const interrupted: NativeAttempt = { ...current.discovery, status: "interrupted", finishedAt: Date.now(), outcome: "interrupted" };
      const blocked: RunRecord = { ...current, phase: "BLOCKED", discovery: interrupted, reason: "평가 발견 결과 저장 전 중단돼 자동 재호출하지 않습니다." };
      await save(file, blocked);
      return blocked;
    }
    if (!host || !current.baseline?.fullDigest) throw new Error("발견 전 원본과 사본의 고정 지문이 필요합니다.");
    const baseline = current.baseline;
    if (current.nativeCalls + (current.review ? 3 : 2) > current.nativeLimit || Date.now() >= current.deadline) {
      const blocked: RunRecord = { ...current, phase: "BLOCKED", reason: "발견과 후속 실행에 필요한 호출 또는 시간 예산이 소진됐습니다. 새 예산과 안전한 재개 방법을 별도로 확정하기 전에는 재실행하지 않습니다." };
      await save(file, blocked);
      return blocked;
    }
    if ((await captureProjectSnapshot(current.project)).digest !== current.baseline.digest
      || (await captureDirectorySnapshot(candidate)).digest !== current.baseline.fullDigest
      || (await captureDirectorySnapshot(path.join(directory, "baseline"))).digest !== current.baseline.fullDigest) {
      const blocked: RunRecord = { ...current, phase: "BLOCKED", reason: "발견 전 원본 또는 격리 사본이 고정 지문과 다릅니다." };
      await save(file, blocked);
      return blocked;
    }
    const context = await nativeContext(current.mode);
    const attemptId = `native-${randomUUID()}`;
    const outputDirectory = path.join(directory, attemptId);
    await fs.mkdir(outputDirectory, { mode: 0o700 });
    const schemaPath = path.join(outputDirectory, "response-schema.json");
    await fs.writeFile(schemaPath, discoverySchema(), { flag: "wx", mode: 0o600 });
    const approvedProducts = JSON.stringify(current.approvedProductPaths ?? []);
    const instruction = `현재 격리 사본을 읽기만 하라. 파일을 수정하거나 서브에이전트를 생성하지 마라. 사용자 요청에 맞는 문제와 반박 가능한 가설을 선택하고, 편집 전 독립 평가 입력과 기대값을 제안하라. ${current.mode === "QUICK" ? "간단한 요청이므로 불필요한 연구 없이 직접 영향받는 검사만 고른다." : "기존 검사와 보존 사례를 확인하고 필요한 최종 회귀도 포함한다."} plan.cases에는 하나 이상의 실제 입력과 고정 기대값이 필요하다. plan.checks에는 적어도 하나의 args 원소가 정확히 {case}인 명령이 필요하다. 이 사례 명령은 실제 관찰 결과를 같은 파일에 기록하고 종료 코드 0으로 끝낸다. 기준의 결과가 기대값과 다를 때도 종료 코드는 0이다. 기대값과 관찰값의 비교는 하네스가 바이트 단위로 수행한다. 결과가 기대와 다르다는 이유로 사례 명령에서 assert, throw, 비영 종료를 사용하지 마라. 파일을 읽거나 결과를 기록하지 못한 경우처럼 관찰 자체가 실패하면 실행 오류를 반환한다. 명령과 인자는 셸 문자열이 아닌 argv 배열이다. 등록에서 승인한 제품 파일 목록은 ${approvedProducts}이다. 수정할 승인 제품 파일은 고정된 인라인 검사(node 또는 bun의 -e, python의 -c)나 별도로 고정한 검사기 파일의 입력 인자로 전달하고 subjectPaths에 적는다. 제품 파일을 검사 명령의 실행 진입점으로 지정하지 마라. 별도 검사기 파일을 실행하는 경우 그 파일을 verifierPaths에도 지정하고, argv에 직접 드러나지 않는 기대값과 fixture 경로도 verifierPaths에 포함한다. 없는 배열은 비워 둔다. 기존 필수 검사를 생략하지 마라. 실제로 관찰하지 않은 통과나 결과를 주장하지 마라.\n${context.content}`;
    const started: NativeAttempt = { id: attemptId, status: "started", startedAt: Date.now(), finishedAt: null, pid: null, outcome: null, stdout: null, stderr: null, answer: null, candidateChanged: null, skills: context.names, skillDigest: context.digest };
    current = { ...current, nativeCalls: current.nativeCalls + 1, discovery: started, reason: null };
    await save(file, current);
    let result: NativeReceipt;
    try {
      result = await launchNativeSupervisor({ directory: outputDirectory, candidate, request: current.request, instruction, readOnly: true, fixedEnvironment: true,
        deadline: current.deadline, nodePath: await dependencies(current.project) ?? "", host, started: async pid => { current = { ...current, discovery: { ...started, pid } }; await save(file, current); } });
    } catch (error) {
      const failed: NativeAttempt = { ...(current.discovery ?? started), status: "failed", finishedAt: Date.now(), outcome: "execution_error" };
      const blocked: RunRecord = { ...current, phase: "BLOCKED", discovery: failed, reason: `평가 발견 실패: ${error instanceof Error ? error.message : String(error)}` };
      await save(file, blocked);
      return blocked;
    }
    const now = await readRun(root, id);
    if (now.phase !== "READY" || now.discovery?.id !== attemptId || now.evaluation) throw new Error("발견 중 실행 기록이 바뀌었습니다.");
    const recovered = await verifiedNativeOutput(outputDirectory, current.mode, result, discoveryAnswer);
    const answer = recovered?.answer ?? null;
    const unchanged = (await captureProjectSnapshot(current.project)).digest === baseline.digest
      && (await captureDirectorySnapshot(candidate)).digest === baseline.fullDigest
      && (await captureDirectorySnapshot(path.join(directory, "baseline"))).digest === baseline.fullDigest;
    const discovery: NativeAttempt = { ...(current.discovery ?? started), status: result.ok ? "passed" : "failed", finishedAt: Date.now(), outcome: result.outcome,
      stdout: result.stdout, stderr: result.stderr, ...(recovered ?? {}), answer, candidateChanged: !unchanged };
    const reason = !unchanged ? "읽기 전용 발견 중 원본 또는 사본이 변경됐습니다." : !result.ok ? `평가 발견 실패: ${result.outcome}` : !answer ? "발견 결과에 고정 가능한 사례와 검사가 없습니다." : null;
    const next: RunRecord = { ...current, phase: reason ? "BLOCKED" : "READY", discovery, reason };
    await save(file, next);
    return next;
  });
}

/** 실제 Native 호출 전 기준·지문·예산을 확인하고, 불확실한 호출은 다시 실행하지 않는다. */
export async function executeNative(store: string, id: string): Promise<RunRecord> {
  const root = await fs.realpath(store);
  await assertProtectedStore(root);
  if (process.platform !== "darwin") throw new Error("현재 Native 쓰기 경계는 macOS에서만 실측했습니다.");
  return withRunLease(root, id, "native-execution", async host => {
    let current = await readRun(root, id);
    const file = await recordFile(root, id);
    const directory = path.dirname(file);
    const candidate = path.join(directory, "candidate");
    if (current.phase === "BLOCKED" && current.native?.status === "passed" && current.native.answer === null
      && current.reason === "Native 결과의 필수 구조를 확인하지 못했습니다." && current.baseline) {
      const outputDirectory = path.join(directory, current.native.id);
      const recovered = await verifiedNativeOutput(outputDirectory, current.mode, await nativeReceipt(outputDirectory));
      if (!recovered || (await captureProjectSnapshot(current.project)).digest !== current.baseline.digest) return current;
      const resumed: RunRecord = { ...current, phase: "VERIFYING", native: { ...current.native, ...recovered }, reason: null };
      await save(file, resumed);
      return resumed;
    }
    if (current.phase === "VERIFYING" && current.native?.status === "interrupted" && current.native.answer === null) {
      const outputDirectory = path.join(directory, current.native.id);
      const recovered = await verifiedNativeOutput(outputDirectory, current.mode, await nativeReceipt(outputDirectory));
      if (!recovered) return current;
      const updated: RunRecord = { ...current, native: { ...current.native, ...recovered } };
      await save(file, updated);
      return updated;
    }
    if (current.phase === "RUNNING" && current.native && current.baseline) {
      let changed: boolean | null = null;
      try { changed = !await verifyBaselineContent(candidate, current.baseline); } catch { /* 읽을 수 없는 사본은 미확인으로 남긴다. */ }
      const outputDirectory = path.join(directory, current.native.id);
      const receipt = await nativeReceipt(outputDirectory);
      const recovered = await verifiedNativeOutput(outputDirectory, current.mode, receipt);
      const readOnly = current.mode === "VERIFY" || current.writeScope === "read-only";
      if (receipt?.ok && recovered && changed !== null
        && (!readOnly || !changed) && (await captureProjectSnapshot(current.project)).digest === current.baseline.digest
        && current.evaluation?.environmentDigest && await evaluationEnvironment(current.project, current.evaluation.plan, current.evaluation.environmentVersion ?? 1) === current.evaluation.environmentDigest) {
        const native: NativeAttempt = { ...current.native, ...recovered, status: "passed", finishedAt: Date.now(), outcome: receipt.outcome, candidateChanged: changed };
        const resumed: RunRecord = { ...current, phase: "VERIFYING", native, reason: null };
        await save(file, resumed);
        return resumed;
      }
      const interrupted: NativeAttempt = { ...current.native, ...(recovered ?? {}), status: "interrupted", finishedAt: Date.now(), outcome: "interrupted", candidateChanged: changed };
      const resumed: RunRecord = { ...current, phase: "VERIFYING", native: interrupted, reason: "Native 결과 저장 전 중단돼 재실행하지 않고 변경과 검증을 확인합니다." };
      await save(file, resumed);
      return resumed;
    }
    if (current.phase !== "READY") return current;
    if (!current.evaluation?.environmentDigest || !current.baseline) throw new Error("Native 실행 전에 평가 기준·환경과 원본 지문을 고정해야 합니다.");
    const scopeError = evaluationSubjectError(current.evaluation.plan, current.approvedProductPaths, current.baseline.entries);
    if (scopeError) {
      const blocked: RunRecord = { ...current, phase: "BLOCKED", reason: scopeError };
      await save(file, blocked);
      return blocked;
    }
    if (current.automaticEvaluation && !await discoveryEvidenceCurrent(directory, current)) {
      const blocked: RunRecord = { ...current, phase: "BLOCKED", reason: "평가 발견 원문이 없거나 저장된 결과와 다릅니다." };
      await save(file, blocked);
      return blocked;
    }
    await assertProtectedStore(current.project);
    const baseline = current.baseline;
    if (!host) throw new Error("Native 실행 잠금이 필요합니다.");
    if (current.nativeCalls + (current.review?.attempts ?? 0) >= current.nativeLimit || Date.now() >= current.deadline) {
      const blocked: RunRecord = { ...current, phase: "BLOCKED", reason: "Native 호출 또는 시간 예산이 소진됐습니다. 예산 범위가 별도로 확정될 때까지 재호출하지 않습니다." };
      await save(file, blocked);
      return blocked;
    }
    if (!await verifyBaselineContent(candidate, current.baseline)
      || await evaluationEnvironment(current.project, current.evaluation.plan, current.evaluation.environmentVersion ?? 1) !== current.evaluation.environmentDigest
      || (await captureProjectSnapshot(current.project)).digest !== current.baseline.digest) {
      const blocked: RunRecord = { ...current, phase: "BLOCKED", reason: "Native 실행 전 원본 또는 사본이 고정 지문과 다릅니다." };
      await save(file, blocked);
      return blocked;
    }
    const fullDigest = await ensureBaselineCopy(directory, candidate, baseline);
    if (!baseline.fullDigest || fullDigest !== baseline.fullDigest || (await captureDirectorySnapshot(candidate)).digest !== fullDigest) {
      throw new Error("Native 실행 전 기준과 후보의 전체 지문이 다릅니다.");
    }
    const context = await nativeContext(current.mode);
    const attemptId = `native-${randomUUID()}`;
    const outputDirectory = path.join(directory, attemptId);
    await fs.mkdir(outputDirectory, { mode: 0o700 });
    const schemaPath = path.join(outputDirectory, "response-schema.json");
    await fs.writeFile(schemaPath, nativeSchema(current.mode), { flag: "wx", mode: 0o600 });
    const readOnly = current.mode === "VERIFY" || current.writeScope === "read-only";
    const instruction = `허용된 작업 공간은 현재 격리 사본뿐이다. 원본·평가 입력·실행 기록을 수정하거나 원격에 게시하지 마라. 별도 서브에이전트를 생성하지 마라. ${readOnly ? "읽기 전용 요청이므로 파일을 수정하지 않는다." : "동결된 기존 테스트·기대값·검사 설정은 수정하지 말고 회귀 검사가 필요하면 새 파일에 추가한다. 편집 중에는 관련 집중 검사만 실행하고 전체 검사·전체 빌드는 후보 동결 후 하네스가 실행한다."} 실행 기준: ${JSON.stringify(current.acceptance)}\n${current.discovery?.answer ? `편집 전 읽기 전용 발견 결과: ${current.discovery.answer}\n` : ""}${context.content}`;
    const started: NativeAttempt = { id: attemptId, status: "started", startedAt: Date.now(), finishedAt: null, pid: null,
      outcome: null, stdout: null, stderr: null, answer: null, candidateChanged: null, skills: context.names, skillDigest: context.digest };
    current = { ...current, phase: "RUNNING", nativeCalls: current.nativeCalls + 1, native: started, reason: null };
    await save(file, current);
    let result: NativeReceipt;
    try {
      result = await launchNativeSupervisor({ directory: outputDirectory, candidate, request: current.request, instruction, readOnly, fixedEnvironment: current.evaluation?.environmentVersion === 3,
        deadline: current.deadline, nodePath: await dependencies(current.project) ?? "", host, started: async pid => { current = { ...current, native: { ...started, pid } }; await save(file, current); } });
    } catch (error) {
      const failed: NativeAttempt = { ...(current.native ?? started), status: "failed", finishedAt: Date.now(), outcome: "execution_error" };
      const blocked: RunRecord = { ...current, phase: "BLOCKED", native: failed, reason: `Native 실행 실패: ${error instanceof Error ? error.message : String(error)}` };
      await save(file, blocked);
      return blocked;
    }
    const now = await readRun(root, id);
    if (now.phase !== "RUNNING" || now.native?.id !== attemptId || now.evaluation?.digest !== current.evaluation?.digest) throw new Error("Native 실행 중 실행 기록 또는 평가 기준이 바뀌었습니다.");
    const changed = !await verifyBaselineContent(candidate, baseline);
    const recovered = await verifiedNativeOutput(outputDirectory, current.mode, result);
    const answer = recovered?.answer ?? null;
    const native: NativeAttempt = { ...(current.native ?? started), status: result.ok ? "passed" : "failed", finishedAt: Date.now(),
      outcome: result.outcome, stdout: result.stdout, stderr: result.stderr, ...(recovered ?? {}), answer, candidateChanged: changed };
    const sourceUnchanged = (await captureProjectSnapshot(current.project)).digest === baseline.digest;
    const reason = !sourceUnchanged ? "실행 중 원본이 변경되어 검증을 보류합니다."
      : readOnly && changed ? "읽기 전용 실행에서 후보가 변경되어 검증을 보류합니다."
      : !result.ok ? `Native 실행 실패: ${result.outcome}`
      : !answer ? "Native 결과의 필수 구조를 확인하지 못했습니다." : null;
    const next: RunRecord = { ...current, phase: reason ? "BLOCKED" : "VERIFYING", native, reason };
    await save(file, next);
    return next;
  });
}

function snapshotReference(value: string, entries: readonly Entry[]): { path: string; links: string[] } {
  const remaining = value.split("/");
  const parts: string[] = [];
  const links: string[] = [];
  let hops = 0;
  while (remaining.length) {
    const part = remaining.shift();
    if (!part || part === ".") continue;
    if (part === "..") {
      if (!parts.length) throw new Error("검사 경로가 원본 밖으로 연결됩니다.");
      parts.pop();
      continue;
    }
    parts.push(part);
    const prefix = parts.join("/");
    const entry = entries.find(item => item.path === prefix && item.kind === "link");
    if (!entry || entry.kind !== "link") continue;
    if (++hops > 40 || path.posix.isAbsolute(entry.target)) throw new Error("검사 경로의 심볼릭 링크가 안전하지 않습니다.");
    links.push(prefix);
    parts.pop();
    remaining.unshift(...entry.target.split("/"));
  }
  const resolved = parts.join("/") || ".";
  if (resolved === ".") return { path: resolved, links };
  if (!validPlanPath(resolved)) throw new Error("검사 경로가 원본 밖으로 연결됩니다.");
  return { path: resolved, links };
}

function verifierReferences(plan: EvaluationPlan, entries: readonly Entry[]): string[] {
  const paths = new Set<string>();
  const toolsPath = evaluationSearchPath(plan.environment?.toolsDirectory);
  for (const check of plan.checks) {
    for (const verifier of check.verifierPaths ?? []) {
      const resolved = snapshotReference(verifier, entries);
      paths.add(verifier); paths.add(resolved.path);
      for (const link of resolved.links) paths.add(link);
    }
    const invocation = evaluationCommand(check, toolsPath);
    const args = invocation?.args ?? check.args;
    const bunSubcommand = path.basename(invocation?.command ?? check.command) === "bun" && ["test", "run"].includes(args[0]);
    const launches = [{ command: check.command, searchPath: toolsPath }];
    if (invocation && path.basename(check.command) === "env") launches.push(invocation);
    const lookupPaths = launches.flatMap(({ command, searchPath }) => command.includes("/") ? [command] : searchPath.split(path.delimiter)
      .filter(directory => !path.isAbsolute(directory)).map(directory => directory ? `${directory}/${command}` : command));
    const executionPaths = new Set([check.command, invocation?.command ?? check.command, ...lookupPaths, ...(invocation?.preloads ?? [])]);
    for (const arg of [...executionPaths, ...(bunSubcommand ? args.slice(1) : args)]) {
      const value = evaluationArgumentValue(arg);
      const relative = value.startsWith("./") ? value.slice(2) : value;
      if (!relative || path.isAbsolute(relative) || relative.includes("\\") || relative.includes("\0") || /[\r\n]/.test(relative)) continue;
      const resolved = snapshotReference(relative, entries);
      for (const link of resolved.links) paths.add(link);
      if (executionPaths.has(arg) || !(check.subjectPaths ?? []).includes(relative)) { if (validPlanPath(relative)) paths.add(relative); paths.add(resolved.path); }
    }
  }
  return [...paths];
}

function implicitEvaluationSetting(relative: string): boolean {
  return /(?:^|\/)(?:package\.json|package-lock\.json|bun\.lockb?|bunfig\.toml|tsconfig\.json|pytest\.ini|\.env(?:\.(?:local|test|development|production))?)$/i.test(relative);
}

function isTestSource(relative: string): boolean {
  return /(?:^|\/)(?:test|tests)(?:\/|$)/i.test(relative)
    || /(?:^|\/)(?:test(?:[-._][^/]*)?|[^/]+[-._](?:test|spec))\.[cm]?[jt]sx?$/i.test(relative)
    || /(?:^|\/)(?:test_[^/]+|[^/]+_test)\.py$/i.test(relative);
}

function protectedEvaluationPath(relative: string, references: readonly string[]): boolean {
  if (implicitEvaluationSetting(relative)
    || isTestSource(relative)
    || /(?:^|\/)(?:test|tests|fixtures|evaluations|scripts|tools|harness|verification|verifiers|checks|__snapshots__|golden|expected)(?:\/|$)/i.test(relative)
    || /(?:^|\/)(?:(?:expected|golden)(?:[-._][^/]*)?|[^/]+[-._](?:expected|golden))\.(?:json|jsonl|ya?ml|toml|csv|txt|snap)$/i.test(relative)
    || /(?:^|\/)(?:(?:check|checker|verifier)(?:[-._][^/]*)?|[^/]+[-._](?:check|checker|verifier))\.(?:[cm]?[jt]sx?|py|sh)$/i.test(relative)) return true;
  return references.some(reference => reference === "." || relative === reference || relative.startsWith(`${reference}/`));
}

function generatedWorkReport(relative: string): boolean {
  return /^docs\/work\/[^/]+\/\d{3,}-[^/]+\/reports\/report-[^/]+-[a-f0-9]{16}\.(?:html|json)$/.test(relative);
}

function evaluationSourceFile(relative: string): boolean {
  return /\.(?:[cm]?[jt]sx?|py|sh)$/i.test(relative);
}

const analyzePythonVerifier = `
import ast, json, posixpath, sys

source, argv = json.load(sys.stdin)
tree = ast.parse(source)
parents = {child: node for node in ast.walk(tree) for child in ast.iter_child_nodes(node)}
assignments = {}
aliases = {}
modules = set()
symbol_sources = {}
for node in ast.walk(tree):
    if isinstance(node, (ast.Import, ast.ImportFrom)):
        for alias in node.names:
            key = alias.asname or alias.name
            aliases[key] = alias.name.rsplit('.', 1)[-1]
            if isinstance(node, ast.Import):
                modules.add(alias.name)
                symbol_sources[key] = alias.name
            else:
                module = node.module if node.level == 0 and node.module else ''
                modules.add(module if alias.name != '*' else '')
                symbol_sources[key] = f'{module}.{alias.name}'
    if isinstance(node, (ast.Assign, ast.AnnAssign)):
        targets = node.targets if isinstance(node, ast.Assign) else [node.target]
        for target in targets:
            if isinstance(target, ast.Name):
                assignments[target.id] = node.value if target.id not in assignments else None

def member(node):
    if isinstance(node, ast.Attribute):
        return node.attr
    if isinstance(node, ast.Name):
        return aliases.get(node.id, node.id)
    return ''

def resolve(node, seen=frozenset()):
    if isinstance(node, ast.Constant) and isinstance(node.value, str):
        return node.value
    if isinstance(node, ast.Name) and node.id not in seen:
        return resolve(assignments.get(node.id), seen | {node.id})
    if isinstance(node, ast.Subscript) and member(node.value) == 'argv' and isinstance(node.slice, ast.Constant):
        index = node.slice.value
        if isinstance(index, int) and 0 < index < len(argv):
            return argv[index]
    if isinstance(node, ast.Call) and member(node.func) in {'Path', 'PurePath', 'PurePosixPath', 'join', 'joinpath'}:
        parts = node.args
        if member(node.func) == 'joinpath' and isinstance(node.func, ast.Attribute):
            parts = [node.func.value, *parts]
        values = [resolve(part, seen) for part in parts]
        if values and all(value is not None for value in values):
            return posixpath.join(*values)
    if isinstance(node, ast.BinOp):
        left, right = resolve(node.left, seen), resolve(node.right, seen)
        if left is not None and right is not None:
            if isinstance(node.op, ast.Add):
                return left + right
            if isinstance(node.op, ast.Div):
                return posixpath.join(left, right)
    return None

def path_choices(node):
    value = resolve(node)
    if value is not None:
        return {value}
    if not isinstance(node, ast.Subscript) or not isinstance(node.value, ast.Name):
        return None
    name = node.value.id
    mapping = assignments.get(name)
    if not isinstance(mapping, ast.Dict):
        return None
    for use in ast.walk(tree):
        if not isinstance(use, ast.Name) or use.id != name:
            continue
        parent = parents[use]
        declaration = isinstance(parent, (ast.Assign, ast.AnnAssign)) and parent.value is mapping
        lookup = isinstance(parent, ast.Subscript) and parent.value is use and isinstance(parent.ctx, ast.Load)
        if not declaration and not lookup:
            return None
    values = [resolve(value) for value in mapping.values]
    return set(values) if all(value is not None for value in values) else None

def callable_expression(node, seen=frozenset()):
    if isinstance(node, ast.Name) and node.id not in seen and assignments.get(node.id) is not None:
        return callable_expression(assignments[node.id], seen | {node.id})
    return node

literal_nodes = {node for node in ast.walk(tree) if isinstance(node, ast.Constant) and isinstance(node.value, str)}
actual_path_literals = set()
actual_paths = set()
dependencies = set()
protected_dependencies = set()
uncertain = False
opaque = not modules <= {'io', 'json', 'os', 'pathlib', 'sys'} or any(name in assignments for name in symbol_sources)
has_assertion = any(isinstance(node, ast.Assert) for node in ast.walk(tree))
for node in ast.walk(tree):
    if not isinstance(node, ast.Call):
        continue
    function = callable_expression(node.func)
    name = member(function)
    owner = function.value if isinstance(function, ast.Attribute) else None
    if isinstance(function, ast.Call) and member(callable_expression(function.func)) == 'getattr' and len(function.args) >= 2:
        owner = function.args[0]
        name = resolve(function.args[1])
        if name is None:
            uncertain = True
            continue
    # 사례 결과 파일에 정적으로 귀속할 수 있는 쓰기에는 읽기 권한이 없다.
    if '{case}' in argv and name in {'write_text', 'write_bytes'} and resolve(owner) == '{case}':
        continue
    if name in {'read_text', 'read_bytes', 'iterdir', 'glob', 'rglob', 'stat', 'exists'} and owner is not None:
        path_node = owner
    elif name in {'open', 'listdir', 'scandir', 'loadtxt'}:
        owner_path = path_choices(owner) if owner is not None else None
        path_node = owner if owner_path is not None else node.args[0] if node.args else None
    else:
        # 외부 호출을 읽기 없음으로 가정하지 않는다. 승인 제품과 겹칠 수 있는 회귀 검사에서는 역할을 입증해야 한다.
        harmless = {'Path', 'PurePath', 'PurePosixPath', 'getattr', 'len', 'str', 'int', 'float', 'bool', 'bytes'}
        pure_json = name in {'loads', 'dumps'} and isinstance(owner, ast.Name) and symbol_sources.get(owner.id) == 'json'
        opaque |= name not in harmless and not pure_json
        continue
    values = path_choices(path_node)
    if values is None:
        uncertain = True
        continue
    dependencies.update(value for value in values if value)
    comparison = parents.get(node)
    path_factory = owner.func if isinstance(owner, ast.Call) else None
    path_source = (symbol_sources.get(path_factory.id) if isinstance(path_factory, ast.Name)
                   else f'{symbol_sources.get(path_factory.value.id)}.{path_factory.attr}'
                   if isinstance(path_factory, ast.Attribute) and isinstance(path_factory.value, ast.Name) else None)
    actual = (name in {'read_text', 'read_bytes'} and path_source in {'pathlib.Path', 'pathlib.PosixPath'}
              and isinstance(comparison, ast.Compare) and comparison.left is node
              and len(comparison.comparators) == 1 and isinstance(comparison.comparators[0], ast.Constant)
              and isinstance(parents.get(comparison), ast.Assert))
    if actual:
        actual_paths.update(values)
        actual_path_literals.update(item for item in ast.walk(path_node) if item in literal_nodes)
    else:
        protected_dependencies.update(value for value in values if value)
literals = {node.value for node in literal_nodes}
expectations = {node.value for node in literal_nodes - actual_path_literals}
expectations |= protected_dependencies if has_assertion else protected_dependencies - set(argv[1:])
print(json.dumps([sorted(literals | dependencies), sorted(expectations), sorted(actual_paths - expectations), uncertain, opaque]))
`;

function staticVerifierPaths(filename: string, source: string, inheritedExpectation = false, argv?: readonly string[], checkCapabilityEscape = false, subjects: readonly string[] = []) {
  if (/\.py$/i.test(filename)) {
    // 검사 원문은 Python에 데이터로 전달한다. ast.parse는 검사 소스를 실행하지 않는다.
    const result = spawnSync("/usr/bin/python3", ["-I", "-S", "-c", analyzePythonVerifier], {
      input: JSON.stringify([source, argv ?? []]), encoding: "utf8", timeout: 3000, maxBuffer: 2 * 1024 * 1024,
    });
    if (result.status === 0) {
      const output: unknown = JSON.parse(result.stdout);
      if (Array.isArray(output) && output.length === 5 && output.slice(0, 3).every(value => Array.isArray(value) && value.every(path => typeof path === "string"))
        && typeof output[3] === "boolean" && typeof output[4] === "boolean") {
        return { paths: new Set<string>(output[0]), expectations: new Set<string>(output[1]), actualInputs: new Set<string>(output[2]),
          unresolvedExpectation: output[3], unresolvedRead: output[3], opaque: output[4] };
      }
    }
    return { paths: new Set<string>(), expectations: new Set<string>(), actualInputs: new Set<string>(), unresolvedExpectation: true, unresolvedRead: true, opaque: true };
  }
  if (!/\.[cm]?[jt]sx?$/i.test(filename)) {
    const words = [...source.matchAll(/"([^"\r\n\\]+)"|'([^'\r\n\\]+)'|([^\s;()|<>&"'`$\\]+)/g)];
    const paths = new Set(words.map(word => word[1] ?? word[2] ?? word[3]));
    // 셸의 변수·치환·패턴이 결정하는 읽기 대상은 상수 경로로 인정하지 않는다.
    const unresolved = /(?:^|[^\\])(?:\$[\w{(]|`|[*?])/.test(source);
    return { paths, expectations: paths, actualInputs: new Set<string>(), unresolvedExpectation: unresolved, unresolvedRead: unresolved, opaque: unresolved };
  }
  const tree = ts.createSourceFile(filename, source, ts.ScriptTarget.Latest, true);
  const constants = new Map<string, ts.Expression | null>();
  const assignedValues = new Map<string, ts.Expression[]>();
  const functionBodies = new Map<string, ts.Block[]>();
  const argumentValues = new Map<string, string>();
  const importedPaths = new Map<string, string>();
  const productExecutors = new Set<string>();
  const isChildProcess = (name: string | undefined): boolean => /^(?:node:)?child_process$/.test(name ?? "");
  const deepEqualityComparators = new Set(["isDeepStrictEqual"]);
  const fileReadNames = new Set([
    "require", "readFile", "readFileSync", "readTextFile", "readTextFileSync", "file", "open", "openSync", "createReadStream",
    "access", "accessSync", "exists", "existsSync", "stat", "statSync", "lstat", "lstatSync",
    "readdir", "readdirSync", "opendir", "opendirSync", "readlink", "readlinkSync", "realpath", "realpathSync",
  ]);
  const assertNamespaces = new Set(["assert"]);
  const assertAliases = new Map([["assert", "ok"]]);
  function isAssertionModule(file: string): boolean {
    return /^(?:node:)?assert(?:\/strict)?$/.test(file);
  }
  function assertionNamespace(node: ts.Expression, seen = new Set<string>()): boolean {
    if (ts.isParenthesizedExpression(node) || ts.isAwaitExpression(node)) return assertionNamespace(node.expression, seen);
    if (ts.isPropertyAccessExpression(node) && (node.name.text === "strict" || node.name.text === "default")) {
      return assertionNamespace(node.expression, seen);
    }
    if (ts.isElementAccessExpression(node) && ts.isStringLiteralLike(node.argumentExpression)
      && (node.argumentExpression.text === "strict" || node.argumentExpression.text === "default")) return assertionNamespace(node.expression, seen);
    if (ts.isCallExpression(node) && (node.expression.kind === ts.SyntaxKind.ImportKeyword
      || ts.isIdentifier(node.expression) && node.expression.text === "require")) {
      return Boolean(node.arguments[0] && ts.isStringLiteralLike(node.arguments[0]) && isAssertionModule(node.arguments[0].text));
    }
    if (!ts.isIdentifier(node) || seen.has(node.text)) return false;
    if (assertNamespaces.has(node.text)) return true;
    const initializer = constants.get(node.text);
    if (!initializer) return false;
    seen.add(node.text);
    return assertionNamespace(initializer, seen);
  }
  function isArgv(node: ts.Expression): boolean {
    return ts.isPropertyAccessExpression(node) && node.name.text === "argv" && ts.isIdentifier(node.expression)
      && (node.expression.text === "process" || node.expression.text === "Bun");
  }
  function argvValues(node: ts.Expression): readonly string[] | undefined {
    if (isArgv(node)) return argv;
    if (!ts.isCallExpression(node) || !ts.isPropertyAccessExpression(node.expression) || node.expression.name.text !== "slice"
      || !isArgv(node.expression.expression)) return undefined;
    const offsets: number[] = [];
    for (const argument of node.arguments) {
      if (!ts.isNumericLiteral(argument)) return undefined;
      offsets.push(Number(argument.text));
    }
    return argv?.slice(offsets[0], offsets[1]);
  }
  function rememberAssignment(target: ts.BindingName | ts.Expression, value: ts.Expression): void {
    if (ts.isObjectBindingPattern(target) || ts.isArrayBindingPattern(target)) {
      for (const element of target.elements) {
        if (!ts.isBindingElement(element)) continue;
        rememberAssignment(element.name, value);
        if (element.initializer) rememberAssignment(element.name, element.initializer);
      }
      return;
    }
    if (ts.isObjectLiteralExpression(target)) {
      for (const property of target.properties) {
        if (ts.isPropertyAssignment(property)) rememberAssignment(property.initializer, value);
        else if (ts.isShorthandPropertyAssignment(property)) {
          rememberAssignment(property.name, value);
          if (property.objectAssignmentInitializer) rememberAssignment(property.name, property.objectAssignmentInitializer);
        } else if (ts.isSpreadAssignment(property)) rememberAssignment(property.expression, value);
      }
      return;
    }
    if (ts.isArrayLiteralExpression(target)) {
      for (const element of target.elements) rememberAssignment(element, value);
      return;
    }
    if (ts.isBinaryExpression(target) && target.operatorToken.kind === ts.SyntaxKind.EqualsToken) {
      rememberAssignment(target.left, value);
      rememberAssignment(target.left, target.right);
      return;
    }
    if (ts.isParenthesizedExpression(target) || ts.isSpreadElement(target)) {
      rememberAssignment(target.expression, value);
      return;
    }
    while (ts.isPropertyAccessExpression(target) || ts.isElementAccessExpression(target)) target = target.expression;
    if (!ts.isIdentifier(target)) return;
    const values = assignedValues.get(target.text) ?? [];
    values.push(value);
    assignedValues.set(target.text, values);
  }
  function collectConstants(node: ts.Node): void {
    if (ts.isFunctionDeclaration(node) && node.name && node.body) {
      const { text } = node.name;
      const bodies = functionBodies.get(text) ?? [];
      bodies.push(node.body);
      functionBodies.set(text, bodies);
    }
    if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier) && node.importClause) {
      const file = node.moduleSpecifier.text;
      const { name, namedBindings } = node.importClause;
      const assertionModule = isAssertionModule(file);
      if (name) importedPaths.set(name.text, file);
      if (assertionModule && name) {
        assertNamespaces.add(name.text);
        assertAliases.set(name.text, "ok");
      }
      if (namedBindings && ts.isNamespaceImport(namedBindings)) importedPaths.set(namedBindings.name.text, file);
      if (assertionModule && namedBindings && ts.isNamespaceImport(namedBindings)) assertNamespaces.add(namedBindings.name.text);
      else if (namedBindings && ts.isNamedImports(namedBindings)) {
        for (const binding of namedBindings.elements) {
          const member = binding.propertyName?.text ?? binding.name.text;
          importedPaths.set(binding.name.text, file);
          if (isChildProcess(file) && member === "execFileSync") productExecutors.add(binding.name.text);
          if (assertionModule) assertAliases.set(binding.name.text, member);
          if (/^(?:node:)?util$/.test(file) && member === "isDeepStrictEqual") deepEqualityComparators.add(binding.name.text);
          if (/^(?:node:)?fs(?:\/promises)?$/.test(file) && fileReadNames.has(member)) fileReadNames.add(binding.name.text);
        }
      }
    }
    if (ts.isVariableDeclarationList(node) && (node.flags & ts.NodeFlags.Const)) {
      for (const declaration of node.declarations) {
        if (!declaration.initializer) continue;
        if (ts.isArrayBindingPattern(declaration.name)) {
          const values = argvValues(declaration.initializer);
          for (const [index, element] of declaration.name.elements.entries()) {
            if (values?.[index] !== undefined && ts.isBindingElement(element) && !element.dotDotDotToken && ts.isIdentifier(element.name)) {
              argumentValues.set(element.name.text, values[index]);
            }
          }
        }
        if (ts.isObjectBindingPattern(declaration.name)) {
          const assertionModule = assertionNamespace(declaration.initializer);
          for (const element of declaration.name.elements) {
            if (!ts.isIdentifier(element.name)) continue;
            const property = element.propertyName && ts.isComputedPropertyName(element.propertyName) ? element.propertyName.expression : element.propertyName;
            const member = property && (ts.isIdentifier(property) || ts.isStringLiteralLike(property)) ? property.text : element.name.text;
            if (fileReadNames.has(member)) fileReadNames.add(element.name.text);
            const initializer = declaration.initializer;
            if (member === "execFileSync" && ts.isCallExpression(initializer) && ts.isIdentifier(initializer.expression)
              && initializer.expression.text === "require" && initializer.arguments[0] && ts.isStringLiteralLike(initializer.arguments[0])
              && isChildProcess(initializer.arguments[0].text)) productExecutors.add(element.name.text);
            if (assertionModule) assertAliases.set(element.name.text, member);
          }
        }
        if (!ts.isIdentifier(declaration.name)) continue;
        const name = declaration.name.text;
        constants.set(name, constants.has(name) ? null : declaration.initializer);
      }
    }
    if (ts.isVariableDeclaration(node) && node.initializer
      && (!ts.isIdentifier(node.name) || ts.isVariableDeclarationList(node.parent) && !(node.parent.flags & ts.NodeFlags.Const))) {
      rememberAssignment(node.name, node.initializer);
    }
    if (ts.isBinaryExpression(node) && node.operatorToken.kind >= ts.SyntaxKind.FirstAssignment
      && node.operatorToken.kind <= ts.SyntaxKind.LastAssignment) {
      rememberAssignment(node.left, node.right);
    }
    ts.forEachChild(node, collectConstants);
  }
  collectConstants(tree);
  const inProgress = new Set<string>();
  function evaluate(node: ts.Node): string | undefined {
    if (ts.isStringLiteralLike(node)) return node.text;
    if (ts.isParenthesizedExpression(node)) return evaluate(node.expression);
    if (ts.isElementAccessExpression(node) && ts.isNumericLiteral(node.argumentExpression)) {
      return argvValues(node.expression)?.[Number(node.argumentExpression.text)];
    }
    if (ts.isIdentifier(node)) {
      if (argumentValues.has(node.text)) return argumentValues.get(node.text);
      const expression = constants.get(node.text);
      if (!expression || inProgress.has(node.text)) return undefined;
      inProgress.add(node.text);
      const value = evaluate(expression);
      inProgress.delete(node.text);
      return value;
    }
    if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.PlusToken) {
      const left = evaluate(node.left), right = evaluate(node.right);
      if (left !== undefined && right !== undefined) return left + right;
    }
    if (ts.isTemplateExpression(node)) {
      let value = node.head.text;
      for (const span of node.templateSpans) {
        const part = evaluate(span.expression);
        if (part === undefined) return undefined;
        value += part + span.literal.text;
      }
      return value;
    }
    if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression) && node.expression.name.text === "join") {
      const owner = node.expression.expression;
      if (ts.isArrayLiteralExpression(owner)) {
        const values = owner.elements.map(evaluate);
        const delimiter = node.arguments.length ? evaluate(node.arguments[0]) : ",";
        if (delimiter !== undefined && values.every(value => value !== undefined)) return values.join(delimiter);
      } else {
        const values = node.arguments.map(evaluate);
        if (values.length && values.every(value => value !== undefined)) return path.posix.join(...values);
      }
    }
    return undefined;
  }
  const paths = new Set<string>();
  const expectations = new Set<string>();
  const inspected = new Set<ts.Node>();
  let unresolvedExpectation = false;
  let unresolvedRead = false;
  function targetsFileSystem(node: ts.Expression, visiting = new Set<string>()): boolean {
    if (ts.isParenthesizedExpression(node) || ts.isAwaitExpression(node)
      || ts.isPropertyAccessExpression(node) || ts.isElementAccessExpression(node)) return targetsFileSystem(node.expression, visiting);
    if (ts.isCallExpression(node)) {
      const importer = node.expression.kind === ts.SyntaxKind.ImportKeyword
        || ts.isIdentifier(node.expression) && node.expression.text === "require";
      return importer && Boolean(node.arguments[0] && /^(?:node:)?fs(?:\/promises)?$/.test(evaluate(node.arguments[0]) ?? ""));
    }
    if (!ts.isIdentifier(node) || visiting.has(node.text)) return false;
    if (/^(?:node:)?fs(?:\/promises)?$/.test(importedPaths.get(node.text) ?? "")) return true;
    const initializer = constants.get(node.text);
    if (!initializer) return false;
    visiting.add(node.text);
    return targetsFileSystem(initializer, visiting);
  }
  function fileReaderBinding(callee: ts.Expression, visiting = new Set<string>()): readonly ts.Expression[] | null | undefined {
    if (ts.isParenthesizedExpression(callee) || ts.isAsExpression(callee) || ts.isNonNullExpression(callee)) return fileReaderBinding(callee.expression, visiting);
    if (callee.kind === ts.SyntaxKind.ImportKeyword) return [];
    if (ts.isPropertyAccessExpression(callee)) return fileReadNames.has(callee.name.text) ? [] : undefined;
    if (ts.isElementAccessExpression(callee)) {
      const member = evaluate(callee.argumentExpression);
      return (member === undefined ? targetsFileSystem(callee.expression) : fileReadNames.has(member)) ? [] : undefined;
    }
    if (ts.isCallExpression(callee)) {
      const method = callee.expression;
      if (ts.isPropertyAccessExpression(method) || ts.isElementAccessExpression(method)) {
        const name = ts.isPropertyAccessExpression(method) ? method.name.text : evaluate(method.argumentExpression);
        if (name === "get" && ts.isIdentifier(method.expression) && method.expression.text === "Reflect") {
          const [receiver, key] = callee.arguments;
          const member = key && evaluate(key);
          return (member === undefined ? receiver && targetsFileSystem(receiver) : fileReadNames.has(member)) ? [] : undefined;
        }
      }
      if ((ts.isPropertyAccessExpression(method) && method.name.text === "bind")
        || (ts.isElementAccessExpression(method) && evaluate(method.argumentExpression) === "bind")) {
        const bound = fileReaderBinding(method.expression, visiting);
        return bound ? [...bound, ...callee.arguments.slice(1)] : bound;
      }
    }
    if (!ts.isIdentifier(callee) || visiting.has(callee.text)) return undefined;
    if (fileReadNames.has(callee.text)) return [];
    const alias = constants.get(callee.text);
    const values = new Set(assignedValues.get(callee.text) ?? []);
    if (alias) values.add(alias);
    visiting.add(callee.text);
    const possibilities = [...values].map(value => fileReaderBinding(value, new Set(visiting)));
    if (possibilities.length === 1) return possibilities[0];
    if (possibilities.every(value => value === undefined)) return undefined;
    // 가변 별칭의 일부 경로만 읽기거나 바인딩이 다르면 고정 경로를 증명할 수 없다.
    return possibilities.every(value => value?.length === 0) ? [] : null;
  }
  function fileReadOperands(call: ts.CallExpression): readonly ts.Expression[] | undefined {
    const callee = call.expression;
    if (ts.isPropertyAccessExpression(callee) || ts.isElementAccessExpression(callee)) {
      const method = ts.isPropertyAccessExpression(callee) ? callee.name.text : evaluate(callee.argumentExpression);
      const reflect = method === "apply" && ts.isIdentifier(callee.expression) && callee.expression.text === "Reflect";
      if (method === "call" || method === "apply") {
        const target = reflect ? call.arguments[0] : callee.expression;
        const bound = target && fileReaderBinding(target);
        if (bound === null) return [];
        if (bound !== undefined) {
          if (method === "call") return [...bound, ...call.arguments.slice(1)];
          const supplied = call.arguments[reflect ? 2 : 1];
          const list = supplied && ts.isIdentifier(supplied) ? constants.get(supplied.text) ?? supplied : supplied;
          return list && ts.isArrayLiteralExpression(list) ? [...bound, ...list.elements] : bound;
        }
      }
    }
    const bound = fileReaderBinding(callee);
    return bound === null ? [] : bound === undefined ? undefined : [...bound, ...call.arguments];
  }
  function possibleReadPaths(argument: ts.Expression, visiting = new Set<string>()): string[] | undefined {
    const file = evaluate(argument);
    if (file !== undefined) return [file];
    if (ts.isIdentifier(argument) && !visiting.has(argument.text)) {
      const initializer = constants.get(argument.text);
      if (!initializer) return undefined;
      visiting.add(argument.text);
      return possibleReadPaths(initializer, visiting);
    }
    if (!ts.isCallExpression(argument) || !ts.isPropertyAccessExpression(argument.expression)
      || argument.expression.name.text !== "get" || !ts.isIdentifier(argument.expression.expression)) return undefined;
    const name = argument.expression.expression.text;
    const lookup = constants.get(name);
    if (!lookup || !ts.isNewExpression(lookup) || !ts.isIdentifier(lookup.expression) || lookup.expression.text !== "Map") return undefined;
    const entries = lookup.arguments?.[0];
    if (!entries || !ts.isArrayLiteralExpression(entries)) return undefined;
    const files: string[] = [];
    for (const entry of entries.elements) {
      if (!ts.isArrayLiteralExpression(entry) || entry.elements.length !== 2) return undefined;
      const candidate = evaluate(entry.elements[1]);
      if (candidate === undefined) return undefined;
      files.push(candidate);
    }
    let limitedToLookup = true;
    function inspectMapUses(node: ts.Node): void {
      if (ts.isIdentifier(node) && node.text === name) {
        const owner = node.parent;
        const declaration = ts.isVariableDeclaration(owner) && owner.name === node;
        const method = ts.isPropertyAccessExpression(owner) && owner.expression === node && owner.name.text === "get"
          && ts.isCallExpression(owner.parent) && owner.parent.expression === owner;
        if (!declaration && !method) limitedToLookup = false;
      }
      if (limitedToLookup) ts.forEachChild(node, inspectMapUses);
    }
    inspectMapUses(tree);
    return limitedToLookup ? files : undefined;
  }
  function collectExpectedPath(expression: ts.Node): void {
    if (inspected.has(expression)) return;
    inspected.add(expression);
    if (ts.isIdentifier(expression)) {
      const imported = importedPaths.get(expression.text);
      if (imported) expectations.add(imported);
      const initializer = constants.get(expression.text);
      if (initializer) collectExpectedPath(initializer);
      for (const assigned of assignedValues.get(expression.text) ?? []) collectExpectedPath(assigned);
    }
    if (ts.isCallExpression(expression)) {
      const callee = expression.expression;
      const name = ts.isIdentifier(callee) ? callee.text : ts.isPropertyAccessExpression(callee) ? callee.name.text : "";
      if (ts.isIdentifier(callee)) {
        for (const body of functionBodies.get(name) ?? []) collectExpectedPath(body);
      }
      const operands = fileReadOperands(expression);
      if (operands !== undefined) {
        const first = operands[0];
        const files = first && !ts.isSpreadElement(first) ? possibleReadPaths(first) : undefined;
        if (files) for (const file of files) expectations.add(file);
        else unresolvedExpectation = true;
      } else {
        for (const argument of expression.arguments) {
          const referenced = evaluate(argument);
          if (referenced) expectations.add(referenced);
        }
      }
    }
    ts.forEachChild(expression, collectExpectedPath);
  }
  function fixedComparisonValue(node: ts.Expression): boolean {
    if (evaluate(node) !== undefined || ts.isNumericLiteral(node) || ts.isBigIntLiteral(node)
      || [ts.SyntaxKind.TrueKeyword, ts.SyntaxKind.FalseKeyword, ts.SyntaxKind.NullKeyword].includes(node.kind)) return true;
    if (ts.isParenthesizedExpression(node) || ts.isAsExpression(node) || ts.isSatisfiesExpression(node)) return fixedComparisonValue(node.expression);
    if (ts.isArrayLiteralExpression(node)) return node.elements.every(fixedComparisonValue);
    if (ts.isObjectLiteralExpression(node)) return node.properties.every(property =>
      ts.isPropertyAssignment(property) && !ts.isComputedPropertyName(property.name) && fixedComparisonValue(property.initializer));
    return false;
  }
  const actualReadCalls = new Set<ts.CallExpression>();
  const foundReadPaths = new Map<ts.CallExpression, string[]>();
  function comparisonInputs(left?: ts.Expression, right?: ts.Expression): ts.Expression[] {
    if (!left || !right) return [];
    if (fixedComparisonValue(right)) {
      let actual = left;
      while (ts.isParenthesizedExpression(actual) || ts.isAwaitExpression(actual) || ts.isAsExpression(actual)) actual = actual.expression;
      if (ts.isCallExpression(actual) && fileReadOperands(actual) !== undefined) actualReadCalls.add(actual);
      return [];
    }
    // 동적으로 계산하는 기대값을 보호한다. 두 값 모두 계산하면 실제값 쪽 파일도 보호한다.
    return fixedComparisonValue(left) ? [right] : [left, right];
  }
  function expectedInPredicate(node: ts.Expression): ts.Expression[] {
    if (ts.isParenthesizedExpression(node)) return expectedInPredicate(node.expression);
    if (ts.isPrefixUnaryExpression(node) && node.operator === ts.SyntaxKind.ExclamationToken) return expectedInPredicate(node.operand);
    if (ts.isCallExpression(node)) {
      const call = node.expression;
      if (ts.isIdentifier(call) && deepEqualityComparators.has(call.text)) return comparisonInputs(node.arguments[0], node.arguments[1]);
      if (ts.isPropertyAccessExpression(call) || ts.isElementAccessExpression(call)) {
        const member = ts.isPropertyAccessExpression(call) ? call.name.text : evaluate(call.argumentExpression);
        if (member === "isDeepStrictEqual") return comparisonInputs(node.arguments[0], node.arguments[1]);
        if (member && /^(?:includes|startsWith|endsWith|has|indexOf|lastIndexOf|match|matchAll|search)$/.test(member)) {
          return comparisonInputs(call.expression, node.arguments[0]);
        }
        if (member === "test") return comparisonInputs(node.arguments[0], call.expression);
      }
      // 비교 의미를 모르는 호출에서는 어떤 입력이 기대값인지 확정할 수 없다.
      return fileReadOperands(node) === undefined ? [...node.arguments] : [];
    }
    if (!ts.isBinaryExpression(node)) return [];
    const operator = node.operatorToken.kind;
    if (operator === ts.SyntaxKind.AmpersandAmpersandToken || operator === ts.SyntaxKind.BarBarToken) {
      return [...expectedInPredicate(node.left), ...expectedInPredicate(node.right)];
    }
    if ([ts.SyntaxKind.EqualsEqualsToken, ts.SyntaxKind.EqualsEqualsEqualsToken, ts.SyntaxKind.ExclamationEqualsToken,
      ts.SyntaxKind.ExclamationEqualsEqualsToken, ts.SyntaxKind.LessThanToken, ts.SyntaxKind.LessThanEqualsToken,
      ts.SyntaxKind.GreaterThanToken, ts.SyntaxKind.GreaterThanEqualsToken].includes(operator)) {
      return [...comparisonInputs(node.left, node.right), ...expectedInPredicate(node.left), ...expectedInPredicate(node.right)];
    }
    return [];
  }
  function assertionOperation(callee: ts.Expression, seen = new Set<string>()): { name: string; bound: readonly ts.Expression[] } | undefined {
    if (ts.isParenthesizedExpression(callee)) return assertionOperation(callee.expression, seen);
    if (ts.isCallExpression(callee)) {
      const method = callee.expression;
      if ((ts.isPropertyAccessExpression(method) && method.name.text === "bind")
        || (ts.isElementAccessExpression(method) && evaluate(method.argumentExpression) === "bind")) {
        const target = assertionOperation(method.expression, seen);
        return target ? { name: target.name, bound: [...target.bound, ...callee.arguments.slice(1)] } : undefined;
      }
    }
    if (ts.isPropertyAccessExpression(callee) && assertionNamespace(callee.expression)) return { name: callee.name.text, bound: [] };
    if (ts.isElementAccessExpression(callee) && assertionNamespace(callee.expression)) {
      const name = evaluate(callee.argumentExpression);
      return name ? { name, bound: [] } : undefined;
    }
    if (assertionNamespace(callee)) return { name: "ok", bound: [] };
    if (!ts.isIdentifier(callee) || seen.has(callee.text)) return undefined;
    const known = assertAliases.get(callee.text);
    if (known) return { name: known, bound: [] };
    const initializer = constants.get(callee.text);
    if (!initializer) return undefined;
    seen.add(callee.text);
    return assertionOperation(initializer, seen);
  }
  function expectedArguments(node: ts.CallExpression): readonly ts.Expression[] {
    let callee = node.expression;
    let operands: readonly ts.Expression[] = node.arguments;
    if (ts.isPropertyAccessExpression(callee) || ts.isElementAccessExpression(callee)) {
      const method = ts.isPropertyAccessExpression(callee) ? callee.name.text : evaluate(callee.argumentExpression);
      if ((method === "call" || method === "apply") && assertionOperation(callee.expression)) {
        callee = callee.expression;
        operands = node.arguments.slice(1);
        if (method === "apply") {
          const [supplied] = operands;
          const list = supplied && ts.isIdentifier(supplied) ? constants.get(supplied.text) ?? supplied : supplied;
          if (!list || !ts.isArrayLiteralExpression(list)) {
            unresolvedExpectation = true;
            return operands;
          }
          operands = list.elements;
        }
      }
    }
    const target = assertionOperation(callee);
    const operation = target?.name;
    const args = target ? [...target.bound, ...operands] : operands;
    if (target && args.some(ts.isSpreadElement)) return args;
    if (operation === "ok" && args[0]) return expectedInPredicate(args[0]);
    if ((operation === "match" || operation === "doesNotMatch") && args[1]) return [args[1]];
    if (operation && /^(?:strictEqual|deepStrictEqual|deepEqual|equal|notEqual|notStrictEqual|notDeepEqual|notDeepStrictEqual)$/.test(operation)) {
      return comparisonInputs(args[0], args[1]);
    }
    while (ts.isPropertyAccessExpression(callee)) callee = callee.expression;
    if (ts.isCallExpression(callee) && ts.isIdentifier(callee.expression) && callee.expression.text === "expect") {
      return callee.arguments[0] ? [...expectedInPredicate(callee.arguments[0]), ...node.arguments] : node.arguments;
    }
    return [];
  }
  const runtimeObjects = new Set(["Bun", "Deno", "process", "module", "globalThis"]);
  const runtimeMetadata = new Set([
    "argv", "argv0", "env", "execPath", "cwd", "platform", "arch", "versions", "version",
    "stdout", "stderr", "stdin", "pid", "ppid", "exit", "exitCode", "uptime", "hrtime",
  ]);
  const runtimeLoaders = new Set(["require", "getBuiltinModule", "createRequire", "binding", "_linkedBinding", "eval", "Function"]);
  function memberName(node: ts.PropertyAccessExpression | ts.ElementAccessExpression): string | undefined {
    return ts.isPropertyAccessExpression(node) ? node.name.text : evaluate(node.argumentExpression);
  }
  const isModuleLoader = (name: string | undefined): boolean => /^(?:node:)?(?:module|child_process|vm|worker_threads)$/.test(name ?? "");
  function isLoaderValue(node: ts.Expression): boolean {
    if (ts.isIdentifier(node)) return runtimeLoaders.has(node.text) || isModuleLoader(importedPaths.get(node.text));
    return (ts.isPropertyAccessExpression(node) || ts.isElementAccessExpression(node)) && runtimeLoaders.has(memberName(node) ?? "");
  }
  function fileCapability(node: ts.Expression, seen = new Set<string>()): boolean {
    if (ts.isIdentifier(node)) {
      const name = node.text;
      if (runtimeObjects.has(name) || isLoaderValue(node) || targetsFileSystem(node)) return true;
      if (seen.has(name)) return false;
      const next = new Set(seen).add(name);
      const initializer = constants.get(name);
      return Boolean(initializer && fileCapability(initializer, next))
        || (assignedValues.get(name) ?? []).some(value => fileCapability(value, next));
    }
    if (ts.isParenthesizedExpression(node) || ts.isAwaitExpression(node) || ts.isAsExpression(node) || ts.isNonNullExpression(node)) {
      return fileCapability(node.expression, seen);
    }
    if (ts.isPropertyAccessExpression(node) || ts.isElementAccessExpression(node)) {
      const name = memberName(node);
      if (name && runtimeLoaders.has(name) && ts.isIdentifier(node.expression) && runtimeObjects.has(node.expression.text)) return true;
      if (name && runtimeMetadata.has(name)) return false;
      return fileCapability(node.expression, seen);
    }
    return ts.isCallExpression(node) && (targetsFileSystem(node)
      || (node.expression.kind === ts.SyntaxKind.ImportKeyword || ts.isIdentifier(node.expression) && node.expression.text === "require")
        && !!node.arguments[0] && isModuleLoader(evaluate(node.arguments[0]))
      || fileReaderBinding(node) !== undefined && node.arguments.some(argument => fileCapability(argument, seen))
      || ts.isPropertyAccessExpression(node.expression) && runtimeLoaders.has(node.expression.name.text));
  }
  function referenceIdentifier(node: ts.Identifier): boolean {
    const parent = node.parent;
    if (ts.isPropertyAccessExpression(parent)) return parent.expression === node;
    if (ts.isBindingElement(parent) || ts.isImportSpecifier(parent)) return false;
    return !((ts.isVariableDeclaration(parent) || ts.isParameter(parent) || ts.isImportClause(parent)
      || ts.isNamespaceImport(parent) || ts.isPropertyAssignment(parent)
      || ts.isFunctionDeclaration(parent) || ts.isFunctionExpression(parent)) && parent.name === node);
  }
  function writesCaseOutput(call: ts.CallExpression): boolean {
    const { expression, arguments: [destination] } = call;
    return Boolean(argv?.includes("{case}") && destination && (ts.isPropertyAccessExpression(expression) || ts.isElementAccessExpression(expression))
      && ["writeFile", "writeFileSync"].includes(memberName(expression) ?? "") && evaluate(destination) === "{case}");
  }
  function executesApprovedProduct(call: ts.CallExpression): boolean {
    const [program, args] = call.arguments;
    if (!ts.isIdentifier(call.expression) || !productExecutors.has(call.expression.text) || call.arguments.length !== 2
      || !program || !args || !ts.isPropertyAccessExpression(program) || program.name.text !== "execPath"
      || !ts.isIdentifier(program.expression) || program.expression.text !== "process") return false;
    const values = argvValues(args);
    let products: readonly string[] | undefined;
    let output: string | undefined;
    if (values?.length === 2) {
      products = [values[0]];
      output = values[1];
    } else if (ts.isArrayLiteralExpression(args) && args.elements.length === 2) {
      products = possibleReadPaths(args.elements[0]);
      output = evaluate(args.elements[1]);
    }
    return output === "{case}" && Boolean(products?.length
      && products.every(product => subjects.includes(evaluationArgumentValue(product).replace(/^\.\//, ""))));
  }
  function trackedCapabilityUse(node: ts.Expression): boolean {
    const parent = node.parent;
    if (ts.isParenthesizedExpression(parent) || ts.isAwaitExpression(parent) || ts.isAsExpression(parent) || ts.isNonNullExpression(parent)) return true;
    if (ts.isVariableDeclaration(parent) && parent.initializer === node) {
      if (ts.isIdentifier(parent.name)) {
        // 로더를 별칭으로 넘기면 기존 모듈 경로 해석을 적용할 수 없다.
        return !isLoaderValue(node) || ts.isIdentifier(node) && isModuleLoader(importedPaths.get(node.text));
      }
      return ts.isObjectBindingPattern(parent.name) && parent.name.elements.every(element => {
        const key = element.propertyName ?? element.name;
        return !element.dotDotDotToken && !element.initializer && ts.isIdentifier(element.name)
          && (ts.isIdentifier(key) || ts.isStringLiteralLike(key)) && (fileReadNames.has(key.text)
            || key.text === "execFileSync" && productExecutors.has(element.name.text));
      });
    }
    if (ts.isBinaryExpression(parent) && parent.operatorToken.kind === ts.SyntaxKind.EqualsToken) {
      return parent.left === node && ts.isIdentifier(node)
        || parent.right === node && ts.isIdentifier(parent.left) && !isLoaderValue(node);
    }
    if ((ts.isPropertyAccessExpression(parent) || ts.isElementAccessExpression(parent)) && parent.expression === node) {
      const name = memberName(parent);
      if (name === undefined) return false;
      if (runtimeMetadata.has(name) || fileReadNames.has(name) || name === "promises" || name === "default") return true;
      if (ts.isCallExpression(parent.parent) && parent.parent.expression === parent && writesCaseOutput(parent.parent)) return true;
      return ["bind", "call", "apply"].includes(name) && fileReaderBinding(node) !== undefined;
    }
    if (ts.isCallExpression(parent)) {
      if (parent.expression === node) return fileReadOperands(parent) !== undefined || writesCaseOutput(parent) || executesApprovedProduct(parent);
      const callee = parent.expression;
      if (ts.isPropertyAccessExpression(callee) && ts.isIdentifier(callee.expression) && callee.expression.text === "Reflect"
        && parent.arguments[0] === node) {
        if (callee.name.text === "get") {
          const key = parent.arguments[1];
          return !!key && evaluate(key) !== undefined && fileReaderBinding(parent) !== undefined;
        }
        if (callee.name.text === "apply") return fileReadOperands(parent) !== undefined;
      }
    }
    return false;
  }
  let escapedCapability = false;
  function collectPaths(node: ts.Node): void {
    if (checkCapabilityEscape && !escapedCapability && ts.isExpression(node) && (!ts.isIdentifier(node) || referenceIdentifier(node))
      && fileCapability(node) && !trackedCapabilityUse(node)) escapedCapability = true;
    const value = evaluate(node);
    if (value) paths.add(value);
    const predicate = ts.isIfStatement(node) ? node.expression : ts.isConditionalExpression(node) ? node.condition : null;
    if (predicate) for (const expected of expectedInPredicate(predicate)) collectExpectedPath(expected);
    if (ts.isCallExpression(node)) {
      const operands = fileReadOperands(node);
      if (operands !== undefined) {
        const first = operands[0];
        const files = first && !ts.isSpreadElement(first) ? possibleReadPaths(first) : undefined;
        if (files) {
          foundReadPaths.set(node, files);
          for (const file of files) paths.add(file);
        } else unresolvedRead = true;
      }
      for (const expected of expectedArguments(node)) collectExpectedPath(expected);
    }
    ts.forEachChild(node, collectPaths);
  }
  collectPaths(tree);
  if (inheritedExpectation) collectExpectedPath(tree);
  const actualInputs = new Set<string>();
  const unprovenInputs = new Set<string>();
  for (const [call, files] of foundReadPaths) {
    const inputs = actualReadCalls.has(call) ? actualInputs : unprovenInputs;
    for (const file of files) inputs.add(file);
  }
  for (const file of unprovenInputs) actualInputs.delete(file);
  return { paths, expectations, actualInputs, unresolvedExpectation, unresolvedRead, opaque: unresolvedRead || escapedCapability };
}

function inlineVerifierSource(check: EvaluationPlan["checks"][number], toolsPath: string) {
  const command = evaluationCommand(check, toolsPath);
  if (!command) return null;
  const runner = path.basename(command.command);
  const python = /^(?:python|python3)(?:\.\d+)?$/.test(runner);
  if (!python && runner !== "node" && runner !== "bun") return null;
  for (const [index, arg] of command.args.entries()) {
    if (arg === "--" || !arg.startsWith("-")) break;
    const flag = arg.split("=", 1)[0];
    const inline = python ? flag === "-c" : ["-e", "--eval", "-p", "--print"].includes(flag);
    if (!inline) continue;
    const source = arg.includes("=") ? arg.slice(flag.length + 1) : command.args[index + 1];
    if (source !== undefined) {
      const args = command.args.slice(index + (arg.includes("=") ? 1 : 2));
      if (args[0] === "--") args.shift();
      return { filename: python ? "inline.py" : "inline.ts", source, argv: [command.command, ...args] };
    }
  }
  return null;
}

async function verifierFileDependencies(root: string, plan: EvaluationPlan, entries: readonly Entry[], approvedProducts: readonly string[]) {
  const fixedReferences = verifierReferences(plan, entries);
  const caseProducts = new Set(plan.checks.filter(check => check.args.includes("{case}"))
    .flatMap(check => (check.subjectPaths ?? []).filter(subject => approvedProducts.includes(subject))));
  const original = new Map(entries.map(entry => [entry.path, entry]));
  const protectedFiles = new Set(fixedReferences);
  const pending = entries.filter(entry => entry.kind === "file" && evaluationSourceFile(entry.path) &&
    (isTestSource(entry.path) || fixedReferences.some(file => entry.path === file || entry.path.startsWith(file + "/"))));
  const visited = new Set<string>();
  const expectationFiles = new Set<string>();
  const visitedExpectations = new Set<string>();
  let unresolvedRead = false;
  interface CaseDriver {
    argv: readonly string[];
    subjects: readonly string[];
  }
  const drivers = new Map<string, CaseDriver[]>();
  function protectReferences(filename: string, source: string, inheritedExpectation = false, driver?: CaseDriver): void {
    const parsed = staticVerifierPaths(filename, source, inheritedExpectation, driver?.argv, true, driver?.subjects);
    const { paths, expectations, actualInputs, unresolvedExpectation } = parsed;
    unresolvedRead ||= parsed.unresolvedRead || parsed.opaque;
    // 관찰기나 회귀 검사에서 어떤 파일을 읽는지 확정할 수 없으면 선언한 제품 파일도 예외로 두지 않는다.
    if (unresolvedExpectation || parsed.opaque && caseProducts.size > 0) protectedFiles.add(".");
    for (const value of paths) {
      if (path.posix.isAbsolute(value)) continue;
      const expectation = inheritedExpectation || expectations.has(value);
      const locations = [path.posix.normalize(value), path.posix.join(path.posix.dirname(filename), value)];
      for (const location of locations) {
        if (!validPlanPath(location)) continue;
        const candidates = path.posix.extname(location) ? [location] :
          [location, ...[".ts", ".tsx", ".js", ".mjs", ".cjs", "/index.ts", "/index.js"].map(extension => location + extension)];
        for (const relative of candidates) {
          const referred = original.get(relative);
          if (!referred || protectedFiles.has(relative) && (!expectation || expectationFiles.has(relative))) continue;
          const target = referred.kind === "link" ? snapshotReference(relative, entries) : { path: relative, links: [] };
          for (const link of target.links) protectedFiles.add(link);
          // 사례에 선언한 입력 권한은 해당 관찰기에만 적용한다. 별도 회귀 검사의 실제값은 고정 비교에서 입증한다.
          const actual = actualInputs.has(value) || driver?.subjects.includes(relative);
          const mutableProduct = caseProducts.has(relative) || caseProducts.has(target.path);
          if (!expectation && actual && mutableProduct && !generatedWorkReport(relative) && !generatedWorkReport(target.path)) continue;
          protectedFiles.add(relative);
          protectedFiles.add(target.path);
          if (expectation) {
            expectationFiles.add(relative);
            expectationFiles.add(target.path);
          }
          const sourceFile = original.get(target.path);
          if (sourceFile?.kind === "file" && evaluationSourceFile(sourceFile.path)) pending.push(sourceFile);
        }
      }
    }
  }
  const toolsPath = evaluationSearchPath(plan.environment?.toolsDirectory);
  for (const check of plan.checks) {
    const subjects = check.args.includes("{case}") ? check.subjectPaths ?? [] : [];
    const inline = inlineVerifierSource(check, toolsPath);
    if (inline) {
      protectReferences(inline.filename, inline.source, false, { argv: inline.argv, subjects });
      continue;
    }
    const invocation = evaluationCommand(check, toolsPath);
    if (!invocation) continue;
    const runtime = path.basename(invocation.command);
    const python = /^(?:python|python3)(?:\.\d+)?$/.test(runtime);
    const interpreter = python || runtime === "node" || runtime === "bun";
    const driver = interpreter ? invocation.args[0] : invocation.command;
    if (!driver || !validPlanPath(path.posix.normalize(driver))) continue;
    const relative = path.posix.normalize(driver);
    const target = snapshotReference(relative, entries).path;
    const contexts = drivers.get(target) ?? [];
    contexts.push({ subjects, argv: python ? invocation.args : [invocation.command, ...invocation.args] });
    drivers.set(target, contexts);
  }
  for (const entry of pending) {
    const inheritedExpectation = expectationFiles.has(entry.path);
    if (entry.kind !== "file" || visited.has(entry.path) && (!inheritedExpectation || visitedExpectations.has(entry.path))) continue;
    visited.add(entry.path);
    if (inheritedExpectation) visitedExpectations.add(entry.path);
    const file = path.join(root, entry.path);
    if (await fs.realpath(file) !== file) throw new Error("고정할 검사 파일에 심볼릭 링크가 있습니다.");
    const handle = await fs.open(file, constants.O_RDONLY | constants.O_NOFOLLOW);
    let bytes: Buffer;
    try {
      const stat = await handle.stat();
      if (!stat.isFile() || stat.size > 1024 * 1024) throw new Error("고정할 검사 소스의 참조를 확인할 수 없습니다.");
      bytes = await handle.readFile();
    } finally { await handle.close(); }
    if (createHash("sha256").update(bytes).digest("hex") !== entry.digest) throw new Error("고정한 검사 소스 내용이 달라졌습니다.");
    const source = bytes.toString("utf8");
    const contexts = drivers.get(entry.path);
    if (inheritedExpectation || isTestSource(entry.path) || !contexts) protectReferences(entry.path, source, inheritedExpectation);
    if (!inheritedExpectation && contexts) for (const context of contexts) protectReferences(entry.path, source, false, context);
  }
  return { paths: [...protectedFiles], unresolvedRead };
}

/** WWW 작업의 생성 보고서만 결과 조회의 제품 지문에서 제외한다. */
export async function projectEvidenceCurrent(run: RunRecord): Promise<boolean> {
  if (!run.baseline) return false;
  const source = await captureProjectSnapshot(run.project);
  if (source.digest === run.baseline.digest) return true;
  if (run.phase !== "COMPLETED" || !run.evaluation) return false;
  const entries = run.baseline.entries;
  const excludeReports = (entry: Entry) => !generatedWorkReport(entry.path);
  if (JSON.stringify(source.entries.filter(excludeReports)) !== JSON.stringify(entries.filter(excludeReports))) return false;
  const evaluation = run.evaluation.plan;
  const subjectTargets = evaluation.checks.flatMap(check => (check.subjectPaths ?? []).map(subject => snapshotReference(subject, entries).path));
  const dependencies = await verifierFileDependencies(run.project, evaluation, entries, run.approvedProductPaths ?? []);
  const references = [...dependencies.paths, ...subjectTargets];
  const commandArguments = evaluation.checks.flatMap(check => [check.command, ...check.args, ...(check.subjectPaths ?? [])]);
  const isGeneratedReport = (entry: Entry) => entry.kind === "file"
    && generatedWorkReport(entry.path)
    && !dependencies.unresolvedRead
    && !protectedEvaluationPath(entry.path, references)
    && !commandArguments.some(argument => argument.includes(entry.path));
  return JSON.stringify(source.entries.filter(entry => !isGeneratedReport(entry)))
    === JSON.stringify(entries.filter(entry => !isGeneratedReport(entry)));
}

async function reviewFailure403(directory: string, result: unknown): Promise<string | null> {
  try {
    if (!object(result) || typeof result.receiptPath !== "string") return null;
    const workspace = await fs.realpath(path.join(directory, "workspace"));
    const receipt = await fs.realpath(path.resolve(workspace, result.receiptPath));
    if (!inside(workspace, receipt)) return null;
    const stat = await fs.stat(receipt);
    if (!stat.isFile() || stat.size > 2 * 1024 * 1024) return null;
    const value: unknown = JSON.parse(await fs.readFile(receipt, "utf8"));
    if (!object(value) || typeof value.stdout !== "string") return null;
    if (result.provider === "openai" && object(value.appServer) && Array.isArray(value.appServer.frames)) {
      for (const frame of value.appServer.frames) {
        if (!object(frame) || frame.direction !== "response" || typeof frame.raw !== "string") continue;
        const message: unknown = JSON.parse(frame.raw);
        if (object(message) && object(message.error) && message.error.code === 403) return frame.raw;
      }
      return null;
    }
    const body: unknown = JSON.parse(value.stdout);
    return object(body) && body.type === "result" && body.is_error === true && body.api_error_status === 403 ? value.stdout : null;
  } catch { return null; }
}

/** 필수 검토는 공유 core에 위임하고 403·중단은 재호출하지 않는다. */
export async function runRequiredReview(store: string, id: string, options: { runner?: ReviewRunner; access?: AnthropicAccess; providerDirectory?: string } = {}): Promise<RunRecord> {
  if ((options.access || options.providerDirectory) && !options.runner) throw new Error("시험 주입은 실제 검토 실행에 사용할 수 없습니다.");
  const root = await fs.realpath(store);
  await assertProtectedStore(root);
  return withRunLease(root, id, "required-review", async host => {
    let current = await readRun(root, id);
    const file = await recordFile(root, id);
    const runDirectory = path.dirname(file);
    const candidate = path.join(runDirectory, "candidate");
    let gate = current.review;
    if (!gate || gate.status === "PASSED") return current;
    const policy = await loadHarnessReviewPolicy();
    const provider = policy.policy.primary.provider;
    const getAccess = () => options.access ? Promise.resolve(options.access) : readReviewAccess(provider);
    let changedAccess: AnthropicAccess | null = null;
    if (gate.status === "BLOCKED") {
      const was403 = gate.blockedCode === "AUTH_403" || gate.blockedCode === undefined && gate.reason?.includes("403");
      if (!was403 || !gate.accessFingerprint) return current;
      changedAccess = await getAccess();
      const providerChanged = provider !== (gate.provider ?? "anthropic");
      if (!changedAccess || (!providerChanged && changedAccess.fingerprint === gate.accessFingerprint) || gate.attempts >= 3
        || current.nativeCalls + gate.attempts >= current.nativeLimit || Date.now() >= current.deadline) return current;
      if (!current.evaluation || await evaluationEnvironment(current.project, current.evaluation.plan, current.evaluation.environmentVersion ?? 1) !== current.evaluation.environmentDigest) return current;
      const previous = gate;
      gate = { ...pendingReview(), attempts: previous.attempts };
      current = { ...current, phase: "VERIFYING", review: gate, reviewHistory: [...(current.reviewHistory ?? []), previous], reason: null };
      await save(file, current);
    }
    const block = async (reason: string, result: unknown = null, blockedCode: "AUTH_403" | "OTHER" = "OTHER"): Promise<RunRecord> => {
      if (!gate) throw new Error("검토 상태가 없습니다.");
      const blocked: RunRecord = { ...current, phase: "BLOCKED", reason, review: { ...gate, status: "BLOCKED", blockedCode, reason, result } };
      await save(file, blocked);
      return blocked;
    };
    const finish = async (result: unknown): Promise<RunRecord> => {
      if (!gate || !gate.attemptId || !gate.candidateDigest || !gate.criteriaDigest || !current.evaluation || !current.baseline) return block("검토 결과의 기준을 확인할 수 없습니다.", result);
      const ready: ReviewGate = { ...gate, status: "PASSED", result, reason: null };
      const criteria = reviewCriteriaDigest(current.request, current.acceptance, current.evaluation.digest);
      try {
        const currentDigest = (await captureDirectorySnapshot(candidate)).digest;
        const sourceSame = (await captureProjectSnapshot(current.project)).digest === current.baseline.digest;
        const environmentSame = await evaluationEnvironment(current.project, current.evaluation.plan, current.evaluation.environmentVersion ?? 1) === current.evaluation.environmentDigest;
        const currentAccess = await getAccess();
        const authSame = provider === (gate.provider ?? "anthropic") && currentAccess !== null && currentAccess.fingerprint === gate.accessFingerprint;
        if (sourceSame && environmentSame && authSame && await reviewEvidenceCurrent(runDirectory, ready, currentDigest, criteria)) {
          const passed: RunRecord = { ...current, phase: "VERIFYING", review: ready, reason: null };
          await save(file, passed);
          return passed;
        }
      } catch { /* 실패 원문을 먼저 회수하고 대상 변경을 차단 사유로 기록한다. */ }
      const raw403 = await reviewFailure403(path.join(runDirectory, gate.attemptId), result);
      if (raw403 && gate.accessFingerprint) {
        try {
          await rememberReview403(gate.provider ?? "anthropic", raw403, { fingerprint: gate.accessFingerprint, expiresAt: null }, options.providerDirectory);
        }
        catch { return block("검토 권한 오류 403을 관찰했으나 반복 방지 기록을 저장하지 못했습니다.", result); }
        return block("필수 독립 검토가 권한 오류 403으로 차단됐습니다. 인증 상태가 바뀌기 전에는 재요청하지 않습니다.", result, "AUTH_403");
      }
      return block("필수 독립 검토가 통과하지 않았거나 대상·정책이 변경됐습니다.", result);
    };
    if (gate.status === "RUNNING") {
      if (!gate.attemptId) return block("중단된 검토의 실행 ID가 없습니다.");
      try {
        const result: unknown = JSON.parse(await fs.readFile(path.join(runDirectory, gate.attemptId, "result.json"), "utf8"));
        return await finish(result);
      } catch { return block("중단된 검토 결과가 불명확하여 재호출하지 않습니다."); }
    }
    if (current.phase !== "VERIFYING" || !current.baseline || !current.evaluation || current.native?.status !== "passed" || !current.native.answer) return current;
    const evaluation = current.evaluation;
    if (!host) throw new Error("검토 실행 잠금이 필요합니다.");
    if (current.nativeCalls + gate.attempts >= current.nativeLimit || Date.now() >= current.deadline) return block("검토 전 호출 또는 시간 예산이 소진됐습니다. 새 예산과 안전한 재개 방법을 별도로 확정하기 전에는 재실행하지 않습니다.");
    const access = changedAccess ?? await getAccess();
    if (!access) return block("필수 검토의 현재 인증 상태를 확인할 수 없습니다.");
    try {
      if (await reviewAccessBlocked(provider, access, options.providerDirectory)) {
        gate = { ...gate, provider, accessFingerprint: access.fingerprint };
        return block("기존 검토 권한 오류 403이 현재 인증 상태에서 해소되지 않았습니다. 독립 검사는 계속 진행합니다.", null, "AUTH_403");
      }
    } catch { return block("검토 권한 차단 기록을 확인할 수 없습니다."); }
    if (!await nativeEvidenceCurrent(runDirectory, current)) return block("Native 원문을 확인할 수 없어 독립 검토를 시작하지 않습니다.");
    if ((await captureProjectSnapshot(current.project)).digest !== current.baseline.digest
      || await evaluationEnvironment(current.project, current.evaluation.plan, current.evaluation.environmentVersion ?? 1) !== current.evaluation.environmentDigest) return block("검토 전 원본 또는 평가 환경이 변경됐습니다.");
    const attemptId = `review-${randomUUID()}`;
    const directory = path.join(runDirectory, attemptId);
    await fs.mkdir(directory, { mode: 0o700 });
    let prepared;
    try {
      if (!current.baseline.fullDigest) throw new Error("전체 기준 사본의 지문이 없습니다.");
      prepared = await prepareReview({ candidate, baselineDirectory: path.join(runDirectory, "baseline"), baselineDigest: current.baseline.fullDigest, directory, request: current.request,
      acceptance: current.acceptance, evaluation, nativeAnswer: current.native.answer, deadline: current.deadline,
      validateCandidate: entries => {
        const scopeError = evaluationSubjectError(evaluation.plan, current.approvedProductPaths, entries);
        if (scopeError) throw new Error(scopeError);
      } }); }
    catch (error) { return block(`검토 대상 준비 실패: ${error instanceof Error ? error.message : String(error)}`); }
    if (prepared.policyHash !== policy.hash) return block("검토 대상 준비 중 정책이 변경됐습니다.");
    gate = { ...gate, ...prepared, provider, status: "RUNNING", attempts: gate.attempts + 1, attemptId, accessFingerprint: access.fingerprint, result: null, reason: null };
    current = { ...current, review: gate, reason: null };
    await save(file, current);
    let result: unknown;
    if (options.runner) {
      try {
        result = await performReview(directory, options.runner);
        await fs.writeFile(path.join(directory, "result.json"), `${JSON.stringify(result)}\n`, { flag: "wx", mode: 0o600 });
      } catch (error) { return block(`검토 실행 실패: ${error instanceof Error ? error.message : String(error)}`); }
    } else {
      const spool = createOutputSpool(directory);
      if (spool.error) { spool.close(); return block(spool.error); }
      try {
        await host.beforeSpawn();
        let child;
        try { child = spawn(process.execPath, [fileURLToPath(new URL("./review-process.ts", import.meta.url)), path.join(directory, "config.json")], { cwd: path.join(directory, "workspace"), shell: false, detached: true, stdio: ["ignore", "pipe", "pipe"] }); }
        catch (error) { await host.finished(); throw error; }
        let spawnError: string | null = null;
        child.on("error", error => { spawnError = error.message; });
        child.stdout.on("data", (chunk: Buffer) => spool.write("stdout", Buffer.from(chunk)));
        child.stderr.on("data", (chunk: Buffer) => spool.write("stderr", Buffer.from(chunk)));
        const completed = new Promise<{ code: number | null; signal: NodeJS.Signals | null }>(resolve => child.once("close", (code, signal) => resolve({ code, signal })));
        const timer = setTimeout(() => { if (child.pid !== undefined) { try { process.kill(-child.pid, "SIGKILL"); } catch { child.kill("SIGKILL"); } } }, Math.min(2_147_483_647, Math.max(1, current.deadline - Date.now())));
        let outcome;
        try { if (child.pid !== undefined) await host.register(child.pid); outcome = await completed; }
        finally {
          clearTimeout(timer);
          if (child.pid !== undefined && child.exitCode === null && child.signalCode === null) {
            try { process.kill(-child.pid, "SIGKILL"); } catch { child.kill("SIGKILL"); }
          }
          await completed;
          await host.finished();
        }
        if (spawnError || spool.error || outcome.code !== 0 || outcome.signal) return block(`필수 검토 프로세스가 성공 종료되지 않았습니다: ${spawnError ?? spool.error ?? outcome.signal ?? outcome.code}`);
        result = JSON.parse(await fs.readFile(path.join(directory, "result.json"), "utf8"));
      } catch (error) { return block(`검토 실행 실패: ${error instanceof Error ? error.message : String(error)}`); }
      finally { spool.close(); }
    }
    return finish(result);
  });
}

/** 동결된 후보를 복사해 검사하며 완료한 동일 검사는 다시 실행하지 않는다. */
export async function evaluateRun(store: string, id: string): Promise<RunRecord> {
  const root = await fs.realpath(store);
  await assertProtectedStore(root);
  if (process.platform !== "darwin") throw new Error("현재 검증 sandbox는 macOS에서만 실측했습니다.");
  return withRunLease(root, id, "evaluation-execution", async host => {
    let current = await readRun(root, id);
    if (current.phase === "COMPLETED") return current;
    const independentFailure = current.phase === "BLOCKED" && (current.native?.status === "failed" || current.review?.status === "BLOCKED");
    if (current.phase !== "VERIFYING" && !independentFailure) return current;
    if (!host || !current.baseline || !current.evaluation?.environmentDigest) throw new Error("고정된 기준·환경과 실행 잠금이 필요합니다.");
    await assertProtectedStore(current.project);
    const baseline = current.baseline;
    const evaluation = current.evaluation;
    const file = await recordFile(root, id);
    const directory = path.dirname(file);
    const nativeProofReason = "Native 원문이 없거나 저장된 결과와 다릅니다.";
    if (current.native?.status === "passed" && current.native.answer !== null && !await nativeEvidenceCurrent(directory, current)) {
      const blocked: RunRecord = { ...current, phase: "BLOCKED", reason: nativeProofReason };
      await save(file, blocked);
      return blocked;
    }
    const candidate = path.join(directory, "candidate");
    const snapshot = await captureDirectorySnapshot(candidate);
    const scopeError = evaluationSubjectError(evaluation.plan, current.approvedProductPaths, snapshot.entries);
    if (scopeError) {
      const blocked: RunRecord = { ...current, phase: "BLOCKED", reason: scopeError };
      await save(file, blocked);
      return blocked;
    }
    if (baseline.dependency && (await captureDirectorySnapshot(path.join(candidate, "node_modules"))).digest !== baseline.dependency.digest) throw new Error("후보의 평가 의존성이 동결 이후 변경됐습니다.");
    const environment = await evaluationEnvironment(current.project, evaluation.plan, evaluation.environmentVersion ?? 1);
    if (environment !== evaluation.environmentDigest) throw new Error("평가 환경이 고정 이후 변경됐습니다.");
    const actual = new Map(snapshot.entries.map(entry => [entry.path, entry]));
    const originalPaths = new Set([...baseline.entries.map(entry => entry.path),
      ...(baseline.dependency?.entries.map(entry => `node_modules/${entry.path}`) ?? [])]);
    const baselinePath = path.join(directory, "baseline");
    const { paths: references, unresolvedRead } = await verifierFileDependencies(baselinePath, evaluation.plan, baseline.entries, current.approvedProductPaths ?? []);
    const protectedPath = (relative: string) => protectedEvaluationPath(relative, references) || unresolvedRead && generatedWorkReport(relative);
    const protectWholeCandidate = references.includes(".");
    const altered = protectWholeCandidate ? snapshot.digest !== baseline.fullDigest : baseline.entries.filter(entry => protectedPath(entry.path))
      .some(entry => JSON.stringify(actual.get(entry.path)) !== JSON.stringify(entry))
      || snapshot.entries.some(entry => !originalPaths.has(entry.path) && (implicitEvaluationSetting(entry.path)
        || unresolvedRead && generatedWorkReport(entry.path) || /(?:^|\/)node_modules(?:\/|$)/.test(entry.path) || references.some(verifier =>
          entry.path === verifier || entry.path.startsWith(`${verifier}/`))));
    if (altered) {
      const reason = protectWholeCandidate
        ? "고정된 기존 검사·기대값의 경로를 확정할 수 없어 변경한 후보를 검사하지 않았습니다. 기대값 파일을 정적인 경로로 고정하세요."
        : "고정된 기존 검사·기대값 또는 검사 설정이 변경됐습니다.";
      const blocked: RunRecord = { ...current, phase: "BLOCKED", reason };
      await save(file, blocked);
      return blocked;
    }
    const previous = current.verifications ?? [];
    let verification = previous.at(-1);
    if (verification?.active) {
      const uncertain = { ...verification, reason: "중단된 검사의 종료 결과가 불명확해 재실행을 보류합니다." };
      const blocked: RunRecord = { ...current, phase: "BLOCKED", reason: uncertain.reason, verifications: [...previous.slice(0, -1), uncertain] };
      await save(file, blocked);
      return blocked;
    }
    if (!verification || verification.candidateDigest !== snapshot.digest || verification.evaluationDigest !== evaluation.digest || verification.environmentDigest !== environment) {
      verification = { candidateDigest: snapshot.digest, evaluationDigest: evaluation.digest, environmentDigest: environment,
        active: null, observations: [], verdict: "PENDING", reason: null };
      current = { ...current, verifications: [...previous, verification] };
      await save(file, current);
    }
    const writeRun = (current.writeScope ?? (current.mode === "VERIFY" ? "read-only" : "isolated-copy")) === "isolated-copy";
    const noProductChange = writeRun && (current.native?.candidateChanged !== true || !baseline.fullDigest || snapshot.digest === baseline.fullDigest);
    const compareBaseline = current.mode === "EXPLORE" || writeRun && (current.automaticEvaluation === true || !noProductChange);
    if (compareBaseline && (!baseline.fullDigest || (await captureDirectorySnapshot(baselinePath)).digest !== baseline.fullDigest)) throw new Error("평가 전 기준 사본이 변조됐습니다.");
    if (current.mode === "EXPLORE" && current.writeScope === "read-only" && snapshot.digest !== baseline.fullDigest) {
      const blocked: RunRecord = { ...current, phase: "BLOCKED", reason: "읽기 전용 탐색 후 후보가 기준 사본과 달라졌습니다." };
      await save(file, blocked);
      return blocked;
    }
    type Task = { check: EvaluationPlan["checks"][number]; testCase: EvaluationPlan["cases"][number] | undefined; target: "baseline" | "candidate" };
    const tasks = evaluation.plan.checks.flatMap<Task>(check => check.args.includes("{case}")
      ? evaluation.plan.cases.flatMap(testCase => compareBaseline
        ? [{ check, testCase, target: "baseline" }, { check, testCase, target: "candidate" }] : [{ check, testCase, target: "candidate" }])
      : [{ check, testCase: undefined, target: "candidate" }]);
    const key = (target: string, checkId: string, caseId: string | null) => JSON.stringify([target, checkId, caseId]);
    const observedKeys = verification.observations.map(item => key(item.target ?? "candidate", item.checkId, item.caseId));
    const expectedKeys = new Set(tasks.map(task => key(task.target, task.check.id, task.testCase?.id ?? null)));
    if (new Set(observedKeys).size !== observedKeys.length || observedKeys.some(item => !expectedKeys.has(item))) throw new Error("검사 결과가 중복됐거나 예정되지 않았습니다.");
    for (const task of tasks) {
      const taskKey = key(task.target, task.check.id, task.testCase?.id ?? null);
      if (verification.observations.some(item => key(item.target ?? "candidate", item.checkId, item.caseId) === taskKey)) continue;
      if (Date.now() >= current.deadline) {
        const blocked: RunRecord = { ...current, phase: "BLOCKED", reason: "검사 시간 예산이 소진됐습니다. 새 예산과 안전한 재개 방법을 별도로 확정하기 전에는 재실행하지 않습니다." };
        await save(file, blocked);
        return blocked;
      }
      verification = { ...verification, active: taskKey };
      current = { ...current, verifications: [...(current.verifications ?? []).slice(0, -1), verification] };
      await save(file, current);
      const outputDirectory = path.join(directory, `check-${randomUUID()}`);
      await fs.mkdir(outputDirectory, { mode: 0o700 });
      let observation;
      try { observation = await runEvaluationCheck({ candidate: task.target === "baseline" ? baselinePath : candidate, outputDirectory, check: task.check, testCase: task.testCase, host, deadline: current.deadline, dependencyDirectory: await dependencies(current.project) ?? undefined, environment: evaluation.plan.environment, environmentVersion: evaluation.environmentVersion ?? 1 }); }
      catch (error) {
        const uncertain = { ...verification, reason: `검사 결과가 불명확합니다: ${error instanceof Error ? error.message : String(error)}` };
        const blocked: RunRecord = { ...current, phase: "BLOCKED", reason: uncertain.reason, verifications: [...(current.verifications ?? []).slice(0, -1), uncertain] };
        await save(file, blocked);
        return blocked;
      }
      const latest = await readRun(root, id);
      if (latest.evaluation?.digest !== evaluation.digest || latest.verifications?.at(-1)?.active !== taskKey) throw new Error("검사 중 평가 기준 또는 실행 기록이 변경됐습니다.");
      if (await evaluationEnvironment(latest.project, evaluation.plan, evaluation.environmentVersion ?? 1) !== environment) {
        observation = { ...observation, passed: false, reason: "검사 중 실행 환경이 변경됐습니다." };
      }
      verification = { ...verification, active: null, observations: [...verification.observations, { ...observation, target: task.target }] };
      current = { ...latest, verifications: [...(latest.verifications ?? []).slice(0, -1), verification] };
      await save(file, current);
    }
    if (compareBaseline && (await captureDirectorySnapshot(baselinePath)).digest !== baseline.fullDigest) throw new Error("평가 중 기준 사본이 변조됐습니다.");
    const candidateResults = verification.observations.filter(item => item.target !== "baseline");
    const baselineResults = verification.observations.filter(item => item.target === "baseline");
    const checkIds = new Set(candidateResults.map(item => item.checkId));
    const caseIds = new Set(candidateResults.flatMap(item => item.caseId ? [item.caseId] : []));
    const missing = evaluation.plan.checks.some(check => !checkIds.has(check.id)) || evaluation.plan.cases.some(item => !caseIds.has(item.id));
    const baselineInvalid = baselineResults.some(item => !item.passed && item.reason !== "사례 결과가 고정된 기대값과 다릅니다.");
    const failed = candidateResults.some(item => !item.passed);
    const improved = baselineResults.some(item => !item.passed && item.reason === "사례 결과가 고정된 기대값과 다릅니다.");
    const measured = caseIds.size > 0 || verification.observations.some(item => typeof item.testCount === "number" && item.testCount > 0);
    const readOnlyExplore = current.mode === "EXPLORE" && current.writeScope === "read-only";
    const reviewAccepted = !current.review || await reviewEvidenceCurrent(directory, current.review, snapshot.digest, reviewCriteriaDigest(current.request, current.acceptance, evaluation.digest));
    const caseMismatch = (item: CheckObservation) => item.caseId !== null && item.reason === "사례 결과가 고정된 기대값과 다릅니다.";
    const unexpectedFailure = candidateResults.some(item => !item.passed && !caseMismatch(item));
    const sameCases = baselineResults.every(item => {
      const other = candidateResults.find(result => result.checkId === item.checkId && result.caseId === item.caseId);
      return other !== undefined && other.passed === item.passed && other.reason === item.reason;
    });
    const nativeVerified = await nativeEvidenceCurrent(directory, current);
    const nativeProofMissing = current.native?.status === "passed" && current.native.answer !== null && !nativeVerified;
    const readOnlyComplete = readOnlyExplore && !missing && !baselineInvalid && !unexpectedFailure && sameCases && measured && !independentFailure && reviewAccepted
      && nativeVerified && current.native?.candidateChanged === false;
    const cleanExplore = readOnlyComplete && !failed;
    const acceptable = !missing && !failed && measured && nativeVerified
      && !readOnlyExplore && !noProductChange && (!compareBaseline || improved && !baselineInvalid) && !independentFailure && reviewAccepted;
    const verdict = cleanExplore ? "CLEAN" : readOnlyComplete ? "PENDING" : failed || compareBaseline && !missing && !baselineInvalid && baselineResults.length > 0 && !improved ? "REJECTED" : acceptable ? "ACCEPTABLE" : "PENDING";
    const reason = nativeProofMissing ? nativeProofReason : cleanExplore ? "확인한 범위에서 재현되는 문제가 없습니다." : readOnlyComplete ? "읽기 전용 탐색을 마쳤으며 수정 후보는 없습니다." : failed ? "고정된 검사 또는 사례가 실패했습니다." : missing ? "예정된 검사 또는 사례 결과가 누락됐습니다."
      : !measured ? "사례 또는 실행된 테스트 수를 확인할 수 없습니다."
      : baselineInvalid ? "기준 엔진 실행이 실패해 비교할 수 없습니다."
      : compareBaseline && !improved ? "동일 입력에서 기준 대비 개선이 확인되지 않았습니다."
      : !reviewAccepted ? current.review?.reason ?? "필수 독립 검토가 완료되지 않았습니다."
      : noProductChange ? "쓰기 요청에 대응하는 후보 변경을 확인하지 못했습니다."
      : !acceptable ? "Native 결과나 개선의 완료 근거가 부족합니다." : null;
    const finalVerification: VerificationState = { ...verification, verdict, reason };
    const next: RunRecord = { ...current, phase: acceptable || readOnlyComplete ? "COMPLETED" : independentFailure || verdict === "REJECTED" || nativeProofMissing || noProductChange && !missing && measured || current.review?.status === "BLOCKED" ? "BLOCKED" : "VERIFYING",
      reason: independentFailure ? current.reason : reason, verifications: [...(current.verifications ?? []).slice(0, -1), finalVerification] };
    if (JSON.stringify(next) !== JSON.stringify(current)) await save(file, next);
    return next;
  });
}

/** 비용이 드는 준비 전에 ID와 요청을 먼저 영속화한다. */
export async function registerRun(options: RunOptions): Promise<RunRecord> {
  const store = await fs.realpath(options.store);
  const project = await fs.realpath(options.project);
  const relative = path.relative(project, store);
  if (relative === "" || (!path.isAbsolute(relative) && relative !== ".." && !relative.startsWith(`..${path.sep}`))) throw new Error("실행 기록은 원본 프로젝트 밖에 있어야 합니다.");
  const createdAt = Date.now();
  const id = `run-${randomUUID()}`;
  if (options.automaticEvaluation && options.evaluationPlan || options.automaticEnvironment && (!options.automaticEvaluation || !validAutomaticEnvironment(options.automaticEnvironment))) throw new Error("자동 발견과 평가 환경 설정이 올바르지 않습니다.");
  if (options.evaluationPlan !== undefined && !validEvaluationPlan(options.evaluationPlan)) throw new Error("중복 없는 평가 입력과 하나 이상의 검사 명령이 필요합니다.");
  const suppliedProductPaths = options.approvedProductPaths ?? [];
  if (!validProductPaths(suppliedProductPaths)) throw new Error("중복 없는 프로젝트 상대 제품 파일 경로가 필요합니다.");
  const approvedProductPaths = [...suppliedProductPaths].sort();
  const scopeError = options.evaluationPlan && evaluationSubjectError(options.evaluationPlan, approvedProductPaths);
  if (scopeError) throw new Error(scopeError);
  const pendingEvaluation = options.evaluationPlan === undefined ? undefined : {
    digest: createHash("sha256").update(JSON.stringify(options.evaluationPlan)).digest("hex"), plan: options.evaluationPlan,
  };
  const record: RunRecord = {
    version: 1, id, request: options.request, project, mode: options.mode, writeScope: options.writeScope ?? "read-only", acceptance: options.acceptance,
    phase: "PREPARING", createdAt, deadline: createdAt + (options.minutes ?? 30) * 60_000,
    nativeLimit: options.nativeLimit ?? 10, nativeCalls: 0, baseline: null, approvedProductPaths, evaluation: null, pendingEvaluation, automaticEvaluation: options.automaticEvaluation, automaticEnvironment: options.automaticEnvironment, native: null, review: options.requireReview ? pendingReview() : undefined, verifications: [], reason: null,
  };
  if (!validRun(record)) throw new Error("요청·기준·모드와 양수 예산이 필요합니다.");
  await fs.mkdir(path.join(store, id), { mode: 0o700 });
  const file = await recordFile(store, id);
  await save(file, record, true);
  return record;
}

export async function createRun(options: RunOptions): Promise<RunRecord> {
  const registered = await registerRun(options);
  return prepareRun(options.store, registered.id);
}
