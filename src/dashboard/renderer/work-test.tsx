/**
 * 작업의 검증 명세와 시도별 근거를 탐색한다.
 * @moduleApi
 * @architecture arch.chat.workspace
 * @implements RESP-CHAT-WORKSPACE
 */
import { useState } from "react";
import type { WorkViewProps } from "./work-navigation";
import { fixRequestMarker, type WorkCase, type WorkSnapshot } from "./work-model";

const labels = { failed: "실패", blocked: "차단", not_run: "미실행", unknown: "판정 보류", passed: "통과" };
const results = ["failed", "blocked", "unknown", "not_run", "passed"] as const;
const pageSize = 40;

function Evidence({ read, path }: { read(): Promise<string>; path: string }) {
  const [state, setState] = useState<"closed" | "loading" | "failed" | "open">("closed");
  const [text, setText] = useState("");
  const toggle = async () => {
    if (state === "open") { setState("closed"); setText(""); return; }
    setState("loading");
    try { setText(await read()); setState("open"); }
    catch { setState("failed"); }
  };
  return <div className="ww-t-evidence">
    <button className="ww-btn" aria-expanded={state === "open"} disabled={state === "loading"} onClick={toggle}>
      {state === "open" ? "접기" : state === "loading" ? "읽는 중" : state === "failed" ? "다시 읽기" : "근거 보기"} · {path}
    </button>
    {state === "failed" && <p role="alert">현재 대화에 연결된 작업과 원문 접근 권한을 확인하세요.</p>}
    {state === "open" && <pre tabIndex={0}>{text || "내용이 없습니다."}</pre>}
  </div>;
}

function RunHistory({ item, context }: { item: WorkCase; context: WorkViewProps }) {
  const { detail, route, update, readEvidence } = context;
  const here = detail.workId === item.workId;
  const current = new Set(here && item.result === "passed" ? detail.verification?.currentRunIds : []);
  if (item.failureRunId) current.add(item.failureRunId);
  const selected = item.runs.find(run => run.id === route.runId);
  if (!item.runs.length && !route.runId) return <p className="ww-muted">연결된 실행 이력이 없습니다.</p>;
  return <section className="ww-t-runs" aria-label="실행 이력">
    <strong>실행 이력 · {item.runs.length}회</strong>
    {item.runs.map(run => <button className="ww-t-run" key={run.id} aria-expanded={selected === run}
      onClick={() => update({ runId: selected === run ? undefined : run.id })}>
      <span>{current.has(run.id) ? "현재" : here ? "이전" : "실행"} · <time dateTime={run.startedAt}>{new Date(run.startedAt).toLocaleString()}</time></span>
      <code>{run.sourceHead?.slice(0, 10) || run.sourceDigest.slice(0, 10)}</code>
      <span>{run.tests?.summary && `통과 ${run.tests.summary.passed} · 실패 ${run.tests.summary.failed}　`}
        <strong data-result={run.result}>{labels[run.result]}</strong></span>
    </button>)}
    {route.runId && !selected && <p role="status">해당 실행을 찾을 수 없습니다. <button className="ww-btn" onClick={() => update({ runId: undefined })}>이력으로</button></p>}
    {selected && <div className="ww-t-logs" key={JSON.stringify([detail.digest, selected.id])}>
      <p>시도 <code>{selected.id}</code> · {selected.name} · 종료 코드 {selected.exitCode ?? "미확인"}</p>
      <p>커밋 <code>{selected.sourceHead ?? "미확인"}</code> · 입력 지문 <code>{selected.sourceDigest}</code></p>
      <p>환경 {selected.environment || "미확인"} · {selected.completedAt ? `종료 ${new Date(selected.completedAt).toLocaleString()}` : "종료 시각 미확인"}</p>
      {selected.executionError && <p>{selected.executionError}</p>}
      {selected.evidenceIssues.map((issue, index) => <p key={index}>{issue}</p>)}
      {!selected.artifacts.length && !selected.reportPath && <p>등록된 원문이 없습니다.</p>}
      {[...selected.artifacts, ...(selected.reportPath ? [{ path: selected.reportPath, available: true }] : [])].map(({ path, available }) =>
        here && available && readEvidence ? <Evidence key={path} path={path} read={() => readEvidence(item.workId, selected.id, path)}/>
          : <p key={path}>{path} · {available ? "연결된 대화에서만 조회할 수 있습니다." : "원문을 열 수 없습니다."}</p>)}
    </div>}
    {here && !!detail.verification?.historyOmitted && <p>작업에서 이전 실행 {detail.verification.historyOmitted}회가 표시 한도로 생략됐습니다.</p>}
  </section>;
}

