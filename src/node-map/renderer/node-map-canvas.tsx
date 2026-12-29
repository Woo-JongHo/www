/**
 * @architecture arch.chat.workspace
 * @implements RESP-CHAT-WORKSPACE
 */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { MapIO, MapNode } from "../../contracts/model/node-map";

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
const origin:Camera = {x:0,y:8,scale:1};
const clamp = (n:number,min:number,max:number) => Math.min(max,Math.max(min,n));

const storageKey = "www.fta.node-map.layout.three-columns.v2";
const columns = 3;
const columnGap = 32;
const rowGap = 44;
type Offsets = Record<string, Point>;

interface Drag {
  id      : string | null;
  pointer : number;
  start   : Point;
  at      : Point;
  cursor  : Point;
  camera  : Camera;
  liveCamera : Camera;
  offsets : Offsets;
  frame   : number;
}

export function draggedPosition(drag: Pick<Drag, "start" | "at" | "cursor" | "camera" | "liveCamera">): Point {
  const { start, at, cursor, camera, liveCamera } = drag;
  return {
    x: at.x + (cursor.x - start.x + camera.x - liveCamera.x) / liveCamera.scale,
    y: at.y + (cursor.y - start.y + camera.y - liveCamera.y) / liveCamera.scale,
  };
}

function savedOffsets(): Offsets {
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey) || "{}");
    return Object.fromEntries(Object.entries<Point>(saved).filter(([, p]) => p && Number.isFinite(p.x) && Number.isFinite(p.y)));
  } catch { return {}; }
}

function layout(cards: TaskCard[], viewport: number, offsets: Offsets) {
  const width = clamp((viewport - 48 - columnGap * (columns - 1)) / columns, 200, 360);
  const left = Math.max(24, (viewport - columns * width - columnGap * (columns - 1)) / 2);
  const heights = cards.map(({ units }) => 76 + units.length * 32);
  const rowBottoms: number[] = [];
  let top = 16;
  const boxes = cards.map(({ task }, index) => {
    const slot = index % columns;
    const row = Math.floor(index / columns);
    const column = row % 2 === 0 ? slot : columns - 1 - slot;
    if (slot === 0) rowBottoms[row] = top + Math.max(...heights.slice(index, index + columns));
    const offset = offsets[task.id] ?? { x: 0, y: 0 };
    const box = { width, height: heights[index], x: left + column * (width + columnGap) + offset.x, y: top + offset.y };
    if (slot === columns - 1) top = rowBottoms[row] + rowGap;
    return box;
  });
  return { boxes, rowBottoms };
}

function connection(a: Rect, b: Rect, across = false) {
  const aCenter = a.x + a.width / 2;
  const bCenter = b.x + b.width / 2;
  if (across) {
    const leftToRight = aCenter < bCenter;
    const x1 = leftToRight ? a.x + a.width + 4 : a.x - 4;
    const x2 = leftToRight ? b.x - 5 : b.x + b.width + 5;
    if (leftToRight ? x1 < x2 : x1 > x2) {
      const y1 = a.y + 40, y2 = b.y + 40;
      if (y1 === y2) return `M${x1} ${y1} H${x2}`;
      const middle = (x1 + x2) / 2;
      return `M${x1} ${y1} H${middle} V${y2} H${x2}`;
    }
  }
  const y1 = a.y + a.height + 4, y2 = b.y - 5;
  if (y2 >= y1) {
    if (aCenter === bCenter) return `M${aCenter} ${y1} V${y2}`;
    return `M${aCenter} ${y1} V${(y1+y2)/2} H${bCenter} V${y2}`;
  }
  const side = aCenter <= bCenter ? Math.max(a.x+a.width,b.x+b.width)+16 : Math.min(a.x,b.x)-16;
  return `M${aCenter} ${y1} v12 H${side} V${y2-12} H${bCenter} V${y2}`;
}

function edgeSpeed(position: number, span: number) {
  return 640 * (clamp((position - span + 40) / 40, 0, 1) - clamp((40 - position) / 40, 0, 1));
}

type BoundaryResource = { io:MapIO; tasks:string[] };
const ioKinds = {folder:"폴더",file:"파일",external:"외부 시스템",data:"실행 데이터"};
const boundaryTitle = {input:"입력",output:"출력"};
const boundaryHeight = (resources:BoundaryResource[]) => 48 + resources.length * 44;

