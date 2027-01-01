/**
 * @architecture arch.chat.workspace
 * @implements RESP-CHAT-WORKSPACE
 */
import { useEffect, useRef, useState, type FormEvent } from "react";
import type { WorkDecision as Decision, WorkDecisionCommand } from "../../contracts/model/dashboard";
import type { WorkSnapshot } from "./work-model";
import type { WorkRoute, WorkViewProps } from "./work-navigation";

const statuses = {
  proposed: "검토 대기", adopted: "채택", draft: "초안", rejected: "기각", superseded: "대체됨",
};
const results = { passed: "통과", failed: "실패", not_run: "미실행", unknown: "판정 보류", blocked: "차단" };
const actions = { draft: "초안 저장", propose: "검토 요청", adopt: "채택", reject: "기각" };
type Edit = { action: WorkDecisionCommand["action"]; base?: Decision; revision: number; digest: string };
type Row = { work: WorkSnapshot; item: Decision };

function instant(value: string) {
  return Date.parse(value) || 0;
}

export function decisionRows(works: WorkSnapshot[], route: WorkRoute) {
  const query = route.query?.trim().toLocaleLowerCase();
  return works.flatMap(work => work.decisions.filter(item =>
    (!route.status || route.status === item.status) && (!query ||
      [item.id, item.title, item.statement, item.reason, item.problem, item.alternatives, item.impact, item.reviewReason, item.source]
        .some(field => field?.toLocaleLowerCase().includes(query)))
  ).map(item => ({ work, item }))).sort((a, b) =>
    Number(b.item.status === "proposed") - Number(a.item.status === "proposed")
    || instant(b.item.updatedAt) - instant(a.item.updatedAt) || b.item.version - a.item.version);
}

function Status({ item }: { item: Decision }) {
  return <span className="wd-status" data-status={item.status}>{statuses[item.status]}</span>;
}

function decisionTime(item: Decision) {
  return instant(item.updatedAt) ? new Date(item.updatedAt).toLocaleString("ko-KR") : "시각 미확인";
}

function Detail({ work, item, view, edit, readOnly }: Row & {
  view: WorkViewProps; edit(action: Edit["action"]): void; readOnly: string;
}) {
  const { navigate, route, snapshot, openChat, threadId } = view;
  const here = work.workId === snapshot.workId;
  const versions = work.decisions.filter(d => d.id === item.id).sort((a, b) => b.version - a.version);
  const pending = versions.find(d => d.status === "draft" || d.status === "proposed");
  const previous = versions.find(d => d.version === item.previousVersion);
  const linked = work.cases.filter(c => item.criterionIds.includes(c.id));
  const plans = new Set(linked.flatMap(c => c.planIds));
  const source = item.source;
  const otherThread = item.threadId && item.threadId !== threadId;
  return <article className="wd-detail" aria-label="결정 상세" data-decision-id={item.id} data-version={item.version} tabIndex={-1}>
    <div className="wd-bar">
      <span className="wd-ref">{item.id} · v{item.version}</span>
      <Status item={item}/>
      <span className="wd-spacer"/>
      {item.status === "adopted" && (pending
        ? <button className="ww-btn" onClick={() => navigate({...route, workId: work.workId, decisionId: pending.id,
          version: pending.version, status: "", query: ""})}>변경안 v{pending.version} 보기</button>
        : !readOnly && <button className="ww-btn" onClick={() => edit("draft")}>변경 제안</button>)}
      {!readOnly && item.status === "draft" && <button className="ww-btn ww-primary" onClick={() => edit("propose")}>검토 요청</button>}
      {!readOnly && item.status === "proposed" && <>
        <button className="ww-btn" onClick={() => edit("reject")}>기각</button>
        <button className="ww-btn ww-primary" onClick={() => edit("adopt")}>채택</button>
      </>}
    </div>
    <h2>{item.title}</h2>
    <div className="wd-byline">
      <span>제안자 {item.proposer || "미기록"}</span>
      {item.reviewer && <span>결정권자 {item.reviewer}</span>}
      <span>변경 {decisionTime(item)}</span>
      {item.adoptedAt && instant(item.adoptedAt) !== 0 && <span>채택 {new Date(item.adoptedAt).toLocaleString("ko-KR")}</span>}
    </div>
    {readOnly && <p className="ww-muted">{readOnly}</p>}
    {item.problem && <><h3>문제</h3><p>{item.problem}</p></>}
    {previous && <><h3>이전 문장 · v{previous.version}</h3><p className="ww-muted">{previous.statement}</p></>}
    <h3>{item.status === "adopted" || item.status === "superseded" ? "채택 문장" : "제안 문장"}</h3>
    <p className="wd-statement">{item.statement || "문장 미기록"}</p>
    <h3>선택 근거</h3><p>{item.reason || "근거 미기록"}</p>
    {item.reviewReason && <><h3>{item.status === "rejected" ? "기각 사유" : "검토 기록"}</h3><p>{item.reviewReason}</p></>}
    {item.alternatives && <><h3>검토한 대안과 기각 이유</h3><p>{item.alternatives}</p></>}
    {item.impact && <><h3>영향 범위</h3><p>{item.impact}</p></>}
    <div className="wd-source">
      {!source ? <span>연결된 출처 메시지가 없습니다.</span> : otherThread
        ? <span>다른 대화의 메시지입니다. 원래 대화에서 열어 주세요. · {source}</span>
        : <button className="ww-btn" onClick={() => openChat(source, item.threadId)}>근거 대화 열기 ↗</button>}
      {source && !otherThread && <small>{source}</small>}
    </div>
    <h3>연결된 작업과 테스트</h3>
    {item.status !== "adopted" && linked.length > 0 && <p className="ww-muted">현재 작업의 결과입니다. 이 버전의 검증 근거로 사용할 수 없습니다.</p>}
    <button className="wd-link" onClick={() => navigate({view: "overview", workId: work.workId})}>
      <span>{work.title}</span><small>{work.workId}</small>
    </button>
    {[...plans].map(id => <button key={id} className="wd-link"
      onClick={() => navigate({view: "flow", workId: work.workId, runId: id})}>계획 · {id}</button>)}
    {linked.map(c => <button key={c.id} className="wd-link" onClick={() => navigate({
      view: "test", caseId: c.id, scope: here ? "work" : "project", workId: work.workId,
    })}>
      <span><span className="wd-ref">{c.id}</span> {c.title}</span>
      <span data-result={c.review ? "review" : c.result}>{c.review ? "검토 필요" : results[c.result]}{c.running && " · 실행 중"}</span>
    </button>)}
    {!linked.length && <p className="ww-muted">연결된 테스트를 찾을 수 없습니다.</p>}
    {versions.length > 1 && <><h3>버전 이력</h3>
      {versions.map(d => <button key={d.version} className="wd-link" disabled={item.version === d.version}
        onClick={() => navigate({...route, query: "", status: "", page: 1, decisionId: d.id, version: d.version, workId: work.workId})}>
        <span>v{d.version} · {d.title} <small>{decisionTime(d)}</small></span><Status item={d}/>
      </button>)}
    </>}
  </article>;
}

