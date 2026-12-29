import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { constants, promises as fs } from "node:fs";
import path from "node:path";
import { StringDecoder } from "node:string_decoder";
import { fileURLToPath } from "node:url";
import { createOutputSpool } from "../workflow/adapters/gjc.ts";
import { resolveExecutionEnvironment } from "../workflow/evidence.ts";
import { fixedChildEnvironment } from "./environment.ts";
import type { WorkExecutionHost } from "../workflow/lock.ts";
import { captureDirectorySnapshot, copyDirectorySnapshot } from "./snapshot.ts";

export interface CheckCommand { id: string; command: string; args: string[]; expectedTestIds?: string[]; subjectPaths?: string[]; verifierPaths?: string[] }
export interface EvaluationCase { id: string; input: string; expected: string }
export interface EvaluationPlan {
  cases: EvaluationCase[];
  checks: CheckCommand[];
  environment?: { toolsDirectory?: string; npmCache?: string };
}
const defaultSearchPath = "/usr/bin:/bin";

export function evaluationSearchPath(toolsDirectory: string | undefined): string {
  const inherited = process.env.PATH ?? defaultSearchPath;
  return toolsDirectory ? `${toolsDirectory}${path.delimiter}${inherited}` : inherited;
}
export interface CheckObservation {
  checkId: string;
  caseId: string | null;
  target?: "candidate" | "baseline";
  command: string;
  args: string[];
  startedAt: number;
  durationMs: number;
  code: number | null;
  signal: string | null;
  candidateDigest: string;
  testCount: number | null;
  passed: boolean;
  reason: string | null;
  stdout: string;
  stderr: string;
  stdoutDigest: string;
  stderrDigest: string;
}

interface EvaluationInvocation {
  command: string;
  args: string[];
  searchPath: string;
  preloads: string[];
}

export function evaluationCommand(check: CheckCommand, searchPath = evaluationSearchPath(undefined)): EvaluationInvocation | null {
  let command = check.command;
  let args = check.args;
  let nodeOptions = process.env.NODE_OPTIONS ?? "";
  if (path.basename(command) === "env") {
    let index = 0;
    while (index < args.length) {
      const arg = args[index];
      if (arg === "--") { index += 1; break; }
      if (arg === "-i" || arg === "--ignore-environment" || /^--unset=[A-Za-z_][A-Za-z0-9_]*$/.test(arg)) {
        if (arg === "-i" || arg === "--ignore-environment" || arg === "--unset=PATH") searchPath = defaultSearchPath;
        if (arg === "-i" || arg === "--ignore-environment" || arg === "--unset=NODE_OPTIONS") nodeOptions = "";
        index += 1;
        continue;
      }
      if (arg === "-u" || arg === "--unset") {
        if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(args[index + 1] ?? "")) return null;
        if (args[index + 1] === "PATH") searchPath = defaultSearchPath;
        if (args[index + 1] === "NODE_OPTIONS") nodeOptions = "";
        index += 2;
        continue;
      }
      if (arg.startsWith("-")) return null;
      break;
    }
    while (index < args.length && /^[A-Za-z_][A-Za-z0-9_]*=/.test(args[index])) {
      const assignment = args[index];
      if (assignment.startsWith("PATH=")) searchPath = assignment.slice("PATH=".length);
      if (assignment.startsWith("NODE_OPTIONS=")) nodeOptions = assignment.slice("NODE_OPTIONS=".length);
      index += 1;
    }
    command = args[index] ?? "";
    if (!command || path.basename(command) === "env") return null;
    args = args.slice(index + 1);
  }
  const runner = path.basename(command);
  const nodeOptionArgs = runner === "node" ? splitNodeOptions(nodeOptions) : [];
  const preloads = runner === "node" || runner === "bun" ? preloadPaths([...nodeOptionArgs, ...args]) : [];
  return { command, args, searchPath, preloads };
}

export function evaluationArgumentValue(argument: string): string {
  return /^--[a-zA-Z0-9-]+=/.test(argument) ? argument.slice(argument.indexOf("=") + 1) : argument;
}

/** 제품 경로는 변경 불가능한 검사 코드에 전달하는 입력으로 선언한다. */
export function assertEvaluationSubjectRoles(check: CheckCommand, invocation: EvaluationInvocation): void {
  const subjects = check.subjectPaths ?? [];
  if (!subjects.length) return;
  const matches = (argument: string, relative: string) => {
    const value = evaluationArgumentValue(argument);
    return value === relative || value === `./${relative}`;
  };
  const runner = path.basename(invocation.command);
  const [entry, inlineCode] = invocation.args;
  const interpreter = /^(?:node|bun|python(?:3(?:\.\d+)?)?)$/.test(runner);
  const inlineFlag = runner === "node" || runner === "bun" ? "-e" : "-c";
  const verifiers = check.verifierPaths ?? [];
  let operands: string[] = [];
  if (interpreter && entry === inlineFlag && inlineCode) operands = invocation.args.slice(2);
  else if (interpreter && entry && !entry.startsWith("-") && verifiers.some(verifier => matches(entry, verifier))) operands = invocation.args.slice(1);
  else if (invocation.command.includes("/") && verifiers.some(verifier => matches(invocation.command, verifier))) operands = invocation.args;
  const protectedInputs = [check.command, invocation.command, ...invocation.preloads];
  if (subjects.some(subject => !operands.some(operand => matches(operand, subject))
    || protectedInputs.some(input => matches(input, subject)))) {
    throw new Error("제품 경로는 동결된 인라인 검사나 선언한 검사기 파일의 입력 인자로만 지정할 수 있습니다.");
  }
}

