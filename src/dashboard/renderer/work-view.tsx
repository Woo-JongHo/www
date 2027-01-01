/**
 * @moduleApi
 * @architecture arch.chat.workspace
 * @implements RESP-CHAT-WORKSPACE
 */
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { DashboardSnapshot, DashboardWork, DashboardWorkDetail, WorkspaceSelection, WwwApi } from "../../shared";
import { projectWork, withFixRequests, type WorkFixRequest, type WorkSnapshot } from "./work-model";
import { captureVisit, restoreVisit, type Visit, type WorkRoute, type WorkViewProps } from "./work-navigation";
import { WorkOverview } from "./work-overview";
import { WorkDecision } from "./work-decision";
import { WorkFlow } from "./work-flow";
import { WorkTest } from "./work-test";

export interface WorkViewInput {
  active: boolean;
  workspace: WorkspaceSelection | null;
  threadId: string | null;
  fixRequests?: readonly WorkFixRequest[];
  messageSources?: { id: string; label: string }[];
  panel: { threadId: string; state: string; retrying?: { attemptId: string; criterionIds: string[] }; workId: string | null; reason: string | null; detail: { digest: string } | null } | null;
  snapshot: DashboardSnapshot | null;
  loading: boolean;
  error: string;
  onLoadWork(card: DashboardWork): Promise<DashboardWorkDetail>;
  refresh(): Promise<void>;
  openChat(source?: string, threadId?: string): void;
  draft(text: string): void;
  execution: boolean;
  approval?: string;
  api: WwwApi;
}

const tabs = ["overview", "flow", "timeline", "decision", "test"] as const;
const first: WorkRoute = { view: "overview" };
const workStatusLabels = { ready: "준비", draft: "초안", in_progress: "진행 중", verifying: "검증 중", done: "완료", cancelled: "취소" };

