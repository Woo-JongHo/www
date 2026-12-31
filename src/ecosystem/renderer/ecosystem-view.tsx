/**
 * @moduleApi
 * @architecture arch.blueprint.view
 * @implements RESP-BLUEPRINT-VIEW
 */
import { memo, useCallback, useEffect, useMemo, useReducer, useRef, useState } from "react";
import { EcosystemGuide, useMapDrag } from "./ecosystem-guide";
import type { WwwMapSnapshot } from "../../shared";
import { useSessionApi } from "../../bridge/renderer/session-api";
import { developmentStatechart, readWorkflowReport, statechartSnapshotState, workflowModelFor } from "../model/workflow-statechart";
import { SystemMap } from "./system-map";
import { ChatFlowView } from "./chat-flow-view";
import { HealthView } from "./health-view";
import { CodeMapView } from "./code-map-view";
import { WorkflowStatechartView } from "./workflow-statechart-view";
import { createArchitectureTree, layoutResponsibilityGraph, responsibilityHierarchyPath, responsibilityEdgePath, responsibilityEdgePoints, responsibilityLines, responsibilityFit } from "../model/architecture-tree";

type StructureTree = ReturnType<typeof createArchitectureTree>;

type MapData = { architecture: WwwMapSnapshot; tree: StructureTree };
type MapRead =
  | { status: "loading"; map: MapData | null }
  | { status: "ready"; map: MapData }
  | { status: "failed"; map: MapData | null; error: string };
type Tab = { page: "system" | "flow" | "map" | "guide" | "health" | "files"; requested: { id: string; revision: number } | null };
type Observation = React.ComponentProps<typeof ChatFlowView>["observation"];
const noObservation: Observation = { turn: "idle", sending: false, approvals: 0, files: 0 };

