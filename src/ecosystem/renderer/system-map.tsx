/**
 * @architecture arch.blueprint.view
 * @implements RESP-BLUEPRINT-VIEW
 */
import { useId, useLayoutEffect, useRef, useState } from "react";
import { systemFlows, systemNodes, systemParts, systemQuestions, systemSource, type SystemNode, type SystemPart, type SystemRoute } from "../model/system-map";
import { PanelDivider } from "./panel-divider";
import type { TreeData } from "../model/architecture-tree";

const icons = {
  renderer: "M3 4h18v14H3z M3 8h18 M9 21h6 M12 18v3",
  main: "M5 5h14v14H5z M9 9h6v6H9z M9 2v3m6-3v3M9 19v3m6-3v3M2 9h3m-3 6h3m14-6h3m-3 6h3",
  engine: "M3 4h18v16H3z M7 9l3 3-3 3m6 0h4",
  storage: "M4 6a8 3 0 1 0 16 0a8 3 0 1 0 -16 0v12a8 3 0 0 0 16 0V6M4 12a8 3 0 0 0 16 0",
  records: "M5 3h10l4 4v14H5z M14 3v5h5 M9 12h6m-6 4h4",
  harness: "M3 3h6v6H3z M15 15h6v6h-6z M9 6h9v9M6 9v9h5",
};

type Card = keyof typeof icons;
const cards = {
  renderer: { left: 24, top: 62, role: "화면", summary: "입력 전달과 응답 표시" },
  main: { left: 430, top: 42, role: "핵심 처리", summary: "세션 분배와 실행 수명 관리" },
  engine: { left: 896, top: 62, role: "외부 실행", summary: "대화와 도구 실행" },
  storage: { left: 54, top: 375, role: "저장", summary: "프로젝트와 설정" },
  records: { left: 490, top: 375, role: "저장", summary: "원장과 검증 근거" },
  harness: { left: 896, top: 365, role: "조건부 실행", summary: "승인 범위의 구현과 검사" },
} satisfies Record<Card, { left: number; top: number; role: string; summary: string }>;
const cardOrder: Card[] = ["renderer", "main", "engine", "storage", "records", "harness"];
const width = 1180;
const height = 550;

type Selection = { node: SystemNode; part?: SystemPart; route?: SystemRoute; step?: number };
type Point = { x: number; y: number };

