/**
 * main이 승인한 프로젝트의 작업 기록만 읽는다. 사용자 폴더의 코드를 실행하지 않는다.
 * @moduleApi
 * @architecture arch.native.projects
 * @implements RESP-NATIVE-PROJECTS
 */
import { execFile } from "node:child_process";
import { constants } from "node:fs";
import { createHash } from "node:crypto";
import * as fs from "node:fs/promises";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { promisify } from "node:util";
import { dashboardApplicability, dashboardObservations } from "./dashboard-evidence";
import { commitDecision, decisionAccess, projectDecisions, type DecisionAccess } from "./work-decisions";
import { publicVerificationLog } from "./public-verification-log";
import type { WorkDecisionCommand } from "../../contracts/model/dashboard";
import { parseGitHubIssueConfig, parseGitHubIssueSnapshot } from "./dashboard-github.mts";
import { isTestSummary, type TestCaseObservation, type TestObservation } from "../../platform/model/test-observation.mts";
import type { DashboardGitHubIssues, DashboardIssue, DashboardProject, DashboardProjectSnapshot, DashboardSnapshot, DashboardWork, DashboardWorkDetail, WorkStatus, WorkVerification, WorkVerificationRun } from "../../contracts/model/dashboard";

export const DASHBOARD_LIMITS = {
  projects: 100, files: 500, entries: 5000, depth: 5,
  fileBytes: 8 * 1024 * 1024, totalBytes: 64 * 1024 * 1024,
} as const;