export const EcosystemView = memo(function EcosystemView({ hidden, namespace = "default", observation = noObservation }: { hidden: boolean; namespace?: string; observation?: Observation }) {
  const api = useSessionApi();
  const [read, setRead] = useState<MapRead>({status:"loading", map:null});
  const {map, status} = read;
  const error = read.status === "failed" ? read.error : null;
  const [{page, requested}, setTab] = useState<Tab>({ page: "system", requested: null });
  // 처음 열 때만 지도를 만들고 다시 방문할 때는 검색과 확대 상태를 유지한다.
  const [guideOpened, setGuideOpened] = useState(false);
  const [flowOpened, setFlowOpened] = useState(false);
  function setPage(page: Tab["page"]) {
    if (page === "guide") setGuideOpened(true);
    if (page === "flow") setFlowOpened(true);
    setTab(previous => ({ ...previous, page }));
  }
  const request = useRef<Promise<WwwMapSnapshot> | null>(null);
  const loadMap = !hidden && (!map || page === "health");

  const load = useCallback((measure: boolean) => {
    setRead(previous => ({status:"loading", map:previous.map}));
    const pending = api.wwwNodeMap(measure);
    request.current = pending;
    pending.then(architecture => {
      if (request.current !== pending) return;
      setRead({status:"ready", map:{ architecture, tree: createArchitectureTree(architecture) }});
    }).catch((cause: unknown) => {
      if (request.current !== pending) return;
      const error = cause instanceof Error ? cause.message : String(cause);
      setRead(previous => ({status:"failed", map:previous.map, error}));
    });
  }, [api]);

  useEffect(() => {
    if (!loadMap) return;
    load(false);
    return () => { request.current = null; };
  }, [load, loadMap, page]);

  function refresh() {
    load(page === "health");
  }

  const guide = page === "guide";
  function locate(id: string) {
    setTab(({requested}) => ({ page: "map", requested: { id, revision: (requested?.revision ?? 0) + 1 } }));
  }
  return <section className="ecosystem-shell" hidden={hidden} aria-label="WWW 구조 탐색">
    <nav className="blueprint-tabs" aria-label="구조 보기">
      <button aria-pressed={page === "system"} onClick={() => setPage("system")} data-testid="system-map-tab">시스템 구조</button>
      <button aria-pressed={page === "flow"} onClick={() => setPage("flow")} data-testid="chat-flow-tab">Chat 흐름</button>
      <button aria-pressed={page === "map"} onClick={() => setPage("map")} data-testid="architecture-tab">기능·책임 지도</button>
      <button aria-pressed={guide} onClick={() => setPage("guide")} data-testid="ecosystem-guide-tab">개념 처리 관계</button>
      <button aria-pressed={page === "files"} onClick={() => setPage("files")} data-testid="code-map-tab">Code Map · 파일 탐색</button>
      <button aria-pressed={page === "health"} onClick={() => setPage("health")} data-testid="health-tab">Code Map · 건전성</button>
      <span>{page === "files" ? "WWW 파일과 정적 참조" : page === "system" ? "파일 수정 요청은 Chat 흐름에서 단계별로 볼 수 있습니다" : page === "flow" ? "요청부터 결과까지 · 역할과 데이터 이동" : page === "health" ? "커밋별 코드 구조 변화" : guide ? "개념 관계와 실제 코드 근거를 구별합니다" : "기능 → 처리 책임 → 담당 코드 · 안정 구조 ID"}</span>
    </nav>
    {map ? <>
      <div className="system-map-page" hidden={page !== "system"}>
        <SystemMap active={!hidden && page === "system"} structure={map.architecture.structure} onLocate={locate}/>
      </div>
      {flowOpened && <div className="chat-flow-page" hidden={page !== "flow"}>
        <ChatFlowView architecture={map.architecture} onLocate={locate} observation={observation}/>
      </div>}
      <div className="ecosystem-page" hidden={page !== "map"}>
        <CodeBlueprintView active={!hidden && page === "map"} architecture={map.architecture} tree={map.tree} requested={requested} namespace={namespace}/>
      </div>
      <div className="ecosystem-page" hidden={page !== "files"}>
        <CodeMapView architecture={map.architecture}/>
      </div>
    </> : (page === "map" || page === "system" || page === "flow" || page === "files") && (error !== null
      ? <div role="alert"><p>WWW 구조 지도를 불러올 수 없습니다. {error}</p><button onClick={refresh}>다시 시도</button></div>
      : <p role="status">WWW 구조 지도를 불러오는 중입니다.</p>)}
    {guideOpened && <div className="ecosystem-page" hidden={!guide}><EcosystemGuide search={map?.tree.search} onLocate={locate} active={guide && !hidden} namespace={namespace}/></div>}
    {page === "health" && <HealthView history={map?.architecture.health} loading={status === "loading"} error={error} refresh={refresh}/>}
  </section>;
});

