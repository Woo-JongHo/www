import { DatabaseSync } from "node:sqlite";
import { expect,test } from "bun:test";
import { collectItems,initItems,listItems,listItemSources,pinItem } from "../src/operations/main/operations-items";
import type { DashboardSnapshot, DashboardWork } from "../src/shared";

const work:DashboardWork={id:"work-302c05ac-98d2-4d0c-9a42-425d15d6e74d",projectKey:"www",title:"대시보드에서 작업 확인",
  status:"verifying",blockedReason:null,sourcePath:"docs/work/sample/work.json",areas:["dev"],owner:"dev",requiredCriteria:1,passedCriteria:0};
function snapshot(cards:DashboardWork[],coverage:"complete"|"failed"="complete"):DashboardSnapshot {
  return {capturedAt:"2026-12-01T10:00:00Z",projects:[
    {project:{key:"www",kind:"www",path:"없는경로",name:"www"},cards,coverage,issues:[]},
    {project:{key:"local-fta",kind:"rpa",path:"별도경로",name:"FTA원산지"},cards:[],coverage:"complete",issues:[]}
  ]};
}

test("프로젝트별 이슈·작업·운영 조치를 한 번씩 집계하고 고정 및 수집 실패를 반영한다",async()=>{
  const db=new DatabaseSync(":memory:");
  try {
    db.exec("CREATE TABLE fta_pending_actions(id TEXT,title TEXT,reason TEXT,at TEXT); INSERT INTO fta_pending_actions VALUES('abc','인보이스 확인','이동 실패','2026-12-01T10:20:00Z')");
    initItems(db);
    const readers={
      async repository(p:{key:string}){return p.key==="www"?"me/www":"woo-world/GMBKOREA-FTA";},
      async openIssues(repo:string){
        return repo==="me/www"?[{number:7,title:"원격 이슈",updatedAt:"2026-12-01T10:00:00Z"}]:
          [{number:7,title:"별개의 저장소 이슈",updatedAt:"2026-12-01T11:00:00Z"}];
      },
      async links(_p:unknown,repo:string){return repo==="me/www"?[{number:7,workId:work.id}]:[];}
    };
    await collectItems(db,snapshot([work]),readers);
    const items=listItems(db);
    expect(items).toHaveLength(3);
    expect(items[0].kind).toBe("fta");
    expect(items[1]).toMatchObject({kind:"work",url:"https://github.com/me/www/issues/7",localProjectKey:"www"});
    const issue=items.at(-1)!;
    expect(issue.projectId).toBe("fta-origin");
    pinItem(db,issue.id,true);
    expect(listItems(db)[0]).toMatchObject({id:issue.id,pinned:true});
    await collectItems(db,snapshot([],"failed"),{...readers,async openIssues(){throw Error("no network");}});
    expect(listItems(db)).toHaveLength(3);
    expect(listItemSources(db).filter(s=>s.error)).toHaveLength(3);
    await collectItems(db,snapshot([]),readers);
    expect(listItems(db).filter(i=>i.projectId==="www")).toEqual([expect.objectContaining({id:items[1].id,kind:"github",sourceId:"7"})]);
    await collectItems(db,snapshot([]),{...readers,async openIssues(){return [];}});
    expect(listItems(db).map(i=>i.kind)).toEqual(["fta"]);
  }finally{db.close();}
});


test("다른 PC의 로컬 프로젝트 경로가 달라도 작업과 고정을 유지하며 로컬 경로는 요약에서 제거한다",async()=>{
  const db=new DatabaseSync(":memory:");
  try {
    db.exec("CREATE TABLE fta_pending_actions(id TEXT,title TEXT,reason TEXT,at TEXT)");
    initItems(db);
    const local={key:"pc-a-42",kind:"rpa" as const,name:"포장검사",path:"C:/비공개/개발"};
    const entry={project:local,coverage:"complete" as const,cards:[{...work,projectKey:local.key,
      title:"포장검사 확인",blockedReason:"C:/비공개/배송.xlsx 파일 확인"}],issues:[]};
    const readers={async repository(){return null;},async openIssues(){return [];},async links(){return [];}};
    const capturedAt="2026-12-02T10:00:00Z";
    await collectItems(db,{capturedAt,projects:[entry]},readers);
    const [initial]=listItems(db);
    expect(initial.reason).toBe("원본에서 확인");
    pinItem(db,initial.id,true);
    const project={...local,key:"pc-b-17",path:"/tmp/second/packing"};
    await collectItems(db,{capturedAt,projects:[{...entry,project,cards:[{...entry.cards[0],projectKey:project.key}]}]},readers);
    expect(listItems(db)).toEqual([expect.objectContaining({id:initial.id,pinned:true,localProjectKey:project.key})]);
    expect(JSON.stringify(listItems(db))).not.toContain("비공개");
    expect(JSON.stringify(listItemSources(db))).not.toContain("/tmp");
  }finally{db.close();}
});
