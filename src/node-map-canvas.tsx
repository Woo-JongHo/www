/**
 * @architecture arch.chat.workspace
 * @implements RESP-CHAT-WORKSPACE
 */
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { MapNode } from "./shared";

const paths = {
  map:"M3 3h6v6H3z M15 15h6v6h-6z M9 6h7q2 0 2 2v7 M6 9v7q0 2 2 2h7",
  list:"M9 6h12 M9 12h12 M9 18h12 M3 6h2 M3 12h2 M3 18h2",
  search:"M17 17l4 4 M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0",
  plus:"M12 5v14 M5 12h14", minus:"M5 12h14", close:"M6 6l12 12 M18 6 6 18",
  fit:"M3 9V3h6 M15 3h6v6 M3 15v6h6 M21 15v6h-6",
  reset:"M3 4v7h7 M3 11a9 9 0 1 1 3 7", chevron:"m9 5 7 7-7 7",
  info:"M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0 M12 11v6 M12 7v1",
};
export function MapIcon({name}:{name:keyof typeof paths}) {
  return <svg viewBox="0 0 24 24" aria-hidden="true"><path d={paths[name]}/></svg>;
}
export interface TaskCard { task:MapNode; units:MapNode[] }
type Point = {x:number; y:number};
type Camera = Point & {scale:number};
type Rect = Point & {width:number; height:number};
const origin:Camera = {x:12,y:12,scale:1};
const clamp = (n:number,min:number,max:number) => Math.min(max,Math.max(min,n));

function layout(cards:TaskCard[], narrow:boolean, viewport:number, offsets:Record<string,Point>) {
  const cols = narrow ? 1 : 3;
  const width = narrow ? clamp(viewport-48,230,390) : 304;
  const boxes:Rect[] = [];
  let y=15;
  for (let i=0;i<cards.length;i+=cols) {
    let tallest=0;
    for (let j=i;j<Math.min(i+cols,cards.length);j++) {
      const height=103+cards[j].units.length*32;
      const delta=offsets[cards[j].task.id];
      boxes.push({width,height,x:Math.max(0,20+(j-i)*(width+82)+(delta?.x??0)),y:Math.max(0,y+(delta?.y??0))});
      tallest=Math.max(tallest,height);
    }
    y+=tallest+52;
  }
  return boxes;
}

