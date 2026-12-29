/**
 * @architecture arch.chat.workspace
 * @implements RESP-CHAT-WORKSPACE
 */
import { useLayoutEffect, useRef, useState } from "react";
import { examplesForUnit } from "./node-map-log-examples";
import type { FunctionContract, MapIO, MapLog, MapLogExample, MapNode, UnitMapDetail } from "../../contracts/model/node-map";
import { MapIcon } from "./node-map-canvas";

type Point = {x:number; y:number};
export type MapAnchor = Pick<DOMRect,"left"|"right"|"top"|"bottom">;
const effects={none:"외부 변경 없음",read:"자료 읽기",write_local:"로컬 자료 변경",write_external:"외부 시스템 변경"};

const ioKinds={folder:"폴더",file:"파일",external:"외부 시스템",data:"작업 데이터"};
const logGroups:Record<MapLog["kind"],string>={success:"성공",failure:"실패",summary:"결과 집계",warning:"경고·건너뜀",progress:"진행",runner:"Unit 실행기"};

function ioPath(item:MapIO,paths:Record<string,string>){
  const base=item.pathKey && paths[item.pathKey];
  if(!base) return undefined;
  if(!item.relative) return base;
  const separator=base.includes("\\")?"\\":"/";
  return base.replace(/[\\/]+$/,"")+separator+item.relative.split(/[\\/]+/).join(separator);
}

function CallValues({value}:{value?:FunctionContract}) {
  if(!value)return <p>이전 지도에 저장된 함수입니다. 소스 연결 후 인자와 반환값을 확인할 수 있습니다.</p>;
  return <div className="call-values"><strong>인자값</strong>{value.parameters.length ? value.parameters.map(p=>
    <div key={p.name}><code>{p.name}</code><pre>{p.value}</pre></div>) : <p>인자 없음</p>}
    <strong>반환값 · 형식</strong><pre>{value.returns}</pre></div>;
}

function LogExample({log}:{log:MapLogExample}) {
  return <div className="unit-log"><small>{logGroups[log.kind]} · {log.source==="observed"?"실행 기록 예시":"예상 출력 예시"}</small>
    <pre>[{log.level}] {log.message}</pre></div>;
}

function BusinessDetail({id,detail,localPaths}:{id:string;detail:UnitMapDetail;localPaths:Record<string,string>}) {
  const logs=examplesForUnit(id,detail.logs);
  const primary:MapLogExample[]=[];
  for(const kind of ["success","failure","summary","warning","progress"] as const){
    const example=logs.find(log=>log.kind===kind);
    if(example)primary.push(example);
  }
  if(!primary.length && logs.length)primary.push(logs[0]);
  const more=logs.filter(log=>!primary.includes(log));
  return <div className="unit-business">
    <section aria-label="함수 입출력"><h3>함수 입출력 <small>값 예시</small></h3><CallValues value={detail.contract}/></section>
    <section aria-label="실행 로그 예시"><h3>실행 로그 예시</h3>
      {primary.map((log,i)=><LogExample log={log} key={i}/>)}
      {!logs.length && <p>이 단계에서 확인할 수 있는 출력 예시가 없습니다.</p>}
      {more.length>0 && <details><summary>로그 예시 더 보기 ({more.length})</summary>{more.map((log,i)=><LogExample log={log} key={i}/>)}</details>}
    </section>
    <details><summary>연결된 자료</summary>{(["input","output"] as const).map(direction=>{
      const items=detail.io.filter(i=>i.direction===direction);
      return <div key={direction} className="unit-io"><strong>{direction==="input"?"입력":"출력"}</strong>
        {items.length===0 && <small>확인된 항목 없음</small>}
        {items.map(i=>{
          const local=ioPath(i,localPaths);
          return <div key={i.id}><span>{ioKinds[i.kind]}</span> {i.label}{i.condition && <small>{i.condition}</small>}
            {i.relative && <code>{i.relative}</code>}{local && <details><summary>이 PC의 설정 경로</summary><code>{local}</code></details>}</div>;
        })}</div>;
    })}</details>
    <section><h3>처리 단계</h3><ol>{detail.steps.map((s,i)=><li key={i}><details>
      <summary>{s.title}</summary>{s.condition && <p>{s.condition}</p>}<code>{s.symbol}() · {s.path}:{s.line}–{s.endLine}</code>
      <CallValues value={s.contract}/>{s.code && <pre>{s.code}</pre>}</details></li>)}</ol>
      {!!detail.unresolved.length && <details><summary>코드로 확정할 수 없는 호출 ({detail.unresolved.length})</summary>
        <ul>{detail.unresolved.map((s,i)=><li key={i}>{s}</li>)}</ul></details>}</section>

  </div>;
}