export function fixDraft(item: WorkCase, work: WorkSnapshot) {
  const failed = item.runs.find(run => run.id === item.failureRunId);
  const links = failed ? [...failed.artifacts.map(artifact => artifact.path), ...(failed.reportPath ? [failed.reportPath] : [])] : [];
  return [
    `[${work.workId}] ${item.id} · ${item.title} 수정 요청`,
    `대상 ${failed?.sourceHead || failed?.sourceDigest || work.revision} · ${failed?.environment || work.environment || "환경 미확인"} · 명세 ${item.version ? "v" + item.version : "버전 미확인"}`,
    `담당 ${item.owner || "미지정"} · 연결 결정 ${item.decisionIds.join(", ") || "없음"}`,
    `기대값 ${item.expected}`, `실제값 ${item.actual ?? "기록 없음"}`,
    `근거 ${[...new Set(links)].join(", ") || "등록된 원문 없음"}`,
    fixRequestMarker(item, work),
  ].filter(Boolean).join("\n");
}

function TestDetail({ item, context, snapshot }: { item: WorkCase; context: WorkViewProps; snapshot: WorkSnapshot }) {
  const { detail, navigate, stale, execution, draft } = context;
  const here = detail.workId === item.workId;
  const tasks = here ? detail.plan.filter(task => item.planIds.includes(task.taskId)) : [];
  const requested = item.failureRunId && snapshot.events.some(event => event.type === "fix_requested"
    && event.runId === item.failureRunId && event.criterionIds?.includes(item.id));
  return <div className="ww-t-detail">
    <div className="ww-t-compare">
      <div><small>기대값</small><div>{item.expected || "기록 없음"}</div></div>
      <div><small>실제값</small><div data-result={item.result}>{item.actual ?? "기록 없음"}</div></div>
    </div>
    <p>명세 {item.version ? "v" + item.version : "버전 미확인"} · {item.required ? "필수" : "선택"} · {here && detail.areas.join(", ") || "분류 미지정"} · 담당 {item.owner || "미지정"}</p>
    <p className="ww-muted">작업 지문 {snapshot.revision || "미확인"} · {snapshot.environment || "환경 미확인"}</p>
    {!here && item.planIds.length > 0 && <p>계획 · {item.planIds.join(", ")}</p>}
    {item.reasons.length > 0 && <p>{item.reasons.join(" · ")}</p>}
    {tasks.map(task => <div key={task.taskId} className="ww-t-plan">
      <button className="ww-btn" onClick={() => navigate({ view: "flow", workId: item.workId, runId: task.taskId })}>계획 · {task.taskId}</button>
      <span>{task.goal}</span>
      {task.dependencies.length > 0 && <span>선행 작업 {task.dependencies.join(", ")}</span>}
      {task.verification && <code>{task.verification}</code>}
    </div>)}
    <div className="ww-t-links">
      {item.decisionIds.map(id => {
        const decision = snapshot.decisions.find(value => value.id === id && value.status === "adopted");
        return <button className="ww-btn" key={id} onClick={() => navigate({ view: "decision", scope: context.route.scope, workId: item.workId, decisionId: id, version: decision?.version })}>
          {id} · {decision?.title ?? "결정 확인"}
        </button>;
      })}
      {!item.decisionIds.length && (detail.decisionError ? <span role="alert">{detail.decisionError} <button className="ww-btn" onClick={context.refresh}>결정 다시 조회</button></span>
        : <span className="ww-muted">연결된 결정 없음</span>)}
      {item.result === "failed" && (requested ? <span>수정 요청 전달됨</span>
        : !here ? <span>해당 작업을 열어 수정 요청을 작성하세요.</span>
        : <button className="ww-btn ww-primary" disabled={stale || !execution || !!detail.decisionError || !!context.projectError && context.route.scope === "project"}
          onClick={() => draft(fixDraft(item, snapshot))}>Chat에서 수정 요청 초안 열기</button>)}
    </div>
    <RunHistory item={item} context={context}/>
  </div>;
}

