import { createHash } from "node:crypto";
import { constants, promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { parseArgs } from "node:util";
import { fileURLToPath } from "node:url";
import { captureDirectorySnapshot } from "./snapshot.ts";
import { discoverEvaluation, discoveryEvidenceCurrent, evaluateRun, evaluationEnvironment, evaluationSubjectError, executeNative, freezeDiscoveredEvaluation, freezeEvaluation, nativeEvidenceCurrent, prepareRun, projectEvidenceCurrent, readRun, registerRun, runRequiredReview, type EvaluationPlan, type RunRecord } from "./state.ts";
import { reviewCriteriaDigest, reviewEvidenceCurrent } from "./review.ts";
import type { ReviewRunner } from "../workflow/review.ts";
import type { AnthropicAccess } from "./review-provider.ts";

import { modeFor, writeScopeFor } from "./request-scope.ts";

export { modeFor, writeScopeFor } from "./request-scope.ts";

const usage = `사용법:
  node scripts/woo-harness/cli.ts run --project 경로 [--allow-write] [--evaluation 평가.json --acceptance 조건] [--product-file 상대경로] [--tools-directory 경로] [--npm-cache 경로] [--mode quick|explore|verify] [--store 경로] "요청"
  node scripts/woo-harness/cli.ts status --run ID [--store 경로] [--json]
  node scripts/woo-harness/cli.ts resume --run ID [--allow-write] [--store 경로]
평가 JSON이 없으면 읽기 전용 발견으로 평가를 준비합니다. 평가 기준과 수용 조건은 편집 전에 고정됩니다.
기본값은 읽기 전용입니다. 격리 사본의 새 쓰기 실행에는 --allow-write가 필요합니다.
평가에서 제품 입력으로 승인할 파일마다 --product-file을 지정합니다. 경로는 프로젝트 기준입니다.`;

/** 아직 없는 저장소 경로도 기존 부모의 실제 경로를 기준으로 원본 안쪽인지 확인한다. */
export async function validateStorePath(project: string, store: string): Promise<void> {
  const root = await fs.realpath(project);
  let parent = path.resolve(store);
  const missing: string[] = [];
  for (;;) {
    try { parent = await fs.realpath(parent); break; }
    catch (error) {
      if (!(error instanceof Error && "code" in error && error.code === "ENOENT")) throw error;
      const next = path.dirname(parent);
      if (next === parent) throw error;
      missing.unshift(path.basename(parent));
      parent = next;
    }
  }
  const resolved = path.resolve(parent, ...missing);
  const relative = path.relative(root, resolved);
  if (!relative || !path.isAbsolute(relative) && relative !== ".." && !relative.startsWith(`..${path.sep}`)) {
    throw new Error("실행 기록은 원본 프로젝트 밖에 있어야 합니다.");
  }
}

async function evidenceDigest(root: string, file: string): Promise<string> {
  const relative = path.relative(root, path.resolve(file));
  if (!relative || path.isAbsolute(relative) || relative === ".." || relative.startsWith(`..${path.sep}`)) throw new Error("검사 원문이 실행 기록 밖에 있습니다.");
  let current = root;
  for (const part of relative.split(path.sep)) {
    current = path.join(current, part);
    if ((await fs.lstat(current)).isSymbolicLink()) throw new Error("검사 원문에 심볼릭 링크가 있습니다.");
  }
  const handle = await fs.open(current, constants.O_RDONLY | constants.O_NOFOLLOW);
  try {
    const before = await handle.stat();
    if (!before.isFile()) throw new Error("검사 원문은 일반 파일이어야 합니다.");
    const hash = createHash("sha256");
    for await (const chunk of handle.createReadStream({ autoClose: false })) hash.update(chunk);
    const after = await handle.stat();
    if (before.size !== after.size || before.mtimeMs !== after.mtimeMs || before.ino !== after.ino) throw new Error("검사 원문이 조회 중 변경됐습니다.");
    return hash.digest("hex");
  } finally { await handle.close(); }
}

export async function status(store: string, run: RunRecord) {
  const verification = run.verifications?.at(-1) ?? null;
  let evidenceCurrent: boolean | null = null;
  let staleReason: string | null = null;
  if (verification) {
    try {
      const candidate = await captureDirectorySnapshot(path.join(store, run.id, "candidate"));
      const scopeError = run.evaluation && evaluationSubjectError(run.evaluation.plan, run.approvedProductPaths, candidate.entries);
      if (candidate.digest !== verification.candidateDigest) staleReason = "현재 후보가 검증한 후보와 달라 증거를 다시 확인해야 합니다.";
      else if (scopeError) staleReason = scopeError;
      else if (!await projectEvidenceCurrent(run)) staleReason = "원본이 실행 시작 이후 변경되어 결과의 적용성을 확인할 수 없습니다.";
      else if (run.evaluation?.environmentVersion !== 3) staleReason = "이전 실행에는 검사기 지문이 없어 현재 적용성을 확인할 수 없습니다.";
      else if (run.evaluation.environmentDigest !== verification.environmentDigest
        || await evaluationEnvironment(run.project, run.evaluation.plan, 3) !== verification.environmentDigest) staleReason = "검사기 또는 실행 환경이 검증 이후 변경됐습니다.";
      else {
        const directory = await fs.realpath(path.join(store, run.id));
        if (run.automaticEvaluation && !await discoveryEvidenceCurrent(directory, run)) staleReason = "평가 발견 원문이 없거나 저장된 결과와 다릅니다.";
        if (!staleReason && run.native?.status === "passed" && run.native.answer && !await nativeEvidenceCurrent(directory, run)) staleReason = "Native 원문이 없거나 저장된 결과와 다릅니다.";
        if (!staleReason && run.review?.status === "PASSED" && !await reviewEvidenceCurrent(directory, run.review, verification.candidateDigest, reviewCriteriaDigest(run.request, run.acceptance, run.evaluation.digest))) staleReason = "독립 검토 원문이나 현재 기준이 달라졌습니다.";
        for (const observation of verification.observations) {
          if (staleReason) break;
          if (await evidenceDigest(directory, observation.stdout) !== observation.stdoutDigest
            || await evidenceDigest(directory, observation.stderr) !== observation.stderrDigest) staleReason = "검사 원문이 저장된 지문과 다릅니다.";
        }
      }
      evidenceCurrent = staleReason === null;
    } catch { evidenceCurrent = false; staleReason = "후보 또는 검사 환경을 확인할 수 없습니다."; }
  }
  return { id: run.id, request: run.request, mode: run.mode, writeScope: run.writeScope ?? (run.mode === "VERIFY" ? "read-only" : "isolated-copy"), phase: run.phase,
    verdict: verification ? evidenceCurrent ? verification.verdict : "PENDING" : "PENDING", evidenceCurrent,
    historicalVerdict: verification?.verdict ?? null, reason: staleReason ?? run.reason, runReason: run.reason,
    discovery: run.discovery?.status ?? null, native: run.native?.status ?? null, nativeCalls: run.nativeCalls, review: run.review?.status ?? null, reviewCalls: run.review?.attempts ?? 0, nativeLimit: run.nativeLimit,
    remainingCalls: Math.max(0, run.nativeLimit - run.nativeCalls - (run.review?.attempts ?? 0)), remainingMs: Math.max(0, run.deadline - Date.now()),
    deadline: new Date(run.deadline).toISOString(), observations: verification?.observations.length ?? 0,
    checks: verification?.observations.map(item => ({ check: item.checkId, case: item.caseId, target: item.target ?? "candidate", passed: item.passed, reason: item.reason, testCount: item.testCount ?? null })) ?? [],
    next: run.phase === "PREPARING" ? !run.evaluation && run.pendingEvaluation ? "평가 기준 동결" : "사본 준비" : run.phase === "READY" ? run.evaluation ? "Native 실행" : run.automaticEvaluation ? run.discovery?.status === "passed" ? "발견한 평가 동결" : run.discovery?.status === "started" ? "발견 종료 또는 중단 복구" : "읽기 전용 평가 발견" : "평가 입력 필요" : run.phase === "RUNNING" ? "실행 종료 또는 중단 복구" : run.phase === "VERIFYING" ? run.review?.status === "PENDING" || run.review?.status === "RUNNING" ? "필수 독립 검토" : "고정 평가 실행" : run.phase === "BLOCKED" ? "차단 원인과 독립 검사 확인" : evidenceCurrent === false ? "현재 후보의 별도 재검증 필요" : "결과 확인" };
}

export async function resume(store: string, id: string, options: { runner?: ReviewRunner; access?: AnthropicAccess; providerDirectory?: string; allowWrite?: boolean } = {}): Promise<RunRecord> {
  let run = await readRun(store, id);
  if (run.phase === "PREPARING" && !run.evaluation) {
    if (run.pendingEvaluation) run = await freezeEvaluation(store, id, run.pendingEvaluation.plan);
    else if (!run.automaticEvaluation) return run;
  }
  if (run.phase === "PREPARING") run = await prepareRun(store, id);
  if (run.phase === "READY" && !run.evaluation && run.automaticEvaluation) {
    run = await discoverEvaluation(store, id);
    if (run.phase === "READY" && run.discovery?.status === "passed") run = await freezeDiscoveredEvaluation(store, id);
  }
  if (run.phase === "READY" && !run.evaluation) return run;
  if (run.phase === "READY" && run.mode !== "VERIFY" && run.writeScope !== "read-only"
    && writeScopeFor(run.request, run.mode, options.allowWrite) !== "isolated-copy") {
    throw new Error("격리 사본의 새 쓰기 실행에는 --allow-write와 쓰기를 허용하는 요청이 필요합니다.");
  }
  if (run.phase === "READY" || run.phase === "RUNNING" || run.phase === "BLOCKED" && run.native?.status === "passed" && run.native.answer === null) run = await executeNative(store, id);
  if (run.phase === "VERIFYING" && (run.review?.status === "PENDING" || run.review?.status === "RUNNING")
    || run.phase === "BLOCKED" && run.review?.status === "BLOCKED" && (run.review.blockedCode === "AUTH_403" || run.review.blockedCode === undefined && run.review.reason?.includes("403"))) run = await runRequiredReview(store, id, options);
  if (run.phase === "VERIFYING" || run.phase === "BLOCKED" && (run.native?.status === "failed" || run.review?.status === "BLOCKED")) run = await evaluateRun(store, id);
  return run;
}

async function main(): Promise<void> {
  const [command, ...args] = process.argv.slice(2);
  const parsed = parseArgs({ args, allowPositionals: true, options: {
    project: { type: "string" }, evaluation: { type: "string" }, acceptance: { type: "string", multiple: true },
    mode: { type: "string" }, store: { type: "string" }, run: { type: "string" }, json: { type: "boolean" },
    "tools-directory": { type: "string" }, "npm-cache": { type: "string" },
    "product-file": { type: "string", multiple: true }, "allow-write": { type: "boolean" },
  } });
  const store = path.resolve(parsed.values.store ?? path.join(os.homedir(), ".local", "share", "woo-harness", "runs"));
  if (command === "run") {
    const request = parsed.positionals.join(" ").trim();
    if (!request || !parsed.values.project || parsed.values.evaluation && !parsed.values.acceptance?.length) throw new Error(usage);
    const mode = modeFor(request, parsed.values.mode);
    const plan: EvaluationPlan | undefined = parsed.values.evaluation ? JSON.parse(await fs.readFile(parsed.values.evaluation, "utf8")) : undefined;
    const environment = parsed.values["tools-directory"] || parsed.values["npm-cache"] ? {
      ...(parsed.values["tools-directory"] ? { toolsDirectory: parsed.values["tools-directory"] } : {}),
      ...(parsed.values["npm-cache"] ? { npmCache: parsed.values["npm-cache"] } : {}),
    } : undefined;
    if (plan && environment) throw new Error("직접 지정한 평가의 환경은 평가 JSON에 넣어야 합니다.");
    await validateStorePath(parsed.values.project, store);
    await fs.mkdir(store, { recursive: true, mode: 0o700 });
    const allowWrite = parsed.values["allow-write"] === true;
    const writeScope = writeScopeFor(request, mode, allowWrite);
    const run = await registerRun({ store, project: parsed.values.project, request, mode, writeScope, requireReview: mode === "EXPLORE" && writeScope === "isolated-copy", acceptance: parsed.values.acceptance ?? ["원래 요청에 맞는 결과를 확인한다."], evaluationPlan: plan, automaticEvaluation: !plan, automaticEnvironment: environment, approvedProductPaths: parsed.values["product-file"] });
    process.stdout.write(`${JSON.stringify({ id: run.id, phase: run.phase })}\n`);
    if (plan) await freezeEvaluation(store, run.id, plan);
    console.log(JSON.stringify(await status(store, await resume(store, run.id, { allowWrite })), null, 2));
    return;
  }
  if ((command !== "status" && command !== "resume") || !parsed.values.run || parsed.positionals.length) throw new Error(usage);
  if (parsed.values["product-file"]) throw new Error("제품 파일 승인은 새 실행을 등록할 때 지정합니다.");
  if (command === "status" && parsed.values["allow-write"]) throw new Error("쓰기 승인은 실행이나 재개에서 지정합니다.");
  const run = command === "status" ? await readRun(store, parsed.values.run)
    : await resume(store, parsed.values.run, { allowWrite: parsed.values["allow-write"] });
  console.log(JSON.stringify(await status(store, run), null, parsed.values.json ? 0 : 2));
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch(error => { console.error(error instanceof Error ? error.message : String(error)); process.exitCode = 1; });
}