const WORK_ID = /^work-[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const STATUSES: readonly string[] = ["draft", "ready", "in_progress", "verifying", "done", "cancelled"];
const AREAS: readonly string[] = ["ui", "dev", "ops"];
const RESULTS: readonly string[] = ["unverified", "passed", "failed", "blocked"];

class ReadFailure extends Error {
  constructor(readonly code: string, message: string) { super(message); }
}

function object(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function text(value: unknown, maximum: number): value is string {
  return typeof value === "string" && value.trim().length > 0 && value.length <= maximum && !value.includes("\0");
}

function code(error: unknown): string {
  return object(error) && typeof error.code === "string" ? error.code : "read_failed";
}

function issue(error: unknown, path: string): DashboardIssue {
  if (error instanceof ReadFailure) return { code: error.code, path, message: error.message };
  const denied = ["EACCES", "EPERM"].includes(code(error));
  return { code: denied ? "permission_denied" : "read_failed", path,
    message: denied ? "작업 기록을 읽을 권한이 없습니다." : "작업 기록을 읽지 못했습니다. 다시 수집해 주세요." };
}

function sourcePath(root: string, file: string): string {
  return relative(root, file).split(sep).join("/");
}

/** 매 읽기 전후에 범위 내 디렉터리와 실제 경로를 다시 확인한다. */
async function directory(root: string, path: string): Promise<void> {
  const suffix = relative(root, path);
  if (suffix === ".." || suffix.startsWith(`..${sep}`) || isAbsolute(suffix)) {
    throw new ReadFailure("unsafe_path", "프로젝트 밖의 작업 기록은 읽지 않습니다.");
  }
  let current = root;
  for (const part of ["", ...suffix.split(sep).filter(Boolean)]) {
    if (part) current = join(current, part);
    const info = await fs.lstat(current);
    if (info.isSymbolicLink() || !info.isDirectory()) throw new ReadFailure("unsafe_path", "심볼릭 링크 또는 디렉터리가 아닌 경로를 거부했습니다.");
  }
  if (await fs.realpath(path) !== path) throw new ReadFailure("unsafe_path", "실제 경로가 프로젝트 읽기 범위와 다릅니다.");
}

function parseWork(bytes: Buffer, projectKey: string, source: string): { card: DashboardWork; value: Record<string, unknown> } {
  const raw = bytes.toString("utf8");
  if (!bytes.equals(Buffer.from(raw, "utf8"))) throw new ReadFailure("invalid_utf8", "UTF-8 작업 기록이 아닙니다.");
  let value: unknown;
  try { value = JSON.parse(raw); } catch { throw new ReadFailure("invalid_json", "작업 기록 JSON이 올바르지 않습니다."); }
  if (!object(value) || ![1, 2].includes(Number(value.schemaVersion)) || typeof value.schemaVersion !== "number"
    || !text(value.id, 64) || !WORK_ID.test(value.id) || !text(value.title, 1000)
    || typeof value.status !== "string" || !STATUSES.includes(value.status)
    || !(value.blockedReason === null || text(value.blockedReason, 8000))
    || !Array.isArray(value.areas) || value.areas.length === 0 || value.areas.some((area) => typeof area !== "string" || !AREAS.includes(area))
    || new Set(value.areas).size !== value.areas.length || typeof value.owner !== "string" || !value.areas.includes(value.owner)
    || !Array.isArray(value.criteria) || value.criteria.length === 0
    || value.criteria.some((criterion) => !object(criterion) || !text(criterion.id, 128)
      || !text(criterion.description, 8000) || !(criterion.evidence === undefined || Array.isArray(criterion.evidence))
      || typeof criterion.required !== "boolean" || typeof criterion.result !== "string" || !RESULTS.includes(criterion.result))) {
    throw new ReadFailure("invalid_record", "작업 식별자·상태·차단 사유·기준의 형식이 올바르지 않습니다.");
  }
  const ids = value.criteria.map((criterion: Record<string, unknown>) => criterion.id);
  if (new Set(ids).size !== ids.length) throw new ReadFailure("invalid_record", "작업의 수용 기준 ID가 중복됩니다.");
  const required = value.criteria.filter((criterion: Record<string, unknown>) => criterion.required);
  const nextAction = value.schemaVersion === 2 && object(value.workflow) && text(value.workflow.nextAction, 8000) ? value.workflow.nextAction : null;
  const nativeMarker = source.startsWith("docs/work/Native/")
    && value.blockedReason === "Native 실행 요약이며 업무 수용·독립 검토는 별도입니다."
    && value.criteria.length === 1 && value.criteria[0].id === "AC-NATIVE"
    && value.criteria[0].description === "보고서 생성과 업무 수용을 구분한다"
    && value.criteria[0].required === true && value.criteria[0].result === "unverified";
  const legacyKind = value.schemaVersion === 1 ? object(value.native) || nativeMarker ? "native-summary" : "legacy" : undefined;
  return { value, card: { id: value.id, projectKey, title: value.title, status: value.status as WorkStatus, nextAction, legacyKind,
    blockedReason: value.blockedReason as string | null, sourcePath: source, areas: value.areas,
    owner: value.owner, requiredCriteria: required.length,
    passedCriteria: required.filter((criterion: Record<string, unknown>) => criterion.result === "passed").length } };
}

async function readBytes(root: string, file: string, budget: { bytes: number }, limit: number): Promise<Buffer> {
  await directory(root, resolve(file, ".."));
  const info = await fs.lstat(file);
  if (!info.isFile() || info.isSymbolicLink() || info.nlink !== 1) throw new ReadFailure("unsafe_path", "일반 파일이 아닌 작업 기록과 링크를 거부했습니다.");
  if (info.size > limit) throw new ReadFailure("file_size_limit", "파일 하나의 읽기 크기 한도를 넘었습니다.");
  if (info.size > budget.bytes) throw new ReadFailure("total_size_limit", "이번 읽기의 전체 크기 한도를 넘었습니다.");
  if (await fs.realpath(file) !== file) throw new ReadFailure("unsafe_path", "작업 기록의 실제 경로가 바뀌었습니다.");
  const handle = await fs.open(file, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const opened = await handle.stat();
    if (!opened.isFile() || opened.nlink !== 1 || opened.dev !== info.dev || opened.ino !== info.ino) throw new ReadFailure("changed_during_read", "읽기 전에 작업 기록이 교체되었습니다.");
    const capacity = Math.min(limit, budget.bytes, info.size) + 1;
    const bytes = Buffer.alloc(capacity);
    let length = 0;
    while (length < capacity) {
      const result = await handle.read(bytes, length, capacity - length, length);
      if (result.bytesRead === 0) break;
      length += result.bytesRead;
    }
    const remaining = budget.bytes;
    budget.bytes = Math.max(0, remaining - length);
    if (length > limit) throw new ReadFailure("file_size_limit", "읽는 중 파일이 크기 한도를 넘었습니다.");
    if (length > remaining) throw new ReadFailure("total_size_limit", "이번 읽기의 전체 크기 한도를 넘었습니다.");
    await directory(root, resolve(file, ".."));
    const current = await fs.lstat(file);
    const after = await handle.stat();
    if (current.isSymbolicLink() || current.dev !== opened.dev || current.ino !== opened.ino
      || after.nlink !== 1 || after.size !== info.size || length !== info.size || after.mtimeMs !== info.mtimeMs || after.ctimeMs !== info.ctimeMs) {
      throw new ReadFailure("changed_during_read", "수집 중 작업 기록이 바뀌어 이번 카드를 제외했습니다.");
    }
    return bytes.subarray(0, length);
  } finally {
    await handle.close();
  }
}

function observations(project: DashboardProject, budget: { bytes: number }) {
  if (project.kind !== "www" || project.key !== "www") return undefined;
  return dashboardObservations(project.path, file => readBytes(project.path, file, budget, DASHBOARD_LIMITS.fileBytes), dir => directory(project.path, dir));
}

async function readProject(project: DashboardProject, budget: { bytes: number }, assessments?: (() => Promise<void>)[],
  records?: Map<DashboardWork, Record<string, unknown>>): Promise<DashboardProjectSnapshot> {
  const pending = records ?? new Map<DashboardWork, Record<string, unknown>>();
  const cards: DashboardWork[] = [];
  const issues: DashboardIssue[] = [];
  const root = project.path;
  const work = join(root, "docs", "work");
  let entries = 0;
  let files = 0;
  let limited = false;
  const add = (error: unknown, path: string) => { if (issues.length < 100) issues.push(issue(error, sourcePath(root, path))); };
  try {
    if (!isAbsolute(root) || resolve(root) !== root || root.includes("\0")) throw new ReadFailure("unsafe_path", "정규화한 프로젝트 절대 경로가 필요합니다.");
    await directory(root, root);
    try { await directory(root, work); } catch (error) {
      if (code(error) === "ENOENT") {
        await directory(root, root);
        return { project, coverage: "empty", cards, issues };
      }
      throw error;
    }
    async function visit(path: string, depth: number): Promise<void> {
      if (limited) return;
      try {
        await directory(root, path);
        const stream = await fs.opendir(path);
        for await (const entry of stream) {
          if (limited) break;
          const file = join(path, entry.name);
          if (++entries > DASHBOARD_LIMITS.entries) {
            limited = true; add(new ReadFailure("entry_limit", "프로젝트의 탐색 항목 한도(5,000개)를 넘었습니다."), path); break;
          }
          if (entry.isSymbolicLink() && ["spec.md", "design.md", "tasks.md", "verification.md"].includes(entry.name)) continue;
          if (entry.isSymbolicLink()) { add(new ReadFailure("unsafe_path", "작업 기록 범위의 심볼릭 링크를 제외했습니다."), file); continue; }
          if (entry.name === "work.json") {
            if (++files > DASHBOARD_LIMITS.files) {
              limited = true; add(new ReadFailure("file_count_limit", "프로젝트의 작업 기록 한도(500개)를 넘었습니다."), path); break;
            }
            try {
              const bytes = await readBytes(root, file, budget, DASHBOARD_LIMITS.fileBytes);
              const { card, value } = parseWork(bytes, project.key, sourcePath(root, file));
              cards.push(card);
              if (assessments || records) pending.set(card, value);
            } catch (error) { add(error, file); }
          } else if (entry.isDirectory()) {
            if (depth >= DASHBOARD_LIMITS.depth) add(new ReadFailure("depth_limit", "작업 기록 탐색 깊이 한도를 넘었습니다."), file);
            else await visit(file, depth + 1);
          }
        }
      } catch (error) { add(error, path); }
    }
    await visit(work, 0);
  } catch (error) { add(error, work); }
  const counts = new Map<string, number>();
  for (const card of cards) counts.set(card.id.toLowerCase(), (counts.get(card.id.toLowerCase()) ?? 0) + 1);
  const unique = cards.filter((card) => {
    if (counts.get(card.id.toLowerCase()) === 1) return true;
    add(new ReadFailure("duplicate_work_id", "동일 프로젝트의 작업 UUID가 중복되어 모호한 카드를 제외했습니다."), join(root, card.sourcePath));
    return false;
  }).sort((a, b) => a.sourcePath.localeCompare(b.sourcePath));
  assessments?.push(async () => {
    const reader = observations(project, budget);
    for (const card of unique) {
      const value = pending.get(card)!;
      const states = await dashboardApplicability(root, value, reader);
      const required = (value.criteria as { id: string; required: boolean }[]).filter(c => c.required).map(c => states.get(c.id)!);
      card.currentCriteria = required.filter(c => c.status === "current").length;
      card.unassessedCriteria = required.filter(c => c.status === "unassessed").length;
      card.assessmentReason = [...new Set(required.flatMap(c => c.reasons))].slice(0, 2).join(" · ");
    }
  });
  return { project, coverage: issues.length ? (unique.length ? "partial" : "failed") : (unique.length ? "complete" : "empty"), cards: unique, issues };
}

const git = promisify(execFile);

async function gitMetadata(root: string, args: string[]): Promise<string> {
  const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !/^GIT_/i.test(name)));
  const options = { cwd: root, env: { ...env, GIT_OPTIONAL_LOCKS: "0", GIT_CEILING_DIRECTORIES: dirname(root) }, timeout: 2_000, maxBuffer: 256 * 1024 };
  return (await git("git", args, options)).stdout;
}

