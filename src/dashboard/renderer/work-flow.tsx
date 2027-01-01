/**
 * 실행 의존성, 전달 근거와 시간별 기록을 같은 작업에서 탐색한다.
 * @moduleApi
 * @architecture arch.chat.workspace
 * @implements RESP-CHAT-WORKSPACE
 */
import type { WorkEvent, WorkSnapshot } from "./work-model";
import type { WorkRoute, WorkViewProps } from "./work-navigation";

type FlowProps = Pick<WorkViewProps, "snapshot" | "route" | "navigate" | "update"> & Partial<Pick<WorkViewProps, "openChat">>;
const labels = new Map(Object.entries({
  adopted: "채택", proposed: "제안", draft: "초안", superseded: "대체", rejected: "기각", review_requested: "검토 요청",
  handoff: "인계", fix_requested: "수정 요청", handoff_rejected: "인계 거절", acknowledged: "수신 확인",
  failed: "실패", passed: "통과", blocked: "차단", done: "완료", awaiting_fix: "수정 대기", ready: "준비",
  running: "실행 중", in_progress: "진행 중", started: "시작", pending: "대기", waiting: "대기", cancelled: "취소",
  verifying: "검증 중", current: "현재 작업", unknown: "상태 미상", not_run: "미실행", planned: "계획", unverified: "미검증"
}));
const label = (value: string) => labels.get(value) ?? value;
const isHandoff = (event: WorkEvent) => ["handoff", "fix_requested", "handoff_rejected", "acknowledged"].includes(event.type);
const stamp = new Intl.DateTimeFormat("ko-KR", { dateStyle: "short", timeStyle: "medium", hourCycle: "h23" });
const clock = (value: string) => Number.isFinite(Date.parse(value)) ? stamp.format(Date.parse(value)) : "시각 미상";

function participants(event: WorkEvent) {
  const pair = isHandoff(event) ? event.subject.split(" → ") : [];
  return [event.role, event.from ?? pair[0], event.to ?? pair[1]].filter((name): name is string => !!name);
}

function receipt(event: WorkEvent) {
  if (event.rejectedReason || event.type === "handoff_rejected") return "인계 거절 · " + (event.rejectedReason || "사유 미기록");
  if (event.acknowledgedAt) return "수신 확인 · " + clock(event.acknowledgedAt);
  return event.type === "acknowledged" ? "수신 확인" : "수신 확인 기록 없음";
}

export function eventTarget(snapshot: WorkSnapshot, event: WorkEvent): WorkRoute {
  if (isHandoff(event)) return { view: "flow", eventId: event.id };
  if (!event.runId && snapshot.decisions.some(item => item.id === event.subject)) {
    return { view: "decision", decisionId: event.subject, version: event.version };
  }
  const caseId = event.criterionIds?.length === 1 ? event.criterionIds[0] : event.runId ? undefined : event.subject;
  if (snapshot.cases.some(item => item.id === caseId)) return { view: "test", caseId, runId: event.runId };
  return { view: "timeline", eventId: event.id };
}

function EventDetail({ event, snapshot, navigate, openChat }: Pick<FlowProps, "snapshot" | "navigate" | "openChat"> & { event: WorkEvent }) {
  const previous = snapshot.events.find(item => item.id === event.previousId || item.runId && item.runId === event.previousId);
  const run = event.runId && snapshot.cases.find(item => item.runs.some(run => run.id === event.runId))?.runs.find(item => item.id === event.runId);
  return <section className="wf-detail" aria-label="선택한 기록">
    <strong>{label(event.type)} · {event.subject}</strong>
    <span>{clock(event.at)} · {event.runId || event.id}</span>
    {event.messageId && openChat && <button className="ww-btn" onClick={() => openChat(event.messageId)}>요청 원문 열기 ↗</button>}
    {event.endedAt && <span>종료 {clock(event.endedAt)}</span>}
    {isHandoff(event) && <>
      <span>송신 → 수신　{event.from ? event.from + " → " + (event.to || "수신자 미확인") : event.subject}</span>
      <span>{receipt(event)}</span>
    </>}
    {(event.artifact || isHandoff(event)) && <span>산출물 · {event.artifact || "참조 없음"}</span>}
    {run && <span>{run.name} · {label(run.result)} · {run.executionError || run.evidenceIssues.join(" · ") || run.sourceHead || run.sourceDigest}</span>}
    {event.previousId && (previous
      ? <button className="ww-btn" onClick={() => navigate({ view: "timeline", eventId: previous.id })}>이전 시도 · {event.previousId}</button>
      : <span>이전 시도 {event.previousId}의 기록을 찾을 수 없습니다.</span>)}
    {event.criterionIds?.map(caseId => <button key={caseId} className="ww-btn" onClick={() => navigate({ view: "test", caseId, runId: event.runId })}>{caseId} 결과 열기</button>)}
  </section>;
}