function Editor({ view, original, readOnly, close }: {
  view: WorkViewProps; original: Edit; readOnly: string; close(): void;
}) {
  const { snapshot, detail, changeDecision, refresh, update } = view;
  const [edit, setEdit] = useState(original);
  const [sources] = useState(view.messageSources);
  const { action, base, revision } = edit;
  const draft = action === "draft";
  const [statement, setStatement] = useState(base?.statement ?? "");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  const changed = revision !== detail.decisionRevision || edit.digest !== detail.digest;
  const current = base && snapshot.decisions.find(d => d.id === base.id && (draft
    ? d.status === "adopted" : d.version === base.version));
  const canReapply = !base || current?.status === base.status;
  const title = draft ? base ? "변경 제안" : "새 결정" : actions[action];
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy || readOnly || !changeDecision || changed) return;
    const form = new FormData(event.currentTarget);
    const read = (name: string) => String(form.get(name) ?? "").trim();
    setBusy(true);
    setError("");
    try {
      const saved = await changeDecision({
        action, expectedRevision: revision, id: base?.id ?? read("id"), version: base?.version ?? 0,
        reason: read("reason"),
        ...(draft && {
          title: read("title"), statement: statement.trim(), source: read("source") || undefined,
          problem: read("problem"), alternatives: read("alternatives"), impact: read("impact"),
          criterionIds: form.getAll("criterion").map(String),
        }),
      });
      if (!mounted.current) return;
      close();
      update({decisionId: saved.id, version: saved.version, workId: snapshot.workId, scope: "work", query: "", status: "", page: 1});
      refresh();
    } catch (cause) {
      if (!mounted.current) return;
      const message = cause instanceof Error ? cause.message : String(cause);
      setError(message);
      if (message.includes("충돌")) refresh();
    } finally {
      if (mounted.current) setBusy(false);
    }
  };
  return <form className="ww-card wd-edit" onSubmit={submit} aria-label={title}
    onKeyDown={event => { if (event.key === "Escape") event.stopPropagation(); }}>
    <div className="wd-bar"><h2>{title}</h2>{base && <span className="wd-ref">{base.id} · v{base.version}</span>}</div>
    {base && <><h3>{base.title}</h3><p className="wd-statement">{base.statement}</p></>}
    <fieldset disabled={busy}>
      {draft && <>
        {!base && <label>결정 ID<input name="id" maxLength={64} pattern="[A-Za-z0-9_\-]+" required placeholder="영문, 숫자, 하이픈, 밑줄"/></label>}
        <label>제목<input name="title" defaultValue={base?.title} maxLength={200} required/></label>
        <label>문제<textarea name="problem" defaultValue={base?.problem} maxLength={4000}/></label>
        <label>제안 문장<textarea name="statement" value={statement} maxLength={4000} required
          onChange={e => setStatement(e.target.value)}/></label>
      </>}
      <label>{action === "reject" ? "기각 사유" : draft ? base ? "변경 이유" : "선택 근거" : "검토 의견 (선택)"}
        <textarea name="reason" maxLength={4000} required={draft || action === "reject"}/>
      </label>
      {draft && <>
        <label>검토한 대안과 기각 이유<textarea name="alternatives" defaultValue={base?.alternatives} maxLength={4000}/></label>
        <label>영향 범위<textarea name="impact" defaultValue={base?.impact} maxLength={4000}/></label>
        {sources?.length
          ? <label>근거 대화 (선택)<select name="source">
            <option value="">{base?.source ? "기존 출처 유지" : "연결하지 않음"}</option>
            {sources.map(message => <option key={message.id} value={message.id}>{message.label}</option>)}
          </select></label>
          : <label>현재 대화의 출처 메시지 ID (선택)<input name="source" maxLength={256}
            placeholder={base?.source ? "비워 두면 기존 출처 유지" : undefined}/></label>}
        <details open={!!base?.criterionIds.length}>
          <summary>영향받는 테스트 선택 · {snapshot.cases.length}개 명세</summary>
          <div className="wd-checks">{snapshot.cases.map(c => <label key={c.id}>
            <input name="criterion" type="checkbox" value={c.id} defaultChecked={base?.criterionIds.includes(c.id)}/>
            {c.id} · {c.title}
          </label>)}</div>
        </details>
      </>}
      {!draft && base && <p>연결된 테스트 · {base.criterionIds.join(", ") || "없음"}</p>}
      {action === "adopt" && base?.previousVersion && <p>채택하면 이전 버전은 이력에 남고 관련 검증을 다시 검토해야 합니다.</p>}
    </fieldset>
    {readOnly && <p role="alert">{readOnly}</p>}
    {error && <p role="alert">{error}</p>}
    {changed && <div className="wd-conflict" role="alert">
      <strong>다른 변경이 저장됐습니다. 입력한 내용은 유지됩니다.</strong>
      {current && <p>현재 v{current.version} · {statuses[current.status]} · {current.title}<br/>{current.statement}</p>}
      {canReapply && detail.decisionRevision !== undefined
        ? <button type="button" className="ww-btn" disabled={busy} onClick={() => {
          setEdit({action, base: current, revision: detail.decisionRevision ?? revision, digest: detail.digest});
          setError("");
        }}>현재 버전에 다시 적용하고 검토</button>
        : <p>이 버전은 더 이상 변경할 수 없습니다. 목록에서 최신 상태를 확인하세요.</p>}
    </div>}
    <div className="wd-bar">
      <button type="button" className="ww-btn" disabled={busy} onClick={close}>취소</button>
      <button type="submit" className="ww-btn ww-primary" disabled={busy || !!readOnly || changed}>
        {busy ? "저장 중…" : actions[action]}
      </button>
    </div>
  </form>;
}

