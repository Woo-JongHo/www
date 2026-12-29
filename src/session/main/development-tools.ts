/**
 * 개발 도구 호출 순서와 턴별 계획·하네스 시도를 소유한다. 세션이 발급한 선택 검사를 통과한 호출만 게시한다.
 * @architecture arch.native.lifecycle
 * @implements RESP-NATIVE-LIFECYCLE
 */
import { randomUUID } from "node:crypto";
import { createDevelopmentService } from "./development";
import type { createSessionRuntime } from "./session-runtime";
import { developmentProject } from "./session-projects";
import { parseNativeTodo, NATIVE_TODO_TOOL, WWW_HARNESS_TOOL, WWW_PLAN_TOOL, WWW_STAGE_TOOL } from "../../codex/model/native-chat";
import { parseWwwDevelopmentStage, parseWwwHarnessAttempt, parseWwwPlanLink } from "../../activity/model/www-activity";
import type { AppEvent, SelectionRef } from "../../shared";

interface Observation {
  expected: SelectionRef;
  connectionGeneration: number;
  turnId: string | null;
  threadId: string | null;
  root: string;
  valid(todo: boolean): boolean;
  respond(success: boolean, message: string): Promise<void>;
}

interface DevelopmentOptions {
  policyRoot: string;
  workspace(): string;
  activeProject(): Promise<unknown>;
  pendingPlanSteer(): Promise<void> | null;
  publish(event: Omit<AppEvent, "seq" | "at">): void;
}

function planMessage(status: string) {
  return status === "available" ? "현재 턴에 확인한 계획 문서 버전을 연결했습니다."
    : status === "changed" ? "계획 문서의 버전이 달라졌습니다. 다시 확인하세요."
    : status === "missing" ? "현재 작업의 계획 문서가 없습니다." : "현재 작업의 계획 문서를 읽지 못했습니다.";
}

