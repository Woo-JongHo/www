/**
 * @architecture arch.chat.activity.view
 * @implements RESP-CHAT-ACTIVITY-VIEW
 */
import type { AgentOverviewProjection } from "../model/agent-overview";
import type { ActivityStatus } from "../model/native-activity";

function requestState(status: ActivityStatus): string {
  switch (status) {
    case "pending": return "대기";
    case "running": return "진행 중";
    case "completed": return "요청 완료";
    case "failed": return "실패";
    case "blocked": return "승인 대기";
    case "interrupted": return "중단";
    default: return "결과 미확인";
  }
}

const agentStates = {
  pending: "시작 대기",
  running: "진행 중",
  completed: "완료",
  failed: "실패",
  interrupted: "중단",
  unknown: "결과 미확인",
};
const declarationStates = {
  selected: "선택 선언", running: "진행 선언", completed: "완료 선언", failed: "실패 선언", interrupted: "중단 선언",
};
const planDocumentStates = {
  available: "연결 당시 문서",
  missing: "계획 문서 없음",
  failed: "계획 문서 읽기 실패",
  changed: "문서 버전 변경 · 다시 연결 필요",
};

function planState(status: AgentOverviewProjection["plan"][number]["status"]): string {
  return status === "completed" ? "완료" : status === "inProgress" ? "진행 중" : "대기";
}

function PlanChildren({ children, parentIndex }: { children: NonNullable<AgentOverviewProjection["plan"][number]["children"]>; parentIndex: number }) {
  return <ol className="ao-plan-children">{children.map((child, childIndex) => <li key={`${parentIndex}:${childIndex}:${child.step}`} data-testid="agent-plan-child" data-parent-plan-index={parentIndex} data-plan-child-index={childIndex} data-plan-status={child.status} className={`ao-plan-child ao-plan-${child.status}`}>
    <span className="ao-plan-mark" aria-hidden="true">{child.status === "completed" ? "✓" : child.status === "inProgress" ? "●" : "○"}</span>
    <span>{child.step}<small>{planState(child.status)}</small></span>
  </li>)}</ol>;
}

/** 상세 모니터에서만 공개된 단계 관측 근거를 확인한다. */
export function AgentStageEvidence({ projection }: { projection: AgentOverviewProjection }) {
  const observed = projection.skills.filter(skill => skill.basis);
  return observed.length > 0 && <ul className="ao-stage-evidence">
    {observed.map(skill => <li key={skill.id} data-skill-id={skill.id}>
      <strong>{skill.label}</strong> · {skill.declaration ? declarationStates[skill.declaration.status] : skill.selected ? "명시 요청" : "읽기 관측"}
      {!skill.selected && skill.declaration && ["selected", "running"].includes(skill.declaration.status) && " · 현재 상태 미확인"}
      <small>{skill.basis}</small>
    </li>)}
  </ul>;
}

function PublicJudgment({ judgment, activeStep }: { judgment: NonNullable<AgentOverviewProjection["judgment"]>; activeStep?: string }) {
  const label = judgment.source === "reasoningSummary" ? "공개 판단 요약" : "공개 답변";
  const characters = Array.from(judgment.text);
  const preview = characters.slice(0, 480).join("");
  const remainder = characters.slice(480).join("");
  return <section className="ao-judgment" aria-label={label} data-testid="agent-judgment" data-source={judgment.source} aria-busy={judgment.streaming}>
    <div className="ao-section-title"><h4>{label}</h4><span>{activeStep ? "활성 단계 중 수신" : "요청 전체"}{judgment.streaming ? " · 수신 중" : ""}</span></div>
    {activeStep && <p className="ao-progress-context">{activeStep}</p>}
    <p className="ao-progress-prose">{preview}{remainder && "…"}</p>
    {remainder && <details><summary>나머지 {judgment.source === "answer" ? "답변" : "요약"}</summary><p className="ao-progress-prose">{remainder}</p></details>}
    {judgment.truncated && <p className="ao-empty">수신한 요약의 일부가 생략됐습니다.</p>}
  </section>;
}

function visibleOverview(projection: AgentOverviewProjection, sending: boolean, showActivityContext: boolean) {
  const current = sending ? null : projection.current;
  const subagents = current ? projection.subagents.filter(agent => projection.currentSubagentIds.has(agent.id)) : [];
  const plan = current ? projection.plan : [];
  const planDocument = current ? projection.planDocument : null;
  const progress = showActivityContext && current ? projection.progress : null;
  const judgment = showActivityContext && current ? projection.judgment : null;
  const active = current && projection.activePlanIndex !== null ? plan[projection.activePlanIndex] : null;
  const stageJudgment = !projection.planFromTodo && judgment && active && judgment.planIndex === projection.activePlanIndex ? judgment : null;
  const next = active && projection.activePlanIndex !== null ? plan.slice(projection.activePlanIndex + 1).find(step => step.status === "pending") : null;
  const showPlan = current && (projection.planState !== "unprovided" || projection.planFromTodo || planDocument || projection.planAmbiguous || projection.planSteerUncertain);
  const displayedPlanAt = projection.planFromTodo ? projection.todoPublishedAt : projection.nativePlanAt;
  return { current, subagents, plan, planDocument, progress, judgment, active, stageJudgment, next, showPlan, displayedPlanAt };
}

