/**
 * @architecture arch.blueprint.view
 * @implements RESP-BLUEPRINT-VIEW
 */
import { useId, useMemo, useRef, useState } from "react";
import { flow, matchesFlow, phases, questions, roles, stores, transfers, type Store } from "../model/chat-flow";
import { createArchitectureTree, type TreeData } from "../model/architecture-tree";
import { ChatFlowEvidence } from "./chat-flow-evidence";

import type { TurnState } from "../../shared";

type Observation = { turn: TurnState; sending: boolean; sendFailed?: boolean; approvals: number; files: number };
const labels: Record<TurnState, string> = {
  idle: "실행 관측 없음", starting: "요청 접수 확인 중", running: "실행 중", completed: "실행 완료",
  failed: "실행 실패", interrupted: "중단 확인", unknown: "실행 결과 미확인",
};

interface Props {
  architecture: TreeData;
  observation: Observation;
  onLocate: (id: string) => void;
}

const routes = [
  ["M180 145V225H275", 180, 186],
  ["M350 260V340H445", 350, 301],
  ["M595 340H690V260", 690, 301],
  ["M690 190V145", 690, 167],
  ["M765 110H860V305", 860, 252],
  ["M860 375V420", 860, 397],
  ["M935 455H1030V260", 1030, 353],
  ["M1030 190V145", 1030, 167],
  ["M750 145V172H950V225H955", 914, 172],
] as const;

function LiveStatus({ data }: {data: Observation}) {
  const state = data.sending ? "전송 중" : data.approvals ? "승인 대기 " + data.approvals + "건" :
    data.sendFailed ? "요청 전송 실패" : labels[data.turn];
  const showFiles = !data.sending && !data.sendFailed && data.turn !== "starting" && data.files > 0;
  return <span className="cf-live" role="status">현재 탭 · {state}{showFiles && " · 파일 변경 " + data.files + "개"}</span>;
}