export function registerDevelopment(handle: ReturnType<typeof createSessionRuntime>["channels"]["handle"], options: DevelopmentOptions) {
  const { publish } = options;
  let developmentQueue = Promise.resolve();
  let developmentCalls = new Map<string, { signature: string; message: string }>();
  const developmentAttempts = new Map<string, { status: string; eventId: string | null; observed: boolean }>();
  const latestDevelopmentAttempts = new Map<string, string>();
  const declaredDevelopmentWorks = new Set<string>();
  const requestedDevelopmentWorks = new Set<string>();

  const development = createDevelopmentService({ policyRoot: options.policyRoot, workspace: options.workspace });
  handle("development:policy", () => development.policy());
  handle("development:status", (_event, workId: unknown) => development.status(workId));
  handle("development:complete", async (_event, workId: unknown) => {
    await options.activeProject();
    return development.complete(workId);
  });

  function startTurn(requested: readonly string[] = []) {
    developmentCalls = new Map();
    developmentAttempts.clear();
    latestDevelopmentAttempts.clear();
    declaredDevelopmentWorks.clear();
    requestedDevelopmentWorks.clear();
    for (const workId of requested) requestedDevelopmentWorks.add(workId);
  }

  function acceptSteer(ids: readonly string[]) {
    for (const id of ids) requestedDevelopmentWorks.add(id);
    return ambiguousPlan();
  }

  function ambiguousPlan() {
    return requestedDevelopmentWorks.size > 1 || (requestedDevelopmentWorks.size > 0
      && [...declaredDevelopmentWorks].some(id => !requestedDevelopmentWorks.has(id)));
  }

  function observe(params: Record<string, unknown> | null, call: Observation) {
    const { expected, connectionGeneration, threadId: activeThreadId, turnId, root: workspace } = call;
    const stage       = params?.tool === WWW_STAGE_TOOL.name ? parseWwwDevelopmentStage(params.arguments) : null ;
    const plan        = params?.tool === WWW_PLAN_TOOL.name ? parseWwwPlanLink(params.arguments) : null          ;
    const observation = params?.tool === WWW_HARNESS_TOOL.name ? parseWwwHarnessAttempt(params.arguments) : null ;
    const todo = params?.tool === NATIVE_TODO_TOOL.name ? parseNativeTodo(params.arguments) : null;
    const project = developmentProject(expected.workspaceKey, workspace);
    const valid = () => call.valid(!!todo);
    async function recordHarness(observation: NonNullable<ReturnType<typeof parseWwwHarnessAttempt>>, turnId: string) {
      const workKey    = JSON               .stringify([activeThreadId, turnId, observation.workId]       ) ;
      const attemptKey = JSON               .stringify([workKey, observation.phase, observation.attemptId]) ;
      const attempt    = developmentAttempts.get      (attemptKey                                         ) ;
      if (!attempt?.eventId || latestDevelopmentAttempts.get(workKey) !== attemptKey) throw new Error("unlinked_harness_attempt");
      if (!attempt.observed) {
        const receipt = await development.harnessReceipt(observation.workId, observation.phase, attempt.eventId);
        if (!valid() || !receipt || latestDevelopmentAttempts.get(workKey) !== attemptKey) throw new Error("unconfirmed_harness_execution");
        attempt.observed = true;
        publish({ kind: "notification", method: "www/harnessObserved", params: { threadId: activeThreadId, turnId, source: "workflow_receipt", ...observation, outcome: receipt.outcome, completedAt: receipt.completedAt } });
      }
      return "같은 턴의 공식 실행 영수증을 확인했습니다. 업무 수용은 별도 판정입니다.";
    }

    async function recordStage(stage: NonNullable<ReturnType<typeof parseWwwDevelopmentStage>>, turnId: string) {
      // main이 승인한 현재 저장소만 안전하게 읽는다. 불완전한 목록에서는 UUID 유일성을 추측하지 않는다.
      const linked = await project.hasUniqueWork(stage.workId);
      if (!valid() || !linked) throw new Error("unlinked_development_work");
      const workKey    = JSON               .stringify([activeThreadId, turnId, stage.workId] ) ;
      const attemptKey = JSON               .stringify([workKey, stage.phase, stage.attemptId]) ;
      const prior      = developmentAttempts.get      (attemptKey                             ) ;
      if (prior && latestDevelopmentAttempts.get(workKey) !== attemptKey) throw new Error("superseded_development_attempt");
      if (prior && !["selected", "running"].includes(prior.status) && prior.status !== stage.status) throw new Error("settled_development_attempt");
      if (prior?.status === "running" && stage.status === "selected") throw new Error("reversed_development_attempt");
      const eventId = prior?.eventId ?? (["selected", "running"].includes(stage.status) ? `www-chat-${randomUUID()}` : null);
      developmentAttempts.set(attemptKey, { status: stage.status, eventId, observed: prior?.observed ?? false });
      latestDevelopmentAttempts.set(workKey, attemptKey);
      declaredDevelopmentWorks.add(stage.workId);
      if (prior?.status !== stage.status) publish({ kind: "notification", method: "www/developmentStage", params: { threadId: activeThreadId, turnId, source: "role_declaration", ...stage } });
      return "공개 역할 선언을 관측했습니다. 하네스 실행·검증·업무 수용은 이 선언으로 확인하지 않습니다."
        + (eventId ? ` 현재 시도 실행 ID: ${eventId}` : "");
    }

    developmentQueue = developmentQueue.then(async () => {
      let success = false                                                                               ;
      let message = "관측 요청을 수용하지 않았습니다. 현재 연결·작업 UUID·공개 입력 형식을 확인하세요." ;
      try {
        const pending = plan && options.pendingPlanSteer();
        if (pending) await pending;
        if (!turnId || (!stage && !plan && !observation && !todo) || !valid() || !params || (params.namespace !== undefined && params.namespace !== null)
          || typeof params.callId !== "string" || !params.callId || params.callId.length > 200) throw new Error("invalid_development_observation");
        const callKey   = JSON            .stringify([expected.selectionEpoch, connectionGeneration, params.callId]) ;
        const signature = JSON            .stringify([turnId, params.tool, todo ?? stage ?? plan ?? observation]           ) ;
        const calls = developmentCalls;
        const priorCall = calls.get      (callKey                                                       ) ;
        if (priorCall) {
          if (priorCall.signature !== signature) throw new Error("reused_development_call");
          message = priorCall.message;
        } else if (todo) {
          publish({ kind: "notification", method: "www/todoPublished", params: { threadId: activeThreadId, turnId, items: todo } });
          message = "사용자 공개 할 일 목록을 현재 턴에 반영했습니다." ;
        } else if (plan) {
          if (ambiguousPlan()) {
            publish({ kind: "notification", method: "www/planAmbiguous", params: { threadId: activeThreadId, turnId, source: "work_document", reason: undefined } });
            message = "현재 턴의 작업 UUID를 하나로 정할 수 없어 계획을 연결하지 않았습니다.";
            throw new Error("ambiguous_plan_work");
          }
          if (!requestedDevelopmentWorks.has(plan.workId)) {
            message = "현재 턴에서 사용자가 /plan으로 지정한 작업 UUID가 필요합니다.";
            throw new Error("unlinked_plan_work");
          }
          const result = await project.readPlan(plan.workId, plan.sha256)
            .catch(() => ({ ...plan, path: null, status: "failed" as const, content: null }));
          if (!valid()) throw new Error("stale_plan_link");
          publish({ kind: "notification", method: "www/planLinked", params: { threadId: activeThreadId, turnId, source: "work_document", ...result } });
          message = planMessage(result.status);
        } else if (observation) {
          message = await recordHarness(observation, turnId);
        } else if (stage) {
          message = await recordStage(stage, turnId);
        }
        if (!priorCall) calls.set(callKey, { signature, message });
        success = true;
      } catch { /* 거부한 입력은 관측 사건으로 게시하지 않는다. */ }
      await call.respond(success, message);
    }).catch((error: unknown) => { console.warn("단계 관측 응답 전송 실패", String(error)); });
  }


  return { observe, startTurn, acceptSteer, hasNewPlan: (ids: readonly string[]) => ids.some(id => !requestedDevelopmentWorks.has(id)) };
}