export function AgentOverviewView({ projection, sending, showActivityContext = false }: { projection: AgentOverviewProjection; sending: boolean; showActivityContext?: boolean }) {
  const { current, subagents, plan, planDocument, progress, judgment, active, stageJudgment, next, showPlan, displayedPlanAt } = visibleOverview(projection, sending, showActivityContext);
  const parentPaths = subagents.some(agent => agent.parentId && agent.parentId !== projection.threadId)
    ? new Map(projection.subagents.map(agent => [agent.id, agent.path])) : null;
  return <section className="ao-overview na-monitor" aria-label="작업 개요" data-testid="agent-overview">
      {showActivityContext && <><div className="na-section-heading"><h3>현재 요청</h3>
        {current && <span>{current.historical ? "복원된 이력" : requestState(current.status)}</span>}
      </div>
      <p className="ao-request-title">{sending ? "전송 중" : current?.title ?? "요청 대기 중"}</p>
      {progress && <section className="ao-progress" aria-label="진행 상황" data-testid="agent-progress" data-plan-index={progress.planIndex}>
        <div className="ao-section-title"><h4>{progress.source === "commentary" ? "최근 진행" : "계획 설명"}</h4>
          {progress.planIndex === null && <span>계획 미연결</span>}
        </div>
        <p className="ao-progress-prose">{progress.text}</p>
      </section>}</>}
      {!sending && !showPlan && <p className="ao-empty" role="status">
        {current && projection.currentTurnStartMissing
          ? "현재 요청의 기록이 일부만 남아 할 일을 확인할 수 없습니다."
          : "아직 받은 할 일이 없습니다."}
      </p>}
      {showPlan && <section className="ao-plan" aria-label="할 일" data-testid="agent-plan">
        <div className="ao-section-title"><h4>할 일</h4>{projection.planFromDocument && <span>연결한 계획 문서</span>}{projection.planFromTodo && <span>공개 할 일</span>}
          {displayedPlanAt && <span>수신 <time dateTime={displayedPlanAt}>{displayedPlanAt}</time></span>}
        </div>
        {projection.planState === "empty" && <p className="ao-empty">받은 계획에 항목이 없습니다.</p>}
        {plan.length > 0 && <ol>{plan.map((step, index) => {
          const expandable = projection.planFromTodo && (!!step.description || !!step.children?.length);
          const todoScope = expandable ? `${projection.threadId ?? ""}:${current?.turnId ?? ""}:${projection.todoPublishedAt ?? ""}:${index}:${JSON.stringify([step.description ?? null, step.children ?? null])}` : undefined;
          return <li key={`${index}:${step.step}`} data-plan-index={index} data-plan-status={step.status} className={`ao-plan-${step.status}`} aria-current={projection.activePlanIndex === index ? "step" : undefined}>
            <span className="ao-plan-mark" aria-hidden="true">{step.status === "completed" ? "✓" : step.status === "inProgress" ? "●" : "○"}</span>
            <div className="ao-plan-copy">{expandable ? <details key={todoScope} className="ao-plan-details" data-todo-scope={todoScope}>
              <summary data-testid="agent-plan-toggle"><span>{step.step}</span><small>{planState(step.status)}</small></summary>
              {step.description && <p className="ao-plan-detail" data-testid="agent-plan-detail">{step.description}</p>}
              {step.children && <PlanChildren children={step.children} parentIndex={index}/>}
            </details> : <>{step.step}<small>{planState(step.status)}</small>{step.children && <PlanChildren children={step.children} parentIndex={index}/>}</>}
            </div>
          </li>;
        })}</ol>}
        {projection.planState === "invalid" && <p className="ao-empty">계획 자료 해석 실패</p>}
        {current && projection.planAmbiguous && <p className="ao-empty" data-testid="agent-plan-ambiguous">현재 턴에 여러 작업이 연결되어 계획 문서를 특정할 수 없습니다.</p>}
        {current && projection.planSteerUncertain && !projection.planAmbiguous && <p className="ao-empty" data-testid="agent-plan-uncertain">추가 지시가 접수됐는지 확인할 수 없어 현재 계획 문서를 특정할 수 없습니다.</p>}
        {planDocument && <div className="ao-plan-document" data-testid="agent-plan-document" data-document-status={planDocument.status}>
          <p>계획 문서 · {planDocumentStates[planDocument.status]}</p>
          {planDocument.path && <p>{planDocument.path}</p>}
          <p>확인 시각 <time dateTime={planDocument.at}>{planDocument.at}</time></p>
          {planDocument.content !== null && <details>
            <summary>확인한 문서 원문</summary>
            <p>SHA-256 <code>{planDocument.sha256}</code></p>
            <pre>{planDocument.content}</pre>
          </details>}
        </div>}
      </section>}
      {next && <p className="ao-next-step" data-testid="agent-next-step"><strong>다음 계획 항목</strong> {next.step}</p>}
      {judgment && <PublicJudgment key={judgment.id} judgment={judgment} activeStep={stageJudgment ? active?.step : undefined}/>}
      {subagents.length > 0 && <section className="ao-subagents" aria-label="하위 작업"><div className="ao-section-title"><h4>하위 작업</h4><span>{subagents.length}개</span></div>
        <ul data-testid="subagent-list">{subagents.map((agent) => <li key={agent.id} data-agent-id={agent.id} data-agent-status={agent.status} className={`ao-subagent ao-agent-${agent.status}`}>
          <div className="ao-subagent-heading"><span className="ao-agent-light" aria-hidden="true">{agent.status === "completed" ? "✓" : ""}</span><strong title={agent.id}>{agent.path || agent.id}</strong><span className="ao-subagent-state">{agentStates[agent.status]}</span></div>
          {agent.parentId && <p className="ao-agent-parent">부모 {agent.parentId === projection.threadId ? "WWW Agent" : parentPaths?.get(agent.parentId) ?? agent.parentId}</p>}
          {agent.historical && <p className="ao-agent-parent">복원된 이력</p>}
          {agent.model && <p className="ao-agent-model">모델 {agent.model}</p>}
          {agent.message && <p className="ao-agent-message">{agent.message}</p>}
        </li>)}</ul>
      </section>}
    </section>;
}
