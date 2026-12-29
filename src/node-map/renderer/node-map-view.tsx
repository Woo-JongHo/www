/**
 * @moduleApi
 * @architecture arch.chat.workspace
 * @implements RESP-CHAT-WORKSPACE
 */
import { useCallback, useEffect, useReducer, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { FtaNodeMap, MapNode } from "../../contracts/model/node-map";
import type { WorkspaceSelection } from "../../contracts/model/workspace";
import { UnitDetail, type MapAnchor } from "./node-map-detail";
import { MapCanvas, MapIcon } from "./node-map-canvas";
import { useSessionApi } from "../../bridge/renderer/session-api";

type MapMode = "map" | "list";
interface MapNavigation {
  mode      : MapMode;
  selection : string;
  anchor    : MapAnchor | null;
  query     : string;
  focus     : { id: string; seq: number } | null;
  opened    : string;
}
type MapAction =
  | { type: "mode"; mode: MapMode }
  | { type: "query"; query: string }
  | { type: "choose"; id: string }
  | { type: "initial"; id: string; parent: string }
  | { type: "open"; id: string; anchor: MapAnchor; parent?: string | null };

export const initialMapNavigation: MapNavigation = {
  mode: "map", selection: "", anchor: null, query: "", focus: null, opened: "",
};

export function navigateMap(state: MapNavigation, action: MapAction): MapNavigation {
  switch (action.type) {
    case "mode":   return { ...state, mode: action.mode, selection: "", anchor: null };
    case "query":  return { ...state, query: action.query };
    case "choose": return { ...state, selection: action.id, anchor: action.id ? state.anchor : null };
    case "initial":
      if (state.opened === action.id) return state;
      return {
        ...state, selection: action.id, opened: action.id, anchor: null,
        focus: { id: action.parent, seq: (state.focus?.seq ?? 0) + 1 },
      };
    case "open":
      return {
        ...state, selection: action.id, anchor: action.anchor, query: "",
        focus: action.parent ? { id: action.parent, seq: (state.focus?.seq ?? 0) + 1 } : state.focus,
      };
  }
}

export function NodeMapView({workspace,initialUnit}:{workspace:WorkspaceSelection;initialUnit?:string}) {
  const api=useSessionApi();
  const {sessionId,workspaceKey,selectionEpoch,processEpoch}=workspace;
  const [root,setRoot]=useState<ShadowRoot|null>(null);
  const host=useCallback((el:HTMLElement|null)=>{if(el) setRoot(el.shadowRoot || el.attachShadow({mode:"open"}));},[]);
  const [{map,error},setSnapshot]=useState<{map?:FtaNodeMap; error:string}>({error:""});
  const [revision,setRevision]=useState(0);
  const [navigation,dispatch]=useReducer(navigateMap,initialMapNavigation);
  const {mode,selection,anchor,query,focus}=navigation;
  const select=(id:string)=>dispatch({type:"choose",id});
  const setQuery=(query:string)=>dispatch({type:"query",query});
  const searchInput=useRef<HTMLInputElement>(null);
  const returnButton=useRef<HTMLElement|null>(null);
  useEffect(()=>{
    let current=true, reading=false;
    async function read(){
      if(reading) return;
      reading=true;
      try {
        const data=await api.ftaNodeMap({sessionId,workspaceKey,selectionEpoch,processEpoch});
        if(current) setSnapshot({map:data,error:""});
      } catch(cause){if(current) setSnapshot(previous=>({...previous,error:String(cause)}));}
      finally{reading=false;}
    }
    void read();const timer=window.setInterval(read,10000);
    return ()=>{current=false;window.clearInterval(timer);};
  },[api,sessionId,workspaceKey,selectionEpoch,processEpoch,revision]);
  const nodes=map?.nodes??[], units=nodes.filter(n=>n.kind==="unit");
  const cards=nodes.filter(n=>n.kind==="task").map(task=>({task,units:units.filter(u=>u.parent===task.id)}));
  const unit=units.find(n=>n.id===selection),task=cards.find(c=>c.task.id===unit?.parent);
  useEffect(()=>{
    if (!initialUnit || navigation.opened===initialUnit) return;
    const found=map?.nodes.find(item=>item.kind==="unit" && item.id===initialUnit);
    if(found?.parent) dispatch({type:"initial",id:found.id,parent:found.parent});
  },[initialUnit,map,navigation.opened]);
  const term=query.trim().toLocaleLowerCase();
  const matches=(n:MapNode)=>[n.name,n.id,n.symbol,n.path].some(s=>s?.toLocaleLowerCase().includes(term));
  const results=cards.flatMap(c=>c.units.filter(u=>matches(c.task)||matches(u)));
  function openUnit(u:MapNode,trigger:HTMLElement,fromSearch=false) {
    returnButton.current=fromSearch?searchInput.current:trigger;
    dispatch({type:"open",id:u.id,anchor:trigger.getBoundingClientRect(),parent:fromSearch?u.parent:null});
  }
  function close(){
    select("");requestAnimationFrame(()=>returnButton.current?.focus({preventScroll:true}));
  }
  const selectedIndex=units.findIndex(item=>item.id===selection);
  const issue=error||map?.error;
  const status=issue?"검사 실패":map?.liveCheckedAt?"소스 확인됨":map?.capturedAt?"저장된 지도":map?"저장된 지도 없음":"읽는 중";
  const stamp=map?.liveCheckedAt??map?.capturedAt;
  return <main className="fta-map" ref={host} data-testid="fta-node-map" aria-label="FTA원산지 Node Map">{root && createPortal(<>
    <link rel="stylesheet" href="./rpa-node-map-theme.css"/><link rel="stylesheet" href="./node-map.css"/>
    <div className="workspace map-page" onKeyDown={e=>{
      if(e.key==="Escape"){if(query)setQuery("");else close();}
      if(e.key==="/" && e.target!==searchInput.current){e.preventDefault();searchInput.current?.focus();}
    }}>
      <header className="map-bar">
        <h1>FTA 원산지 <span>Node Map</span></h1>
        {nodes.length>0 && <span className="map-count">Task {cards.length} · Unit {units.length}</span>}
        <span className="map-sync" title={stamp?new Date(stamp).toLocaleString("ko-KR"):undefined}>{status}</span>
        <button className="icon-button" aria-label="지도 새로고침" onClick={()=>setRevision(n=>n+1)}><MapIcon name="reset"/></button>
      </header>
      {(error||map?.error) && <p className="map-message" role="alert">{nodes.length>0 && "직전 저장 지도 표시 · "}{issue}</p>}
      {!nodes.length ? <p className="map-message" role="status">{map?"저장된 지도가 없습니다. 프로젝트 목록에서 FTA 폴더를 연결하면 이 기기에서 지도를 생성합니다.":"지도를 읽고 있습니다…"}</p> : <>
        <div className="workspace-toolbar"><div className="view-switch" aria-label="지도 보기 방식">
          <button className={mode==="map"?"active":""} aria-pressed={mode==="map"} onClick={()=>{dispatch({type:"mode",mode:"map"});}}><MapIcon name="map"/>프로세스 지도</button>
          <button className={mode==="list"?"active":""} aria-pressed={mode==="list"} onClick={()=>{dispatch({type:"mode",mode:"list"});}}><MapIcon name="list"/>Unit 목록</button></div>
          <div className="search-wrap"><MapIcon name="search"/><input ref={searchInput} type="search" aria-label="지도 검색" placeholder="Task·Unit·함수 검색" value={query}
            onChange={e=>setQuery(e.target.value)} onKeyDown={e=>{ if(e.key==="Enter" && results[0])openUnit(results[0],e.currentTarget,true); }}/><kbd>/</kbd>
            {term && <div className="search-results">{results.length ? results.map(u=><button key={u.id} className="search-result" onClick={e=>openUnit(u,e.currentTarget,true)}>
              <strong>{u.name}</strong><small>{u.id}</small></button>) : <p>검색 결과가 없습니다.</p>}</div>}</div></div>
        <div className="workspace-body">
          {mode==="map" ? <MapCanvas localPaths={map?.localPaths} cards={cards} selected={selection} focus={focus} onSelect={(id,trigger)=>{const u=units.find(n=>n.id===id);if(u)openUnit(u,trigger);}}/>
            : <section className="unit-list-view" aria-label="Unit 목록">{cards.map(({task,units},i)=><section className="unit-list-group" key={task.id}>
              <div className="unit-list-heading"><span>TASK {String(i+1).padStart(2,"0")}</span><h2>{task.name}</h2></div>{units.map((u,j)=><button key={u.id} className={"unit-list-item"+(u.id===selection?" active":"")} onClick={e=>openUnit(u,e.currentTarget)}>
                <span>{j+1}</span><span>{u.name}<small>{u.id}</small></span><MapIcon name="chevron"/></button>)}</section>)}</section>}
          {unit && task && <UnitDetail siblings={task.units} onChoose={select} localPaths={map?.localPaths} unit={unit} task={task.task} anchor={anchor} onClose={close}
            onPrevious={selectedIndex>0?()=>select(units[selectedIndex-1].id):undefined}
            onNext={selectedIndex<units.length-1?()=>select(units[selectedIndex+1].id):undefined}/> }
        </div></>}
    </div></>,root)}</main>;
}
