/**
 * @architecture arch.development.evidence.verification
 * @implements RESP-DEVELOPMENT-EVIDENCE-VERIFICATION
 */
import { monitorContract, monitorCriterion, previousMonitorCriterion, monitorInputs, monitorSourceInputs, validMonitorTrace, type MonitorTrace } from "../verification/chat007-contract.ts";
import { observeTimedChild, timedPhase, timingEvent } from "./timing.ts";
import { parseGitHubCompletion } from "./github-completion.ts";
import { createTestOutputReader, isTestSummary, readTestOutput, type TestObservation } from "../../src/platform/model/test-observation.mts";
import { StringDecoder } from "node:string_decoder";
import { createHash, randomUUID }    from "node:crypto";
import { spawn, execFile }           from "node:child_process";
import { constants, promises as fs } from "node:fs";
import path                          from "node:path";
import { promisify }                 from "node:util";
import { currentVerifications, latestVerificationGroup } from "./verification-order.ts";


export interface CapturedFile {
  path    : string                           ;
  type    : 'file' | 'directory' | 'missing' ;
  digest? : string                           ;
  mode?   : number                           ;
}
export interface CapturedSource {
  digest : string         ;
  inputs : string[]       ;
  files  : CapturedFile[] ;
  head   : string | null  ;
}
export type SourceSnapshot = CapturedSource;
export type SourceFile = CapturedFile;
export interface ExecutionEnvironment {
  platform   : string                                  ;
  arch       : string                                  ;
  node       : string                                  ;
  executable : { path: string; digest: string } | null ;
}
export interface Artifact {
  path   : string ;
  size   : number ;
  digest : string ;
}
export interface CriterionDefinition {
  github?: { repository: string; baseBranch: string; issue: number };
  id              : string   ;
  description     : string   ;
  required        : boolean  ;
  requirementRefs : string[] ;
}
export interface OutputSummary {
  bytes           : number  ;
  digest          : string  ;
  truncated       : boolean ;
  retainedBytes   : number  ;
  contentRetained : boolean ;
}
export interface CommandInvocation {
  command : string   ;
  args    : string[] ;
}
export interface CommandResult {
  code?            : number | null                                    ;
  signal?          : string | null                                    ;
  error?           : string | null                                    ;
  stdout?          : string                                           ;
  stderr?          : string                                           ;
  outputTruncated? : boolean                                          ;
  output?          : { stdout: OutputSummary; stderr: OutputSummary } ;
  testObservation?: TestObservation;
  capturedOutput?: Partial<Record<"stdout" | "stderr", Buffer>>;
}
export type VerificationRunner = (invocation: CommandInvocation, options: { cwd: string; captureOutput?: boolean }) => Promise<CommandResult> | CommandResult;
export interface VerificationEnvironmentObservation {
  version: 1;
  tools: string[];
  environmentPaths: string[];
  gitHistory?: true;
  digest: string | null;
}
export interface VerificationAttempt {
  id                : string                  ;
  startedAt         : string                  ;
  completedAt       : string                  ;
  source            : CapturedSource          ;
  criteriaDigest    : string                  ;
  criteriaSnapshot  : CriterionDefinition[]   ;
  criteriaScope?    : "covered"              ;
  command           : string                  ;
  requestedCommand  : string                  ;
  commandDigest?    : string                  ;
  args              : string[]                ;
  argumentsRedacted : boolean                 ;
  exitCode          : number | null           ;
  signal            : string | null           ;
  error             : string | null           ;
  result            : 'passed' | 'failed'     ;
  criterionIds      : string[]                ;
  sourceStable      : boolean                 ;
  artifacts?        : Artifact[]              ;
  artifactsStable?  : boolean                 ;
  environment       : ExecutionEnvironment    ;
  environmentStable : boolean                 ;
  monitorObservation?: ({ version: 1 } | { version: 2; scripts: MonitorTrace }) & { declaredScopeDigest: string; values: typeof monitorContract.observations };
  environmentObservation?: VerificationEnvironmentObservation;
  declaredEnvironment?: VerificationEnvironmentObservation;
  executor          : 'injected' | 'process'  ;
  output?           : CommandResult['output'] ;
  testObservation?: TestObservation;
  testObservationSource?: "process-output" | "registered-artifact";
  registeredTests?: TestObservation;
  outputArtifacts?: Artifact[];
}
export interface EvidenceEvaluation {
  usable  : boolean  ;
  reasons : string[] ;
}

export interface VerificationScope {
  argv: string[];
  criterionIds: string[];
  inputs: string[];
  environment?: Pick<VerificationEnvironmentObservation, "tools" | "environmentPaths" | "gitHistory">;
}
function object(value: unknown): value is Record<string, unknown> { return value !== null && typeof value === 'object' && !Array.isArray(value); }
function errorCode(error: unknown): unknown { return object(error) ? error.code : undefined; }

export function validEnvironmentObservation(value: unknown): value is VerificationEnvironmentObservation {
  const strings = (items: unknown): items is string[] => Array.isArray(items) && items.every(item => typeof item === 'string' && item.trim().length > 0 && !item.includes('\0'));
  return object(value) && value.version === 1 && strings(value.tools) && value.tools.length > 0
    && (value.gitHistory === undefined || value.gitHistory === true)
    && strings(value.environmentPaths) && (value.digest === null || typeof value.digest === 'string' && /^[a-f0-9]{64}$/.test(value.digest));
}

const exec         = promisify(execFile)                               ;
const EXCLUDED     = new Set([".git", ".www", "node_modules", "dist"]) ;
const BOXBOX_TEMPORARY = /^\.(?:boxbox-stage\.\d+\.[0-9a-f-]{36}\..+|.+\.boxbox-write\.lock)$/i;
const HASH         = /^[a-f0-9]{64}$/                                  ;
const OUTPUT_LIMIT = 65_536                                            ;
const TEST_OBSERVATION_BYTES = 65_536;
const TEST_CASE_LIMIT = 2_000;
const TEST_FIELD_UNITS = 512;
const ARTIFACT_LOG_LIMIT = 2 * 1024 * 1024;
const bunBanner = /^bun test v\d+\.\d+\.\d+(?:[-+]\S+)?(?: \([^\r\n]*\))?\r?$/m;

function digest(value: string | Uint8Array) { return createHash("sha256").update(value).digest("hex"); }
export async function resolveExecutionEnvironment(root: string, command: string, searchPath = process.env.PATH ?? ""): Promise<ExecutionEnvironment> {
  const windows = process.platform === "win32";
  const provider = windows && /^(?:codex|claude)(?:\.(?:cmd|exe))?$/i.test(command)
    ? path.win32.basename(command).replace(/\.(?:cmd|exe)$/i, "").toLowerCase()
    : null;
  const explicit = path.isAbsolute(command) || command.includes("/") || (windows && command.includes("\\"));
  const bases = explicit
    ? [path.resolve(root, command)]
    : searchPath.split(path.delimiter).map((directory) => path.resolve(root, directory || ".", command));
  const candidates = provider && !explicit
    ? bases.flatMap(base => {
      const module = path.win32.join(path.win32.dirname(base), "node_modules");
      return [
        `${base}.exe`,
        path.win32.join(module, "@openai", "codex", "node_modules", "@openai", "codex-win32-x64", "vendor", "x86_64-pc-windows-msvc", "bin", "codex.exe"),
        path.win32.join(module, "@openai", "codex", "vendor", "x86_64-pc-windows-msvc", "codex", "codex.exe"),
        path.win32.join(module, "@anthropic-ai", "claude-code", "bin", "claude.exe"),
        path.win32.join(module, "@anthropic-ai", "claude-code", "node_modules", "@anthropic-ai", "claude-code-win32-x64", "claude.exe"),
      ].filter(candidate => provider === "codex" ? /codex\.exe$/i.test(candidate) : /claude\.exe$/i.test(candidate));
    })
    : windows && !explicit && !path.extname(command) ? bases.map(base => base + ".exe") : bases;
  let executable: ExecutionEnvironment["executable"] = null;
  for (const candidate of candidates) {
    try {
      await fs.access(candidate, constants.X_OK);
      const resolved = await fs.realpath(candidate);
      if (!(await fs.stat(resolved)).isFile()) continue;
      executable = { path: resolved, digest: digest(await fs.readFile(resolved)) };
      break;
    } catch (error) {
      if (!["ENOENT", "ENOTDIR", "EACCES"].includes(String(errorCode(error)))) throw error;
    }
  }
  return { platform: process.platform, arch: process.arch, node: process.version, executable };
}

function sameEnvironment(left: ExecutionEnvironment | undefined, right: ExecutionEnvironment) {
  return   left?.platform           === right.platform
        && left?.arch               === right.arch
        && left?.executable?.path   === right.executable?.path
        && left?.executable?.digest === right.executable?.digest;
}