function useCanvas(active: boolean) {
  const canvas = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width, height });
  const [manual, setManual] = useState<number | null>(null);
  const fit = Math.min(size.width / width, size.height / height);
  const zoom = manual ?? fit;
  const anchor = useRef<{ point: Point; world: Point } | null>(null);
  const drag = useRef<{ id: number; x: number; y: number } | null>(null);

  useLayoutEffect(() => {
    const element = canvas.current;
    if (!active || !element) return;
    const resize = new ResizeObserver(() => {
      const { clientWidth, clientHeight } = element;
      if (clientWidth && clientHeight) setSize(previous => previous.width === clientWidth && previous.height === clientHeight
        ? previous : { width: clientWidth, height: clientHeight });
    });
    // 휠을 확대에 사용할 때 기본 스크롤이 기준점을 밀지 않도록 한다.
    const preventScroll = (event: WheelEvent) => { if (event.deltaY) event.preventDefault(); };
    element.addEventListener("wheel", preventScroll, { passive: false });
    resize.observe(element);
    return () => {
      element.removeEventListener("wheel", preventScroll);
      resize.disconnect();
    };
  }, [active]);

  // 가장자리 노드도 중앙에 놓을 수 있도록 사방에 화면 절반만큼 여유를 둔다.
  useLayoutEffect(() => {
    const element = canvas.current;
    if (!element) return;
    const focus = anchor.current;
    element.scrollLeft = focus ? focus.world.x * zoom + size.width / 2 - focus.point.x : width * zoom / 2;
    element.scrollTop = focus ? focus.world.y * zoom + size.height / 2 - focus.point.y : height * zoom / 2;
    anchor.current = null;
  }, [zoom, size, manual]);

  function scale(factor: number, point: Point = { x: size.width / 2, y: size.height / 2 }) {
    const element = canvas.current;
    if (!element) return;
    const next = Math.min(Math.max(3, fit), Math.max(Math.min(.35, fit), zoom * factor));
    if (next === zoom) return;
    anchor.current = { point, world: {
      x: (element.scrollLeft + point.x - size.width / 2) / zoom,
      y: (element.scrollTop + point.y - size.height / 2) / zoom,
    } };
    setManual(next);
  }
  function reset() {
    setManual(null);
    canvas.current?.scrollTo(width * fit / 2, height * fit / 2);
  }
  function reveal(node: SystemNode) {
    const element = canvas.current;
    const target = element?.querySelector<HTMLElement>(`[data-node="${node}"]`);
    if (!element || !target) return;
    const frame = element.getBoundingClientRect();
    const rect = target.getBoundingClientRect();
    if (rect.left < frame.left || rect.right > frame.right || rect.top < frame.top || rect.bottom > frame.bottom) {
      element.scrollBy(rect.left + rect.width / 2 - frame.left - frame.width / 2, rect.top + rect.height / 2 - frame.top - frame.height / 2);
    }
  }
  const handlers = {
    onPointerDown(event: React.PointerEvent<HTMLDivElement>) {
      if (event.button !== 0 || !event.isPrimary || event.target instanceof Element && event.target.closest("button")) return;
      const element = event.currentTarget;
      element.setPointerCapture(event.pointerId);
      drag.current = { id: event.pointerId, x: element.scrollLeft + event.clientX, y: element.scrollTop + event.clientY };
    },
    onPointerMove(event: React.PointerEvent<HTMLDivElement>) {
      if (drag.current?.id === event.pointerId) event.currentTarget.scrollTo(drag.current.x - event.clientX, drag.current.y - event.clientY);
    },
    onLostPointerCapture() { drag.current = null; },
    onWheel(event: React.WheelEvent<HTMLDivElement>) {
      if (!event.deltaY) return;
      const rect = event.currentTarget.getBoundingClientRect();
      scale(Math.exp(-Math.sign(event.deltaY) * Math.min(.22, Math.abs(event.deltaY) * .003)), { x: event.clientX - rect.left, y: event.clientY - rect.top });
    },
  };
  return { canvas, zoom, size, reset, scale, reveal, handlers };
}

