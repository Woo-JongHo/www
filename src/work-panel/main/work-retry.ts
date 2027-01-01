/**
 * 이전에 승인된 실패 검증만 네이티브 확인 뒤 다시 실행한다.
 * @moduleApi
 * @architecture arch.development.service
 * @implements RESP-DEVELOPMENT-SERVICE
 */
import { readWork, verifyWork } from "../../../scripts/workflow/work.ts";
import { resolveExecutionEnvironment } from "../../../scripts/workflow/evidence.ts";
import type { WwwApi } from "../../shared";

type Retry = Parameters<WwwApi["retryWorkVerification"]>[1];

async function retryTarget(repo: string, input: Retry) {
  const { workId, criterionIds, attemptId } = input;
  const { record } = await readWork({ repo, workId });
  if (record.schemaVersion !== 2 || record.workflow.role !== "www-dev"
    || record.workflow.authorization.source !== "direct_user_request" || !record.workflow.authorization.implementation
    || record.workflow.authorization.requestHash !== record.workflow.requestHash
    || !["in_progress", "verifying"].includes(record.status)) {
    throw new Error("실행이 허용된 진행 중인 WWW 작업만 다시 검증할 수 있습니다.");
  }
  const attempt = record.workflow.verifications.find(item => item.id === attemptId);
  if (!attempt || attempt.result !== "failed" || attempt.argumentsRedacted || attempt.artifacts?.length
    || attempt.criterionIds.length !== criterionIds.length || !criterionIds.every(id => attempt.criterionIds.includes(id))) {
    throw new Error("선택한 실패 전체와 일치하고 별도 등록 자료가 없는 실행만 지원합니다.");
  }
  const { requestedCommand: command, args, environment } = attempt;
  const approved = record.workflow.authorization.verifierCommands.includes(JSON.stringify([command, ...args]));
  if (!approved || !((command === "bun" && args[0] === "test") || (command === "node" && args[0] === "--test"))
    || args.length < 2 || args.length > 24 || !args.slice(1).every(file =>
      /^test\/(?:[\w-]+\/)*[\w.-]+\.test\.tsx?$/.test(file)
      && attempt.source.files.some(entry => entry.path === file && entry.type === "file"))) {
    throw new Error("원장에 승인되고 검증 입력에 포함된 개별 Bun·Node 테스트 파일만 재실행할 수 있습니다.");
  }
  const { executable } = await resolveExecutionEnvironment(repo, command);
  if (!executable || executable.path !== environment.executable?.path || executable.digest !== environment.executable.digest) {
    throw new Error("실행 환경이 변경됐습니다. 검증 계획을 다시 확인하세요.");
  }
  return { command, args, source: attempt.source.digest, platform: environment.platform, arch: environment.arch, executable };
}

export async function retryWork(repo: string, input: Retry, ask: (message: string) => Promise<boolean>,
  checkTarget: () => Promise<void>, beginRetry: () => () => void) {
  const { workId, criterionIds } = input;
  await checkTarget();
  const target = await retryTarget(repo, input);
  const message = [workId, criterionIds.join(", "), target.source, target.platform + "/" + target.arch,
    [target.command, ...target.args].join(" "), "이 테스트가 로컬에서 실행되고 작업에 결과가 저장됩니다."].join("\n");
  if (!await ask(message)) throw new Error("재실행을 취소했습니다.");
  const checked = await retryTarget(repo, input);
  if (JSON.stringify(checked) !== JSON.stringify(target)) throw new Error("확인 중 검증 대상이 변경됐습니다.");
  await checkTarget();
  const finish = beginRetry();
  try {
    const result = await verifyWork({ repo, workId, criterionIds, command: checked.command, args: checked.args });
    if (!result.recorded) throw new Error("재실행 결과의 원장 등록이 대기 중입니다. 재전송 전에 원장을 확인하세요.");
    if (!result.sourceStable || !result.environmentStable || result.source.digest !== target.source
      || result.environment.executable?.path !== target.executable.path || result.environment.executable.digest !== target.executable.digest) {
      throw new Error("재실행 중 버전이나 환경이 바뀌었습니다. 작업을 새로고침하세요.");
    }
    return { attemptId: result.id, result: result.result };
  } finally { finish(); }
}
