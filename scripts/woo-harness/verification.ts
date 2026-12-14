export interface FrozenEvaluation {
  candidateDigest: string;
  evaluatorDigest: string;
  environmentDigest: string;
  expectedIds: readonly string[];
}

export interface EvaluationResult {
  candidateDigest: string;
  evaluatorDigest: string;
  environmentDigest: string;
  executor: "process" | "injected";
  exitCode: number | null;
  ids: readonly string[];
  failedIds: readonly string[];
}

export type EvaluationReason =
  | "empty_expected"
  | "invalid_expected"
  | "candidate_changed"
  | "evaluator_changed"
  | "environment_changed"
  | "not_process"
  | "execution_failed"
  | "empty_results"
  | "duplicate_result"
  | "missing_result"
  | "unexpected_result"
  | "invalid_failures"
  | "checks_failed";

const isDigest = (value: string): boolean => /^[a-f0-9]{64}$/.test(value);

/** 검사 결과의 출처와 현재성은 호출자가 실제로 측정한 값이어야 한다. */
export function assessEvaluation(frozen: FrozenEvaluation, result: EvaluationResult): { acceptable: boolean; reasons: EvaluationReason[] } {
  const reasons: EvaluationReason[] = [];
  const expected = new Set(frozen.expectedIds);
  const observed = new Set(result.ids);
  const failures = new Set(result.failedIds);

  if (frozen.expectedIds.length === 0) reasons.push("empty_expected");
  if (expected.size !== frozen.expectedIds.length || frozen.expectedIds.some(id => !id.trim())) reasons.push("invalid_expected");
  if (!isDigest(frozen.candidateDigest) || result.candidateDigest !== frozen.candidateDigest) reasons.push("candidate_changed");
  if (!isDigest(frozen.evaluatorDigest) || result.evaluatorDigest !== frozen.evaluatorDigest) reasons.push("evaluator_changed");
  if (!isDigest(frozen.environmentDigest) || result.environmentDigest !== frozen.environmentDigest) reasons.push("environment_changed");
  if (result.executor !== "process") reasons.push("not_process");
  if (result.exitCode !== 0) reasons.push("execution_failed");
  if (result.ids.length === 0) reasons.push("empty_results");
  if (observed.size !== result.ids.length) reasons.push("duplicate_result");
  if (frozen.expectedIds.some(id => !observed.has(id))) reasons.push("missing_result");
  if (result.ids.some(id => !expected.has(id))) reasons.push("unexpected_result");
  if (failures.size !== result.failedIds.length || result.failedIds.some(id => !observed.has(id))) reasons.push("invalid_failures");
  if (result.failedIds.length > 0) reasons.push("checks_failed");

  return { acceptable: reasons.length === 0, reasons };
}
