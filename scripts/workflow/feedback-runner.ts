/**
 * @architecture arch.development.authoring
 * @implements RESP-DEVELOPMENT-AUTHORING
 */
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { constants } from "node:fs";
import { access, copyFile, lstat, mkdir, readFile, realpath, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { runTypedWorkflow } from "../workflow.ts";
import { runIssueLoop } from "./issue-loop.ts";
import { reportFileStem } from "./report-names.ts";
import { listWorkReports, readWorkReport } from "./reports.ts";

type JsonObject = Record<string, unknown>;
export type FeedbackStage = "received" | "reproducing" | "candidate" | "ci" | "packaging" | "approval" | "ready" | "blocked";
export interface FeedbackEvent {
  stage: FeedbackStage;
  message: string;
  workId?: string;
  reportPath?: string;
  candidateSha?: string;
  runUrl?: string;
  packagePath?: string;
  zipPath?: string;
  manifestPath?: string;
  digest?: string;
  requiresApproval?: boolean;
}
export interface FeedbackOptions {
  requestId: string;
  request: string;
  repo: string;
  baseSha: string;
  baseDirty: boolean;
  applyMode: "automatic" | "approval";
  publish: { enabled: boolean; repository: string; remote: string };
  packageCommand?: { command: string; args: string[] };
  ciTimeoutMs?: number;
}
interface CommandResult { code: number | null; stdout: string; stderr: string }
interface FeedbackDependencies {
  execute?: (command: string, args: string[], cwd: string, input?: string) => Promise<CommandResult>;
  issueLoop?: typeof runIssueLoop;
  emit?: (event: FeedbackEvent) => void;
  sleep?: (milliseconds: number) => Promise<void>;
}

const digest = (value: string) => createHash("sha256").update(value).digest("hex");
const object = (value: unknown): value is JsonObject => typeof value === "object" && value !== null && !Array.isArray(value);

function requiredText(value: unknown, label: string): string {
  if (typeof value !== "string" || !value.trim() || value.includes("\0")) throw new Error(`${label} 문자열이 필요합니다.`);
  return value;
}

export function parseFeedbackOptions(value: unknown): FeedbackOptions {
  if (!object(value) || !object(value.publish)) throw new Error("피드백 실행 설정 객체가 필요합니다.");
  const requestId = requiredText(value.requestId, "requestId");
  const request = requiredText(value.request, "request");
  const repo = value.repo === undefined ? process.cwd() : requiredText(value.repo, "repo");
  if (!path.isAbsolute(repo)) throw new Error("repo는 절대 경로여야 합니다.");
  const baseSha = requiredText(value.baseSha, "baseSha");
  if (!/^[a-f0-9]{40}$/.test(baseSha)) throw new Error("baseSha는 배포된 Git 커밋이어야 합니다.");
  if (typeof value.baseDirty !== "boolean") throw new Error("baseDirty가 필요합니다.");
  if (value.applyMode !== "automatic" && value.applyMode !== "approval") throw new Error("applyMode가 필요합니다.");
  const applyMode = value.applyMode;
  if (typeof value.publish.enabled !== "boolean") throw new Error("publish.enabled가 필요합니다.");
  const repository = requiredText(value.publish.repository, "publish.repository");
  const remote = requiredText(value.publish.remote, "publish.remote");
  const packageCommand = value.packageCommand;
  if (packageCommand !== undefined && (!object(packageCommand) || typeof packageCommand.command !== "string"
    || !Array.isArray(packageCommand.args) || packageCommand.args.some(arg => typeof arg !== "string" || arg.includes("\0")))) {
    throw new Error("packageCommand에는 실행 파일과 문자열 인자가 필요합니다.");
  }
  const ciTimeoutMs = value.ciTimeoutMs;
  if (ciTimeoutMs !== undefined && (!Number.isInteger(ciTimeoutMs) || Number(ciTimeoutMs) < 1_000 || Number(ciTimeoutMs) > 3_600_000)) {
    throw new Error("ciTimeoutMs는 1초부터 1시간 사이여야 합니다.");
  }
  return {
    requestId, request, repo, baseSha, baseDirty: value.baseDirty, applyMode,
    publish: { enabled: value.publish.enabled, repository, remote },
    ...(packageCommand ? { packageCommand: { command: packageCommand.command as string, args: packageCommand.args as string[] } } : {}),
    ...(ciTimeoutMs === undefined ? {} : { ciTimeoutMs: Number(ciTimeoutMs) }),
  };
}

export function feedbackPreset(request: string): JsonObject | null {
  const normalized = request.toLowerCase().replace(/\s+/g, " ");
  const launch = /(finder|dock|파인더|독|앱을? (?:열|실행)|아이콘)/.test(normalized);
  const codex = /codex|코덱스/.test(normalized);
  const failure = /(연결|실행|찾|안 ?됨|실패|못)/.test(normalized);
  const projectionFiles = [
    "src/chat/model/projection/blocks.ts",
    "src/chat/model/projection/event.ts",
    "src/chat/model/projection/execution.ts",
    "src/chat/model/projection/public-messages.ts"
  ];
  const sidebarFiles = [
    "src/activity/model/sidebar/catalog.ts",
    "src/activity/model/sidebar/lifecycle.ts",
    "src/activity/model/sidebar/snapshot.ts"
  ];
  const overviewFiles = [
    "src/activity/model/overview/event.ts",
    "src/activity/model/overview/plans.ts",
    "src/activity/model/overview/stages.ts",
    "src/activity/model/overview/subagents.ts"
  ];
  const resourcesFiles = [
    "src/activity/model/resources/ledger.ts",
    "src/activity/model/resources/native-event.ts",
    "src/activity/model/resources/quota.ts"
  ];
  const presets = [
    {
      id: "finder-codex",
      area: "Native",
      matches: launch && codex && failure,
      inputs: ["src/codex/main/native-command.ts", "test/native-command.test.ts"],
      writes: ["src/codex/main/native-command.ts", "test/native-command.test.ts", "src/architecture.generated.json"],
    },
    {
      id: "chat-live",
      area: "Chat",
      matches: /(채팅|대화|답변|chat)/.test(normalized)
        && /(실시간|진행|스트리밍|중단|추가 ?지시|working|stream)/.test(normalized)
        && /(안 ?보|안 ?됨|못|멈|사라|틀|불편|실패|느리)/.test(normalized),
      inputs: [
        "scripts/verify-chat.ts", "src/chat/composer/input.ts", "src/chat/model/projection.ts", ...projectionFiles, "src/app/renderer.tsx",
        "src/activity/renderer/native-activity-view.tsx", "test/input.test.ts", "test/projection.test.ts", "test/native-activity.test.ts",
      ],
      writes: [
        "src/chat/composer/input.ts", "src/chat/model/projection.ts", ...projectionFiles, "src/app/renderer.tsx", "src/activity/renderer/native-activity-view.tsx", "src/chat/renderer/chat.css",
        "test/input.test.ts", "test/projection.test.ts", "test/native-activity.test.ts", "src/architecture.generated.json",
      ],
    },
    {
      id: "final-report",
      area: "Chat",
      matches: /(최종|마지막|결과|보고|요약|final|report|summary)/.test(normalized)
        && /(답변|채팅|형식|패턴|정리|결과|보고|answer)/.test(normalized)
        && /(안 ?보|안 ?됨|못|누락|빠|틀|제각각|일관|불편|실패)/.test(normalized),
      inputs: [
        "scripts/verify-chat.ts", "src/activity/model/native-activity.ts", ...resourcesFiles, "src/activity/renderer/native-activity-view.tsx", "src/chat/model/projection.ts", ...projectionFiles,
        "test/native-activity.test.ts", "test/projection.test.ts",
      ],
      writes: [
        "src/activity/model/native-activity.ts", ...resourcesFiles, "src/activity/renderer/native-activity-view.tsx", "src/chat/model/projection.ts", ...projectionFiles, "src/chat/renderer/chat.css",
        "test/native-activity.test.ts", "test/projection.test.ts", "src/architecture.generated.json",
      ],
    },
    {
      id: "right-activity",
      area: "Activity",
      matches: /(오른쪽|우측|사이드바|사이드 ?패널|right|sidebar)/.test(normalized)
        && /(skill|스킬|단계|todo|할 ?일|체크|진행|활동)/.test(normalized)
        && /(안 ?(?:보|됨|돼|들어|떠|바뀌|켜)|못|꺼|멈|사라|틀|불편|실패|갱신)/.test(normalized),
      inputs: [
        "scripts/verify-chat.ts", "src/activity/model/activity-sidebar.ts", ...sidebarFiles, "src/activity/model/agent-overview.ts", ...overviewFiles,
        "src/activity/renderer/agent-overview-view.tsx", "src/activity/renderer/native-activity-view.tsx",
        "test/activity-sidebar.test.ts", "test/agent-overview.test.ts", "test/native-activity.test.ts",
      ],
      writes: [
        "src/activity/model/activity-sidebar.ts", ...sidebarFiles, "src/activity/model/agent-overview.ts", ...overviewFiles, "src/activity/renderer/agent-overview-view.tsx",
        "src/activity/renderer/native-activity-view.tsx", "src/chat/renderer/chat.css", "test/activity-sidebar.test.ts",
        "test/agent-overview.test.ts", "test/native-activity.test.ts", "src/architecture.generated.json",
      ],
    },
  ] as const;
  const matched = presets.filter(preset => preset.matches);
  if (matched.length !== 1) return null;
  const selected = matched[0]!;
  return {
    area: selected.area,
    kind: "bug",
    inputs: [...new Set([...selected.inputs, "scripts/workflow/feedback-verifier.ts"])],
    writePaths: [...selected.writes],
    verifierInputs: ["scripts/workflow/feedback-verifier.ts", "scripts/verify-chat.ts"],
    verifier: {
      command: process.execPath,
      args: ["scripts/workflow/feedback-verifier.ts", selected.id],
      baselineExitCode: 7,
    },
    isolationSetup: { command: "npm", args: ["ci", "--prefer-offline"] },
    generatedBy: `www-feedback-${selected.id}-v1`,
  };
}

async function execute(command: string, args: string[], cwd: string, input?: string): Promise<CommandResult> {
  return new Promise(resolve => {
    const child = spawn(command, args, { cwd, shell: false, windowsHide: true, stdio: ["pipe", "pipe", "pipe"] });
    const stdout: Buffer[] = [];
    const stderr: Buffer[] = [];
    let bytes = 0;
    const collect = (target: Buffer[], chunk: Buffer) => {
      bytes += chunk.length;
      if (bytes > 8 * 1024 * 1024) child.kill("SIGKILL");
      else target.push(chunk);
    };
    child.stdout.on("data", chunk => collect(stdout, chunk));
    child.stderr.on("data", chunk => collect(stderr, chunk));
    child.on("error", error => stderr.push(Buffer.from(error.message)));
    child.on("close", code => resolve({ code, stdout: Buffer.concat(stdout).toString("utf8"), stderr: Buffer.concat(stderr).toString("utf8") }));
    child.stdin.end(input);
  });
}

function escapeHtml(value: string): string {
  return value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");
}

export async function blockedReport(repo: string, requestId: string, request: string, reason: string): Promise<string> {
  const directory = path.join(repo, ".www", "feedback", digest(requestId).slice(0, 24));
  await mkdir(directory, { recursive: true, mode: 0o700 });
  const target = path.join(directory, "report.html");
  const temporary = `${target}.${process.pid}.tmp`;
  const html = `<!doctype html><html lang="ko"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>WWW 피드백 확인</title><style>body{font:16px/1.65 system-ui;margin:0;background:#f5f4f0;color:#20211e}main{max-width:780px;margin:auto;padding:48px 28px}section{border-top:1px solid #aaa;padding:20px 0}code{overflow-wrap:anywhere}strong{color:#9a6200}@media(prefers-color-scheme:dark){body{background:#111411;color:#e7e9e7}strong{color:#f2b84b}}</style><main><h1>자동 수정 확인이 필요합니다</h1><p>자동 수정을 이어가기 전에 아래 중단 사유를 확인해 주세요.</p><section><h2>접수한 불편</h2><p>${escapeHtml(request)}</p></section><section><h2>중단한 이유</h2><p><strong>${escapeHtml(reason)}</strong></p></section><section><h2>다음 확인</h2><p>중단 사유를 해결한 뒤 이 요청 ID로 다시 실행합니다.</p><code>${escapeHtml(requestId)}</code></section></main></html>`;
  await writeFile(temporary, html, { flag: "wx", mode: 0o600 });
  await rename(temporary, target);
  return target;
}

export async function feedbackApprovalReport(
  repo: string,
  input: {
    requestId: string;
    request: string;
    candidateSha: string;
    runUrl: string;
    digest: string;
    officialReport?: string | null;
  },
): Promise<string> {
  if (!/^[a-f0-9]{40}$/.test(input.candidateSha) || !/^[a-f0-9]{64}$/.test(input.digest)) {
    throw new Error("승인 보고서의 후보 커밋 또는 ZIP digest가 올바르지 않습니다.");
  }
  const run = new URL(input.runUrl);
  if (run.protocol !== "https:" || run.hostname !== "github.com" || !/\/actions\/runs\/[1-9][0-9]*$/.test(run.pathname)) {
    throw new Error("승인 보고서의 GitHub Actions 실행 주소가 올바르지 않습니다.");
  }
  const root = await realpath(repo);
  let official = "";
  let officialPath = "공식 작업 보고서 없음";
  if (input.officialReport) {
    const stat = await lstat(input.officialReport);
    if (!stat.isFile() || stat.isSymbolicLink() || stat.size > 2 * 1024 * 1024) {
      throw new Error("공식 작업 보고서가 2 MiB 이하의 일반 파일이 아닙니다.");
    }
    const canonical = await realpath(input.officialReport);
    if (!canonical.startsWith(`${root}${path.sep}`)) throw new Error("공식 작업 보고서가 저장소 밖에 있습니다.");
    official = await readFile(canonical, "utf8");
    officialPath = canonical;
  }
  const banner = `<aside data-feedback-approval="ready"><h1>검증된 후보 적용 확인</h1><p>접수한 불편: ${escapeHtml(input.request)}</p><dl><dt>후보 커밋</dt><dd><code>${input.candidateSha}</code></dd><dt>GitHub CI</dt><dd><a href="${escapeHtml(input.runUrl)}">${escapeHtml(input.runUrl)}</a></dd><dt>패키지 SHA-256</dt><dd><code>${input.digest}</code></dd><dt>공식 보고서 원본</dt><dd><code>${escapeHtml(officialPath)}</code></dd></dl><p>이 HTML은 위 후보와 CI 실행에 결속된 적용 대기 사본입니다. 공식 작업 보고서 원본은 변경하지 않았습니다.</p></aside>`;
  const html = official
    ? official.replace(/<body([^>]*)>/i, (_match, attributes) => `<body${attributes}>${banner}`)
    : `<!doctype html><html lang="ko"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>WWW 후보 적용 확인</title><style>body{font:16px/1.65 system-ui;margin:auto;max-width:800px;padding:48px 28px;background:#f5f4f0;color:#20211e}code{overflow-wrap:anywhere}@media(prefers-color-scheme:dark){body{background:#111411;color:#e7e9e7}}</style><body>${banner}</body></html>`;
  if (official && html === official) throw new Error("공식 작업 보고서에 승인 근거를 삽입할 body가 없습니다.");
  const directory = path.join(root, ".www", "feedback", digest(input.requestId).slice(0, 24));
  await mkdir(directory, { recursive: true, mode: 0o700 });
  const evidenceId = digest(JSON.stringify([input.runUrl, input.digest])).slice(0, 12);
  const target = path.join(directory, `approval-${input.candidateSha.slice(0, 12)}-${evidenceId}.html`);
  if (await isFile(target)) {
    if (await readFile(target, "utf8") !== html) throw new Error("같은 후보의 기존 승인 보고서 내용이 다릅니다.");
    return target;
  }
  const temporary = `${target}.${process.pid}.tmp`;
  await writeFile(temporary, html, { flag: "wx", mode: 0o600 });
  await rename(temporary, target);
  return target;
}

async function isFile(file: string): Promise<boolean> {
  try { return (await lstat(file)).isFile(); }
  catch (error) { if (object(error) && error.code === "ENOENT") return false; throw error; }
}

async function withPreset<T>(repo: string, preset: JsonObject | null, action: (writes: string[]) => Promise<T>): Promise<T> {
  const file = path.join(repo, ".www", "issue-loop.local.json");
  let generated: string | null = null;
  if (!(await isFile(file))) {
    if (!preset) throw new Error("이 불편을 재현할 등록 검증기가 없습니다.");
    const localRg = path.join(repo, ".www", "bin", "rg");
    try {
      if (!(await lstat(localRg)).isFile()) throw new Error("rg는 일반 파일이어야 합니다.");
      await access(localRg, constants.X_OK);
    } catch (error) {
      throw new Error(`내장 회귀 검증에 필요한 로컬 rg를 확인하지 못했습니다: ${error instanceof Error ? error.message : String(error)}`);
    }
    process.env.PATH = `${path.dirname(localRg)}${path.delimiter}${process.env.PATH ?? ""}`;
    generated = `${JSON.stringify(preset, null, 2)}\n`;
    await writeFile(file, generated, { flag: "wx", mode: 0o600 });
  }
  try {
    const config: unknown = JSON.parse(await readFile(file, "utf8"));
    if (!object(config) || !Array.isArray(config.writePaths) || config.writePaths.some(item => typeof item !== "string")) {
      throw new Error("피드백 검증 설정의 writePaths를 확인할 수 없습니다.");
    }
    return await action(config.writePaths as string[]);
  } finally {
    if (generated !== null) {
      try { if (await readFile(file, "utf8") === generated) await rm(file); }
      catch (error) { if (!(object(error) && error.code === "ENOENT")) throw error; }
    }
  }
}

function changedPaths(output: string): string[] {
  const entries = output.split("\0").filter(Boolean);
  return entries.map(entry => {
    if (entry.length < 4 || entry[2] !== " ") throw new Error("Git 상태 출력 형식을 확인할 수 없습니다.");
    if (entry[0] === "R" || entry[1] === "R" || entry[0] === "C" || entry[1] === "C") {
      throw new Error("자동 후보에서는 rename 또는 copy 변경을 허용하지 않습니다.");
    }
    return entry.slice(3);
  });
}

function within(file: string, roots: readonly string[]): boolean {
  return roots.some(root => file === root || file.startsWith(`${root}/`));
}

export async function findFeedbackReport(repo: string, workId: string): Promise<string | null> {
  const root = await realpath(repo);
  const { reports } = await listWorkReports({ repo: root });
  const selected = reports.find(report => report.workId.toLowerCase() === workId.toLowerCase());
  if (!selected) return null;
  const document = await readWorkReport({ repo: root, reportId: selected.id });
  if (document.report.workId.toLowerCase() !== workId.toLowerCase()) throw new Error("작업과 공식 보고서의 UUID가 다릅니다.");
  const recordFile = path.resolve(root, document.report.source.recordPath);
  if (!recordFile.startsWith(`${root}${path.sep}`) || path.basename(recordFile) !== "work.json") {
    throw new Error("공식 보고서의 작업 기록 경로가 저장소 안의 work.json이 아닙니다.");
  }
  const target = path.join(path.dirname(recordFile), "reports", `${reportFileStem(document.report)}.html`);
  const stat = await lstat(target);
  if (!stat.isFile() || stat.isSymbolicLink() || !(await realpath(target)).startsWith(`${root}${path.sep}`)) {
    throw new Error("공식 보고서 HTML이 저장소 안의 일반 파일이 아닙니다.");
  }
  return target;
}

async function validateRemote(repo: string, remote: string, repository: string, run: typeof execute): Promise<void> {
  if (!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repository) || !/^[A-Za-z0-9_.-]+$/.test(remote)) {
    throw new Error("GitHub 저장소 또는 remote 이름이 올바르지 않습니다.");
  }
  const result = await run("git", ["remote", "get-url", remote], repo);
  const expected = repository.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  if (result.code !== 0 || !new RegExp(`^(?:git@github\\.com:|https://github\\.com/)${expected}(?:\\.git)?\\s*$`).test(result.stdout)) {
    throw new Error("승인한 GitHub 저장소와 Git remote가 일치하지 않습니다.");
  }
}