function splitNodeOptions(options: string): string[] {
  const tokens = options.match(/(?:[^\s"\\]|\\.|"(?:[^"\\]|\\.)*")+/g) ?? [];
  // Windows 절대경로의 `\\`는 shell escape가 아니다. quote와 backslash만 unescape한다.
  return tokens.map(token => token.replace(/"((?:[^"\\]|\\.)*)"/g, "$1").replace(/\\(["\\])/g, "$1"));
}

function preloadPaths(args: string[]): string[] {
  const paths: string[] = [];
  for (let index = 0; index < args.length; index += 1) {
    if (args[index] === "--") break;
    const match = args[index].match(/^(?:--preload|--require|--import|--loader|--experimental-loader|-r)(?:=(.+))?$/);
    if (match) {
      const argument = match[1] ?? args[++index];
      if (argument) paths.push(argument);
    } else if (args[index].startsWith("-r") && args[index].length > 2) {
      paths.push(args[index].slice(2));
    }
  }
  return paths;
}

export function bunTestCommand(check: CheckCommand): boolean | null {
  const invocation = evaluationCommand(check);
  if (!invocation) return null;
  const { command, args } = invocation;
  return path.basename(command) === "bun" && (args[0] === "test" || args[0] === "run" && args[1] === "check");
}

const packageDirectoryOption = /^(?:--prefix|--cwd|--dir|-C)(?:=(.*))?$/;
const packageWorkspaceOption = /^(?:--workspace|--workspaces|--filter|--recursive|-w|-ws|-F|-r)(?:=|$)/;
const packageValueOption = /^(?:--prefix|--cwd|--dir|-C|--workspace|--filter|-w|-F|--loglevel|--script-shell|--registry|--cache|--userconfig|--globalconfig|--package|-p|--call|-c)$/;

function packagePositionals(args: readonly string[]): { arg: string; index: number }[] {
  const positionals: { arg: string; index: number }[] = [];
  for (let index = 0; index < args.length; index++) {
    const arg = args[index];
    if (arg === "--") break;
    if (packageValueOption.test(arg)) index++;
    else if (!arg.startsWith("-")) positionals.push({ arg, index });
  }
  return positionals;
}

function packageScriptNames({ command, args }: Pick<CheckCommand, "command" | "args">): string[] {
  const runner = path.basename(command);
  if (!["npm", "pnpm", "yarn", "bun"].includes(runner)) return [];
  const testActions = runner === "npm" ? ["test", "t", "tst"] : runner === "bun" ? [] : ["test"];
  const scriptActions = runner === "npm" ? ["run", "run-script"] : ["run"];
  const [action, name] = packagePositionals(args).map(part => part.arg);
  if (testActions.includes(action)) return ["test"];
  if (!scriptActions.includes(action) || !name) return [];
  if (runner === "bun" && /^(?:\.\.?\/|\/)/.test(name)) return [];
  return [name];
}

function packageExecutable(invocation: Pick<CheckCommand, "command" | "args">): Pick<CheckCommand, "command" | "args"> {
  let { command, args } = invocation;
  for (;;) {
    const runner = path.basename(command);
    const positionals = packagePositionals(args);
    const isLauncher = runner === "npx" || runner === "bunx";
    const isExec = ["npm", "pnpm", "yarn"].includes(runner)
      && (positionals[0]?.arg === "exec" || runner === "npm" && positionals[0]?.arg === "x");
    if (!isLauncher && !isExec) return { command, args };
    const boundary = args.indexOf("--");
    const index = positionals[isLauncher ? 0 : 1]?.index ?? (boundary < 0 ? args.length : boundary + 1);
    const wrapper = args.slice(0, index);
    if (wrapper.some(arg => /^(?:--call|-c)(?:=|$)/.test(arg) || packageDirectoryOption.test(arg) || packageWorkspaceOption.test(arg))) {
      throw new Error("패키지 실행기의 검사 명령과 작업 경로를 확정할 수 없습니다. 테스트 명령을 평가의 checks에 직접 지정하세요.");
    }
    if (!args[index]) return { command, args };
    command = args[index];
    args = args.slice(index + 1);
  }
}

interface PackageInspection {
  root: string;
  active: Set<string>;
  counts: Map<string, number>;
}

interface PackageManifest {
  name?: string;
  scripts?: unknown;
  workspaces?: string[] | { packages?: string[] };
}

async function readPackageManifest(file: string): Promise<PackageManifest | null> {
  if (await fs.realpath(file) !== file) throw new Error("패키지 검사 스크립트 경로가 변경됐습니다.");
  return JSON.parse(await fs.readFile(file, "utf8"));
}