async function commonGitDirectory(root: string): Promise<string | null> {
  try {
    await directory(root, root);
    const marker = await fs.lstat(join(root, ".git"));
    if (!marker.isDirectory() && !marker.isFile()) return null;
    const stdout = await gitMetadata(root, ["rev-parse", "--path-format=absolute", "--git-common-dir", "--show-toplevel"]);
    const lines = stdout.split(/\r?\n/);
    const [common, top] = lines;
    if (lines.length !== 3 || !common || !top || !isAbsolute(common) || await fs.realpath(top) !== root) return null;
    const real = await fs.realpath(common);
    return (await fs.stat(real)).isDirectory() ? real : null;
  } catch { return null; }
}

/** 같은 물리 Git 저장소의 등록된 worktree만 WWW 정본과 묶는다. */
async function wwwWorktrees(
  projects: readonly DashboardProject[],
  omitted: readonly DashboardProject[] = [],
): Promise<{ members: DashboardProject[]; incomplete: boolean }> {
  const canonical = projects.find((project) => project.kind === "www");
  if (!canonical || (projects.length < 2 && omitted.length === 0)) return { members: [], incomplete: false };
  const common = await commonGitDirectory(canonical.path);
  if (!common) return { members: [], incomplete: true };
  try {
    const listing = await gitMetadata(canonical.path, ["worktree", "list", "--porcelain", "-z"]);
    const paths = new Set(listing.split("\0").filter((field) => field.startsWith("worktree ")).map((field) => resolve(field.slice(9))));
    const candidates = projects.filter((project) => project.path !== canonical.path && paths.has(project.path));
    const aliases = await Promise.all(candidates.map(async (project) => await commonGitDirectory(project.path) === common ? project : null));
    const verified = aliases.filter((project) => project !== null).sort((a, b) => a.path < b.path ? -1 : a.path > b.path ? 1 : 0);
    // 한도 밖 연결 체크아웃은 원장을 읽지 않고 수집 누락에만 반영한다.
    return {
      members: [canonical, ...verified, ...omitted.filter((project) => paths.has(project.path))],
      incomplete: verified.length < candidates.length,
    };
  } catch { return { members: [], incomplete: true }; }
}