export function UnitDetail({unit,task,anchor,onClose,onPrevious,onNext,siblings,onChoose,localPaths={}}:{siblings:MapNode[];onChoose:(id:string)=>void;localPaths?:Record<string,string>;unit:MapNode;task:MapNode;anchor:MapAnchor|null;onClose:()=>void;onPrevious?:()=>void;onNext?:()=>void}) {
  const ref=useRef<HTMLElement>(null);
  const close=useRef<HTMLButtonElement>(null);
  const drag=useRef<{start:Point;from:Point}|null>(null);
  const [bounds,setBounds]=useState({width:0,height:0});
  const [initial,setInitial]=useState<Point>({x:8,y:8});
  const [manual,setManual]=useState<Point>();
  useLayoutEffect(()=>{
    const el=ref.current, parent=el?.parentElement;
    if(!el || !parent) return;
    function place(){
      if(!el || !parent) return;
      const area=parent.getBoundingClientRect(),card=el.getBoundingClientRect();
      const width=Math.max(8,area.width-card.width-8),height=Math.max(8,area.height-card.height-8);
      const after=(anchor?.right??area.left)-area.left+10;
      const before=(anchor?.left??area.left)-area.left-card.width-10;
      const x=after<=width?after:before>=8?before:(area.width-card.width)/2;
      const y=(anchor?.top??area.top)-area.top;
      setBounds({width,height});
      setInitial({x,y:before<8 && after>width && anchor ? anchor.bottom-area.top+6 : y});
    }
    setManual(undefined);
    place();
    const observer=new ResizeObserver(place);
    observer.observe(parent);observer.observe(el);
    close.current?.focus({preventScroll:true});
    return ()=>observer.disconnect();
  },[anchor]);
  const p=manual??initial;
  const x=Math.max(8,Math.min(bounds.width,p.x)),y=Math.max(8,Math.min(bounds.height,p.y));
  return <aside ref={ref} className="unit-detail" role="dialog" aria-label={unit.name+" 상세"} style={{left:x,top:y}}>
    <header className="detail-grip" title="끌어서 상세 카드 이동"
      onPointerDown={e=>{
        if(e.button!==0 || (e.target instanceof Element && e.target.closest("button"))) return;
        drag.current={start:{x:e.clientX,y:e.clientY},from:{x,y}};
        e.currentTarget.setPointerCapture(e.pointerId);
      }}
      onPointerMove={e=>{const d=drag.current;if(d)setManual({x:d.from.x+e.clientX-d.start.x,y:d.from.y+e.clientY-d.start.y});}}
      onLostPointerCapture={()=>{drag.current=null;}}>
      <div><small>{task.name} · {unit.id}</small><h2>{unit.name}</h2></div>
      <button type="button" ref={close} className="icon-button" onClick={onClose} aria-label="Unit 상세 닫기"><MapIcon name="close"/></button>
    </header>
    <div key={unit.id} className="unit-detail-body">
      {siblings.length>1 && <label className="unit-stage-choice">Task 단계
        <select value={unit.id} onChange={e=>onChoose(e.target.value)}>{siblings.map((u,i)=><option value={u.id} key={u.id}>{i+1}. {u.name}</option>)}</select></label>}
      {unit.description && <p className="unit-purpose" title={unit.path+" · "+unit.descriptionLine+"행 함수 설명"}>{unit.description}</p>}
      {unit.detail ? <BusinessDetail id={unit.id} detail={unit.detail} localPaths={localPaths}/> : <p>이전 지도입니다. FTA 소스를 연결해 단계와 로그를 갱신하세요.</p>}
      <section><h3>실행 정책 <small>rpa-map.yaml</small></h3>
        <dl><dt>영향 범위</dt><dd>{unit.policy?effects[unit.policy.effect]:"미선언"}</dd>
          <dt>실패 시</dt><dd>{unit.policy?.abort==null?"미선언":unit.policy.abort?"중단":"계속 진행"}</dd>
          <dt>재실행</dt><dd>{typeof unit.policy?.rerun!=="boolean"?"확인 필요":unit.policy.rerun?"가능":"주의 필요"}</dd></dl></section>
      <section><h3>구현 위치</h3><code>{unit.path} · {unit.line}–{unit.endLine}행</code>
        <details key={unit.id}><summary>{unit.symbol}() 코드 보기</summary><pre>{unit.code??"저장된 함수 본문이 없습니다."}</pre></details></section>
    </div>
    <footer className="unit-step"><button disabled={!onPrevious} onClick={onPrevious}>‹ 이전 Unit</button><button disabled={!onNext} onClick={onNext}>다음 Unit ›</button></footer>
  </aside>;
}
