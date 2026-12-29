import { describe, expect, test } from "bun:test";
import { assessEvaluation } from "../scripts/woo-harness/verification.ts";
import { bunTestCommand, evaluationCommand, runEvaluationCheck } from "../scripts/woo-harness/evaluation.ts";
import { copyDirectorySnapshot, copyProjectSnapshot, snapshotLinkTarget, verifyProjectSnapshot } from "../scripts/woo-harness/snapshot.ts";
import { configureDiscoveredEnvironment, createRun, discoverEvaluation, evaluateRun, evaluationEnvironment, executeNative, freezeDiscoveredEvaluation, freezeEvaluation, prepareRun, readRun, registerRun, type EvaluationPlan } from "../scripts/woo-harness/state.ts";
import { modeFor, resume, status, validateStorePath, writeScopeFor } from "../scripts/woo-harness/cli.ts";
import { evaluatorImplementationDigest, runtimeBinaryDigest } from "../scripts/woo-harness/environment.ts";
import { accessFingerprint, rememberReview403, reviewAccessBlocked } from "../scripts/woo-harness/review-provider.ts";
import { inspectWorkLock, withWorkLock } from "../scripts/workflow/lock.ts";
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { once } from "node:events";
import { copyFile, mkdtemp, mkdir, readFile, readdir, readlink, realpath, rm, stat, symlink, unlink, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const productDriver = "const { execFileSync } = require('node:child_process'); execFileSync(process.execPath, process.argv.slice(1));\n";

async function fixtureLogDigests(stdout: string, stderr: string) {
  const digest = async (file: string) => createHash("sha256").update(await readFile(file)).digest("hex");
  return { stdoutDigest: await digest(stdout), stderrDigest: await digest(stderr) };
}

const frozen = {
  candidateDigest: "a".repeat(64),
  evaluatorDigest: "b".repeat(64),
  environmentDigest: "c".repeat(64),
  expectedIds: ["positive", "counterexample"],
};

const result = {
  candidateDigest: frozen.candidateDigest,
  evaluatorDigest: frozen.evaluatorDigest,
  environmentDigest: frozen.environmentDigest,
  executor: "process" as const,
  exitCode: 0,
  ids: ["positive", "counterexample"],
  failedIds: [],
};

test("Windows 상대 symlink 대상만 OS 독립 snapshot 구분자로 정규화한다", () => {
  expect(snapshotLinkTarget("nested\\target", "win32")).toBe("nested/target");
  expect(snapshotLinkTarget("nested\\target", "darwin")).toBe("nested\\target");
});

/** 평가 동결은 Codex 실행 파일의 현재 바이트를 식별하므로, 전역 설치에 의존하지 않는 fixture를 둔다. */
async function installCodexFixture() {
  const directory = await mkdtemp(path.join(os.tmpdir(), "www-codex-fixture-"));
  const executable = path.join(directory, process.platform === "win32" ? "codex.exe" : "codex");
  await copyFile(process.execPath, executable);
  const previous = process.env.PATH;
  process.env.PATH = [directory, previous].filter(Boolean).join(path.delimiter);
  return async () => {
    if (previous === undefined) delete process.env.PATH;
    else process.env.PATH = previous;
    await rm(directory, { recursive: true, force: true });
  };
}

/** Windows에서는 cmd shim 대신 Bun이 만든 실제 exe를 provider가 찾아 실행하게 한다. */
async function installReviewCodexFixture(directory: string, body: string) {
  const source = `#!/usr/bin/env node\n${body}`;
  if (process.platform === "win32") {
    const entry = path.join(directory, "review-fixture.ts");
    await writeFile(entry, source);
    const bun = execFileSync("bun", ["--print", "process.execPath"], { encoding: "utf8" }).trim();
    execFileSync(bun, ["build", "--compile", "--compile-executable-path", bun, entry, "--outfile", path.join(directory, "codex.exe")], { cwd: directory, timeout: 120_000 });
  } else {
    await writeFile(path.join(directory, "codex"), source, { mode: 0o755 });
  }
}

test("읽기 전용 발견 원문과 다른 평가를 거부하고 편집 전 한 번만 동결한다", async () => {
  const uninstallCodex = await installCodexFixture();
  const temporary = await mkdtemp(path.join(os.homedir(), ".woo-auto-evaluation-"));
  try {
    const source = path.join(temporary, "source");
    const store = path.join(temporary, "store");
    await mkdir(source);
    await mkdir(store);
    execFileSync("git", ["init", "-q", source]);
    await writeFile(path.join(source, "file.txt"), "before");
    const run = await createRun({ store, project: source, request: "개선해줘", mode: "QUICK", writeScope: "isolated-copy", acceptance: ["원래 조건"], automaticEvaluation: true });
    const answer = JSON.stringify({ summary: "발견", problem: "기준", hypothesis: "가설", refutation: "반박", acceptance: ["추가 조건"], plan: { cases: [{ id: "case.txt", input: "before", expected: "after" }], checks: [{ id: "case", command: "node", args: ["-e", "", "{case}"] }] } });
    const nativeId = `native-${crypto.randomUUID()}`;
    const logs = path.join(store, run.id, nativeId);
    await mkdir(logs);
    const logId = crypto.randomUUID();
    const stdout = path.join(logs, `${logId}.stdout.log`);
    const stderr = path.join(logs, `${logId}.stderr.log`);
    await writeFile(stdout, [{ type: "thread.started" }, { type: "item.completed", item: { type: "agent_message", phase: "final_answer", text: answer } }, { type: "turn.completed" }].map(item => JSON.stringify(item)).join("\n"));
    await writeFile(stderr, "");
    const file = path.join(store, run.id, "run.json");
    const record = JSON.parse(await readFile(file, "utf8"));
    record.nativeCalls = 1;
    record.discovery = { id: nativeId, status: "passed", startedAt: Date.now(), finishedAt: Date.now(), pid: null, outcome: "passed", stdout, stderr, ...await fixtureLogDigests(stdout, stderr), answer, candidateChanged: false, skills: ["woo-verification"], skillDigest: "a".repeat(64) };
    await writeFile(file, JSON.stringify(record));
    const proposed = JSON.parse(answer).plan;
    await expect(freezeEvaluation(store, run.id, { ...proposed, cases: [] })).rejects.toThrow();
    const originalDiscovery = await readFile(stdout, "utf8");
    const [start, ...events] = originalDiscovery.split("\n");
    await writeFile(stdout, [start, JSON.stringify({ type: "item.started", item: { id: "중간 사건" } }), ...events].join("\n"));
    await expect(freezeDiscoveredEvaluation(store, run.id)).rejects.toThrow(/발견 결과/);
    await writeFile(stdout, originalDiscovery);
    await writeFile(stderr, "stderr 변조");
    await expect(freezeDiscoveredEvaluation(store, run.id)).rejects.toThrow(/발견 결과/);
    await writeFile(stderr, "");
    const toolsDirectory = path.join(temporary, "tools");
    await mkdir(toolsDirectory);
    await writeFile(path.join(toolsDirectory, "fixture"), "도구");
    await configureDiscoveredEnvironment(store, run.id, { toolsDirectory });
    await configureDiscoveredEnvironment(store, run.id, { toolsDirectory });
    await expect(configureDiscoveredEnvironment(store, run.id, { npmCache: toolsDirectory })).rejects.toThrow(/변경/);
    const frozenRun = await freezeDiscoveredEvaluation(store, run.id);
    expect(frozenRun.evaluation?.plan).toEqual({ ...proposed, environment: { toolsDirectory } });
    expect(frozenRun.acceptance).toEqual(["원래 조건", "추가 조건"]);
    expect((await freezeDiscoveredEvaluation(store, run.id)).nativeCalls).toBe(1);
    await expect(freezeEvaluation(store, run.id, { ...proposed, cases: [{ id: "other", input: "x", expected: "y" }] })).rejects.toThrow(/변경/);
    if (process.platform === "darwin") {
      await writeFile(stdout, "변조");
      const blocked = await executeNative(store, run.id);
      expect(blocked.phase).toBe("BLOCKED");
      expect(blocked.nativeCalls).toBe(1);
      expect(blocked.reason).toContain("발견 원문");
    }
  } finally {
    await rm(temporary, { recursive: true, force: true });
    await uninstallCodex();
  }
}, 30_000);

test("발견 호출이 중단되면 같은 실행에서 재호출하지 않는다", async () => {
  if (process.platform !== "darwin") return;
  const temporary = await mkdtemp(path.join(os.homedir(), ".woo-auto-interrupted-"));
  try {
    const source = path.join(temporary, "source");
    const store = path.join(temporary, "store");
    await mkdir(source);
    await mkdir(store);
    execFileSync("git", ["init", "-q", source]);
    await writeFile(path.join(source, "file.txt"), "before");
    const run = await createRun({ store, project: source, request: "개선해줘", mode: "QUICK", writeScope: "isolated-copy", acceptance: ["원래 조건"], automaticEvaluation: true });
    const file = path.join(store, run.id, "run.json");
    const record = JSON.parse(await readFile(file, "utf8"));
    record.nativeCalls = 1;
    record.discovery = { id: `native-${crypto.randomUUID()}`, status: "started", startedAt: Date.now(), finishedAt: null, pid: null, outcome: null, stdout: null, stderr: null, answer: null, candidateChanged: null, skills: ["woo-verification"], skillDigest: "a".repeat(64) };
    await writeFile(file, JSON.stringify(record));
    const blocked = await discoverEvaluation(store, run.id);
    expect(blocked.phase).toBe("BLOCKED");
    expect(blocked.discovery?.status).toBe("interrupted");
    expect((await resume(store, run.id)).nativeCalls).toBe(1);
    expect(await readFile(path.join(source, "file.txt"), "utf8")).toBe("before");
  } finally { await rm(temporary, { recursive: true, force: true }); }
});

test("자동 평가 사례가 기준과 후보에서 모두 통과하면 QUICK도 개선으로 채택하지 않는다", async () => {
  if (process.platform !== "darwin") return;
  const temporary = await mkdtemp(path.join(os.homedir(), ".woo-auto-comparison-"));
  try {
    const source = path.join(temporary, "source");
    const store = path.join(temporary, "store");
    await mkdir(source);
    await mkdir(store);
    execFileSync("git", ["init", "-q", source]);
    await writeFile(path.join(source, "file.txt"), "after");
    const run = await createRun({ store, project: source, request: "개선해줘", mode: "QUICK", writeScope: "isolated-copy", acceptance: ["원래 조건"], automaticEvaluation: true });
    const plan = { cases: [{ id: "case.txt", input: "fixture", expected: "after" }], checks: [{ id: "case", command: "node", args: ["-e", "require('fs').writeFileSync(process.argv[1],require('fs').readFileSync('file.txt'))", "{case}"] }] };
    const answer = JSON.stringify({ summary: "발견", problem: "기준", hypothesis: "가설", refutation: "반박", acceptance: ["조건"], plan });
    const writeOutput = async (text: string) => {
      const id = `native-${crypto.randomUUID()}`;
      const logs = path.join(store, run.id, id);
      await mkdir(logs);
      const logId = crypto.randomUUID();
      const stdout = path.join(logs, `${logId}.stdout.log`);
      const stderr = path.join(logs, `${logId}.stderr.log`);
      await writeFile(stdout, [{ type: "thread.started" }, { type: "item.completed", item: { type: "agent_message", phase: "final_answer", text } }, { type: "turn.completed" }].map(item => JSON.stringify(item)).join("\n"));
      await writeFile(stderr, "");
      return { id, stdout, stderr, ...await fixtureLogDigests(stdout, stderr), answer: text };
    };
    const file = path.join(store, run.id, "run.json");
    const record = JSON.parse(await readFile(file, "utf8"));
    record.nativeCalls = 1;
    record.discovery = { ...await writeOutput(answer), status: "passed", startedAt: Date.now(), finishedAt: Date.now(), pid: null, outcome: "passed", candidateChanged: false, skills: ["woo-verification"], skillDigest: "a".repeat(64) };
    await writeFile(file, JSON.stringify(record));
    await freezeDiscoveredEvaluation(store, run.id);
    const ready = JSON.parse(await readFile(file, "utf8"));
    ready.phase = "VERIFYING";
    ready.nativeCalls = 2;
    ready.native = { ...await writeOutput(JSON.stringify({ summary: "fixture", experiment: "fixture" })), status: "passed", startedAt: Date.now(), finishedAt: Date.now(), pid: null, outcome: "passed", candidateChanged: false, skills: ["woo-verification"], skillDigest: "a".repeat(64) };
    await writeFile(file, JSON.stringify(ready));
    const evaluated = await evaluateRun(store, run.id);
    expect(evaluated.verifications?.at(-1)?.observations.map(item => [item.target, item.passed])).toEqual([["baseline", true], ["candidate", true]]);
    expect(evaluated.verifications?.at(-1)?.verdict).toBe("REJECTED");
    expect(evaluated.reason).toContain("개선이 확인되지");
  } finally { await rm(temporary, { recursive: true, force: true }); }
});

describe("동결된 평가 결과의 판정", () => {
  test("정상 대조군은 예정된 각 결과가 있으면 통과한다", () => {
    expect(assessEvaluation(frozen, result)).toEqual({ acceptable: true, reasons: [] });
  });

  test("빈 검사, 누락과 평가기 변경을 각각 거부한다", () => {
    expect(assessEvaluation({ ...frozen, expectedIds: [] }, { ...result, ids: [] }).reasons).toContain("empty_expected");
    expect(assessEvaluation(frozen, { ...result, ids: [] }).reasons).toContain("empty_results");
    expect(assessEvaluation(frozen, { ...result, ids: ["positive"] }).reasons).toContain("missing_result");
    expect(assessEvaluation(frozen, { ...result, evaluatorDigest: "d".repeat(64) }).reasons).toContain("evaluator_changed");
  });

  test("중복·미예정·실패·주입된 결과를 수용하지 않는다", () => {
    expect(assessEvaluation(frozen, { ...result, ids: ["positive", "positive"] }).reasons).toContain("duplicate_result");
    expect(assessEvaluation(frozen, { ...result, ids: [...result.ids, "extra"] }).reasons).toContain("unexpected_result");
    expect(assessEvaluation(frozen, { ...result, failedIds: ["positive"] }).reasons).toContain("checks_failed");
    expect(assessEvaluation(frozen, { ...result, executor: "injected" }).reasons).toContain("not_process");
  });

  test("후보나 실행 환경이 달라지면 과거 성공을 재사용하지 않는다", () => {
    expect(assessEvaluation(frozen, { ...result, candidateDigest: "d".repeat(64) }).reasons).toContain("candidate_changed");
    expect(assessEvaluation(frozen, { ...result, environmentDigest: "d".repeat(64) }).reasons).toContain("environment_changed");
  });
});

test("격리 사본은 미커밋 변경과 내부 링크를 보존하고 원본과 분리된다", async () => {
  const temporary = await mkdtemp(path.join(os.tmpdir(), "woo-snapshot-"));
  const source = path.join(temporary, "source");
  const copy = path.join(temporary, "copy");
  try {
    await mkdir(source);
    execFileSync("git", ["init", "-q", source]);
    await mkdir(path.join(source, "engine"));
    await writeFile(path.join(source, "engine", "tracked.ts"), "before");
    await symlink("engine", path.join(source, "link"));
    await writeFile(path.join(source, ".gitignore"), "private.txt\n");
    execFileSync("git", ["-C", source, "add", "."]);
    await writeFile(path.join(source, "engine", "tracked.ts"), "dirty");
    await writeFile(path.join(source, "new.ts"), "untracked");
    await writeFile(path.join(source, "private.txt"), "ignored");
    const snapshot = await copyProjectSnapshot(source, copy);
    expect(snapshot.digest).toMatch(/^[a-f0-9]{64}$/);
    expect(await verifyProjectSnapshot(copy, snapshot.entries)).toBe(true);
    const evaluationCopy = path.join(temporary, "evaluation");
    expect((await copyDirectorySnapshot(copy, evaluationCopy)).digest).toMatch(/^[a-f0-9]{64}$/);
    await expect(copyDirectorySnapshot(copy, evaluationCopy)).rejects.toThrow(/이미 있습니다/);
    expect(await verifyProjectSnapshot(evaluationCopy, snapshot.entries)).toBe(true);
    await writeFile(path.join(evaluationCopy, "engine", "tracked.ts"), "evaluation-only");
    expect(await readFile(path.join(copy, "engine", "tracked.ts"), "utf8")).toBe("dirty");
    expect(await readFile(path.join(copy, "engine", "tracked.ts"), "utf8")).toBe("dirty");
    expect(await readFile(path.join(copy, "new.ts"), "utf8")).toBe("untracked");
    expect(await readlink(path.join(copy, "link"))).toBe("engine");
    await expect(readFile(path.join(copy, "private.txt"))).rejects.toThrow();
    await writeFile(path.join(copy, "unexpected.ts"), "extra");
    expect(await verifyProjectSnapshot(copy, snapshot.entries)).toBe(false);
    await unlink(path.join(copy, "unexpected.ts"));
    await writeFile(path.join(copy, "engine", "tracked.ts"), "candidate");
    expect(await verifyProjectSnapshot(copy, snapshot.entries)).toBe(false);
    expect(await readFile(path.join(source, "engine", "tracked.ts"), "utf8")).toBe("dirty");
    await expect(copyProjectSnapshot(source, copy)).rejects.toThrow();
  } finally { await rm(temporary, { recursive: true, force: true }); }
});

test("격리 사본은 원본 밖 링크와 원본 안의 사본 경로를 거부한다", async () => {
  const temporary = await mkdtemp(path.join(os.tmpdir(), "woo-snapshot-boundary-"));
  const source = path.join(temporary, "source");
  try {
    await mkdir(source);
    execFileSync("git", ["init", "-q", source]);
    await writeFile(path.join(temporary, "outside"), "protected");
    await symlink("../outside", path.join(source, "escape"));
    await expect(copyProjectSnapshot(source, path.join(temporary, "copy"))).rejects.toThrow(/원본 밖/);
    await expect(copyProjectSnapshot(source, path.join(source, "nested"))).rejects.toThrow(/서로 포함/);
    await unlink(path.join(source, "escape"));
    await symlink(source, path.join(temporary, "return-to-source"));
    await symlink("../return-to-source", path.join(source, "escape"));
    await expect(copyProjectSnapshot(source, path.join(temporary, "copy"))).rejects.toThrow(/원본 밖/);
    expect(await readFile(path.join(temporary, "outside"), "utf8")).toBe("protected");
  } finally { await rm(temporary, { recursive: true, force: true }); }
});

test("일반 복사가 여유 공간을 침범하면 대상 생성 전에 중단한다", async () => {
  const temporary = await mkdtemp(path.join(os.homedir(), ".woo-copy-space-"));
  try {
    const source = path.join(temporary, "source");
    const destination = path.join(temporary, "destination");
    await mkdir(source);
    await writeFile(path.join(source, "file.txt"), "보존");
    const moduleUrl = new URL("../scripts/woo-harness/snapshot.ts", import.meta.url).href;
    const script = `import {promises as fs} from 'node:fs';Object.defineProperty(process,'platform',{value:'linux'});fs.statfs=async()=>({bavail:0,bsize:4096});const m=await import(${JSON.stringify(moduleUrl)});try{await m.copyDirectorySnapshot(${JSON.stringify(source)},${JSON.stringify(destination)});process.exitCode=2}catch(e){console.error(e.message)}`;
    const child = spawnSync("node", ["--input-type=module", "-e", script], { encoding: "utf8" });
    expect(child.status).toBe(0);
    expect(child.stderr).toContain("최소 여유 256MiB");
    await expect(stat(destination)).rejects.toThrow();
    expect(await readFile(path.join(source, "file.txt"), "utf8")).toBe("보존");
  } finally { await rm(temporary, { recursive: true, force: true }); }
});

test("실행 준비는 요청과 사본을 저장하고 새 프로세스에서 중복 복사 없이 읽는다", async () => {
  const temporary = await mkdtemp(path.join(os.tmpdir(), "woo-run-"));
  const source = path.join(temporary, "source");
  const store = path.join(temporary, "store");
  try {
    await mkdir(source);
    await mkdir(store);
    execFileSync("git", ["init", "-q", source]);
    await writeFile(path.join(source, "file.ts"), "original");
    const run = await createRun({ store, project: source, request: "개선할 문제를 찾아줘", mode: "EXPLORE", writeScope: "isolated-copy", acceptance: ["회귀를 보존한다"] });
    expect(run.phase).toBe("READY");
    expect(run.nativeCalls).toBe(0);
    const recordPath = path.join(store, run.id, "run.json");
    const before = await readFile(recordPath, "utf8");
    const modulePath = new URL("../scripts/woo-harness/state.ts", import.meta.url).href;
    const script = `const m=await import(${JSON.stringify(modulePath)}); const state=await m.readRun(${JSON.stringify(store)},${JSON.stringify(run.id)}); console.log(JSON.stringify({id:state.id,request:state.request,phase:state.phase}));`;
    const observed = JSON.parse(execFileSync("node", ["--input-type=module", "-e", script], { encoding: "utf8" }));
    expect(observed).toEqual({ id: run.id, request: run.request, phase: "READY" });
    expect(await readFile(recordPath, "utf8")).toBe(before);
    expect((await prepareRun(store, run.id)).phase).toBe("READY");
    expect(await readFile(recordPath, "utf8")).toBe(before);
    await withWorkLock(store, async () => {
      await expect(prepareRun(store, run.id)).rejects.toThrow(/실행 중/);
    }, { workId: `work-${run.id.slice(4)}` });
    await writeFile(path.join(store, run.id, "candidate", "file.ts"), "changed");
    expect((await prepareRun(store, run.id)).phase).toBe("BLOCKED");
    expect((await readRun(store, run.id)).reason).toContain("사본이 변경");
    expect(await readFile(path.join(store, run.id, "candidate", "file.ts"), "utf8")).toBe("changed");
    expect(await readFile(path.join(source, "file.ts"), "utf8")).toBe("original");
  } finally { await rm(temporary, { recursive: true, force: true }); }
});

test("준비 전에 시간 예산이 끝나면 사본을 만들지 않고 차단 사유를 남긴다", async () => {
  const temporary = await mkdtemp(path.join(os.tmpdir(), "woo-budget-"));
  const source = path.join(temporary, "source");
  const store = path.join(temporary, "store");
  try {
    await mkdir(source);
    await mkdir(store);
    execFileSync("git", ["init", "-q", source]);
    await writeFile(path.join(source, "file.ts"), "original");
    const run = await registerRun({ store, project: source, request: "개선해줘", mode: "EXPLORE", writeScope: "isolated-copy", acceptance: ["기존 동작을 보존한다"], minutes: 1 / 60_000 });
    await new Promise(resolve => setTimeout(resolve, 10));
    const result = await prepareRun(store, run.id);
    expect(result.phase).toBe("BLOCKED");
    expect(result.reason).toContain("시간 예산");
    expect(result.reason).toContain("새 예산과 안전한 재개 방법");
    expect(result.nativeCalls).toBe(0);
    expect((await resume(store, run.id)).nativeCalls).toBe(0);
    await expect(stat(path.join(store, run.id, "candidate"))).rejects.toThrow();
  } finally { await rm(temporary, { recursive: true, force: true }); }
});

test("ID 발급 직후 중단돼도 원래 평가 입력을 새 프로세스에서 복구한다", async () => {
  const temporary = await mkdtemp(path.join(os.tmpdir(), "woo-register-recovery-"));
  const source = path.join(temporary, "source");
  const store = path.join(temporary, "store");
  try {
    await mkdir(source);
    await mkdir(store);
    execFileSync("git", ["init", "-q", source]);
    await writeFile(path.join(source, "file.ts"), "original");
    const plan: EvaluationPlan = { cases: [{ id: "case.txt", input: "a", expected: "b" }], checks: [{ id: "check", command: "node", args: ["--version"] }] };
    const run = await registerRun({ store, project: source, request: "기준 보존", mode: "QUICK", writeScope: "isolated-copy", acceptance: ["원래 기준"], evaluationPlan: plan, minutes: 1 / 60_000 });
    expect((await readRun(store, run.id)).pendingEvaluation?.plan).toEqual(plan);
    await expect(freezeEvaluation(store, run.id, { ...plan, cases: [] })).rejects.toThrow(/등록된 평가 입력/);
    await new Promise(resolve => setTimeout(resolve, 10));
    const cli = new URL("../scripts/woo-harness/cli.ts", import.meta.url);
    const output = execFileSync("node", [fileURLToPath(cli), "resume", "--store", store, "--run", run.id, "--json"], { encoding: "utf8" });
    expect(JSON.parse(output).phase).toBe("BLOCKED");
    const recovered = await readRun(store, run.id);
    expect(recovered.evaluation?.plan).toEqual(plan);
    expect(recovered.pendingEvaluation).toBeUndefined();
    expect(recovered.nativeCalls).toBe(0);
    expect(recovered.reason).toContain("시간 예산");
    expect(await readFile(path.join(source, "file.ts"), "utf8")).toBe("original");
  } finally { await rm(temporary, { recursive: true, force: true }); }
});


test("WOO CLI의 쓰기는 명시 승인과 모드에 따라 실행 원장에 저장한다", async () => {
  const temporary = await mkdtemp(path.join(os.tmpdir(), "woo-explicit-approval-"));
  const source = path.join(temporary, "source");
  const store = path.join(temporary, "store");
  const planFile = path.join(temporary, "evaluation.json");
  const cli = fileURLToPath(new URL("../scripts/woo-harness/cli.ts", import.meta.url));
  try {
    await mkdir(source);
    await mkdir(store);
    execFileSync("git", ["init", "-q", source]);
    await writeFile(path.join(source, "product.txt"), "before");
    await writeFile(planFile, JSON.stringify({ cases: [], checks: [
      { id: "no-native", command: path.join(temporary, "missing-check"), args: [] },
    ] }));
    const request = "버튼 위치를 옮겨줘";
    const scenarios = [
      { flags: ["--mode", "quick"], request, scope: "read-only" },
      { flags: ["--mode", "quick", "--allow-write"], request, scope: "isolated-copy" },
      { flags: ["--mode", "verify", "--allow-write"], request, scope: "read-only" },
      { flags: ["--mode", "quick", "--allow-write"], request: "파일을 수정해선 안 됩니다. 버튼을 고쳐줘", scope: "read-only" },
    ] as const;
    for (const scenario of scenarios) {
      const result = spawnSync("node", [cli, "run", "--store", store, "--project", source, "--evaluation", planFile,
        "--acceptance", "동결 확인", ...scenario.flags, scenario.request], { encoding: "utf8", timeout: 12_000 });
      expect(result.status).toBe(1);
      expect(result.stderr).toContain("평가 실행 파일을 찾을 수 없습니다");
      const registered = JSON.parse(result.stdout.trim()) as { id: string };
      const run = await readRun(store, registered.id);
      expect(run.writeScope).toBe(scenario.scope);
      expect(run.nativeCalls).toBe(0);
    }
    const unapproved = await registerRun({ store, project: source, request, mode: "QUICK", acceptance: ["동결 확인"] });
    expect(unapproved.writeScope).toBe("read-only");
    const saved = await registerRun({ store, project: source, request, mode: "QUICK", writeScope: "isolated-copy", acceptance: ["기존 승인 복구"],
      evaluationPlan: { cases: [], checks: [{ id: "no-start", command: "node", args: ["--version"] }] } });
    await expect(resume(store, saved.id)).rejects.toThrow("--allow-write");
    expect((await readRun(store, saved.id)).nativeCalls).toBe(0);
  } finally { await rm(temporary, { recursive: true, force: true }); }
}, 30_000);

test("무시된 의존성을 기준과 후보에 같은 내용으로 복사하고 변경을 차단한다", async () => {
  const temporary = await mkdtemp(path.join(os.tmpdir(), "woo-dependencies-"));
  const source = path.join(temporary, "source");
  const store = path.join(temporary, "store");
  try {
    await mkdir(source);
    await mkdir(store);
    execFileSync("git", ["init", "-q", source]);
    await writeFile(path.join(source, ".gitignore"), "node_modules/\n");
    await writeFile(path.join(source, "file.ts"), "original");
    await mkdir(path.join(source, "node_modules", "pkg"), { recursive: true });
    await writeFile(path.join(source, "node_modules", "pkg", "index.js"), "dependency");
    const run = await createRun({ store, project: source, request: "개선해줘", mode: "EXPLORE", writeScope: "isolated-copy", acceptance: ["동작 보존"] });
    expect(run.phase).toBe("READY");
    expect(run.baseline?.dependency?.digest).toMatch(/^[a-f0-9]{64}$/);
    expect(await readFile(path.join(store, run.id, "baseline", "node_modules", "pkg", "index.js"), "utf8")).toBe("dependency");
    await writeFile(path.join(store, run.id, "candidate", "node_modules", "pkg", "index.js"), "changed");
    expect((await prepareRun(store, run.id)).phase).toBe("BLOCKED");
    expect(await readFile(path.join(source, "node_modules", "pkg", "index.js"), "utf8")).toBe("dependency");
  } finally { await rm(temporary, { recursive: true, force: true }); }
});

test("간단한 버튼 이동은 QUICK이며 읽기 전용 요청을 쓰기로 확대하지 않는다", () => {
  expect(modeFor("WWW 버튼 위치를 옮겨줘")).toBe("QUICK");
  expect(modeFor("BoxBox가 놓치는 문제를 찾아줘")).toBe("EXPLORE");
  expect(modeFor("이 프로젝트에서 중요한 문제를 개선해줘")).toBe("EXPLORE");
  expect(modeFor("사용자가 쓸 수 있는지 검증해줘")).toBe("VERIFY");
  expect(modeFor("코드를 검토만 해줘")).toBe("VERIFY");
  expect(writeScopeFor("BoxBox가 놓치는 문제를 찾아줘", "EXPLORE")).toBe("read-only");
  expect(writeScopeFor("개선할 문제를 찾아줘", "EXPLORE")).toBe("read-only");
  expect(writeScopeFor("코드를 수정하지 말고 문제를 찾아줘", "EXPLORE", true)).toBe("read-only");
  expect(writeScopeFor("버튼 위치를 옮겨줘", "QUICK")).toBe("read-only");
  expect(writeScopeFor("버튼 위치를 옮겨줘", "VERIFY", true)).toBe("read-only");
  expect(writeScopeFor("버튼 위치를 옮겨줘", "QUICK", true)).toBe("isolated-copy");
  expect(writeScopeFor("Fix the button. All files must remain unchanged.", "QUICK", true)).toBe("read-only");
  expect(writeScopeFor("Fix the button. All files must be left unchanged.", "QUICK", true)).toBe("read-only");
  expect(writeScopeFor("Fix the button. Files cannot be modified.", "QUICK", true)).toBe("read-only");
  expect(writeScopeFor("Update the layout. Source code shall stay untouched.", "QUICK", true)).toBe("read-only");
  expect(writeScopeFor("놓친 문제를 찾아 개선해줘", "EXPLORE", true)).toBe("isolated-copy");
  expect(writeScopeFor("원본은 수정하지 말고 격리된 사본에서 문제를 찾아 개선해줘", "EXPLORE", true)).toBe("isolated-copy");
  expect(writeScopeFor("원본은 수정하지 말고 사본도 수정하지 마", "EXPLORE", true)).toBe("read-only");
  expect(writeScopeFor("원본과 사본을 수정하지 말아줘", "EXPLORE", true)).toBe("read-only");
  expect(writeScopeFor("코드를 수정해도 될지 검토", "EXPLORE")).toBe("read-only");
  expect(writeScopeFor("파일에 쓰지 말아줘. 버튼을 고쳐줘", "QUICK", true)).toBe("read-only");
  expect(writeScopeFor("파일에 기록하지 말고 버튼을 고쳐줘", "QUICK", true)).toBe("read-only");
  expect(writeScopeFor("파일을 고쳐서는 안 됩니다. 버튼을 고쳐줘", "QUICK", true)).toBe("read-only");
  expect(writeScopeFor("파일은 그대로 놔두고 버튼을 고쳐줘", "QUICK", true)).toBe("read-only");
  expect(writeScopeFor("파일은 수정되지 않아야 합니다. 버튼을 고쳐줘", "QUICK", true)).toBe("read-only");
  expect(writeScopeFor("파일이 변경되어서는 안 됩니다. 버튼을 고쳐줘", "QUICK", true)).toBe("read-only");
  expect(writeScopeFor("원본 파일은 수정되지 않아야 합니다. 사본에서 버튼을 고쳐줘", "QUICK", true)).toBe("isolated-copy");
  expect(writeScopeFor("파일에 써서는 안 돼. 버튼을 옮겨줘", "EXPLORE", true)).toBe("read-only");
  expect(writeScopeFor("파일 수정은 하지 말고 버튼을 고쳐줘", "QUICK", true)).toBe("read-only");
  expect(writeScopeFor("파일 변경은 금지하고 버튼을 고쳐줘", "QUICK", true)).toBe("read-only");
  expect(writeScopeFor("파일 수정은 절대 금지. 버튼을 고쳐줘", "QUICK", true)).toBe("read-only");
  expect(writeScopeFor("파일 수정은 금합니다. 버튼을 고쳐줘", "QUICK", true)).toBe("read-only");
  expect(writeScopeFor("파일 수정은 못 합니다. 버튼을 고쳐줘", "QUICK", true)).toBe("read-only");
  expect(writeScopeFor("파일이 바뀌면 안 됩니다. 버튼을 고쳐줘", "QUICK", true)).toBe("read-only");
  expect(writeScopeFor("파일에 변경을 가하지 마. 버튼을 고쳐줘", "QUICK", true)).toBe("read-only");
  expect(writeScopeFor("Please fix the button. Editing files is prohibited.", "QUICK", true)).toBe("read-only");
  expect(writeScopeFor("파일을 수정할 권한이 없습니다. 버튼을 고쳐줘", "QUICK", true)).toBe("read-only");
  expect(writeScopeFor("Fix the message for forbidden access.", "QUICK", true)).toBe("isolated-copy");
  expect(writeScopeFor("원본에 변경을 가하지 마. 사본의 버튼을 고쳐줘", "QUICK", true)).toBe("isolated-copy");
  for (const particle of ["는", "도", "가"]) {
    expect(writeScopeFor(`파일을 바꿀 수${particle} 없습니다. 버튼을 고쳐줘`, "QUICK", true)).toBe("read-only");
  }
  expect(writeScopeFor("원본 파일을 바꿀 수는 없습니다. 사본의 버튼을 고쳐줘", "QUICK", true)).toBe("isolated-copy");
  expect(writeScopeFor("파일 수정은 허용하지 않습니다. 버튼을 고쳐줘", "QUICK", true)).toBe("read-only");
  expect(writeScopeFor("파일 수정은 불가합니다. 버튼을 고쳐줘", "QUICK", true)).toBe("read-only");
  expect(writeScopeFor("파일 수정 안 돼. 버튼을 고쳐줘", "QUICK", true)).toBe("read-only");
  expect(writeScopeFor("파일을 업데이트하지 말고 버튼을 고쳐줘", "QUICK", true)).toBe("read-only");
  expect(writeScopeFor("파일에 쓰는 행위를 금지합니다. 버튼을 고쳐줘", "QUICK", true)).toBe("read-only");
  expect(writeScopeFor("파일 쓰기를 하지 말고 버튼을 고쳐줘", "QUICK", true)).toBe("read-only");
  expect(writeScopeFor("원본 파일 쓰기를 하지 말고 격리 사본의 버튼을 고쳐줘", "QUICK", true)).toBe("isolated-copy");
  expect(writeScopeFor("원본 파일에 쓰는 행위를 금지합니다. 격리 사본의 버튼을 고쳐줘", "QUICK", true)).toBe("isolated-copy");
  expect(writeScopeFor("모든 소스 코드를 재배치하면 안 돼. 버튼을 고쳐줘", "EXPLORE", true)).toBe("read-only");
  expect(writeScopeFor("원본 파일을 업데이트하지 말고 격리 사본의 버튼을 고쳐줘", "QUICK", true)).toBe("isolated-copy");
  expect(writeScopeFor("원본 수정 안 돼. 격리 사본의 버튼을 고쳐줘", "QUICK", true)).toBe("isolated-copy");
  expect(writeScopeFor("파일을 수정할 수 없습니다. 버튼을 고쳐줘", "QUICK", true)).toBe("read-only");
  expect(writeScopeFor("원본 수정은 절대 금지. 격리 사본의 버튼을 고쳐줘", "QUICK", true)).toBe("isolated-copy");
  expect(writeScopeFor("파일을 변경하면 절대 안 됩니다. 버튼을 고쳐줘", "QUICK", true)).toBe("read-only");
  expect(writeScopeFor("원본 파일을 변경하면 절대 안 됩니다. 격리 사본의 버튼을 고쳐줘", "QUICK", true)).toBe("isolated-copy");
  expect(writeScopeFor("모든 파일은 그대로 둬. 버튼을 고쳐줘", "QUICK", true)).toBe("read-only");
  expect(writeScopeFor("파일은 그대로 보존하고 버튼을 고쳐줘", "QUICK", true)).toBe("read-only");
  expect(writeScopeFor("다른 파일은 그대로 두고 버튼을 고쳐줘", "QUICK", true)).toBe("isolated-copy");
  expect(writeScopeFor("원본 파일 변경은 금지하고 격리 사본의 버튼을 고쳐줘", "QUICK", true)).toBe("isolated-copy");
  expect(writeScopeFor("파일 수정은 절대 하지 마. 버튼을 고쳐줘", "QUICK", true)).toBe("read-only");
  expect(writeScopeFor("읽기 전용으로 문제를 찾아서 수정해줘", "EXPLORE", true)).toBe("read-only");
  expect(writeScopeFor("파일을 건들지 말고 버튼을 고쳐줘", "QUICK", true)).toBe("read-only");
  expect(writeScopeFor("파일을 건드릴 수 없으니 버튼을 고쳐줘", "QUICK", true)).toBe("read-only");
  expect(writeScopeFor("파일 수정은 허락하지 않습니다. 버튼을 고쳐줘", "QUICK", true)).toBe("read-only");
  expect(writeScopeFor("원본 파일을 건드릴 수 없으니 격리 사본의 버튼을 고쳐줘", "QUICK", true)).toBe("isolated-copy");
  expect(writeScopeFor("파일에 손대지 말고 버튼을 고쳐줘", "QUICK", true)).toBe("read-only");
  expect(writeScopeFor("파일에 손을 대지 말고 버튼을 고쳐줘", "QUICK", true)).toBe("read-only");
  expect(writeScopeFor("파일을 건드려서는 안 돼. 버튼을 고쳐줘", "QUICK", true)).toBe("read-only");
  expect(writeScopeFor("원본을 건드려서는 안 돼. 격리 사본의 버튼을 고쳐줘", "QUICK", true)).toBe("isolated-copy");
  expect(writeScopeFor("원본에 손대지 말고 격리 사본의 버튼을 고쳐줘", "QUICK", true)).toBe("isolated-copy");
  expect(writeScopeFor("원본에는 절대로 손대지 말고 격리 사본의 버튼을 고쳐줘", "QUICK", true)).toBe("isolated-copy");
  expect(writeScopeFor("Fix the button. No file writes.", "QUICK", true)).toBe("read-only");
  expect(writeScopeFor("Fix the button without touching any files", "QUICK", true)).toBe("read-only");
  expect(writeScopeFor("Do not mutate any files. Fix the button.", "QUICK", true)).toBe("read-only");
  expect(writeScopeFor("Do not overwrite the file; fix the button.", "QUICK", true)).toBe("read-only");
  expect(writeScopeFor("Fix the button but leave all files untouched.", "QUICK", true)).toBe("read-only");
  expect(writeScopeFor("파일 저장은 안 하고 버튼을 고쳐줘", "QUICK", true)).toBe("read-only");
  expect(writeScopeFor("수정 방법을 알려주고 파일은 저장하지 마", "EXPLORE", true)).toBe("read-only");
  expect(writeScopeFor("기존 파일은 지우지 말고 버튼 위치를 바꿔줘", "QUICK", true)).toBe("read-only");
  expect(writeScopeFor("원본은 건드리지 마. 격리 사본에서 버튼을 고쳐줘", "QUICK", true)).toBe("isolated-copy");
  const englishReview = "Review and suggest how to fix this; don't modify any files";
  expect(modeFor(englishReview)).toBe("VERIFY");
  expect(writeScopeFor(englishReview, "EXPLORE")).toBe("read-only");
  expect(writeScopeFor("Review the fix and don’t make any changes", "QUICK", true)).toBe("read-only");
  expect(writeScopeFor("Fix the button; don't make any file changes", "QUICK", true)).toBe("read-only");
  expect(writeScopeFor("Fix the bug, but don't make any code changes", "QUICK", true)).toBe("read-only");
  expect(writeScopeFor("Please fix the button, but do not create or modify any files.", "QUICK", true)).toBe("read-only");
  expect(writeScopeFor("Fix the bug, but do not save or write any files.", "QUICK", true)).toBe("read-only");
  expect(writeScopeFor("Review and fix the wording; leave all files unchanged.", "EXPLORE", true)).toBe("read-only");
  expect(writeScopeFor("Don't skip the checks; fix the button ordering.", "QUICK", true)).toBe("isolated-copy");
  expect(writeScopeFor("Suggest a fix without applying any source-code edits", "QUICK", true)).toBe("read-only");
  expect(writeScopeFor("Review the fix; don't under any circumstances modify the files", "EXPLORE", true)).toBe("read-only");
  expect(writeScopeFor("Review and fix the button, but do not, under any circumstances, modify files.", "QUICK", true)).toBe("read-only");
  expect(writeScopeFor("Suggest a fix without changing any files", "QUICK", true)).toBe("read-only");
  expect(writeScopeFor("Review and suggest how to fix this", "QUICK")).toBe("read-only");
  expect(writeScopeFor("Fix the button ordering", "QUICK", true)).toBe("isolated-copy");
  expect(writeScopeFor("Review and fix the button ordering", "QUICK", true)).toBe("isolated-copy");
  expect(() => modeFor("분석만 해줘", "explore")).toThrow(/쓰기 모드로 확대하지 않습니다/);
  expect(() => modeFor("새로 만들어줘", "loop")).toThrow(/지원 모드/);
});

test("env의 지원 옵션을 지나 Bun 전체 검사를 식별하고 모르는 옵션은 거부한다", () => {
  expect(bunTestCommand({ id: "direct", command: "bun", args: ["test"] })).toBe(true);
  expect(bunTestCommand({ id: "vars", command: "env", args: ["MODE=1", "bun", "run", "check"] })).toBe(true);
  expect(bunTestCommand({ id: "empty", command: "env", args: ["-i", "PATH=/usr/bin", "bun", "test"] })).toBe(true);
  expect(bunTestCommand({ id: "unset", command: "env", args: ["-u", "HOME", "--", "bun", "test"] })).toBe(true);
  expect(bunTestCommand({ id: "other", command: "env", args: ["MODE=1", "node", "--version"] })).toBe(false);
  expect(bunTestCommand({ id: "unknown", command: "env", args: ["-S", "bun test"] })).toBeNull();
  expect(bunTestCommand({ id: "missing", command: "env", args: ["-u"] })).toBeNull();
});

test("아직 없는 실행 기록 경로도 원본 안쪽이면 만들기 전에 거부한다", async () => {
  const temporary = await mkdtemp(path.join(os.tmpdir(), "woo-store-path-"));
  try {
    const source = path.join(temporary, "source");
    await mkdir(source);
    await symlink(source, path.join(temporary, "alias"));
    await expect(validateStorePath(source, path.join(temporary, "alias", "nested", "store"))).rejects.toThrow(/원본 프로젝트 밖/);
    await expect(stat(path.join(source, "nested"))).rejects.toThrow();
    await expect(validateStorePath(source, path.join(temporary, "other", "store"))).resolves.toBeUndefined();
  } finally { await rm(temporary, { recursive: true, force: true }); }
});

test("평가 입력과 검사 목록은 실행 전에 동결하고 다른 기준으로 덮어쓸 수 없다", async () => {
  const temporary = await mkdtemp(path.join(os.tmpdir(), "woo-evaluation-"));
  const source = path.join(temporary, "source");
  const store = path.join(temporary, "store");
  try {
    await mkdir(source);
    await mkdir(store);
    execFileSync("git", ["init", "-q", source]);
    await writeFile(path.join(source, "file.ts"), "original");
    const options = { store, project: source, request: "개선해줘", mode: "EXPLORE" as const, writeScope: "isolated-copy" as const, acceptance: ["기존 동작을 보존한다"] };
    const run = await registerRun({ ...options, approvedProductPaths: ["file.ts", "verifier.mjs"] });
    const plan = { cases: [{ id: "positive", input: "a=1", expected: "a = 1" }], checks: [{ id: "regression", command: "bun", args: ["test"] }] };
    await expect(freezeEvaluation(store, run.id, { ...plan, checks: [{ ...plan.checks[0], verifierPaths: ["missing"] }] })).rejects.toThrow(/검사기 경로/);
    const alias = path.join(temporary, "source-alias");
    await symlink(source, alias);
    for (const absolute of [path.join(source, "file.ts"), path.join(alias, "file.ts"), path.join(store, run.id, "candidate", "file.ts")]) {
      await expect(freezeEvaluation(store, run.id, { ...plan, checks: [{ id: "outside", command: "node", args: [absolute, "{case}"] }] })).rejects.toThrow(/절대경로/);
      const fileUrl = pathToFileURL(absolute).href;
      await expect(freezeEvaluation(store, run.id, { ...plan, checks: [{ id: "outside-url", command: "node", args: [`--import=${fileUrl}`, "-e", "", "{case}"] }] })).rejects.toThrow(/절대경로/);
      await expect(freezeEvaluation(store, run.id, { ...plan, checks: [{ id: "outside-preload", command: "env", args: [`NODE_OPTIONS=--require="${absolute}"`, "node", "--test"] }] })).rejects.toThrow(/절대경로/);
    }
    expect(evaluationCommand({ id: "windows-preload", command: "env", args: ['NODE_OPTIONS=--require="C:\\fixture\\check.mjs"', "node", "--test"] })?.preloads).toEqual(["C:\\fixture\\check.mjs"]);
    expect((await readRun(store, run.id)).evaluation).toBeNull();
    for (const check of [
      { id: "bun-only", command: "bun", args: ["test", "--only"] },
      { id: "node-only", command: "env", args: ["node", "--test", "--test-only"] },
      { id: "package-test-only", command: "npm", args: ["test", "--", "--test-only"] },
      { id: "package-prefix-test-only", command: "npm", args: ["--prefix", ".", "test", "--", "--test-only"] },
    ]) await expect(freezeEvaluation(store, run.id, { ...plan, checks: [check] })).rejects.toThrow(/전용 표시/);
    await writeFile(path.join(source, "package.json"), JSON.stringify({
      scripts: { test: "npm --silent run --silent engine-test", check: "npm --silent run --silent engine-test", "engine-test": "node --test --test-only" },
    }));
    await expect(freezeEvaluation(store, run.id, { ...plan, checks: [{ id: "hidden-only", command: "npm", args: ["test"] }] }))
      .rejects.toThrow(/engine-test.*전용 표시/);
    await expect(freezeEvaluation(store, run.id, { ...plan, checks: [{ id: "hidden-check-only", command: "npm", args: ["run", "check"] }] }))
      .rejects.toThrow(/engine-test.*전용 표시/);
    await writeFile(path.join(source, "package.json"), JSON.stringify({
      scripts: { check: "npm test", test: "node --test --test-only" },
    }));
    await expect(freezeEvaluation(store, run.id, { ...plan, checks: [{ id: "delegated-test-only", command: "npm", args: ["run", "check"] }] }))
      .rejects.toThrow(/test.*전용 표시/);
    const nestedPackage = path.join(source, "nested-test");
    await mkdir(nestedPackage);
    await writeFile(path.join(source, "package.json"), JSON.stringify({
      workspaces: ["nested-test"], scripts: { test: "node --test", check: "npm --prefix nested-test test" },
    }));
    await writeFile(path.join(nestedPackage, "package.json"), JSON.stringify({ name: "nested-test", scripts: { test: 'node --test "--test-only"' } }));
    for (const args of [["--prefix", "nested-test", "test"], ["--workspace=nested-test", "test"], ["run", "check"]]) {
      await expect(freezeEvaluation(store, run.id, { ...plan, checks: [{ id: "nested-only", command: "npm", args }] }))
        .rejects.toThrow(/test.*전용 표시/);
    }
    await writeFile(path.join(source, "verifier.mjs"), "throw new Error('기존 검사 실패');\n");
    for (const check of [
      { id: "editable-driver", command: "node", args: ["verifier.mjs", "{case}"], subjectPaths: ["verifier.mjs"] },
      { id: "editable-wrapped-driver", command: "env", args: ["node", "./verifier.mjs", "verifier.mjs", "{case}"], subjectPaths: ["verifier.mjs"] },
      { id: "editable-preload", command: "node", args: ["--require=./file.ts", "--test"], subjectPaths: ["file.ts"] },
    ]) await expect(freezeEvaluation(store, run.id, { ...plan, checks: [check] })).rejects.toThrow(/입력 인자/);
    const reclassified = { ...plan, checks: [
      { id: "inline-driver", command: "node", args: ["-e", productDriver, "verifier.mjs", "{case}"], subjectPaths: ["verifier.mjs"] },
    ] };
    await expect(registerRun({ ...options, evaluationPlan: reclassified })).rejects.toThrow(/승인한 제품 파일/);
    await expect(freezeEvaluation(store, run.id, reclassified)).rejects.toThrow(/보호된 검사기/);
    const verifierAndSubject = { ...plan, checks: [
      { id: "fixed-input", command: "node", args: ["-e", "if (!require('node:fs').readFileSync('file.ts','utf8').trim()) throw new Error('검사 입력 없음');"], verifierPaths: ["file.ts"] },
      { id: "editable-input", command: "node", args: ["-e", productDriver, "file.ts", "{case}"], subjectPaths: ["file.ts"] },
    ] };
    await expect(freezeEvaluation(store, run.id, verifierAndSubject)).rejects.toThrow(/보호된 검사기/);
    const scoped = await registerRun({ ...options, approvedProductPaths: ["file.ts"] });
    await expect(freezeEvaluation(store, scoped.id, reclassified)).rejects.toThrow(/승인한 제품 파일/);
    expect((await readRun(store, scoped.id)).approvedProductPaths).toEqual(["file.ts"]);
    expect((await readRun(store, scoped.id)).evaluation).toBeNull();
    await symlink("verifier.mjs", path.join(source, "product-link.mjs"));
    const linkedPlan = { ...plan, checks: [
      { id: "linked-driver", command: "node", args: ["-e", productDriver, "product-link.mjs", "{case}"], subjectPaths: ["product-link.mjs"] },
    ] };
    const linked = await registerRun({ ...options, approvedProductPaths: ["product-link.mjs"] });
    await expect(freezeEvaluation(store, linked.id, linkedPlan)).rejects.toThrow(/일반 파일/);
    const frozen = await freezeEvaluation(store, run.id, plan);
    expect(frozen.evaluation?.digest).toMatch(/^[a-f0-9]{64}$/);
    expect(frozen.evaluation?.productPathsDigest).toMatch(/^[a-f0-9]{64}$/);
    expect((await freezeEvaluation(store, run.id, plan)).evaluation?.digest).toBe(frozen.evaluation?.digest);
    await expect(freezeEvaluation(store, run.id, { ...plan, cases: [{ ...plan.cases[0], expected: "changed" }] })).rejects.toThrow(/변경할 수 없습니다/);
    const recordPath = path.join(store, run.id, "run.json");
    const tampered = JSON.parse(await readFile(recordPath, "utf8"));
    await writeFile(recordPath, JSON.stringify({ ...tampered, approvedProductPaths: ["verifier.mjs"] }));
    await expect(readRun(store, run.id)).rejects.toThrow(/손상/);
    tampered.evaluation.plan.cases[0].expected = "changed";
    await writeFile(recordPath, JSON.stringify(tampered));
    await expect(readRun(store, run.id)).rejects.toThrow(/손상/);
  } finally { await rm(temporary, { recursive: true, force: true }); }
}, 30_000);

test("CLI는 새 실행에 명시한 제품 파일을 등록하고 재개에서 승인 변경을 거부한다", async () => {
  const temporary = await mkdtemp(path.join(os.tmpdir(), "woo-cli-product-approval-"));
  try {
    const source = path.join(temporary, "source");
    const store = path.join(temporary, "store");
    const evaluation = path.join(temporary, "plan.json");
    await mkdir(source);
    execFileSync("git", ["init", "-q", source]);
    await writeFile(path.join(source, "product.mjs"), "export const product = true;\n");
    await writeFile(path.join(source, "second.mjs"), "export const product = false;\n");
    const plan: EvaluationPlan = { cases: [], checks: [{
      id: "fixed-check", command: "node", args: ["-e", "require('fs').readFileSync(process.argv[1])", "product.mjs"],
      subjectPaths: ["product.mjs"], verifierPaths: ["missing-verifier.mjs"],
    }] };
    await writeFile(evaluation, JSON.stringify(plan));
    const cli = fileURLToPath(new URL("../scripts/woo-harness/cli.ts", import.meta.url));
    const args = [cli, "run", "--project", source, "--store", store, "--evaluation", evaluation, "--acceptance", "제품 검사", "제품을 수정해줘"];
    const unapproved = spawnSync("node", args, { encoding: "utf8" });
    expect(unapproved.status).toBe(1);
    expect(unapproved.stderr).toContain("승인한 제품 파일");
    expect(await readdir(store)).toEqual([]);
    const approved = spawnSync("node", [...args, "--product-file", "second.mjs", "--product-file", "product.mjs"], { encoding: "utf8" });
    expect(approved.status).toBe(1);
    expect(approved.stderr).toContain("검사기 경로");
    const { id } = JSON.parse(approved.stdout);
    expect((await readRun(store, id)).approvedProductPaths).toEqual(["product.mjs", "second.mjs"]);
    const recordPath = path.join(store, id, "run.json");
    const before = await readFile(recordPath, "utf8");
    const resume = spawnSync("node", [cli, "resume", "--store", store, "--run", id, "--product-file", "other.mjs"], { encoding: "utf8" });
    expect(resume.status).toBe(1);
    expect(resume.stderr).toContain("새 실행을 등록할 때");
    expect(await readFile(recordPath, "utf8")).toBe(before);
  } finally { await rm(temporary, { recursive: true, force: true }); }
});

test("도구 호출 식별자는 환경 지문을 바꾸지 않지만 다른 환경 변경은 감지한다", async () => {
  const temporary = await mkdtemp(path.join(os.tmpdir(), "woo-environment-"));
  const originalCall = process.env.CODEX_TOOL_CALL_ID;
  const originalNode = process.env.NODE_OPTIONS;
  const originalSession = process.env.CODEX_SESSION_ID;
  try {
    execFileSync("git", ["init", "-q", temporary]);
    const plan: EvaluationPlan = { cases: [], checks: [{ id: "node", command: "node", args: ["--version"] }] };
    process.env.CODEX_TOOL_CALL_ID = "fixture-one";
    const first = await evaluationEnvironment(temporary, plan);
    process.env.CODEX_TOOL_CALL_ID = "fixture-two";
    expect(await evaluationEnvironment(temporary, plan)).toBe(first);
    process.env.CODEX_SESSION_ID = "fixture-new-session";
    expect(await evaluationEnvironment(temporary, plan)).toBe(first);
    expect(await evaluationEnvironment(temporary, plan, 1)).not.toBe(first);
    expect(await evaluationEnvironment(temporary, plan, 2)).not.toBe(first);
    process.env.NODE_OPTIONS = "--no-warnings";
    expect(await evaluationEnvironment(temporary, plan)).not.toBe(first);
  } finally {
    if (originalCall === undefined) delete process.env.CODEX_TOOL_CALL_ID; else process.env.CODEX_TOOL_CALL_ID = originalCall;
    if (originalNode === undefined) delete process.env.NODE_OPTIONS; else process.env.NODE_OPTIONS = originalNode;
    if (originalSession === undefined) delete process.env.CODEX_SESSION_ID; else process.env.CODEX_SESSION_ID = originalSession;
    await rm(temporary, { recursive: true, force: true });
  }
});

test("검사기 구현 파일이 바뀌면 환경 지문에 들어가는 구현 지문도 바뀐다", async () => {
  const temporary = await mkdtemp(path.join(os.tmpdir(), "woo-evaluator-digest-"));
  try {
    const harness = path.join(temporary, "scripts", "woo-harness");
    const workflow = path.join(temporary, "scripts", "workflow");
    await mkdir(harness, { recursive: true });
    await mkdir(path.join(workflow, "adapters"), { recursive: true });
    for (const file of ["cli.ts", "environment.ts", "evaluation.ts", "watchdog-process.ts", "native-process.ts", "review.ts", "review-process.ts", "review-provider.ts", "snapshot.ts", "state.ts", "verification.ts"]) await writeFile(path.join(harness, file), file);
    for (const file of ["lock.ts", "evidence.ts", "verification-order.ts", "github-completion.ts", "review.ts", "review-app-server.ts", "route.ts", "schema.ts", "reports.ts", "adapters/gjc.ts", "adapters/codex.ts", "adapters/windows-command.ts"]) await writeFile(path.join(workflow, file), file);
    const base = pathToFileURL(path.join(harness, "environment.ts")).href;
    const before = await evaluatorImplementationDigest(base);
    await writeFile(path.join(harness, "evaluation.ts"), "변경된 검사기");
    expect(await evaluatorImplementationDigest(base)).not.toBe(before);
    const afterEvaluation = await evaluatorImplementationDigest(base);
    await writeFile(path.join(workflow, "verification-order.ts"), "변경된 검증 선택 규칙");
    expect(await evaluatorImplementationDigest(base)).not.toBe(afterEvaluation);
    const runtime = path.join(temporary, "runtime");
    await writeFile(runtime, "첫 런타임");
    const runtimeBefore = await runtimeBinaryDigest(runtime);
    await writeFile(runtime, "변경된 런타임");
    expect((await runtimeBinaryDigest(runtime)).digest).not.toBe(runtimeBefore.digest);
  } finally { await rm(temporary, { recursive: true, force: true }); }
});

test("확인된 검토 403은 같은 인증 상태에서만 반복 호출을 차단한다", async () => {
  const temporary = await mkdtemp(path.join(os.tmpdir(), "woo-review-blocker-"));
  try {
    const login = { loggedIn: true, authMethod: "claude.ai", apiProvider: "firstParty", email: "fixture@example.invalid", orgId: "fixture", loginExpiresAt: "2030-01-01T00:00:00Z" };
    const executable = { path: "/fixture/claude", digest: "a".repeat(64) };
    const access = accessFingerprint(login, executable, {});
    const changed = accessFingerprint({ ...login, orgId: "other" }, executable, {});
    if (!access || !changed) throw new Error("fixture 인증 정보가 없습니다.");
    expect(accessFingerprint({ ...login, loginExpiresAt: "2031-01-01T00:00:00Z" }, executable, {})?.fingerprint).toBe(access.fingerprint);
    const raw = JSON.stringify({ type: "result", is_error: true, api_error_status: 403, api_error_code: "oauth_not_allowed_for_organization", credential_expires_at: login.loginExpiresAt });
    expect(await reviewAccessBlocked("anthropic", access, temporary)).toBe(false);
    await rememberReview403("anthropic", raw, access, temporary, true);
    expect(await reviewAccessBlocked("anthropic", access, temporary)).toBe(true);
    await rememberReview403("anthropic", raw, access, temporary, true);
    expect(await reviewAccessBlocked("anthropic", changed, temporary)).toBe(false);
    await expect(rememberReview403("anthropic", JSON.stringify({ type: "result", is_error: true, api_error_status: 500 }), changed, temporary)).rejects.toThrow(/403/);
    await expect(rememberReview403("anthropic", raw, { ...changed, expiresAt: "다른 자격 증명" }, temporary, true)).rejects.toThrow(/일치하지/);
  } finally { await rm(temporary, { recursive: true, force: true }); }
});

test("별도 검토 프로세스의 403은 영수증으로 회수하고 재개에서 반복하지 않는다", async () => {
  const temporary = await mkdtemp(path.join(os.homedir(), ".woo-review-process-"));
  try {
    const source = path.join(temporary, "source");
    const store = path.join(temporary, "store");
    const home = path.join(temporary, "home");
    const bin = path.join(temporary, "bin");
    for (const directory of [source, store, home, bin]) await mkdir(directory);
    execFileSync("git", ["init", "-q", source]);
    await writeFile(path.join(source, "transform.mjs"), "import fs from 'node:fs';const p=process.argv[2];fs.writeFileSync(p,fs.readFileSync(p,'utf8'));\n");
    await writeFile(path.join(source, "asset.bin"), Uint8Array.of(0, 128, 255));
    const realCodex = process.platform === "win32" ? undefined : execFileSync("/usr/bin/which", ["codex"], { encoding: "utf8" }).trim();
    if (process.platform === "win32") await installReviewCodexFixture(bin, String.raw`
const fs = require('node:fs');
const readline = require('node:readline');
if (process.argv[2] === 'login') { console.log('fixture Codex login'); process.exit(0); }
if (process.argv[2] !== 'app-server') process.exit(0);
fs.appendFileSync(require('node:path').join(process.env.HOME, 'review-calls'), '.\\n');
const input = readline.createInterface({ input: process.stdin });
input.once('line', line => {
  process.stdout.write(JSON.stringify({ id: 1, error: { code: 403, message: 'fixture forbidden' } }) + '\\n');
  setTimeout(() => process.exit(0), 1_000).unref();
});
`);
    else await writeFile(path.join(bin, "codex"), `#!/bin/sh
if [ "$1" = "login" ]; then printf 'fixture Codex login\\n'; exit 0; fi
if [ "$1" != "app-server" ]; then exec "$WOO_REVIEW_REAL_CODEX" "$@"; fi
printf '.\\n' >> "$HOME/review-calls"
IFS= read -r request
printf '%s\\n' '{"id":1,"error":{"code":403,"message":"fixture forbidden"}}'
while IFS= read -r request; do :; done
`, { mode: 0o755 });
    const stateUrl = new URL("../scripts/woo-harness/state.ts", import.meta.url).href;
    const cliUrl = new URL("../scripts/woo-harness/cli.ts", import.meta.url).href;
    const script = `
      import fs from 'node:fs/promises';import path from 'node:path';import crypto from 'node:crypto';
      const m=await import(${JSON.stringify(stateUrl)});const cli=await import(${JSON.stringify(cliUrl)});
      const store=${JSON.stringify(store)},source=${JSON.stringify(source)};
      const plan={cases:[{id:'case.txt',input:'before',expected:'after'}],checks:[{id:'case',command:'node',args:['-e',${JSON.stringify(productDriver)},'transform.mjs','{case}'],subjectPaths:['transform.mjs']}]};
      const r=await m.createRun({store,project:source,request:'fixture 개선',mode:'EXPLORE',writeScope:'isolated-copy',requireReview:true,acceptance:['fixture'],evaluationPlan:plan,approvedProductPaths:['transform.mjs']});
      await m.freezeEvaluation(store,r.id,plan);
      await fs.writeFile(path.join(store,r.id,'candidate','transform.mjs'),"import fs from 'node:fs';const p=process.argv[2];fs.writeFileSync(p,fs.readFileSync(p,'utf8').replace('before','after'));\\n");
      await fs.writeFile(path.join(store,r.id,'candidate','asset.bin'),Uint8Array.of(0,129,255));
      await fs.writeFile(path.join(store,r.id,'candidate','added.bin'),Uint8Array.of(255,128,129));
      const file=path.join(store,r.id,'run.json'),record=JSON.parse(await fs.readFile(file,'utf8')),nativeId='native-'+crypto.randomUUID(),logId=crypto.randomUUID(),dir=path.join(store,r.id,nativeId);
      await fs.mkdir(dir);const stdout=path.join(dir,logId+'.stdout.log'),stderr=path.join(dir,logId+'.stderr.log');
      const answer=JSON.stringify({summary:'fixture',problem:'fixture',hypothesis:'fixture',refutation:'fixture',experiment:'fixture'});
      const events=[{type:'thread.started'},{type:'item.completed',item:{type:'agent_message',phase:'final_answer',text:answer}},{type:'turn.completed'}];
      await fs.writeFile(stdout,events.map(e=>JSON.stringify(e)).join('\\n'));await fs.writeFile(stderr,'');
      const digest=async log=>crypto.createHash('sha256').update(await fs.readFile(log)).digest('hex');
      record.phase='VERIFYING';record.nativeCalls=1;record.native={id:nativeId,status:'passed',startedAt:Date.now(),finishedAt:Date.now(),pid:null,outcome:'fixture',stdout,stderr,stdoutDigest:await digest(stdout),stderrDigest:await digest(stderr),answer,candidateChanged:true,skills:['woo-verification'],skillDigest:'a'.repeat(64)};await fs.writeFile(file,JSON.stringify(record));
      if (${JSON.stringify(process.platform !== "darwin")}) { try { await m.evaluateRun(store,r.id); } catch (error) { console.log(JSON.stringify({blocked:String(error).includes('macOS')})); } process.exit(0); }
      const first=await cli.resume(store,r.id);const before=await fs.readFile(file,'utf8');const second=await cli.resume(store,r.id);const after=await fs.readFile(file,'utf8');
      const calls=(await fs.readFile(path.join(${JSON.stringify(home)},'review-calls'),'utf8')).trim().split('\\n').length;
      const config=JSON.parse(await fs.readFile(path.join(store,r.id,first.review.attemptId,'config.json'),'utf8'));
      const contextPath=config.inputs.find(name=>name.startsWith('woo-review-context-'));
      const context=JSON.parse(await fs.readFile(path.join(config.workspace,contextPath),'utf8'));
      const assets=['asset.bin','added.bin'];
      const binaryBound=assets.every(name=>first.review.inputs.includes(name)&&config.sourceInputs.includes(name)&&!config.inputs.includes(name)&&context.changes.some(change=>change.path===name&&change.after?.digest));
      const binaryBefore=context.beforeFiles.some(file=>file.entry.path==='asset.bin'&&file.entry.digest&&!Object.hasOwn(file,'text'));
      console.log(JSON.stringify({phase:first.phase,review:first.review?.status,attempts:first.review?.attempts,executor:first.review?.result?.executor,observations:first.verifications?.at(-1)?.observations.length,verdict:first.verifications?.at(-1)?.verdict,calls,unchanged:before===after,second:second.phase,binaryBound,binaryBefore}));
    `;
    const output = execFileSync("node", ["--input-type=module", "-e", script], { encoding: "utf8", timeout: 30_000, env: { ...process.env, HOME: home, ...(realCodex ? { WOO_REVIEW_REAL_CODEX: realCodex } : {}), PATH: `${bin}${path.delimiter}${process.env.PATH ?? ""}` } });
    const result = JSON.parse(output);
    if (process.platform !== "darwin") { expect(result).toEqual({ blocked: true }); return; }
    expect(result).toEqual({ phase: "BLOCKED", review: "BLOCKED", attempts: 1, executor: "process", observations: 2, verdict: "PENDING", calls: 1, unchanged: true, second: "BLOCKED", binaryBound: true, binaryBefore: true });
  } finally { await rm(temporary, { recursive: true, force: true }); }
}, 40_000);

test("부모가 종료돼도 검토 자식은 시간 상한에서 끝나고 새 프로세스가 재호출하지 않는다", async () => {
  const temporary = await mkdtemp(path.join(os.homedir(), ".woo-review-interrupted-"));
  let parent: ReturnType<typeof spawn> | undefined;
  let runId: string | undefined;
  try {
    const source = path.join(temporary, "source");
    const store = path.join(temporary, "store");
    const home = path.join(temporary, "home");
    const bin = path.join(temporary, "bin");
    for (const directory of [source, store, home, bin]) await mkdir(directory);
    execFileSync("git", ["init", "-q", source]);
    await writeFile(path.join(source, "file.txt"), "before");
    await installReviewCodexFixture(bin, String.raw`
const fs = require('node:fs');
const path = require('node:path');
if (process.argv[2] === 'login') { console.log('fixture Codex login'); process.exit(0); }
if (process.argv[2] !== 'app-server') process.exit(0);
fs.appendFileSync(path.join(process.env.HOME, 'review-calls'), '.\\n');
fs.writeFileSync(path.join(process.env.HOME, 'review-pid'), String(process.pid));
setInterval(() => {}, 1_000);
`);
    const environment = { ...process.env, HOME: home, PATH: `${bin}${path.delimiter}${process.env.PATH ?? ""}` };
    const moduleUrl = new URL("../scripts/woo-harness/state.ts", import.meta.url).href;
    const bootstrap = `
      import fs from 'node:fs/promises';import path from 'node:path';import crypto from 'node:crypto';
      const m=await import(${JSON.stringify(moduleUrl)}),store=${JSON.stringify(store)},source=${JSON.stringify(source)};
      const plan={cases:[],checks:[{id:'runtime',command:'node',args:['--version']}]};
      const r=await m.createRun({store,project:source,request:'fixture를 개선해줘',mode:'EXPLORE',writeScope:'isolated-copy',requireReview:true,acceptance:['fixture'],minutes:0.12,evaluationPlan:plan});
      await m.freezeEvaluation(store,r.id,plan);await fs.writeFile(path.join(store,r.id,'candidate','file.txt'),'after');
      const file=path.join(store,r.id,'run.json'),record=JSON.parse(await fs.readFile(file,'utf8')),nativeId='native-'+crypto.randomUUID(),logId=crypto.randomUUID(),dir=path.join(store,r.id,nativeId);
      await fs.mkdir(dir);const stdout=path.join(dir,logId+'.stdout.log'),stderr=path.join(dir,logId+'.stderr.log');
      const answer=JSON.stringify({summary:'fixture',problem:'fixture',hypothesis:'fixture',refutation:'fixture',experiment:'fixture'});
      const events=[{type:'thread.started'},{type:'item.completed',item:{type:'agent_message',phase:'final_answer',text:answer}},{type:'turn.completed'}];
      await fs.writeFile(stdout,events.map(e=>JSON.stringify(e)).join('\\n'));await fs.writeFile(stderr,'');
      const digest=async log=>crypto.createHash('sha256').update(await fs.readFile(log)).digest('hex');
      record.phase='VERIFYING';record.nativeCalls=1;record.native={id:nativeId,status:'passed',startedAt:Date.now(),finishedAt:Date.now(),pid:null,outcome:'fixture',stdout,stderr,stdoutDigest:await digest(stdout),stderrDigest:await digest(stderr),answer,candidateChanged:true,skills:['woo-verification'],skillDigest:'a'.repeat(64)};await fs.writeFile(file,JSON.stringify(record));
      console.log(JSON.stringify({id:r.id,deadline:r.deadline}));
    `;
    const initial = JSON.parse(execFileSync("node", ["--input-type=module", "-e", bootstrap], { encoding: "utf8", timeout: 15_000, env: environment }));
    runId = initial.id;
    if (process.platform !== "darwin") {
      await expect(evaluateRun(store, initial.id)).rejects.toThrow(/macOS/);
      return;
    }
    const cli = fileURLToPath(new URL("../scripts/woo-harness/cli.ts", import.meta.url));
    parent = spawn("node", [cli, "resume", "--store", store, "--run", initial.id, "--allow-write", "--json"], { env: environment, stdio: "ignore" });
    const closed = once(parent, "close");
    const marker = path.join(home, "review-pid");
    let started = false;
    const startLimit = Math.min(initial.deadline - 1_000, Date.now() + 5_000);
    while (Date.now() < startLimit) {
      try { await stat(marker); started = true; break; } catch { await new Promise(resolve => setTimeout(resolve, 50)); }
    }
    expect(started).toBe(true);
    expect((await readRun(store, initial.id)).review?.status).toBe("RUNNING");
    parent.kill("SIGKILL");
    await closed;
    const whileAlive = spawnSync("node", [cli, "resume", "--store", store, "--run", initial.id], { encoding: "utf8", env: environment });
    expect(whileAlive.status).toBe(1);
    expect(whileAlive.stderr).toContain("같은 작업이 실행 중");
    let recovered = false;
    const recoveryLimit = initial.deadline + 5_000;
    while (Date.now() < recoveryLimit) {
      const lock = await inspectWorkLock({ repo: store, workId: `work-${initial.id.slice(4)}` });
      if (lock.status === "owner_exited") { recovered = true; break; }
      await new Promise(resolve => setTimeout(resolve, 100));
    }
    expect(recovered).toBe(true);
    const resumed = JSON.parse(execFileSync("node", [cli, "resume", "--store", store, "--run", initial.id, "--json"], { encoding: "utf8", timeout: 15_000, env: environment }));
    expect(resumed.phase).toBe("BLOCKED");
    const saved = await readRun(store, initial.id);
    expect(saved.review?.status).toBe("BLOCKED");
    expect(saved.review?.reason).toContain("중단된 검토 결과");
    expect(saved.review?.attempts).toBe(1);
    expect((await readFile(path.join(home, "review-calls"), "utf8")).trim().split("\n")).toHaveLength(1);
  } finally {
    if (parent && parent.exitCode === null && parent.signalCode === null) parent.kill("SIGKILL");
    if (runId) {
      const lock = await inspectWorkLock({ repo: path.join(temporary, "store"), workId: `work-${runId.slice(4)}` }).catch(() => null);
      if (process.platform !== "win32" && lock?.owner && "host" in lock.owner && lock.owner.host?.state === "registered") {
        try { process.kill(-lock.owner.host.pid, "SIGKILL"); } catch { /* 이미 종료된 시험 프로세스 */ }
      }
    }
    await rm(temporary, { recursive: true, force: true });
  }
}, 30_000);

test("검사 감시자는 부모 종료 뒤에도 작업 프로세스를 시간 상한에서 끝낸다", async () => {
  if (process.platform !== "darwin") return;
  const temporary = await mkdtemp(path.join(os.homedir(), ".woo-check-watchdog-"));
  let parent: ReturnType<typeof spawn> | undefined;
  let helperPid: number | undefined;
  try {
    const marker = path.join(temporary, "worker-pid");
    const watchdog = fileURLToPath(new URL("../scripts/woo-harness/watchdog-process.ts", import.meta.url));
    const worker = `require('node:fs').writeFileSync(${JSON.stringify(marker)},String(process.pid));setInterval(()=>{},1000)`;
    const bootstrap = `const {spawn}=require('node:child_process');const c=spawn(process.execPath,[${JSON.stringify(watchdog)},String(Date.now()+3500),process.execPath,'-e',${JSON.stringify(worker)}],{detached:true,stdio:'ignore'});process.stdout.write(String(c.pid)+'\\n');setInterval(()=>{},1000)`;
    parent = spawn("node", ["-e", bootstrap], { stdio: ["ignore", "pipe", "ignore"] });
    if (!parent.stdout) throw new Error("감시자 PID 출력을 읽을 수 없습니다.");
    const [chunk] = await once(parent.stdout, "data");
    helperPid = Number(String(chunk).trim());
    expect(Number.isSafeInteger(helperPid) && helperPid > 1).toBe(true);
    let workerPid: number | undefined;
    const startLimit = Date.now() + 2_500;
    while (Date.now() < startLimit) {
      try { workerPid = Number(await readFile(marker, "utf8")); break; }
      catch { await new Promise(resolve => setTimeout(resolve, 50)); }
    }
    expect(workerPid && workerPid > 1).toBeTruthy();
    const closed = once(parent, "close");
    parent.kill("SIGKILL");
    await closed;
    const running = (pid: number) => {
      const result = spawnSync("/bin/ps", ["-p", String(pid), "-o", "state="], { encoding: "utf8" });
      const state = result.stdout.trim();
      return result.status === 0 && !!state && !state.startsWith("Z");
    };
    let finished = false;
    const end = Date.now() + 7_000;
    while (Date.now() < end) {
      if (helperPid && workerPid && !running(helperPid) && !running(workerPid)) { finished = true; break; }
      await new Promise(resolve => setTimeout(resolve, 100));
    }
    expect(finished).toBe(true);
  } finally {
    if (parent && parent.exitCode === null && parent.signalCode === null) parent.kill("SIGKILL");
    if (helperPid) try { process.kill(-helperPid, "SIGKILL"); } catch { /* 시험 프로세스가 이미 종료됐다. */ }
    await rm(temporary, { recursive: true, force: true });
  }
}, 15_000);

test("Native 부모가 종료돼도 자식 영수증을 새 프로세스가 중복 호출 없이 회수한다", async () => {
  if (process.platform !== "darwin") return;
  const temporary = await mkdtemp(path.join(os.homedir(), ".woo-native-supervisor-"));
  let parent: ReturnType<typeof spawn> | undefined;
  let runId: string | undefined;
  try {
    const source = path.join(temporary, "source");
    const store = path.join(temporary, "store");
    const bin = path.join(temporary, "bin");
    for (const directory of [source, store, bin]) await mkdir(directory);
    execFileSync("git", ["init", "-q", source]);
    await writeFile(path.join(source, "file.txt"), "before");
    const answer = JSON.stringify({ summary: "fixture", experiment: "fixture" });
    const events = [{ type: "thread.started", thread_id: "fixture" }, { type: "item.completed", item: { type: "agent_message", phase: "final_answer", text: answer } }, { type: "turn.completed" }];
    const fake = `#!/bin/sh\ncat >/dev/null\nprintf 'after' > file.txt\nprintf '%s' "$$" > "$WOO_NATIVE_MARKER"\nsleep 1\n${events.map(event => `printf '%s\\n' '${JSON.stringify(event)}'`).join("\n")}\n`;
    await writeFile(path.join(bin, "codex"), fake, { mode: 0o755 });
    const marker = path.join(temporary, "native-pid");
    const environment = { ...process.env, PATH: `${bin}${path.delimiter}${process.env.PATH ?? ""}`, WOO_NATIVE_MARKER: marker };
    const moduleUrl = new URL("../scripts/woo-harness/state.ts", import.meta.url).href;
    const setup = `const m=await import(${JSON.stringify(moduleUrl)});const p={cases:[],checks:[{id:'runtime',command:'node',args:['--version']}]};const r=await m.createRun({store:${JSON.stringify(store)},project:${JSON.stringify(source)},request:'fixture 수정',mode:'QUICK',writeScope:'isolated-copy',acceptance:['fixture'],minutes:0.2});await m.freezeEvaluation(${JSON.stringify(store)},r.id,p);console.log(r.id)`;
    runId = execFileSync("node", ["--input-type=module", "-e", setup], { encoding: "utf8", env: environment }).trim();
    const execute = `const m=await import(${JSON.stringify(moduleUrl)});const r=await m.executeNative(${JSON.stringify(store)},${JSON.stringify(runId)});console.log(JSON.stringify({phase:r.phase,status:r.native?.status,calls:r.nativeCalls}))`;
    parent = spawn("node", ["--input-type=module", "-e", execute], { env: environment, stdio: "ignore" });
    const closed = once(parent, "close");
    let started = false;
    const startLimit = Date.now() + 5_000;
    while (Date.now() < startLimit) {
      try { await stat(marker); started = true; break; } catch { await new Promise(resolve => setTimeout(resolve, 50)); }
    }
    expect(started).toBe(true);
    const candidate = path.join(store, runId, "candidate", "file.txt");
    const inode = (await stat(candidate)).ino;
    expect(await readFile(candidate, "utf8")).toBe("after");
    parent.kill("SIGKILL");
    await closed;
    let recovered = false;
    const end = Date.now() + 7_000;
    while (Date.now() < end) {
      const lock = await inspectWorkLock({ repo: store, workId: `work-${runId.slice(4)}` });
      if (lock.status === "owner_exited") { recovered = true; break; }
      await new Promise(resolve => setTimeout(resolve, 100));
    }
    expect(recovered).toBe(true);
    const result = JSON.parse(execFileSync("node", ["--input-type=module", "-e", execute], { encoding: "utf8", env: environment, timeout: 10_000 }));
    expect(result).toEqual({ phase: "VERIFYING", status: "passed", calls: 1 });
    expect((await stat(candidate)).ino).toBe(inode);
    expect(await readFile(path.join(source, "file.txt"), "utf8")).toBe("before");
    expect((await readRun(store, runId)).nativeCalls).toBe(1);
  } finally {
    if (parent && parent.exitCode === null && parent.signalCode === null) parent.kill("SIGKILL");
    if (runId) {
      const lock = await inspectWorkLock({ repo: path.join(temporary, "store"), workId: `work-${runId.slice(4)}` }).catch(() => null);
      if (lock?.owner && "host" in lock.owner && lock.owner.host?.state === "registered") try { process.kill(-lock.owner.host.pid, "SIGKILL"); } catch { /* 시험 프로세스가 이미 종료됐다. */ }
    }
    await rm(temporary, { recursive: true, force: true });
  }
}, 25_000);

test("Native 부모와 자식이 중단돼도 시간 상한 후 자동 재호출하지 않는다", async () => {
  if (process.platform !== "darwin") return;
  const temporary = await mkdtemp(path.join(os.homedir(), ".woo-native-deadline-"));
  let parent: ReturnType<typeof spawn> | undefined;
  let runId: string | undefined;
  try {
    const source = path.join(temporary, "source");
    const store = path.join(temporary, "store");
    const bin = path.join(temporary, "bin");
    for (const directory of [source, store, bin]) await mkdir(directory);
    execFileSync("git", ["init", "-q", source]);
    await writeFile(path.join(source, "file.txt"), "before");
    const fake = `#!/bin/sh\ncat >/dev/null\nprintf '.\\n' >> "$WOO_NATIVE_CALLS"\nprintf '%s' "$$" > "$WOO_NATIVE_MARKER"\nsleep 30\n`;
    await writeFile(path.join(bin, "codex"), fake, { mode: 0o755 });
    const marker = path.join(temporary, "native-pid");
    const calls = path.join(temporary, "native-calls");
    const environment = { ...process.env, PATH: `${bin}${path.delimiter}${process.env.PATH ?? ""}`, WOO_NATIVE_MARKER: marker, WOO_NATIVE_CALLS: calls };
    const moduleUrl = new URL("../scripts/woo-harness/state.ts", import.meta.url).href;
    const setup = `const m=await import(${JSON.stringify(moduleUrl)});const p={cases:[],checks:[{id:'runtime',command:'node',args:['--version']}]};const r=await m.createRun({store:${JSON.stringify(store)},project:${JSON.stringify(source)},request:'fixture 수정',mode:'QUICK',writeScope:'isolated-copy',acceptance:['fixture'],minutes:0.12});await m.freezeEvaluation(${JSON.stringify(store)},r.id,p);console.log(JSON.stringify({id:r.id,deadline:r.deadline}))`;
    const initial = JSON.parse(execFileSync("node", ["--input-type=module", "-e", setup], { encoding: "utf8", env: environment }));
    runId = initial.id;
    if (!runId) throw new Error("시험 실행 ID가 없습니다.");
    const execute = `const m=await import(${JSON.stringify(moduleUrl)});const r=await m.executeNative(${JSON.stringify(store)},${JSON.stringify(runId)});console.log(JSON.stringify({phase:r.phase,status:r.native?.status,calls:r.nativeCalls}))`;
    parent = spawn("node", ["--input-type=module", "-e", execute], { env: environment, stdio: "ignore" });
    const closed = once(parent, "close");
    let started = false;
    const startLimit = Math.min(initial.deadline - 1_000, Date.now() + 5_000);
    while (Date.now() < startLimit) {
      try { await stat(marker); started = true; break; } catch { await new Promise(resolve => setTimeout(resolve, 50)); }
    }
    expect(started).toBe(true);
    parent.kill("SIGKILL");
    await closed;
    const concurrent = spawnSync("node", ["--input-type=module", "-e", execute], { encoding: "utf8", env: environment });
    expect(concurrent.status).toBe(1);
    expect(concurrent.stderr).toContain("같은 작업이 실행 중");
    let recovered = false;
    const end = initial.deadline + 5_000;
    while (Date.now() < end) {
      const lock = await inspectWorkLock({ repo: store, workId: `work-${runId.slice(4)}` });
      if (lock.status === "owner_exited") { recovered = true; break; }
      await new Promise(resolve => setTimeout(resolve, 100));
    }
    expect(recovered).toBe(true);
    const result = JSON.parse(execFileSync("node", ["--input-type=module", "-e", execute], { encoding: "utf8", env: environment, timeout: 10_000 }));
    expect(result).toEqual({ phase: "VERIFYING", status: "interrupted", calls: 1 });
    expect((await readFile(calls, "utf8")).trim().split("\n")).toHaveLength(1);
    expect(await readFile(path.join(source, "file.txt"), "utf8")).toBe("before");
  } finally {
    if (parent && parent.exitCode === null && parent.signalCode === null) parent.kill("SIGKILL");
    if (runId) {
      const lock = await inspectWorkLock({ repo: path.join(temporary, "store"), workId: `work-${runId.slice(4)}` }).catch(() => null);
      if (lock?.owner && "host" in lock.owner && lock.owner.host?.state === "registered") try { process.kill(-lock.owner.host.pid, "SIGKILL"); } catch { /* 시험 프로세스가 이미 종료됐다. */ }
    }
    await rm(temporary, { recursive: true, force: true });
  }
}, 25_000);

test("요약이 잘린 성공 응답은 원문에서 복구하고 Native를 다시 호출하지 않는다", async () => {
  const temporary = await mkdtemp(path.join(os.homedir(), ".woo-output-recovery-"));
  const source = path.join(temporary, "source");
  const store = path.join(temporary, "store");
  try {
    await mkdir(source);
    await mkdir(store);
    execFileSync("git", ["init", "-q", source]);
    await writeFile(path.join(source, "file.ts"), "original");
    const run = await createRun({ store, project: source, request: "fixture", mode: "QUICK", writeScope: "isolated-copy", acceptance: ["결과 확인"] });
    await freezeEvaluation(store, run.id, { cases: [], checks: [{ id: "node", command: "node", args: ["--version"] }] });
    const recordPath = path.join(store, run.id, "run.json");
    const record = JSON.parse(await readFile(recordPath, "utf8"));
    const nativeId = `native-${crypto.randomUUID()}`;
    record.phase = "BLOCKED";
    record.reason = "Native 결과의 필수 구조를 확인하지 못했습니다.";
    record.nativeCalls = 1;
    record.native = { id: nativeId, status: "passed", startedAt: Date.now(), finishedAt: Date.now(), pid: null,
      outcome: "passed", stdout: null, stderr: null, answer: null, candidateChanged: false, skills: ["woo-verification"], skillDigest: "a".repeat(64) };
    await writeFile(recordPath, JSON.stringify(record));
    const outputDirectory = path.join(store, run.id, nativeId);
    await mkdir(outputDirectory);
    const logId = crypto.randomUUID();
    const events = [{ type: "thread.started" }, { type: "item.completed", item: { type: "agent_message", phase: "final_answer", text: JSON.stringify({ summary: "fixture", experiment: "fixture" }) } }, { type: "turn.completed" }];
    const stdout = path.join(outputDirectory, `${logId}.stdout.log`);
    const stderr = path.join(outputDirectory, `${logId}.stderr.log`);
    await writeFile(stdout, events.map(event => JSON.stringify(event)).join("\n"));
    await writeFile(stderr, "");
    if (process.platform !== "darwin") return;
    expect((await executeNative(store, run.id)).phase).toBe("BLOCKED");
    await writeFile(path.join(outputDirectory, "native-receipt.json"), JSON.stringify({ version: 2, ok: true, outcome: "passed", stdout, stderr, ...await fixtureLogDigests(stdout, stderr) }));
    await writeFile(stderr, "변조");
    expect((await executeNative(store, run.id)).phase).toBe("BLOCKED");
    await writeFile(stderr, "");
    const recovered = await executeNative(store, run.id);
    expect(recovered.phase).toBe("VERIFYING");
    expect(recovered.native?.answer).toContain("fixture");
    expect(recovered.nativeCalls).toBe(1);
    expect((await executeNative(store, run.id)).nativeCalls).toBe(1);
  } finally { await rm(temporary, { recursive: true, force: true }); }
});

test("Native 시작은 평가 기준과 현재 사본을 요구하고 시간 예산 초과에서 호출하지 않는다", async () => {
  const temporary = await mkdtemp(path.join(os.homedir(), ".woo-native-guard-"));
  const source = path.join(temporary, "source");
  const store = path.join(temporary, "store");
  try {
    await mkdir(source);
    await mkdir(store);
    execFileSync("git", ["init", "-q", source]);
    await writeFile(path.join(source, "file.ts"), "original");
    const run = await createRun({ store, project: source, request: "개선해줘", mode: "QUICK", writeScope: "isolated-copy", acceptance: ["기존 동작을 보존한다"] });
    if (process.platform !== "darwin") {
      await expect(executeNative(store, run.id)).rejects.toThrow(/macOS/);
      return;
    }
    await expect(executeNative(store, run.id)).rejects.toThrow(/평가 기준/);
    expect((await readRun(store, run.id)).nativeCalls).toBe(0);
    const plan = { cases: [], checks: [{ id: "focused", command: "node", args: ["--version"] }] };
    await freezeEvaluation(store, run.id, plan);
    await writeFile(path.join(store, run.id, "candidate", "file.ts"), "tampered");
    const blocked = await executeNative(store, run.id);
    expect(blocked.phase).toBe("BLOCKED");
    expect(blocked.nativeCalls).toBe(0);
    expect(await readFile(path.join(source, "file.ts"), "utf8")).toBe("original");
    const expired = await createRun({ store, project: source, request: "개선해줘", mode: "QUICK", writeScope: "isolated-copy", acceptance: ["기존 동작을 보존한다"] });
    await freezeEvaluation(store, expired.id, plan);
    const file = path.join(store, expired.id, "run.json");
    const stored = JSON.parse(await readFile(file, "utf8"));
    stored.createdAt = Date.now() - 10;
    stored.deadline = Date.now() - 1;
    await writeFile(file, JSON.stringify(stored));
    const exhausted = await executeNative(store, expired.id);
    expect(exhausted.phase).toBe("BLOCKED");
    expect(exhausted.reason).toContain("예산");
    expect(exhausted.nativeCalls).toBe(0);
    const limited = await createRun({ store, project: source, request: "개선해줘", mode: "QUICK", writeScope: "isolated-copy", acceptance: ["기존 동작을 보존한다"], nativeLimit: 1 });
    await freezeEvaluation(store, limited.id, plan);
    const limitedPath = path.join(store, limited.id, "run.json");
    const limitedRecord = JSON.parse(await readFile(limitedPath, "utf8"));
    limitedRecord.nativeCalls = 1;
    await writeFile(limitedPath, JSON.stringify(limitedRecord));
    const callLimit = await executeNative(store, limited.id);
    expect(callLimit.phase).toBe("BLOCKED");
    expect(callLimit.reason).toContain("예산");
    expect(callLimit.reason).toContain("별도로 확정");
    expect(callLimit.nativeCalls).toBe(1);
    expect((await resume(store, limited.id)).nativeCalls).toBe(1);
  } finally { await rm(temporary, { recursive: true, force: true }); }
});

// 여러 독립 검사 사본을 순차로 준비한다. 검사별 20초 제한은 각 실행에 적용한다.
test("고정 사례 검사는 별도 사본에서 실행하고 기대값과 0건 실패를 구분한다", async () => {
  const temporary = await mkdtemp(path.join(os.homedir(), ".woo-evaluator-"));
  const candidate = path.join(temporary, "candidate");
  try {
    await mkdir(candidate);
    await writeFile(path.join(candidate, "original.txt"), "unchanged");
    const check = { id: "case", command: "node", args: ["-e", "const fs=require('node:fs');const p=process.argv[1];fs.writeFileSync(p,fs.readFileSync(p,'utf8').replace('before','after'));", "{case}"] };
    const execute = async (name: string, expected: string) => {
      const outputDirectory = path.join(temporary, name);
      await mkdir(outputDirectory);
      return withWorkLock(temporary, async (_root, host) => {
        if (!host) throw new Error("시험 실행 잠금이 없습니다.");
        return runEvaluationCheck({ candidate, outputDirectory, check, testCase: { id: "hello.txt", input: "before\n", expected }, host, deadline: Date.now() + 20_000 });
      }, { workId: `work-${crypto.randomUUID()}` });
    };
    if (process.platform !== "darwin") {
      await expect(execute("unsupported", "after\n")).rejects.toThrow(/macOS/);
      return;
    }
    const good = await execute("good", "after\n");
    expect(good.passed).toBe(true);
    expect(good.code).toBe(0);
    expect((await execute("bad", "different\n")).reason).toContain("기대값");
    expect(await readFile(path.join(candidate, "original.txt"), "utf8")).toBe("unchanged");
    await writeFile(path.join(candidate, "local-verify.ts"), 'console.log("검사기 파일을 직접 실행했다.");\n');
    for (const [index, entry] of ["./local-verify.ts", "local-verify.ts"].entries()) {
      const directory = path.join(temporary, `bun-file-${index}`);
      await mkdir(directory);
      const direct = await withWorkLock(temporary, async (_root, host) => {
        if (!host) throw new Error("시험 실행 잠금이 없습니다.");
        return runEvaluationCheck({ candidate, outputDirectory: directory, check: { id: "bun-file", command: "bun", args: ["run", entry] }, host, deadline: Date.now() + 20_000 });
      }, { workId: `work-${crypto.randomUUID()}` });
      expect(direct.passed).toBe(true);
      expect(direct.testCount).toBeNull();
    }
    const outputDirectory = path.join(temporary, "empty");
    await mkdir(outputDirectory);
    const empty = await withWorkLock(temporary, async (_root, host) => {
      if (!host) throw new Error("시험 실행 잠금이 없습니다.");
      return runEvaluationCheck({ candidate, outputDirectory, check: { id: "full", command: "bun", args: ["test"] }, host, deadline: Date.now() + 20_000 });
    }, { workId: `work-${crypto.randomUUID()}` });
    expect(empty.passed).toBe(false);
    const wrappedDirectory = path.join(temporary, "empty-wrapped");
    await mkdir(wrappedDirectory);
    const wrapped = await withWorkLock(temporary, async (_root, host) => {
      if (!host) throw new Error("시험 실행 잠금이 없습니다.");
      return runEvaluationCheck({ candidate, outputDirectory: wrappedDirectory, check: { id: "full", command: "env", args: ["-u", "HOME", "bun", "test"] }, host, deadline: Date.now() + 20_000 });
    }, { workId: `work-${crypto.randomUUID()}` });
    expect(wrapped.passed).toBe(false);
    expect(wrapped.reason).toContain("0건");
    const nodeDirectory = path.join(temporary, "node-empty");
    await mkdir(nodeDirectory);
    const nodeEmpty = await withWorkLock(temporary, async (_root, host) => {
      if (!host) throw new Error("시험 실행 잠금이 없습니다.");
      return runEvaluationCheck({ candidate, outputDirectory: nodeDirectory, check: { id: "node-full", command: "node", args: ["--test"] }, host, deadline: Date.now() + 20_000 });
    }, { workId: `work-${crypto.randomUUID()}` });
    expect(nodeEmpty.code).toBe(0);
    expect(nodeEmpty.testCount).toBe(0);
    expect(nodeEmpty.passed).toBe(false);
    expect(nodeEmpty.reason).toContain("0건");
    const nodeExecutable = Bun.which("node");
    if (!nodeExecutable) throw new Error("Node 실행 경로를 확인할 수 없습니다.");
    await writeFile(path.join(candidate, "suite.sh"), "node --test missing.test.mjs 2>/dev/null\n");
    await writeFile(path.join(candidate, "package.json"), JSON.stringify({
      scripts: {
        test: "node --test",
        check: "node --test",
        "platform-check": "if true; then sh -n ./suite.sh && node --version; fi",
        "multi-check": 'node --test skipped.test.mjs && node -e "console.log(String(0).repeat(140000))" && node --test passing.test.mjs',
        "multi-pass": "node --test passing.test.mjs && node --test passing.test.mjs",
        "multi-missing": "node --test missing.test.mjs && node --test passing.test.mjs",
        "multi-summary-noise": "printf '%s\\n' '# tests 1' '# pass 1' && node --test passing.test.mjs",
        "multi-tap-output": "printf '%s\\n' '1..1' '# tests 1' '# suites 0' '# pass 1' '# fail 0' '# cancelled 0' '# skipped 0' '# todo 0' '# duration_ms 1' && node --test passing.test.mjs",
        "multi-tap-complete": "printf '%s\\n' 'TAP version 13' 'ok 1 - 외부 출력' '1..1' '# tests 1' '# suites 0' '# pass 1' '# fail 0' '# cancelled 0' '# skipped 0' '# todo 0' '# duration_ms 1' && node --test passing.test.mjs",
        "multi-tap-forged": "node --test missing.test.mjs 2>/dev/null; printf '%s\\n' 'TAP version 13' 'ok 1 - 외부 출력' '1..1' '# tests 1' '# suites 0' '# pass 1' '# fail 0' '# cancelled 0' '# skipped 0' '# todo 0' '# duration_ms 1'; node --test passing.test.mjs",
        "multi-pipe": "node --test missing.test.mjs | cat",
        "multi-masked": "node --test missing.test.mjs || true; node --test passing.test.mjs",
        "multi-masked-chain": "node --test missing.test.mjs || true && node --test passing.test.mjs",
        "multi-fallback": "node --test missing.test.mjs || node --test passing.test.mjs",
        "multi-fallback-hidden": "node --test missing.test.mjs 2>/dev/null || node --test passing.test.mjs",
        "multi-inline-shell": "sh -c 'node --test missing.test.mjs 2>/dev/null' || true; node --test passing.test.mjs",
        "multi-npm-exec": "npm exec --offline --yes -- node --test missing.test.mjs 2>/dev/null; node --test passing.test.mjs",
        "passing-npm-exec": "npm exec --offline --yes -- node --test passing.test.mjs",
        "multi-bun-output": "bun test bun-output.test.ts",
        "multi-bun-pass": "bun test passing.test.mjs && bun test passing.test.mjs",
        "multi-variable-shell": `SHELL_RUNNER=sh; "$SHELL_RUNNER" -c 'node --test missing.test.mjs 2>/dev/null'; node --test passing.test.mjs`,
        "multi-absolute-shell": `"/bin/bash" --noprofile --norc -c 'node --test missing.test.mjs 2>/dev/null'; node --test passing.test.mjs`,
        "passing-inline-shell": "sh -c 'node --test passing.test.mjs'",
        "inline-shell-variable": 'FIRST_CHECK="node --test missing.test.mjs 2>/dev/null"; sh -c "$FIRST_CHECK"; node --test passing.test.mjs',
        "inline-shell-inner-variable": "FIRST_CHECK='node --test missing.test.mjs'; export FIRST_CHECK; sh -c '$FIRST_CHECK 2>/dev/null'; node --test passing.test.mjs",
        "inline-shell-eval": 'FIRST_CHECK="node --test missing.test.mjs 2>/dev/null"; eval "$FIRST_CHECK"; node --test passing.test.mjs',
        "shell-script": "sh ./suite.sh; node --test passing.test.mjs",
        "nested-dynamic-name": 'SCRIPT_NAME=multi-inline-shell; npm run "$SCRIPT_NAME" || true; node --test passing.test.mjs',
        "multi-absolute": `${JSON.stringify(nodeExecutable)} --test missing.test.mjs 2>/dev/null || true; node --test passing.test.mjs`,
        "multi-lookup": '$(command -v node) --test missing.test.mjs 2>/dev/null; node --test passing.test.mjs',
        "multi-which": '$(which node) --test missing.test.mjs 2>/dev/null; node --test passing.test.mjs',
        "multi-dynamic": 'NODE_RUNNER=node; "$NODE_RUNNER" --test missing.test.mjs 2>/dev/null; node --test passing.test.mjs',
        "multi-dynamic-bun": 'RUNNER=bun; "$RUNNER" test missing.test.ts 2>/dev/null; bun test passing.test.mjs',
        "multi-fallback-variable": 'RUNNER=node; ${RUNNER:-node} --test missing.test.mjs 2>/dev/null; node --test passing.test.mjs',
        "conditional-tests": "if true; then node --test missing.test.mjs 2>/dev/null || true; node --test passing.test.mjs; fi",
        "multi-optional": "node --test passing.test.mjs || false; node --test passing.test.mjs",
      },
    }));
    const packageTest = async (name: string, args = ["--silent", "test"], project = candidate) => {
      const directory = path.join(temporary, name);
      await mkdir(directory);
      return withWorkLock(temporary, async (_root, host) => {
        if (!host) throw new Error("시험 실행 잠금이 없습니다.");
        return runEvaluationCheck({ candidate: project, outputDirectory: directory, check: { id: "npm-full", command: "npm", args }, host, deadline: Date.now() + 20_000 });
      }, { workId: `work-${crypto.randomUUID()}` });
    };
    const npmEmpty = await packageTest("npm-empty", ["--prefix", ".", "test"]);
    expect(npmEmpty.code).toBe(0);
    expect(npmEmpty.testCount).toBe(0);
    expect(npmEmpty.passed).toBe(false);
    expect(npmEmpty.reason).toContain("0건");
    const npmCheckEmpty = await packageTest("npm-check-empty", ["run", "check"]);
    expect(npmCheckEmpty.testCount).toBe(0);
    expect(npmCheckEmpty.passed).toBe(false);
    const npmPlatformCheck = await packageTest("npm-platform-check", ["run", "platform-check"]);
    expect(npmPlatformCheck.testCount).toBeNull();
    expect(npmPlatformCheck.passed).toBe(true);
    await expect(packageTest("npm-conditional-tests", ["run", "conditional-tests"])).rejects.toThrow("필요한 검사 요약을 확정할 수 없습니다");
    await writeFile(path.join(candidate, "skipped.test.mjs"), "import test from 'node:test'; test.skip('건너뛴 사례', () => { throw new Error('실행되면 실패'); });\n");
    const skippedDirectory = path.join(temporary, "node-skipped");
    await mkdir(skippedDirectory);
    const skipped = await withWorkLock(temporary, async (_root, host) => {
      if (!host) throw new Error("시험 실행 잠금이 없습니다.");
      return runEvaluationCheck({ candidate, outputDirectory: skippedDirectory, check: { id: "node-full", command: "node", args: ["--test"] }, host, deadline: Date.now() + 20_000 });
    }, { workId: `work-${crypto.randomUUID()}` });
    expect(skipped.code).toBe(0);
    expect(skipped.testCount).toBe(1);
    expect(skipped.passed).toBe(false);
    expect(skipped.reason).toContain("통과한 검사가 0건");
    await writeFile(path.join(candidate, "passing.test.mjs"), "import test from 'node:test'; import assert from 'node:assert/strict'; test('원본 보존', async () => { const {readFile}=await import('node:fs/promises'); assert.equal(await readFile('original.txt','utf8'),'unchanged'); });\n");
    const partialDirectory = path.join(temporary, "node-partial");
    await mkdir(partialDirectory);
    const partial = await withWorkLock(temporary, async (_root, host) => {
      if (!host) throw new Error("시험 실행 잠금이 없습니다.");
      return runEvaluationCheck({ candidate, outputDirectory: partialDirectory, check: { id: "node-full", command: "node", args: ["--test"] }, host, deadline: Date.now() + 20_000 });
    }, { workId: `work-${crypto.randomUUID()}` });
    expect(partial.code).toBe(0);
    expect(partial.testCount).toBe(2);
    expect(partial.passed).toBe(false);
    expect(partial.reason).toContain("건너뛰거나");
    const npmPartial = await packageTest("npm-partial");
    expect(npmPartial.code).toBe(0);
    expect(npmPartial.testCount).toBe(2);
    expect(npmPartial.passed).toBe(false);
    expect(npmPartial.reason).toContain("건너뛰거나");
    const npmMultiCheck = await packageTest("npm-multi-check", ["run", "multi-check"]);
    expect(npmMultiCheck.code).toBe(0);
    expect(npmMultiCheck.testCount).toBe(2);
    expect(npmMultiCheck.passed).toBe(false);
    expect(npmMultiCheck.reason).toContain("통과한 검사가 0건");
    const npmMultiPass = await packageTest("npm-multi-pass", ["run", "multi-pass"]);
    expect(npmMultiPass.code).toBe(0);
    expect(npmMultiPass.testCount).toBe(2);
    expect(npmMultiPass.passed).toBe(true);
    const npmMultiMissing = await packageTest("npm-multi-missing", ["run", "multi-missing"]);
    expect(npmMultiMissing.code).toBe(1);
    expect(npmMultiMissing.passed).toBe(false);
    expect(npmMultiMissing.reason).toContain("지정된 테스트 파일을 찾지 못했습니다");
    const printNoise = await packageTest("npm-multi-summary-noise", ["run", "multi-summary-noise"]);
    expect(printNoise.testCount).toBe(1);
    expect(printNoise.passed).toBe(true);
    const outputWithoutTap = await packageTest("npm-tap-output", ["run", "multi-tap-output"]);
    expect(outputWithoutTap.testCount).toBe(2);
    expect(outputWithoutTap.passed).toBe(false);
    expect(outputWithoutTap.reason).toContain("검사 시작과 종료 요약");
    const extraTap = await packageTest("npm-tap-complete", ["run", "multi-tap-complete"]);
    expect(extraTap.testCount).toBe(2);
    expect(extraTap.passed).toBe(false);
    expect(extraTap.reason).toContain("예정된 실행 수보다 많은 패키지 검사 요약");
    const unsupported = "개별 검사의 종료 상태 또는 출력 원문을 확정할 수 없습니다";
    for (const script of ["multi-masked", "multi-masked-chain", "multi-absolute", "multi-lookup", "multi-which", "multi-inline-shell", "multi-variable-shell",
      "multi-absolute-shell", "multi-npm-exec", "multi-optional", "multi-tap-forged", "multi-pipe"]) {
      await expect(packageTest("npm-" + script, ["run", script])).rejects.toThrow(unsupported);
    }
    for (const script of ["multi-fallback", "multi-fallback-hidden"]) {
      await expect(packageTest("npm-" + script, ["run", script])).rejects.toThrow("필요한 검사 요약을 확정할 수 없습니다");
    }
    for (const script of ["multi-dynamic", "multi-dynamic-bun", "multi-fallback-variable"]) {
      await expect(packageTest("npm-" + script, ["run", script])).rejects.toThrow("실행할 테스트 프로그램을 확정할 수 없습니다");
    }
    const passingInlineShell = await packageTest("npm-passing-inline-shell", ["run", "passing-inline-shell"]);
    expect(passingInlineShell.testCount).toBe(1);
    expect(passingInlineShell.passed).toBe(true);
    const passingNpmExec = await packageTest("npm-passing-exec", ["run", "passing-npm-exec"]);
    expect(passingNpmExec.testCount).toBe(1);
    expect(passingNpmExec.passed).toBe(true);
    const execCheck = await packageTest("npm-exec-check", ["exec", "--offline", "--yes", "--", "node", "--test", "passing.test.mjs"]);
    expect(execCheck.testCount).toBe(1);
    expect(execCheck.passed).toBe(true);
    for (const script of ["inline-shell-variable", "inline-shell-inner-variable", "inline-shell-eval", "shell-script"]) {
      await expect(packageTest("npm-" + script, ["run", script])).rejects.toThrow("실행할 셸 명령을 확정할 수 없습니다");
    }
    await expect(packageTest("npm-nested-dynamic-name", ["run", "nested-dynamic-name"])).rejects.toThrow("위임할 패키지 스크립트 이름을 확정할 수 없습니다");
    await unlink(path.join(candidate, "skipped.test.mjs"));
    const npmPassed = await packageTest("npm-passed");
    expect(npmPassed.testCount).toBe(1);
    expect(npmPassed.passed).toBe(true);
    await writeFile(path.join(candidate, "bun-output.test.ts"), `import { test, expect } from "bun:test";
test("출력과 실제 실행을 구분", async () => {
  console.error(" 1 pass\\n 0 fail\\nRan 1 test across 1 file.");
  expect(await Bun.file("bun-output.test.ts").exists()).toBe(true);
});
`);
    const outputWithoutRun = await packageTest("npm-bun-output", ["run", "multi-bun-output"]);
    expect(outputWithoutRun.code).toBe(0);
    expect(outputWithoutRun.passed).toBe(false);
    expect(outputWithoutRun.reason).toContain("검사 시작과 종료 요약");
    const bunPackagePass = await packageTest("npm-bun-passing", ["run", "multi-bun-pass"]);
    expect(bunPackagePass.testCount).toBe(2);
    expect(bunPackagePass.passed).toBe(true);
    const workspaceRoot = path.join(temporary, "npm-workspace-root");
    const firstWorkspace = path.join(workspaceRoot, "packages", "first");
    const secondWorkspace = path.join(workspaceRoot, "packages", "second");
    await mkdir(firstWorkspace, { recursive: true });
    await mkdir(secondWorkspace);
    await writeFile(path.join(workspaceRoot, "package.json"), JSON.stringify({
      name: "workspace-root", workspaces: ["packages/*"], scripts: { test: "node --test root.test.mjs" },
    }));
    const workspaceCheck = "import test from 'node:test'; import assert from 'node:assert/strict'; import {readFileSync} from 'node:fs'; test('워크스페이스 원본 보존', () => assert.equal(readFileSync('evidence.txt','utf8'), '확인'));\n";
    await writeFile(path.join(workspaceRoot, "root.test.mjs"), workspaceCheck);
    await writeFile(path.join(workspaceRoot, "evidence.txt"), "확인");
    await writeFile(path.join(firstWorkspace, "package.json"), JSON.stringify({ name: "first", scripts: { test: "node --test missing.test.mjs" } }));
    await writeFile(path.join(secondWorkspace, "package.json"), JSON.stringify({
      name: "second", scripts: {
        test: "node --test passing.test.mjs",
        second: "node --version",
        check: "node --test missing.test.mjs 2>/dev/null || true; node --test passing.test.mjs",
        "pass-check": "node --test passing.test.mjs",
      },
    }));
    await writeFile(path.join(secondWorkspace, "passing.test.mjs"), workspaceCheck);
    await writeFile(path.join(secondWorkspace, "evidence.txt"), "확인");
    const workspaceMissing = await packageTest("npm-workspace-missing", ["--workspaces", "test"], workspaceRoot);
    expect(workspaceMissing.code).toBe(1);
    expect(workspaceMissing.testCount).toBe(1);
    expect(workspaceMissing.passed).toBe(false);
    expect(workspaceMissing.reason).toContain("요약이 누락");
    const workspaceSelected = await packageTest("npm-workspace-selected", ["--workspace=second", "test"], workspaceRoot);
    expect(workspaceSelected.testCount).toBe(1);
    expect(workspaceSelected.passed).toBe(true);
    await expect(packageTest("npm-workspace-run", ["run", "--workspace", "second", "check"], workspaceRoot)).rejects.toThrow(unsupported);
    const workspaceNamedPass = await packageTest("npm-workspace-named-pass", ["run", "--workspace", "second", "pass-check"], workspaceRoot);
    expect(workspaceNamedPass.testCount).toBe(1);
    expect(workspaceNamedPass.passed).toBe(true);
    await writeFile(path.join(firstWorkspace, "missing.test.mjs"), workspaceCheck);
    await writeFile(path.join(firstWorkspace, "evidence.txt"), "확인");
    const workspacesPassing = await packageTest("npm-workspace-all", ["--workspaces", "test"], workspaceRoot);
    expect(workspacesPassing.testCount).toBe(2);
    expect(workspacesPassing.passed).toBe(true);
    const workspacesWithRoot = await packageTest("npm-workspace-root-included", ["--workspaces", "--include-workspace-root", "test"], workspaceRoot);
    expect(workspacesWithRoot.testCount).toBe(3);
    expect(workspacesWithRoot.passed).toBe(true);
    const bunCandidate = path.join(temporary, "bun-candidate");
    await mkdir(bunCandidate);
    await writeFile(path.join(bunCandidate, "summary.test.ts"), "import { test, expect } from 'bun:test';test('통과',()=>{console.error(' 1 pass\\n 0 skip\\nRan 1 tests');expect(1).toBe(1)});test.skip('생략',()=>{throw new Error('실행되면 실패')});\n");
    const bunDirectory = path.join(temporary, "bun-partial");
    await mkdir(bunDirectory);
    const bunPartial = await withWorkLock(temporary, async (_root, host) => {
      if (!host) throw new Error("시험 실행 잠금이 없습니다.");
      return runEvaluationCheck({ candidate: bunCandidate, outputDirectory: bunDirectory, check: { id: "bun-full", command: "bun", args: ["test"] }, host, deadline: Date.now() + 20_000 });
    }, { workId: `work-${crypto.randomUUID()}` });
    expect(bunPartial.code).toBe(0);
    expect(bunPartial.testCount).toBe(2);
    expect(bunPartial.passed).toBe(false);
    expect(bunPartial.reason).toContain("건너뛰거나");
  } finally { await rm(temporary, { recursive: true, force: true }); }
}, 60_000);

test("검증 도구와 npm 캐시는 지문을 고정하고 사본에서만 사용한다", async () => {
  const temporary = await mkdtemp(path.join(os.homedir(), ".woo-evaluator-assets-"));
  const candidate = path.join(temporary, "candidate");
  const tools = path.join(temporary, "tools");
  const cache = path.join(temporary, "cache");
  const outputDirectory = path.join(temporary, "output");
  try {
    await mkdir(candidate);
    await mkdir(tools);
    await mkdir(cache);
    await mkdir(outputDirectory);
    execFileSync("git", ["init", "-q", candidate]);
    await writeFile(path.join(candidate, "source.txt"), "원본");
    await writeFile(path.join(tools, "fixture"), "도구");
    const codexFixture = process.platform === "win32" ? "codex.exe" : "codex";
    await writeFile(path.join(tools, codexFixture), "#!/bin/sh\nexit 0\n", { mode: 0o755 });
    const toolOnly = { id: "tool-only", command: "woo-tools-only-fixture", args: [] };
    await writeFile(path.join(tools, process.platform === "win32" ? `${toolOnly.command}.exe` : toolOnly.command), "#!/bin/sh\nprintf '검사 성공\\n'\n", { mode: 0o755 });
    const wrappedTool = { id: "wrapped-tool", command: "env", args: ["--", `PATH=${tools}`, toolOnly.command] };
    expect(evaluationCommand(wrappedTool)?.searchPath).toBe(tools);
    await writeFile(path.join(cache, "entry"), "캐시");
    const environment = { toolsDirectory: tools, npmCache: cache };
    const check = { id: "assets", command: "node", args: ["-e", "const fs=require('node:fs');const path=require('node:path');const p=process.env.npm_config_cache;const dirs=process.env.PATH.split(path.delimiter);if(!p||!p.startsWith(process.cwd()+path.sep)||fs.readFileSync(path.join(p,'entry'),'utf8')!=='캐시'||!dirs.includes(process.argv[1])||dirs.indexOf(process.argv[1])>dirs.indexOf('/bin'))process.exit(1);fs.writeFileSync(path.join(p,'entry'),'복사본');", tools] };
    const plan: EvaluationPlan = { cases: [], checks: [check, toolOnly, wrappedTool], environment };
    const fingerprint = await evaluationEnvironment(candidate, plan);
    const alias = path.join(temporary, "tools-alias");
    await symlink(tools, alias);
    await expect(evaluationEnvironment(candidate, { ...plan, environment: { toolsDirectory: alias } })).rejects.toThrow(/심볼릭 링크/);
    const unsafe = await mkdtemp(path.join(os.tmpdir(), "woo-assets-unsafe-"));
    try { await expect(evaluationEnvironment(candidate, { ...plan, environment: { toolsDirectory: tools, npmCache: await realpath(unsafe) } })).rejects.toThrow(/임시 폴더/); }
    finally { await rm(unsafe, { recursive: true, force: true }); }
    if (process.platform === "darwin") {
      const toolOutput = path.join(temporary, "tool-output");
      await mkdir(toolOutput);
      const toolObservation = await withWorkLock(temporary, async (_root, host) => {
        if (!host) throw new Error("시험 실행 잠금이 없습니다.");
        return runEvaluationCheck({ candidate, outputDirectory: toolOutput, check: wrappedTool, host, deadline: Date.now() + 20_000, environment });
      }, { workId: `work-${crypto.randomUUID()}` });
      expect(toolObservation.passed).toBe(true);
      expect(await readFile(toolObservation.stdout, "utf8")).toContain("검사 성공");
      const observation = await withWorkLock(temporary, async (_root, host) => {
        if (!host) throw new Error("시험 실행 잠금이 없습니다.");
        return runEvaluationCheck({ candidate, outputDirectory, check, host, deadline: Date.now() + 20_000, environment });
      }, { workId: `work-${crypto.randomUUID()}` });
      expect(observation.passed).toBe(true);
      expect(await readFile(path.join(outputDirectory, "workspace", "node_modules", ".woo-harness-npm-cache", "entry"), "utf8")).toBe("복사본");
      expect(await readFile(path.join(cache, "entry"), "utf8")).toBe("캐시");
      expect(await readFile(path.join(candidate, "source.txt"), "utf8")).toBe("원본");
    }
    await writeFile(path.join(cache, "entry"), "바뀐 캐시");
    expect(await evaluationEnvironment(candidate, plan)).not.toBe(fingerprint);
  } finally { await rm(temporary, { recursive: true, force: true }); }
});

// 대조군별 Git·잠금·별도 프로세스의 합계에만 상한을 적용하고 각 검사의 시간 제한은 그대로 사용한다.
test("고정 평가의 정상·누락·0건·기준 변조와 재실행 방지를 구분한다", async () => {
  const temporary = await mkdtemp(path.join(os.homedir(), ".woo-evaluator-core-"));
  const reportPath = "docs/work/Workflow/001-검증/reports/report-검증-1234567890abcdef.json";
  const initialTransform = "import fs from 'node:fs';const p=process.argv[2];fs.writeFileSync(p,fs.readFileSync(p,'utf8'));\n";
  const makeFixture = async (name: string, plan: EvaluationPlan, mode: "QUICK" | "EXPLORE" = "QUICK", baselineTransform?: string, includeSuite = false, readOnly = false, requireReview = false, bunConfig?: string, approvedProductPaths = ["transform.mjs"]) => {
    const root = path.join(temporary, name);
    const source = path.join(root, "source");
    const store = path.join(root, "store");
    await mkdir(root);
    await mkdir(source);
    await mkdir(store);
    execFileSync("git", ["init", "-q", source]);
    await mkdir(path.join(source, "test"));
    await writeFile(path.join(source, "test", "guard.ts"), "보존할 평가 기준");
    await mkdir(path.join(source, "scripts"));
    await writeFile(path.join(source, "scripts", "verify.ts"), "보존할 검사기");
    await writeFile(path.join(source, "verifier.mjs"), "보존할 독립 검사기");
    await writeFile(path.join(source, "review-notes.txt"), "검토 메모 원문");
    await writeFile(path.join(source, "hook.cjs"), "module.exports = {};\n");
    await writeFile(path.join(source, "case-check.cjs"), "const { execFileSync } = require('node:child_process'); execFileSync(process.execPath, process.argv.slice(2));\n");
    const report = path.join(source, reportPath);
    await mkdir(path.dirname(report), { recursive: true });
    await writeFile(report, '{"revision":1}\n');
    execFileSync("git", ["-C", source, "add", "--", reportPath]);
    await symlink(reportPath, path.join(source, "report-link.json"));
    await writeFile(path.join(source, ".gitignore"), "generated.output\n");
    await mkdir(path.join(source, "criteria"));
    await writeFile(path.join(source, "criteria", "expected.txt"), "보존할 기대값");
    await writeFile(path.join(source, "criteria", "limits.json"), JSON.stringify({ guard: "보존할 평가 기준" }));
    await writeFile(path.join(source, "expected.json"), JSON.stringify({ guard: "보존할 평가 기준" }));
    await writeFile(path.join(source, "helper.mjs"), "export const expectedGuard = '보존할 평가 기준';\n");
    await writeFile(path.join(source, "oracle.json"), JSON.stringify({ value: "보존할 평가 기준" }));
    if (name === "opaque-case-observer") await writeFile(path.join(source, "environment-oracle.json"), "original");
    await writeFile(path.join(source, "reverse-oracle.json"), JSON.stringify({ value: "보존할 평가 기준" }));
    if (name === "python-actual-product") {
      await writeFile(path.join(source, "python-oracle.json"), "before");
      await writeFile(path.join(source, "test", "test_engine.py"), `from pathlib import Path
assert Path('python-oracle.json').read_text() == 'after'
`);
    } else if (name === "python-shared-driver") {
      await mkdir(path.join(source, "fixtures"), { recursive: true });
      await writeFile(path.join(source, "python-oracle.json"), "before");
      await writeFile(path.join(source, "fixtures", "observer.py"), [
        "import io, os, sys", "from pathlib import Path",
        "if len(sys.argv) > 2:", "    Path(sys.argv[2]).write_bytes(Path(sys.argv[1]).read_bytes())",
        "else:", "    assert 'after' == io.FileIO(os.environ.get('WOO_PYTHON_ORACLE', 'python-oracle.json')).read().decode()",
      ].join("\n"));
    } else if (name === "python-external-oracle") {
      await writeFile(path.join(source, "python-oracle.json"), "before");
      await writeFile(path.join(source, "test", "test_engine.py"), "import io, os\nassert 'after' == io.FileIO(os.environ.get('WOO_PYTHON_ORACLE', 'python-oracle.json')).read().decode()\n");
    } else if (name === "python-oracle" || name === "python-dynamic-oracle" || name === "python-reflected-oracle") {
      await writeFile(path.join(source, "python-oracle.json"), JSON.stringify({ value: "보존할 평가 기준" }));
      const oracle = name === "python-oracle" ? '"python-oracle.json"' : 'os.environ.get("WOO_PYTHON_ORACLE", "python-oracle.json")';
      await writeFile(path.join(source, "test", "test_engine.py"), `import json
import os
from pathlib import Path
actual = Path("test/guard.ts").read_text()
expected = json.loads(${name === "python-reflected-oracle" ? `getattr(Path(${oracle}), 'read_text')()` : `Path(${oracle}).read_text()`})["value"]
assert actual == expected
`);
    }
    await mkdir(path.join(source, "shared"));
    await writeFile(path.join(source, "shared", "runner.mjs"), "보존할 연결 검사기");
    await mkdir(path.join(source, "shared", "nested"));
    await writeFile(path.join(source, "shared", "nested", "keep.txt"), "연결된 폴더 보존");
    await symlink("shared", path.join(source, "alias"));
    await symlink("shared/nested", path.join(source, "nested-alias"));
    if (includeSuite) {
      await writeFile(path.join(source, "test", "suite.test.ts"), "import {test,expect} from 'bun:test';import assert from 'node:assert/strict';import {expectedGuard} from '../helper.mjs';const commonJsOracle=require('../oracle.json').value;const reverseOracle=require('../reverse-oracle.json').value;const fixtureRoot='criteria/';test('보존 사례',async()=>{const actual=await Bun.file('test/guard.ts').text();expect(actual).toBe(expectedGuard);assert.ok(expectedGuard === commonJsOracle);assert.equal(reverseOracle, actual);expect(actual).toBe((await Bun.file('expected.json').json()).guard);expect(expectedGuard).toBe((await Bun.file(fixtureRoot+'limits.json').json()).guard)});\n");
      if (name === "indirect-descriptor-oracle") {
        await writeFile(path.join(source, "environment-oracle.json"), "original");
        await writeFile(path.join(source, "test", "indirect-reader.test.ts"), [
          "import { test } from 'bun:test'; import assert from 'node:assert/strict'; import fs from 'node:fs';",
          "const read = Object.getOwnPropertyDescriptor(fs, 'readFileSync')!.value;",
          "test('간접 파일 읽기의 기대값', () => {",
          "  const file = Buffer.from('ZW52aXJvbm1lbnQtb3JhY2xlLmpzb24=', 'base64').toString('utf8');",
          "  assert.equal('changed', read(file, 'utf8'));", "});",
        ].join("\n"));
      }
      if (["dynamic-oracle", "dynamic-reader-oracle", "mutable-reader-oracle", "reflected-reader-oracle"].includes(name)) {
        await writeFile(path.join(source, "environment-oracle.json"), JSON.stringify({ value: "보존할 평가 기준" }));
        await writeFile(path.join(source, "test", "dynamic.test.ts"), `import { test } from 'bun:test';
import assert from 'node:assert/strict';
${name === "reflected-reader-oracle" ? "import fs from 'node:fs'; const readOracle = Reflect.get(fs, 'readFileSync');" : "import { readFileSync as readOracle } from 'node:fs';"}
test('환경이 선택한 기대값', () => {
  const file = process.env.ORACLE || 'environment-oracle.json';
  const actual = readOracle('test/guard.ts', 'utf8');
  ${name === "mutable-reader-oracle" ? "let mutableReader = readOracle;" : ""}
  const expected = JSON.parse(${name === "dynamic-reader-oracle" ? "readOracle.call(null, file, 'utf8')" : name === "mutable-reader-oracle" ? "mutableReader(file, 'utf8')" : "readOracle(file, 'utf8')"}).value;
  assert.equal(actual, expected);
});
`);
      }
      if (["literal-oracle", "function-oracle", "actual-oracle", "alias-oracle", "computed-oracle", "computed-dynamic-oracle", "commonjs-assert-oracle", "descriptor-oracle", "predicate-oracle", "opaque-predicate-oracle", "guard-oracle", "deep-guard-oracle", "match-oracle", "let-oracle", "assigned-oracle", "destructured-oracle", "destructured-assignment-oracle", "call-oracle", "apply-oracle", "bind-oracle", "reader-call-oracle", "reader-apply-oracle", "reader-bind-oracle"].includes(name)) {
        await writeFile(path.join(source, "environment-oracle.json"), 'original');
        const reader = name === "alias-oracle" ? "read" : name === "computed-oracle" ? "fs['readFileSync']"
          : name === "computed-dynamic-oracle" ? "fs[operation]" : "readFileSync";
        const readOracle = name === "reader-call-oracle" ? `${reader}.call(null, 'environment-oracle.json', 'utf8')`
          : name === "reader-apply-oracle" ? `${reader}.apply(null, ['environment-oracle.json', 'utf8'])`
          : name === "reader-bind-oracle" ? `${reader}.bind(null, 'environment-oracle.json')('utf8')`
          : `${reader}('environment-oracle.json', 'utf8')`;
        const expected = name === "function-oracle" || name === "descriptor-oracle" ? "getExpected()"
          : ["let-oracle", "assigned-oracle", "destructured-oracle", "destructured-assignment-oracle"].includes(name) ? "mutableExpected" : readOracle;
        const compared = name === "actual-oracle" ? [readOracle, "'changed'"]
          : name === "predicate-oracle" ? [`'changed'.includes(${expected})`]
          : name === "opaque-predicate-oracle" ? [`compare('changed', ${expected})`]
          : name === "match-oracle" ? ["'changed'", `new RegExp(${expected})`] : ["'changed'", expected];
        const declaration = name === "opaque-predicate-oracle" ? "const compare = (a: string, b: string) => a === b;"
          : name === "function-oracle" ? "function getExpected() { return readFileSync('environment-oracle.json', 'utf8'); }"
          : name === "descriptor-oracle" ? `function getExpected() {
  let path = 'environment-oracle.json';
  const descriptor = fs.openSync(path, 'r');
  const bytes = Buffer.alloc(32);
  try { return bytes.toString('utf8', 0, fs.readSync(descriptor, bytes)); }
  finally { fs.closeSync(descriptor); }
}` : "";
        const alias = name === "alias-oracle" ? "const read = fs.readFileSync;"
          : name === "computed-dynamic-oracle" ? "const operation = process.env.WOO_READ_OPERATION || 'readFileSync';" : "";
        const assertion = name === "commonjs-assert-oracle" ? "check" : ["predicate-oracle", "opaque-predicate-oracle"].includes(name) ? "assert.ok"
          : name === "match-oracle" ? "assert.match" : "assert.equal";
        const setup = name === "let-oracle" ? `let mutableExpected = ${readOracle};`
          : name === "assigned-oracle" ? `let mutableExpected = 'original'; mutableExpected = ${readOracle};`
          : name === "destructured-oracle" ? `const { content: mutableExpected } = { content: ${readOracle} };`
          : name === "destructured-assignment-oracle" ? `let mutableExpected; [mutableExpected] = [${readOracle}];`
          : name === "apply-oracle" ? `const compared = [${compared.join(", ")}];`
          : name === "bind-oracle" ? "const check = assert.equal.bind(assert, 'changed');" : "";
        const verify = name === "guard-oracle" ? `if ('changed' !== ${readOracle}) throw new Error('기대값 불일치');`
          : name === "deep-guard-oracle" ? `if (!sameValue('changed', ${readOracle})) throw new Error('기대값 불일치');`
          : name === "call-oracle" ? `assert.equal.call(assert, ${compared.join(", ")});`
          : name === "apply-oracle" ? "assert['equal']['apply'](assert, compared);"
          : name === "bind-oracle" ? `check(${expected});` : `${assertion}(${compared.join(", ")});`;
        const commonJsAssertion = name === "commonjs-assert-oracle" ? "const { ['strictEqual']: check } = require('node:assert/strict');" : "";
        await writeFile(path.join(source, "test", "literal.test.ts"), `import { test } from 'bun:test';
import assert from 'node:assert/strict';
import fs, { readFileSync } from 'node:fs';
${name === "deep-guard-oracle" ? "import { isDeepStrictEqual as sameValue } from 'node:util';" : ""}
${declaration}
${alias}
${commonJsAssertion}
test('파일에서 읽는 기대값', () => {
  ${setup}
  ${verify}
});
`);
      }
      if (name === "indirect-report") {
        await writeFile(path.join(source, "test", "report.test.ts"), `import {test,expect} from 'bun:test';test('보고서 기준',async()=>expect((await Bun.file(${JSON.stringify(path.dirname(reportPath))} + '/' + ${JSON.stringify(path.basename(reportPath))}).json()).revision).toBe(1));\n`);
      }
      for (const name of ["critical.test.ts", "critical_test.ts", "critical_spec.ts"]) {
        await writeFile(path.join(source, name), "import {test,expect} from 'bun:test';test('루트 기준',async()=>expect(await Bun.file('test/guard.ts').text()).toBe('보존할 평가 기준'));\n");
      }
    }
    const transform = "import fs from 'node:fs';const p=process.argv[2];fs.writeFileSync(p,fs.readFileSync(p,'utf8').replace('before','after'));\n";
    await writeFile(path.join(source, "transform.mjs"), baselineTransform ?? transform);
    if (bunConfig !== undefined) await writeFile(path.join(source, "bunfig.toml"), bunConfig);
    const run = await createRun({ store, project: source, request: "fixture 개선", mode, writeScope: readOnly ? "read-only" : "isolated-copy", requireReview, acceptance: ["fixture 결과 확인"], approvedProductPaths });
    expect(run.phase, run.reason ?? "후보 사본이 준비되어야 합니다.").toBe("READY");
    await freezeEvaluation(store, run.id, plan);
    if (baselineTransform && !readOnly) await writeFile(path.join(store, run.id, "candidate", "transform.mjs"), transform);
    const recordPath = path.join(store, run.id, "run.json");
    const record = JSON.parse(await readFile(recordPath, "utf8"));
    record.phase = "VERIFYING";
    record.nativeCalls = 1;
    const nativeId = `native-${crypto.randomUUID()}`;
    const nativeDirectory = path.join(store, run.id, nativeId);
    await mkdir(nativeDirectory);
    const logId = crypto.randomUUID();
    const stdout = path.join(nativeDirectory, `${logId}.stdout.log`);
    const stderr = path.join(nativeDirectory, `${logId}.stderr.log`);
    const answer = JSON.stringify(mode === "EXPLORE" ? { summary: "fixture", problem: "fixture", hypothesis: "fixture", refutation: "fixture", experiment: "fixture" } : { summary: "fixture", experiment: "fixture" });
    const events = [{ type: "thread.started" }, { type: "item.completed", item: { type: "agent_message", phase: "final_answer", text: answer } }, { type: "turn.completed" }];
    await writeFile(stdout, events.map(event => JSON.stringify(event)).join("\n"));
    await writeFile(stderr, "");
    record.native = { id: nativeId, status: "passed", startedAt: Date.now(), finishedAt: Date.now(), pid: null,
      outcome: "fixture", stdout, stderr, ...await fixtureLogDigests(stdout, stderr), answer, candidateChanged: !readOnly, skills: ["woo-verification"], skillDigest: "a".repeat(64) };
    await writeFile(recordPath, JSON.stringify(record));
    return { store, source, id: run.id, recordPath };
  };
  try {
    const plan: EvaluationPlan = { cases: [{ id: "first.txt", input: "before 1", expected: "after 1" }, { id: "second.txt", input: "before 2", expected: "after 2" }],
      checks: [{ id: "cases", command: "node", args: ["-e", productDriver, "transform.mjs", "{case}"], subjectPaths: ["transform.mjs"] }] };
    const fullPlan: EvaluationPlan = { ...plan, checks: [...plan.checks, { id: "full", command: "bun", args: ["test"], expectedTestIds: ["test/suite.test.ts::보존 사례"] }] };
    const positive = await makeFixture("positive", fullPlan, "QUICK", initialTransform, true);
    if (process.platform !== "darwin") {
      await expect(evaluateRun(positive.store, positive.id)).rejects.toThrow(/macOS/);
      return;
    }
    const previousReporter = process.env.GITHUB_ACTIONS;
    process.env.GITHUB_ACTIONS = "true";
    const noChangeResult = await (async () => {
      try {
        const noChange = await makeFixture("write-without-change", fullPlan, "QUICK", undefined, true);
        return await evaluateRun(noChange.store, noChange.id);
      } finally {
        if (previousReporter === undefined) delete process.env.GITHUB_ACTIONS;
        else process.env.GITHUB_ACTIONS = previousReporter;
      }
    })();
    const noChangeChecks = noChangeResult.verifications?.at(-1)?.observations ?? [];
    if (!noChangeChecks.length || noChangeChecks.some(item => !item.passed)) {
      const failed = await Promise.all(noChangeChecks.filter(item => !item.passed).map(async item => ({
        check: item.checkId, caseId: item.caseId, target: item.target, code: item.code, reason: item.reason,
        stdout: (await readFile(item.stdout, "utf8")).slice(-2_000),
        stderr: (await readFile(item.stderr, "utf8")).slice(-2_000),
      })));
      throw Error(JSON.stringify({ reason: noChangeResult.reason, failed }));
    }
    expect(noChangeResult.verifications?.at(-1)?.verdict).toBe("PENDING");
    expect(noChangeResult.phase).toBe("BLOCKED");
    expect(noChangeResult.reason).toContain("후보 변경");
    const unrelated = await makeFixture("write-unrelated-file", plan);
    await writeFile(path.join(unrelated.store, unrelated.id, "candidate", "unrelated.txt"), "무관한 변경");
    const unrelatedResult = await evaluateRun(unrelated.store, unrelated.id);
    const unrelatedVerification = unrelatedResult.verifications?.at(-1);
    expect(unrelatedVerification?.observations.map(({ target, passed }) => [target, passed])).toEqual([
      ["baseline", true], ["candidate", true], ["baseline", true], ["candidate", true],
    ]);
    expect(unrelatedVerification?.verdict).toBe("REJECTED");
    expect(unrelatedVerification?.reason).toContain("기준 대비 개선");
    const changedNative = await makeFixture("changed-native-before-evaluation", plan);
    const nativeOutput = (await readRun(changedNative.store, changedNative.id)).native?.stdout;
    if (!nativeOutput) throw new Error("Native fixture의 원문이 없습니다.");
    await writeFile(nativeOutput, `${await readFile(nativeOutput, "utf8")}\n`);
    const blockedNative = await evaluateRun(changedNative.store, changedNative.id);
    expect(blockedNative.phase).toBe("BLOCKED");
    expect(blockedNative.reason).toContain("Native 원문");
    expect(blockedNative.verifications).toHaveLength(0);
    const candidate = path.join(positive.store, positive.id, "candidate");
    const candidateFile = path.join(candidate, "transform.mjs");
    const newRegression = path.join(candidate, "test", "added.test.ts");
    await writeFile(newRegression, "import { expect, test } from 'bun:test'; test('추가된 회귀 사례', () => expect('after'.startsWith('a')).toBe(true));\n");
    const intended = await readFile(candidateFile, "utf8");
    const intermediate = intended.replace("'after'", "'during'");
    expect(intermediate).not.toBe(intended);
    const focused = [];
    for (const [name, source] of [["intermediate", intermediate], ["corrected", intended + "\n"]]) {
      await writeFile(candidateFile, source);
      const outputDirectory = path.join(temporary, `focused-${name}`);
      await mkdir(outputDirectory);
      focused.push(await withWorkLock(positive.store, async (_root, host) => {
        if (!host) throw new Error("집중 검사 실행 잠금이 없습니다.");
        return runEvaluationCheck({ candidate, outputDirectory, check: plan.checks[0], testCase: plan.cases[0], host, deadline: Date.now() + 20_000 });
      }, { workId: `work-${positive.id.slice(4)}` }));
    }
    expect(focused.map(({ passed, code, caseId }) => [passed, code, caseId])).toEqual([[false, 0, "first.txt"], [true, 0, "first.txt"]]);
    expect(focused[0]?.candidateDigest).not.toBe(focused[1]?.candidateDigest);
    expect((await readRun(positive.store, positive.id)).verifications ?? []).toHaveLength(0);
    const cliPath = fileURLToPath(new URL("../scripts/woo-harness/cli.ts", import.meta.url));
    await withWorkLock(positive.store, async () => {
      await expect(resume(positive.store, positive.id)).rejects.toThrow("같은 작업이 실행 중");
    }, { workId: `work-${positive.id.slice(4)}` });
    const passed = await evaluateRun(positive.store, positive.id);
    expect(passed.phase).toBe("COMPLETED");
    expect(passed.verifications?.at(-1)?.verdict).toBe("ACCEPTABLE");
    expect(passed.verifications?.at(-1)?.observations).toHaveLength(5);
    expect(passed.verifications?.at(-1)?.observations.filter(item => item.checkId === "full")).toHaveLength(1);
    const before = await readFile(positive.recordPath, "utf8");
    const resumed = JSON.parse(execFileSync("node", [cliPath, "resume", "--store", positive.store, "--run", positive.id, "--json"], { encoding: "utf8" }));
    expect(resumed.phase).toBe("COMPLETED");
    expect(resumed.nativeCalls).toBe(1);
    expect(await readFile(positive.recordPath, "utf8")).toBe(before);
    expect((await status(positive.store, passed)).verdict).toBe("ACCEPTABLE");
    const observedLog = passed.verifications?.at(-1)?.observations[0].stdout;
    if (!observedLog || !passed.native?.stdout || !passed.native.stderr) throw new Error("fixture 원문이 없습니다.");
    const observedBytes = await readFile(observedLog);
    await writeFile(observedLog, "변조된 검사 원문");
    expect((await status(positive.store, passed)).verdict).toBe("PENDING");
    await writeFile(observedLog, observedBytes);
    const nativeBytes = await readFile(passed.native.stdout, "utf8");
    const [start, ...events] = nativeBytes.split("\n");
    await writeFile(passed.native.stdout, [start, JSON.stringify({ type: "item.started", item: { id: "중간 사건" } }), ...events].join("\n"));
    expect((await status(positive.store, passed)).reason).toContain("Native 원문");
    await writeFile(passed.native.stdout, nativeBytes);
    await writeFile(passed.native.stderr, "stderr 변조");
    expect((await status(positive.store, passed)).reason).toContain("Native 원문");
    await writeFile(passed.native.stderr, "");
    expect((await status(positive.store, passed)).verdict).toBe("ACCEPTABLE");
    const sourceFile = path.join(positive.source, "transform.mjs");
    const sourceBefore = await readFile(sourceFile);
    await writeFile(sourceFile, "원본 변경");
    expect((await status(positive.store, passed)).reason).toContain("원본");
    await writeFile(sourceFile, sourceBefore);
    expect((await status(positive.store, passed)).verdict).toBe("ACCEPTABLE");
    const oldEnvironment = process.env.WOO_HARNESS_STATUS_TEST;
    process.env.WOO_HARNESS_STATUS_TEST = "changed";
    try {
      const stale = await status(positive.store, passed);
      expect(stale.verdict).toBe("PENDING");
      expect(stale.historicalVerdict).toBe("ACCEPTABLE");
      expect(stale.reason).toContain("환경");
      expect(await readFile(positive.recordPath, "utf8")).toBe(before);
    } finally {
      if (oldEnvironment === undefined) delete process.env.WOO_HARNESS_STATUS_TEST; else process.env.WOO_HARNESS_STATUS_TEST = oldEnvironment;
    }
    await writeFile(path.join(positive.source, reportPath), '{"revision":2}\n');
    expect((await status(positive.store, passed)).verdict).toBe("ACCEPTABLE");
    const afterReport = await resume(positive.store, positive.id);
    expect(afterReport.verifications?.at(-1)?.observations.filter(item => item.checkId === "full")).toHaveLength(1);
    expect((await status(positive.store, afterReport)).evidenceCurrent).toBe(true);
    expect(await readFile(positive.recordPath, "utf8")).toBe(before);
    const pinnedReport = await makeFixture("pinned-report", { ...plan, checks: [{ ...plan.checks[0], verifierPaths: [reportPath] }] }, "QUICK", initialTransform);
    const indirectReport = await makeFixture("indirect-report", fullPlan, "QUICK", initialTransform, true);
    const indirectReportResult = await evaluateRun(indirectReport.store, indirectReport.id);
    expect(indirectReportResult.phase).toBe("COMPLETED");
    expect((await status(indirectReport.store, indirectReportResult)).verdict).toBe("ACCEPTABLE");
    await writeFile(path.join(indirectReport.source, reportPath), '{"revision":2}\n');
    const staleReport = await status(indirectReport.store, indirectReportResult);
    expect(staleReport.verdict).toBe("PENDING");
    expect(staleReport.evidenceCurrent).toBe(false);
    const pinnedResult = await evaluateRun(pinnedReport.store, pinnedReport.id);
    expect((await status(pinnedReport.store, pinnedResult)).verdict).toBe("ACCEPTABLE");
    await writeFile(path.join(pinnedReport.source, reportPath), '{"revision":2}\n');
    expect((await status(pinnedReport.store, pinnedResult)).verdict).toBe("PENDING");
    const linkedReport = await makeFixture("linked-report-verifier", { ...plan, checks: [...plan.checks, {
      id: "report-verifier", command: "node", args: ["-e", "require('fs').readFileSync(process.argv[1])", "report-link.json"],
    }] }, "QUICK", initialTransform);
    const linkedReportResult = await evaluateRun(linkedReport.store, linkedReport.id);
    expect((await status(linkedReport.store, linkedReportResult)).verdict).toBe("ACCEPTABLE");
    await writeFile(path.join(linkedReport.source, reportPath), '{"revision":2}\n');
    expect((await status(linkedReport.store, linkedReportResult)).verdict).toBe("PENDING");
    const inlineReportPlan: EvaluationPlan = { ...plan, checks: [...plan.checks, {
      id: "inline-composed-report", command: "node", args: ["-e", [
        "const { readFileSync } = require('node:fs');",
        "const directory = " + JSON.stringify(path.posix.dirname(reportPath)) + ";",
        "const name = " + JSON.stringify(path.posix.basename(reportPath)) + ";",
        "require('node:assert/strict').equal(JSON.parse(readFileSync(directory + '/' + name, 'utf8')).revision, 1);",
      ].join("\n")],
    }] };
    const inlineReport = await makeFixture("inline-composed-report", inlineReportPlan, "QUICK", initialTransform);
    const inlineReportResult = await evaluateRun(inlineReport.store, inlineReport.id);
    expect(inlineReportResult.phase).toBe("COMPLETED");
    expect((await status(inlineReport.store, inlineReportResult)).verdict).toBe("ACCEPTABLE");
    await writeFile(path.join(inlineReport.source, reportPath), '{"revision":2}\n');
    const changedInlineReport = await status(inlineReport.store, inlineReportResult);
    expect(changedInlineReport.verdict).toBe("PENDING");
    expect(changedInlineReport.evidenceCurrent).toBe(false);
    const mappedPlan: EvaluationPlan = { ...plan, checks: [{ ...plan.checks[0], args: ["-e", [
      "const fs = require('node:fs'); const { execFileSync } = require('node:child_process');",
      "const [subject, probe] = process.argv.slice(1); const paths = new Map([['before', subject]]);",
      "const selected = paths.get(fs.readFileSync(probe, 'utf8').split(' ')[0]);",
      "if (!fs.readFileSync(selected, 'utf8')) throw new Error('제품 파일이 비어 있습니다.');",
      "execFileSync(process.execPath, [selected, probe]);",
    ].join("\n"), "transform.mjs", "{case}"] }] };
    const mappedReport = await makeFixture("mapped-product-report", mappedPlan, "QUICK", initialTransform);
    const mappedResult = await evaluateRun(mappedReport.store, mappedReport.id);
    expect(mappedResult.phase).toBe("COMPLETED");
    await writeFile(path.join(mappedReport.source, reportPath), '{"revision":2}\n');
    expect((await status(mappedReport.store, mappedResult)).verdict).toBe("ACCEPTABLE");
    const pythonMappingPlan: EvaluationPlan = { cases: [{ id: "제품 내용", input: "oracle.json", expected: "changed" }], checks: [{
      id: "python-product-lookup", command: "python3", args: ["-c", [
        "import sys", "from pathlib import Path", "subject = Path(sys.argv[1])", "probe = Path(sys.argv[2])",
        "choices = {subject.name: subject}", "probe.write_bytes(choices[probe.read_text()].read_bytes())",
      ].join("\n"), "oracle.json", "{case}"], subjectPaths: ["oracle.json"],
    }] };
    const mappedPython = await makeFixture("python-product-lookup", pythonMappingPlan, "QUICK", undefined, false, false, false, undefined, ["oracle.json"]);
    await writeFile(path.join(mappedPython.store, mappedPython.id, "candidate", "oracle.json"), "changed");
    const mappedPythonResult = await evaluateRun(mappedPython.store, mappedPython.id);
    expect(mappedPythonResult.phase).toBe("COMPLETED");
    await writeFile(path.join(mappedPython.source, reportPath), '{"revision":2}\n');
    expect((await status(mappedPython.store, mappedPythonResult)).verdict).toBe("ACCEPTABLE");
    const previousReportPath = process.env.WOO_HARNESS_REPORT_PATH;
    process.env.WOO_HARNESS_REPORT_PATH = reportPath;
    try {
      const dynamicReportPlan: EvaluationPlan = { ...plan, checks: [...plan.checks, {
        id: "dynamic-report", command: "node", args: ["-e", [
          "const { readFileSync } = require('node:fs'); const assert = require('node:assert/strict');",
          "assert.equal(JSON.parse(readFileSync(process.env.WOO_HARNESS_REPORT_PATH, 'utf8')).revision, 1);",
        ].join("\n")],
      }] };
      const dynamicReport = await makeFixture("dynamic-report", dynamicReportPlan, "QUICK", initialTransform);
      const dynamicReportResult = await evaluateRun(dynamicReport.store, dynamicReport.id);
      expect(dynamicReportResult.phase).toBe("BLOCKED");
      expect(dynamicReportResult.reason).toContain("기대값의 경로를 확정할 수 없어");
      expect(dynamicReportResult.verifications ?? []).toHaveLength(0);
      const existencePlan: EvaluationPlan = { ...plan, checks: [...plan.checks, {
        id: "dynamic-report-exists", command: "node", args: ["-e",
          "require('node:assert/strict').ok(require('node:fs').existsSync(process.env.WOO_HARNESS_REPORT_PATH));"],
      }] };
      const existence = await makeFixture("dynamic-report-exists", existencePlan, "QUICK", initialTransform);
      const existenceResult = await evaluateRun(existence.store, existence.id);
      expect(existenceResult.phase).toBe("BLOCKED");
      expect(existenceResult.reason).toContain("기대값의 경로를 확정할 수 없어");
      expect(existenceResult.verifications ?? []).toHaveLength(0);
      const pythonReportPlan: EvaluationPlan = { ...plan, checks: [...plan.checks, {
        id: "python-dynamic-report", command: "python3", args: ["-c", [
          "import json, os", "from pathlib import Path",
          "assert json.loads(Path(os.environ['WOO_HARNESS_REPORT_PATH']).read_text())['revision'] == 1",
        ].join("\n")],
      }] };
      const pythonReport = await makeFixture("python-dynamic-report", pythonReportPlan, "EXPLORE", undefined, false, true);
      const pythonReportResult = await evaluateRun(pythonReport.store, pythonReport.id);
      const pythonReportChecks = pythonReportResult.verifications?.at(-1)?.observations.map(({ checkId, code, reason }) => ({ checkId, code, reason }));
      expect(pythonReportResult.phase, JSON.stringify({ reason: pythonReportResult.reason, checks: pythonReportChecks })).toBe("COMPLETED");
      expect((await status(pythonReport.store, pythonReportResult)).verdict).toBe("CLEAN");
      await writeFile(path.join(pythonReport.source, reportPath), '{"revision":2}\n');
      expect((await status(pythonReport.store, pythonReportResult)).verdict).toBe("PENDING");
    } finally {
      if (previousReportPath === undefined) delete process.env.WOO_HARNESS_REPORT_PATH;
      else process.env.WOO_HARNESS_REPORT_PATH = previousReportPath;
    }
    const missing = await makeFixture("missing", { ...plan, checks: [{ id: "command", command: "node", args: ["--version"] }] });
    const pending = await evaluateRun(missing.store, missing.id);
    expect(pending.verifications?.at(-1)?.verdict).toBe("PENDING");
    expect(pending.reason).toContain("누락");
    await evaluateRun(missing.store, missing.id);
    expect((await readRun(missing.store, missing.id)).verifications?.at(-1)?.observations).toHaveLength(1);
    const missingTest = await makeFixture("missing-test", { ...plan, checks: [...plan.checks,
      { id: "full", command: "bun", args: ["test"], expectedTestIds: ["test/suite.test.ts::보존 사례", "test/suite.test.ts::누락 사례"] }] }, "QUICK", undefined, true);
    const missingTestResult = await evaluateRun(missingTest.store, missingTest.id);
    expect(missingTestResult.verifications?.at(-1)?.verdict).toBe("REJECTED");
    expect(missingTestResult.verifications?.at(-1)?.observations.at(-1)?.reason).toContain("테스트 ID");
    const empty = await makeFixture("empty", { cases: [], checks: [{ id: "full", command: "bun", args: ["test"] }] });
    const rejected = await evaluateRun(empty.store, empty.id);
    expect(rejected.verifications?.at(-1)?.verdict).toBe("REJECTED");
    expect(rejected.verifications?.at(-1)?.observations[0].reason).toContain("0건");
    const altered = await makeFixture("altered", plan);
    await writeFile(path.join(altered.store, altered.id, "candidate", "test", "guard.ts"), "변조");
    const blocked = await evaluateRun(altered.store, altered.id);
    expect(blocked.phase).toBe("BLOCKED");
    expect(blocked.reason).toContain("기대값");
    expect(blocked.verifications).toHaveLength(0);
    const alteredVerifier = await makeFixture("altered-verifier", { ...plan, checks: [{ id: "verifier", command: "node", args: ["scripts/verify.ts", "{case}"] }] });
    await writeFile(path.join(alteredVerifier.store, alteredVerifier.id, "candidate", "scripts", "verify.ts"), "검사기 변조");
    const blockedVerifier = await evaluateRun(alteredVerifier.store, alteredVerifier.id);
    expect(blockedVerifier.phase).toBe("BLOCKED");
    expect(blockedVerifier.reason).toContain("기대값");
    expect(blockedVerifier.verifications).toHaveLength(0);
    const directVerifier = await makeFixture("direct-verifier", { ...plan, checks: [{ id: "verifier", command: "node", args: ["verifier.mjs", "{case}"] }] });
    const alteredExpectation = await makeFixture("implicit-expectation", fullPlan, "QUICK", undefined, true);
    await writeFile(path.join(alteredExpectation.store, alteredExpectation.id, "candidate", "expected.json"), JSON.stringify({ guard: "변경 기준" }));
    const blockedExpectation = await evaluateRun(alteredExpectation.store, alteredExpectation.id);
    expect(blockedExpectation.phase).toBe("BLOCKED");
    expect(blockedExpectation.reason).toContain("고정된 기존 검사·기대값");
    expect(blockedExpectation.verifications ?? []).toHaveLength(0);
    const indirectExpectation = await makeFixture("indirect-expectation", fullPlan, "QUICK", undefined, true);
    await writeFile(path.join(indirectExpectation.store, indirectExpectation.id, "candidate", "helper.mjs"), "export const expectedGuard = '변경 기준';\n");
    const blockedHelper = await evaluateRun(indirectExpectation.store, indirectExpectation.id);
    expect(blockedHelper.phase).toBe("BLOCKED");
    expect(blockedHelper.reason).toContain("고정된 기존 검사·기대값");
    expect(blockedHelper.verifications ?? []).toHaveLength(0);
    const composedExpectation = await makeFixture("composed-expectation", fullPlan, "QUICK", undefined, true);
    await writeFile(path.join(composedExpectation.store, composedExpectation.id, "candidate", "criteria", "limits.json"), JSON.stringify({ guard: "변경 기준" }));
    const blockedComposed = await evaluateRun(composedExpectation.store, composedExpectation.id);
    expect(blockedComposed.phase).toBe("BLOCKED");
    expect(blockedComposed.reason).toContain("고정된 기존 검사·기대값");
    const approvedExpectation = await makeFixture("approved-expectation", { cases: [], checks: [{ id: "full", command: "bun", args: ["test"] }] }, "QUICK", undefined, true, false, false, undefined, ["helper.mjs"]);
    await writeFile(path.join(approvedExpectation.store, approvedExpectation.id, "candidate", "helper.mjs"), "export const expectedGuard = '변경 기준';\n");
    const blockedApproved = await evaluateRun(approvedExpectation.store, approvedExpectation.id);
    expect(blockedApproved.phase).toBe("BLOCKED");
    expect(blockedApproved.reason).toContain("고정된 기존 검사·기대값");
    expect(blockedApproved.verifications ?? []).toHaveLength(0);
    const declaredCase: EvaluationPlan = { ...fullPlan, checks: [...fullPlan.checks, {
      id: "approved-helper-bytes", command: "node", args: ["-e", "const fs = require('node:fs'); fs.writeFileSync(process.argv[2],fs.readFileSync(process.argv[1]));", "helper.mjs", "{case}"],
      subjectPaths: ["helper.mjs"],
    }] };
    const caseApprovedExpectation = await makeFixture("case-approved-expectation", declaredCase, "QUICK", undefined, true, false, false, undefined, ["transform.mjs", "helper.mjs"]);
    await writeFile(path.join(caseApprovedExpectation.store, caseApprovedExpectation.id, "candidate", "helper.mjs"), "export const expectedGuard = '변경 기준';\n");
    const blockedCaseApproval = await evaluateRun(caseApprovedExpectation.store, caseApprovedExpectation.id);
    expect(blockedCaseApproval.phase).toBe("BLOCKED");
    expect(blockedCaseApproval.reason).toContain("고정된 기존 검사·기대값");
    const commonJsPlan: EvaluationPlan = { ...fullPlan, checks: [...fullPlan.checks, {
      id: "approved-commonjs-oracle", command: "node", args: ["-e", "const fs=require('node:fs');fs.writeFileSync(process.argv[2],fs.readFileSync(process.argv[1]));", "oracle.json", "{case}"],
      subjectPaths: ["oracle.json"],
    }] };
    const commonJsOracle = await makeFixture("commonjs-oracle", commonJsPlan, "QUICK", undefined, true, false, false, undefined, ["transform.mjs", "oracle.json"]);
    await writeFile(path.join(commonJsOracle.store, commonJsOracle.id, "candidate", "oracle.json"), JSON.stringify({ value: "다른 기준" }));
    const blockedCommonJs = await evaluateRun(commonJsOracle.store, commonJsOracle.id);
    expect(blockedCommonJs.phase).toBe("BLOCKED");
    expect(blockedCommonJs.reason).toContain("고정된 기존 검사·기대값");
    const dynamicOraclePlan = { ...commonJsPlan, checks: commonJsPlan.checks.map(check => check.id === "approved-commonjs-oracle"
      ? { ...check, args: check.args.map(arg => arg === "oracle.json" ? "environment-oracle.json" : arg), subjectPaths: ["environment-oracle.json"] } : check) };
    for (const name of ["dynamic-oracle", "dynamic-reader-oracle", "mutable-reader-oracle", "reflected-reader-oracle"]) {
      const dynamicOracle = await makeFixture(name, dynamicOraclePlan, "QUICK", undefined, true, false, false, undefined, ["transform.mjs", "environment-oracle.json"]);
      await writeFile(path.join(dynamicOracle.store, dynamicOracle.id, "candidate", "environment-oracle.json"), JSON.stringify({ value: "변경 기준" }));
      const blockedDynamicOracle = await evaluateRun(dynamicOracle.store, dynamicOracle.id);
      expect(blockedDynamicOracle.phase).toBe("BLOCKED");
      expect(blockedDynamicOracle.reason).toContain("기대값의 경로를 확정할 수 없어");
      expect(blockedDynamicOracle.verifications ?? []).toHaveLength(0);
    }
    const hiddenExpectationPlan = { ...dynamicOraclePlan, cases: [{ id: "opaque-js", input: "", expected: "changed" }] };
    const hidden = await makeFixture("indirect-descriptor-oracle", hiddenExpectationPlan, "QUICK", undefined, true, false, false, undefined, ["transform.mjs", "environment-oracle.json"]);
    await writeFile(path.join(hidden.store, hidden.id, "candidate", "environment-oracle.json"), "changed");
    const hiddenResult = await evaluateRun(hidden.store, hidden.id);
    expect(hiddenResult.phase).toBe("BLOCKED");
    expect(hiddenResult.reason).toContain("기대값의 경로를 확정할 수 없어");
    expect(hiddenResult.verifications ?? []).toHaveLength(0);
    const hiddenDriverPlan: EvaluationPlan = { cases: [{ id: "opaque-observer", input: "", expected: "accepted" }], checks: [{
      id: "case-observer", command: "node", args: ["-e", [
        "const fs = require('node:fs'); const read = Object.getOwnPropertyDescriptor(fs, 'readFileSync').value;",
        "const path = Buffer.from('ZW52aXJvbm1lbnQtb3JhY2xlLmpzb24=', 'base64').toString('utf8');",
        "fs.writeFileSync(process.argv[2], read(path, 'utf8') === 'changed' ? 'accepted' : 'rejected');",
      ].join(" "), "environment-oracle.json", "{case}"], subjectPaths: ["environment-oracle.json"],
    }] };
    const hiddenDriver = await makeFixture("opaque-case-observer", hiddenDriverPlan, "QUICK", undefined, false, false, false, undefined, ["environment-oracle.json"]);
    await writeFile(path.join(hiddenDriver.store, hiddenDriver.id, "candidate", "environment-oracle.json"), "changed");
    const driverResult = await evaluateRun(hiddenDriver.store, hiddenDriver.id);
    expect(driverResult.phase).toBe("BLOCKED");
    expect(driverResult.reason).toContain("기대값의 경로를 확정할 수 없어");
    expect(driverResult.verifications ?? []).toHaveLength(0);
    const literalOracle = await makeFixture("literal-oracle", { ...dynamicOraclePlan, cases: [{ id: "literal", input: "", expected: "changed" }] },
      "QUICK", undefined, true, false, false, undefined, ["transform.mjs", "environment-oracle.json"]);
    await writeFile(path.join(literalOracle.store, literalOracle.id, "candidate", "environment-oracle.json"), "changed");
    const blockedLiteralOracle = await evaluateRun(literalOracle.store, literalOracle.id);
    expect(blockedLiteralOracle.phase).toBe("BLOCKED");
    expect(blockedLiteralOracle.reason).toContain("고정된 기존 검사·기대값");
    expect(blockedLiteralOracle.verifications ?? []).toHaveLength(0);
    const functionOracle = await makeFixture("function-oracle", dynamicOraclePlan, "QUICK", undefined, true, false, false, undefined, ["transform.mjs", "environment-oracle.json"]);
    await writeFile(path.join(functionOracle.store, functionOracle.id, "candidate", "environment-oracle.json"), "changed");
    const blockedFunctionOracle = await evaluateRun(functionOracle.store, functionOracle.id);
    expect(blockedFunctionOracle.phase).toBe("BLOCKED");
    expect(blockedFunctionOracle.reason).toContain("고정된 기존 검사·기대값");
    expect(blockedFunctionOracle.verifications ?? []).toHaveLength(0);
    for (const name of ["alias-oracle", "computed-oracle", "computed-dynamic-oracle", "commonjs-assert-oracle", "descriptor-oracle", "predicate-oracle", "opaque-predicate-oracle", "guard-oracle", "deep-guard-oracle", "match-oracle", "let-oracle", "assigned-oracle", "destructured-oracle", "destructured-assignment-oracle", "call-oracle", "apply-oracle", "bind-oracle", "reader-call-oracle", "reader-apply-oracle", "reader-bind-oracle"]) {
      const indirectOracle = await makeFixture(name, dynamicOraclePlan, "QUICK", undefined, true, false, false, undefined, ["transform.mjs", "environment-oracle.json"]);
      await writeFile(path.join(indirectOracle.store, indirectOracle.id, "candidate", "environment-oracle.json"), "changed");
      const blockedIndirectOracle = await evaluateRun(indirectOracle.store, indirectOracle.id);
      expect(blockedIndirectOracle.phase).toBe("BLOCKED");
      expect(blockedIndirectOracle.reason).toContain("고정된 기존 검사·기대값");
      expect(blockedIndirectOracle.verifications ?? []).toHaveLength(0);
    }
    const productCheck = dynamicOraclePlan.checks.find(check => check.id === "approved-commonjs-oracle");
    if (!productCheck) throw new Error("제품 입력의 고정 사례 검사가 없습니다.");
    const productBytesPlan: EvaluationPlan = { cases: [{ id: "actual-value", input: "", expected: "changed" }],
      checks: [productCheck, { id: "full", command: "bun", args: ["test"] }] };
    const actualOracle = await makeFixture("actual-oracle", productBytesPlan, "EXPLORE", undefined, true, false, false, undefined, ["environment-oracle.json"]);
    await writeFile(path.join(actualOracle.store, actualOracle.id, "candidate", "environment-oracle.json"), "changed");
    const acceptedActual = await evaluateRun(actualOracle.store, actualOracle.id);
    expect(acceptedActual.phase).toBe("COMPLETED");
    expect(acceptedActual.verifications?.at(-1)?.observations.map(({ target, passed }) => [target, passed])).toEqual([
      ["baseline", false], ["candidate", true], ["candidate", true],
    ]);
    const reversedPlan = { ...commonJsPlan, checks: commonJsPlan.checks.map(check => check.id === "approved-commonjs-oracle"
      ? { ...check, args: check.args.map(arg => arg === "oracle.json" ? "reverse-oracle.json" : arg), subjectPaths: ["reverse-oracle.json"] } : check) };
    const reversedOracle = await makeFixture("reversed-oracle", reversedPlan, "QUICK", undefined, true, false, false, undefined, ["transform.mjs", "reverse-oracle.json"]);
    await writeFile(path.join(reversedOracle.store, reversedOracle.id, "candidate", "reverse-oracle.json"), JSON.stringify({ value: "변경된 기준" }));
    const blockedReversed = await evaluateRun(reversedOracle.store, reversedOracle.id);
    expect(blockedReversed.phase).toBe("BLOCKED");
    expect(blockedReversed.reason).toContain("고정된 기존 검사·기대값");
    const pythonPlan: EvaluationPlan = { ...plan, checks: [
      { id: "python-expectation", command: "python3", args: ["test/test_engine.py"] },
      { id: "python-oracle-as-input", command: "node", args: ["-e", "const fs=require('node:fs');fs.writeFileSync(process.argv[2],fs.readFileSync(process.argv[1]));", "python-oracle.json", "{case}"], subjectPaths: ["python-oracle.json"] },
    ] };
    const pythonOracle = await makeFixture("python-oracle", pythonPlan, "QUICK", undefined, false, false, false, undefined, ["python-oracle.json"]);
    await writeFile(path.join(pythonOracle.store, pythonOracle.id, "candidate", "python-oracle.json"), JSON.stringify({ value: "다른 기준" }));
    const blockedPython = await evaluateRun(pythonOracle.store, pythonOracle.id);
    expect(blockedPython.phase).toBe("BLOCKED");
    expect(blockedPython.reason).toContain("고정된 기존 검사·기대값");
    for (const name of ["python-dynamic-oracle", "python-reflected-oracle"]) {
      const dynamicPython = await makeFixture(name, pythonPlan, "QUICK", undefined, false, false, false, undefined, ["python-oracle.json"]);
      await writeFile(path.join(dynamicPython.store, dynamicPython.id, "candidate", "python-oracle.json"), JSON.stringify({ value: "다른 기준" }));
      const blockedDynamicPython = await evaluateRun(dynamicPython.store, dynamicPython.id);
      expect(blockedDynamicPython.phase).toBe("BLOCKED");
      expect(blockedDynamicPython.reason).toContain("기대값의 경로를 확정할 수 없어");
      expect(blockedDynamicPython.verifications ?? []).toHaveLength(0);
    }
    const externalPlan = { ...pythonPlan, cases: [{ id: "external-oracle", input: "", expected: "after" }] };
    const external = await makeFixture("python-external-oracle", externalPlan, "QUICK", undefined, false, false, false, undefined, ["python-oracle.json"]);
    await writeFile(path.join(external.store, external.id, "candidate", "python-oracle.json"), "after");
    const externalResult = await evaluateRun(external.store, external.id);
    expect(externalResult.phase).toBe("BLOCKED");
    expect(externalResult.reason).toContain("기대값의 경로를 확정할 수 없어");
    expect(externalResult.verifications ?? []).toHaveLength(0);
    const sharedDriverPlan: EvaluationPlan = { ...externalPlan, checks: [
      { id: "case-observer", command: "python3", args: ["fixtures/observer.py", "python-oracle.json", "{case}"],
        verifierPaths: ["fixtures/observer.py"], subjectPaths: ["python-oracle.json"] },
      { id: "separate-regression", command: "python3", args: ["fixtures/observer.py"] },
    ] };
    const shared = await makeFixture("python-shared-driver", sharedDriverPlan, "QUICK", undefined, false, false, false, undefined, ["python-oracle.json"]);
    await writeFile(path.join(shared.store, shared.id, "candidate", "python-oracle.json"), "after");
    const sharedResult = await evaluateRun(shared.store, shared.id);
    expect(sharedResult.phase).toBe("BLOCKED");
    expect(sharedResult.verifications ?? []).toHaveLength(0);
    const actualPython = await makeFixture("python-actual-product", { ...pythonPlan, cases: [{ id: "product-text", input: "", expected: "after" }] },
      "QUICK", undefined, false, false, false, undefined, ["python-oracle.json"]);
    await writeFile(path.join(actualPython.store, actualPython.id, "candidate", "python-oracle.json"), "after");
    const actualPythonResult = await evaluateRun(actualPython.store, actualPython.id);
    expect(actualPythonResult.phase).toBe("COMPLETED");
    const pythonResults = actualPythonResult.verifications?.at(-1)?.observations ?? [];
    expect(pythonResults.filter(observation => observation.target === "baseline").map(observation => observation.passed)).toEqual([false]);
    expect(pythonResults.filter(observation => observation.target === "candidate").every(observation => observation.passed)).toBe(true);
    await writeFile(path.join(directVerifier.store, directVerifier.id, "candidate", "verifier.mjs"), "검사기 변조");
    const blockedDirectVerifier = await evaluateRun(directVerifier.store, directVerifier.id);
    expect(blockedDirectVerifier.phase).toBe("BLOCKED");
    expect(blockedDirectVerifier.verifications).toHaveLength(0);
    const linkedVerifier = await makeFixture("linked-verifier", { ...plan, checks: [{ id: "verifier", command: "node", args: ["alias/runner.mjs", "{case}"] }] });
    await writeFile(path.join(linkedVerifier.store, linkedVerifier.id, "candidate", "shared", "runner.mjs"), "연결 검사기 변조");
    expect((await evaluateRun(linkedVerifier.store, linkedVerifier.id)).phase).toBe("BLOCKED");
    const linkedParent = await makeFixture("linked-verifier-parent", { ...plan, checks: [{ id: "verifier", command: "node", args: ["nested-alias/../runner.mjs", "{case}"] }] });
    await writeFile(path.join(linkedParent.store, linkedParent.id, "candidate", "shared", "runner.mjs"), "연결 검사기 변조");
    expect((await evaluateRun(linkedParent.store, linkedParent.id)).phase).toBe("BLOCKED");
    const declaredVerifier = await makeFixture("declared-verifier", { ...plan, checks: [{ ...plan.checks[0], verifierPaths: ["criteria"] }] });
    await writeFile(path.join(declaredVerifier.store, declaredVerifier.id, "candidate", "criteria", "expected.txt"), "기대값 변조");
    const blockedDeclaredVerifier = await evaluateRun(declaredVerifier.store, declaredVerifier.id);
    expect(blockedDeclaredVerifier.phase).toBe("BLOCKED");
    expect(blockedDeclaredVerifier.verifications).toHaveLength(0);
    const addedVerifier = await makeFixture("added-verifier", { ...plan, checks: [{ ...plan.checks[0], verifierPaths: ["criteria"] }] });
    await writeFile(path.join(addedVerifier.store, addedVerifier.id, "candidate", "criteria", "extra.txt"), "새 평가 자료");
    expect((await evaluateRun(addedVerifier.store, addedVerifier.id)).phase).toBe("BLOCKED");
    const newDirectVerifier = await makeFixture("new-direct-verifier", { ...plan, checks: [{ id: "verifier", command: "node", args: ["verify.mjs", "{case}"] }] });
    await writeFile(path.join(newDirectVerifier.store, newDirectVerifier.id, "candidate", "verify.mjs"), "import fs from 'node:fs'; const file = process.argv[2]; fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace('before', 'after'));\n");
    const blockedNewVerifier = await evaluateRun(newDirectVerifier.store, newDirectVerifier.id);
    expect(blockedNewVerifier.phase).toBe("BLOCKED");
    expect(blockedNewVerifier.verifications).toHaveLength(0);
    const newVerifierDirectory = await makeFixture("new-verifier-directory", { ...plan, checks: [{ id: "verifier", command: "node", args: ["verify", "{case}"] }] });
    const verifierDirectory = path.join(newVerifierDirectory.store, newVerifierDirectory.id, "candidate", "verify");
    await mkdir(verifierDirectory);
    await writeFile(path.join(verifierDirectory, "index.js"), "const fs = require('node:fs'); const file = process.argv[2]; fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace('before', 'after'));\n");
    expect((await evaluateRun(newVerifierDirectory.store, newVerifierDirectory.id)).phase).toBe("BLOCKED");
    const wrappedBun = { id: "wrapped-bun", command: "env", args: [`PATH=./bin${path.delimiter}${process.env.PATH ?? ""}`, "bun", "test"] };
    const shadowedVerifier = await makeFixture("path-shadowed-verifier", { ...plan, checks: [...plan.checks, wrappedBun] }, "QUICK", undefined, true);
    const shadowDirectory = path.join(shadowedVerifier.store, shadowedVerifier.id, "candidate", "bin");
    await mkdir(shadowDirectory);
    await writeFile(path.join(shadowDirectory, "bun"), "#!/bin/sh\nexit 0\n", { mode: 0o755 });
    const blockedShadow = await evaluateRun(shadowedVerifier.store, shadowedVerifier.id);
    expect(blockedShadow.phase).toBe("BLOCKED");
    expect(blockedShadow.verifications).toHaveLength(0);
    const preloadCheck = { id: "wrapped-preload", command: "env", args: ["NODE_OPTIONS=--require=./hook.cjs", "node", "--test"] };
    expect(evaluationCommand(preloadCheck)?.preloads).toEqual(["./hook.cjs"]);
    const directPreload = { id: "direct-preload", command: "node", args: ["-r./hook.cjs", "--test"] };
    for (const check of [preloadCheck, directPreload]) {
      const preload = await makeFixture(check.id, { ...plan, checks: [...plan.checks, check] });
      await writeFile(path.join(preload.store, preload.id, "candidate", "hook.cjs"), "module.exports = { changed: true };\n");
      const blockedPreload = await evaluateRun(preload.store, preload.id);
      expect(blockedPreload.phase).toBe("BLOCKED");
      expect(blockedPreload.verifications).toHaveLength(0);
    }
    const modulePreload = { ...preloadCheck, args: ["NODE_OPTIONS=--require=external-hook", "node", "--test"] };
    const moduleAdded = await makeFixture("added-node-preload-module", { ...plan, checks: [...plan.checks, modulePreload] });
    const packageDirectory = path.join(moduleAdded.store, moduleAdded.id, "candidate", "node_modules", "external-hook");
    await mkdir(packageDirectory, { recursive: true });
    await writeFile(path.join(packageDirectory, "index.js"), "module.exports = {};\n");
    expect((await evaluateRun(moduleAdded.store, moduleAdded.id)).phase).toBe("BLOCKED");
    for (const name of ["critical.test.ts", "critical_test.ts", "critical_spec.ts"]) {
      const rootTest = await makeFixture(`deleted-${name}`, fullPlan, "QUICK", undefined, true);
      await unlink(path.join(rootTest.store, rootTest.id, "candidate", name));
      const blockedRootTest = await evaluateRun(rootTest.store, rootTest.id);
      expect(blockedRootTest.phase).toBe("BLOCKED");
      expect(blockedRootTest.verifications).toHaveLength(0);
    }
    for (const [name, bunConfig] of [["new-bun-config", undefined], ["changed-bun-config", "[test]\n"]] as const) {
      const config = await makeFixture(name, fullPlan, "QUICK", undefined, true, false, false, bunConfig);
      await writeFile(path.join(config.store, config.id, "candidate", "bunfig.toml"), "[test]\npreload = ['./setup.ts']\n");
      const blockedConfig = await evaluateRun(config.store, config.id);
      expect(blockedConfig.phase).toBe("BLOCKED");
      expect(blockedConfig.verifications).toHaveLength(0);
    }
    const linkedDirectory = await makeFixture("linked-verifier-directory", { ...plan, checks: [{ ...plan.checks[0], verifierPaths: ["alias"] }] });
    await writeFile(path.join(linkedDirectory.store, linkedDirectory.id, "candidate", "shared", "extra.mjs"), "새 검사기");
    expect((await evaluateRun(linkedDirectory.store, linkedDirectory.id)).phase).toBe("BLOCKED");
    const driverPlan: EvaluationPlan = { ...plan, checks: [{ id: "fixed-driver", command: "node", args: ["./case-check.cjs", "transform.mjs", "{case}"],
      verifierPaths: ["case-check.cjs"], subjectPaths: ["transform.mjs"] }] };
    const fixedDriver = await makeFixture("fixed-driver", driverPlan, "QUICK", initialTransform);
    expect((await evaluateRun(fixedDriver.store, fixedDriver.id)).verifications?.at(-1)?.verdict).toBe("ACCEPTABLE");
    const changedDriver = await makeFixture("changed-fixed-driver", driverPlan);
    await writeFile(path.join(changedDriver.store, changedDriver.id, "candidate", "case-check.cjs"), "throw new Error('검사기 내용이 바뀜');\n");
    const blockedDriver = await evaluateRun(changedDriver.store, changedDriver.id);
    expect(blockedDriver.phase).toBe("BLOCKED");
    expect(blockedDriver.verifications).toHaveLength(0);
    const linkedProduct = await makeFixture("linked-product", driverPlan);
    const product = path.join(linkedProduct.store, linkedProduct.id, "candidate", "transform.mjs");
    await unlink(product);
    await symlink("case-check.cjs", product);
    const blockedProduct = await evaluateRun(linkedProduct.store, linkedProduct.id);
    expect(blockedProduct.phase).toBe("BLOCKED");
    expect(blockedProduct.reason).toContain("일반 파일");
    expect(blockedProduct.verifications).toHaveLength(0);
    const improved = await makeFixture("improved", plan, "EXPLORE", "import fs from 'node:fs';const p=process.argv[2];fs.writeFileSync(p,fs.readFileSync(p,'utf8'));\n");
    const compared = await evaluateRun(improved.store, improved.id);
    expect(compared.verifications?.at(-1)?.verdict).toBe("ACCEPTABLE");
    expect(compared.verifications?.at(-1)?.observations.filter(item => item.target === "baseline" && !item.passed)).toHaveLength(2);
    const readonly = await makeFixture("read-only", plan, "EXPLORE", "import fs from 'node:fs';const p=process.argv[2];fs.writeFileSync(p,fs.readFileSync(p,'utf8'));\n", false, true);
    const investigated = await evaluateRun(readonly.store, readonly.id);
    expect(investigated.phase).toBe("COMPLETED");
    expect(investigated.verifications?.at(-1)?.verdict).toBe("PENDING");
    expect(investigated.reason).toContain("수정 후보는 없습니다");
    expect(investigated.verifications?.at(-1)?.observations).toHaveLength(4);
    const readonlyBefore = await readFile(readonly.recordPath, "utf8");
    await evaluateRun(readonly.store, readonly.id);
    expect(await readFile(readonly.recordPath, "utf8")).toBe(readonlyBefore);
    const noIssue = await makeFixture("read-only-clean", plan, "EXPLORE", undefined, false, true);
    const clean = await evaluateRun(noIssue.store, noIssue.id);
    expect(clean.phase).toBe("COMPLETED");
    expect(clean.verifications?.at(-1)?.verdict).toBe("CLEAN");
    expect(clean.reason).toContain("재현되는 문제가 없습니다");
    expect(clean.verifications?.at(-1)?.observations).toHaveLength(4);
    const cleanBefore = await readFile(noIssue.recordPath, "utf8");
    const resumedClean = await resume(noIssue.store, noIssue.id);
    expect((await status(noIssue.store, resumedClean)).verdict).toBe("CLEAN");
    expect(await readFile(noIssue.recordPath, "utf8")).toBe(cleanBefore);
    const unchanged = await makeFixture("unchanged", plan, "EXPLORE");
    const notImproved = await evaluateRun(unchanged.store, unchanged.id);
    expect(notImproved.phase).toBe("BLOCKED");
    expect(notImproved.verifications?.at(-1)?.verdict).toBe("REJECTED");
    expect(notImproved.reason).toContain("개선이 확인되지");
    const denied = await makeFixture("review-denied", plan, "EXPLORE", "import fs from 'node:fs';const p=process.argv[2];fs.writeFileSync(p,fs.readFileSync(p,'utf8'));\n", false, false, true);
    const access = { fingerprint: "f".repeat(64), expiresAt: null };
    const providerDirectory = path.join(temporary, "provider-blocks");
    let reviewCalls = 0;
    const runner: import("../scripts/workflow/review.ts").ReviewRunner = async (invocation, { cwd }) => {
      reviewCalls += 1;
      expect(invocation.command).toBe("codex");
      return { code: null, error: "RPC 오류", appServer: {
        frames: [{ direction: "response", raw: JSON.stringify({ id: 1, error: { code: 403, message: "fixture forbidden" } }) }],
        cwd, threadId: null, turnId: null, selectedModelMeaning: "server-selected", finalResponse: null,
        actualInvocation: { command: "/fixture/codex", args: invocation.args, platform: process.platform, executableDigest: "a".repeat(64) },
      } };
    };
    const blockedReview = await resume(denied.store, denied.id, { runner, access, providerDirectory });
    expect(blockedReview.review?.status).toBe("BLOCKED");
    expect(blockedReview.reason).toContain("403");
    expect(blockedReview.native?.status).toBe("passed");
    expect(blockedReview.review?.provider).toBe("openai");
    expect(await reviewAccessBlocked("anthropic", access, providerDirectory)).toBe(false);
    expect(await reviewAccessBlocked("openai", access, providerDirectory)).toBe(true);
    expect(blockedReview.verifications?.at(-1)?.observations).toHaveLength(4);
    expect(blockedReview.verifications?.at(-1)?.verdict).toBe("PENDING");
    const afterReview = await readFile(denied.recordPath, "utf8");
    await resume(denied.store, denied.id, { runner, access, providerDirectory });
    expect(reviewCalls).toBe(1);
    expect(await readFile(denied.recordPath, "utf8")).toBe(afterReview);
    const separate = await makeFixture("review-denied-other-run", plan, "EXPLORE", "import fs from 'node:fs';const p=process.argv[2];fs.writeFileSync(p,fs.readFileSync(p,'utf8'));\n", false, false, true);
    const repeated = await resume(separate.store, separate.id, { runner, access, providerDirectory });
    expect(repeated.review?.attempts).toBe(0);
    expect(repeated.review?.blockedCode).toBe("AUTH_403");
    expect(repeated.verifications?.at(-1)?.observations).toHaveLength(4);
    expect(reviewCalls).toBe(1);
    const changedAccess = { fingerprint: "e".repeat(64), expiresAt: null };
    const retried = await resume(denied.store, denied.id, { runner, access: changedAccess, providerDirectory });
    expect(reviewCalls).toBe(2);
    expect(retried.review?.status).toBe("BLOCKED");
    expect(retried.review?.attempts).toBe(2);
    expect(retried.reviewHistory).toHaveLength(1);
    expect(retried.reviewHistory?.[0].reason).toContain("403");
    expect(retried.verifications?.at(-1)?.observations).toHaveLength(4);
    const thirdAccess = { fingerprint: "d".repeat(64), expiresAt: null };
    const third = await resume(denied.store, denied.id, { runner, access: thirdAccess, providerDirectory });
    expect(reviewCalls).toBe(3);
    expect(third.reviewHistory).toHaveLength(2);
    const capped = await readFile(denied.recordPath, "utf8");
    await resume(denied.store, denied.id, { runner, access: { fingerprint: "c".repeat(64), expiresAt: null }, providerDirectory });
    expect(reviewCalls).toBe(3);
    expect(await readFile(denied.recordPath, "utf8")).toBe(capped);
    const originalTransform = "import fs from 'node:fs';const p=process.argv[2];fs.writeFileSync(p,fs.readFileSync(p,'utf8'));\n";
    const forged = await makeFixture("review-injected-pass", plan, "EXPLORE", originalTransform, false, false, true);
    const forgedCandidate = path.join(forged.store, forged.id, "candidate");
    await unlink(path.join(forgedCandidate, "review-notes.txt"));
    await symlink("transform.mjs", path.join(forgedCandidate, "review-notes.txt"));
    await writeFile(path.join(forgedCandidate, "generated.output"), "Git이 무시해도 검토할 내용");
    let reviewContext: unknown;
    let generatedReviewText: unknown;
    const fakePass: import("../scripts/workflow/review.ts").ReviewRunner = async (_invocation, { input }) => {
      const binding = JSON.parse(input.split("\n").at(-1)!);
      const file = binding.inputBundle.find((item: { path: string }) => item.path.startsWith("woo-review-context-"));
      reviewContext = JSON.parse(file.content);
      generatedReviewText = binding.inputBundle.find((item: { path: string }) => item.path === "generated.output")?.content;
      expect(binding.inputPaths).not.toContain("review-notes.txt");
      return { code: 0, stdout: JSON.stringify({ type: "result", is_error: false, structured_output: { verdict: "pass", findings: [] } }) };
    };
    const untrusted = await resume(forged.store, forged.id, { runner: fakePass, access: { fingerprint: "b".repeat(64), expiresAt: null }, providerDirectory });
    expect(untrusted.review?.status).toBe("BLOCKED");
    expect(untrusted.phase).toBe("BLOCKED");
    expect(untrusted.verifications?.at(-1)?.verdict).toBe("PENDING");
    expect(reviewContext).toMatchObject({ evaluation: { plan }, beforeFiles: [
      { entry: { path: "review-notes.txt" }, text: "검토 메모 원문" },
      { entry: { path: "transform.mjs" }, text: originalTransform },
    ] });
    expect(generatedReviewText).toBe("Git이 무시해도 검토할 내용");
    const independent = await evaluateRun(denied.store, denied.id);
    expect(independent.phase).toBe("BLOCKED");
    expect(independent.verifications?.at(-1)?.observations).toHaveLength(4);
    expect(independent.verifications?.at(-1)?.verdict).toBe("PENDING");
    await evaluateRun(denied.store, denied.id);
    expect((await readRun(denied.store, denied.id)).verifications?.at(-1)?.observations).toHaveLength(4);
  } finally { await rm(temporary, { recursive: true, force: true }); }
}, 240_000);

test("사본 생성 직후 기록 전에 중단되면 같은 사본을 덮어쓰지 않고 보류한다", async () => {
  const temporary = await mkdtemp(path.join(os.tmpdir(), "woo-preparing-interrupted-"));
  const source = path.join(temporary, "source");
  const store = path.join(temporary, "store");
  try {
    await mkdir(source);
    await mkdir(store);
    execFileSync("git", ["init", "-q", source]);
    await writeFile(path.join(source, "file.ts"), "original");
    const run = await registerRun({ store, project: source, request: "개선해줘", mode: "EXPLORE", writeScope: "isolated-copy", acceptance: ["기존 동작을 보존한다"] });
    expect(run.phase).toBe("PREPARING");
    const candidate = path.join(store, run.id, "candidate");
    await copyProjectSnapshot(source, candidate);
    const resumed = await prepareRun(store, run.id);
    expect(resumed.phase).toBe("BLOCKED");
    expect(await readFile(path.join(candidate, "file.ts"), "utf8")).toBe("original");
    expect(await readFile(path.join(source, "file.ts"), "utf8")).toBe("original");
  } finally { await rm(temporary, { recursive: true, force: true }); }
});

test("사본 결과 저장 직전 프로세스를 종료하면 새 프로세스가 중복 복사 없이 회수한다", async () => {
  const temporary = await mkdtemp(path.join(os.tmpdir(), "woo-preparing-recovered-"));
  const source = path.join(temporary, "source");
  const store = path.join(temporary, "store");
  try {
    await mkdir(source);
    await mkdir(store);
    execFileSync("git", ["init", "-q", source]);
    await writeFile(path.join(source, "file.ts"), "original");
    const run = await registerRun({ store, project: source, request: "개선해줘", mode: "EXPLORE", writeScope: "isolated-copy", acceptance: ["기존 동작을 보존한다"] });
    const candidate = path.join(store, run.id, "candidate");
    const modulePath = new URL("../scripts/woo-harness/state.ts", import.meta.url).href;
    const interrupted = `import {promises as fs} from 'node:fs'; const original=fs.rename; fs.rename=async (from,to)=>{if(/[\\\\/]run\\.json$/.test(String(to)) && JSON.parse(await fs.readFile(from,'utf8')).phase==='READY'){process.stdout.write('before-save'); await new Promise(()=>setInterval(()=>{},1000));} return original(from,to);}; const m=await import(${JSON.stringify(modulePath)}); await m.prepareRun(${JSON.stringify(store)},${JSON.stringify(run.id)});`;
    const child = spawn("node", ["--input-type=module", "-e", interrupted], { stdio: ["ignore", "pipe", "pipe"] });
    let childError = "";
    child.stderr.on("data", chunk => { childError += String(chunk); });
    const exited = once(child, "exit");
    let timeout: ReturnType<typeof setTimeout> | undefined;
    try {
      await Promise.race([
        once(child.stdout, "data"),
        exited.then(() => { throw new Error(`중단 지점 전에 자식 프로세스가 종료됐습니다: ${childError}`); }),
        new Promise((_, reject) => { timeout = setTimeout(() => reject(new Error("중단 지점 대기 시간 초과")), 10_000); }),
      ]);
      child.kill("SIGKILL");
      await exited;
    } finally { if (timeout) clearTimeout(timeout); if (child.exitCode === null && child.signalCode === null) child.kill("SIGKILL"); }
    const frozen = await readRun(store, run.id);
    expect(frozen.phase).toBe("PREPARING");
    expect(frozen.baseline).not.toBeNull();
    const before = await stat(path.join(candidate, "file.ts"));
    const lockId = `work-${run.id.slice(4)}`;
    const lock = await inspectWorkLock({ repo: store, workId: lockId });
    expect(lock.status).toBe("owner_exited");
    const script = `const m=await import(${JSON.stringify(modulePath)}); const state=await m.prepareRun(${JSON.stringify(store)},${JSON.stringify(run.id)}); console.log(JSON.stringify({phase:state.phase,digest:state.baseline?.digest}));`;
    const observed = JSON.parse(execFileSync("node", ["--input-type=module", "-e", script], { encoding: "utf8" }));
    expect(observed).toEqual({ phase: "READY", digest: frozen.baseline?.digest });
    expect((await stat(path.join(candidate, "file.ts"))).ino).toBe(before.ino);
    expect((await readRun(store, run.id)).nativeCalls).toBe(0);
    expect(await readFile(path.join(source, "file.ts"), "utf8")).toBe("original");
  } finally { await rm(temporary, { recursive: true, force: true }); }
});
