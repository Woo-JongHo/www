/**
 * @architecture arch.chat.activity.projection
 * @implements RESP-CHAT-ACTIVITY-PROJECTION
 */
import type { ActivityTurn } from "../native-activity";
import type { AppEvent } from "../../../contracts/model/events";
import { parseWwwDevelopmentStage, parseWwwHarnessAttempt, parseWwwPlanSnapshot, type WwwDevelopmentStage, type WwwPlanSnapshot } from "../www-activity";

export const WWW_AGENT_SKILLS = [
  { id: "www-spec", name: "spec", label: "명세" },
  { id: "www-design", name: "design", label: "설계" },
  { id: "www-build", name: "build", label: "구현" },
  { id: "www-diagnose", name: "diagnose", label: "진단" },
  { id: "www-verify", name: "verify", label: "검증" },
] as const;

export type SkillId = typeof WWW_AGENT_SKILLS[number]["id"];

/** 1개 턴의 선언과 실행 영수증은 workId, phase, attemptId가 모두 일치할 때만 연결한다. */
export function createStageTracker(current: ActivityTurn | null, historyTruncated: boolean) {
  let stageConnectionState: "unknown" | "available" | "resume_unavailable" | "resume_unconfirmed" | "other_workspace" | "closed" = "unknown";
  const missingConfiguration = historyTruncated ? " · 설정 사건 미보관" : "";
  let stageConnection = `단계 관측 연결 설정 미확인${missingConfiguration} · 외부 개발 세션 미연결`;
  const declarations = new Map<SkillId, WwwDevelopmentStage>();
  const stageAttempts = new Map<string, string>();
  const latestStageAttempts = new Map<string, string>();
  const harnessReceipts = new Map<string, { outcome: "passed" | "failed"; completedAt: string }>();
  const stageWorks = new Set<string>();
  let latestStage: WwwDevelopmentStage | null = null;
  let planDocument: WwwPlanSnapshot | null = null;
  let planAmbiguous = false;
  let planSteerUncertain = false;

  function close() {
    stageConnectionState = "closed";
    stageConnection = "Native 연결 종료 · 단계 관측 미연결 · 마지막 선언의 현재 상태 미확인";
  }

  function configure(data: Record<string, unknown>) {
    if (data.developmentStage === "available" || data.developmentStage === "resume_unavailable" || data.developmentStage === "resume_unconfirmed"
      || data.developmentStage === "other_workspace") stageConnectionState = data.developmentStage;
    stageConnection = data.developmentStage === "available" ? "현재 새 WWW 대화에 역할 선언 도구 연결 · 하네스 실행 미연결"
      : data.developmentStage === "resume_unavailable" ? "복원 대화의 단계 관측 미연결"
      : data.developmentStage === "resume_unconfirmed" ? "복원 대화의 단계 도구 미확인"
      : data.developmentStage === "other_workspace" ? "다른 프로젝트의 단계 관측 미연결" : stageConnection;
  }

  function declareStage(data: Record<string, unknown>) {
    const { threadId: _thread, turnId: _turn, source: _source, ...input } = data;
    const declaration = parseWwwDevelopmentStage(input);
    if (!declaration) return;
    const key = JSON.stringify([declaration.workId, declaration.phase, declaration.attemptId]);
    const prior = stageAttempts.get(key);
    if (prior && latestStageAttempts.get(declaration.workId) !== key) return;
    if (prior && !["selected", "running"].includes(prior)) return;
    if (prior === "running" && declaration.status === "selected") return;
    stageAttempts.set(key, declaration.status);
    latestStageAttempts.set(declaration.workId, key);
    declarations.set(`www-${declaration.phase}`, declaration);
    stageWorks.add(declaration.workId);
    latestStage = declaration;
    if (stageConnectionState === "unknown") stageConnection = `단계 관측 연결 설정 미확인${missingConfiguration} · 현재 턴의 역할 선언 수신 · 하네스 실행 미연결`;
    if (stageConnectionState === "resume_unconfirmed") stageConnection = "복원 대화에서 현재 턴의 역할 선언 수신 · 하네스 실행 미연결";
  }

  function observe(event: AppEvent, data: Record<string, unknown>) {
    if (event.historical || current?.historical || !current) return;
    if (stageConnectionState === "resume_unavailable" || stageConnectionState === "other_workspace" || stageConnectionState === "closed") return;
    if (event.method === "www/developmentStage" && data.source === "role_declaration") {
      declareStage(data);
      return;
    }
    if ((event.method === "www/planLinked" || event.method === "www/planAmbiguous") && data.source === "work_document") {
      if (event.method === "www/planAmbiguous") {
        if (data.reason === "steer_uncertain") planSteerUncertain = true;
        else planAmbiguous = true;
      } else {
        const linked = parseWwwPlanSnapshot(data, event.at);
        if (linked) {
          if (planDocument && planDocument.workId !== linked.workId) planAmbiguous = true;
          planDocument = linked;
        }
      }
      return;
    }
    if (event.method === "www/harnessObserved" && data.source === "workflow_receipt") {
      const attempt = parseWwwHarnessAttempt({ workId: data.workId, phase: data.phase, attemptId: data.attemptId });
      if (!attempt || (data.outcome !== "passed" && data.outcome !== "failed") || typeof data.completedAt !== "string"
        || !Number.isFinite(Date.parse(data.completedAt))) return;
      const key = JSON.stringify([attempt.workId, attempt.phase, attempt.attemptId]);
      if (stageAttempts.has(key) && latestStageAttempts.get(attempt.workId) === key && !harnessReceipts.has(key)) {
        harnessReceipts.set(key, { outcome: data.outcome, completedAt: data.completedAt });
      }
      return;
    }
  }

  function snapshot() {
    const live = current && !current.historical && !current.endedAt && ["running", "pending", "blocked"].includes(current.status);
    const requested = live ? current.entries.filter((entry) => entry.source === "request" && entry.wwwArtifact?.kind === "skill") : [];
    const selectedSkills = WWW_AGENT_SKILLS.filter((skill) => requested.some((entry) => entry.wwwArtifact?.id === skill.id));
    let selectedSkillId = selectedSkills.length === 1 ? selectedSkills[0]?.id ?? null : null;
    let selectionBasis = selectedSkillId ? "구조화된 Skill 요청" : selectedSkills.length > 1 ? "복수 Skill 요청 · 현재 단계 모호" : null;
    if (planDocument && (stageWorks.size > 1 || (stageWorks.size === 1 && !stageWorks.has(planDocument.workId)))) planAmbiguous = true;
    const connectedPlan = planAmbiguous || planSteerUncertain ? null : planDocument;
    const receiptFor = (stage: WwwDevelopmentStage) => {
      const key = JSON.stringify([stage.workId, stage.phase, stage.attemptId]);
      return harnessReceipts.get(key);
    };
    if (latestStage) {
      selectedSkillId = live && stageWorks.size === 1 && ["selected", "running"].includes(latestStage.status) ? `www-${latestStage.phase}` : null;
      const receipt = receiptFor(latestStage);
      selectionBasis = stageWorks.size > 1 ? "복수 작업의 역할 선언 · 현재 단계 모호"
        : receipt ? "역할의 단계 선언 · 하네스 실행 확인" : "역할의 단계 선언 · 하네스 실행 미연결";
      if (receipt && (stageConnectionState === "available" || stageConnectionState === "unknown" || stageConnectionState === "resume_unconfirmed")) {
        stageConnection = "같은 턴의 공식 하네스 영수증 확인 · 업무 수용 미확인";
      }
    }
    const skills = WWW_AGENT_SKILLS.map((skill) => {
      const observations = current?.entries.filter((entry) => entry.wwwArtifact?.id === skill.id && (entry.source === "file_read" || entry.source === "command_reference")) ?? [];
      const declaration = declarations.get(skill.id) ?? null;
      const read = !current?.historical && observations.some(entry => entry.source === "file_read" && entry.status === "completed" && !entry.historical);
      const reading = observations.some((entry) => entry.source === "file_read") ? "구조화된 문서 읽기 관측 · 적용 미확인" : observations.length ? "명령의 문서 참조 · 읽기·적용 미확인" : null;
      const receipt = declaration ? receiptFor(declaration) : undefined;
      const execution = receipt ? `하네스 실행 확인 · ${receipt.outcome === "passed" ? "성공" : "실패"} · ${receipt.completedAt}` : "하네스 실행 미연결";
      const declared = declaration ? `역할의 단계 선언 · ${declaration.workId} · 시도 ${declaration.attemptId} · ${execution} · 업무 수용 미확인` : null;
      const basis = declared ? [declared, reading].filter(Boolean).join(" · ") : skill.id === selectedSkillId ? selectionBasis : reading;
      return { ...skill, observed: observations.length > 0, read, selected: skill.id === selectedSkillId, basis, declaration };
    });
    return { selectedSkillId, selectionBasis, stageConnection, skills, planDocument: connectedPlan, planAmbiguous, planSteerUncertain };
  }

  return { close, configure, observe, snapshot };
}