async function inspectNpmWorkspaces(directory: string, options: readonly string[], scriptNames: readonly string[], inspection: PackageInspection): Promise<number> {
  const file = path.join(directory, "package.json");
  const root = await readPackageManifest(file);
  const declaration = Array.isArray(root?.workspaces) ? root.workspaces : root?.workspaces?.packages ?? [];
  if (!Array.isArray(declaration) || !declaration.every(pattern => typeof pattern === "string")) throw new Error("npm 워크스페이스 경로를 확인할 수 없습니다.");
  const patterns = declaration.map((pattern, index) => {
    const negation = pattern.match(/^!+/)?.[0] ?? "";
    return { index, excluded: negation.length % 2 === 1, pattern: pattern.slice(negation.length).replace(/^\.?\/+|\/+$/g, "") };
  });
  const included = patterns.filter(entry => !entry.excluded);
  const excluded = patterns.filter(entry => entry.excluded && !included.some(candidate =>
    candidate.index > entry.index && path.matchesGlob(candidate.pattern, entry.pattern)));
  const selectors: string[] = [];
  const includeRoot = options.includes("--include-workspace-root") || options.includes("--include-workspace-root=true");
  for (const [index, option] of options.entries()) {
    const workspace = option.match(/^(?:--workspace|-w)(?:=(.+))?$/);
    if (!workspace) continue;
    const selector = workspace[1] ?? options[index + 1];
    if (!selector || selector.startsWith("-")) throw new Error("npm 워크스페이스 선택을 확인할 수 없습니다.");
    selectors.push(selector);
  }
  let count = includeRoot ? await assertPackageScripts(file, root?.scripts, scriptNames, inspection) : 0;
  for await (const relativeFile of fs.glob("**/package.json", { cwd: directory, exclude: ["**/node_modules", "**/.git", "**/.www"] })) {
    const relativeDirectory = path.dirname(relativeFile);
    if (relativeDirectory === "." || !included.some(entry => path.matchesGlob(relativeDirectory, entry.pattern))) continue;
    if (excluded.some(entry => path.matchesGlob(relativeDirectory, entry.pattern))) continue;
    const manifest = path.join(directory, relativeFile);
    const value = await readPackageManifest(manifest);
    const name = value?.name ?? path.basename(relativeDirectory);
    const selected = !selectors.length || selectors.some(selector =>
      selector === name || path.resolve(directory, selector) === path.dirname(manifest)
      || path.matchesGlob(relativeDirectory, path.posix.join(selector, "*")));
    if (selected) count += await assertPackageScripts(manifest, value?.scripts, scriptNames, inspection);
  }
  return Math.max(scriptNames[0] === "test" ? 1 : 0, count);
}

async function assertPackageTestSelection(directory: string, args: readonly string[], scriptNames: readonly string[], runner: string, inspection: PackageInspection): Promise<number> {
  const separator = args.indexOf("--");
  const options = separator < 0 ? args : args.slice(0, separator);
  const initialDirectory = directory;
  for (let index = 0; index < options.length; index++) {
    const option = options[index].match(packageDirectoryOption);
    if (!option) continue;
    const value = option[1] ?? options[++index];
    if (!value || value.startsWith("-")) throw new Error("패키지 검사 경로를 확인할 수 없습니다.");
    directory = path.resolve(initialDirectory, value);
  }
  const relative = path.relative(inspection.root, directory);
  if (relative === ".." || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative) || await fs.realpath(directory) !== directory) {
    throw new Error("패키지 검사는 프로젝트 내부의 스크립트를 사용해야 합니다.");
  }
  const manifests = new Set([path.join(directory, "package.json")]);
  const selectsWorkspaces = options.some(arg => packageWorkspaceOption.test(arg) && arg !== "--workspaces=false");
  if (runner === "npm" && selectsWorkspaces) {
    return inspectNpmWorkspaces(directory, options, scriptNames, inspection);
  }
  if (selectsWorkspaces) {
    for await (const file of fs.glob("**/package.json", { cwd: directory, exclude: ["**/node_modules", "**/.git", "**/.www"] })) {
      manifests.add(path.join(directory, file));
    }
  }
  let expected = scriptNames[0] === "test" ? 1 : 0;
  let countedWorkspaces = 0;
  for (const manifest of manifests) {
    let value;
    try {
      value = await readPackageManifest(manifest);
    } catch (error) {
      if (!(error instanceof Error && "code" in error && error.code === "ENOENT") || runner !== "bun") throw error;
      const entry = path.resolve(directory, scriptNames[0] ?? "");
      if (path.dirname(entry) === directory && (await fs.lstat(entry).catch(() => null))?.isFile()) continue;
      throw error;
    }
    const count = await assertPackageScripts(manifest, value?.scripts, scriptNames, inspection);
    if (count > 0) countedWorkspaces += 1;
    if (selectsWorkspaces && countedWorkspaces > 1) throw new Error("워크스페이스별 검사 요약을 확정할 수 없습니다. 패키지 검사를 평가의 checks에 직접 지정하세요.");
    expected = Math.max(expected, count);
  }
  return expected;
}

async function assertPackageScripts(manifest: string, scripts: unknown, scriptNames: readonly string[], inspection: PackageInspection): Promise<number> {
  if (!scripts || typeof scripts !== "object") return 0;
  const byName = scripts as Record<string, unknown>;
  const selected = scriptNames.filter(name => Object.hasOwn(byName, name));
  let expected = 0;
  for (const name of selected) {
    let count = 0;
    for (const step of [`pre${name}`, name, `post${name}`]) count += await inspectPackageScript(manifest, byName, step, inspection);
    expected = Math.max(expected, count);
  }
  return selected.length > 1 ? Math.min(expected, 1) : expected;
}

type ShellCondition = "always" | "success" | "failure";