function collapseWorktrees(snapshots: DashboardProjectSnapshot[], group: DashboardProject[]): void {
  const primary = group[0];
  if (!primary) return;
  const byKey = new Map(snapshots.map((snapshot) => [snapshot.project.key, snapshot]));
  const seen = new Set<string>();
  for (const project of group) {
    const snapshot = byKey.get(project.key);
    if (!snapshot) continue;
    if (project.key !== primary.key) snapshot.canonicalKey = primary.key;
    snapshot.cards = snapshot.cards.filter((card) => {
      const id = card.id.toLowerCase();
      if (seen.has(id)) return false;
      seen.add(id);
      return true;
    });
  }
}

async function readDashboardGitHubIssues(
  root: string, board: DashboardProjectSnapshot[], worktreeDiscoveryIncomplete: boolean,
): Promise<DashboardGitHubIssues> {
  const readJson = async (...parts: string[]): Promise<unknown> => {
    const limit = 64 * 1024;
    const bytes = await readBytes(root, join(root, ...parts), { bytes: limit }, limit);
    return JSON.parse(bytes.toString("utf8"));
  };
  let config: ReturnType<typeof parseGitHubIssueConfig>;
  try { config = parseGitHubIssueConfig(await readJson("docs", "github-issues.json")); }
  catch (error) { return { repository: null, links: [], status: code(error) === "ENOENT" ? "missing" : "invalid" }; }

  const { repository, links, repositoryId } = config;
  try {
    const snapshot = parseGitHubIssueSnapshot(await readJson(".www", "github-issues.snapshot.json"), repositoryId);
    const base = { repository, links, checkedAt: snapshot.checkedAt };
    if (snapshot.status === "failed") return { ...base, status: "failed" };
    const open = snapshot.issues.filter(issue => issue.state === "open");
    const linked = new Map(links.map(link => [link.number, link.workId]));
    const workIds = new Set(board.flatMap(project => project.cards.filter(card => card.legacyKind !== "native-summary").map(card => card.id.toLowerCase())));
    const missingWork = open.filter(({ number }) => {
      const workId = linked.get(number);
      return workId !== undefined && !workIds.has(workId);
    }).length;
    const incomplete = worktreeDiscoveryIncomplete || board.some(project => project.coverage === "partial" || project.coverage === "failed");
    return {
      ...base, status: "available", open: open.length,
      unlinkedOpen: open.filter(issue => !linked.has(issue.number)).length,
      missingWorkOpen: missingWork && incomplete ? null : missingWork,
    };
  } catch (error) {
    return { repository, links, status: code(error) === "ENOENT" ? "missing" : "invalid" };
  }
}

/** 연결 체크아웃끼리는 한도를 공유한다. 등록 경로 수에 비례해 한도를 늘리지 않는다. */
function dashboardBudgets(group: readonly DashboardProject[]) {
  const linked = new Set(group.slice(1));
  const primaryBudget = { bytes: DASHBOARD_LIMITS.totalBytes as number };
  const linkedBudget = { bytes: DASHBOARD_LIMITS.totalBytes as number };
  return (project: DashboardProject) => linked.has(project) ? linkedBudget : primaryBudget;
}

/** IPC에서 받은 경로를 전달하지 않는다. 호출자는 main의 등록 목록과 고정 WWW 범위만 제공한다. */
export async function readDashboard(projects: readonly DashboardProject[]): Promise<DashboardSnapshot> {
  const snapshots: DashboardProjectSnapshot[] = [];
  const assessments: (() => Promise<void>)[] = [];
  const approved = projects.slice(0, DASHBOARD_LIMITS.projects);
  const omitted = projects.slice(DASHBOARD_LIMITS.projects);
  const { members: group, incomplete } = await wwwWorktrees(approved, omitted);
  const budgetFor = dashboardBudgets(group);
  // 상세 조회와 같은 우선순위로 연결 체크아웃을 읽고, 결과는 등록 순서대로 표시한다.
  const linked = group.slice(1).filter(project => approved.includes(project));
  const ordered = [...approved.filter(project => !linked.includes(project)), ...linked];
  for (const project of ordered) snapshots[approved.indexOf(project)] = await readProject(project, budgetFor(project), assessments);
  for (const project of omitted) {
    snapshots.push({ project, coverage: "failed", cards: [], issues: [{ code: "project_count_limit", path: "docs/work", message: "전체 프로젝트 수집 한도(100개)를 넘었습니다." }] });
  }
  // 원장 수집을 먼저 마쳐 증거 읽기 한도가 다른 프로젝트의 카드를 가리지 않게 한다.
  for (const assess of assessments) await assess();
  collapseWorktrees(snapshots, group);
  const www = approved.find(project => project.kind === "www" && project.key === "www");
  const githubIssues = www && await readDashboardGitHubIssues(
    www.path, snapshots.filter(({ project, canonicalKey }) => (canonicalKey ?? project.key) === www.key), incomplete,
  );
  return { capturedAt: new Date().toISOString(), projects: snapshots, ...(githubIssues && { githubIssues }) };
}