export function MapCanvas({cards,selected,onSelect,focus}:{cards:TaskCard[]; selected:string; onSelect:(id:string,anchor:HTMLElement)=>void; focus:{id:string;seq:number}|null}) {
  const canvas=useRef<HTMLElement>(null);
  const [size,setSize]=useState({width:1000,height:600});
  const [camera,setCamera]=useState(origin);
  const narrow=size.width<580;
  const storageKey="www.fta.node-map.layout."+(narrow?"single":"multi");
  const [offsets,setOffsets]=useState<Record<string,Point>>({});
  const drag=useRef<{id:string|null;start:Point;at:Point;pointer:number}|null>(null);
  useLayoutEffect(()=>{
    const el=canvas.current;
    if (!el) return;
    const measure=()=>{ if(el.clientWidth && el.clientHeight) setSize({width:el.clientWidth,height:el.clientHeight}); };
    measure();
    const ro=new ResizeObserver(measure);ro.observe(el);
    return ()=>ro.disconnect();
  },[]);
  useEffect(()=>{
    try {
      const saved=JSON.parse(localStorage.getItem(storageKey) || "{}");
      setOffsets(Object.fromEntries(Object.entries<Point>(saved).filter(([,p])=>p && Number.isFinite(p.x) && Number.isFinite(p.y))));
    } catch { setOffsets({}); }
  },[storageKey]);
  const boxes=layout(cards,narrow,size.width,offsets);
  const width=Math.max(200,...boxes.map(b=>b.x+b.width+22));
  const height=Math.max(180,...boxes.map(b=>b.y+b.height+22));
  const cameraRef=useRef(camera);
  cameraRef.current=camera;
  function zoom(factor:number,point:Point) {
    setCamera(c=>{
      const scale=clamp(c.scale*factor,0.15,1.8);
      return {scale,x:point.x-(point.x-c.x)*scale/c.scale,y:point.y-(point.y-c.y)*scale/c.scale};
    });
  }
  useEffect(()=>{
    const el=canvas.current;
    if (!el) return;
    function wheel(e:WheelEvent) {
      e.preventDefault();
      const r=el!.getBoundingClientRect();
      if(e.ctrlKey || e.metaKey) zoom(e.deltaY<0?1.12:1/1.12,{x:e.clientX-r.left,y:e.clientY-r.top});
      else setCamera(c=>({...c,x:c.x-e.deltaX,y:c.y-e.deltaY}));
    }
    el.addEventListener("wheel",wheel,{passive:false});
    return ()=>el.removeEventListener("wheel",wheel);
  },[]);
  const focusBox=boxes[cards.findIndex(c=>c.task.id===focus?.id)];
  const focusX=focusBox?.x, focusY=focusBox?.y, focusW=focusBox?.width;
  useEffect(()=>{
    if (focus && focusX!==undefined && focusY!==undefined && focusW) {
      setCamera({scale:0.9,x:(size.width-focusW*.9)/2-focusX*.9,y:58-focusY*.9});
    }
  },[focus,size.width]); // 선택 또는 상세 패널 너비 변경 시에만 중심을 옮긴다.
  function fit(){
    const scale=clamp(Math.min((size.width-40)/width,(size.height-106)/height),.05,1);
    setCamera({scale,x:(size.width-width*scale)/2,y:46+(size.height-106-height*scale)/2});
  }
  const mid={x:size.width/2,y:size.height/2};
  return <section ref={canvas} className="canvas-area" aria-label="Task와 Unit 구성 지도" tabIndex={0}
    onKeyDown={e=>{
      if(e.target!==e.currentTarget) return;
      const delta:Record<string,Point>={ArrowRight:{x:-60,y:0},ArrowLeft:{x:60,y:0},ArrowDown:{x:0,y:-60},ArrowUp:{x:0,y:60}};
      if(delta[e.key]) { e.preventDefault();setCamera(c=>({...c,x:c.x+delta[e.key].x,y:c.y+delta[e.key].y})); }
    }}
    onPointerDown={e=>{
      if(e.button!==0 || !(e.target instanceof Element) || e.target.closest("button,input,.minimap-panel,.canvas-controls")) return;
      const header=e.target.closest<HTMLElement>("[data-drag]");
      if(!header && e.target.closest("article")) return;
      const id=header?.dataset.drag || null;
      drag.current={id,start:{x:e.clientX,y:e.clientY},at:id?(offsets[id]??{x:0,y:0}):camera,pointer:e.pointerId};
      e.currentTarget.setPointerCapture(e.pointerId);
    }}
    onPointerMove={e=>{
      const d=drag.current;
      if(!d || d.pointer!==e.pointerId) return;
      const dx=e.clientX-d.start.x,dy=e.clientY-d.start.y;
      if(d.id) {
        const id=d.id;
        setOffsets(old=>({...old,[id]:{x:d.at.x+dx/cameraRef.current.scale,y:d.at.y+dy/cameraRef.current.scale}}));
      } else setCamera(c=>({...c,x:d.at.x+dx,y:d.at.y+dy}));
    }}
    onLostPointerCapture={()=>{
      if(drag.current?.id) { try {localStorage.setItem(storageKey,JSON.stringify(offsets));} catch {} }
      drag.current=null;
    }}>

    <div className="map-world" style={{width,height,transform:`translate(${camera.x}px,${camera.y}px) scale(${camera.scale})`}}>
      <svg className="connections" style={{width,height}} aria-hidden="true"><defs><marker id="map-arrow" markerWidth="7" markerHeight="7" refX="5" refY="3.5" orient="auto"><path d="M1 1 5 3.5 1 6" stroke="#778498" fill="none"/></marker></defs>
        {boxes.slice(1).map((b,i)=>{
          if(cards[i].task.parent!==cards[i+1].task.parent) return null;
          const a=boxes[i];
          const same=Math.abs(a.y-b.y)<20;
          const sx=same?a.x+a.width+4:a.x+a.width/2,sy=same?a.y+32:a.y+a.height+3;
          const ex=same?b.x-6:b.x+b.width/2,ey=same?b.y+32:b.y-5;
          const bend=Math.max(sy,...boxes.filter(box=>Math.abs(box.y-a.y)<20).map(box=>box.y+box.height))+22;
          const d=same?`M${sx} ${sy} C${sx+40} ${sy} ${ex-40} ${ey} ${ex} ${ey}`:`M${sx} ${sy} V${bend} H${ex} V${ey}`;
          return <path key={cards[i+1].task.id} d={d} className="connector" markerEnd="url(#map-arrow)" strokeDasharray={same?undefined:"4 5"}/>;
        })}
      </svg>
      {cards.map(({task,units},i)=>{
        const b=boxes[i], number=String(i+1).padStart(2,"0");
        return <article key={task.id} data-task={task.id} aria-label={task.name} className={"task-card"+(units.some(u=>u.id===selected)?" selected-task":"")} style={{left:b.x,top:b.y,width:b.width,height:b.height}}>
          <div className="task-header" data-drag={task.id} title="끌어서 카드 배치"><div className="task-eyebrow"><span>TASK {number}</span><span className="task-unit-count">{units.length} UNITS</span></div>
            <div className="task-heading"><span className="task-icon">{number}</span><h2>{task.name}</h2></div></div>
          <div className="task-units">{units.map((u,j)=><button key={u.id} data-unit={u.id} aria-pressed={selected===u.id} className={"unit-row"+(selected===u.id?" active":"")} onClick={e=>onSelect(u.id,e.currentTarget)}>
            <span className="unit-index">{j+1}</span><span className="unit-label">{u.name}</span>
            <span className={"unit-side "+(u.policy?.effect==="write_external"?"external":u.policy?.effect==="write_local"?"local":"")}/><MapIcon name="chevron"/></button>)}</div>
          <footer className="task-footer"><span>Task 주소</span><code>{task.id}</code></footer>
        </article>;
      })}
    </div>
    <div className="canvas-controls"><button className="icon-button" aria-label="축소" onClick={()=>zoom(1/1.2,mid)}><MapIcon name="minus"/></button><output>{Math.round(camera.scale*100)}%</output>
      <button className="icon-button" aria-label="확대" onClick={()=>zoom(1.2,mid)}><MapIcon name="plus"/></button><span className="control-divider"/>
      <button className="control-label" onClick={fit}><MapIcon name="fit"/>전체 보기</button>
      <button className="icon-button" aria-label="카드 배치 초기화" onClick={()=>{try{localStorage.removeItem(storageKey);}catch{}setOffsets({});setCamera(origin);}}><MapIcon name="reset"/></button></div>
    <div className="minimap-panel"><div className="minimap-label">NAVIGATOR <span>{cards.length} TASKS</span></div>
      <svg id="minimap" viewBox={`0 0 ${width} ${height}`} aria-label="미니맵 위치 이동" role="img" onClick={e=>{
        const matrix=e.currentTarget.getScreenCTM();if(!matrix) return;
        const pt=new DOMPoint(e.clientX,e.clientY).matrixTransform(matrix.inverse());
        setCamera(c=>({...c,x:mid.x-pt.x*c.scale,y:mid.y-pt.y*c.scale}));
      }}>
        {boxes.map((b,i)=><rect key={cards[i].task.id} {...b} fill={cards[i].units.some(u=>u.id===selected)?"#79c7bb":"#49566d"}/>)}
        <rect x={-camera.x/camera.scale} y={-camera.y/camera.scale} width={size.width/camera.scale} height={size.height/camera.scale} fill="#c3b3e516" stroke="#b8a8d6" vectorEffect="non-scaling-stroke"/>
      </svg></div>
    <div className="canvas-hint">빈 공간을 끌어 이동 · Ctrl + 휠로 확대 · Task 제목을 끌어 배치</div>
  </section>;
}