export function Dependencies({ snapshot, route, navigate, compact }: FlowProps & { compact?: boolean }) {
  const { agents, dependencies } = snapshot;
  const parents = new Map(agents.map(agent => [agent.id, new Set<string>()]));
  for (const [from, to] of dependencies) parents.get(to)?.add(from);
  // 순환 관계와 누락된 선행 작업은 임의로 순서를 만들지 않고 목록에 보존한다.
  const positions = new Map<string, { x: number; y: number }>();
  const layers: string[][] = [];
  while (agents.length <= 60 && positions.size < agents.length) {
    const layer = agents.filter(({ id }) => !positions.has(id) && [...parents.get(id)!].every(parent => positions.has(parent)));
    if (!layer.length) break;
    for (const agent of layer) positions.set(agent.id, { x: 20 + layers.length * 232, y: 0 });
    layers.push(layer.map(agent => agent.id));
  }
  const height = Math.max(1, ...layers.map(layer => layer.length)) * 108 + 24;
  layers.forEach(layer => layer.forEach((id, i) => {
    positions.get(id)!.y = (height - layer.length * 108) / 2 + i * 108 + 10;
  }));
  const graph = positions.size === agents.length && agents.length > 0;
  function node({ id, owner, task, status }: WorkSnapshot["agents"][number], chart: boolean) {
    const point = positions.get(id);
    return <button key={id} className="wf-node" data-state={status} aria-pressed={id === route.runId}
      style={chart && point ? { left: point.x, top: point.y } : undefined}
      onClick={() => navigate({ view: "flow", runId: id })}>
      <strong>{id}</strong><small>{label(status)}</small>
      <span>{owner && owner !== id ? owner + " · " : ""}{task}</span>
      {!chart && <span>선행 · {[...parents.get(id)!].join(", ") || "없음"}</span>}
    </button>;
  }
  return <>
    {!compact && <div className="wf-title"><h3>실행 의존성</h3><span>{agents.length}개 작업 · 점선은 선행 조건입니다.</span></div>}
    {!agents.length && <p>등록된 실행이나 계획이 없습니다.</p>}
    {graph && <div className="wf-graph"><div style={{ width: layers.length * 232 - 12, height }}>
      <svg width="100%" height="100%" aria-hidden="true">
        {dependencies.map(([from, to], index) => {
          const a = positions.get(from);
          const b = positions.get(to);
          if (!a || !b) return null;
          const x = a.x + 180, y = a.y + 44, end = b.y + 44;
          return <g key={index}>
            <path d={`M${x},${y} C${x + 32},${y} ${b.x - 32},${end} ${b.x - 5},${end}`} strokeDasharray="4 4"/>
            <path d={`M${b.x - 9},${end - 4} l5,4 -5,4`}/>
          </g>;
        })}
      </svg>
      {agents.map(agent => node(agent, true))}
    </div></div>}
    {compact && graph && <div className="wf-compact-list wf-list">{agents.map(agent => node(agent, false))}</div>}
    {(!compact || !graph) && !!agents.length && <details open={!graph || undefined}><summary>실행과 선행 조건 목록</summary>
      <div className="wf-list">{agents.map(agent => node(agent, false))}</div>
    </details>}
  </>;
}

