import { isUtf8 } from "node:buffer";
import { createHash } from "node:crypto";
import { constants, promises as fs } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { captureSource } from "../workflow/evidence.ts";
import { loadReviewPolicy, runReview, validateReview, type ReviewRunner } from "../workflow/review.ts";
import { captureDirectorySnapshot, copyDirectorySnapshot, type Entry } from "./snapshot.ts";
import type { EvaluationPlan } from "./evaluation.ts";

export interface ReviewGate {
  required: true;
  status: "PENDING" | "RUNNING" | "BLOCKED" | "PASSED";
  attempts: number;
  attemptId: string | null;
  candidateDigest: string | null;
  sourceDigest: string | null;
  criteriaDigest: string | null;
  policyHash: string | null;
  accessFingerprint: string | null;
  provider?: "anthropic" | "openai";
  blockedCode?: "AUTH_403" | "OTHER" | null;
  inputs: string[];
  result: unknown | null;
  reason: string | null;
}

const hashPattern = /^[a-f0-9]{64}$/;
const object = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === "object" && !Array.isArray(value);
const digestOrNull = (value: unknown) => value === null || typeof value === "string" && hashPattern.test(value);

export function validReviewGate(value: unknown): value is ReviewGate {
  if (!object(value) || value.required !== true || !["PENDING", "RUNNING", "BLOCKED", "PASSED"].includes(String(value.status))
    || typeof value.attempts !== "number" || !Number.isSafeInteger(value.attempts) || value.attempts < 0 || value.attempts > 3
    || !(value.attemptId === null || typeof value.attemptId === "string" && /^review-[a-f0-9-]{36}$/.test(value.attemptId))
    || !digestOrNull(value.candidateDigest) || !digestOrNull(value.sourceDigest) || !digestOrNull(value.criteriaDigest) || !digestOrNull(value.policyHash) || !digestOrNull(value.accessFingerprint)
    || !(value.provider === undefined || value.provider === "anthropic" || value.provider === "openai")
    || !(value.blockedCode === undefined || value.blockedCode === null || value.blockedCode === "AUTH_403" || value.blockedCode === "OTHER")
    || !Array.isArray(value.inputs) || value.inputs.some(item => typeof item !== "string" || !item || path.isAbsolute(item) || item.split(/[\\/]/).includes(".."))
    || !(value.result === null || object(value.result)) || !(value.reason === null || typeof value.reason === "string" && value.reason.length > 0)) return false;
  if (value.status === "PENDING") return value.attemptId === null && value.result === null && value.reason === null && value.blockedCode == null;
  if (value.status === "RUNNING" || value.status === "PASSED") {
    if (value.attempts < 1 || value.attemptId === null || value.candidateDigest === null || value.sourceDigest === null || value.criteriaDigest === null
      || value.policyHash === null || value.accessFingerprint === null || value.inputs.length === 0 || value.reason !== null || value.blockedCode != null) return false;
    return value.status === "RUNNING" ? value.result === null : object(value.result) && value.result.verdict === "pass" && value.result.executor === "process";
  }
  return value.reason !== null;
}

export function pendingReview(): ReviewGate {
  return { required: true, status: "PENDING", attempts: 0, attemptId: null, candidateDigest: null, sourceDigest: null, criteriaDigest: null, policyHash: null, accessFingerprint: null, blockedCode: null, inputs: [], result: null, reason: null };
}

export function reviewCriteriaDigest(request: string, acceptance: string[], evaluationDigest: string): string {
  return createHash("sha256").update(JSON.stringify({ request, acceptance, evaluationDigest })).digest("hex");
}

export function loadHarnessReviewPolicy() {
  return loadReviewPolicy({ root: fileURLToPath(new URL("../../", import.meta.url)) });
}

async function readReviewText(root: string, entry: Extract<Entry, { kind: "file" }>): Promise<string | undefined> {
  const target = path.join(root, entry.path);
  if (await fs.realpath(target) !== target) throw new Error(`검토 파일 경로가 달라졌습니다: ${entry.path}`);
  const handle = await fs.open(target, constants.O_RDONLY | constants.O_NOFOLLOW);
  try {
    if (!(await handle.stat()).isFile()) throw new Error(`일반 파일을 검토해야 합니다: ${entry.path}`);
    const bytes = await handle.readFile();
    if (createHash("sha256").update(bytes).digest("hex") !== entry.digest) throw new Error(`검토 파일 내용이 달라졌습니다: ${entry.path}`);
    if (bytes.includes(0) || !isUtf8(bytes)) return undefined;
    if (bytes.length > 512 * 1024) throw new Error(`검토 텍스트가 512KiB 상한을 초과합니다: ${entry.path}`);
    return bytes.toString("utf8");
  } finally { await handle.close(); }
}