/** 목록과 같은 작업의 식별을 재확인한 뒤 고정 이름의 계획 파일만 읽는다. */
export async function readDashboardPlan(project: DashboardProject, workId: string, expectedSha256: string) {
  const snapshot = await readProject(project, { bytes: DASHBOARD_LIMITS.totalBytes });
  const card = snapshot.coverage === "complete" && snapshot.cards.find(item => item.id === workId);
  if (!card) throw new Error("현재 프로젝트의 계획 작업 UUID를 확인할 수 없습니다.");
  const file = join(project.path, card.sourcePath);
  const plan = join(resolve(file, ".."), "tasks.md");
  const path = sourcePath(project.path, plan);
  const workLimit = DASHBOARD_LIMITS.fileBytes;
  const work = await readBytes(project.path, file, { bytes: workLimit }, workLimit);
  if (parseWork(work, project.key, card.sourcePath).card.id !== workId) throw new Error("계획 작업의 UUID가 바뀌었습니다.");
  let status: "available" | "missing" | "failed" | "changed";
  let content: string | null = null;
  try {
    const limit = 64 * 1024;
    const bytes = await readBytes(project.path, plan, { bytes: limit }, limit);
    const decoded = bytes.toString("utf8");
    if (!bytes.equals(Buffer.from(decoded, "utf8"))) throw new ReadFailure("invalid_utf8", "UTF-8 계획 문서가 아닙니다.");
    status = createHash("sha256").update(bytes).digest("hex") === expectedSha256 ? "available" : "changed";
    if (status === "available") content = decoded;
  } catch (error) {
    status = code(error) === "ENOENT" ? "missing" : "failed";
  }
  const latest = await readBytes(project.path, file, { bytes: workLimit }, workLimit);
  if (!latest.equals(work)) throw new Error("계획을 읽는 동안 작업 기록이 바뀌었습니다.");
  return { workId, path, sha256: expectedSha256, status, content };
}

/** 프로젝트 snapshot에서 UUID 유일성을 확인하고 같은 작업 폴더의 문서만 읽는다. */
const ATTEMPT_ID = /^attempt-[0-9a-f-]{36}$/i;
const SHA256 = /^[0-9a-f]{64}$/;
const ARTIFACT_LIMIT = 2 * 1024 * 1024;

function verificationArtifactPath(value: unknown): value is string {
  if (!text(value, 512) || !/\.(?:log|txt|tap|json|xml|md)$/i.test(value) || /[\\:\x00-\x1f]/.test(value)) return false;
  const parts = value.split("/");
  return parts.every((part, index) => !!part && (!part.startsWith(".") || (part === ".www" && index === 0 && parts[1] === "evidence")));
}

function verificationAttempts(value: Record<string, unknown>): Record<string, unknown>[] {
  if (value.schemaVersion !== 2 || !object(value.workflow) || !Array.isArray(value.workflow.verifications)) return [];
  return value.workflow.verifications.filter((attempt): attempt is Record<string, unknown> =>
    object(attempt) && attempt.executor === "process" && typeof attempt.id === "string" && ATTEMPT_ID.test(attempt.id)
    && typeof attempt.startedAt === "string" && Number.isFinite(Date.parse(attempt.startedAt))
    && object(attempt.source) && typeof attempt.source.digest === "string" && SHA256.test(attempt.source.digest));
}

function verificationArtifacts(attempt: Record<string, unknown>) {
  const read = (files: unknown, kind: "generated" | "registered") => Array.isArray(files)
    ? files.filter((item): item is { path: string; digest: string; size: number } =>
      object(item) && verificationArtifactPath(item.path) && typeof item.digest === "string" && SHA256.test(item.digest)
      && typeof item.size === "number" && Number.isSafeInteger(item.size) && item.size >= 0).map(file => ({ ...file, kind }))
    : [];
  return [...read(attempt.outputArtifacts, "generated"), ...read(attempt.artifacts, "registered")];
}

function attemptReport(content: string | null, id: string): string | null {
  if (!content) return null;
  const anchor = `<a id="${id}"></a>`;
  const start = content.indexOf(anchor);
  if (start < 0) return null;
  const tail = content.slice(start + anchor.length);
  const end = tail.indexOf('<a id="attempt-');
  return (end < 0 ? tail : tail.slice(0, end)).trim() || null;
}

function dashboardTests(value: unknown): TestObservation | undefined {
  if (!object(value) || value.recognized !== true) return;
  const observation = value;
  const cases = observation && Array.isArray(observation.cases) ? observation.cases.flatMap((item): TestCaseObservation[] => {
    if (!object(item) || !text(item.name, 2048) || (item.status !== "passed" && item.status !== "failed" && item.status !== "skipped" && item.status !== "todo")) return [];
    return [{ name: item.name, status: item.status, ...(text(item.file, 1024) ? { file: item.file } : {}), ...(text(item.suite, 1024) ? { suite: item.suite } : {}) }];
  }) : [];
  const omitted = observation && typeof observation.omitted === "number" && Number.isSafeInteger(observation.omitted) && observation.omitted >= 0 ? observation.omitted : 0;
  const summary = isTestSummary(observation?.summary) ? observation.summary : undefined;
  return { recognized: true, cases, omitted, ...(summary ? { summary } : {}) };
}