function* packageScriptCommands(script: string): Generator<{ source: string; when: ShellCondition }> {
  let start = 0;
  let when: ShellCondition = "always";
  // 인용되거나 이스케이프된 문자는 셸 명령을 나누지 않는다.
  for (const token of script.matchAll(/"(?:[^"\\]|\\[\s\S])*"|'[^']*'|\\[\s\S]|\|\||&&|[;\n]/g)) {
    const [operator] = token;
    if (operator !== "||" && operator !== "&&" && operator !== ";" && operator !== "\n") continue;
    const source = script.slice(start, token.index).trim();
    if (source) yield { source, when };
    if (source || operator !== "\n") when = operator === "&&" ? "success" : operator === "||" ? "failure" : "always";
    start = token.index + operator.length;
  }
  const source = script.slice(start).trim();
  if (source) yield { source, when };
}

interface ShellTestSequence {
  minimum: number;
  hasTest: boolean;
  hasControlFlow: boolean;
  hasAmbiguousTestFallback: boolean;
  canMaskTestFailure: boolean;
}

function obscuresTestResult(source: string): boolean {
  // 인용은 건너뛴다. 파이프와 백그라운드 실행은 종료값을, 출력 재지정은 원문을 가릴 수 있다.
  const operators = source.matchAll(/"(?:[^"\\]|\\[\s\S])*"|'[^']*'|\\[\s\S]|[|&>]/g);
  return [...operators].some(([token]) => token === "|" || token === "&" || token === ">");
}