export function WorkDecision(view: WorkViewProps) {
  const { snapshot, detail, route, navigate, update, projectCases, projectError } = view;
  const [edit, setEdit] = useState<Edit | null>(null);
  const project = route.scope === "project";
  const works = project ? projectCases?.filter(work => work.projectId === snapshot.projectId)
    .map(work => work.workId === snapshot.workId ? snapshot : work) ?? [] : [snapshot];
  const rows = decisionRows(works, route);
  const pageSize = 40;
  const pages = Math.ceil(rows.length / pageSize);
  const requested = Math.max(1, Math.min(route.page ?? 1, pages));
  const selected = route.decisionId ? rows.find(({work, item}) => item.id === route.decisionId
    && work.workId === (route.workId ?? snapshot.workId) && (route.version === undefined || item.version === route.version)) : rows[(requested - 1) * pageSize];
  const readOnly = view.stale ? "연결이 복구되면 결정을 변경할 수 있습니다."
    : view.bound === false ? "작업에 연결된 대화에서만 결정을 변경할 수 있습니다."
    : !view.execution ? "결정을 변경하려면 실행 모드로 전환하고 대화 연결과 대기 중인 승인을 확인하세요."
    : detail.decisionError ? detail.decisionError
    : detail.decisionRevision === undefined ? "결정 버전을 확인할 수 없어 읽기 전용입니다."
    : detail.decisionAccess === "read" || !view.changeDecision ? "이 작업의 결정을 변경할 권한이 없습니다." : "";
  const reviewOnly = detail.decisionAccess === "propose" ? "채택·기각에는 구현 권한이 연결된 작업이 필요합니다." : "";
  const clear = { decisionId: undefined, version: undefined, page: 1 };
  const error = project ? projectError : detail.decisionError;
  const pending = project && !projectCases && !error;
  const openEditor = (action: Edit["action"], base?: Decision) => {
    if (readOnly || detail.decisionRevision === undefined || (reviewOnly && (action === "adopt" || action === "reject"))) return;
    setEdit({ action, base, revision: detail.decisionRevision, digest: detail.digest });
  };
  const page = selected ? Math.floor(rows.indexOf(selected) / pageSize) + 1 : requested;
  return <section className="wd" aria-label="결정 기록">
    {edit ? <Editor view={view} original={edit}
      readOnly={readOnly || (edit.action === "adopt" || edit.action === "reject" ? reviewOnly : "")} close={() => setEdit(null)}/> : <>
      <div className="wd-toolbar">
        <input type="search" aria-label="결정 검색" placeholder="ID, 제목, 본문, 근거 검색" value={route.query ?? ""}
          onChange={e => update({...clear, query: e.target.value})}/>
        <select aria-label="결정 상태" value={route.status ?? ""} onChange={e => update({...clear, status: e.target.value})}>
          <option value="">모든 상태</option>
          {Object.entries(statuses).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
        </select>
        <select aria-label="결정 범위" value={project ? "project" : "work"}
          onChange={e => update({...clear, scope: e.target.value === "project" ? "project" : "work"})}>
          <option value="work">이 작업</option><option value="project">프로젝트 전체</option>
        </select>
        {!readOnly && !project && <button className="ww-btn ww-primary" onClick={() => openEditor("draft")}>새 결정</button>}
      </div>
      {error && <p role="alert">{error} <button className="ww-btn" onClick={view.refresh}>다시 시도</button></p>}
      {pending ? <p role="status">프로젝트 결정을 불러오는 중…</p> :
        <div className="wd-grid" data-open={!!route.decisionId}>
          <aside aria-label="결정 목록">
            <div className="wd-bar wd-total">
              <span aria-live="polite">결정 {rows.length}건</span><span>검토 대기 우선</span>
            </div>
            {rows.slice((page - 1) * pageSize, page * pageSize).map(row => {
              const {work, item} = row;
              return <button className="wd-row" key={JSON.stringify([work.workId, item.id, item.version])}
                aria-current={selected === row ? "true" : undefined}
                onClick={() => navigate({...route, workId: work.workId, decisionId: item.id, version: item.version, page})}>
                <span className="wd-bar"><span className="wd-ref">{item.id} · v{item.version}</span><Status item={item}/></span>
                <strong>{item.title}</strong>
                {project && <small>{work.title} · {work.workId}</small>}
              </button>;
            })}
            {pages > 1 && <div className="wd-bar wd-pages">
              <button className="ww-btn" disabled={page === 1} onClick={() => update({...clear, page: page - 1})}>이전</button>
              {page} / {pages}
              <button className="ww-btn" disabled={page === pages} onClick={() => update({...clear, page: page + 1})}>다음</button>
            </div>}
            {!rows.length && !error && <p>{route.query || route.status ? "검색 결과가 없습니다." : "등록된 결정이 없습니다."}</p>}
            {!rows.length && readOnly && <p className="ww-muted">{readOnly}</p>}
          </aside>
          <div className="wd-body">
            {route.decisionId && <button className="ww-btn wd-return" onClick={view.back}>← 이전 화면</button>}
            {selected ? <Detail {...selected} view={view} edit={action => openEditor(action, selected.item)}
              readOnly={selected.work.workId !== snapshot.workId ? "해당 작업에서만 변경할 수 있습니다."
                : readOnly || (selected.item.status === "proposed" ? reviewOnly : "")}/>
              : route.decisionId && <p role="status">이 범위에서 요청한 결정 버전을 찾을 수 없습니다.
                <button className="ww-btn" onClick={() => update({...clear, query: "", status: ""})}>전체 목록 보기</button>
              </p>}
          </div>
        </div>}
    </>}
  </section>;
}