function verificationTests(attempt: Record<string, unknown>): Pick<WorkVerificationRun, "tests" | "registeredTests" | "testSource"> {
  const tests = attempt.testObservationSource === "process-output" ? dashboardTests(attempt.testObservation) : undefined;
  const registeredTests = dashboardTests(attempt.registeredTests ?? (attempt.testObservationSource === "registered-artifact" ? attempt.testObservation : undefined));
  const testSource = attempt.testObservationSource;
  return {
    ...(tests ? { tests } : {}),
    ...(registeredTests ? { registeredTests } : {}),
    ...(testSource === "process-output" || testSource === "registered-artifact" ? { testSource } : {}),
  };
}

function workVerification(value: Record<string, unknown>, current: Set<string>, report: string | null,
  criteria: DashboardWorkDetail["criteria"]): WorkVerification | undefined {
  const entered = verificationAttempts(value).reverse();
  if (!entered.length) return undefined;
  const failures = new Set(criteria.map(item => item.applicability?.failureRunId).filter(Boolean));
  const recent = entered.filter((attempt, index) => index < 32 || current.has(String(attempt.id)) || failures.has(String(attempt.id)));
  const runs: WorkVerificationRun[] = [];
  const known = new Set<string>();
  for (const attempt of recent) {
    if (typeof attempt.id !== "string" || known.has(attempt.id) || !object(attempt.source)
      || typeof attempt.source.digest !== "string" || typeof attempt.startedAt !== "string"
      || (attempt.result !== "passed" && attempt.result !== "failed")) continue;
    known.add(attempt.id);
    const reportPath = `verification.md#${attempt.id}`;
    const artifacts = verificationArtifacts(attempt).slice(0, 12).map(artifact => ({ path: artifact.path, available: artifact.size <= ARTIFACT_LIMIT, kind: artifact.kind }));
    const hasReport = attemptReport(report, attempt.id) !== null;
    const args = Array.isArray(attempt.args) ? attempt.args.filter((arg): arg is string => typeof arg === "string").slice(0, 24).map(arg => arg.slice(0, 512)) : [];
    runs.push({
      id: attempt.id, name: text(attempt.requestedCommand, 2048) ? attempt.requestedCommand : "검증 실행",
      args, result: attempt.result,
      exitCode: typeof attempt.exitCode === "number" && Number.isInteger(attempt.exitCode) ? attempt.exitCode : null,
      signal: text(attempt.signal, 64) ? attempt.signal : null,
      executionError: text(attempt.error, 64) ? attempt.error : null,
      evidenceIssues: [
        ...(attempt.sourceStable === false ? ["실행 중 검증 입력이 변경됨"] : []),
        ...(attempt.environmentStable === false ? ["실행 중 검증 환경이 변경됨"] : []),
        ...(attempt.artifactsStable === false ? ["등록 자료의 지문이 변경됨"] : []),
      ],
      startedAt: attempt.startedAt,
      ...(text(attempt.completedAt, 64) ? { completedAt: attempt.completedAt } : {}),
      ...(object(attempt.environment) && text(attempt.environment.platform, 64) && text(attempt.environment.arch, 64)
        ? { environment: [attempt.environment.platform, attempt.environment.arch].join("/") } : {}),
      sourceHead: text(attempt.source.head, 64) ? attempt.source.head : null, sourceDigest: attempt.source.digest,
      criterionIds: Array.isArray(attempt.criterionIds) ? attempt.criterionIds.filter((id): id is string => text(id, 128)).slice(0, 500) : [],
      ...verificationTests(attempt),
      artifacts,
      ...(hasReport ? { reportPath } : {}),
    });
  }
  return { currentRunIds: runs.filter(run => current.has(run.id)).map(run => run.id), historyOmitted: entered.length - recent.length, runs };
}

export async function readWorkVerificationArtifact(project: DashboardProject, workId: string, attemptId: string, path: string): Promise<string> {
  if (!ATTEMPT_ID.test(attemptId)) throw new Error("검증 실행 식별자가 올바르지 않습니다.");
  const detail = await readDashboardWork([project], project.key, workId);
  const run = detail.verification?.runs.find(item => item.id === attemptId);
  if (run?.reportPath === path) {
    const report = detail.documents.find(document => document.kind === "verification")?.content ?? null;
    const section = attemptReport(report, attemptId);
    if (section !== null) return section;
    throw new Error("작업 검증 기록을 찾을 수 없습니다.");
  }
  if (!run?.artifacts.some(item => item.path === path && item.available)) throw new Error("이 실행에 등록된 원문을 찾을 수 없습니다.");
  const record = await readBytes(project.path, join(project.path, detail.sourcePath), { bytes: DASHBOARD_LIMITS.fileBytes }, DASHBOARD_LIMITS.fileBytes);
  const { card, value } = parseWork(record, project.key, detail.sourcePath);
  if (card.id !== detail.workId) throw new Error("작업이 변경되어 검증 원문을 다시 확인해 주세요.");
  const attempt = verificationAttempts(value).find(item => item.id === attemptId);
  const artifact = attempt && verificationArtifacts(attempt).find(item => item.path === path);
  if (!artifact) throw new Error("원문 등록이 변경됐습니다.");
  const bytes = await readBytes(project.path, join(project.path, artifact.path), { bytes: ARTIFACT_LIMIT }, ARTIFACT_LIMIT);
  if (bytes.length !== artifact.size || createHash("sha256").update(bytes).digest("hex") !== artifact.digest) throw new Error("원문 파일이 실행 당시 기록과 다릅니다.");
  const output = bytes.toString("utf8");
  if (!bytes.equals(Buffer.from(output)) || output.includes("\0")) throw new Error("텍스트 원문을 읽을 수 없습니다.");
  return output.length <= 120_000 ? output : output.slice(0, 120_000) + "\n… 원문 표시 한도";
}