function projectResources(cards:TaskCard[]) {
  const entries=new Map<string,BoundaryResource>();
  for(const {task,units} of cards) {
    for(const unit of units) {
      for(const io of unit.detail?.io??[]) {
        const key=io.direction+"/"+io.id;
        const entry=entries.get(key)??{io,tasks:[]};
        if(io.boundary && !entry.io.boundary)entry.io=io;
        if(!entry.tasks.includes(task.id))entry.tasks.push(task.id);
        entries.set(key,entry);
      }
    }
  }
  return [...entries.values()].filter(entry=>entry.io.boundary);
}

export function MapCanvas({cards,selected,onSelect,focus,localPaths={}}:{cards:TaskCard[]; selected:string; onSelect:(id:string,anchor:HTMLElement)=>void; focus:{id:string;seq:number}|null;localPaths?:Record<string,string>}) {
  const canvas=useRef<HTMLElement>(null);
  const [size,setSize]=useState({width:1000,height:600,inputHeight:0});
  const resources=useMemo(()=>projectResources(cards),[cards]);
  const inputs=resources.filter(r=>r.io.direction==="input");
  const outputs=resources.filter(r=>r.io.direction==="output");
  const inputHeight=size.inputHeight || boundaryHeight(inputs);
  const homeY=origin.y+(inputs.length?inputHeight+40:0);
  const [camera,setCamera]=useState(()=>({...origin,y:homeY}));
  const previousHome=useRef(homeY);
  const inputCard=useCallback((element:HTMLElement|null)=>{
    if(!element) return;
    const measure=()=>{
      const height=element.offsetHeight;
      setSize(previous=>previous.inputHeight===height?previous:{...previous,inputHeight:height});
    };
    measure();
    const observer=new ResizeObserver(measure);
    observer.observe(element);
    return ()=>observer.disconnect();
  },[]);
  useLayoutEffect(()=>{
    const oldY=previousHome.current;
    previousHome.current=homeY;
    if(oldY!==homeY)setCamera(c=>c.scale===1 && c.x===origin.x && c.y===oldY?{...c,y:homeY}:c);
  },[homeY]);
  const [resourceFocus,setResourceFocus]=useState<{direction:MapIO["direction"];id:string;task:string}|null>(null);
  const resourceSelector=useRef<HTMLSelectElement>(null);
  const linked=resources.find(r=>r.io.direction===resourceFocus?.direction && r.io.id===resourceFocus?.id);
  useLayoutEffect(()=>{if(resourceFocus)resourceSelector.current?.focus({preventScroll:true});},[resourceFocus]);
  const [offsets,setOffsets]=useState<Offsets>(savedOffsets);
  const drag=useRef<Drag|null>(null);
  useEffect(()=>()=>{
    if(drag.current) cancelAnimationFrame(drag.current.frame);
    drag.current=null;
  },[]);
  useLayoutEffect(()=>{
    const el=canvas.current;
    if (!el) return;
    const measure=()=>{
      const {clientWidth:width,clientHeight:height}=el;
      if(width && height) setSize(previous=>previous.width===width && previous.height===height?previous:{...previous,width,height});
    };
    measure();
    const ro=new ResizeObserver(measure);ro.observe(el);
    return ()=>ro.disconnect();
  },[]);
  const {boxes,rowBottoms}=layout(cards,size.width,offsets);
  const boundaries=(["input","output"] as const).flatMap(direction=>{
    const rows=direction==="input"?inputs:outputs;
    if(!rows.length || !boxes.length)return [];
    const id="boundary/"+direction;
    const height=direction==="input"?inputHeight:boundaryHeight(rows);
    const width=direction==="input"?clamp(size.width-48,1,740):boxes[0].width;
    const at=offsets[id]??{x:0,y:0};
    const y=direction==="input"?16-height-40:rowBottoms[rowBottoms.length-1]+rowGap;
    return [{id,direction,rows,box:{x:(size.width-width)/2+at.x,y:y+at.y,width,height}}];
  });
  const allBoxes=[...boxes,...boundaries.map(b=>b.box)];
  const left=allBoxes.length ? Math.min(...allBoxes.map(b=>b.x))-24 : 0;
  const top=allBoxes.length ? Math.min(...allBoxes.map(b=>b.y))-24 : 0;
  const width=allBoxes.length ? Math.max(...allBoxes.map(b=>b.x+b.width))+24-left : 1;
  const height=allBoxes.length ? Math.max(...allBoxes.map(b=>b.y+b.height))+24-top : 1;
  function goToResource(resource:BoundaryResource,task:string) {
    const box=boxes[cards.findIndex(c=>c.task.id===task)];
    if(!box)return;
    setResourceFocus({id:resource.io.id,direction:resource.io.direction,task});
    setCamera({scale:1,x:(size.width-box.width)/2-box.x,y:68-box.y});
  }
  useLayoutEffect(()=>{if(drag.current) drag.current.liveCamera=camera;},[camera]);
  function moveCard() {
    const d=drag.current;
    if (!d?.id) return;
    d.offsets={...d.offsets,[d.id]:draggedPosition(d)};
    setOffsets(d.offsets);
  }
  function finishDrag(pointer:number) {
    const d=drag.current;
    if (!d || d.pointer!==pointer) return;
    cancelAnimationFrame(d.frame);
    drag.current=null;
    if (d.id) {
      try { localStorage.setItem(storageKey,JSON.stringify(d.offsets)); } catch {}
    }
  }
  function followEdge(el:HTMLElement,d:Drag) {
    let previous=performance.now();
    function step(now:number) {
      if (drag.current!==d) return;
      const r=el.getBoundingClientRect(), elapsed=Math.min(now-previous,50)/1000;
      previous=now;
      const dx=edgeSpeed(d.cursor.x-r.left,r.width)*elapsed;
      const dy=edgeSpeed(d.cursor.y-r.top,r.height)*elapsed;
      if (dx || dy) {
        const c=d.liveCamera;
        d.liveCamera={...c,x:c.x-dx,y:c.y-dy};
        setCamera(d.liveCamera);
        moveCard();
      }
      d.frame=requestAnimationFrame(step);
    }
    d.frame=requestAnimationFrame(step);
  }
  function zoom(factor:number,point:Point) {
    setCamera(c=>{
      const scale=clamp(c.scale*factor,Math.min(c.scale,0.05),1.8);
      return {scale,x:point.x-(point.x-c.x)*scale/c.scale,y:point.y-(point.y-c.y)*scale/c.scale};
    });
  }
  useEffect(()=>{
    const el=canvas.current;
    if (!el) return;
    function wheel(e:WheelEvent) {
      e.preventDefault();
      if (drag.current) return;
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
      setResourceFocus(null);
      setCamera({scale:0.9,x:(size.width-focusW*.9)/2-focusX*.9,y:58-focusY*.9});
    }
  },[focus,size.width]); // 선택 또는 상세 패널 너비 변경 시에만 중심을 옮긴다.
  function fit(scope: Rect[]) {
    if (!scope.length) return;
    const x = Math.min(...scope.map(b => b.x));
    const y = Math.min(...scope.map(b => b.y));
    const w = Math.max(...scope.map(b => b.x + b.width)) - x;
    const h = Math.max(...scope.map(b => b.y + b.height)) - y;
    const scale = Math.min(Math.max(1, size.width - 48) / w, Math.max(1, size.height - 92) / h, 1);
    setCamera({scale,x:(size.width-w*scale)/2-x*scale,y:16+(size.height-92-h*scale)/2-y*scale});
  }
  function renderBoundary(direction:MapIO["direction"]) {
    const boundary=boundaries.find(b=>b.direction===direction);
    if(!boundary)return null;
    const {id,rows,box}=boundary;
    return <article key={id} className="task-card boundary-card" data-boundary={direction} ref={direction==="input"?inputCard:undefined}
        aria-label={"프로젝트 "+boundaryTitle[direction]} style={{left:box.x,top:box.y,width:box.width,height:direction==="input"?"auto":box.height}}>
        <header className="boundary-header" data-drag={id} title="끌어서 카드 배치"><h2>{boundaryTitle[direction]}</h2></header>
        {rows.map(resource=>{
          const {io}=resource;
          if(direction==="input" && io.guide) {
            const local=io.pathKey && localPaths[io.pathKey];
            return <button key={io.id} className="boundary-row input-guide" onClick={()=>goToResource(resource,resource.tasks[0])}>
              <strong>{io.label}</strong>
              <span className="input-guide-fields">
                <small>{local?"폴더":"기본 폴더"}</small><span>{local || io.guide.folder}</span>
                <small>양식</small><span>{io.guide.format}</span>
                <small>담당</small><span>{io.guide.owner}</span>
              </span>
            </button>;
          }
          return <button className="boundary-row" key={io.id}
          title={[resource.io.label,resource.io.condition,resource.tasks.map(id=>cards.find(c=>c.task.id===id)?.task.name).join(" · ")].filter(Boolean).join("\n")}
          onClick={()=>goToResource(resource,resource.tasks[0])}>
          <span className="boundary-name"><strong>{resource.io.label}</strong>{resource.io.condition && <small>{resource.io.condition}</small>}</span>
          <small>{ioKinds[resource.io.kind]}</small><MapIcon name="chevron"/>
        </button>;})}
      </article>;
  }
  const mid={x:size.width/2,y:size.height/2};
  return <section ref={canvas} className="canvas-area" aria-label="Task와 Unit 구성 지도" tabIndex={0}
    onKeyDown={e=>{
      if(e.target!==e.currentTarget) return;
      const delta:Record<string,Point>={ArrowRight:{x:-60,y:0},ArrowLeft:{x:60,y:0},ArrowDown:{x:0,y:-60},ArrowUp:{x:0,y:60}};
      if(delta[e.key]) { e.preventDefault();setCamera(c=>({...c,x:c.x+delta[e.key].x,y:c.y+delta[e.key].y})); }
    }}
    onPointerDown={e=>{
      if(drag.current || e.button!==0 || !(e.target instanceof Element) || e.target.closest("button,input,select,.minimap-panel,.canvas-controls,.boundary-focus")) return;
      const header=e.target.closest<HTMLElement>("[data-drag]");
      if(!header && e.target.closest("article")) return;
      const id=header?.dataset.drag || null;
      const cursor={x:e.clientX,y:e.clientY};
      drag.current={id,start:cursor,cursor,camera,liveCamera:camera,offsets,frame:0,at:id?(offsets[id]??{x:0,y:0}):camera,pointer:e.pointerId};
      e.currentTarget.setPointerCapture(e.pointerId);
    }}
    onPointerMove={e=>{
      const d=drag.current;
      if(!d || d.pointer!==e.pointerId) return;
      const dx=e.clientX-d.start.x,dy=e.clientY-d.start.y;
      if(d.id) {
        if (!d.frame) followEdge(e.currentTarget,d);
        d.cursor={x:e.clientX,y:e.clientY};
        moveCard();
      } else setCamera(c=>({...c,x:d.at.x+dx,y:d.at.y+dy}));
    }}
    onPointerUp={e=>finishDrag(e.pointerId)}
    onPointerCancel={e=>finishDrag(e.pointerId)}
    onLostPointerCapture={e=>finishDrag(e.pointerId)}>

    <div className="map-world" style={{transform:`translate(${camera.x}px,${camera.y}px) scale(${camera.scale})`}}>
      <svg className="connections" style={{left,top,width,height}} viewBox={`${left} ${top} ${width} ${height}`} aria-hidden="true"><defs><marker id="map-arrow" markerWidth="7" markerHeight="7" refX="5" refY="3.5" orient="auto"><path d="M1 1 5 3.5 1 6" stroke="#778498" fill="none"/></marker></defs>
        {boundaries.map(({id,direction,box})=><path key={id} className="connector" markerEnd="url(#map-arrow)"
          d={direction==="input"?connection(box,boxes[0]):connection(boxes[boxes.length-1],box)}/>)}
        {boxes.slice(1).map((b,i)=>{
          if(cards[i].task.parent!==cards[i+1].task.parent) return null;
          const sameRow=(i+1)%columns!==0;
          return <path key={cards[i+1].task.id} d={connection(boxes[i],b,sameRow)} className="connector" markerEnd="url(#map-arrow)"/>;
        })}
      </svg>
      {renderBoundary("input")}
      {cards.map(({task,units},i)=>{
        const b=boxes[i], number=String(i+1).padStart(2,"0");
        return <article key={task.id} data-task={task.id} aria-label={task.name} className={"task-card"+(units.some(u=>u.id===selected)?" selected-task":"")+(linked?.tasks.includes(task.id)?" resource-related":"")} style={{left:b.x,top:b.y,width:b.width,height:b.height}}>
          <div className="task-header" data-drag={task.id} title="끌어서 카드 배치"><div className="task-eyebrow"><span>TASK {number}</span>{units.length>0 && <button type="button" className="task-detail-link" data-task-detail={task.id} title={task.name+" 단계별 상세"} onClick={e=>onSelect(units[0].id,e.currentTarget)}>인자·반환·로그</button>}</div>
            <div className="task-heading"><span className="task-icon">{number}</span><h2>{task.name}</h2></div></div>
          <div className="task-units">{units.map((u,j)=><button key={u.id} data-unit={u.id} aria-pressed={selected===u.id} className={"unit-row"+(selected===u.id?" active":"")} onClick={e=>onSelect(u.id,e.currentTarget)}>
            <span className="unit-index">{j+1}</span><span className="unit-label">{u.name}</span>
            <span className={"unit-side "+(u.policy?.effect==="write_external"?"external":u.policy?.effect==="write_local"?"local":"")}/><MapIcon name="chevron"/></button>)}</div>
        </article>;
      })}
      {renderBoundary("output")}
    </div>
    {linked && <nav className="boundary-focus" aria-label="관련 Task 이동"><strong>{linked.io.label}</strong>
      <select ref={resourceSelector} aria-label="관련 Task" value={resourceFocus?.task} onChange={e=>goToResource(linked,e.target.value)}>
        {cards.filter(c=>linked.tasks.includes(c.task.id)).map(({task})=><option key={task.id} value={task.id}>{task.name}</option>)}
      </select><button className="icon-button" aria-label="관련 Task 강조 해제" onClick={()=>setResourceFocus(null)}><MapIcon name="close"/></button></nav>}
    <div className="canvas-controls"><button className="icon-button" aria-label="축소" onClick={()=>zoom(1/1.2,mid)}><MapIcon name="minus"/></button><output>{Math.round(camera.scale*100)}%</output>
      <button className="icon-button" aria-label="확대" onClick={()=>zoom(1.2,mid)}><MapIcon name="plus"/></button><span className="control-divider"/>
      <button className="control-label" onClick={()=>fit(boxes)}><MapIcon name="fit"/>흐름 보기</button>
      <button className="control-label" onClick={()=>fit(allBoxes)}>전체 보기</button>
      <button className="icon-button" aria-label="카드 배치 초기화" onClick={()=>{try{localStorage.removeItem(storageKey);}catch{}setOffsets({});setResourceFocus(null);setCamera({...origin,y:homeY});}}><MapIcon name="reset"/></button></div>
    <div className="minimap-panel"><div className="minimap-label">NAVIGATOR <span>{cards.length} TASKS</span></div>
      <svg id="minimap" viewBox={`${left} ${top} ${width} ${height}`} aria-label="미니맵 위치 이동" role="img" onClick={e=>{
        const matrix=e.currentTarget.getScreenCTM();if(!matrix) return;
        const pt=new DOMPoint(e.clientX,e.clientY).matrixTransform(matrix.inverse());
        setCamera(c=>({...c,x:mid.x-pt.x*c.scale,y:mid.y-pt.y*c.scale}));
      }}>
        {boundaries.map(({id,box})=><rect key={id} {...box} fill="var(--map-accent)"/>)}
        {boxes.map((b,i)=><rect key={cards[i].task.id} {...b} fill={linked?.tasks.includes(cards[i].task.id)||cards[i].units.some(u=>u.id===selected)?"var(--map-accent)":"#49566d"}/>)}
        <rect x={-camera.x/camera.scale} y={-camera.y/camera.scale} width={size.width/camera.scale} height={size.height/camera.scale} fill="#c3b3e516" stroke="#b8a8d6" vectorEffect="non-scaling-stroke"/>
      </svg></div>
    <div className="canvas-hint">빈 공간을 끌어 이동 · Ctrl + 휠로 확대 · Task 제목을 끌어 배치</div>
  </section>;
}