function Timeline({ snapshot, route, navigate, update }: FlowProps) {
  const { events } = snapshot;
  const roles = [...new Set(events.flatMap(participants))];
  const types = [...new Set(events.map(event => event.type))];
  const start = route.from ? Date.parse(route.from) : -Infinity;
  const end = route.to ? Date.parse(route.to) + 59999 : Infinity;
  const rows = events.flatMap(event => {
    if (route.role && !participants(event).includes(route.role) || route.status && event.type !== route.status) return [];
    const at = Date.parse(event.at);
    const finish = Date.parse(event.endedAt || "");
    const until = finish >= at ? finish : at;
    if (!Number.isFinite(at) && (route.from || route.to) || until < start || at > end || start > end) return [];
    return [{ event, at, until }];
  }).sort((a, b) => (Number.isFinite(a.at) ? a.at : Infinity) - (Number.isFinite(b.at) ? b.at : Infinity) || a.event.seq - b.event.seq);
  const first = rows[0]?.at;
  const last = rows.reduce((max, row) => row.until > max ? row.until : max, first);
  const span = last - first || 1;
  return <>
    <div className="wf-title"><h3>시간순 기록</h3><span>현지 시각 · {rows.length} / {events.length}건</span></div>
    <div className="wf-filters">
      <label>시작<input type="datetime-local" value={route.from || ""} onChange={e => update({ from: e.target.value })}/></label>
      <label>종료<input type="datetime-local" value={route.to || ""} onChange={e => update({ to: e.target.value })}/></label>
      <label>역할<select value={route.role || ""} onChange={e => update({ role: e.target.value })}><option value="">모든 역할</option>
        {roles.map(role => <option key={role}>{role}</option>)}</select></label>
      <label>종류<select value={route.status || ""} onChange={e => update({ status: e.target.value })}><option value="">모든 종류</option>
        {types.map(type => <option key={type} value={type}>{label(type)}</option>)}</select></label>
      <button className="ww-btn" onClick={() => update({ from: "", to: "", role: "", status: "" })}>초기화</button>
    </div>
    {start > end ? <p role="alert">종료 시각을 시작 시각 이후로 설정하세요.</p> :
      !rows.length && <p>{events.length ? "조건에 맞는 기록이 없습니다." : "기록된 이벤트가 없습니다."}</p>}
    {Number.isFinite(first) && <div className="wf-scale"><span>{stamp.format(first)}</span><span>{stamp.format(last)}</span></div>}
    <ol className="wf-events">
      {rows.map(({ event, at, until }) => <li key={event.id}>
        <button data-state={event.type} aria-pressed={event.id === route.eventId} onClick={() => {
          const target = eventTarget(snapshot, event);
          navigate(target.view === "timeline" ? { ...route, eventId: event.id } : target);
        }}>
          <span><b>{label(event.type)}</b> {event.role && event.role + " · "}{event.subject}
            <small>{clock(event.at)}{until > at ? " – " + stamp.format(until) : event.runId || event.type === "started" ? " · 종료 시각 미상" : ""}</small></span>
          <span className="wf-track" aria-hidden="true">{Number.isFinite(at) && <i style={{ left: (at - first) / span * 100 + "%", width: (until - at) / span * 100 + "%" }}/>}</span>
        </button>
      </li>)}
    </ol>
  </>;
}

export function WorkFlow(props: FlowProps) {
  const { snapshot, route, navigate, update } = props;
  const agent = snapshot.agents.find(item => item.id === route.runId);
  const event = snapshot.events.find(item => item.id === route.eventId);
  const handoffs = snapshot.events.filter(isHandoff);
  return <section className="ww-card wf">
    {((route.runId && !agent) || (route.eventId && !event)) && <p role="status">선택한 기록을 현재 작업에서 찾을 수 없습니다. <button className="ww-btn" onClick={() => update({ runId: undefined, eventId: undefined })}>목록으로</button></p>}
    {event && <EventDetail event={event} snapshot={snapshot} navigate={navigate} openChat={props.openChat}/>}
    {agent && <div className="wf-detail"><strong>{agent.id} · {label(agent.status)}</strong>
      <span>{agent.task}</span>{agent.owner && <span>담당 · {agent.owner}</span>}
      {agent.criterionIds.map(caseId => <button key={caseId} className="ww-btn" onClick={() => navigate({ view: "test", caseId })}>{caseId} 검증 열기</button>)}
    </div>}
    {route.view === "timeline" ? <Timeline {...props}/> : <>
      <Dependencies {...props}/>
      <div className="wf-title"><h3>전달 기록</h3><span>{handoffs.length}건</span></div>
      {!handoffs.length && <p>실제 인계나 수정 요청 기록이 없습니다.</p>}
      <ol className="wf-events">{handoffs.map(item => <li key={item.id}>
        <button aria-pressed={item.id === route.eventId} data-state={item.type} onClick={() => navigate({ view: "flow", eventId: item.id })}>
          <span><b>{label(item.type)}</b> {item.subject}<small>{clock(item.at)}</small></span>
          <span>{receipt(item)}{item.artifact && " · " + item.artifact}</span>
        </button>
      </li>)}</ol>
    </>}
  </section>;
}