function lastJson(output: string): JsonObject {
  for (const line of output.trim().split("\n").reverse()) {
    try { const value: unknown = JSON.parse(line); if (object(value)) return value; }
    catch { /* 다음 줄을 확인한다. */ }
  }
  throw new Error("실행 결과 JSON을 확인할 수 없습니다.");
}

async function preparePackageWorkspace(
  repo: string,
  candidateWorkspace: string,
  requestId: string,
  sha: string,
  run: typeof execute,
): Promise<string> {
  const directory = path.join(repo, ".www", "feedback", digest(requestId).slice(0, 24), "package");
  await mkdir(path.dirname(directory), { recursive: true, mode: 0o700 });
  try {
    const stat = await lstat(directory);
    if (!stat.isDirectory() || stat.isSymbolicLink() || await realpath(directory) !== directory) {
      throw new Error("기존 패키지 작업 공간이 안전한 일반 디렉터리가 아닙니다.");
    }
  } catch (error) {
    if (!(object(error) && error.code === "ENOENT")) throw error;
    const created = await run("git", ["worktree", "add", "--detach", "--", directory, sha], candidateWorkspace);
    if (created.code !== 0) throw new Error(`깨끗한 패키지 작업 공간 생성 실패: ${created.stderr.trim()}`);
  }

  const [head, status, candidateCommon, packageCommon] = await Promise.all([
    run("git", ["rev-parse", "--verify", "HEAD^{commit}"], directory),
    run("git", ["status", "--porcelain=v1", "--untracked-files=all"], directory),
    run("git", ["rev-parse", "--path-format=absolute", "--git-common-dir"], candidateWorkspace),
    run("git", ["rev-parse", "--path-format=absolute", "--git-common-dir"], directory),
  ]);
  if (head.code !== 0 || head.stdout.trim() !== sha || status.code !== 0 || status.stdout.trim()) {
    throw new Error("패키지 작업 공간이 정확한 깨끗한 후보 커밋이 아닙니다.");
  }
  if (candidateCommon.code !== 0 || packageCommon.code !== 0
    || await realpath(candidateCommon.stdout.trim()) !== await realpath(packageCommon.stdout.trim())) {
    throw new Error("패키지 작업 공간이 후보와 같은 Git 저장소에 등록되지 않았습니다.");
  }

  const sourceConfig = path.join(repo, ".www", "development.local.json");
  const configStat = await lstat(sourceConfig);
  if (!configStat.isFile() || configStat.isSymbolicLink()) throw new Error("로컬 개발 설정이 일반 파일이 아닙니다.");
  const localDirectory = path.join(directory, ".www");
  const targetConfig = path.join(localDirectory, "development.local.json");
  await mkdir(localDirectory, { recursive: true, mode: 0o700 });
  if (await isFile(targetConfig)) {
    if (!(await readFile(sourceConfig)).equals(await readFile(targetConfig))) {
      throw new Error("기존 패키지 작업 공간의 로컬 개발 설정이 현재 설정과 다릅니다.");
    }
  } else {
    await copyFile(sourceConfig, targetConfig, constants.COPYFILE_EXCL);
  }
  return directory;
}

