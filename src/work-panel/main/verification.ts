/**
 * 검증 원문 조회와 재실행 전후에 대화와 패널의 작업 연결이 유지되는지 확인한다.
 * @moduleApi
 * @architecture arch.native.lifecycle
 * @implements RESP-NATIVE-LIFECYCLE
 */
import { publicVerificationLog } from "../../dashboard/main/public-verification-log";
import { retryWork } from "./work-retry";
import type { WwwApi } from "../../shared";
import { readDashboardWork, readWorkVerificationArtifact } from "../../dashboard/main/dashboard";
import { workPanelProject } from "./work-panel-session";
import type { WorkPanelSnapshot } from "../model/work-panel";
import type { RegisterChannel } from "../../bridge/main/channels";

interface PanelSelection {
  root: string;
  threadId: string | null;
  binding: WorkPanelSnapshot | null;
  bindingEpoch: number;
}

export function registerVerificationRead(
  handle: RegisterChannel,
  assertSelection: (expected: unknown) => void,
  selection: () => PanelSelection,
  read = readWorkVerificationArtifact,
) {
  handle("verification:artifact", async (_event, expected, input) => {
    assertSelection(expected);
    const { root, binding, bindingEpoch } = selection();
    const valid = () => {
      const current = selection();
      return binding?.state === "available" && binding.threadId === current.threadId
        && current.root === root && current.bindingEpoch === bindingEpoch && current.binding?.state === "available"
        && current.binding.workId === binding.workId && current.binding.threadId === binding.threadId;
    };
    if (!valid() || !input || typeof input !== "object" || Array.isArray(input)
      || !("threadId" in input) || input.threadId !== binding?.threadId
      || !("workId" in input) || typeof input.workId !== "string" || input.workId !== binding?.workId
      || !("attemptId" in input) || typeof input.attemptId !== "string"
      || !("path" in input) || typeof input.path !== "string") {
      throw new Error("현재 대화에 연결된 작업의 검증 원문만 읽을 수 있습니다.");
    }
    const result = await read(workPanelProject(root), input.workId, input.attemptId, input.path);
    assertSelection(expected);
    if (!valid()) throw new Error("검증 원문을 읽는 동안 대화의 작업이 바뀌었습니다.");
    return publicVerificationLog(result);
  });
}

type Retry = Parameters<WwwApi["retryWorkVerification"]>[1];
type Result = ReturnType<WwwApi["retryWorkVerification"]>;
interface RetrySelection extends PanelSelection {
  beginRetry(target: NonNullable<WorkPanelSnapshot["retrying"]>): () => void;
  enabled: boolean;
  client: unknown;
  activeProject(): Promise<{ workspace: string; projectId: string | null }>;
}

// 여러 창에서 같은 실패를 동시에 재실행하지 않는다. 재시작 후에는 원장의 최신 실패를 다시 검사한다.
const busy = new Set<string>();
const requests = new Map<string, { signature: string; result: Result }>();

function retryInput(value: unknown): value is Retry {
  if (!value || typeof value !== "object" || Array.isArray(value)
    || Object.keys(value).sort().join(",") !== "attemptId,criterionIds,digest,requestId,threadId,workId") return false;
  return "threadId" in value && typeof value.threadId === "string" && !!value.threadId
    && "workId" in value && typeof value.workId === "string"
    && "digest" in value && typeof value.digest === "string" && /^[a-f\d]{64}$/.test(value.digest)
    && "attemptId" in value && typeof value.attemptId === "string" && /^attempt-[0-9a-f-]{36}$/i.test(value.attemptId)
    && "requestId" in value && typeof value.requestId === "string" && /^[0-9a-f-]{36}$/i.test(value.requestId)
    && "criterionIds" in value && Array.isArray(value.criterionIds) && value.criterionIds.length > 0
    && value.criterionIds.length <= 500 && new Set(value.criterionIds).size === value.criterionIds.length
    && value.criterionIds.every(id => typeof id === "string" && /^[\w.-]{1,128}$/.test(id));
}

export function registerWorkRetry(
  handle: RegisterChannel,
  assertSelection: (expected: unknown) => void,
  selection: () => RetrySelection,
  confirm?: (message: string) => Promise<boolean>,
) {
  handle("verification:retry", async (_event, expected, input) => {
    assertSelection(expected);
    if (!retryInput(input) || !confirm) throw new Error("확인할 수 없는 재실행 요청입니다.");
    const { root: repo, bindingEpoch, client, activeProject, beginRetry } = selection();
    const { workId, threadId, requestId, attemptId, criterionIds, digest } = input;
    function assertCurrent() {
      assertSelection(expected);
      const current = selection();
      if (!current.enabled || !client || current.client !== client || current.root !== repo || current.bindingEpoch !== bindingEpoch
        || current.threadId !== threadId || current.binding?.threadId !== threadId
        || current.binding.state !== "available" || current.binding.workId !== workId || current.binding.verificationPending) {
        throw new Error("현재 대화에 연결된 실행 가능한 작업만 재검증할 수 있습니다.");
      }
    }
    async function assertProject() {
      const project = await activeProject();
      assertCurrent();
      if (project.workspace !== repo || project.projectId !== "www") throw new Error("등록된 WWW 프로젝트에서만 다시 검증할 수 있습니다.");
    }
    assertCurrent();
    const key = JSON.stringify([repo, workId]);
    const signature = JSON.stringify([key, threadId, digest, attemptId, criterionIds]);
    const existing = requests.get(requestId);
    if (existing) {
      if (existing.signature !== signature) throw new Error("재실행 요청 ID의 대상이 달라졌습니다.");
      const completed = await existing.result;
      assertCurrent();
      return completed;
    }
    if (busy.has(key)) throw new Error("이미 이 작업의 재실행을 확인하거나 진행 중입니다.");
    async function checkTarget() {
      await assertProject();
      const detail = await readDashboardWork([workPanelProject(repo)], "www", workId);
      if (detail.decisionError || detail.digest !== digest || !criterionIds.every(id =>
        detail.criteria.some(item => item.id === id && item.result === "failed"
          && item.applicability?.failureCurrent && item.applicability.failureRunId === attemptId))) {
        throw new Error("현재 실패와 실행 대상이 다릅니다. 작업을 새로고침하세요.");
      }
      assertCurrent();
    }
    busy.add(key);
    const result = retryWork(repo, input, message => {
      assertCurrent();
      return confirm(message);
    }, checkTarget, () => {
      assertCurrent();
      return beginRetry({ attemptId, criterionIds });
    }).finally(() => busy.delete(key));
    requests.set(requestId, { signature, result });
    try {
      const completed = await result;
      assertCurrent();
      return completed;
    } catch (error) {
      requests.delete(requestId);
      throw error;
    } finally {
      if (requests.size > 128) requests.delete(requests.keys().next().value ?? "");
    }
  });
}
