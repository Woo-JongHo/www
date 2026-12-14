import { expect, test } from "bun:test";
import { DatabaseSync } from "node:sqlite";
import { initializeMapStore, publishMap, readStoredMap, type CapturedNode } from "../src/node-map-store";

test("조회는 정상 스냅샷만 보며 중복 입력과 부분 쓰기 실패를 처리한다", () => {
  const db = new DatabaseSync(":memory:");
  // 빈 데이터베이스에서 실제 카탈로그 초기화까지 검증한다.
  initializeMapStore(db);
  try {
    const process: CapturedNode = { id:"p1",name:"FTA",kind:"process",parent:null,path:null,symbol:null,line:null,endLine:null,digest:null };
    const task: CapturedNode = { ...process,id:"p1.t1",kind:"task",parent:"p1",name:"setup" };
    const unit: CapturedNode = { ...task,id:"p1.t1.u1.setup",kind:"unit",parent:task.id,path:"task/setting.py",symbol:"u01_setup",line:12,endLine:16,description:"환경을 준비한다",descriptionLine:8,digest:"file1",policy:{id:"p1.t1.u1.setup",effect:"read",abort:true,rerun:"unknown"} };
    unit.detail={contract:{parameters:[{name:"ctx",value:"{}"}],returns:"{}"},io:[{id:"invoice",direction:"input",kind:"file",label:"인보이스"}],steps:[{
      title:"경로 확인",condition:"",path:"task/setting.py",symbol:"u01_setup",line:12,endLine:16,code:"return ctx"
    }],logs:[],unresolved:[]};
    publishMap(db,"v1",[process,task,unit]);
    publishMap(db,"v1",[process,task,unit]);
    expect(db.prepare("SELECT COUNT(*) AS n FROM node_map_snapshots").get()?.n).toBe(1);
    publishMap(db,"legacy",[process,task,{...unit,detail:undefined}]);
    expect(readStoredMap(db).fingerprint).toBe("v1");
    expect(db.prepare("SELECT count(*) AS n FROM node_map_runs WHERE digest='legacy'").get()?.n).toBe(0);
    publishMap(db,"earlier-detail",[process,task,{...unit,detail:{...unit.detail,contract:undefined}}]);
    expect(readStoredMap(db).fingerprint).toBe("v1");
    expect(() => publishMap(db,"invalid",[process,{...unit,parent:"p1.t99"}])).toThrow();
    db.prepare("INSERT INTO node_map_runs(project_id,checked_at,error) VALUES('fta-origin',?,?)").run(new Date().toISOString(),"주소 불일치");
    const map = readStoredMap(db);
    expect(map.fingerprint).toBe("v1");
    expect(map.nodes.at(-1)?.detail).toEqual(unit.detail);
    expect(map.error).toBe("주소 불일치");
    expect(map.nodes.at(-1)).toMatchObject({id:unit.id,symbol:unit.symbol,line:12,parent:task.id,description:"환경을 준비한다",descriptionLine:8});
    expect(db.prepare("SELECT side_effect,abort_on_fail,rerun_safe FROM current_node_map_units").get())
      .toMatchObject({side_effect:"read",abort_on_fail:1,rerun_safe:"unknown"});
    expect(db.prepare("PRAGMA foreign_key_check").all()).toHaveLength(0);
  } finally { db.close(); }
});