export function WorkView(input: WorkViewInput) {
  const { workspace, threadId, panel, active, api } = input;
  const project = input.snapshot?.projects.find(item => item.project.path === workspace?.path);
  const projectKey = project?.project.key;
  const linked = panel?.threadId === threadId && panel.state === "available" ? panel.workId : null;
  const storageKey = JSON.stringify(["www.work", workspace?.path, threadId]);
  const [choice, choose] = useState<string | null>(() => threadId && typeof window !== "undefined" ? localStorage.getItem(storageKey) : null);
  const [listing, setListing] = useState(false);
  const [query, setQuery] = useState("");
  const [route, setRoute] = useState<WorkRoute>(first);
  const [history, setHistory] = useState<Visit[]>([]);
  const [loaded, setLoaded] = useState<DashboardWorkDetail | null>(null);
  const [linking, setLinking] = useState(false);
  const [linkError, setLinkError] = useState("");
  const [problem, setProblem] = useState("");
  const [catalog, setCatalog] = useState<WorkSnapshot[] | null>(null);
  const [projectError, setProjectError] = useState<string | null>(null);
  const container = useRef<HTMLDivElement>(null);
  const restore = useRef<Visit | null>(null);
  const previous = useRef(new Map<string, { visit: Visit; history: Visit[] }>());
  const [explicit, setExplicit] = useState(false);
  const base = explicit ? choice : linked ?? choice;
  const workId = route.workId ?? base;
  const card = project?.cards.find(item => item.id === workId);
  const detail = loaded?.workId === workId && loaded?.projectKey === projectKey ? loaded : null;
  const retrying = linked === workId ? panel?.retrying : undefined;
  const snapshot = useMemo(() => {
    if (!detail) return null;
    const work = projectWork(detail);
    if (retrying) {
      for (const item of work.cases) {
        item.running = item.failureRunId === retrying.attemptId && retrying.criterionIds.includes(item.id);
      }
    }
    return work;
  }, [detail, retrying]);
  const projectScope = route.scope === "project";
  const tick = input.snapshot?.capturedAt;
  const current = useRef(base);
  useLayoutEffect(() => {
    if (current.current === base) return;
    current.current = base;
    const saved = base && previous.current.get(base);
    setHistory(saved ? saved.history : []);
    setRoute(saved ? saved.visit.route : first);
    restore.current = saved ? saved.visit : null;
  }, [base]);

  useEffect(() => {
    if (!active || !card || listing) return;
    let disposed = false;
    input.onLoadWork(card).then(value => {
      if (disposed) return;
      if (value.workId !== card.id || value.projectKey !== projectKey) {
        setProblem("작업의 프로젝트 또는 ID가 일치하지 않습니다.");
        return;
      }
      setLoaded(value);
      setProblem("");
    }, error => { if (!disposed) setProblem(String(error)); });
    return () => { disposed = true; };
  }, [active, card, projectKey, tick, listing, panel?.detail?.digest, retrying?.attemptId, input.onLoadWork]);

  useEffect(() => {
    if (!projectScope || !active || !workspace || !projectKey || listing) return;
    let disposed = false;
    api.workCatalog(workspace, projectKey).then(rows => {
      if (disposed) return;
      setCatalog(rows.map(projectWork));
      setProjectError(rows.some(row => row.decisionError) ? "일부 결정 이력을 확인하지 못했습니다." : null);
    }, error => { if (!disposed) setProjectError(String(error)); });
    return () => { disposed = true; };
  }, [projectScope, active, projectKey, tick, listing, workspace, api]);

  useLayoutEffect(() => {
    if (!active || listing || !container.current || !restore.current || !detail) return;
    restoreVisit(container.current, restore.current);
    restore.current = null;
  }, [route, active, listing, detail]);

  const visit = () => container.current ? captureVisit(container.current, route) : { route, top: 0 };
  const showList = () => {
    if (base && detail) previous.current.set(base, { visit: visit(), history });
    setListing(true);
  };
  const select = (id: string) => {
    if (threadId) localStorage.setItem(storageKey, id);
    setLinkError("");
    setExplicit(true);
    choose(id);
    setListing(false);
    setProblem("");
    if (id === base) restore.current = previous.current.get(id)?.visit ?? null;
  };
  const navigate = (next: WorkRoute) => {
    const origin = visit();
    setHistory(items => [...items, origin]);
    restore.current = { route: next, top: 0 };
    setRoute({ workId: route.workId, ...next });
  };
  const back = () => {
    const last = history.at(-1);
    if (!last) return showList();
    restore.current = last;
    setHistory(history.slice(0, -1));
    setRoute(last.route);
  };
  const refresh = () => { void input.refresh(); };
  async function link() {
    if (linking || !workspace || !threadId || !workId || linked || stale) return;
    setLinking(true);
    setLinkError("");
    try {
      await api.linkWork(workspace, threadId, workId);
    } catch (error) {
      setLinkError(String(error));
    } finally {
      setLinking(false);
    }
  }
  const stale = !!(input.error || problem || (projectScope && projectError) || project?.coverage === "partial" || project?.coverage === "failed");
  const bound = !!threadId && linked === workId && !!workspace && !stale;
  const mutable = active && bound && input.execution && !input.approval && !retrying;
  const execution = mutable && detail?.decisionAccess === "review" && (detail.status === "in_progress" || detail.status === "verifying");
  const views: WorkViewProps | null = snapshot && detail && workspace ? {
    route, threadId, detail, bound, navigate, back, refresh, execution, stale,
    messageSources: active && bound ? input.messageSources : undefined,
    snapshot: { ...withFixRequests(snapshot, bound ? input.fixRequests ?? [] : []), branch: workspace.branch ?? snapshot.branch, stale, approval: bound ? input.approval : undefined },
    projectCases: catalog, projectError, update: patch => setRoute(old => ({ ...old, ...patch })),
    openChat: (source, id) => { restore.current = visit(); input.openChat(source, id); },
    draft: text => { restore.current = visit(); input.draft(text); },
    readEvidence: bound && threadId ? (id, attempt, path) => api.workVerificationArtifact(workspace, threadId, id, attempt, path) : undefined,
    changeDecision: mutable && detail.decisionAccess !== "read" && threadId ? command => api.changeWorkDecision(workspace, {
      ...command, projectKey: detail.projectKey, workId: detail.workId, digest: detail.digest, threadId,
    }) : undefined,
    retryFailed: execution && threadId ? (attemptId, criterionIds, requestId) => api.retryWorkVerification(workspace, {
      threadId, workId: detail.workId, digest: detail.digest, attemptId, criterionIds, requestId,
    }) : undefined,
  } : null;
  const matches = project?.cards.filter(item => [item.title, item.id, item.owner].join(" ").toLowerCase().includes(query.trim().toLowerCase())) ?? [];
  const list = listing || !workId;
  return <div className="ww-work" aria-label="Work" role="region">
    <header className="ww-head">
      {!list && <button className="ww-btn" onClick={back} aria-label={history.length ? "뒤로" : "작업 목록"}>←</button>}
      <button className="ww-crumb" onClick={showList}>{workspace?.name ?? "프로젝트 선택"} / Work</button>
      {!list && <span className="ww-id" title={workId ?? ""}>{workId?.slice(0, 13)}</span>}
      {!list && !linked && threadId && workspace?.isWww && detail && <button className="ww-btn" disabled={linking || stale || panel?.state === "failed"} title={panel?.reason ?? undefined}
        onClick={link}>{linking ? "연결 확인 중" : "이 대화에 연결"}</button>}
      <button className="ww-btn ww-refresh" onClick={refresh} disabled={input.loading}>{input.loading ? "동기화 중" : "새로고침"}</button>
    </header>
    {linkError && !list && !linked && <p className="ww-notice" role="alert">{linkError}</p>}
    {stale && <div role="alert" className="ww-notice">{input.error || problem || (projectScope && projectError) || "프로젝트 목록이 불완전합니다."} · 읽기 전용
      {detail && <> · 마지막 동기화 {new Date(detail.capturedAt).toLocaleString()}</>} <button className="ww-btn" onClick={refresh}>다시 연결</button></div>}
    {!workspace ? <p className="ww-empty">사이드바에서 프로젝트를 선택하세요.</p>
      : !project ? <p className="ww-empty">{input.loading || !input.snapshot ? "프로젝트를 조회하고 있습니다." : "선택한 프로젝트의 작업 목록이 없습니다."}</p>
      : list ? <section className="ww-scroll"><div className="ww-body">
        <h1>작업 선택</h1>
        <p className="ww-muted">{threadId ? panel?.reason || (linked ? "이 대화에 연결된 작업과 프로젝트의 다른 작업을 확인하세요." : "대화에 연결된 작업이 없습니다. 작업을 선택하면 조회용으로 열립니다.") : "프로젝트의 작업을 조회합니다."}</p>
        <div className="ww-search"><input aria-label="작업 검색" placeholder="작업명, ID, 담당자 검색" value={query} onChange={event => setQuery(event.target.value)}/>
          <button className="ww-btn" onClick={() => input.draft("작업 계획 초안만 작성해 주세요. 목표, 범위, 완료 조건을 정리하고 실행은 시작하지 마세요.\n목표: ")}>계획 초안 만들기</button></div>
        <p className="ww-muted">{workspace.name} · {matches.length} / {project.cards.length}개 작업</p>
        {matches.map(item => <button key={item.id} className="ww-row" onClick={() => select(item.id)}>
          <span>{item.title}<small>{item.id} · {item.owner}</small></span><span className="ww-chip">{linked === item.id ? "대화 연결 · " : ""}{workStatusLabels[item.status]}</span>
        </button>)}
        {!matches.length && <p className="ww-empty">{query ? "검색 결과가 없습니다." : "등록된 작업이 없습니다."}</p>}
      </div></section>
      : !card && !(stale && detail) ? <p className="ww-empty">이 프로젝트에서 작업을 찾을 수 없습니다. <button className="ww-btn" onClick={showList}>목록 열기</button></p>
      : !views ? <p className="ww-empty" role="status">{problem || "작업을 불러오고 있습니다."}</p>
      : <>
        <div className="ww-title"><h1>{views.snapshot.title}</h1><span className="ww-chip">{workStatusLabels[views.detail.status]}</span>
          <span className="ww-id">{views.snapshot.branch || views.snapshot.revision.slice(0, 12)}</span></div>
        <nav className="ww-tabs" aria-label="작업 보기">{tabs.map(view => <button key={view} aria-current={route.view === view ? "page" : undefined}
          onClick={() => navigate({ view, workId: route.workId })}>{view[0].toUpperCase() + view.slice(1)}</button>)}</nav>
        <div ref={container} tabIndex={-1} className="ww-scroll" onKeyDown={event => {
          if (event.key === "Escape" && !event.defaultPrevented && history.length) { event.stopPropagation(); back(); }
        }}><div className="ww-body" key={views.detail.workId + route.view}>
          {route.view === "overview" ? <WorkOverview {...views}/> : route.view === "test" ? <WorkTest {...views}/>
            : route.view === "decision" ? <WorkDecision {...views} execution={mutable}/> : <WorkFlow {...views}/>}
        </div></div>
      </>}
  </div>;
}