function Retry({ context, failures }: { context: WorkViewProps; failures: WorkCase[] }) {
  const { detail, snapshot, execution, stale, retryFailed, refresh } = context;
  const [request, setRequest] = useState<string>();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [outcome, setOutcome] = useState("");
  const ids = failures.map(item => item.id);
  const runs = detail.verification?.runs ?? [];
  const run = runs.find(entry => entry.id === failures[0].failureRunId);
  const exact = run?.result === "failed" && run.criterionIds.length === ids.length
    && failures.every(item => item.workId === detail.workId && !item.running
      && item.failureRunId === run.id && run.criterionIds.includes(item.id));
  const reason = stale || context.route.scope === "project" && context.projectError ? "다시 연결한 뒤 실행할 수 있습니다."
    : detail.decisionError ? "연결 결정을 다시 조회한 뒤 실행할 수 있습니다."
    : context.bound === false ? "이 작업에 연결된 대화에서만 실행할 수 있습니다."
    : failures.some(item => item.running) ? "재실행 중입니다. 이전 결과를 표시합니다."
    : !execution ? "Discussion은 조회 전용입니다. 실행 권한이 있는 진행 중인 작업과 대화 연결을 확인하세요."
    : !retryFailed ? "현재 작업에서는 실패 재실행을 지원하지 않습니다."
    : !exact ? "하나의 최신 실패 실행과 대상이 일치하도록 작업과 필터를 선택하세요." : "";
  const submit = async () => {
    if (reason || !retryFailed || !request || !run || pending || outcome) return;
    setPending(true);
    setError("");
    try {
      const result = await retryFailed(run.id, ids, request);
      setOutcome(`재실행 ${result.attemptId} · ${labels[result.result]}`);
      refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally { setPending(false); }
  };
  return <div className="ww-t-retry">
    {outcome ? <p role="status">{outcome}</p> : !request || reason ? <>
      <button className="ww-btn" disabled={!!reason} onClick={() => setRequest(crypto.randomUUID())}>실패 {ids.length}건 재실행</button>
      {reason && <span className="ww-muted">{reason}</span>}
    </> : <>
      <strong>재실행 대상 확인</strong>
      <p>{snapshot.title} · {ids.join(", ")}</p>
      <p>대상 버전 {run?.sourceHead || run?.sourceDigest} · {run?.environment || "환경 정보 없음"} · 기존 시도 {run?.id}</p>
      <p>현재 작업에서 승인된 안전한 테스트 명령만 실행합니다.</p>
      <button className="ww-btn ww-primary" disabled={pending} onClick={submit}>{pending ? "재실행 중…" : "확인하고 재실행"}</button>
      <button className="ww-btn" disabled={pending} onClick={() => { setRequest(undefined); setError(""); }}>취소</button>
      {error && <p role="alert">{error}</p>}
    </>}
  </div>;
}

export function WorkTest(context: WorkViewProps) {
  const { route, snapshot, projectCases, projectError, navigate, update, refresh } = context;
  const project = route.scope === "project";
  // 프로젝트 목록에는 실행 이력이 없으므로 선택한 작업은 상세 조회 결과로 교체한다.
  const works = project ? projectCases?.filter(work => work.projectId === snapshot.projectId)
    .map(work => work.workId === snapshot.workId ? snapshot : work) ?? [] : [snapshot];
  const rows = works.flatMap(work => work.cases.map(item => ({ item, work })));
  const counts = results.map(result => ({ result, count: rows.filter(({ item }) => item.result === result).length }));
  const owners = [...new Set(rows.map(({ item }) => item.owner).filter(Boolean))].sort();
  const decisions = [...new Set(rows.flatMap(({ item }) => item.decisionIds))].sort();
  const query = route.query?.trim().toLowerCase();
  const matches = rows.filter(({ item, work }) =>
    (!route.owner || item.owner === route.owner)
    && (!route.decisionId || item.decisionIds.includes(route.decisionId))
    && (!route.status || item.result === route.status)
    && (!query || [item.id, item.title, item.expected, item.actual, item.owner, ...item.decisionIds, work.title, work.workId]
      .join(" ").toLowerCase().includes(query)))
    .sort((a, b) => results.indexOf(a.item.result) - results.indexOf(b.item.result));
  const selectedIndex = matches.findIndex(({ item }) => item.id === route.caseId && item.workId === (route.workId ?? snapshot.workId));
  const pages = Math.max(1, Math.ceil(matches.length / pageSize));
  const page = selectedIndex >= 0 ? Math.floor(selectedIndex / pageSize) + 1 : Math.min(pages, Math.max(1, route.page ?? 1));
  const failures = matches.filter(({ item }) => item.result === "failed").map(({ item }) => item);
  const filter = (patch: Partial<WorkViewProps["route"]>) => update({ page: 1, caseId: undefined, runId: undefined, ...patch });
  const reset = () => filter({ status: undefined, query: undefined, owner: undefined, decisionId: undefined });
  const loading = project && !projectCases;
  return <section className="ww-test" aria-label="테스트 명세">
    <header className="ww-t-head">
      <h2>테스트 명세</h2>
      <div className="ww-t-scope" role="group" aria-label="명세 범위">
        <button aria-pressed={!project} onClick={() => navigate({ view: "test", scope: "work", workId: snapshot.workId })}>작업</button>
        <button aria-pressed={project} onClick={() => navigate({ view: "test", scope: "project", workId: snapshot.workId })}>프로젝트 전체</button>
      </div>
    </header>
    <p className="ww-muted">{project ? `프로젝트 · ${snapshot.projectId}` : `작업 · ${snapshot.title}`}</p>
    {project && projectError && <p role="alert">{projectError} <button className="ww-btn" onClick={refresh}>다시 불러오기</button></p>}
    {loading ? !projectError && <p role="status">프로젝트 명세를 불러오는 중입니다.</p> : <>
      <div className="ww-t-stats" role="group" aria-label="결과 필터">
        <button aria-pressed={!route.status} onClick={() => filter({ status: undefined })}>{project && projectError ? "조회됨" : "전체"} <b>{rows.length.toLocaleString()}</b></button>
        {counts.map(({ result, count }) => <button key={result} data-result={result} aria-pressed={route.status === result}
          onClick={() => filter({ status: route.status === result ? undefined : result })}>{labels[result]} <b>{count.toLocaleString()}</b></button>)}
        {rows.length > 0 && <div className="ww-bar" aria-hidden="true">
          {counts.map(({ result, count }) => count > 0 && <span key={result} data-result={result} style={{ flex: count }}/>)}
        </div>}
      </div>
      <div className="ww-t-filters">
        <input type="search" aria-label="명세 검색" placeholder="ID, 제목, 기대값 또는 실제값 검색" value={route.query ?? ""} onChange={event => filter({ query: event.target.value })}/>
        <select aria-label="담당자" value={route.owner ?? ""} onChange={event => filter({ owner: event.target.value || undefined })}>
          <option value="">모든 담당자</option>{owners.map(owner => <option key={owner}>{owner}</option>)}
        </select>
        <select aria-label="연결 결정" value={route.decisionId ?? ""} onChange={event => filter({ decisionId: event.target.value || undefined })}>
          <option value="">모든 결정</option>{decisions.map(id => <option key={id}>{id}</option>)}
        </select>
        <button className="ww-btn" onClick={reset}>초기화</button>
      </div>
      <div className="ww-t-meta">
        <span role="status">필터 결과 {matches.length.toLocaleString()}건 · 실패 우선</span>
        {!!failures.length && <Retry context={context} failures={failures}
          key={JSON.stringify([snapshot.projectId, snapshot.workId, snapshot.revision, snapshot.environment, context.detail.digest, failures.map(item => [item.workId, item.id])])}/>}
      </div>
      {route.caseId && selectedIndex < 0 && <p role="status">선택한 명세가 현재 목록에 없습니다. <button className="ww-btn" onClick={reset}>전체 목록으로</button></p>}
      {!rows.length ? <p className="ww-card">명세 없음</p> : !matches.length ? <p>조건에 맞는 명세가 없습니다.</p> :
        <div className="ww-t-list">
          {matches.slice((page - 1) * pageSize, page * pageSize).map(({ item, work }, index) => {
            const open = selectedIndex === (page - 1) * pageSize + index;
            return <article key={JSON.stringify([item.workId, item.id])}>
              <button className="ww-t-row" aria-expanded={open} data-case-id={item.id} onClick={() => open
                ? update({ caseId: undefined, runId: undefined, page })
                : navigate({ ...route, workId: item.workId, caseId: item.id, runId: undefined, page })}>
                <span aria-hidden="true">{open ? "−" : "+"}</span>
                <code>{item.id}</code>
                <span>{project && <small>{work.title} · {work.workId}</small>}{item.title}</span>
                <span className="ww-muted">{item.owner || "미지정"}</span>
                <strong data-result={item.result}>{labels[item.result]}{item.running && " · 실행 중"}{item.review && " · 검토 필요"}</strong>
              </button>
              {open && <TestDetail item={item} snapshot={work} context={context}/>}
            </article>;
          })}
        </div>}
      {pages > 1 && <nav className="ww-t-pages" aria-label="명세 페이지">
        <button className="ww-btn" disabled={page === 1} onClick={() => filter({ page: page - 1 })}>이전</button>
        {page} / {pages}
        <button className="ww-btn" disabled={page === pages} onClick={() => filter({ page: page + 1 })}>다음</button>
      </nav>}
    </>}
  </section>;
}
