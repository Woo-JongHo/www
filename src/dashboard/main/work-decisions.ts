/**
 * 작업별 결정 이력을 재생하고 같은 버전에 대한 동시 쓰기를 거부한다.
 * @moduleApi
 * @architecture arch.native.projects
 * @implements RESP-NATIVE-PROJECTS
 */
import { createHash, randomUUID } from "node:crypto";
import { promises as fs, renameSync } from "node:fs";
import { userInfo } from "node:os";
import { dirname, join } from "node:path";
import type { DashboardWorkDetail, WorkDecision, WorkDecisionCommand } from "../../contracts/model/dashboard";

interface Entry {
  command: WorkDecisionCommand;
  at: string;
  actor: string;
}

const MAX_BYTES = 4 * 1024 * 1024;
const conflict = "결정 버전 충돌입니다. 최신 작업과 결정을 다시 불러온 뒤 변경 사항을 재적용해 주세요.";
const limits = { title: 200, statement: 4000, source: 256, problem: 4000, alternatives: 4000, impact: 4000 };
const fields = new Set(["projectKey", "workId", "threadId", "digest", "expectedRevision", "action", "id", "version", "reason", "criterionIds", ...Object.keys(limits)]);
const validText = (value: unknown, size: number): value is string => typeof value === "string" && value.length <= size && !value.includes("\0");
const record = (value: unknown): value is Record<string, unknown> => !!value && typeof value === "object" && !Array.isArray(value);

export function decisionAccess(value: Record<string, unknown>): DashboardWorkDetail["decisionAccess"] {
  const workflow = value.workflow;
  if (value.schemaVersion !== 2 || value.status === "cancelled" || value.status === "done"
    || !record(workflow) || workflow.role !== "www-dev" || !record(workflow.authorization)
    || typeof workflow.requestHash !== "string" || !/^[0-9a-f]{64}$/.test(workflow.requestHash)
    || workflow.authorization.source !== "direct_user_request" || workflow.authorization.requestHash !== workflow.requestHash
    || typeof workflow.authorization.implementation !== "boolean") return "read";
  return workflow.authorization.implementation ? "review" : "propose";
}

function validateCommand(value: unknown): asserts value is WorkDecisionCommand {
  if (!record(value) || Object.keys(value).some(key => !fields.has(key))
    || !validText(value.projectKey, 256) || !value.projectKey.trim() || !validText(value.threadId, 256) || !value.threadId.trim()
    || typeof value.workId !== "string" || !/^work-[0-9a-f-]{36}$/i.test(value.workId)
    || typeof value.digest !== "string" || !/^[0-9a-f]{64}$/.test(value.digest)
    || typeof value.id !== "string" || !/^[A-Za-z0-9_-]{1,64}$/.test(value.id)
    || typeof value.action !== "string" || !["draft", "propose", "adopt", "reject"].includes(value.action)
    || typeof value.expectedRevision !== "number" || !Number.isSafeInteger(value.expectedRevision) || value.expectedRevision < 0
    || typeof value.version !== "number" || !Number.isSafeInteger(value.version) || value.version < 0
    || !validText(value.reason, 4000) || (["draft", "reject"].includes(value.action) && !value.reason.trim())
    || Object.entries(limits).some(([key, size]) => value[key] !== undefined && !validText(value[key], size))
    || (value.criterionIds !== undefined && (!Array.isArray(value.criterionIds) || value.criterionIds.length > 2000
      || new Set(value.criterionIds).size !== value.criterionIds.length
      || Array.from(value.criterionIds).some(id => !validText(id, 128) || !id.trim())))) {
    throw new Error("결정 요청의 식별자·내용·이유가 올바르지 않습니다.");
  }
}

export function decisionCommand(input: unknown): WorkDecisionCommand {
  validateCommand(input);
  return input;
}