export async function readDashboardWork(projects: readonly DashboardProject[], projectKey: string, workId: string): Promise<DashboardWorkDetail> {
  return readWorkDetail(projects, projectKey, workId, ["spec", "design", "tasks", "verification"]);
}

function decisionReader(root: string, budget?: { bytes: number }) {
  return (file: string, limit: number) => readBytes(root, file, budget ?? { bytes: limit }, limit);
}

export function withWorkDecisions(root: string, detail: DashboardWorkDetail, budget?: { bytes: number }) {
  return projectDecisions(root, detail, decisionReader(root, budget));
}

export function changeWorkDecision(project: DashboardProject, input: WorkDecisionCommand, access: DecisionAccess) {
  if (project.kind !== "www" || project.key !== input.projectKey) throw new Error("현재 WWW 프로젝트의 결정만 변경할 수 있습니다.");
  return commitDecision(project.path, input, access,
    () => readDashboardWork([project], project.key, input.workId), decisionReader(project.path));
}

export async function readDashboardWorkPanel(project: DashboardProject, workId: string): Promise<DashboardWorkDetail> {
  const detail = await readWorkDetail([project], project.key, workId, ["spec", "tasks", "verification"]);
  // 같은 명세 지문을 사용하되 작업판에는 명세 원문을 전달하지 않는다.
  detail.documents = detail.documents.filter(document => document.kind !== "spec");
  return detail;
}

async function readWorkDocuments(project: DashboardProject, file: string,
  documentKinds: readonly DashboardWorkDetail["documents"][number]["kind"][]) {
  const budget = { bytes: 1024 * 1024 };
  const documents: DashboardWorkDetail["documents"] = [];
  for (const kind of documentKinds) {
    const path = join(resolve(file, ".."), `${kind}.md`);
    const source = sourcePath(project.path, path);
    try {
      const content = await readBytes(project.path, path, budget, 256 * 1024);
      const decoded = content.toString("utf8");
      if (!content.equals(Buffer.from(decoded, "utf8"))) throw new ReadFailure("invalid_utf8", "UTF-8 문서가 아닙니다.");
      documents.push({ kind, path: source, status: "available", content: decoded, message: null });
    } catch (error) {
      if (code(error) === "ENOENT") documents.push({ kind, path: source, status: "missing", content: null, message: "문서가 없습니다." });
      else documents.push({ kind, path: source, status: "failed", content: null, message: issue(error, source).message });
    }
  }
  return documents;
}

function workCriteria(value: Record<string, unknown>, states: Awaited<ReturnType<typeof dashboardApplicability>>): DashboardWorkDetail["criteria"] {
  if (!Array.isArray(value.criteria)) throw new Error("작업 기준이 올바르지 않습니다.");
  return value.criteria.map((criterion: Record<string, unknown>) => ({
    id: criterion.id as string, description: criterion.description as string, required: criterion.required as boolean,
    result: criterion.result as DashboardWorkDetail["criteria"][number]["result"],
    applicability: states.get(criterion.id as string),
    evidenceCount: Array.isArray(criterion.evidence) ? criterion.evidence.length : 0,
  }));
}

/** 프로젝트를 한 번만 탐색한다. 문서와 실행 이력은 사용자가 선택한 작업의 상세에서만 읽는다. */
export async function readWorkCatalog(project: DashboardProject): Promise<DashboardWorkDetail[]> {
  const records = new Map<DashboardWork, Record<string, unknown>>();
  const budget = { bytes: DASHBOARD_LIMITS.totalBytes as number };
  const snapshot = await readProject(project, budget, undefined, records);
  if (snapshot.coverage === "partial" || snapshot.coverage === "failed") {
    throw Error("프로젝트 작업 목록이 불완전합니다. " + snapshot.issues[0]?.message);
  }
  const reader = observations(project, budget);
  const catalog: DashboardWorkDetail[] = [];
  const decisionBudget = { bytes: DASHBOARD_LIMITS.totalBytes as number };
  const capturedAt = new Date().toISOString();
  for (const card of snapshot.cards) {
    const value = records.get(card)!;
    const currentRuns = new Set<string>();
    const states = await dashboardApplicability(project.path, value, reader, currentRuns);
    const criteria = workCriteria(value, states);
    const detail = await withWorkDecisions(project.path, {
      projectKey: project.key, workId: card.id, title: card.title, sourcePath: card.sourcePath, status: card.status,
      owner: card.owner, areas: card.areas, blockedReason: card.blockedReason, nextAction: card.nextAction ?? null,
      legacyKind: card.legacyKind, currentTaskId: null, plan: [], documents: [], capturedAt,
      digest: createHash("sha256").update(JSON.stringify(value)).digest("hex"), criteria,
      verification: workVerification(value, currentRuns, null, criteria),
    }, decisionBudget);
    // 결정 채택 이후 재검증 여부만 계산하고 실행 원문과 이력은 IPC에 싣지 않는다.
    delete detail.verification;
    delete detail.decisionEvents;
    catalog.push(detail);
  }
  return catalog;
}