async function inspectShellTestSequence(manifest: string, byName: Record<string, unknown>, script: string, inspection: PackageInspection): Promise<ShellTestSequence> {
  // 각 분기에서 그 종료 상태에 도달할 때까지 필요한 최소 검사 횟수를 추적한다.
  let success = 0;
  let failure = Infinity;
  let hasTest = false;
  let hasControlFlow = false;
  let earlierTestInList = false;
  let choosesTestFallback = false;
  let hasAmbiguousTestFallback = false;
  let canMaskTestFailure = false;
  for (const { source, when } of packageScriptCommands(script)) {
    const count = await inspectPackageCommand(manifest, byName, source, inspection);
    canMaskTestFailure ||= (hasTest && when !== "success") || (count > 0 && obscuresTestResult(source));
    hasTest ||= count > 0;
    hasControlFlow ||= /^(?:[({]\s*)*(?:if|case|for|while|until|select)\b/.test(source);
    if (when === "always") {
      earlierTestInList = false;
      choosesTestFallback = false;
    } else if (when === "failure" && earlierTestInList && Number.isFinite(success) && Number.isFinite(failure)) {
      choosesTestFallback = true;
    }
    // 대체 검사의 요약 하나로는 앞 검사의 실행 결과를 확인할 수 없다.
    const canSkip = when === "success" ? Number.isFinite(failure) : when === "failure" && Number.isFinite(success);
    hasAmbiguousTestFallback ||= count > 0 && choosesTestFallback && canSkip;
    earlierTestInList ||= count > 0;
    const executed = (when === "success" ? success : when === "failure" ? failure : Math.min(success, failure)) + count;
    const skippedSuccess = when === "failure" ? success : Infinity;
    const skippedFailure = when === "success" ? failure : Infinity;
    success = source === "false" ? skippedSuccess : Math.min(executed, skippedSuccess);
    failure = source === "true" || source === ":" ? skippedFailure : Math.min(executed, skippedFailure);
  }
  return { minimum: Number.isFinite(success) ? success : 0, hasTest, hasControlFlow, hasAmbiguousTestFallback, canMaskTestFailure };
}

function assertObservableTestSequence(sequence: ShellTestSequence, label: string, requiresTests = false): void {
  if (sequence.hasControlFlow && (sequence.hasTest || requiresTests) || sequence.hasAmbiguousTestFallback) {
    throw new Error(`${label}의 제어 흐름에서 필요한 검사 요약을 확정할 수 없습니다. 테스트 명령을 평가의 checks에 직접 지정하세요.`);
  }
  if (sequence.canMaskTestFailure) {
    throw new Error(`${label}에서 개별 검사의 종료 상태 또는 출력 원문을 확정할 수 없습니다. 테스트 명령을 평가의 checks에 직접 지정하세요.`);
  }
}

async function inspectPackageScript(manifest: string, byName: Record<string, unknown>, name: string, inspection: PackageInspection): Promise<number> {
  const script = Object.hasOwn(byName, name) ? byName[name] : undefined;
  if (typeof script !== "string") return 0;
  const key = JSON.stringify([manifest, name]);
  const previous = inspection.counts.get(key);
  if (previous !== undefined) return previous;
  if (inspection.active.has(key)) return 0;
  inspection.active.add(key);
  try {
    if (/(?:^|[\s"';&|()])--(?:test-)?only(?=$|[\s"';&|()=])/.test(script)) {
      throw new Error(`패키지 스크립트 ${name}에서 전용 표시로 실행할 검사 대상을 바꿀 수 없습니다.`);
    }
    const sequence = await inspectShellTestSequence(manifest, byName, script, inspection);
    assertObservableTestSequence(sequence, `패키지 스크립트 ${name}`, name === "test");
    const expected = Math.max(name === "test" ? 1 : 0, sequence.minimum);
    inspection.counts.set(key, expected);
    return expected;
  } finally {
    inspection.active.delete(key);
  }
}

const packageRunnerName = "(?:node|npm|pnpm|yarn|bun|npx|bunx)";
const dynamicShellExecutable = String.raw`(?:"?\$\([^()\r\n]*\)"?|"?\$(?:\{[^{}\r\n]+\}|[A-Za-z_]\w*)"?|\x60[^\x60\r\n]*\x60)`;
function shellExecutablePattern(name: string): string {
  return String.raw`(?:(?:(?:[^\s"'\\;&|()]|\\.)*\/)?${name}|"(?:[^"\r\n]*\/)?${name}"|'(?:[^'\r\n]*\/)?${name}'|${dynamicShellExecutable})`;
}

const packageRunnerInvocation = new RegExp(
  String.raw`(?:^|[\s;&|()])(${shellExecutablePattern(packageRunnerName)})[ \t]+([^;&|()\r\n]+)`,
  "g",
);
const packageRunnerLookup = new RegExp(
  String.raw`(["]?)\$\([ \t]*(?:command[ \t]+-v|which|type[ \t]+-P)[ \t]+(["']?)(${packageRunnerName})\2[ \t]*\)\1`,
  "g",
);
const posixShellName = "(?:sh|bash|dash|zsh|ksh)";
const inlineShellInvocation = new RegExp(
  String.raw`(?:^|[\s;&|()])${shellExecutablePattern(posixShellName)}[ \t]+(?:-[a-zA-Z]+[ \t]+|--[a-zA-Z][\w-]*[ \t]+)*?-[a-zA-Z]*c[a-zA-Z]*[ \t]+((?:[^\s"'\\;&|()]|\\[\s\S]|"(?:[^"\\]|\\[\s\S])*"|'[^']*')+)`,
  "g",
);
const shellFileInvocation = new RegExp(
  String.raw`(?:^|[\s;&|()])(${shellExecutablePattern(posixShellName)})[ \t]+([^;&|()\r\n]+)`,
  "g",
);
const isPosixShell = new RegExp(`^${posixShellName}$`);

function hasShellExpansion(source: string): boolean {
  const fragments = source.match(/'[^']*'|"(?:[^"\\]|\\[\s\S])*"|\\[\s\S]|[^"'\\]+/g) ?? [];
  return fragments.some(fragment => !fragment.startsWith("'") && !fragment.startsWith("\\")
    && /(?:\$(?=[\w{(#$@!?*\-])|\x60)/.test(fragment.replace(/\\[\s\S]/g, "")));
}

async function inspectPackageCommand(manifest: string, byName: Record<string, unknown>, source: string, inspection: PackageInspection): Promise<number> {
  const shells: string[] = [];
  const opaqueShellError = "패키지 스크립트에서 실행할 셸 명령을 확정할 수 없습니다. 테스트 명령을 평가의 checks에 직접 지정하세요.";
  const shellFree = source.replace(inlineShellInvocation, (_invocation, argument: string) => {
    const code = argument.replace(/'([^']*)'|"((?:[^"\\]|\\[\s\S])*)"|\\([\s\S])/g,
      (_token, single: string | undefined, double: string | undefined, escaped: string | undefined) => single ?? double ?? escaped ?? "");
    if (hasShellExpansion(argument) || hasShellExpansion(code)) throw new Error(opaqueShellError);
    shells.push(code);
    return " ";
  });
  if (/(?:^|[|&()]\s*)(?:builtin[ \t]+)?(?:eval|source|\.)(?:\s|$)/.test(shellFree)) throw new Error(opaqueShellError);
  for (const [, executable, command] of shellFree.matchAll(shellFileInvocation)) {
    const runner = path.basename(executable.replace(/^(["'])(.*)\1$/, "$2"));
    if (!isPosixShell.test(runner) && !/\.sh(?:[\s"']|$)/.test(command)) continue;
    const words = command.trim().split(/\s+/);
    const argument = words.findIndex(word => !word.startsWith("-"));
    const options = argument < 0 ? words : words.slice(0, argument);
    if (!options.some(arg => arg === "--noexec" || /^-[a-zA-Z]*n[a-zA-Z]*$/.test(arg))) throw new Error(opaqueShellError);
  }
  let count = 0;
  for (const shell of shells) {
    const sequence = await inspectShellTestSequence(manifest, byName, shell, inspection);
    assertObservableTestSequence(sequence, "패키지 스크립트의 중첩 셸");
    count += sequence.minimum;
  }
  const commands = shellFree.replace(packageRunnerLookup, "$3");
  for (const delegate of commands.matchAll(packageRunnerInvocation)) {
    const [, executable, commandArguments] = delegate;
    const tokens = commandArguments.match(/"[^"]*"|'[^']*'|[^\s]+/g) ?? [];
    const rawArgs = tokens.map(token => token.replace(/^(["'])(.*)\1$/, "$2"));
    const { command, args } = packageExecutable({ command: executable.replace(/^(["'])(.*)\1$/, "$2"), args: rawArgs });
    const runner = path.basename(command);
    const dynamic = /^[$\x60]/.test(command);
    const nodeTest = (runner === "node" || dynamic) && args.includes("--test");
    const explicitTest = (runner === "bun" || dynamic) && args[0] === "test";
    if (dynamic && (nodeTest || explicitTest)) {
      throw new Error("패키지 스크립트에서 실행할 테스트 프로그램을 확정할 수 없습니다. 테스트 명령을 평가의 checks에 직접 지정하세요.");
    }
    if (nodeTest || explicitTest) count += 1;
    const candidates = packageScriptNames({ command: runner, args });
    if (!candidates.length) continue;
    if (tokens.some((token, index) => candidates.includes(rawArgs[index]) && hasShellExpansion(token))) {
      throw new Error("위임할 패키지 스크립트 이름을 확정할 수 없습니다. 테스트 명령을 평가의 checks에 직접 지정하세요.");
    }
    const boundary = args.indexOf("--");
    const options = boundary < 0 ? args : args.slice(0, boundary);
    if (options.some(arg => packageDirectoryOption.test(arg) || packageWorkspaceOption.test(arg))) {
      count += await assertPackageTestSelection(path.dirname(manifest), args, candidates, runner, inspection);
      continue;
    }
    const names = candidates.filter(arg => Object.hasOwn(byName, arg));
    // 옵션이나 변수 때문에 위임 대상을 특정할 수 없으면 같은 패키지의 스크립트를 확인한다.
    count += await assertPackageScripts(manifest, byName, names.length ? names : Object.keys(byName), inspection);
  }
  return count;
}

export async function assertEvaluationSelection(project: string, invocation: Pick<CheckCommand, "command" | "args">): Promise<number> {
  const { command, args } = packageExecutable(invocation);
  const runner = path.basename(command);
  const scripts = packageScriptNames({ command, args });
  const only = runner === "bun" && args[0] === "test" ? ["--only"]
    : runner === "node" && args.includes("--test") ? ["--test-only"]
    : scripts.length ? ["--only", "--test-only"] : [];
  if (args.some(arg => only.includes(arg.split("=", 1)[0]))) {
    throw new Error("평가 명령은 파일의 전용 표시로 실행할 검사 대상을 바꿀 수 없습니다.");
  }
  if (!scripts.length) return command !== invocation.command && only.length > 0 ? 1 : 0;
  const root = await fs.realpath(project);
  return assertPackageTestSelection(root, args, scripts, runner, { root, active: new Set(), counts: new Map() });
}

function testSummaries(output: string, bun: boolean, tapOnly = false) {
  if (bun) {
    const counts = [...output.matchAll(/^Ran[ \t]+(\d+)[ \t]+tests?\b/gim)];
    return counts.map((count, index) => {
      const prefix = output.slice(index === 0 ? 0 : counts[index - 1].index, count.index);
      const passed = [...prefix.matchAll(/^[ \t]*(\d+)[ \t]+pass[ \t]*$/gm)].at(-1);
      const summary = passed ? prefix.slice(passed.index) : "";
      const skipped = summary.match(/^[ \t]*(\d+)[ \t]+skip[ \t]*$/m);
      return { count: Number(count[1]), passed: passed ? Number(passed[1]) : null, skipped: skipped ? Number(skipped[1]) : null };
    });
  }
  // TAP의 계획 줄과 종료 통계, 또는 Node spec의 연속된 종료 통계만 집계한다.
  const summaries = output.matchAll(/^(?:(1\.\.\d+)[ \t]*\r?\n)?(#|ℹ)[ \t]+tests[ \t]+(\d+)[ \t]*\r?\n\2[ \t]+suites[ \t]+\d+[ \t]*\r?\n\2[ \t]+pass[ \t]+(\d+)[ \t]*\r?\n\2[ \t]+fail[ \t]+\d+[ \t]*\r?\n\2[ \t]+cancelled[ \t]+\d+[ \t]*\r?\n\2[ \t]+skipped[ \t]+(\d+)[ \t]*\r?\n\2[ \t]+todo[ \t]+\d+[ \t]*\r?\n\2[ \t]+duration_ms[ \t]+[\d.]+[ \t]*$/gm);
  return [...summaries].flatMap(([, tapPlan, reporter, count, passed, skipped]) =>
    reporter === "#" && !tapPlan || tapOnly && reporter !== "#" ? [] : [{ count: Number(count), passed: Number(passed), skipped: Number(skipped) }]);
}

const testOutputLimit = 16 * 1024 * 1024;

async function packageTestSummaries(files: readonly string[]) {
  const streams = await Promise.all(files.map(async file => {
    const stat = await fs.stat(file);
    return stat.size <= testOutputLimit ? fs.readFile(file, "utf8") : null;
  }));
  if (!streams.every(stream => stream !== null)) return null;
  const bunSummaries = testSummaries(streams[1] ?? "", true);
  const nodeSummaries = streams.flatMap(stream => testSummaries(stream, false, true));
  return {
    summaries: [...bunSummaries, ...nodeSummaries],
    bunCount: bunSummaries.length,
    nodeCount: nodeSummaries.length,
    noTestsFound: streams.some(stream => /^(?:error:[ \t]*)?no tests found\b/im.test(stream)),
    missingTestFile: streams.some(stream => /^Could not find '[^\r\n]+'[ \t]*$/m.test(stream)),
  };
}

function reportBoundaries() {
  let starts = 0;
  let open = false;
  let invalid = false;
  return {
    start() { invalid ||= open; open = true; starts += 1; },
    end() { invalid ||= !open; open = false; },
    count() { return starts; },
    valid() { return !invalid && !open; },
  };
}

function monitorPackageRuns() {
  const decoders = { stdout: new StringDecoder("utf8"), stderr: new StringDecoder("utf8") };
  const pending = { stdout: "", stderr: "" };
  const bun = reportBoundaries();
  const node = { stdout: reportBoundaries(), stderr: reportBoundaries() };
  return {
    write(stream: "stdout" | "stderr", bytes: Buffer) {
      const lines = (pending[stream] + decoders[stream].write(bytes)).split("\n");
      pending[stream] = (lines.pop() ?? "").slice(0, 512);
      for (const line of lines) {
        if (stream === "stdout" && /^bun test v\d+(?:\.\d+)+\b/.test(line)) {
          bun.start();
        } else if (stream === "stderr" && /^Ran[ \t]+\d+[ \t]+tests?\b/i.test(line)) {
          bun.end();
        } else if (/^TAP version [0-9]+\r?$/.test(line)) {
          node[stream].start();
        } else if (/^# duration_ms[ \t]+[\d.]+[ \t]*\r?$/.test(line)) {
          node[stream].end();
        }
      }
    },
    complete(bunCount: number, nodeCount: number): boolean {
      return bun.valid() && bun.count() === bunCount
        && node.stdout.valid() && node.stderr.valid() && node.stdout.count() + node.stderr.count() === nodeCount;
    },
  };
}

/** 고정된 후보의 독립 사본에서만 명령과 사례 입력을 실행한다. */
export async function runEvaluationCheck(options: {
  candidate: string;
  outputDirectory: string;
  check: CheckCommand;
  testCase?: EvaluationCase;
  host: WorkExecutionHost;
  deadline: number;
  dependencyDirectory?: string;
  environment?: { toolsDirectory?: string; npmCache?: string };
  environmentVersion?: 1 | 2 | 3;
}): Promise<CheckObservation> {
  const startedAt = Date.now();
  if (process.platform !== "darwin") throw new Error("현재 검증 sandbox는 macOS에서만 실측했습니다.");
  if (startedAt >= options.deadline) throw new Error("검사 전에 시간 예산이 소진됐습니다.");
  const isBunTest = bunTestCommand(options.check);
  if (isBunTest === null) throw new Error("해석할 수 없는 env 옵션의 검사 명령은 실행하지 않습니다.");
  const invocation = evaluationCommand(options.check);
  let expectedPackageSummaries = 0;
  if (invocation) {
    expectedPackageSummaries = await assertEvaluationSelection(options.candidate, invocation);
    assertEvaluationSubjectRoles(options.check, invocation);
  }
  const isNodeTest = invocation && path.basename(invocation.command) === "node" && invocation.args.includes("--test");
  const workspace = path.join(options.outputDirectory, "workspace");
  const snapshot = await copyDirectorySnapshot(options.candidate, workspace);
  let npmCache: string | undefined;
  if (options.environment?.npmCache) {
    const dependencies = path.join(workspace, "node_modules");
    await fs.mkdir(dependencies, { recursive: true });
    if (!(await fs.lstat(dependencies)).isDirectory()) throw new Error("격리된 npm 캐시에는 실제 의존성 디렉터리가 필요합니다.");
    npmCache = path.join(dependencies, ".woo-harness-npm-cache");
    await copyDirectorySnapshot(options.environment.npmCache, npmCache);
  }
  const hasCase = options.check.args.includes("{case}");
  if (hasCase !== Boolean(options.testCase)) throw new Error("사례와 검사 인자의 연결이 일치하지 않습니다.");
  let casePath: string | null = null;
  if (options.testCase) {
    const extension = path.extname(options.testCase.id);
    const suffix = /^\.[a-z0-9]{1,8}$/i.test(extension) ? extension : ".txt";
    casePath = `woo-evaluation-input${suffix}`;
    await fs.writeFile(path.join(workspace, casePath), options.testCase.input, { flag: "wx", mode: 0o600 });
  }
  const args = options.check.args.map(arg => arg === "{case}" ? casePath ?? arg : arg);
  const sandbox = await resolveExecutionEnvironment(workspace, "codex");
  if (!sandbox.executable) throw new Error("검증 sandbox 실행 파일을 찾을 수 없습니다.");
  const spool = createOutputSpool(options.outputDirectory);
  if (spool.error) { spool.close(); throw new Error(spool.error); }
  const hashes = { stdout: createHash("sha256"), stderr: createHash("sha256") };
  const packageRuns = expectedPackageSummaries > 0 ? monitorPackageRuns() : null;
  let tail = "";
  let processError: string | null = null;
  let timedOut = false;
  let code: number | null = null;
  let signal: string | null = null;
  try {
    if (Date.now() >= options.deadline) throw new Error("검사 시작 전에 시간 예산이 소진됐습니다.");
    await options.host.beforeSpawn();
    let child;
    try {
      child = spawn(process.execPath, [fileURLToPath(new URL("./watchdog-process.ts", import.meta.url)), String(options.deadline), sandbox.executable.path, "sandbox", "--permission-profile", ":workspace", "--sandbox-state-disable-network", "-C", workspace, "--", options.check.command, ...args], {
        cwd: workspace, shell: false, detached: true, stdio: ["ignore", "pipe", "pipe"], env: { ...process.env,
          ...(options.environmentVersion === undefined || options.environmentVersion === 3 ? fixedChildEnvironment(workspace) : { CODEX_TOOL_CALL_ID: "" }), NODE_PATH: options.dependencyDirectory ?? "",
          ...(options.environment?.toolsDirectory ? { PATH: evaluationSearchPath(options.environment.toolsDirectory) } : {}),
          ...(npmCache ? { npm_config_cache: npmCache } : {}) },
      });
    } catch (error) { await options.host.finished(); throw error; }
    const completed = new Promise<void>(resolve => {
      child.on("error", error => { processError = error.message; });
      for (const name of ["stdout", "stderr"] as const) child[name].on("data", (chunk: Buffer) => {
        const bytes = Buffer.from(chunk);
        hashes[name].update(bytes);
        spool.write(name, bytes);
        packageRuns?.write(name, bytes);
        tail = (tail + bytes.toString("utf8")).slice(-131_072);
      });
      child.once("close", (result, termination) => { code = result; signal = termination; resolve(); });
    });
    const timer = setTimeout(() => {
      timedOut = true;
      if (child.pid !== undefined) {
        try { process.kill(-child.pid, "SIGKILL"); } catch { child.kill("SIGKILL"); }
      }
    }, Math.min(2_147_483_647, Math.max(1, options.deadline - Date.now())));
    try {
      if (child.pid !== undefined) await options.host.register(child.pid);
      await completed;
    } finally {
      clearTimeout(timer);
      if (child.pid !== undefined && child.exitCode === null && child.signalCode === null) {
        try { process.kill(-child.pid, "SIGKILL"); } catch { child.kill("SIGKILL"); }
      }
      await completed;
      await options.host.finished();
    }
  } finally { spool.close(); }
  let reason = spool.error ?? processError;
  if (timedOut || signal && Date.now() >= options.deadline) reason = "검사 시간 예산이 소진됐습니다.";
  const output = spool.result().outputFiles;
  if (!output) throw new Error("검사 원문 경로가 없습니다.");
  const outputFiles = [output.stdout.path, output.stderr.path];
  let testCount: number | null = null;
  if (!reason && (isBunTest || isNodeTest || expectedPackageSummaries > 0)) {
    const report = expectedPackageSummaries > 0 ? await packageTestSummaries(outputFiles)
      : { summaries: testSummaries(tail, isBunTest).slice(-1), bunCount: 0, nodeCount: 0, noTestsFound: false, missingTestFile: false };
    const summaries = report?.summaries ?? [];
    if (summaries.length) testCount = summaries.reduce((sum, summary) => sum + summary.count, 0);
    if (!report) reason = "검사 원문이 너무 커 패키지의 전체 검사 요약을 확인할 수 없습니다.";
    else if (report.noTestsFound || (testCount === null && /no tests found/i.test(tail)) || summaries.some(summary => summary.count === 0)) reason = "전체 검사 수가 0건입니다.";
    else if (expectedPackageSummaries > summaries.length && summaries.length > 0) reason = "예정된 패키지 검사 실행의 요약이 누락됐습니다.";
    else if (packageRuns && !packageRuns.complete(report.bunCount, report.nodeCount)) reason = "패키지의 검사 시작과 종료 요약을 연결할 수 없습니다.";
    else if (expectedPackageSummaries > 0 && summaries.length > expectedPackageSummaries) reason = "예정된 실행 수보다 많은 패키지 검사 요약이 기록됐습니다.";
    else if (report.missingTestFile) reason = "패키지 검사가 지정된 테스트 파일을 찾지 못했습니다.";
    else if (testCount === null && code === 0) reason = "전체 검사 수를 확인할 수 없습니다.";
    else if (code === 0) {
      if (summaries.some(summary => summary.passed === null)) reason = "통과한 검사 수를 확인할 수 없습니다.";
      else if (summaries.some(summary => summary.passed === 0)) reason = "실제로 통과한 검사가 0건입니다.";
      else if (summaries.some(summary => (summary.skipped ?? 0) > 0 || summary.passed !== summary.count)) reason = "건너뛰거나 실행하지 않은 검사가 있습니다.";
    }
  }
  if (!reason && (code !== 0 || signal)) reason = "검사 프로세스가 성공적으로 종료되지 않았습니다.";
  if (!reason && options.check.expectedTestIds) {
    const observed = new Set<string>();
    for (const file of outputFiles) {
      const stat = await fs.stat(file);
      if (stat.size > testOutputLimit) { reason = "검사 원문이 너무 커 예정된 테스트 ID를 확인할 수 없습니다."; break; }
      let currentFile: string | null = null;
      for (const line of (await fs.readFile(file, "utf8")).split("\n")) {
        const label = line.trim();
        const header = label.replace(/^::group::/, "").match(/^(?:\.\/)?(.+\.(?:test|spec)\.[cm]?[jt]sx?):$/);
        if (header || label === "::endgroup::" || label.startsWith("::group::")) currentFile = header?.[1] ?? null;
        const result = line.match(/^\(pass\) (.*?)(?: \[[\d.]+ms\])?\s*$/);
        if (currentFile && result) observed.add(`${currentFile}::${result[1]}`);
      }
    }
    if (!reason && options.check.expectedTestIds.some(id => !observed.has(id))) reason = "예정된 테스트 ID 결과가 누락됐습니다.";
  }
  if (!reason && options.testCase && casePath) {
    try {
      const handle = await fs.open(path.join(workspace, casePath), constants.O_RDONLY | constants.O_NOFOLLOW);
      let bytes: Buffer;
      try { if (!(await handle.stat()).isFile()) throw new Error("사례 결과가 일반 파일이 아닙니다."); bytes = await handle.readFile(); }
      finally { await handle.close(); }
      if (!bytes.equals(Buffer.from(options.testCase.expected, "utf8"))) reason = "사례 결과가 고정된 기대값과 다릅니다.";
    } catch { reason = "사례 결과 파일을 확인할 수 없습니다."; }
  }
  if ((await captureDirectorySnapshot(options.candidate)).digest !== snapshot.digest) reason = "검사 중 동결된 후보가 바뀌었습니다.";
  return { checkId: options.check.id, caseId: options.testCase?.id ?? null, command: options.check.command, args,
    startedAt, durationMs: Date.now() - startedAt, code, signal, candidateDigest: snapshot.digest, testCount, passed: reason === null, reason,
    stdout: output.stdout.path, stderr: output.stderr.path, stdoutDigest: hashes.stdout.digest("hex"), stderrDigest: hashes.stderr.digest("hex") };
}