function apply(decisions: WorkDecision[], { command: input, at, actor }: Entry): WorkDecision {
  const family = decisions.filter(item => item.id === input.id);
  const selected = family.find(item => item.version === input.version);
  const active = family.find(item => item.status === "adopted");
  if (input.action === "draft") {
    if (family.some(item => item.status === "draft" || item.status === "proposed")
      || input.version !== (active?.version ?? 0)) throw new Error(conflict);
    const title = input.title?.trim() ?? active?.title;
    const statement = input.statement?.trim() ?? active?.statement;
    if (!title || !statement) throw new Error("결정 제목과 채택할 문장을 작성해 주세요.");
    const source = input.source?.trim();
    const draft: WorkDecision = {
      id: input.id, version: family.length + 1, previousVersion: active?.version, status: "draft", title, statement,
      reason: input.reason.trim(), proposer: actor, updatedAt: at,
      problem: input.problem ?? active?.problem, alternatives: input.alternatives ?? active?.alternatives,
      impact: input.impact ?? active?.impact, criterionIds: input.criterionIds ?? active?.criterionIds ?? [],
      source: source || active?.source || null, threadId: source ? input.threadId : active?.threadId,
    };
    decisions.push(draft);
    return draft;
  }
  if (!selected || selected.status !== (input.action === "propose" ? "draft" : "proposed")
    || selected.previousVersion !== active?.version) throw new Error(conflict);
  selected.updatedAt = at;
  if (input.action === "propose") selected.status = "proposed";
  else {
    selected.reviewer = actor;
    selected.reviewReason = input.reason.trim();
    selected.status = input.action === "adopt" ? "adopted" : "rejected";
    if (input.action === "adopt") {
      selected.adoptedAt = at;
      if (active) {
        active.status = "superseded";
        active.updatedAt = at;
      }
    }
  }
  return selected;
}

type Reader = (path: string, limit: number) => Promise<Buffer>;

function file(root: string, id: string) {
  if (!/^work-[0-9a-f-]{36}$/i.test(id)) throw new Error("작업 식별자가 올바르지 않습니다.");
  return join(root, ".www", "work-decisions", id + ".json");
}

async function history(root: string, id: string, read: Reader) {
  let raw: unknown = [];
  try {
    const bytes = await read(file(root, id), MAX_BYTES);
    raw = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
  } catch (error) {
    if (!record(error) || error.code !== "ENOENT") throw error;
  }
  const entries: Entry[] = [];
  const decisions: WorkDecision[] = [];
  const events: NonNullable<DashboardWorkDetail["decisionEvents"]> = [];
  if (!Array.isArray(raw) || raw.length > 10_000) throw new Error("결정 이력 크기가 올바르지 않습니다.");
  for (const [index, item] of raw.entries()) {
    if (!record(item)) throw new Error("결정 이력 형식이 올바르지 않습니다.");
    const input = decisionCommand(item.command);
    if (input.expectedRevision !== index || input.workId !== id || !validText(item.actor, 256) || !item.actor.trim()
      || typeof item.at !== "string" || new Date(item.at).toISOString() !== item.at) throw new Error("결정 이력 순서가 올바르지 않습니다.");
    const entry = { command: input, at: item.at, actor: item.actor };
    entries.push(entry);
    const { id: decisionId, version } = apply(decisions, entry);
    events.push({ id: decisionId, version, action: input.action, at: entry.at, actor: entry.actor });
  }
  return { decisions, entries, events };
}

export async function projectDecisions(root: string, detail: DashboardWorkDetail, read: Reader) {
  try {
    const { decisions, entries, events } = await history(root, detail.workId, read);
    detail.decisions = decisions;
    detail.decisionRevision = entries.length;
    detail.decisionEvents = events;
    if (entries.length) detail.digest = createHash("sha256").update(detail.digest).update(JSON.stringify(entries)).digest("hex");
    const latest = new Map<string, number>();
    for (const item of decisions) {
      if (!item.adoptedAt) continue;
      const previous = decisions.find(other => other.id === item.id && other.version === item.previousVersion);
      for (const id of [...item.criterionIds, ...(previous?.criterionIds ?? [])]) {
        latest.set(id, Math.max(latest.get(id) ?? 0, Date.parse(item.adoptedAt)));
      }
    }
    const current = new Set(detail.verification?.currentRunIds);
    const outdated = new Set<string>();
    for (const criterion of detail.criteria) {
      const changed = latest.get(criterion.id);
      if (changed === undefined) continue;
      const runs = detail.verification?.runs.filter(run => run.criterionIds.includes(criterion.id)
        && (current.has(run.id) || run.id === criterion.applicability?.failureRunId));
      if (runs?.length && runs.every(run => Date.parse(run.startedAt) > changed)) continue;
      for (const run of runs ?? []) if (!(Date.parse(run.startedAt) > changed)) outdated.add(run.id);
      criterion.applicability = { status: "stale", reasons: ["결정 채택 이후 명세 검토와 재검증이 필요합니다."] };
    }
    if (detail.verification && outdated.size) {
      // 한 실행이 여러 기준을 검증했다면 변경되지 않은 기준의 근거는 유지한다.
      const valid = new Set(detail.criteria.filter(item => item.applicability?.status === "current").map(item => item.id));
      for (const run of detail.verification.runs) {
        if (run.criterionIds.some(id => valid.has(id))) outdated.delete(run.id);
      }
      detail.verification.currentRunIds = [...current].filter(id => !outdated.has(id));
    }
  } catch {
    detail.decisionError = "결정 이력을 안전하게 읽지 못했습니다. 파일 형식과 접근 권한을 확인해 주세요.";
    detail.digest = createHash("sha256").update(detail.digest).update("decision-read-error").digest("hex");
    if (detail.verification) detail.verification.currentRunIds = [];
    for (const criterion of detail.criteria) criterion.applicability = { status: "unassessed", reasons: [detail.decisionError] };
  }
  return detail;
}