async function readWorkDetail(
  projects: readonly DashboardProject[],
  projectKey: string,
  workId: string,
  documentKinds: readonly DashboardWorkDetail["documents"][number]["kind"][],
): Promise<DashboardWorkDetail> {
  const matches = projects.filter(project => project.key === projectKey);
  if (matches.length !== 1 || !WORK_ID.test(workId)) throw new Error("프로젝트 또는 작업 식별자가 올바르지 않습니다.");
  const requested = matches[0]!;
  const { members: group } = await wwwWorktrees(projects.slice(0, DASHBOARD_LIMITS.projects));
  const budgetFor = dashboardBudgets(group);
  const candidates = group.some((project) => project.key === projectKey) ? group : [requested];
  let source: { project: DashboardProject; card: DashboardWork } | undefined;
  for (const project of candidates) {
    const snapshot = await readProject(project, budgetFor(project));
    if (snapshot.coverage === "partial" || snapshot.coverage === "failed") throw new Error("프로젝트 작업 목록이 불완전하여 작업의 유일성을 확인할 수 없습니다.");
    const card = snapshot.cards.find(item => item.id.toLowerCase() === workId.toLowerCase());
    if (card) { source = { project, card }; break; }
  }
  if (!source) throw new Error("해당 프로젝트에서 작업을 찾을 수 없습니다.");
  const { project, card } = source;
  const file = join(project.path, card.sourcePath);
  const bytes = await readBytes(project.path, file, { bytes: DASHBOARD_LIMITS.fileBytes }, DASHBOARD_LIMITS.fileBytes);
  const { card: current, value } = parseWork(bytes, project.key, card.sourcePath);
  if (current.id !== card.id) throw new Error("작업 기록이 수집 중 변경되었습니다.");
  const currentRuns = new Set<string>();
  const states = await dashboardApplicability(project.path, value, observations(project, budgetFor(project)), currentRuns);
  const criteria = workCriteria(value, states);
  const workflow = object(value.workflow) ? value.workflow : null;
  const units = workflow && object(workflow.decomposition) && Array.isArray(workflow.decomposition.units) ? workflow.decomposition.units : [];
  const plan: DashboardWorkDetail["plan"] = units.flatMap((unit): DashboardWorkDetail["plan"] => {
    if (!object(unit) || !text(unit.taskId, 200) || !text(unit.goal, 8_000) || !Array.isArray(unit.dependencies) || !Array.isArray(unit.criterionIds) || !object(unit.verification) || !text(unit.verification.command, 8_000) || !Array.isArray(unit.verification.args)
      || !unit.dependencies.every(item => typeof item === "string") || !unit.criterionIds.every(item => typeof item === "string") || !unit.verification.args.every(item => typeof item === "string")) return [];
    return [{ taskId: unit.taskId, goal: unit.goal, dependencies: [...unit.dependencies], criterionIds: [...unit.criterionIds], verification: [unit.verification.command, ...unit.verification.args].join(" ") }];
  });
  const currentTaskId = workflow && typeof workflow.currentTaskId === "string" && plan.some(unit => unit.taskId === workflow.currentTaskId) ? workflow.currentTaskId : null;
  const documents = await readWorkDocuments(project, file, documentKinds);
  const finalBytes = await readBytes(project.path, file, { bytes: DASHBOARD_LIMITS.fileBytes }, DASHBOARD_LIMITS.fileBytes);
  if (!finalBytes.equals(bytes)) throw new Error("작업 기록이 수집 중 변경되었습니다.");
  const spec = documents.find(document => document.kind === "spec");
  const tasks = documents.find(document => document.kind === "tasks");
  const verificationDocument = documents.find(document => document.kind === "verification");
  const digest = createHash("sha256").update(JSON.stringify({
    value,
    specDocument: [spec?.status, spec?.content],
    planDocument: [tasks?.status, tasks?.content],
    verificationDocument: [verificationDocument?.status, verificationDocument?.content],
    criteria: criteria.map(item => [item.id, item.applicability?.status, item.applicability?.reasons]),
  })).digest("hex");
  const verification = workVerification(value, currentRuns, verificationDocument?.content ?? null, criteria);
  if (verificationDocument?.content) verificationDocument.content = publicVerificationLog(verificationDocument.content);
  return withWorkDecisions(project.path, { projectKey: project.key, workId: current.id, title: current.title, sourcePath: current.sourcePath, status: current.status,
    owner: current.owner, areas: current.areas,
    blockedReason: current.blockedReason, nextAction: current.nextAction ?? null, legacyKind: current.legacyKind,
    currentTaskId, plan, digest, capturedAt: new Date().toISOString(), criteria, documents,
    verification, decisionAccess: project.kind === "www" ? decisionAccess(value) : "read" });
}
