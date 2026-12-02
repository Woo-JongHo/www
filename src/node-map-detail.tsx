/**
 * @architecture arch.chat.workspace
 * @implements RESP-CHAT-WORKSPACE
 */
import { useLayoutEffect, useRef, useState } from "react";
import type { MapNode } from "./shared";
import { MapIcon } from "./node-map-canvas";

type Point = {x:number; y:number};
export type MapAnchor = Pick<DOMRect,"left"|"right"|"top"|"bottom">;
const effects={none:"외부 변경 없음",read:"자료 읽기",write_local:"로컬 자료 변경",write_external:"외부 시스템 변경"};

export function UnitDetail({unit,task,anchor,onClose,onPrevious,onNext}:{unit:MapNode;task:MapNode;anchor:MapAnchor|null;onClose:()=>void;onPrevious?:()=>void;onNext?:()=>void}) {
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
    <div className="unit-detail-body">
      {unit.description && <p className="unit-purpose" title={unit.path+" · "+unit.descriptionLine+"행 함수 설명"}>{unit.description}</p>}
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