export interface DecisionAccess {
  assertCurrent(): void;
  confirm?: (message: string) => Promise<boolean>;
}

export async function commitDecision(
  root: string, input: WorkDecisionCommand, access: DecisionAccess, reload: () => Promise<DashboardWorkDetail>, read: Reader,
) {
  validateCommand(input);
  const load = async () => {
    const detail = await reload();
    access.assertCurrent();
    if (detail.projectKey !== input.projectKey || detail.workId !== input.workId || detail.digest !== input.digest
      || detail.decisionRevision !== input.expectedRevision || detail.decisionError) throw new Error(conflict);
    if (!detail.decisionAccess || detail.decisionAccess === "read") throw new Error("이 작업에 결정 제안 권한이 없습니다.");
    if ((input.action === "adopt" || input.action === "reject") && detail.decisionAccess !== "review") {
      throw new Error("구현 권한이 연결된 작업만 채택하거나 기각할 수 있습니다.");
    }
    return detail;
  };
  access.assertCurrent();
  const detail = await load();
  if (input.action === "adopt" || input.action === "reject") {
    const decision = detail.decisions?.find(item => item.id === input.id && item.version === input.version && item.status === "proposed");
    if (!decision) throw new Error(conflict);
    const action = input.action === "adopt" ? "채택" : "기각";
    if (!await access.confirm?.([detail.title, decision.id + " v" + decision.version + " " + action, decision.title, decision.statement, input.reason].join("\n"))) {
      throw new Error("결정 검토 권한이 없거나 확인을 취소했습니다.");
    }
    access.assertCurrent();
  }
  const path = file(root, input.workId);
  for (const dir of [dirname(dirname(path)), dirname(path)]) {
    await fs.mkdir(dir, { mode: 0o700 }).catch(error => { if (error.code !== "EEXIST") throw error; });
    if (!(await fs.lstat(dir)).isDirectory() || await fs.realpath(dir) !== dir) throw new Error("결정 저장 경로가 안전하지 않습니다.");
  }
  const lock = path + ".lock";
  const handle = await fs.open(lock, "wx", 0o600).catch(error => {
    if (error.code === "EEXIST") throw new Error(conflict);
    throw error;
  });
  const temporary = path + "." + randomUUID() + ".tmp";
  try {
    const { decisions, entries } = await history(root, input.workId, read);
    if (entries.length !== input.expectedRevision || entries.length >= 10_000) throw new Error(conflict);
    const entry = { command: input, at: new Date().toISOString(), actor: userInfo().username };
    const result = apply(decisions, entry);
    if (input.action !== "reject" && result.criterionIds.some(id => !detail.criteria.some(item => item.id === id))) {
      throw new Error("해당 작업에 없는 명세가 포함되어 있습니다.");
    }
    const bytes = Buffer.from(JSON.stringify([...entries, entry]));
    if (bytes.length > MAX_BYTES) throw new Error("결정 이력 저장 한도를 초과했습니다.");
    await fs.writeFile(temporary, bytes, { flag: "wx", mode: 0o600, flush: true });
    const current = await load();
    if (JSON.stringify(current.decisions) !== JSON.stringify(detail.decisions)) throw new Error(conflict);
    access.assertCurrent();
    renameSync(temporary, path);
    return result;
  } finally {
    await handle.close();
    await Promise.all([fs.rm(temporary, { force: true }), fs.unlink(lock)]);
  }
}
