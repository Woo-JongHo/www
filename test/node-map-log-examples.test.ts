import {expect,test} from "bun:test";
import {DatabaseSync} from "node:sqlite";
import {join} from "node:path";
import {examplesForUnit} from "../src/node-map-log-examples";
import type {MapLog, UnitMapDetail} from "../src/shared";

function entry(text:string,kind:MapLog["kind"]="summary"):MapLog{
  return {text,kind,level:"INFO",path:"task/_10_cleanup.py",line:111,condition:"집계 후"};
}

test("코드 식별자에 연결된 원문만 값이 채워진 실행 문구로 표시한다",()=>{
  const template="[입력자료] TEMP 정리 완료 — 이동 %d건 · 중복 원본삭제 %d건 · 건너뜀 %d건 · 실패 %d건";
  const rows=examplesForUnit("p1.t10.u1.archive",[entry(template)]);
  expect(rows[0]).toMatchObject({message:"[입력자료] TEMP 정리 완료 — 이동 1건 · 중복 원본삭제 0건 · 건너뜀 0건 · 실패 1건",kind:"summary",source:"observed",line:111});
  expect(examplesForUnit("p1.t10.u1.archive",[entry(template.replace("정리 완료","정리 종료"))])).toEqual([]);
});

test("생성된 38개 Unit 모두 값이 채워진 로그를 실제 소스 위치와 함께 제공한다",()=>{
  const db=new DatabaseSync(join(import.meta.dir,"../data/projects.sqlite3"),{readOnly:true});
  try{
    const units=db.prepare("select node_key, detail from node_map_unit_details join node_map_current using(snapshot_id)").all();
    expect(units.length).toBeGreaterThanOrEqual(38);
    for(const unit of units){
      const details:UnitMapDetail=JSON.parse(String(unit.detail));
      const examples=examplesForUnit(String(unit.node_key),details.logs);
      expect(examples.length).toBeGreaterThan(0);
      for(const example of examples){
        expect(example.message).not.toMatch(/%(?:\.\d+)?[rsdf]|\b[A-Z]:\\\\|\\\\\\\\tnas/i);
        expect(details.logs.some(log=>log.path===example.path && log.line===example.line)).toBe(true);
      }
    }
  }finally{db.close();}
});