export async function runFeedback(options: FeedbackOptions, dependencies: FeedbackDependencies = {}): Promise<FeedbackEvent> {
  const repo = await realpath(options.repo);
  const run = dependencies.execute ?? execute;
  const emit = dependencies.emit ?? (() => undefined);
  const sleep = dependencies.sleep ?? (milliseconds => new Promise(resolve => setTimeout(resolve, milliseconds)));
  const announce = (event: FeedbackEvent) => { emit(event); return event; };
  announce({ stage: "received", message: "피드백을 접수했습니다." });
  const blockBaseline = async (reason: string) => {
    const reportPath = await blockedReport(repo, options.requestId, options.request, reason);
    return announce({ stage: "blocked" as const, message: reason, reportPath, requiresApproval: true });
  };
  if (options.baseDirty) {
    return blockBaseline("현재 앱은 커밋되지 않은 미리보기에서 실행 중이므로 자동 업데이트 기준으로 사용할 수 없습니다.");
  }
  try {
    await validateRemote(repo, options.publish.remote, options.publish.repository, run);
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    return blockBaseline(reason);
  }
  const baselineStatus = await run("git", ["status", "--porcelain=v1", "--untracked-files=all"], repo);
  if (baselineStatus.code !== 0 || baselineStatus.stdout.trim()) {
    return blockBaseline("자동 수정 체크아웃에 확정되지 않은 변경이 있어 후보 생성을 중단했습니다.");
  }
  const advertised = await run(
    "git",
    ["ls-remote", "--heads", options.publish.remote, "refs/heads/main", "refs/heads/auto/www/*"],
    repo,
  );
  const remoteRefs = advertised.stdout.split(/\r?\n/).flatMap(line => {
    const match = /^([a-f0-9]{40})\t(refs\/heads\/(?:main|auto\/www\/[A-Za-z0-9._-]+))$/.exec(line);
    return match && match[1] === options.baseSha ? [match[2]] : [];
  });
  if (advertised.code !== 0 || !remoteRefs.length) {
    return blockBaseline("배포 커밋이 승인한 main 또는 자동 수정 후보 브랜치 계보에서 확인되지 않았습니다.");
  }
  const baseRef = remoteRefs.includes("refs/heads/main") ? "refs/heads/main" : [...remoteRefs].sort()[0];
  const trackingRef = `refs/remotes/${options.publish.remote}/${baseRef.slice("refs/heads/".length)}`;
  const fetched = await run(
    "git",
    ["fetch", "--no-tags", "--no-write-fetch-head", options.publish.remote, `+${baseRef}:${trackingRef}`],
    repo,
  );
  const resolvedBase = await run("git", ["rev-parse", "--verify", `${trackingRef}^{commit}`], repo);
  if (fetched.code !== 0 || resolvedBase.code !== 0 || resolvedBase.stdout.trim() !== options.baseSha) {
    return blockBaseline("허용된 원격 ref에서 배포 커밋을 고정하지 못했습니다.");
  }
  const preset = feedbackPreset(options.request);
  const localPreset = path.join(repo, ".www", "issue-loop.local.json");
  if (!preset && !(await isFile(localPreset))) {
    const reportPath = await blockedReport(repo, options.requestId, options.request, "재현 가능한 검증기가 등록되지 않았습니다.");
    return announce({ stage: "blocked", message: "HTML 보고서에서 필요한 검증 등록을 확인해 주세요.", reportPath, requiresApproval: true });
  }

  let writes: string[] = [];
  let result: JsonObject;
  try {
    announce({ stage: "reproducing", message: "격리된 작업 공간에서 기준선 증상을 재현합니다." });
    result = await withPreset(repo, preset, async configured => {
      writes = configured;
      return (dependencies.issueLoop ?? runIssueLoop)(
        {
          requestId: options.requestId, request: options.request, repo, isolated: true, direct: true, execute: true,
          baseCommit: options.baseSha, baseRemote: options.publish.remote, baseRef,
        },
        runTypedWorkflow,
      );
    });
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    const reportPath = await blockedReport(repo, options.requestId, options.request, reason);
    return announce({ stage: "blocked", message: reason, reportPath, requiresApproval: true });
  }

  const workspace = typeof result.workspace === "string" ? result.workspace : repo;
  const workId = typeof result.workId === "string" ? result.workId : undefined;
  const loop = object(result.loop) ? result.loop : {};
  const reportPath = workId ? await findFeedbackReport(workspace, workId) : null;
  if (loop.status !== "done") {
    const reason = typeof loop.reason === "string" ? loop.reason : "자동 수정이 완료되지 않았습니다.";
    const fallback = reportPath ?? await blockedReport(repo, options.requestId, options.request, reason);
    return announce({ stage: "blocked", message: reason, reportPath: fallback, workId, requiresApproval: true });
  }

  announce({ stage: "candidate", message: "검증된 수정 후보를 고정합니다.", workId, ...(reportPath ? { reportPath } : {}) });
  const status = await run("git", ["status", "--porcelain=v1", "-z", "--untracked-files=all"], workspace);
  if (status.code !== 0) throw new Error("수정 후보의 Git 상태를 확인하지 못했습니다.");
  const changed = changedPaths(status.stdout);
  const unexpected = changed.filter(file => !within(file, writes) && !file.startsWith("docs/work/"));
  if (unexpected.length) throw new Error(`허용 범위 밖 변경이 있습니다: ${unexpected.join(", ")}`);
  const candidates = changed.filter(file => within(file, writes));
  const commitMessage = `fix: WWW 피드백 ${digest(options.requestId).slice(0, 12)}`;
  let sha: string;
  let tree: string;
  if (!candidates.length) {
    const [subject, existingSha, existingTree, existingFiles] = await Promise.all([
      run("git", ["log", "-1", "--format=%s"], workspace),
      run("git", ["rev-parse", "HEAD"], workspace),
      run("git", ["rev-parse", "HEAD^{tree}"], workspace),
      run("git", ["diff-tree", "--no-commit-id", "--name-only", "-r", "-z", "HEAD"], workspace),
    ]);
    const files = existingFiles.stdout.split("\0").filter(Boolean);
    if (subject.code !== 0 || subject.stdout.trim() !== commitMessage || existingFiles.code !== 0
      || !files.length || files.some(file => !within(file, writes))) {
      const reason = "검증은 완료됐지만 게시할 새 제품 변경이 없어 명시적 no-op으로 중단했습니다.";
      const fallback = reportPath ?? await blockedReport(repo, options.requestId, options.request, reason);
      return announce({ stage: "blocked", message: reason, reportPath: fallback, workId, requiresApproval: true });
    }
    sha = existingSha.stdout.trim();
    tree = existingTree.stdout.trim();
  } else {
    if ((await run("git", ["add", "--", ...candidates], workspace)).code !== 0) throw new Error("제품 수정 후보를 고정하지 못했습니다.");
    const staged = await run("git", ["diff", "--cached", "--name-only", "-z"], workspace);
    const stagedFiles = staged.stdout.split("\0").filter(Boolean);
    if (staged.code !== 0 || stagedFiles.length !== candidates.length || stagedFiles.some(file => !candidates.includes(file))) {
      throw new Error("고정된 수정 후보가 허용한 파일과 다릅니다.");
    }
    const committed = await run("git", ["commit", "-m", commitMessage], workspace);
    if (committed.code !== 0) throw new Error(`수정 후보 커밋 실패: ${committed.stderr.trim()}`);
    sha = (await run("git", ["rev-parse", "HEAD"], workspace)).stdout.trim();
    tree = (await run("git", ["rev-parse", "HEAD^{tree}"], workspace)).stdout.trim();
  }
  if (!/^[a-f0-9]{40}$/.test(sha) || !/^[a-f0-9]{40}$/.test(tree)) throw new Error("후보 커밋 식별을 확인할 수 없습니다.");

  if (!options.publish.enabled) {
    const fallback = reportPath ?? await blockedReport(repo, options.requestId, options.request, "GitHub 후보 게시가 꺼져 있습니다.");
    return announce({ stage: "approval", message: "후보 게시를 켠 뒤 계속할 수 있습니다.", workId, reportPath: fallback, candidateSha: sha, requiresApproval: true });
  }
  await validateRemote(workspace, options.publish.remote, options.publish.repository, run);
  const branch = `auto/www/${digest(options.requestId).slice(0, 20)}`;
  const pushed = await run("git", ["push", options.publish.remote, `HEAD:refs/heads/${branch}`], workspace);
  if (pushed.code !== 0) throw new Error(`후보 브랜치 게시 실패: ${pushed.stderr.trim()}`);

  announce({ stage: "ci", message: "GitHub CI에서 후보 커밋을 확인합니다.", workId, candidateSha: sha });
  const workflow = await run("gh", ["api", "-H", "X-GitHub-Api-Version: 2026-03-10", `repos/${options.publish.repository}/actions/workflows/ci.yml`], workspace);
  const workflowMetadata = workflow.code === 0 ? lastJson(workflow.stdout) : {};
  const workflowId = workflowMetadata.id;
  if (!Number.isSafeInteger(workflowId) || workflowMetadata.path !== ".github/workflows/ci.yml") {
    throw new Error("신뢰한 ci.yml 워크플로 식별을 확인하지 못했습니다.");
  }
  const dispatch = await run(
    "gh",
    ["api", "--method", "POST", "-H", "X-GitHub-Api-Version: 2026-03-10", `repos/${options.publish.repository}/actions/workflows/ci.yml/dispatches`, "--input", "-"],
    workspace,
    JSON.stringify({ ref: "main", inputs: { candidate_sha: sha } }),
  );
  if (dispatch.code !== 0) throw new Error(`CI 시작 실패: ${dispatch.stderr.trim()}`);
  const dispatched = lastJson(dispatch.stdout);
  const runId = dispatched.workflow_run_id;
  let runUrl = typeof dispatched.html_url === "string" ? dispatched.html_url : undefined;
  if (!Number.isSafeInteger(runId)) throw new Error("CI 실행 ID를 확인할 수 없습니다.");
  const expectedRunUrl = `https://github.com/${options.publish.repository}/actions/runs/${runId}`;
  const deadline = Date.now() + (options.ciTimeoutMs ?? 2_700_000);
  for (;;) {
    const observed = await run("gh", ["api", "-H", "X-GitHub-Api-Version: 2026-03-10", `repos/${options.publish.repository}/actions/runs/${runId}`], workspace);
    if (observed.code !== 0) throw new Error("CI 상태 조회에 실패했습니다.");
    const state = lastJson(observed.stdout);
    if (state.workflow_id !== workflowId || state.path !== ".github/workflows/ci.yml" || state.event !== "workflow_dispatch") throw new Error("CI가 신뢰한 워크플로 실행이 아닙니다.");
    if (state.html_url !== expectedRunUrl) throw new Error("CI 실행 주소가 후보 커밋을 검증한 실행 ID와 다릅니다.");
    runUrl = expectedRunUrl;
    if (state.status === "completed") {
      if (state.conclusion !== "success") throw new Error(`CI 실패: ${String(state.conclusion)}`);
      break;
    }
    if (Date.now() >= deadline) throw new Error("CI 완료 대기 시간이 초과됐습니다.");
    await sleep(10_000);
  }
  const logs = await run("gh", ["run", "view", String(runId), "--repo", options.publish.repository, "--log"], workspace);
  if (logs.code !== 0 || !logs.stdout.includes(`WWW_VERIFIED_TREE ${sha} ${tree}`)
    || !logs.stdout.includes(`WWW_WINDOWS_PACKAGE ${sha} ${tree}`)) {
    throw new Error("CI 로그에서 macOS와 Windows의 후보 커밋·트리 검증 표식을 확인하지 못했습니다.");
  }

  announce({ stage: "packaging", message: "CI가 확인한 후보로 macOS 앱을 패키징합니다.", workId, candidateSha: sha, runUrl });
  const packageWorkspace = await preparePackageWorkspace(repo, workspace, options.requestId, sha, run);
  const installed = await run("npm", ["ci", "--prefer-offline"], packageWorkspace);
  if (installed.code !== 0) throw new Error(`패키지 작업 공간 의존성 준비 실패: ${installed.stderr.trim()}`);
  const packageCommand = options.packageCommand ?? { command: "npm", args: ["run", "release:preview"] };
  const packaged = await run(packageCommand.command, packageCommand.args, packageWorkspace);
  if (packaged.code !== 0) throw new Error(`로컬 패키징 실패: ${packaged.stderr.trim()}`);
  const artifact = lastJson(packaged.stdout);
  const packagePath = typeof artifact.appPath === "string" ? artifact.appPath : undefined;
  const zipPath = typeof artifact.zipPath === "string" ? artifact.zipPath : undefined;
  const manifestPath = typeof artifact.manifestPath === "string" ? artifact.manifestPath : undefined;
  for (const file of [zipPath, manifestPath]) {
    if (!file || !path.isAbsolute(file) || !file.startsWith(`${packageWorkspace}${path.sep}`)
      || !file.includes(`${path.sep}.www${path.sep}`)) {
      throw new Error("패키지 산출물은 깨끗한 패키지 작업 공간의 .www 아래 절대 경로여야 합니다.");
    }
    await access(file, constants.R_OK);
  }
  if (packagePath !== undefined) {
    if (!path.isAbsolute(packagePath) || !packagePath.startsWith(`${packageWorkspace}${path.sep}`)
      || !packagePath.includes(`${path.sep}.www${path.sep}`)) {
      throw new Error("앱 산출물은 깨끗한 패키지 작업 공간의 .www 아래 절대 경로여야 합니다.");
    }
    await access(packagePath, constants.R_OK);
  }
  const observedDigest = createHash("sha256").update(await readFile(zipPath!)).digest("hex");
  const manifest: unknown = JSON.parse(await readFile(manifestPath!, "utf8"));
  if (!object(manifest) || manifest.commit !== sha || manifest.dirty !== false || !Array.isArray(manifest.files)) {
    throw new Error("매니페스트가 CI를 통과한 깨끗한 후보 커밋을 가리키지 않습니다.");
  }
  const zipName = path.basename(zipPath!);
  const zipEntry = manifest.files.find(entry => object(entry) && entry.name === zipName);
  if (!object(zipEntry) || zipEntry.sha256 !== observedDigest) {
    throw new Error("매니페스트에서 ZIP 산출물의 SHA-256을 확인하지 못했습니다.");
  }
  const approvalReport = options.applyMode === "approval"
    ? await feedbackApprovalReport(repo, {
      requestId: options.requestId, request: options.request, candidateSha: sha,
      runUrl: runUrl ?? "", digest: observedDigest, officialReport: reportPath,
    })
    : reportPath;
  return announce({
    stage: "ready", message: options.applyMode === "approval" ? "검증된 앱 후보가 준비됐으며 적용 승인을 기다립니다." : "검증된 앱 후보가 준비됐습니다.",
    workId, ...(approvalReport ? { reportPath: approvalReport } : {}),
    candidateSha: sha, runUrl, packagePath, zipPath, manifestPath, digest: observedDigest,
    requiresApproval: options.applyMode === "approval",
  });
}
