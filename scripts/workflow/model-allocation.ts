/**
 * @architecture arch.development.execution
 * @implements RESP-DEVELOPMENT-EXECUTION
 */
type Model = "gpt-6-luna" | "gpt-6.1-terra" | "gpt-6.1-sol" | "gpt-6.2-sol" | "gpt-6.3-astra";

type Kind = "collection" | "small_implementation" | "feature_implementation" | "routine_verification" | "design" | "state" | "permissions" | "concurrency" | "integration";

type Risk = "low" | "medium" | "high";

type FailureCause = "scope" | "context" | "environment" | "capability" | "quality";
export interface ModelAllocation {
  taskId: string;

  ownerModel: Exclude<Model, "gpt-6-luna" | "gpt-6.1-terra">;

  kind: Kind;

  risk: Risk;

  model: Model;

  reason: string;

  inputs: string[];

  writePaths: string[];

  dependencies: string[];

  attempt: number;

  previousAttempt?: { eventId: string; reason: string; kind: "retry"; failureCause: FailureCause } | { eventId: string; reason: string; kind: "handoff"; failureCause?: FailureCause };
}
interface AllocationContext { model?: unknown; inputs: string[]; writes: string[]; authorizationWritePaths: string[] }
const ranks = {
  "gpt-6-luna": 0,
  "gpt-6.1-terra": 1,
  "gpt-6.1-sol": 2,
  "gpt-6.2-sol": 2,
  "gpt-6.3-astra": 2,
} as const satisfies Record<Model, number>;

function hasKey<T extends object>(table: T, key: unknown): key is keyof T {
  return typeof key === "string" && Object.hasOwn(table, key);
}

export function modelRank(model: unknown): number {
  if (!hasKey(ranks, model)) throw new Error("지원하지 않는 배분 모델입니다.");
  return ranks[model];
}

function isOwner(model: unknown): model is ModelAllocation["ownerModel"] {
  return hasKey(ranks, model) && ranks[model] === 2;
}

const minimum: Record<Kind, number> = { collection: 0, small_implementation: 0, feature_implementation: 1, routine_verification: 1, design: 2, state: 2, permissions: 2, concurrency: 2, integration: 2 };
function object(value: unknown): value is Record<string, unknown> { return value !== null && typeof value === "object" && !Array.isArray(value); }
function keys(value: Record<string, unknown>, allowed: string[]): boolean { return Object.keys(value).every(key => allowed.includes(key)); }
function nonempty(value: unknown): value is string { return typeof value === "string" && value.trim().length > 0; }
function strings(value: unknown): value is string[] { return Array.isArray(value) && value.every(nonempty); }
function safePath(value: string): boolean { return !/^(?:\/|[A-Za-z]:)/.test(value) && !/[\\\x00]/.test(value) && value.split("/").every(part => part !== ".." && part !== "." && part !== ""); }
function paths(value: unknown): value is string[] { return strings(value) && value.every(safePath); }
function covered(file: string, scopes: string[]): boolean { return scopes.some(scope => file === scope || file.startsWith(`${scope}/`)); }

export function validateModelAllocation(value: unknown, context: AllocationContext): ModelAllocation {
  if (!object(value) || !keys(value, ["taskId", "ownerModel", "kind", "risk", "model", "reason", "inputs", "writePaths", "dependencies", "attempt", "previousAttempt"])) throw new Error("모델 배분 필드가 올바르지 않습니다.");
  if (!nonempty(value.taskId) || !isOwner(value.ownerModel) || !nonempty(value.reason)) throw new Error("작업 ID, Astra 또는 Sol 소유자와 배분 이유가 필요합니다.");
  const { kind, risk, model } = value;
  if (!hasKey(minimum, kind) || !hasKey(ranks, model) || (risk !== "low" && risk !== "medium" && risk !== "high")) throw new Error("모델 배분 종류, 위험 또는 모델이 올바르지 않습니다.");
  if (modelRank(model) < Math.max(minimum[kind], risk === "high" ? 2 : risk === "medium" ? 1 : 0)) throw new Error("작업 종류 또는 위험에 비해 모델이 낮습니다.");
  if (context.model !== undefined && context.model !== model) throw new Error("요청 모델과 배분 모델이 다릅니다.");
  if (!paths(value.inputs) || !paths(value.writePaths) || !strings(value.dependencies) || !paths(context.inputs) || !paths(context.writes) || !paths(context.authorizationWritePaths)) throw new Error("배분 경로 또는 의존성이 올바르지 않습니다.");
  const writePaths = value.writePaths;
  if (!value.inputs.every(file => covered(file, context.inputs)) || !context.writes.every(file => writePaths.includes(file)) || !writePaths.every(file => context.writes.includes(file) && context.authorizationWritePaths.includes(file))) throw new Error("배분 범위가 실행 또는 승인 경로와 일치하지 않습니다.");
  if (typeof value.attempt !== "number" || !Number.isSafeInteger(value.attempt) || value.attempt < 1) throw new Error("시도 번호가 올바르지 않습니다.");
  let previousAttempt: ModelAllocation["previousAttempt"];
  if (value.previousAttempt !== undefined) {
    const previous = value.previousAttempt;
    if (!object(previous) || !keys(previous, ["eventId", "reason", "kind", "failureCause"]) || !nonempty(previous.eventId) || !nonempty(previous.reason) || (previous.kind !== "retry" && previous.kind !== "handoff") || (previous.failureCause !== undefined && previous.failureCause !== "scope" && previous.failureCause !== "context" && previous.failureCause !== "environment" && previous.failureCause !== "capability" && previous.failureCause !== "quality") || (previous.kind === "retry" && previous.failureCause === undefined)) throw new Error("이전 시도 근거가 올바르지 않습니다.");
    if (previous.kind === "retry" && previous.failureCause !== undefined) {
      previousAttempt = { eventId: previous.eventId, reason: previous.reason, kind: "retry", failureCause: previous.failureCause };
    } else if (previous.kind === "handoff") {
      previousAttempt = { eventId: previous.eventId, reason: previous.reason, kind: "handoff", ...(previous.failureCause ? { failureCause: previous.failureCause } : {}) };
    }
  }
  if ((value.attempt > 1) !== (previousAttempt !== undefined)) throw new Error("재시도에는 이전 시도 근거가 필요합니다.");
  return { taskId: value.taskId, ownerModel: value.ownerModel, kind, risk, model, reason: value.reason, inputs: [...value.inputs], writePaths: [...value.writePaths], dependencies: [...value.dependencies], attempt: value.attempt, ...(previousAttempt ? { previousAttempt } : {}) };
}
