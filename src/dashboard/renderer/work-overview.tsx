/**
 * @architecture arch.chat.workspace
 * @implements RESP-CHAT-WORKSPACE
 */
import { useRef } from "react";
import { Dependencies } from "./work-flow";
import { summarizeWork } from "./work-model";
import type { WorkViewProps } from "./work-navigation";

const labels: Record<string, string> = {
  done: "완료", running: "실행 중", current: "현재 단계", pending: "대기", awaiting_fix: "수정 대기",
  failed: "실패", blocked: "차단", adopted: "채택", proposed: "검토 대기",
};
const results = [["passed", "통과"], ["failed", "실패"], ["not_run", "미실행"], ["blocked", "차단"], ["unknown", "판정 보류"]] as const;

export function WorkOverview(props: WorkViewProps) {
  const { snapshot, detail, navigate, openChat, refresh } = props;
  const summary = summarizeWork(snapshot);
  const { action, failed, total, unresolved } = summary;
  const plan = useRef<HTMLDetailsElement>(null);
  const running = snapshot.cases.filter(item => item.running);
  const failures = snapshot.cases.filter(item => item.result === "failed");
  const primary = failures.find(item => item.id === action.targetId) ?? failures[0];
  const decisions = snapshot.decisions.filter(item => item.status === "proposed" || item.status === "adopted");
  const handoffs = snapshot.events.filter(event => ["handoff", "fix_requested", "handoff_rejected"].includes(event.type));
  const agents = snapshot.agents.length <= 6 ? snapshot.agents : [...snapshot.agents].sort((a, b) => Number(["blocked", "failed"].includes(b.status)) - Number(["blocked", "failed"].includes(a.status)));
  const act = () => {
    const id = action.targetId ?? undefined;
    switch (action.kind) {
      case "sync": return refresh();
      case "approval": return id ? navigate({ view: "decision", decisionId: id, version: action.version }) : openChat();
      case "failure": return navigate({ view: "test", status: "failed" });
      case "agent":
      case "running": return navigate(snapshot.events.some(item => item.id === id) ? { view: "flow", eventId: id } : { view: "flow", runId: id });
      case "missing":
        if (id) return navigate({ view: "test", caseId: id });
        if (plan.current) { plan.current.open = true; plan.current.querySelector("summary")?.focus(); }
        return;
      case "review": return navigate({ view: "test" });
    }
  };
  return <div className="ww-overview">
    <details className="ww-plan" ref={plan}>
      <summary><span className="ww-kicker">PLAN</span> {snapshot.goal}</summary>
      <p className="ww-id">{snapshot.projectId} / {snapshot.workId} · {snapshot.revision}</p>
      <h3>완료 조건과 근거</h3>
      {!detail.criteria.length && <p>등록된 완료 조건이 없습니다. 계획에 검증할 조건을 추가하세요.</p>}
      {detail.criteria.map(item => <button key={item.id} className="ww-row" onClick={() => navigate({ view: "test", caseId: item.id })}>
        <span>{item.description}</span><small>근거 {item.evidenceCount}건 ↗</small></button>)}
      {detail.documents.map(doc => <details key={doc.kind}><summary>{doc.path}</summary><pre>{doc.content ?? doc.message ?? "원문이 없습니다."}</pre></details>)}
    </details>
    <section className="ww-action" data-kind={action.kind} aria-label="다음 행동">
      <div><div className="ww-kicker">{action.owner || "담당 미지정"} · {snapshot.nextAction || "다음 행동"}</div>
        <h2>{action.title}</h2>
        {action.kind === "failure" && <p>{primary?.title}{primary?.actual && <> · 실제 {primary.actual.slice(0, 100)}</>}</p>}
        {!!running.length && <p role="status">{running.length}건 재실행 중 · 이전 결과 유지</p>}
        {unresolved > 1 && <small>그 외 미해결 {unresolved - 1}건</small>}
      </div>
      <button className="ww-btn ww-primary" onClick={act}>{action.kind === "failure" ? "실패 " + failed + "건 보기" : action.label} ↗</button>
    </section>
    <section className="ww-card ww-progress">
      <button className="ww-section" onClick={() => navigate({ view: "flow" })}><span className="ww-kicker">PROGRESS</span> 작업 흐름 ↗</button>
      {agents.length <= 6 && snapshot.dependencies.length > 0 ? <div className="wf ww-mini-flow">
        <Dependencies {...props} compact/>
      </div> : agents.length ? <div className="ww-nodes">{agents.slice(0, 6).map(agent =>
        <button key={agent.id} data-state={agent.status} onClick={() => navigate({ view: "flow", runId: agent.id })}>
          <span className="ww-state">{labels[agent.status] ?? agent.status}</span>
          <strong>{agent.owner || agent.id}</strong><span>{agent.task}</span>
        </button>)}</div> : <p className="ww-muted">{snapshot.owner} · 등록된 실행 단계가 없습니다.</p>}
      {agents.length > 6 && <button className="ww-btn" onClick={() => navigate({ view: "flow" })}>전체 {agents.length}개 · 실패 및 차단 {agents.filter(agent => ["failed", "blocked"].includes(agent.status)).length}개</button>}
      {handoffs.slice(-3).map(event => <button className="ww-btn" key={event.id} onClick={() => navigate({ view: "flow", eventId: event.id })}>
        {event.type === "fix_requested" ? "수정 요청" : event.type === "handoff_rejected" ? "인계 거절" : "전달"} · {event.subject}</button>)}
    </section>
    <div className="ww-pair">
      <section className="ww-card">
        <button className="ww-section" onClick={() => navigate({ view: "decision" })}><span className="ww-kicker">DECISION</span> 결정 {decisions.length} ↗</button>
        {detail.decisionError ? <p role="alert">{detail.decisionError} <button className="ww-btn" onClick={refresh}>다시 조회</button></p>
          : !decisions.length && <p className="ww-muted">검토 대기 중이거나 채택된 결정이 없습니다.</p>}
        {decisions.slice(0, 5).map(item => <button className="ww-row" key={item.id + ":" + item.version}
          onClick={() => navigate({ view: "decision", decisionId: item.id, version: item.version })}>
          <span><small>{item.id} · v{item.version}</small>{item.title}</span><span className="ww-chip" data-state={item.status}>{labels[item.status]}</span>
        </button>)}
      </section>
      <section className="ww-card">
        <button className="ww-section" onClick={() => navigate({ view: "test" })}><span className="ww-kicker">TEST</span> 검증 명세 {total} ↗</button>
        {!total ? <p className="ww-muted">명세 없음</p> : <>
          <div className="ww-bar" aria-hidden="true">{results.map(([key]) => summary[key] > 0 && <span key={key} data-state={key} style={{ flex: summary[key] }}/>)}</div>
          <div className="ww-legend">{results.map(([key, label]) => (!["blocked", "unknown"].includes(key) || summary[key] > 0) && <button key={key} data-state={key}
            onClick={() => navigate({ view: "test", status: key })}>{label} {summary[key]}</button>)}</div>
          {failures.slice(0, 4).map(item => <button className="ww-row" key={item.id} onClick={() => navigate({ view: "test", caseId: item.id, status: "failed" })}>
            <span><small>{item.id}</small>{item.title}</span><span className="ww-chip" data-state="failed">실패</span></button>)}
        </>}
      </section>
    </div>
  </div>;
}