export function SystemMap({ active: visible, structure, onLocate }: { active: boolean; structure: TreeData["structure"]; onLocate(id: string): void }) {
  const [selection, setSelection] = useState<Selection | null>(null);
  const [questions, setQuestions] = useState(false);
  const [wide, setWide] = useState(false);
  const { canvas, zoom, size, reset, scale, reveal, handlers } = useCanvas(visible);
  const questionButton = useRef<HTMLButtonElement>(null);
  const opener = useRef<HTMLElement | null>(null);
  const detail = useRef<HTMLElement>(null);
  const arrow = useId();
  const route = selection?.route;
  const active = selection?.node;
  const target = selection?.part ?? (selection?.step === undefined ? route : undefined) ?? (active && systemNodes[active]);
  const source = target && systemSource(structure, target);
  const steps = route?.steps ?? [];
  const inRoute = (node: SystemNode) => steps.some(([key]) => key === node);
  const highlight = (node: SystemNode) => route ? inRoute(node) : active === node;
  function choose(next: Selection, trigger?: HTMLElement) {
    if (trigger) opener.current = trigger;
    setSelection(next);
    setQuestions(false);
    if (next.step === undefined) detail.current?.scrollTo(0, 0);
    if (next.route && next.step === undefined) reset();
    else requestAnimationFrame(() => reveal(next.node));
  }
  function close() {
    setSelection(null);
    setQuestions(false);
    opener.current?.focus({ preventScroll: true });
  }
  function badge(key: SystemNode) {
    const numbers = steps.flatMap(([node], i) => node === key ? [i + 1] : []);
    return numbers.length > 0 && <span className="sm-badge">{numbers.join(" · ")}</span>;
  }
  function wire(from: SystemNode, to: SystemNode, path: string, label: string, x: number, y: number, both = false) {
    const matched = steps.some(([key], i) => key === from && steps[i + 1]?.[0] === to);
    const reverse = both && steps.some(([key], i) => key === to && steps[i + 1]?.[0] === from);
    const lit = route ? matched || reverse : active === from || active === to;
    return <g data-edge={from + "-" + to} data-active={lit} className={from === "engine" && to === "harness" ? "sm-conditional" : ""}>
      <path d={path} markerStart={reverse || (both && !route) ? `url(#${arrow})` : undefined}
        markerEnd={!reverse || matched ? `url(#${arrow})` : undefined} />
      <text x={x} y={y} textAnchor="middle">{label}</text>
    </g>;
  }
  function channel(node: "bridge" | "rpc", left: number) {
    const data = systemNodes[node];
    return <button className="sm-channel" style={{ left }} data-node={node} data-active={highlight(node)}
      aria-pressed={node === active} data-testid={"system-node-" + node} onClick={event => choose({ node }, event.currentTarget)}>
      {badge(node)}<strong>{data.title}</strong><span>{data.label}</span>
    </button>;
  }
  function card(node: Card) {
    const { left, top, role, summary } = cards[node];
    const data = systemNodes[node];
    return <section key={node} className="sm-node" style={{ left, top }} data-node={node} data-role={role} data-active={highlight(node)} data-selected={node === active}>
      <button className="sm-node-title" data-testid={"system-node-" + node} aria-expanded={node === active}
        onClick={event => choose({ node }, event.currentTarget)}>
        <span className="sm-icon"><svg aria-hidden="true" viewBox="0 0 24 24"><path d={icons[node]} /></svg></span>
        <span><small>{role} · {data.label}</small><strong>{data.title}</strong></span>
        <span aria-hidden="true">›</span>{badge(node)}
      </button>
      <div className="sm-summary">{summary}<small>하위 책임 {systemParts[node].length}개</small></div>
      {systemParts[node].map(part => <button className="sm-part" key={part.file} aria-pressed={selection?.part === part}
        onClick={event => choose({ node, part }, event.currentTarget)}>{part.title}<span aria-hidden="true">↗</span></button>)}
    </section>;
  }
  return <main className="system-map" data-testid="system-map" data-wide={wide} aria-label="WWW 시스템 구조" onKeyDown={event => {
    if (event.key !== "Escape") return;
    if (questions) { setQuestions(false); questionButton.current?.focus(); }
    else if (selection) close();
    else setWide(false);
  }}>
    <header className="sm-tools">
      <nav aria-label="실행 흐름">
        <button aria-pressed={!route} onClick={() => { setSelection(null); reset(); }}>전체 구조</button>
        {systemFlows.map((flow, i) => <button key={flow.title} data-testid={"system-flow-" + i} aria-pressed={flow === route}
          onClick={event => choose({ node: flow.node, route: flow }, event.currentTarget)}>{flow.title}</button>)}
      </nav>
      <div className="sm-menu" onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) setQuestions(false); }}>
        <button ref={questionButton} data-testid="system-questions" aria-expanded={questions} onClick={() => setQuestions(!questions)}>
          핵심 질문 <span aria-hidden="true">⌄</span>
        </button>
        <div className="sm-questions" hidden={!questions}>
          {systemQuestions.map((question, i) => <button key={question.id} aria-pressed={route === question}
            onClick={() => { choose({ node: question.node, route: question }, questionButton.current ?? undefined); questionButton.current?.focus(); }}
            data-testid={`system-question-${i + 1}`}><span>Q{i + 1}</span>{question.title}</button>)}
        </div>
      </div>
    </header>
    <div className="sm-work">
      <div className="sm-canvas" ref={canvas} tabIndex={0} role="region" aria-label="시스템 구조 지도. 방향키로 이동하고 배율 버튼으로 확대하거나 축소합니다."
        {...handlers} onKeyDown={event => {
          if (event.key === "+" || event.key === "=") scale(1.2);
          if (event.key === "-") scale(1 / 1.2);
          if (event.key === "0") reset();
        }}>
        <div className="sm-field" style={{ width: width * zoom + size.width, height: height * zoom + size.height }}>
          <div className="sm-board" data-route={!!route} data-density={zoom < .7 ? "small" : zoom < .94 ? "medium" : "full"}
            style={{ width, height, left: size.width / 2, top: size.height / 2, transform: `scale(${zoom})` }}>
            <svg className="sm-lines" width={width} height={height} aria-hidden="true">
              <defs><marker id={arrow} viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
                <path d="M1 1L9 5L1 9" stroke="context-stroke" strokeWidth="1.6" fill="none"/>
              </marker></defs>
              {wire("renderer", "bridge", "M284 97H429", "요청", 357, 87)}
              {wire("bridge", "renderer", "M430 191H285", "화면 갱신", 357, 212)}
              {wire("main", "rpc", "M750 97H895", "호출", 823, 87)}
              {wire("rpc", "main", "M896 191H751", "응답 · 알림", 823, 212)}
              {wire("main", "storage", "M490 242V270Q490 280 480 280H164Q154 280 154 290V374", "조회 · 저장", 307, 280, true)}
              {wire("main", "records", "M590 242V374", "작업 UUID", 590, 300, true)}
              {wire("engine", "harness", "M1026 222V364", "승인 시 CLI 호출", 1026, 300)}
              {wire("harness", "records", "M896 445H691", "검사 · 기록", 793, 428, true)}
            </svg>
            {cardOrder.map(card)}
            {channel("bridge", 287)}{channel("rpc", 753)}
          </div>
        </div>
      </div>
      {selection && target && visible && <PanelDivider side="detail"/>}
      {selection && target && <aside ref={detail} className="sm-detail" aria-label="선택한 구조 상세" data-testid="system-detail">
        <header><span>{route ? "실행 흐름" : systemNodes[selection.node].label}</span>
          <button onClick={close} aria-label="구조 상세 닫기" data-testid="system-close">×</button>
        </header>
        <h2>{route?.title ?? target.title}</h2>
        <p>{route?.description ?? target.description}</p>
        {route ? <ol className="sm-steps">{steps.map(([node, label], i) => <li key={i}>
          <button aria-current={selection.step === i ? "step" : undefined} onClick={() => choose({ node, route, step: i })}>
            <span>{i + 1}</span><span><strong>{systemNodes[node].title}</strong>{label}</span>
          </button></li>)}</ol> : systemParts[selection.node].length > 0 && <>
          <h3>{selection.node === "engine" ? "WWW의 Codex 연결 코드" : systemNodes[selection.node].title + " 내부 구성"}</h3>
          {systemParts[selection.node].map(part => <button className="sm-child" aria-pressed={selection.part === part}
            onClick={() => choose({ node: selection.node, part })} key={part.file}>{part.title}<span>›</span></button>)}
        </>}
        {source ? <div className="sm-source"><strong>{source.title}</strong><code>{source.file}</code><code>{source.id}</code>
          <button data-testid="system-map-locate" onClick={() => { setWide(false); onLocate(source.id); }}>담당 코드 보기 <span aria-hidden="true">→</span></button>
        </div> : <p>현재 지도에서 이 책임과 일치하는 코드를 찾을 수 없습니다.</p>}
      </aside>}
    </div>
    <footer className="sm-footer">
      <span>설계상 실행 경로 · 점선은 조건부 호출</span>
      <div aria-label="시스템 지도 배율">
        <button aria-label="시스템 지도 축소" data-testid="system-minus" onClick={() => scale(1 / 1.2)}>−</button>
        <output data-testid="system-zoom">{Math.round(zoom * 100)}%</output>
        <button aria-label="시스템 지도 확대" data-testid="system-plus" onClick={() => scale(1.2)}>＋</button>
        <button data-testid="system-fit" onClick={reset}>크기 맞춤</button>
        <button data-testid="system-wide" aria-pressed={wide} onClick={() => { setWide(!wide); reset(); }}>{wide ? "창 복귀" : "지도만 보기"}</button>
      </div>
    </footer>
  </main>;
}