export async function prepareReview(options: {
  candidate: string; baselineDirectory: string; baselineDigest: string; directory: string;
  request: string; acceptance: string[]; evaluation: { digest: string; plan: EvaluationPlan }; nativeAnswer: string; deadline: number;
  validateCandidate?: (entries: readonly Entry[]) => void;
}): Promise<{ candidateDigest: string; sourceDigest: string; criteriaDigest: string; policyHash: string; inputs: string[] }> {
  const snapshot = await captureDirectorySnapshot(options.candidate);
  options.validateCandidate?.(snapshot.entries);
  const baseline = await captureDirectorySnapshot(options.baselineDirectory);
  if (baseline.digest !== options.baselineDigest) throw new Error("독립 검토의 기준 사본이 변경됐습니다.");
  // 실제 검사 사본과 동일한 파일 범위에서 Git 메타데이터만 비교 대상에서 뺀다.
  const fileEntries = (entries: Entry[]) => new Map(entries.filter(entry => !entry.path.startsWith(".git/")).map(entry => [entry.path, entry]));
  const before = fileEntries(baseline.entries);
  const after = fileEntries(snapshot.entries);
  const changed = [...new Set([...before.keys(), ...after.keys()])].filter(file => JSON.stringify(before.get(file)) !== JSON.stringify(after.get(file))).sort();
  if (!changed.length) throw new Error("독립 검토할 후보 변경이 없습니다.");
  if (createHash("sha256").update(JSON.stringify(options.evaluation.plan)).digest("hex") !== options.evaluation.digest) throw new Error("동결된 평가 내용과 지문이 다릅니다.");
  const beforeFiles: { entry: Entry; text?: string }[] = [];
  for (const file of changed) {
    const entry = before.get(file);
    if (entry?.kind !== "file") continue;
    const text = await readReviewText(options.baselineDirectory, entry);
    beforeFiles.push(text === undefined ? { entry } : { entry, text });
  }
  const workspace = path.join(options.directory, "workspace");
  if ((await copyDirectorySnapshot(options.candidate, workspace)).digest !== snapshot.digest) throw new Error("검토 사본의 후보 지문이 일치하지 않습니다.");
  const context = `woo-review-context-${crypto.randomUUID()}.json`;
  const criteriaDigest = reviewCriteriaDigest(options.request, options.acceptance, options.evaluation.digest);
  const changes = changed.map(file => ({ path: file, before: before.get(file) ?? null, after: after.get(file) ?? null }));
  await fs.writeFile(path.join(workspace, context), `${JSON.stringify({ request: options.request, acceptance: options.acceptance, evaluation: options.evaluation, changes, beforeFiles, nativeAnswer: options.nativeAnswer })}\n`, { flag: "wx", mode: 0o600 });
  const sourceInputs = [context];
  const inputs = [context];
  for (const file of changed) {
    const entry = after.get(file);
    if (entry?.kind !== "file") continue;
    sourceInputs.push(file);
    if (await readReviewText(workspace, entry) !== undefined) inputs.push(file);
  }
  const source = await captureSource({ repo: workspace, inputs: sourceInputs });
  const policy = await loadHarnessReviewPolicy();
  if ((await captureDirectorySnapshot(options.candidate)).digest !== snapshot.digest) throw new Error("검토 사본 생성 중 후보가 바뀌었습니다.");
  const config = { workspace, inputs, sourceInputs, criteriaDigest, sourceDigest: source.digest, policyHash: policy.hash, deadline: options.deadline };
  await fs.writeFile(path.join(options.directory, "config.json"), `${JSON.stringify(config)}\n`, { flag: "wx", mode: 0o600 });
  return { candidateDigest: snapshot.digest, sourceDigest: source.digest, criteriaDigest, policyHash: policy.hash, inputs: sourceInputs };
}

/** 실제 실행과 시험 주입 모두 기존 검토 core를 통과시킨다. */
export async function performReview(directory: string, runner?: ReviewRunner): Promise<unknown> {
  const root = await fs.realpath(directory);
  const config: unknown = JSON.parse(await fs.readFile(path.join(root, "config.json"), "utf8"));
  if (!object(config) || typeof config.workspace !== "string" || !Array.isArray(config.inputs) || config.inputs.some(item => typeof item !== "string")
    || config.sourceInputs !== undefined && (!Array.isArray(config.sourceInputs) || config.sourceInputs.some(item => typeof item !== "string"))
    || typeof config.criteriaDigest !== "string" || !hashPattern.test(config.criteriaDigest)
    || typeof config.sourceDigest !== "string" || !hashPattern.test(config.sourceDigest)
    || typeof config.policyHash !== "string" || !hashPattern.test(config.policyHash)) throw new Error("검토 실행 설정이 올바르지 않습니다.");
  const workspace = await fs.realpath(config.workspace);
  if (workspace !== path.join(root, "workspace")) throw new Error("검토 대상은 실행의 독립 사본이어야 합니다.");
  const source = await captureSource({ repo: workspace, inputs: config.sourceInputs ?? config.inputs });
  const policy = await loadHarnessReviewPolicy();
  if (source.digest !== config.sourceDigest || policy.hash !== config.policyHash) throw new Error("검토 전 소스 또는 정책이 바뀌었습니다.");
  return runReview({ repo: workspace, source, criteriaDigest: config.criteriaDigest, policyInfo: policy, inputPaths: config.inputs, ...(runner ? { run: runner } : {}) });
}

/** 공유 검토 core의 영수증·정책·대상 적용성을 다시 확인한다. */
export async function reviewEvidenceCurrent(runDirectory: string, gate: ReviewGate, candidateDigest: string, criteriaDigest: string): Promise<boolean> {
  try {
    if (gate.status !== "PASSED" || !gate.attemptId || gate.candidateDigest !== candidateDigest || !gate.sourceDigest || gate.criteriaDigest !== criteriaDigest || !gate.policyHash || !gate.result) return false;
    const workspace = await fs.realpath(path.join(runDirectory, gate.attemptId, "workspace"));
    if (workspace !== path.join(runDirectory, gate.attemptId, "workspace")) return false;
    const source = await captureSource({ repo: workspace, inputs: gate.inputs });
    const policy = await loadHarnessReviewPolicy();
    if (source.digest !== gate.sourceDigest || policy.hash !== gate.policyHash) return false;
    return validateReview({ repo: workspace, policy: policy.policy, review: gate.result, sourceDigest: source.digest, criteriaDigest, policyHash: policy.hash }).usable;
  } catch { return false; }
}