function CodeBlueprintView({ active, architecture, tree, requested, namespace }: { active: boolean; architecture: WwwMapSnapshot; tree: StructureTree; requested: { id: string; revision: number } | null; namespace: string }) {
  const api = useSessionApi();
  const arrowId = `${namespace}-blueprint-arrow`;
  const [navigation, dispatch] = useReducer(tree.navigate, tree.initialNavigation);
  const { currentId, selectedId, query, referenceFocus, detailOpen, statechartOpen } = navigation;
  const storedModels = architecture.statecharts?.models;
  const selectedModel = workflowModelFor(storedModels, selectedId);
  const developmentModel = workflowModelFor(storedModels, developmentStatechart.structureId);
  const statechartSnapshot = statechartSnapshotState(architecture);
  const [relationMode, setRelationMode] = useState<'structure' | 'references'>('structure');
  const [viewportSize, setViewportSize] = useState({ width: 0, height: 0, zoom: 1 });
  const { zoom } = viewportSize;
  const viewport = useRef<HTMLDivElement>(null);
  const camera = useRef({ currentId, manualZoom: false, focusAfterNavigation: false });
  const drag = useMapDrag();
  const current              = tree.node(currentId)                                                     ;
  const selected             = tree.node(selectedId)                                                    ;
  const children             = tree.children(currentId)                                                 ;
  const matches              = tree.search(query)                                                       ;
  const refs                 = tree.evidence(selectedId)                                                ;
  const connectionGroups     = useMemo(() => tree.connectionGroups(selectedId), [tree, selectedId])                                             ;
  const overview             = tree.summary(selectedId);
  const dependencies         = tree.dependencies(currentId)                                             ;
  const visibleDependencies = dependencies.filter((edge) => referenceFocus === 'all' || edge.from === referenceFocus || edge.to === referenceFocus);
  const drawnDependencies = relationMode === 'references' ? visibleDependencies : [];
  useEffect(() => {
    const element = viewport.current;
    if (!active || !element) return;
    const observer = new ResizeObserver(() => {
      // 스크롤바 등장만으로 수동 확대를 다시 맞추지 않는다.
      const bounds = element.getBoundingClientRect()                                  ;
      const width  = Math   .max                  (0, Math.floor(bounds.width) - 16 ) ;
      const height = Math   .max                  (0, Math.floor(bounds.height) - 16) ;
      if (!width || !height) return;
      setViewportSize((previous) => previous.width === width && previous.height === height ? previous : { ...previous, width, height });
    });
    const resized = () => { camera.current.manualZoom = false; };
    window.addEventListener("resize", resized);
    observer.observe(element, { box: "border-box" });
    return () => { observer.disconnect(); window.removeEventListener("resize", resized); };
  }, [active]);
  const layout = useMemo(() => layoutResponsibilityGraph(tree.node(currentId), tree.children(currentId), viewportSize.width, drawnDependencies.length), [tree, currentId, viewportSize.width, drawnDependencies.length]) ;
  const placed = new Map(layout.nodes.map((entry) => [entry.id, entry]))                                                                       ;

  function fit() {
    const element = viewport.current;
    if (!element || !element.clientWidth || !element.clientHeight) return;
    camera.current.manualZoom = false;
    const scale = responsibilityFit(layout, { width: element.clientWidth, height: element.clientHeight });
    setViewportSize(previous => previous.zoom === scale ? previous : { ...previous, zoom: scale });
    element.scrollTo(0, 0);
  }
  useEffect(() => { camera.current.manualZoom = false; }, [currentId]);
  useEffect(() => { if (!camera.current.manualZoom) fit(); }, [currentId, viewportSize.width, viewportSize.height, relationMode, referenceFocus]);
  function changeZoom(delta: number) {
    camera.current.manualZoom = true;
    setViewportSize(previous => ({ ...previous, zoom: Math.max(0.25, Math.min(2.5, previous.zoom + delta)) }));
  }
  function navigate(id: string, keyboard = false, reveal = false) {
    camera.current.focusAfterNavigation = keyboard;
    dispatch({ type: "navigate", id, reveal });
  }
  function returnTo(id: string) {
    camera.current.focusAfterNavigation = true;
    dispatch({ type: "return", id });
  }
  function highlight(id: string) {
    dispatch({ type: "highlight", id });
  }
  function closeDetail() {
    dispatch({ type: "detail", open: false });
    requestAnimationFrame(() => viewport.current?.querySelector<SVGElement>(`[data-node-id="${selectedId}"]`)?.focus({ preventScroll: true }));
  }
  useEffect(() => { if (requested) { navigate(requested.id, true, true); } }, [requested]);
  useEffect(() => {
    const navigationZoom = camera.current.currentId === currentId ? zoom : responsibilityFit(layout, viewportSize);
    camera.current.currentId = currentId;
    const position = layout.nodes.find((entry) => entry.id === selectedId) ;
    const element  = viewport.current                                      ;
    if (element) element.scrollTo({ left: position ? Math.max(0, (position.x + position.width / 2) * navigationZoom - element.clientWidth / 2) : 0, top: position ? Math.max(0, (position.y + position.height / 2) * navigationZoom - element.clientHeight / 2) : 0 });
    if (camera.current.focusAfterNavigation) {
      const target = viewport.current?.querySelector<SVGElement>(`.blueprint-node[data-node-id="${selectedId}"]`) ?? viewport.current?.querySelector<SVGElement>('.blueprint-node');
      target?.focus({ preventScroll: true });
      camera.current.focusAfterNavigation = false;
    }
  }, [currentId, selectedId]);
  function focusNext(index: number, key: string) {
    const next = key === 'Home' ? 0 : key === 'End' ? children.length - 1 : Math.max(0, Math.min(children.length - 1, index + (key === 'ArrowDown' || key === 'ArrowRight' ? 1 : -1)));
    document.getElementById(`${namespace}-architecture-node-${next}`)?.focus();
  }
  return <>
    <main hidden={statechartOpen} className="ecosystem-work blueprint-work" aria-label="WWW 기능과 코드 연결 지도" data-current-id={currentId} onKeyDown={(event) => { if (event.key === "Escape" && detailOpen) { event.preventDefault(); closeDetail(); } }}>
      <header className="ecosystem-header blueprint-header"><div><h1>WWW 구조 지도</h1><p>역할과 구성을 살펴보고, 연결된 책임과 담당 코드를 찾습니다.</p></div></header>
      <div className="blueprint-summary"><span>현재 구조 <code data-testid="architecture-current">{currentId}</code></span><code title={architecture.digest}>snapshot {architecture.digest.slice(0, 10)}</code></div>
      <nav className="blueprint-breadcrumb" aria-label="구조 경로"><button data-testid="architecture-root" onClick={() => returnTo(architecture.structure.rootId)}>전체</button>{tree.breadcrumb(currentId).map((entry) => <button key={entry.id} data-ancestor-id={entry.id} aria-current={entry.id === currentId ? 'location' : undefined} onClick={() => returnTo(entry.id)}>{entry.title}</button>)}<button disabled={!current.parent} onClick={() => current.parent && returnTo(current.parent)}>뒤로</button></nav>
      <div className="ecosystem-toolbar">
        <label className="ecosystem-search"><span>검색</span><input type="search" value={query} onChange={(event) => dispatch({ type: "query", value: event.target.value })} placeholder="구조 ID, 요구 ID, 제목, 파일" aria-label="구조와 요구 검색"/></label>
        <div className="ecosystem-zoom" aria-label="설계도 배율"><button aria-label="설계도 축소" disabled={zoom <= 0.25} onClick={() => changeZoom(-0.15)}>−</button><output data-testid="architecture-zoom">{Math.round(zoom * 100)}%</output><button aria-label="설계도 확대" disabled={zoom >= 2.5} onClick={() => changeZoom(0.15)}>＋</button><button data-testid="architecture-fit" onClick={fit}>크기 맞춤</button></div>
      </div>
      {query.trim() && <div className="ecosystem-results" aria-live="polite">{matches.length ? matches.map((entry) => <button key={entry.id} data-result-id={entry.id} onClick={() => navigate(entry.id, true)}>{entry.title} <code>{entry.id}</code></button>) : <span>일치하는 구조가 없습니다. 검색어를 바꿔 보세요.</span>}<button className="ecosystem-clear" onClick={() => dispatch({ type: "query", value: "" })}>검색 초기화</button></div>}
      <div className="blueprint-relation-toolbar">
        <div className="blueprint-relation-switch" aria-label="관계 표시">
          <button data-testid="architecture-structure-mode" aria-pressed={relationMode === 'structure'} onClick={() => setRelationMode('structure')}>내부 구성</button>
          <button data-testid="architecture-reference-mode" aria-pressed={relationMode === 'references'} onClick={() => setRelationMode('references')}>코드 의존 관계 <span>{dependencies.length}</span></button>
        </div>
        {relationMode === 'references' && <label>참조 강조 <select aria-label="참조 강조 대상" value={referenceFocus} onChange={(event) => { highlight(event.target.value); }}><option value="all">현재 단계 전체</option>{children.map((entry) => <option key={entry.id} value={entry.id}>{entry.title}</option>)}</select></label>}
      </div>
      <div className="blueprint-canvas-caption"><span>{current.title} · 하위 구성 {children.length}개</span><span>{relationMode === 'structure' ? '포함 관계 · 노드를 누르면 역할과 내부 구성 열기' : '오른쪽에서 참조 → 왼쪽으로 도착 · 점선은 타입 전용'}</span></div>
      <div className="ecosystem-viewport blueprint-viewport" ref={viewport} tabIndex={0} aria-label="책임 계층 지도. Tab과 방향키로 이동, Enter 또는 Space로 진입"
        {...drag}>
        <svg className="ecosystem-svg blueprint-svg" width={layout.width * zoom} height={layout.height * zoom} viewBox={`0 0 ${layout.width} ${layout.height}`} aria-label={`${current.title} 하위 책임`}>
          <defs><marker id={arrowId} viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M 0 0 L 10 5 L 0 10 z" fill="context-stroke"/></marker></defs>
          {relationMode === 'structure' && layout.nodes.map((entry) => <path key={`parent:${entry.id}`} className="blueprint-hierarchy" d={responsibilityHierarchyPath(layout.parent, entry)} markerEnd={`url(#${arrowId})`}><title>{current.id} → {entry.id}: 정본 책임 계층 · 실행 순서 아님</title></path>)}
          {drawnDependencies.map((edge, index) => {
            const from = placed.get(edge.from)!;
            const to = placed.get(edge.to)!;
            const start = responsibilityEdgePoints(from, to, index, drawnDependencies.length)[0]!;
            return <g key={`${edge.from}:${edge.to}`} className="blueprint-reference" data-from={edge.from} data-to={edge.to}>
              <path d={responsibilityEdgePath(from, to, index, drawnDependencies.length)} markerEnd={`url(#${arrowId})`} className={`blueprint-edge is-connected ${edge.type && !edge.runtime && !edge.mixed ? 'is-type' : ''} ${referenceFocus === edge.to ? 'is-incoming' : ''}`}><title>{from.title} → {to.title}: runtime {edge.runtime}, mixed {edge.mixed}, type {edge.type}</title></path>
              <text x={start.x + 8} y={start.y - 5} className="blueprint-edge-number">{index + 1}</text>
            </g>;
          })}
          <g className="blueprint-parent" data-node-id={current.id} transform={`translate(${layout.parent.x} ${layout.parent.y})`} role="button" tabIndex={0} aria-label={`${current.title}, 현재 기능과 책임`} onClick={() => { dispatch({ type: "selectParent" }); }} onKeyDown={(event) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); dispatch({ type: "selectParent" }); } }}>
            <title>{current.id} · {current.description}</title><rect width={layout.parent.width} height={layout.parent.height} rx="8"/>
            <text x="18" y="27" className="blueprint-node-title">{current.title}</text>
            <text x="18" y="50" className="blueprint-node-description">{responsibilityLines(current.description).map((line, index) => <tspan key={index} x="18" dy={index ? 18 : 0}>{line}</tspan>)}</text>
            <text x="18" y="96" className="blueprint-node-meta">현재 구성 · 하위 책임 {children.length}개</text>
          </g>
          {layout.nodes.map((entry, index) => <g key={entry.id} id={`${namespace}-architecture-node-${index}`} data-node-id={entry.id} className={`blueprint-node ${entry.id === selectedId ? 'is-selected' : ''}`} transform={`translate(${entry.x} ${entry.y})`} role="button" tabIndex={0} aria-label={`${entry.title}, ${entry.id}, ${tree.children(entry.id).length ? '하위 책임 열기' : '명세와 구현 보기'}`} aria-pressed={entry.id === selectedId}
            onClick={() => navigate(entry.id)} onKeyDown={(event) => {
              if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); navigate(entry.id, true); }
              else if (['ArrowDown', 'ArrowUp', 'ArrowRight', 'ArrowLeft', 'Home', 'End'].includes(event.key)) { event.preventDefault(); focusNext(index, event.key); }
            }}>
            <title>{entry.id} · {entry.description}</title><rect width={entry.width} height={entry.height} rx="8"/>
            <text x="18" y="27" className="blueprint-node-title">{entry.title}</text>
            <text x="18" y="50" className="blueprint-node-description">{responsibilityLines(entry.description).map((line, lineIndex) => <tspan key={lineIndex} x="18" dy={lineIndex ? 18 : 0}>{line}</tspan>)}</text>
            <text x="18" y="96" className="blueprint-node-meta">{tree.children(entry.id).length ? `하위 구성 ${tree.children(entry.id).length}개 · 열기 →` : `담당 코드 ${tree.evidence(entry.id).declarations.length}개 · 상세 보기 →`}</text>
          </g>)}
        </svg>
      </div>
      {relationMode === 'references' && <div className="blueprint-stage-dependencies" aria-label="현재 단계 코드 의존 목록">
        {drawnDependencies.map((edge, index) => <div key={`${edge.from}:${edge.to}`} className="blueprint-dependency-row"><span>{index + 1}</span><button onClick={() => { highlight(edge.from); }}>{tree.node(edge.from).title}</button><span>→</span><button onClick={() => { highlight(edge.to); }}>{tree.node(edge.to).title}</button><small>실행 {edge.runtime} · 혼합 {edge.mixed} · 타입 {edge.type}</small></div>)}
        {!drawnDependencies.length && <p>현재 표시 범위의 구성 사이에 import 참조가 없습니다. 범위 밖 참조는 선택 상세에서 확인합니다.</p>}
      </div>}
      <section className="blueprint-selection-summary" aria-label="선택한 노드 요약" data-selected-id={selectedId}>
        <div><strong>{selected.title}</strong><p>{selected.description}</p><span>하위 구성 {overview.components.length}개 · 담당 코드 {overview.declarations.length}개</span></div>
        <div className="blueprint-selection-actions">{developmentModel && selectedId !== developmentModel.structureId && <button data-testid="architecture-workflow-locate" onClick={() => { navigate(developmentModel.structureId); dispatch({ type: "statechart", open: true }); }}>{developmentModel.title} 상태도</button>}<button id={`${namespace}-statechart-open`} data-testid="architecture-statechart-open" onClick={() => dispatch({ type: "statechart", open: true })}>상태 전이 보기{selectedModel ? "" : " · 모델 없음"}</button>
        <button data-testid="architecture-detail-toggle" aria-expanded={detailOpen} aria-controls={`${namespace}-architecture-detail`} onClick={() => detailOpen ? closeDetail() : dispatch({ type: "detail", open: true })}>{detailOpen ? '상세 접기' : '자세히 보기'}</button></div>
      </section>

      <footer className="ecosystem-legend"><span>배경 드래그로 이동 · 노드를 눌러 내부 구성 탐색</span><span>포함 관계와 코드 참조 · 실행 추적 아님</span></footer>
    </main>
    {statechartOpen && <WorkflowStatechartView key={selectedId} model={selectedModel} snapshot={statechartSnapshot} onReadEvidence={id => api.developmentStatus(id)} onReadReport={id => readWorkflowReport(api, id)} onClose={() => { dispatch({ type: "statechart", open: false }); requestAnimationFrame(() => document.getElementById(`${namespace}-statechart-open`)?.focus()); }}/>}
    <aside id={`${namespace}-architecture-detail`} className="ecosystem-detail blueprint-detail" hidden={!detailOpen || statechartOpen} aria-label="선택한 책임 상세" data-selected-id={selectedId} onKeyDown={(event) => { if (event.key === "Escape") { event.preventDefault(); closeDetail(); } }}>
      <div className="ecosystem-detail-heading"><button data-testid="architecture-detail-close" aria-label="지도 선택 상세 닫기" onClick={closeDetail}>닫기</button>선택한 책임 <code>{selectedId}</code></div>
      <div className="ecosystem-detail-content"><h2>{selected.title}</h2>
        <section className="blueprint-role" aria-label="역할과 책임"><h3>역할과 책임</h3><p>{selected.description}</p></section>
        <div className="blueprint-inventory" aria-label="선택 범위 구성 요약"><span><strong>{overview.components.length}</strong>하위 구성</span><span><strong>{overview.declarations.length}</strong>담당 코드</span><span><strong>{overview.requirements.length}</strong>명세 요구</span></div>
        <p className="blueprint-inventory-note">담당 코드·명세 수는 하위 책임을 포함한 범위입니다.</p>
        <section aria-label="내부 구성"><h3>내부 구성</h3><div className="blueprint-component-list">{overview.components.map((entry) => <button key={entry.id} onClick={() => navigate(entry.id, true)}><strong>{entry.title}<span>열기 →</span></strong><span>{entry.description}</span><small>하위 구성 {tree.children(entry.id).length}개 · 담당 코드 {tree.summary(entry.id).declarations.length}개</small></button>)}</div>
          {!overview.components.length && <p>더 나뉜 하위 책임이 없는 구성요소입니다. 아래 담당 코드에서 구현을 확인합니다.</p>}
        </section>
        <section aria-label="담당 코드"><h3>담당 코드 <span>{overview.declarations.length}</span></h3><ul className="ecosystem-sources blueprint-owned-code">{overview.declarations.map((ref) => <li key={ref.file}><code>{ref.file}:{ref.line}</code><button className="blueprint-source-link" onClick={() => navigate(ref.nodeId, true)}>{tree.node(ref.nodeId).title} · 담당 책임 보기</button></li>)}</ul>{!overview.declarations.length && <p>이 범위에 등록된 구현 선언이 없습니다.</p>}</section>
        {[true, false].map((outgoing) => <section key={String(outgoing)} aria-label={outgoing ? '참조하는 책임' : '이 책임을 참조'}><h3>{outgoing ? '참조하는 책임 →' : '← 이 책임을 참조'} <span>{connectionGroups.filter((entry) => entry.outgoing === outgoing).length}</span></h3><div className="ecosystem-connections">{connectionGroups.filter((entry) => entry.outgoing === outgoing).map((group) => <div className="blueprint-connection" key={group.key}><button data-target-id={group.target.id} onClick={() => navigate(group.target.id, true)}><strong>{group.target.title}</strong><span>{group.target.description}</span><span>import 근거 {group.refs.length}개 · 담당 책임 열기</span></button><details><summary>파일과 import 원문</summary>{group.refs.map(({ edge }) => <div key={edge.id}><code>{edge.from}:{edge.line} → {edge.to} · {edge.mode}</code><pre>{edge.statement}</pre></div>)}</details></div>)}</div>{!connectionGroups.some((entry) => entry.outgoing === outgoing) && <p>선택 범위 밖의 정적 import 참조가 없습니다.</p>}</section>)}
        <details className="blueprint-evidence"><summary>명세·구현·검증의 직접 등록 근거</summary>
        <h3>명세 요구</h3><ul className="ecosystem-sources blueprint-requirements">{refs.requirements.map((ref) => <li key={ref.id}><strong>{ref.id}</strong><p>{ref.description}</p><code>{ref.file}:{ref.line}</code></li>)}</ul>{!refs.requirements.length && <p>이 단계에 직접 등록된 요구가 없습니다. 하위 책임에서 확인하세요.</p>}
        <h3>구현 선언</h3><ul className="ecosystem-sources blueprint-declarations">{refs.declarations.map((ref) => <li key={ref.file}><code>{ref.file}:{ref.line}</code><span>{ref.requirementIds.join(', ')}</span></li>)}</ul>
        {!refs.declarations.length && <p>이 책임의 직접 구현 근거 미제공입니다. 하위 책임 또는 등록된 명세를 확인하세요.</p>}
        <h3>검증 참조 / 선언</h3><ul className="ecosystem-sources blueprint-tests">{refs.tests.map((ref) => <li key={ref.file}><code>{ref.file}:{ref.line}</code><span>{ref.requirementIds.filter((id) => refs.requirements.some((req) => req.id === id)).join(', ')}</span></li>)}</ul><p>테스트 등록은 현재 테스트 실행 결과나 통과 판정이 아닙니다.</p>
        </details>
        <details className="blueprint-scope"><summary>분석 범위와 한계</summary><p>구조와 단일 부모는 정본 계약의 선언입니다. 파일 경로는 이동할 수 있고 책임 ID는 유지합니다. 선은 정적 import를 현재 하위 책임으로 축약한 실제 참조이며 IPC·함수 호출·실행 추적이 아닙니다. 같은 책임을 공유하는 파일 사이 참조는 경계선으로 표시하지 않습니다.</p><p>외부 패키지·생성물 등 제외 {architecture.excluded.length}개. 현재 빌드의 WWW 구조를 SQLite에서 읽었습니다.</p></details>
      </div><p className="ecosystem-note">명세·파일·테스트의 행은 snapshot의 선언 위치입니다. 등록 검사는 요구 충족의 의미를 증명하지 않습니다.</p>
    </aside>
  </>;
}