export function ChatFlowView({ architecture, onLocate, observation }: Props) {
  const marker = useId();
  const heading = useRef<HTMLHeadingElement>(null);
  const [selected, select] = useState(-1);
  const [question, ask] = useState(0);
  const [store, inspect] = useState<Store>();
  const [edge, trace] = useState(-1);
  const current = flow[selected];
  const transfer = transfers[edge];
  const tree = useMemo(() => createArchitectureTree(architecture), [architecture]);
  const facts = useMemo(() => flow.map(node => {
    if (!architecture.structure.nodes.some(item => item.id === node.owner)) return null;
    return { tests: tree.summary(node.owner).tests.length, impact: tree.connectionGroups(node.owner).filter(group => !group.outgoing).length };
  }), [architecture, tree]);
  function reset() { ask(0); inspect(undefined); trace(-1); }
  function open(index: number) {
    select(index);
    heading.current?.focus({ preventScroll: true });
    heading.current?.parentElement?.parentElement?.scrollTo(0, 0);
  }
  function active(index: number) {
    const node = flow[index];
    if (transfer) return transfer[0] === node.key || transfer[1] === node.key;
    if (question === 6) return !!facts[index]?.tests;
    if (question === 7) return !!facts[index]?.impact;
    return matchesFlow(node, question, store);
  }
  const filtered = !!(store || question || transfer);
  const name = (key: string) => flow.find(node => node.key === key)?.title;
  return <article className="cf">
    <h2 ref={heading} tabIndex={-1}>{current ? <>
      <button onClick={() => open(-1)}>← 전체 흐름</button> {current.title}
    </> : "채팅에서 파일을 변경하는 과정"}<LiveStatus data={observation}/></h2>
    {current ? <>
      <div className="cf-heading">
        <span>{phases[current.phase]}　/　{roles[current.role]}　·　{current.requirement}</span>
        <button disabled={!selected} onClick={() => open(selected - 1)}>← 이전 단계</button>
        <button disabled={selected === flow.length - 1} onClick={() => open(selected + 1)}>다음 단계 →</button>
      </div>
      <ol className="cf-steps">{current.steps.map(([title, body], i) => <li key={title}>
        <b>{i + 1}　{title}</b><p>{body}</p></li>)}</ol>
      <p className="cf-exception"><strong>예외와 복구　</strong>{current.exception}</p>
      <div className="cf-details">
        <section><h3>데이터 이동</h3>
          {transfers.map(([from, to, data, condition]) => from === current.key || to === current.key ?
            <div key={data}><button onClick={() => open(flow.findIndex(node => node.key === (from === current.key ? to : from)))}>
              {name(from)} → {name(to)}</button><p><strong>{data}</strong> · {condition}</p></div> : null)}
          <h3>저장과 참조</h3>
          {Object.entries(current.storage).map(([key, action]) => <p key={key}><b>{stores[key as Store][0]}</b> · {action}</p>)}
        </section>
        <div><h3>WWW 구현과 검증 근거</h3>
          <p>관련 책임의 선언과 정적 참조입니다. 외부 도구의 내부 구현은 포함하지 않습니다.</p>
          <ChatFlowEvidence architecture={architecture} id={current.owner} onLocate={onLocate}/>
          {current.key === "input" && <ChatFlowEvidence architecture={architecture} id="arch.chat.workspace" onLocate={onLocate}/>}
        </div>
      </div>
    </> : <>
      <p>설계 예시　“README에 설치 방법을 추가해 줘”　·　노드를 누르면 세부 단계와 코드 근거가 열립니다.</p>
      <div className="cf-layout">
        <div className="cf-canvas">
          <svg viewBox="0 0 1120 518" aria-label="역할과 처리 순서에 따른 파일 수정 흐름">
            <defs><marker id={marker} viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" orient="auto"><path d="M0 0L8 4L0 8Z" fill="currentColor"/></marker></defs>
            {phases.map((phase, i) => <g key={phase} transform={`translate(${105 + i * 170},4)`}>
              <rect width="150" height="39" rx="12" fill="var(--cf-blue)"/><text x="75" y="25" fill="white">{i + 1}　{phase}</text>
            </g>)}
            {roles.map((role, i) => <g key={role} transform={`translate(0,${56 + i * 115})`}>
              <rect width="1120" height="108" rx="13" fill="var(--cf-band)"/><text x="52" y="60" fill="var(--cf-ink)">{role}</text>
            </g>)}
            {transfers.map(([from, to, data], i) => {
              const [path, x, y] = routes[i];
              const lit = transfer ? i === edge : flow.some((n, j) => (n.key === from || n.key === to) && active(j));
              const toggle = () => { reset(); trace(i === edge ? -1 : i); };
              return <g key={data} className="cf-route" opacity={lit ? 1 : .32} onClick={toggle}>
                <title>{data}</title><path d={path} stroke="transparent" strokeWidth="18" fill="none"/>
                <path d={path} stroke={i === 8 ? "#ad4a28" : "var(--cf-blue)"} strokeWidth={edge === i ? 4 : 2.5} strokeDasharray={i === 8 ? "6 4" : undefined} fill="none" markerEnd={`url(#${marker})`}/>
                <g role="button" tabIndex={0} aria-label={`${name(from)} → ${name(to)} · ${data}`} aria-pressed={i === edge}
                  onKeyDown={e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); toggle(); } }}>
                  <circle cx={x} cy={y} r="13" fill={i === 8 ? "#ad4a28" : "var(--cf-blue)"}/><text x={x} y={y + 5} fill="white">{i+1}</text>
                </g>
              </g>;
            })}
            <text x="883" y="163" fill="#ad4a28">거절</text><text x="889" y="248" fill="var(--cf-green)">승인</text>
            {flow.map((node, i) => {
              const info = facts[i];
              const caption = store ? node.storage[store] : question === 6 && info ? "테스트 선언 " + info.tests + "건" :
                question === 7 && info ? "참조 책임 " + info.impact + "개" : undefined;
              return <g key={node.key} role="button" tabIndex={0} className="cf-node" aria-label={node.title + " 세부 흐름"}
                onClick={() => open(i)} onKeyDown={e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); open(i); } }}
                transform={`translate(${105 + node.phase * 170},${75 + node.role * 115})`} opacity={active(i) ? 1 : .45}>
                <rect width="150" height="70" rx="12" fill="white" stroke={filtered && active(i) ? "var(--cf-green)" : "#b5c6dc"} strokeWidth={filtered && active(i) ? 3 : 1.5}/>
                <text x="75" y="29" fill="var(--cf-ink)">{node.title} ›</text>
                <text x="75" y="53" fill="#4b6078" className="cf-sub">{caption || node.caption}</text>
              </g>;
            })}
          </svg>
        </div>
        <aside><h3>핵심 질문</h3>{questions.map(([label, title], i) =>
          <button key={label} aria-pressed={question === i + 1} onClick={() => { reset(); ask(question === i+1 ? 0 : i+1); }}>
            <b>Q{i+1}　{label}</b><span>{title}</span>
          </button>)}</aside>
      </div>
      <div className="cf-stores"><strong>저장과 참조</strong>
        {(Object.keys(stores) as Store[]).map(key => <button key={key} aria-pressed={store === key}
          onClick={() => { reset(); inspect(store === key ? undefined : key); }}>{stores[key][0]}</button>)}
      </div>
      <div className="cf-readout" aria-live="polite">
        {filtered && <button onClick={reset}>선택 해제</button>}
        {transfer ? <><b>{edge+1}　{name(transfer[0])} → {name(transfer[1])} · {transfer[2]}</b><p>{transfer[3]}</p></> :
          store ? stores[store][1] : question ? ["사용자가 변경 여부를 결정하고 Codex가 실행합니다. WWW는 요청과 응답을 연결합니다.",
            "본문과 첨부, 스레드 정보, 승인 요청과 결과가 이동합니다. 번호를 눌러 전달 조건을 확인하세요.",
            "파일 변경 요청에 사용자가 응답합니다. 거절하면 변경을 건너뜁니다.",
            "저장 위치를 선택하면 읽고 쓰는 노드를 확인할 수 있습니다.",
            "전송 실패 시 초안을 지키고, 거절하면 쓰기를 생략합니다. 각 노드에서 복구 방법을 확인하세요.",
            "구조에 등록한 테스트 선언 수입니다. 실행 결과는 미확인이며 상세에서 파일을 확인할 수 있습니다.",
            "현재 책임을 직접 참조하는 다른 책임의 수입니다. 타입 전용 참조도 포함합니다."][question-1] :
          "연결선의 번호를 누르면 전달할 데이터와 조건을 확인할 수 있습니다. 점선은 거절 경로입니다."}
      </div>
    </>}
  </article>;
}
