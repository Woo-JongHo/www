/**
 * @architecture arch.development.execution
 * @implements RESP-DEVELOPMENT-EXECUTION
 */
import { spawnSync } from "node:child_process";
import { lstatSync, mkdirSync, readFileSync, realpathSync } from "node:fs";
import path from "node:path";

export type FeedbackVerifierScenario = "finder-codex" | "chat-live" | "final-report" | "right-activity";
export type ChatProbeResult = "passed" | "symptom" | "infrastructure";

const chatScenarios: Record<Exclude<FeedbackVerifierScenario, "finder-codex">, string> = {
  "chat-live": "--steer-only",
  "final-report": "--work-flow-only",
  "right-activity": "--activity-sidebar-only",
};
const expectedScopes: Record<Exclude<FeedbackVerifierScenario, "finder-codex">, string> = {
  "chat-live": "steer-only",
  "final-report": "work-flow-only",
  "right-activity": "activity-sidebar-only",
};
const infrastructureFailure = /(?:ENOENT|EACCES|spawnSync|Electron 조기 종료|Electron debugger|debugger WebSocket|검사용 포트|timed? ?out|시간 초과|SIG(?:KILL|TERM)|Cannot find (?:module|package)|node_modules|dist\/main\.js)/i;

function regularFile(file: string): boolean {
  try {
    const stat = lstatSync(file);
    return stat.isFile() && !stat.isSymbolicLink();
  } catch {
    return false;
  }
}

function verifiedProbeSummary(output: string, repo: string, expectedScope: string): boolean {
  for (const line of output.trim().split("\n").reverse()) {
    try {
      const announced: unknown = JSON.parse(line);
      if (typeof announced !== "object" || announced === null || Array.isArray(announced)
        || !("evidence" in announced) || typeof announced.evidence !== "string") continue;
      const evidenceRoot = realpathSync(path.join(repo, ".www", "evidence")) + path.sep;
      const directory = realpathSync(path.resolve(repo, announced.evidence));
      const summaryFile = path.join(directory, "summary.json");
      if (!directory.startsWith(evidenceRoot) || !regularFile(summaryFile)) return false;
      const summary: unknown = JSON.parse(readFileSync(summaryFile, "utf8"));
      return typeof summary === "object" && summary !== null && !Array.isArray(summary)
        && "result" in summary && summary.result === "passed"
        && "scope" in summary && summary.scope === expectedScope;
    } catch {
      continue;
    }
  }
  return false;
}

export function classifyChatProbeFailure(output: string, error: Error | undefined, signal: NodeJS.Signals | null): ChatProbeResult {
  if (error || signal || infrastructureFailure.test(output)) return "infrastructure";
  const symptom = /^(?:Error: )?(?:화면 조건 실패:|Steer 실제 stdio 중복\/같은턴 경계 오류)/m;
  return symptom.test(output) ? "symptom" : "infrastructure";
}

export async function verifyFinderCodex(): Promise<boolean> {
  const repo = path.resolve(path.dirname(import.meta.filename), "../..");
  const program = [
    'import { constants } from "node:fs";',
    'import { access } from "node:fs/promises";',
    'import path from "node:path";',
    'import { resolveNativeCodex } from "./src/codex/main/native-command.ts";',
    'process.env.PATH = "/usr/bin:/bin:/usr/sbin:/sbin";',
    'const command = resolveNativeCodex();',
    'if (!path.isAbsolute(command)) process.exit(7);',
    'await access(command, constants.X_OK);',
  ].join("\n");
  const result = spawnSync("bun", ["--eval", program], {
    cwd: repo,
    encoding: "utf8",
    env: process.env,
    timeout: 15_000,
  });
  return result.status === 0 && result.error === undefined && result.signal === null;
}

export async function verifyChatScenario(scenario: Exclude<FeedbackVerifierScenario, "finder-codex">): Promise<ChatProbeResult> {
  const repo = path.resolve(path.dirname(import.meta.filename), "../..");
  const script = path.join(repo, "scripts", "verify-chat.ts");
  const flag = chatScenarios[scenario];
  const source = regularFile(script) ? readFileSync(script, "utf8") : "";
  const declared = new RegExp(`process\\.argv\\.includes\\((?:["'])${flag}(?:["'])\\)`).test(source);
  const required = [
    script,
    path.join(repo, "test", "fixtures", "chat-ui-app-server.ts"),
    path.join(repo, "node_modules", "electron", "dist", "Electron.app", "Contents", "MacOS", "Electron"),
  ];
  if (!declared || required.some(file => !regularFile(file))) {
    process.stderr.write(`고정 Electron 시나리오 실행 조건을 확인하지 못했습니다: ${scenario}\n`);
    return "infrastructure";
  }
  for (const name of ["check:architecture", "build"]) {
    const preparation = spawnSync("npm", ["run", name], { cwd: repo, encoding: "utf8", timeout: 90_000 });
    if (preparation.status !== 0 || preparation.error || preparation.signal) {
      process.stderr.write(`고정 Electron 시나리오 빌드 준비 실패: ${name}\n${preparation.stderr ?? ""}`);
      return "infrastructure";
    }
  }
  if (!regularFile(path.join(repo, "dist", "main.js"))) return "infrastructure";
  mkdirSync(path.join(repo, ".www", "evidence"), { recursive: true });
  const result = spawnSync(process.execPath, [script, flag], {
    cwd: repo,
    encoding: "utf8",
    env: process.env,
    timeout: 240_000,
    maxBuffer: 16 * 1024 * 1024,
  });
  const output = `${result.stdout ?? ""}\n${result.stderr ?? ""}`;
  if (result.status === 0 && result.error === undefined && result.signal === null) {
    if (verifiedProbeSummary(output, repo, expectedScopes[scenario])) return "passed";
    process.stderr.write(`고정 Electron 시나리오의 scope 증거를 확인하지 못했습니다: ${scenario}\n`);
    return "infrastructure";
  }

  const evidence = /증거:\s*([^\r\n]+)/.exec(output)?.[1]?.trim();
  let failure = "";
  if (evidence) {
    try {
      const evidenceRoot = realpathSync(path.join(repo, ".www", "evidence")) + path.sep;
      const directory = realpathSync(path.resolve(repo, evidence));
      const failureFile = path.join(directory, "failure.txt");
      if (directory.startsWith(evidenceRoot) && regularFile(failureFile)) failure = readFileSync(failureFile, "utf8");
    } catch {
      failure = "";
    }
  }
  const classified = failure
    ? classifyChatProbeFailure(`${output}\n${failure}`, result.error, result.signal)
    : "infrastructure";
  process.stderr.write(`고정 Electron 시나리오 ${scenario}: ${classified}\n${failure || output.slice(-4_096)}\n`);
  return classified;
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(import.meta.filename)) {
  const scenario = process.argv[2] as FeedbackVerifierScenario | undefined;
  if (!scenario || (!(scenario in chatScenarios) && scenario !== "finder-codex")) {
    throw new Error("지원하지 않는 피드백 검증 시나리오입니다.");
  }
  if (scenario === "finder-codex") {
    const result = await verifyFinderCodex() ? "passed" : "symptom";
    process.stdout.write(JSON.stringify({ scenario, result }) + "\n");
    if (result === "symptom") process.exitCode = 7;
  } else {
    const result = await verifyChatScenario(scenario);
    process.stdout.write(JSON.stringify({ scenario, result }) + "\n");
    if (result === "symptom") process.exitCode = 7;
    else if (result === "infrastructure") process.exitCode = 8;
  }
}
