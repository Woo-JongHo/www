/**
 * @moduleApi
 * @architecture arch.chat.workspace
 * @implements RESP-CHAT-WORKSPACE
 */
import { useEffect, useRef, useState } from "react";
import type { DashboardSnapshot, DashboardWorkDetail } from "../../contracts/model/dashboard";
import type { OperationsCommand, OperationsSnapshot } from "../../contracts/model/operations";
import type { WorkspaceSelection } from "../../contracts/model/workspace";
import { WorkDetailContent } from "../../dashboard/renderer/dashboard-view";
import { useSessionApi } from "../../bridge/renderer/session-api";

type Item=OperationsSnapshot["items"][number];
type Props={
  workspace:WorkspaceSelection; project:boolean; focused:string; dashboard:DashboardSnapshot|null;
  onFta:(id:string)=>void; onMap:(unit:string)=>void;
};
const time=(value:string|null)=>value?new Date(value).toLocaleString("ko-KR"):"기록 없음";

export function OperationsView({workspace,project,focused,dashboard,onFta,onMap}:Props) {
  const api=useSessionApi();
  const [data,setData]=useState<OperationsSnapshot>();
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  const [filter,setFilter]=useState("");
  const [active,setActive]=useState(focused);
  const [selection, setSelection] = useState<{ item: Item; detail: DashboardWorkDetail | null } | null>(null);
  const workSummary = selection?.item;
  const work = selection?.detail;
  const generation=useRef(0);
  const detailRequest=useRef(0);
  async function run(command:OperationsCommand) {
    const seq=++generation.current;
    setBusy(true);setError("");
    try {
      const next=await api.operations(workspace,command);
      if(seq===generation.current) setData(next);
    } catch (cause) {if(seq===generation.current)setError(String(cause));}
    finally {if(seq===generation.current)setBusy(false);}
  }
  useEffect(()=>{void run({action:"read"});return ()=>{generation.current++;detailRequest.current++;};},[workspace.workspaceKey,workspace.selectionEpoch]);
  useEffect(()=>{setActive(focused);},[focused]);
  useEffect(()=>{
    if(project && active && data) document.getElementById("op-"+workspace.sessionId+active)?.scrollIntoView({block:"nearest"});
  },[project,active,data,workspace.sessionId]);
  async function openWork(item:Item){
    const seq=++detailRequest.current;
    setSelection({ item, detail: null });setError("");
    const matches=dashboard?.projects.flatMap(p=>p.cards).filter(c=>c.id.toLowerCase()===item.workId?.toLowerCase())??[];
    const card=matches.find(c=>c.projectKey===item.localProjectKey)??(matches.length===1?matches[0]:null);
    if(!card)return;
    try{const detail=await api.dashboardWork(workspace,card.projectKey,card.id);if(seq===detailRequest.current)setSelection({ item, detail });}
    catch(cause){if(seq===detailRequest.current)setError(String(cause));}
  }
  function openUrl(url:string){void api.openExternal(url).catch(cause=>setError(String(cause)));}
  function open(item:Item){
    if(item.kind==="fta")onFta(item.sourceId);
    else if(item.workId)void openWork(item);
    else if(item.url)openUrl(item.url);
  }
  const items=(data?.items??[]).filter(item=>!filter||item.projectId===filter);
  const projects=new Map((data?.sources??[]).map(s=>[s.projectId,s.projectName]));
  for(const item of data?.items??[])projects.set(item.projectId,item.projectName);
  const pending=data?.fta.actions.filter(a=>!a.resolvedAt)??[];
  const caseStatus=new Map(data?.fta.cases.map(c=>[c.runId+"/"+c.caseKey,[c.save,c.archive].join(" · ")]));
  const activeAction=data?.fta.actions.find(a=>a.id===active);
  const groups=[
    {name:"고정한 일",items:items.filter(i=>i.pinned)},
    {name:"조치·응답 필요",items:items.filter(i=>!i.pinned && i.attention)},
    {name:"열린 일",items:items.filter(i=>!i.pinned && !i.attention)}
  ];
  return <main className="dashboard operations" aria-label={project?"FTA 운영 대시보드":"전체 프로젝트 대시보드"}>
    <header className="dashboard-header"><div><h1>{project?"FTA 원산지 운영":"전체 대시보드"}</h1><p>마지막 GitHub 동기화 · {time(data?.syncedAt??null)}</p></div>
    <div className="op-tools"><button disabled={busy} onClick={()=>void run({action:"collect"})}>원본 수집</button>
    <details><summary>동기화</summary><button disabled={busy} onClick={()=>void run({action:"pull"})}>공유본 가져오기</button>
    <button disabled={busy} onClick={()=>void run({action:"publish"})}>현재 요약 게시</button></details></div></header>
    {busy && <p role="status">자료를 확인하고 있어요…</p>}{error && <p role="alert" className="dashboard-notice is-error">{error}</p>}
    {data?.message && <p role="status">{data.message}</p>}
    {data && (project ? <>
      <div className="dashboard-toolbar"><span>마지막 로그 확인 · {time(data.fta.lastChecked)}</span><button disabled={busy} onClick={()=>void run({action:"choose"})}>{data.hasDirectory?"로그 폴더 변경":"로그 폴더 연결"}</button><button onClick={()=>onMap("")}>Node Map</button></div>
      {data.fta.error && <p role="alert">{data.fta.error} · 마지막 수집 기록 표시</p>}
      <h2>미처리 조치 <small>{pending.length}</small></h2>
      {!pending.length && <p>{data.fta.error?"현재 상태 미확인":data.fta.lastChecked?"마지막 수집 기준 미처리 조치가 없습니다.":"아직 수집한 로그가 없습니다."}</p>}
      {pending.map(a=><article className="op-row" key={a.id} id={"op-"+workspace.sessionId+a.id}>
        <button className="op-title" aria-expanded={active===a.id} onClick={()=>setActive(active===a.id?"":a.id)}>{a.title}<small>{caseStatus.get(a.runId+"/"+a.caseKey)} · {time(a.at)}</small></button>
        <button disabled={busy} onClick={()=>void run({action:"resolve",id:a.id})}>처리 완료</button></article>)}
      {activeAction && <aside className="op-detail"><strong>{activeAction.title}</strong><p>{activeAction.reason}</p><span>{time(activeAction.at)}</span> {activeAction.unit && <button onClick={()=>onMap(activeAction.unit)}>{activeAction.unit} · Node Map</button>}</aside>}
      <h2>최근 실행</h2>{data.fta.runs.map(r=><details className="op-history" key={r.runId}><summary>{time(r.startedAt)} · {r.status}</summary>
        {data.fta.cases.filter(c=>c.runId===r.runId).map(c=><p key={c.caseKey}><strong>{c.caseKey}</strong> · {c.save} · {c.archive}</p>)}
        {data.fta.actions.filter(a=>a.runId===r.runId).map(a=><p key={a.id}>{a.title} · {a.reason} · {a.resolvedAt?"처리 완료 "+time(a.resolvedAt):"미처리"}</p>)}{r.notes && <p>{r.notes}</p>}</details>)}
    </>:<>
      <div className="dashboard-toolbar"><label>프로젝트 <select value={filter} onChange={e=>setFilter(e.target.value)}><option value="">전체</option>{[...projects].map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label><button onClick={()=>onFta("")}>FTA 운영 현황</button></div>
      {!data.sources.length && <p className="dashboard-notice">원본 수집 또는 공유본 가져오기로 프로젝트 할 일을 불러오세요.</p>}
      {groups.map(g=><section key={g.name}><h2>{g.name} <small>{g.items.length}</small></h2>{g.items.map(item=><article key={item.id} className="op-row">
        <span className="op-project">{item.projectName}</span><button className="op-title" onClick={()=>open(item)}>{item.title}<small>{item.reason}</small></button>
        {item.workId && item.url && <button onClick={()=>openUrl(item.url!)}>GitHub 이슈</button>}
        <button disabled={busy} aria-pressed={item.pinned} onClick={()=>void run({action:"pin",id:item.id,pinned:!item.pinned})}>{item.pinned?"고정 해제":"고정"}</button></article>)}</section>)}
      {workSummary && <aside className="op-detail" aria-label="작업 상세"><button onClick={()=>{detailRequest.current++;setSelection(null);}}>닫기</button><h2>{workSummary.title}</h2><p>{workSummary.reason}</p>{work?<WorkDetailContent detail={work}/>:<p>수집된 작업 요약 · {time(workSummary.at)}</p>}</aside>}
      <details className="op-history"><summary>출처별 수집 상태</summary>{data.sources.map(s=><p key={s.projectId+s.source}>{s.projectName} · {s.source} · {time(s.checkedAt)} · {s.error??"수집 완료"}</p>)}<p>FTA 로그 · {time(data.fta.lastChecked)} · {data.fta.error??(data.fta.lastChecked?"수집 완료":"미수집")}</p></details>
      {(data.sources.some(s=>s.error)||data.fta.error) && <p role="status">일부 출처의 수집에 실패해 마지막으로 확인한 할 일을 표시합니다.</p>}
    </>)}
  </main>;
}
