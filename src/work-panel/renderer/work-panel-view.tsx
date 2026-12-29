/**
 * @moduleApi
 * @architecture arch.chat.work.panel
 * @implements RESP-HARNESS-WORK-PANEL
 */
import type { WorkPanelSnapshot } from "../model/work-panel";

const applicability = { current: "현재", stale: "재검증 필요", missing: "검증 없음", unassessed: "현재성 미확인" } as const;

export function WorkPanelView({ panel }: { panel: WorkPanelSnapshot | null }) {
  if (!panel) return <section className="work-panel" aria-label="하네스 작업" data-testid="work-panel"><h3>하네스 작업</h3><p>현재 대화에 연결한 작업이 없습니다. <code>/plan &lt;작업 UUID&gt;</code>로 연결하세요.</p></section>;
  if (panel.state !== "available" || !panel.detail) return <section className="work-panel" aria-label="하네스 작업" data-testid="work-panel" data-state={panel.state}><h3>하네스 작업</h3><p role="status">{panel.reason ?? "작업 상태를 확인하지 못했습니다. 이전 작업을 추정해 표시하지 않습니다."}</p></section>;
  const work = panel.detail;
  return <section className="work-panel" aria-label="하네스 작업" data-testid="work-panel" data-state="available" data-work-id={work.workId} data-work-digest={work.digest}>
    <div className="work-panel-heading"><h3>하네스 작업</h3><span>{work.status}</span></div>
    <p className="work-panel-title">{work.title}</p>
    <dl><div><dt>다음 행동</dt><dd>{work.nextAction ?? "기록 없음"}</dd></div><div><dt>현재 작업</dt><dd>{work.currentTaskId ?? "명시되지 않음"}</dd></div><div><dt>차단 사유</dt><dd>{work.blockedReason ?? "없음"}</dd></div></dl>
    <section><h4>계획</h4>{work.plan.length ? <ol>{work.plan.map(unit => <li key={unit.taskId} data-current={unit.taskId === work.currentTaskId || undefined}><strong>{unit.taskId}</strong><span>{unit.goal}{unit.taskId === work.currentTaskId ? " (현재 작업)" : ""}</span><small>선행: {unit.dependencies.join(", ") || "없음"} · 기준: {unit.criterionIds.join(", ")}</small></li>)}</ol> : work.planExcerpt ? <p className="work-panel-plan-excerpt">{work.planExcerpt}</p> : <p>기록된 계획이 없습니다.</p>}</section>
    <p className="work-panel-note">확인 시각 <time dateTime={panel.capturedAt}>{panel.capturedAt}</time></p>
  </section>;
}

export function workVerificationComplete(panel: WorkPanelSnapshot | null): boolean {
  const work = panel?.state === "available" ? panel.detail : null;
  const required = work?.criteria.filter(item => item.required) ?? [];
  return !panel?.verificationPending && work?.status === "done" && !!work.verification?.currentRunIds.length
    && required.length > 0 && required.every(item => item.result === "passed" && item.applicability?.status === "current");
}

const criterionLabels = { passed: "통과", failed: "실패", unverified: "미검증", blocked: "차단" } as const;

export function WorkPanelVerification({ panel, onOpenEvidence, verificationPending = false }: {
  panel: WorkPanelSnapshot | null;
  verificationPending?: boolean;
  onOpenEvidence?: (workId: string, trigger: HTMLButtonElement) => void;
}) {
  const work = panel?.state === "available" ? panel.detail : null;
  const checking = verificationPending || panel?.verificationPending === true;
  const complete = !checking && workVerificationComplete(panel);
  return <section className="work-panel work-panel-verification" aria-label="고정 검증" tabIndex={0} data-testid="work-panel-verification">
    <h3>검증</h3>
    {work && checking && <p role="status">검증 현재성 확인 중</p>}
    {work?.verification?.runs.length ? onOpenEvidence && <button type="button" className="na-test-output"
      data-testid={complete ? "work-verification-complete" : "work-verification-history-open"}
      onClick={event => onOpenEvidence(work.workId, event.currentTarget)}>
      {complete ? "테스트 검증 완료" : "작업 검증 이력"}
    </button> : null}
    {panel?.state === "available" && panel.detail ? <ul>{panel.detail.criteria.map(item =>
      <li key={item.id} title={item.description} data-criterion-id={item.id} data-applicability={checking ? "unassessed" : (item.applicability?.status ?? "unassessed")}>
        <strong>{item.id}</strong><span>{criterionLabels[item.result]} · {!checking && item.applicability ? applicability[item.applicability.status] : "현재성 미확인"}</span>
        {!checking && item.applicability?.reasons.length ? <small>{item.applicability.reasons.join(" · ")}</small> : null}
      </li>)}</ul> : <p>{panel ? "검증 상태 미확인" : "연결된 작업 없음"}</p>}
  </section>;
}