function inputPaths(inputs: unknown): string[] {
  if (!Array.isArray(inputs) || !inputs.length) throw new Error("검증 대상 경로가 하나 이상 필요합니다.");
  const paths = inputs.map((value) => {
    if (typeof value !== "string" || !value.trim() || path.isAbsolute(value) || /^[A-Za-z]:/.test(value) || /[\\\x00]/.test(value) || value.split("/").includes("..")) {
      throw new Error("검증 대상은 저장소 내부 상대 경로여야 합니다.");
    }
    const normalized = path.posix.normalize(value);
    if (normalized.split("/").some((part) => EXCLUDED.has(part))) throw new Error("자동 제외 경로는 검증 입력으로 지정할 수 없습니다.");
    return normalized;
  });
  return [...new Set(paths)].sort();
}

async function assertParents(root: string, relative: string) {
  let current = root;
  for (const part of relative.split("/").filter((value) => value && value !== ".")) {
    current = path.join(current, part);
    try {
      if ((await fs.lstat(current)).isSymbolicLink()) throw new Error("검증 입력의 심볼릭 링크는 허용되지 않습니다.");
    } catch (error) {
      if (errorCode(error) === "ENOENT") return;
      throw error;
    }
  }
}

async function captureArtifacts(root: string, artifactPaths: unknown, inspect?: (artifact: Artifact, content: Buffer) => void, byteLimit?: number): Promise<Artifact[]> {
  if (!Array.isArray(artifactPaths)) throw new Error("원문 아티팩트 경로는 배열이어야 합니다.");
  const selected = [...new Set(artifactPaths.map((value) => {
    if (typeof value !== "string" || !value.trim() || path.isAbsolute(value) || /^[A-Za-z]:/.test(value) || /[\\\x00]/.test(value) || value.split("/").includes("..")) {
      throw new Error("원문 아티팩트는 저장소 내부 상대 파일 경로여야 합니다.");
    }
    return path.posix.normalize(value);
  }))].sort();
  const artifacts: Artifact[] = [];
  for (const relative of selected) {
    const target = path.resolve(root, relative);
    if (target !== root && !target.startsWith(`${root}${path.sep}`)) throw new Error("원문 아티팩트가 저장소를 벗어납니다.");
    await assertParents(root, relative);
    if (!(await fs.lstat(target)).isFile()) throw new Error("원문 아티팩트는 일반 파일이어야 합니다.");
    const handle = await fs.open(target, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
    try {
      const info = await handle.stat();
      if (!info.isFile()) throw new Error("원문 아티팩트는 일반 파일이어야 합니다.");
      let content: Buffer;
      if (byteLimit === undefined) content = await handle.readFile();
      else {
        if (info.size > byteLimit) throw new Error("출력 원문 크기 제한을 넘었습니다.");
        const buffer = Buffer.alloc(info.size + 1);
        let offset = 0;
        while (offset < buffer.length) {
          const { bytesRead } = await handle.read(buffer, offset, buffer.length - offset, null);
          if (!bytesRead) break;
          offset += bytesRead;
        }
        if (offset !== info.size) throw new Error("출력 원문 크기가 읽는 중 변경됐습니다.");
        content = buffer.subarray(0, offset);
      }
      const artifact = { path: relative, size: content.length, digest: digest(content) };
      artifacts.push(artifact);
      inspect?.(artifact, content);
    } finally { await handle.close(); }
  }
  return artifacts;
}

function normalizeOutputArtifactPaths(value: unknown): string[] {
  if (!Array.isArray(value) || value.length > 2 || new Set(value).size !== value.length || value.some(item => typeof item !== "string" || item.length > 512
    || !item.startsWith(".www/evidence/") || item.endsWith("/") || /[:\\\x00-\x1f\x7f]/.test(item)
    || path.posix.normalize(item) !== item || item.split("/").includes(".."))) {
    throw new Error("출력 아티팩트는 .www/evidence 아래의 새 상대 파일을 stdout, stderr 순서로 지정합니다.");
  }
  return value;
}

async function preserveVerificationOutput(root: string, relative: string, bytes: Buffer): Promise<Artifact> {
  await assertParents(root, relative);
  const handle = await fs.open(path.join(root, relative),
    constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | (constants.O_NOFOLLOW ?? 0), 0o600);
  try {
    await handle.writeFile(bytes);
    return { path: relative, size: bytes.length, digest: digest(bytes) };
  } finally { await handle.close(); }
}

export function validVerificationOutputArtifacts(value: unknown): boolean {
  if (value === undefined) return true;
  if (!Array.isArray(value) || !value.every(item => object(item) && typeof item.path === "string"
    && typeof item.size === "number" && Number.isSafeInteger(item.size) && item.size >= 0 && item.size <= ARTIFACT_LOG_LIMIT
    && typeof item.digest === "string" && HASH.test(item.digest))) return false;
  try { return normalizeOutputArtifactPaths(value.map(item => item.path)).length === value.length; }
  catch { return false; }
}

function artifactIdentity(artifacts: Artifact[]) {
  return JSON.stringify(artifacts.map(({ path: file, size, digest: hash }) => ({ path: file, size, digest: hash })));
}

export interface SourceReader {
  entries(path: string): Promise<string[]>;
  fileHash(path: string): Promise<string>;
}

export async function captureSource({ repo, inputs, reader, scope }: { repo?: string; inputs?: unknown; reader?: SourceReader; scope?: "chat007-monitor" } = {}): Promise<CapturedSource> {
  const root = await fs.realpath(repo ?? process.cwd());
  if (!(await fs.stat(root)).isDirectory()) throw new Error("저장소 경로가 디렉터리가 아닙니다.");
  const selected = inputPaths(inputs)              ;
  const captured = new Map<string, CapturedFile>() ;
  const omitGeneratedMap = scope === "chat007-monitor";
  async function visit(relative: string) {
    if (omitGeneratedMap && relative === "src/architecture.generated.json") return;
    if (reader && captured.has(relative)) return;
    const target = path.resolve(root, relative);
    if (target !== root && !target.startsWith(`${root}${path.sep}`)) throw new Error("검증 입력이 저장소를 벗어납니다.");
    let stat;
    try { stat = await fs.lstat(target); }
    catch (error) {
      if (errorCode(error) !== "ENOENT") throw error;
      captured.set(relative, { path: relative, type: "missing" });
      return;
    }
    if (stat.isSymbolicLink()) throw new Error("검증 입력의 심볼릭 링크는 허용되지 않습니다.");
    if (stat.isDirectory()) {
      captured.set(relative, { path: relative, type: "directory" });
      for (const name of (await (reader ? reader.entries(target) : fs.readdir(target))).sort()) {
        if (!EXCLUDED.has(name) && !BOXBOX_TEMPORARY.test(name)) await visit(relative === "." ? name : `${relative}/${name}`);
      }
      return;
    }
    if (!stat.isFile()) throw new Error("검증 입력에 일반 파일이 아닌 항목이 있습니다.");
    captured.set(relative, { path: relative, type: "file", digest: reader ? await reader.fileHash(target) : digest(await fs.readFile(target)), mode: stat.mode & 0o777 });
  }
  for (const relative of selected) {
    await assertParents(root, relative);
    await visit(relative);
  }
  const files = [...captured.values()].sort((left, right) => left.path < right.path ? -1 : left.path > right.path ? 1 : 0) ;
  let head    = null                                                                                                       ;
  try { if (!reader) head = (await exec("git", ["-C", root, "rev-parse", "--verify", "HEAD"])).stdout.trim(); }
  catch (error) { if (errorCode(error) !== 128) throw error; }
  return { head, digest: digest(JSON.stringify({ inputs: selected, files })), inputs: selected, files };
}

export function criterionDefinitions(record: unknown): CriterionDefinition[] {
  if (!object(record) || !Array.isArray(record.criteria) || !record.criteria.length) throw new Error("수용 기준 정의가 필요합니다.");
  const workflow = object(record.workflow) ? record.workflow : null;
  const github = workflow?.githubCompletion === undefined ? null : parseGitHubCompletion(workflow.githubCompletion);
  const seen = new Set<string>();
  return record.criteria.map((criterion) => {
    if (!object(criterion) || typeof criterion.id !== "string" || !criterion.id.trim() || seen.has(criterion.id) || typeof criterion.description !== "string" || !criterion.description.trim() || typeof criterion.required !== "boolean") {
      throw new Error("수용 기준의 ID·설명·필수 여부가 올바르지 않습니다.");
    }
    seen.add(criterion.id);
    const refs = criterion.requirementRefs ?? [];
    if (!Array.isArray(refs) || refs.some((ref) => typeof ref !== "string" || !ref.trim())) throw new Error("요구사항 참조는 비어 있지 않은 문자열 배열이어야 합니다.");
    const issue = github?.issues.find(item => item.criterionId === criterion.id);
    return {
      id: criterion.id, description: criterion.description, required: criterion.required, requirementRefs: [...new Set(refs)].sort(),
      ...(github && issue ? { github: { repository: github.repository, baseBranch: github.baseBranch, issue: issue.number } } : {}),
    };
  }).sort((left, right) => left.id < right.id ? -1 : left.id > right.id ? 1 : 0);
}

export function criteriaDigest(record: unknown) {
  const definitions = criterionDefinitions(record);
  if (object(record) && object(record.workflow) && record.workflow.githubCompletion !== undefined) {
    return digest(JSON.stringify({ definitions, githubCompletion: parseGitHubCompletion(record.workflow.githubCompletion) }));
  }
  return digest(JSON.stringify(definitions));
}

function coverage(record: unknown, criterionIds: unknown): string[] {
  const known = new Set(criterionDefinitions(record).map((criterion) => criterion.id));
  if (!Array.isArray(criterionIds) || !criterionIds.length || new Set(criterionIds).size !== criterionIds.length || criterionIds.some((id) => typeof id !== "string" || !known.has(id))) {
    throw new Error("검증 범위에는 중복 없는 실제 수용 기준 ID가 하나 이상 필요합니다.");
  }
  return [...criterionIds].sort();
}

function coveredCriterionDefinitions(record: unknown, ids: readonly string[]): CriterionDefinition[] {
  return criterionDefinitions(record).filter(criterion => ids.includes(criterion.id));
}

function scopeKey(argv: readonly string[], criterionIds: readonly string[]) {
  return JSON.stringify([argv, criterionIds]);
}

export function normalizeVerificationScopes(record: unknown, scopes: unknown): VerificationScope[] {
  if (!Array.isArray(scopes) || !object(record) || !object(record.workflow)) throw new Error("검증별 입력 범위가 올바르지 않습니다.");
  const workflow = record.workflow;
  const full = inputPaths(workflow.inputs);
  const approved = object(workflow.authorization) ? workflow.authorization.verifierCommands : undefined;
  const definitions = criterionDefinitions(record);
  const byKey = new Map<string, VerificationScope>();
  for (const scope of scopes) {
    if (!object(scope) || !Array.isArray(scope.argv) || !scope.argv.length
      || typeof scope.argv[0] !== "string" || !scope.argv[0].trim()
      || scope.argv.some(arg => typeof arg !== "string" || arg.includes("\0"))
      || !Array.isArray(approved) || !approved.includes(JSON.stringify(scope.argv))) {
      throw new Error("검증별 입력은 현재 허용한 정확한 검증 명령에만 연결할 수 있습니다.");
    }
    const argv: string[] = [...scope.argv];
    const criterionIds = coverage(record, scope.criterionIds);
    const requirements = definitions.filter(criterion => criterionIds.includes(criterion.id))
      .flatMap(criterion => criterion.requirementRefs.filter(ref => ref.includes("#")).map(ref => decodeURIComponent(ref.split("#")[0])));
    const inputs = inputPaths([...inputPaths(scope.inputs), ...requirements]);
    if (inputs.some(input => !full.some(parent => parent === "." || input === parent || input.startsWith(parent + "/")))) {
      throw new Error("검증별 입력은 작업의 전체 검토 범위 안에 있어야 합니다.");
    }
    const key = scopeKey(argv, criterionIds);
    if (byKey.has(key)) throw new Error("같은 명령과 수용 기준의 검증 입력이 중복되었습니다.");
    const requestedEnvironment = scope.environment;
    const environment = requestedEnvironment === undefined ? undefined : normalizeDeclaredEnvironment(requestedEnvironment);
    byKey.set(key, { argv, criterionIds, inputs, ...(environment ? { environment } : {}) });
  }
  return [...byKey].sort(([left], [right]) => left < right ? -1 : left > right ? 1 : 0).map(([, scope]) => scope);
}

function normalizeDeclaredEnvironment(value: unknown): NonNullable<VerificationScope["environment"]> {
  const observation = object(value) ? { version: 1, tools: value.tools, environmentPaths: value.environmentPaths, gitHistory: value.gitHistory, digest: null } : undefined;
  if (!validEnvironmentObservation(observation) || observation.environmentPaths.some(file =>
    path.isAbsolute(file) || /^[A-Za-z]:/.test(file) || file.includes("\\") || file.split("/").includes(".."))) {
    throw new Error("검증별 환경에는 도구와 저장소 내부의 환경 파일 경로를 지정해야 합니다.");
  }
  return {
    tools: [...new Set([...observation.tools, ...(observation.gitHistory ? ["git"] : [])])].sort(),
    environmentPaths: [...new Set(observation.environmentPaths.map(file => path.posix.normalize(file)))].sort(),
    ...(observation.gitHistory ? { gitHistory: true as const } : {}),
  };
}

function verificationScope(record: unknown, command: string, args: string[], criterionIds: string[]): VerificationScope | undefined {
  if (!object(record) || !object(record.workflow)) return undefined;
  const workflow = record.workflow;
  if (workflow.verificationScopes !== undefined) {
    if (!Array.isArray(workflow.verificationScopes)) throw new Error("검증별 입력 범위가 올바르지 않습니다.");
    const key = scopeKey([command, ...args], coverage(record, criterionIds));
    const matches = workflow.verificationScopes.filter(candidate => object(candidate) && Array.isArray(candidate.argv)
      && Array.isArray(candidate.criterionIds) && scopeKey(candidate.argv, [...candidate.criterionIds].sort()) === key);
    const [scope] = normalizeVerificationScopes(record, matches);
    return scope;
  }
}

export function verificationSourceInputs(record: unknown, command: string, args: string[], criterionIds: string[]): string[] {
  if (!object(record) || !object(record.workflow)) throw new Error("검증 입력을 소유한 작업이 필요합니다.");
  return verificationScope(record, command, args, criterionIds)?.inputs ?? inputPaths(record.workflow.inputs);
}

function authorizedAttemptArgv(workflow: Record<string, unknown>, attempt: VerificationAttempt): string[] | null {
  const reported = [attempt.requestedCommand ?? attempt.command, ...attempt.args];
  if (workflow.authorization === undefined) return reported;
  if (!object(workflow.authorization) || !Array.isArray(workflow.authorization.verifierCommands)) return null;
  const reportedDigest = digest(JSON.stringify(reported));
  if (!attempt.argumentsRedacted && attempt.commandDigest !== undefined && attempt.commandDigest !== reportedDigest) {
    throw new Error("검증 시도의 명령 지문이 기록된 인자와 다릅니다.");
  }
  const expected = attempt.argumentsRedacted ? attempt.commandDigest : reportedDigest;
  const signature = expected && workflow.authorization.verifierCommands.find((value): value is string => typeof value === "string" && digest(value) === expected);
  if (!signature) return null;
  const argv: unknown = JSON.parse(signature);
  if (!Array.isArray(argv) || !argv.length || argv.some(arg => typeof arg !== "string" || arg.includes("\0"))) return null;
  return argv;
}

function outputSummary(value: unknown = "", truncated = false): OutputSummary {
  const bytes  = Buffer.from    (String(value)  ) ;
  const sample = bytes .subarray(0, OUTPUT_LIMIT) ;
  return { bytes: bytes.length, digest: digest(sample), truncated: truncated || bytes.length > OUTPUT_LIMIT, retainedBytes: sample.length, contentRetained: false };
}

function streamSummary(value: { bytes: number; captured: number; hash: ReturnType<typeof createHash> }): OutputSummary { return { bytes: value.bytes, digest: value.hash.digest("hex"), truncated: value.bytes > OUTPUT_LIMIT, retainedBytes: value.captured, contentRetained: false }; }

function declaredProcessEnvironment(root: string): NodeJS.ProcessEnv {
  const environment: NodeJS.ProcessEnv = { ...process.env, PWD: root };
  for (const name of ["_", "OLDPWD", "SHLVL", "CODEX_TOOL_CALL_ID", "CODEX_SESSION_ID", "CODEX_THREAD_ID"]) delete environment[name];
  return environment;
}

export async function runVerificationCommand(invocation: CommandInvocation, { cwd, env, captureMonitor = false, captureTests = false, captureOutputs = 0 }: { cwd: string; env?: NodeJS.ProcessEnv; captureMonitor?: boolean; captureTests?: boolean; captureOutputs?: number }): Promise<CommandResult> {
  return new Promise((resolve) => {
    const streams = Object.fromEntries(["stdout", "stderr"].map((name) => [
      name,
      {
        bytes    : 0 ,
        captured : 0 ,
        hash     : createHash("sha256")
      }
    ]));
    const observedStdout: Buffer[] = [];
    const recordedStdout: Buffer[] = [];
    const recordedStderr: Buffer[] = [];
    const readers = captureTests ? {
      stdout: createTestOutputReader(), stderr: createTestOutputReader(), bunStderr: createTestOutputReader()
    } : undefined;
    const decoders = { stdout: new StringDecoder("utf8"), stderr: new StringDecoder("utf8") };
    // Bun의 배너가 stdout, 사례가 stderr에 있을 때만 이 해석 결과를 택한다.
    readers?.bunStderr.push("bun test v1.0.0\n");
    let spawnError: string | null = null;
    const child = spawn(invocation.command, invocation.args, {
      cwd,
      env,
      shell       : false ,
      windowsHide : true  ,
      stdio       : ["ignore", "pipe", "pipe"]
    });
    observeTimedChild(child, "verification_process");
    for (const name of ["stdout", "stderr"] as const) child[name].on("data", (chunk) => {
      const value  = Buffer.from    (chunk                                                ) ;
      const sample = value .subarray(0, Math.max(0, OUTPUT_LIMIT - streams[name].captured)) ;
      if ((captureMonitor || captureTests) && name === "stdout" && sample.length) observedStdout.push(sample);
      if (streams[name].bytes + value.length <= ARTIFACT_LOG_LIMIT) {
        if (name === "stdout" && captureOutputs > 0) recordedStdout.push(value);
        if (name === "stderr" && captureOutputs > 1) recordedStderr.push(value);
      }
      if (readers) {
        const text = decoders[name].write(value);
        readers[name].push(text);
        if (name === "stderr") readers.bunStderr.push(text);
      }
      streams[name].bytes += value.length;
      streams[name].captured += sample.length;
      streams[name].hash.update(sample);
    });
    child.once("error", (error) => { spawnError = String(errorCode(error) ?? "spawn_error"); });
    child.once("close", (code, signal) => {
      const stdout = Buffer.concat(observedStdout).toString("utf8");
      let testObservation: TestObservation | undefined;
      if (readers) {
        readers.stdout.push(decoders.stdout.end());
        const stderrEnd = decoders.stderr.end();
        readers.stderr.push(stderrEnd);
        readers.bunStderr.push(stderrEnd);
        const stderr = readers.stderr.finish();
        // stderr에서 합계만 인식해도 stdout의 Bun 배너를 이용한 사례 판독은 필요하다.
        const needsBanner = !stderr.recognized || (stderr.summary && stderr.cases.length === 0 && stderr.omitted === 0);
        testObservation = observedTestCases([
          readers.stdout.finish(),
          needsBanner && bunBanner.test(stdout.replace(/\x1b\[[0-9;]*m/g, "")) ? readers.bunStderr.finish() : stderr
        ]);
        if (!testObservation && code === 0 && !signal && !spawnError && streams.stdout.bytes <= OUTPUT_LIMIT) {
          testObservation = electronScenarioCases(invocation, stdout);
        }
      }
      resolve({
        code, signal, error: spawnError,
        ...(captureMonitor && streams.stdout.bytes <= OUTPUT_LIMIT ? { stdout } : {}),
        ...(testObservation ? { testObservation } : {}),
        ...(captureOutputs && !spawnError ? { capturedOutput: {
          ...(recordedStdout.length && streams.stdout.bytes <= ARTIFACT_LOG_LIMIT ? { stdout: Buffer.concat(recordedStdout) } : {}),
          ...(recordedStderr.length && streams.stderr.bytes <= ARTIFACT_LOG_LIMIT ? { stderr: Buffer.concat(recordedStderr) } : {}),
        } } : {}),
        output: { stdout: streamSummary(streams.stdout), stderr: streamSummary(streams.stderr) },
      });
    });
  });
}

function redactArgument(value: string) {
  return value
    .replace(/-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY-----|$)/g, "[REDACTED]")
    .replace(/\b(?:gh[pousr]_[A-Za-z0-9_]{12,}|sk-[A-Za-z0-9_-]{8,})\b/g, "[REDACTED]")
    .replace(/\b(Bearer\s+)\S+/gi, "$1[REDACTED]")
    .replace(/((?:password|secret|token|api[-_]?key)\s*[=:]\s*)[^\s,;]+/gi, "$1[REDACTED]");
}

function publicTestLabel(value: string) {
  return redactArgument(value)
    .replace(/\b(?:AKIA|ASIA)[A-Z0-9]{16}\b|\bxox[baprs]-[A-Za-z0-9-]+/g, "[REDACTED]")
    .replace(/[\u0000-\u001f\u007f-\u009f]/g, " ")
    .slice(0, TEST_FIELD_UNITS);
}

function observedTestCases(observations: readonly TestObservation[]): TestObservation | undefined {
  const sources = observations.filter(observation => observation.recognized && (observation.cases.length || observation.omitted || observation.summary));
  if (!sources.length) return undefined;
  const cases = sources.flatMap(observation => observation.cases);
  const retained: TestObservation["cases"] = [];
  let remaining = TEST_OBSERVATION_BYTES - 256;
  // 저장 한도가 있어도 실패 사례를 먼저 남긴다.
  for (const item of [...cases.filter(item => item.status === "failed"), ...cases.filter(item => item.status !== "failed")]) {
    if (retained.length === TEST_CASE_LIMIT) break;
    const name = publicTestLabel(item.name);
    const file = item.file && publicTestLabel(item.file);
    const suite = item.suite && publicTestLabel(item.suite);
    const safe = { name, status: item.status, ...(file ? { file } : {}), ...(suite ? { suite } : {}) };
    const size = Buffer.byteLength(JSON.stringify(safe)) + 1;
    if (size > remaining) continue;
    remaining -= size;
    retained.push(safe);
  }
  // 여러 스트림의 합계가 같은 실행인지 구분할 수 없으면 합산하지 않는다.
  const summary = sources.length === 1 ? sources[0].summary : undefined;
  return { recognized: true, ...(summary ? { summary } : {}), cases: retained, omitted: sources.reduce((total, item) => total + item.omitted, cases.length - retained.length) };
}

export function validVerificationTestObservation(attempt: Record<string, unknown>): boolean {
  if (attempt.registeredTests !== undefined && (!Array.isArray(attempt.artifacts) || !attempt.artifacts.length
    || attempt.artifactsStable !== true || !validStoredTests(attempt.registeredTests))) return false;
  const value = attempt.testObservation;
  const source = attempt.testObservationSource;
  if (value === undefined) return source === undefined;
  if (source !== "process-output" && source !== "registered-artifact") return false;
  if (source === "registered-artifact" && (!Array.isArray(attempt.artifacts) || !attempt.artifacts.length || attempt.artifactsStable !== true)) return false;
  return validStoredTests(value);
}

function validStoredTests(value: unknown) {
  if (!object(value) || value.recognized !== true || !Array.isArray(value.cases)
    || value.cases.length > TEST_CASE_LIMIT || typeof value.omitted !== "number" || !Number.isSafeInteger(value.omitted) || value.omitted < 0) return false;
  if (value.summary !== undefined && !isTestSummary(value.summary)) return false;
  const label = (field: unknown) => typeof field === "string" && field.length > 0 && field.length <= TEST_FIELD_UNITS;
  return value.cases.every(item => object(item) && label(item.name) && typeof item.status === "string"
    && ["passed", "failed", "skipped", "todo"].includes(item.status)
    && (item.file === undefined || label(item.file)) && (item.suite === undefined || label(item.suite)))
    && Buffer.byteLength(JSON.stringify(value)) <= TEST_OBSERVATION_BYTES;
}

function electronScenarioCases(invocation: CommandInvocation, stdout: string): TestObservation | undefined {
  if (!/^node(?:\.exe)?$/i.test(path.basename(invocation.command))
    || invocation.args[0] !== "scripts/verify-chat.ts") return undefined;
  const line = stdout.trimEnd().split(/\r?\n/).at(-1);
  if (!line?.startsWith("{")) return undefined;
  try {
    const value: unknown = JSON.parse(line);
    if (!object(value) || (value.result !== "passed" && value.ok !== true) || !Array.isArray(value.checks)
      || value.checks.length > TEST_CASE_LIMIT || !value.checks.every(item => typeof item === "string" && item.length > 0)) return undefined;
    return observedTestCases([{ recognized: true, cases: value.checks.map(name => ({ name, status: "passed", suite: "Electron 시나리오" })), omitted: 0 }]);
  } catch { return undefined; }
}

function monitorInvocation(record: unknown, command: unknown, args: unknown, ids: unknown, description = monitorCriterion) {
  if (!object(record) || record.id !== monitorContract.workId || command !== "bun" || JSON.stringify(args) !== JSON.stringify([monitorContract.verifier]) || JSON.stringify(ids) !== '["AC-11"]') return false;
  const criterion = criterionDefinitions(record).find(item => item.id === monitorContract.criterion);
  return criterion?.required && criterion.description === description && JSON.stringify(criterion.requirementRefs) === '["docs/specs/chat.md#chat-activity-01"]';
}

function observedMonitorOutput(output: OutputSummary | undefined, scripts?: MonitorTrace, values = monitorContract.observations) {
  const line = JSON.stringify(scripts ? { values, scripts } : values) + "\n";
  return output?.digest === digest(line) && output.bytes === Buffer.byteLength(line) && output.truncated === false;
}

function monitorExecutionTrace(result: CommandResult): MonitorTrace | undefined {
  if (typeof result.stdout !== "string") return;
  try {
    const parsed = JSON.parse(result.stdout);
    if (validMonitorTrace(parsed?.scripts) && observedMonitorOutput(result.output?.stdout, parsed.scripts)) return parsed.scripts;
  } catch { /* 미관찰·불완전한 출력은 좁은 근거를 만들 수 없다. */ }
}

function projectMonitorInputs(baseline: CapturedSource, trace: MonitorTrace): CapturedSource {
  const inputs = monitorSourceInputs(trace);
  const files = baseline.files.filter(file => inputs.some(selected => file.path === selected || file.path.startsWith(selected + "/")));
  const found = new Set(files.map(file => file.path));
  for (const selected of inputs) if (!found.has(selected)) files.push({ path: selected, type: "missing" });
  files.sort((a,b) => a.path < b.path ? -1 : a.path > b.path ? 1 : 0);
  return { head: baseline.head, inputs, files, digest: digest(JSON.stringify({ inputs, files })) };
}

export async function verify({ repo, record, inputs, command, args = [], criterionIds, artifactPaths = [], outputArtifactPaths = [], run }: { repo?: string; record?: unknown; inputs?: unknown; command?: string; args?: string[]; criterionIds?: string[]; artifactPaths?: unknown; outputArtifactPaths?: unknown; run?: VerificationRunner } = {}): Promise<VerificationAttempt> {
  if (typeof command !== "string" || !command.trim() || command.includes("\0") || !Array.isArray(args) || args.some((value) => typeof value !== "string" || value.includes("\0"))) throw new Error("실제 검증 명령과 문자열 인자가 필요합니다.");
  if (run !== undefined && typeof run !== "function") throw new Error("테스트 실행기는 함수여야 합니다.");
  const argv                 = [...args]                                        ;
  const covered              = coverage(record, criterionIds)                   ;
  const root                 = await fs.realpath(repo ?? process.cwd())         ;
  const scoped = !run && monitorInvocation(record, command, args, covered);
  const sourceInputs = scoped ? monitorInputs : inputs;
  let source                 = await captureSource({ repo: root, inputs: sourceInputs, scope: scoped ? "chat007-monitor" : undefined })      ;
  const artifacts            = await captureArtifacts(root, artifactPaths)      ;
  const requestedOutputs = normalizeOutputArtifactPaths(outputArtifactPaths);
  const criteriaSnapshot     = coveredCriterionDefinitions(record, covered)     ;
  const criteria             = digest(JSON.stringify(criteriaSnapshot))         ;
  const executionEnvironment = await resolveExecutionEnvironment(root, command) ;
  const declared                = verificationScope(record, command, argv, covered)?.environment;
  const beforeDeclared          = declared && await captureDeclaredEnvironment(root, declared);
  const startedAt            = new Date().toISOString()                         ;
  let result: CommandResult                                                     ;
  const executableCommand    = executionEnvironment.executable?.path ?? command ;
  const invocation = { command: executableCommand, args: argv };
  try {
    result = run ? await timedPhase("injected_runner", () => run(invocation, { cwd: root, captureOutput: true }))
      : await runVerificationCommand(invocation, { cwd: root, env: declared ? declaredProcessEnvironment(root) : undefined, captureMonitor: !!scoped, captureTests: true, captureOutputs: requestedOutputs.length });
  }
  catch (error) { result = { code: null, signal: null, error: String(errorCode(error) ?? "runner_error") }; }
  const scripts = scoped ? monitorExecutionTrace(result) : undefined;
  if (scripts) source = projectMonitorInputs(source, scripts);
  let after: CapturedSource | null = null;
  try { after = await captureSource({ repo: root, inputs: source.inputs, scope: scoped ? "chat007-monitor" : undefined }); }
  catch { /* 실행 후 입력을 읽을 수 없어도 실패 시도 자체는 보존한다. */ }
  const sourceStable                    = source.digest === after?.digest ;
  let artifactsAfter: Artifact[] | null = null                            ;
  const artifactTests = new Map<string, TestObservation>();
  const inspectLog = (observations: Map<string, TestObservation>) => {
    let reads = 0;
    return (artifact: Artifact, content: Buffer) => {
      if (run || reads >= 8 || content.length > ARTIFACT_LOG_LIMIT || observations.has(artifact.digest)
        || !/\.(?:log|txt|tap)$/i.test(artifact.path)) return;
      reads += 1;
      try {
        const observation = readTestOutput(content.toString("utf8"));
        if (observation.recognized && (observation.cases.length || observation.omitted || observation.summary)) observations.set(artifact.digest, observation);
      } catch { /* 출력 해석은 원문의 해시 비교와 독립된 관측이다. */ }
    };
  };
  try {
    artifactsAfter = await captureArtifacts(root, artifacts.map(artifact => artifact.path), inspectLog(artifactTests));
  }
  catch { /* 원문 삭제·링크 전환도 실패 시도로 보존한다. */ }
  const artifactsStable   = artifactsAfter !== null && artifactIdentity(artifacts) === artifactIdentity(artifactsAfter) ;
  const processTests = run ? undefined : result.testObservation;
  const outputArtifacts: Artifact[] = [];
  if (!run && result.capturedOutput) {
    for (const [index, stream] of (["stdout", "stderr"] as const).entries()) {
      const file = requestedOutputs[index];
      const bytes = result.capturedOutput[stream];
      if (!file || !bytes) continue;
      try { outputArtifacts.push(await preserveVerificationOutput(root, file, bytes)); }
      catch { /* 기존 파일을 덮어쓰지 않으며 보관 실패는 실행 결과와 별개다. */ }
    }
  }
  const registeredTests = artifactsStable ? observedTestCases([...artifactTests.values()]) : undefined;

  const afterDeclared = declared && await captureDeclaredEnvironment(root, declared);
  const environmentStable = sameEnvironment(executionEnvironment, await resolveExecutionEnvironment(root, command))
    && (!declared || (beforeDeclared?.digest != null && beforeDeclared.digest === afterDeclared?.digest));
  const argumentsForRecord = argv.map((value, index) =>
    index > 0 && /^--?(?:password|secret|token|api[-_]?key)$/i.test(argv[index - 1])
      ? "[REDACTED]"
      : redactArgument(value)
  );
  return {
    id           : `attempt-${randomUUID()}` ,
    startedAt                                ,
    completedAt  : new Date().toISOString()  ,
    source                                   ,
    ...(scripts ? { monitorObservation: { version: 2 as const, scripts, declaredScopeDigest: digest(JSON.stringify(inputPaths(inputs))), values: structuredClone(monitorContract.observations) } } : {}),
    criteriaDigest    : criteria                                                                                                ,
    criteriaSnapshot                                                                                     ,
    criteriaScope     : "covered",
    command           : redactArgument(executableCommand)                                                                       ,
    requestedCommand  : redactArgument(command)                                                                                 ,
    commandDigest     : digest(JSON.stringify([command, ...argv])),
    args              : argumentsForRecord                                                                                      ,
    argumentsRedacted : command !== redactArgument(command) || argv.some((value, index) => value !== argumentsForRecord[index]) ,
    exitCode          : Number.isInteger(result?.code) ? result.code ?? null : null                                             ,
    signal            : result?.signal ?? null                                                                                  ,
    error             : result?.error ? String(result.error).replace(/[^A-Za-z0-9_-]/g, "").slice(0, 64) : null                 ,
    result       :    result?.code === 0
                  && !result.signal
                  && !result.error
                  && (!scoped || !!scripts)
                  &&  sourceStable
                  &&  artifactsStable
                  &&  environmentStable
      ? "passed"
      : "failed",
    criterionIds : covered                   ,
    sourceStable                             ,
    ...(artifacts.length ? { artifacts, artifactsStable } : {}),
    environment : executionEnvironment         ,
    ...(beforeDeclared ? { declaredEnvironment: beforeDeclared } : {}),
    environmentStable                          ,
    executor    : run ? "injected" : "process" ,
    ...(outputArtifacts.length ? { outputArtifacts } : {}),
    ...(processTests ? { testObservation: processTests, testObservationSource: "process-output" } as const : {}),
    ...(registeredTests ? { registeredTests } : {}),
    output      : run ? {
      stdout : outputSummary(result?.stdout, result?.outputTruncated),
      stderr : outputSummary(result?.stderr, result?.outputTruncated)
    } : result.output,
  };
}

function matchingCriterion(record: unknown, attempt: VerificationAttempt, criterionId: string): boolean {
  if (!Array.isArray(attempt.criterionIds) || !attempt.criterionIds.includes(criterionId) || !Array.isArray(attempt.criteriaSnapshot)) return false;
  if (digest(JSON.stringify(attempt.criteriaSnapshot)) !== attempt.criteriaDigest) return false;
  const previous = attempt.criteriaSnapshot.find(item => item.id === criterionId);
  if (!previous) return false;
  const current = criterionDefinitions(record).find(item => item.id === criterionId);
  return JSON.stringify(current) === JSON.stringify(previous);
}

export function criterionEvidence(record: unknown, attempt: VerificationAttempt, criterionId: string, evaluation: EvidenceEvaluation): EvidenceEvaluation {
  if (object(record) && record.id === monitorContract.workId && criterionId === monitorContract.criterion && !attempt.monitorObservation) {
    return { usable: false, reasons: [...new Set([...evaluation.reasons, "monitor_observation_mismatch"])] };
  }
  if (!Array.isArray(attempt.criterionIds) || !attempt.criterionIds.includes(criterionId)) {
    return { usable: false, reasons: [...new Set([...evaluation.reasons, "invalid_coverage"])] };
  }
  if (!evaluation.reasons.includes("criteria_changed") || !matchingCriterion(record, attempt, criterionId)) return evaluation;
  const reasons = evaluation.reasons.filter(reason => reason !== "criteria_changed");
  return { usable: reasons.length === 0, reasons };
}

/** 읽기 전용 화면은 같은 판정에 한도와 경로 제한을 적용한 관측값을 제공한다. */
export interface EvidenceObservations {
  source(inputs: string[], scope?: "chat007-monitor"): Promise<string>;
  artifacts(paths: string[]): Promise<Artifact[]>;
  environment(command: string): Promise<ExecutionEnvironment>;
  observedEnvironment(observation: VerificationEnvironmentObservation): Promise<string>;
}

function memoizeObservation<Args extends unknown[], Result>(read: (...args: Args) => Promise<Result>) {
  const pending = new Map<string, Promise<Result>>();
  return (...args: Args) => {
    const key = JSON.stringify(args);
    let result = pending.get(key);
    if (!result) { result = read(...args); pending.set(key, result); }
    return result;
  };
}

function createEvidenceSnapshot(repo: string, observations?: EvidenceObservations) {
  const root = memoizeObservation(() => fs.realpath(repo));
  return {
    source: memoizeObservation(async (inputs: string[], scope?: "chat007-monitor") => observations
      ? observations.source(inputs, scope) : (await captureSource({ repo: await root(), inputs, scope })).digest),
    artifacts: memoizeObservation(async (paths: string[]) => observations ? observations.artifacts(paths) : captureArtifacts(await root(), paths)),
    environment: memoizeObservation(async (command: string) => observations ? observations.environment(command) : resolveExecutionEnvironment(await root(), command)),
    observedEnvironment: memoizeObservation(async (observation: VerificationEnvironmentObservation) => observations
      ? observations.observedEnvironment(observation) : observeVerificationEnvironment(await root(), observation)),
    declaredEnvironment: memoizeObservation(async (environment: NonNullable<VerificationScope["environment"]>) => captureDeclaredEnvironment(await root(), environment)),
  };
}

export function createCriterionEvidenceReader(options: {
  repo: string;
  record: unknown;
  attempts: readonly VerificationAttempt[];
  continuation?: { authorizedAt: unknown; verificationStart?: unknown };
  observations?: EvidenceObservations;
}) {
  const { repo, record, attempts, continuation, observations } = options;
  const chronological = currentVerifications(attempts, continuation);
  // 같은 읽기 요청의 관측만 공유하며 새 reader는 파일과 환경을 다시 관측한다.
  const snapshot = createEvidenceSnapshot(repo, observations);
  const evaluations = new Map<VerificationAttempt, Promise<EvidenceEvaluation>>();

  return async (criterionId: string) => {
    const results: { attempt: VerificationAttempt; reasons: string[] }[] = [];
    const latest = latestVerificationGroup(chronological.filter(attempt => attempt.criterionIds.includes(criterionId)));
    for (const attempt of latest) {
      let pending = evaluations.get(attempt);
      if (!pending) {
        pending = evaluateEvidenceSnapshot({ repo, record, attempt, observations }, snapshot);
        evaluations.set(attempt, pending);
      }
      const evaluation = await pending;
      results.push({ attempt, reasons: criterionEvidence(record, attempt, criterionId, evaluation).reasons });
    }
    return results;
  };
}

type EvidenceOptions = { repo?: string; record?: unknown; attempt?: VerificationAttempt; criterionId?: string; observations?: EvidenceObservations };
export async function evaluateEvidence(options: EvidenceOptions = {}): Promise<EvidenceEvaluation> {
  return evaluateEvidenceSnapshot(options);
}

async function evaluateEvidenceSnapshot({ repo, record, attempt, criterionId, observations }: EvidenceOptions, snapshot?: ReturnType<typeof createEvidenceSnapshot>): Promise<EvidenceEvaluation> {
  const reasons: string[] = [];
  if (!attempt || typeof attempt.id !== "string" || !/^attempt-[a-f0-9-]+$/i.test(attempt.id) || !HASH.test(attempt.source?.digest ?? "") || !HASH.test(attempt.criteriaDigest ?? "") || typeof attempt.command !== "string" || !attempt.command.trim() || attempt.command.includes("\0")) return { usable: false, reasons: ["invalid_attempt"] };
  if (attempt.executor !== "process") reasons.push("untrusted_executor");
  if (attempt.result !== "passed" || attempt.exitCode !== 0 || attempt.signal || attempt.error || attempt.sourceStable !== true || attempt.environmentStable !== true) reasons.push("verification_failed");
  if (!Array.isArray(attempt.args) || attempt.args.some(arg => typeof arg !== "string" || arg.includes("\0"))) {
    return { usable: false, reasons: [...reasons, "invalid_attempt"] };
  }
  try { coverage(record, attempt.criterionIds); }
  catch { return { usable: false, reasons: [...reasons, "invalid_coverage"] }; }
  const currentCriteria = attempt.criteriaScope === "covered"
    ? digest(JSON.stringify(coveredCriterionDefinitions(record, attempt.criterionIds))) : criteriaDigest(record);
  if (attempt.criteriaDigest !== currentCriteria) reasons.push("criteria_changed");
  let currentArgv = [attempt.requestedCommand ?? attempt.command, ...attempt.args];
  let declared: VerificationScope["environment"];
  try {
    let expectedDeclaredInputs: string[] | undefined;
    if (object(record) && object(record.workflow) && record.workflow.inputs) {
      const authorized = authorizedAttemptArgv(record.workflow, attempt);
      if (!authorized) reasons.push("command_authorization_changed");
      else {
        currentArgv = authorized;
        declared = verificationScope(record, authorized[0], authorized.slice(1), attempt.criterionIds)?.environment;
        expectedDeclaredInputs = verificationSourceInputs(record, authorized[0], authorized.slice(1), attempt.criterionIds);
      }
    }
    if (attempt.monitorObservation !== undefined) {
      const receipt = attempt.monitorObservation;
      const scripts = receipt?.version === 2 && validMonitorTrace(receipt.scripts) ? receipt.scripts : undefined;
      const expectedObservedInputs = scripts ? monitorSourceInputs(scripts) : monitorInputs;
      const current = monitorInvocation(record, attempt.requestedCommand, attempt.args, attempt.criterionIds);
      const previous = monitorInvocation(record, attempt.requestedCommand, attempt.args, attempt.criterionIds, previousMonitorCriterion);
      const values = previous ? { ...monitorContract.observations, agent: "WWW Agent" } : monitorContract.observations;
      if (!receipt || (receipt.version !== 1 && !scripts) || attempt.command !== attempt.environment?.executable?.path || !(current || previous)
        || JSON.stringify(attempt.source.inputs) !== JSON.stringify(expectedObservedInputs) || !observedMonitorOutput(attempt.output?.stdout, scripts, values)
        || JSON.stringify(receipt.values) !== JSON.stringify(values)) reasons.push("monitor_observation_mismatch");
      if (!expectedDeclaredInputs || receipt?.declaredScopeDigest !== digest(JSON.stringify(expectedDeclaredInputs))) reasons.push("scope_changed");
    } else {
      if (object(record) && record.id === monitorContract.workId && JSON.stringify(attempt.criterionIds) === '["AC-11"]') reasons.push("monitor_observation_mismatch");
      if (expectedDeclaredInputs && JSON.stringify(expectedDeclaredInputs) !== JSON.stringify(inputPaths(attempt.source.inputs))) reasons.push("scope_changed");
    }
  } catch { reasons.push("invalid_attempt"); }
  const root = await fs.realpath(repo ?? process.cwd());
  const command = attempt.argumentsRedacted && !attempt.commandDigest
    ? attempt.environment?.executable?.path ?? attempt.command : currentArgv[0];
  try {
    const environment = snapshot ? await snapshot.environment(command) : observations ? await observations.environment(command) : await resolveExecutionEnvironment(root, command);
    if (!sameEnvironment(attempt.environment, environment)) reasons.push("environment_changed");
  } catch (error) {
    if (!observations) throw error;
    reasons.push("environment_unavailable");
  }
  const priorDeclared = attempt.declaredEnvironment;
  if (declared || priorDeclared) {
    if (!declared || !validEnvironmentObservation(priorDeclared)
      || declared.gitHistory !== priorDeclared.gitHistory
      || JSON.stringify(declared.tools) !== JSON.stringify(priorDeclared.tools)
      || JSON.stringify(declared.environmentPaths) !== JSON.stringify(priorDeclared.environmentPaths)) reasons.push("environment_scope_changed");
    // 대시보드의 제한 관찰은 선언한 환경 경로·Git 이력을 순회할 권한이 없다.
    // 이미 읽은 source/artifact 결과는 계속 판정해 알려진 stale을 숨기지 않는다.
    else if (observations) reasons.push("declared_environment_unavailable");
    else {
      const current = snapshot ? await snapshot.declaredEnvironment(declared) : await captureDeclaredEnvironment(root, declared);
      if (current.digest === null || priorDeclared.digest === null) reasons.push("declared_environment_unavailable");
      else if (current.digest !== priorDeclared.digest) reasons.push("declared_environment_changed");
    }
  }
  if (attempt.environmentObservation !== undefined) {
    const observation = attempt.environmentObservation;
    if (!validEnvironmentObservation(observation)) reasons.push('invalid_environment_observation');
    else if (observation.digest === null) reasons.push('environment_observation_unavailable');
    else {
      try {
        if (await (snapshot ? snapshot.observedEnvironment(observation) : observations ? observations.observedEnvironment(observation) : observeVerificationEnvironment(root, observation)) !== observation.digest) reasons.push('observed_environment_changed');
      } catch { reasons.push('environment_observation_unavailable'); }
    }
  }
  try {
    const scope = attempt.monitorObservation ? "chat007-monitor" : undefined;
    const current = snapshot ? await snapshot.source(attempt.source.inputs, scope) : observations ? await observations.source(attempt.source.inputs, scope) : (await captureSource({ repo, inputs: attempt.source.inputs, scope })).digest;
    if (current !== attempt.source.digest) reasons.push("source_changed");
  } catch { reasons.push("source_unavailable"); }
  if (attempt.artifacts !== undefined) {
    if (!Array.isArray(attempt.artifacts) || !attempt.artifacts.length || attempt.artifacts.some((artifact) => !artifact || typeof artifact.path !== "string" || !Number.isSafeInteger(artifact.size) || artifact.size < 0 || !HASH.test(artifact.digest ?? ""))) reasons.push("artifacts_invalid");
    else {
      if (attempt.artifactsStable !== true) reasons.push("verification_failed");
      try {
        const paths = attempt.artifacts.map(artifact => artifact.path);
        const current = snapshot ? await snapshot.artifacts(paths) : observations ? await observations.artifacts(paths) : await captureArtifacts(root, paths);
        if (artifactIdentity(current) !== artifactIdentity(attempt.artifacts)) reasons.push("artifacts_changed");
      } catch { reasons.push("artifacts_unavailable"); }
    }
  }
  const evaluation = { usable: reasons.length === 0, reasons: [...new Set(reasons)] };
  return criterionId === undefined ? evaluation : criterionEvidence(record, attempt, criterionId, evaluation);
}

function inline(value: unknown) { return String(value).replace(/`/g, "\\`").replace(/[\r\n]/g, " "); }

export function verificationCommandFailed(attempt: VerificationAttempt): boolean {
  return Boolean(attempt.signal || attempt.error || (typeof attempt.exitCode === "number" && attempt.exitCode !== 0));
}

export function renderAttempt(attempt: VerificationAttempt) {
  if (!attempt || !/^attempt-[a-f0-9-]+$/i.test(attempt.id ?? "")) throw new Error("검증 시도의 올바른 ID가 필요합니다.");
  const commandResult = verificationCommandFailed(attempt) ? "실패" : attempt.exitCode === 0 ? "정상 종료" : "미확인";
  return [
    `<a id="${attempt.id}"></a>`,
    `## 검증 시도 — ${attempt.completedAt}`,
    "",
    `- 시도 ID: \`${attempt.id}\``,
    `- 실행 시각: ${attempt.startedAt} ~ ${attempt.completedAt}`,
    `- 명령과 인자: \`${inline(JSON.stringify([attempt.command, ...attempt.args]))}\``,
    `- 명령 결과: ${commandResult}, 종료 코드 ${attempt.exitCode ?? "미확인"}, 신호 ${attempt.signal ?? "없음"}`,
    `- 검증 시도 결과: ${attempt.result === "passed" ? "통과" : "증거 불충족"}`,
    `- 실행기: ${attempt.executor === "process" ? "실제 자식 프로세스" : "테스트 주입 실행기 — 완료 증거로 사용하지 않음"}`,
    `- 관련 기준: ${attempt.criterionIds.map((id) => `\`${inline(id)}\``).join(", ")}`,
    ...(attempt.monitorObservation ? [`- AC-11 화면 관찰값: \`${inline(JSON.stringify(attempt.monitorObservation.values))}\``] : []),
    `- 소스 HEAD: \`${attempt.source.head ?? "없음"}\``,
    `- 검증 입력: ${attempt.source.inputs.map((value) => `\`${inline(value)}\``).join(", ")}`,
    `- 소스 식별: \`${attempt.source.digest}\``,
    `- 기준 정의 식별: \`${attempt.criteriaDigest}\``,
    `- 검증 중 소스 유지: ${attempt.sourceStable ? "확인" : "변경 감지"}`,
    `- 검증 중 실행 환경 유지: ${attempt.environmentStable ? "확인" : "확인 실패"}`,
    ...(attempt.artifacts?.length ? [
      `- 검증 의존 원문: ${attempt.artifacts.map((artifact) => `\`${inline(artifact.path)}\` (${artifact.size}바이트, sha256 ${artifact.digest})`).join(", ")}`,
      `- 검증 중 원문 유지: ${attempt.artifactsStable ? "확인" : "변경 또는 읽기 실패 감지"}`,
    ] : []),
    `- 출력 크기: stdout ${attempt.output?.stdout?.bytes ?? 0}바이트, stderr ${attempt.output?.stderr?.bytes ?? 0}바이트`,
    `- 실행 원문: ${attempt.outputArtifacts?.length
      ? attempt.outputArtifacts.map(artifact => "`" + inline(artifact.path) + "` (" + artifact.size + "바이트, sha256 " + artifact.digest + ")").join(", ")
      : "보관하지 않음"}`,
    "- 한계: 선언한 입력과 기준만 검사한다. 명령 종료와 기준 연결의 적절성은 별도 검토하며 현재 적용 여부는 소스·기준·실행 환경을 다시 대조한다.",
  ].join("\n");
}

/** 같은 프로세스에서 직접 관측한 검증만 보유한다. 디스크의 과거 PASS는 가져오지 않는다. */
export interface VerificationSession { readonly id: string }
export interface VerificationSessionOptions {
  checkId: string;
  scenario: string;
  phase: 'focused' | 'common' | 'integration';
  maxAgeMs: number;
  tools: string[];
  environmentPaths: string[];
  environmentObserved: boolean;
}
export interface VerificationReuseDecision {
  id: string;
  sessionId: string;
  checkId: string;
  scenario: string;
  phase: VerificationSessionOptions['phase'];
  action: 'reused' | 'executed';
  reasons: string[];
  sourceAttemptId: string | null;
  attemptId: string;
  environmentDigest: string | null;
  checkedAt: string;
  elapsedMs: number;
  processExecutions: 0 | 1;
}
interface SessionCandidate {
  signature: string;
  attempt: VerificationAttempt;
  observation: string | null;
  capturedAt: number;
}
interface SessionState {
  options: VerificationSessionOptions;
  candidates: SessionCandidate[];
  tail: Promise<void>;
  lastFailureAttemptId: string | null;
}
const verificationSessions = new WeakMap<VerificationSession, SessionState>();
const verificationReuseTickets = new Map<string, { session: VerificationSession; candidate: SessionCandidate; root: string; options: VerificationSessionOptions }>();

export function createVerificationSession(options: VerificationSessionOptions): VerificationSession {
  if (!options.checkId?.trim() || !options.scenario?.trim() || !['focused', 'common', 'integration'].includes(options.phase)
    || !Number.isFinite(options.maxAgeMs) || options.maxAgeMs <= 0 || options.maxAgeMs > 3_600_000
    || !Array.isArray(options.tools) || !options.tools.length || options.tools.some(tool => typeof tool !== 'string' || !tool.trim())
    || !Array.isArray(options.environmentPaths) || options.environmentPaths.some(file => typeof file !== 'string' || !file.trim())
    || typeof options.environmentObserved !== 'boolean') throw new Error('재사용에는 검사·시나리오·단계·관측 범위와 1시간 이하 유효기간이 필요합니다.');
  const session = Object.freeze({ id: `verification-session-${randomUUID()}` });
  verificationSessions.set(session, { options: structuredClone(options), candidates: [], tail: Promise.resolve(), lastFailureAttemptId: null });
  return session;
}

// 환경변수 값은 저장하지 않는다. 의존 트리와 명시한 외부 설정·도구는 읽기만 한다.
async function captureDeclaredEnvironment(root: string, options: NonNullable<VerificationScope["environment"]>): Promise<VerificationEnvironmentObservation> {
  try { return { version: 1, ...options, digest: await observeVerificationEnvironment(root, options, false) }; }
  catch { return { version: 1, ...options, digest: null }; }
}

async function observeVerificationEnvironment(root: string, options: NonNullable<VerificationScope['environment']>, sessionWide = true): Promise<string> {
  const os = await import('node:os');
  const entries: unknown[] = [];
  const fileDigests = new Map<string, string>();
  async function visit(file: string, ancestors: Set<string>): Promise<void> {
    let stat;
    try { stat = await fs.lstat(file); }
    catch (error) { if (errorCode(error) !== 'ENOENT') throw error; entries.push([file, 'missing']); return; }
    const resolved = await fs.realpath(file);
    if (stat.isSymbolicLink()) {
      entries.push([file, 'symlink', resolved]);
      if (ancestors.has(resolved)) throw new Error('environment_symlink_cycle');
      await visit(resolved, ancestors);
    } else if (stat.isDirectory()) {
      if (ancestors.has(resolved)) throw new Error('environment_directory_cycle');
      entries.push([file, 'directory', stat.mode & 0o777]);
      const next = new Set([...ancestors, resolved]);
      for (const name of (await fs.readdir(file)).sort()) await visit(path.join(file, name), next);
    } else if (stat.isFile()) {
      let content = fileDigests.get(resolved);
      if (content === undefined) {
        content = digest(await fs.readFile(file));
        fileDigests.set(resolved, content);
      }
      entries.push([file, 'file', stat.mode & 0o777, content]);
    }
    else throw new Error('environment_special_file');
  }
  const paths = sessionWide ? ["node_modules", ...options.environmentPaths] : options.environmentPaths;
  for (const file of [...new Set(paths)].sort()) await visit(path.resolve(root, file), new Set());
  const tools = [];
  for (const tool of [...new Set(sessionWide ? [process.execPath, ...options.tools] : options.tools)].sort()) {
    const observed = await resolveExecutionEnvironment(root, tool);
    if (!observed.executable) throw new Error('environment_tool_unavailable');
    tools.push([tool, observed]);
  }
  const env = sessionWide ? process.env : declaredProcessEnvironment(root);
  if (options.gitHistory) {
    const commands = [["rev-parse", "--is-shallow-repository", "HEAD"], ["rev-list", "--first-parent", "HEAD"]];
    const history = await Promise.all(commands.map(args => exec("git", args, { cwd: root, env, maxBuffer: 32 * 1024 * 1024 })));
    entries.push(["git-history", ...history.map(result => digest(result.stdout))]);
  }
  return digest(JSON.stringify({ root, host: os.hostname(), release: os.release(),
    ...(sessionWide ? { node: process.version } : {}),
    env: Object.entries(env).sort(([a], [b]) => a.localeCompare(b)), tools, entries }));
}

/** 기존 core 판정을 추가 조건으로만 좁힌다. 주입 실행은 후보가 되어도 재사용할 수 없다. */
export async function verifyInSession(session: VerificationSession, options: Parameters<typeof verify>[0], forceRun = false) {
  const state = verificationSessions.get(session);
  if (!state || !options) throw new Error('현재 프로세스에서 생성한 검증 세션이 필요합니다.');
  const previous = state.tail;
  let release = () => {};
  state.tail = new Promise<void>(resolve => { release = resolve; });
  await timedPhase("session_queue", () => previous);
  try {
    const started = performance.now();
    const root = await fs.realpath(options.repo ?? process.cwd());
    const paths: unknown = options.artifactPaths ?? [];
    if (!Array.isArray(paths) || paths.some(file => typeof file !== 'string')) throw new Error('아티팩트 경로 배열이 필요합니다.');
    const outputs = normalizeOutputArtifactPaths(options.outputArtifactPaths ?? []);
    const signature = digest(JSON.stringify([root, options.command, options.args ?? [], [...(options.criterionIds ?? [])].sort(), [...new Set(paths)].sort(), outputs]));
    const candidate = [...state.candidates].reverse().find(item => item.signature === signature);
    const reasons: string[] = [];
    if (forceRun) reasons.push('forced_after_record_change');
    if (outputs.length) reasons.push('fresh_output_requested');
    let observation: string | null = null;
    const observedOptions = { ...state.options, tools: [...state.options.tools, ...(options.command ? [options.command] : [])] };
    if (!state.options.environmentObserved) reasons.push('environment_unobserved');
    else {
      try { observation = await observeVerificationEnvironment(root, observedOptions); }
      catch { reasons.push('environment_observation_unavailable'); }
    }
    if (!candidate) {
      reasons.push('no_session_observation');
      if (state.lastFailureAttemptId) reasons.push('prior_session_failure');
    }
    else {
      if (performance.now() - candidate.capturedAt > state.options.maxAgeMs) reasons.push('observation_expired');
      if (!candidate.observation || candidate.observation !== observation) reasons.push('observed_environment_changed');
      if (candidate.attempt.argumentsRedacted) reasons.push('arguments_redacted');
      if (options.run) reasons.push('injected_request');
      if (object(options.record) && object(options.record.workflow) && Array.isArray(options.record.workflow.verifications)) {
        const recorded = options.record.workflow.verifications.filter(item => object(item) && Array.isArray(item.criterionIds) && item.criterionIds.some(id => options.criterionIds?.includes(String(id))));
        const latest = recorded.at(-1);
        if (object(latest) && latest.id !== candidate.attempt.id) reasons.push('newer_recorded_verification');
      }
      const proof = candidate.attempt.monitorObservation;
      if (proof && proof.declaredScopeDigest !== digest(JSON.stringify(inputPaths(options.inputs)))) reasons.push("requested_scope_changed");
      const requestedSource = await captureSource({ repo: root, inputs: proof?.version === 2 && validMonitorTrace(proof.scripts) ? monitorSourceInputs(proof.scripts) : proof ? monitorInputs : options.inputs, scope: proof ? "chat007-monitor" : undefined });
      if (JSON.stringify(requestedSource.inputs) !== JSON.stringify(candidate.attempt.source.inputs)) reasons.push('requested_scope_changed');
      if (requestedSource.digest !== candidate.attempt.source.digest) reasons.push('source_changed');
      const evaluation = await evaluateEvidence({ repo: root, record: options.record, attempt: candidate.attempt });
      reasons.push(...evaluation.reasons);
    }
    let attempt: VerificationAttempt;
    const reused = candidate !== undefined && reasons.length === 0;
    for (const reason of reasons) timingEvent({ event: "dispatch_reason", reason });
    if (reused) attempt = structuredClone(candidate.attempt);
    else {
      attempt = await verify(options);
      let after: string | null = null;
      if (observation) {
        try { after = await observeVerificationEnvironment(root, observedOptions); }
        catch { reasons.push('environment_observation_unavailable_after'); }
        if (after !== observation) {
          reasons.push('observed_environment_unstable');
          attempt.environmentStable = false;
          attempt.result = 'failed';
        }
      }
      if (state.options.environmentObserved) {
        // 실행 전 관측만 증거에 결속한다. 나중의 환경을 과거 실행의 관측으로 대체하지 않는다.
        attempt.environmentObservation = { version: 1, tools: [...observedOptions.tools], environmentPaths: [...observedOptions.environmentPaths], digest: observation };
        if (observation === null) {
          attempt.environmentStable = false;
          attempt.result = 'failed';
        }
      }
      // 실패·불안정한 최근 결과도 보유하여 과거 성공으로 되돌아가지 않는다.
      if (attempt.result !== 'passed' || attempt.executor !== 'process') {
        state.candidates = [];
        state.lastFailureAttemptId = attempt.id;
      } else state.candidates = state.candidates.filter(item => item.signature !== signature);
      state.candidates.push({ signature, attempt: structuredClone(attempt), observation: after === observation ? observation : null, capturedAt: performance.now() });
    }
    const reuse: VerificationReuseDecision = {
      id: `verification-use-${randomUUID()}`, sessionId: session.id, checkId: state.options.checkId,
      scenario: state.options.scenario, phase: state.options.phase, action: reused ? 'reused' : 'executed',
      reasons: reused ? ['current_core_and_observations_match'] : [...new Set(reasons)],
      sourceAttemptId: candidate?.attempt.id ?? null, attemptId: attempt.id, environmentDigest: observation,
      checkedAt: new Date().toISOString(), elapsedMs: performance.now() - started, processExecutions: reused || options.run ? 0 : 1,
    };
    if (reused && candidate) {
      for (const [id, ticket] of verificationReuseTickets) {
        if (performance.now() - ticket.candidate.capturedAt > ticket.options.maxAgeMs) verificationReuseTickets.delete(id);
      }
      verificationReuseTickets.set(reuse.id, { session, candidate, root, options: observedOptions });
    }
    return { attempt, reuse };
  } finally { release(); }
}

/** 원장 잠금을 얻은 호출자가 환경·만료·세션을 다시 확인하고 실제 저장까지 세션을 동결한다. */
export async function withVerificationReuse<T>(id: string, repo: string, attempt: VerificationAttempt, record: () => Promise<T>): Promise<T> {
  const ticket = verificationReuseTickets.get(id);
  if (!ticket) throw new Error('reuse_record_changed: process_session_observation_missing');
  const state = verificationSessions.get(ticket.session);
  if (!state) throw new Error('reuse_record_changed: process_session_missing');
  const previous = state.tail;
  let release = () => {};
  state.tail = new Promise<void>(resolve => { release = resolve; });
  await previous;
  try {
    const current = () => state.candidates.includes(ticket.candidate) && performance.now() - ticket.candidate.capturedAt <= ticket.options.maxAgeMs;
    if (!current() || ticket.root !== await fs.realpath(repo) || digest(JSON.stringify(attempt)) !== digest(JSON.stringify(ticket.candidate.attempt))) throw new Error('reuse_record_changed: session_candidate_changed_or_expired');
    let environment: string;
    try { environment = await observeVerificationEnvironment(ticket.root, ticket.options); }
    catch { throw new Error('reuse_record_changed: environment_observation_unavailable_at_record'); }
    if (!current() || environment !== ticket.candidate.observation) throw new Error('reuse_record_changed: environment_or_session_changed_at_record');
    return await record();
  } finally { release(); }
}
