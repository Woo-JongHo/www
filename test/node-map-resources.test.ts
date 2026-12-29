import { expect, test } from "bun:test";
import { mkdtemp, mkdir, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { localMapPaths, mapResourceConfig, resourcesForUnit } from "../src/node-map/main/node-map-resources";

function settings(archive:string, split: string | null = "분할면장") {
  const tasks={
    setting:{values:{split_folder:split ?? undefined},mappings:{input_path_keys:{DataDir:"data",Input_CO:"co",Input_MainInvoice:"invoice",Input_BL:"bl",Input_Extra:"extra"}}},
    items:{values:{origin_filename:"원산지기초자료.xlsx",origin_sheet:"품목대장"}},
    cleanup:{values:{archive_folder:archive,fallback_temp_folder:"임시자료"},
      mappings:{archive_specs:{co_path:"신고",invoice_path:"송장",bl_path:"선적"}}}
  };
  return Buffer.from(JSON.stringify({process:{profiles:{operation:{tasks}}}}));
}

test("입출력은 설정과 분기를 따르고 임시저장·메일·보관을 구별한다",()=>{
  const cfg=mapResourceConfig(settings("처리완료"));
  const io=resourcesForUnit("p1.t10.u1.archive",cfg);
  expect(io.find(r=>r.id==="archive_invoice_path")).toMatchObject({relative:"처리완료/송장",direction:"output",pathKey:"TempDir",boundary:true});
  expect(io.find(r=>r.id==="Input_Invoice")?.pathKey).toBe("Input_MainInvoice");
  expect(io.find(r=>r.id==="split_archive")?.relative).toBe("분할면장");
  expect(io.find(r=>r.id==="Input_BL")?.condition).toContain("BL");
  expect(resourcesForUnit("p1.t8.u9.save").find(r=>r.boundary)).toMatchObject({kind:"external",label:"UNI-PASS 물품내역 임시저장"});
  expect(resourcesForUnit("p1.t9.u1.notify").filter(r=>r.boundary)).toHaveLength(2);
  expect(resourcesForUnit("p1.t1.u1.setup").find(r=>r.pathKey==="ResultDir")?.direction).toBe("input");
  expect(()=>mapResourceConfig(settings("../escape"))).toThrow();
});

test("연결된 PC의 허용 경로만 반환하고 TEMP 기본 위치는 입력 폴더에서 계산한다",async()=>{
  const root=await realpath(await mkdtemp(join(tmpdir(),"fta-io-")));
  try {
    expect(await localMapPaths(root)).toEqual({});
    await mkdir(join(root,"input"));
    const paths=["# 설명","Input_CO=자료/면장","Input_MainInvoice=자료/송장","Mail_Password=ignored","DataDir=initial"];
    await writeFile(join(root,"input","config.txt"),"\uFEFF"+paths.join("\n"));
    await writeFile(join(root,".env"),"FTA_DataDir=override\nMAIL_PASSWORD=ignored\n");
    await mkdir(join(root,"config"));
    await writeFile(join(root,"config","internal.yaml"),settings("처리완료"));
    const map=await localMapPaths(root);
    expect(map.Input_MainInvoice).toBe(join(root,"자료","송장"));
    expect(map.DataDir).toBe(join(root,process.env.FTA_DataDir || "override"));
    expect(map.TempDir).toBe(join(root,"임시자료"));
    expect(JSON.stringify(map)).not.toContain("ignored");
    expect(Object.keys(map)).not.toContain("Mail_Password");
  } finally {await rm(root,{recursive:true,force:true});}
});

test("프로젝트 입력은 휴대 가능한 폴더와 양식, 제출 담당 정보 또는 자동 생성을 제공한다",()=>{
  const rows=resourcesForUnit("p1.t1.u1.setup",mapResourceConfig(settings("보관"))).filter(r=>r.boundary);
  expect(rows).toHaveLength(5);
  expect(rows.every(r=>r.guide?.folder && r.guide.format && r.guide.owner)).toBe(true);
  expect(rows.find(r=>r.id==="DataDir")?.guide?.format).toBe("원산지기초자료.xlsx · 품목대장 시트");
  expect(rows.find(r=>r.pathKey==="Input_MainInvoice")?.guide?.folder).toBe("01_원산지입력데이터/02_인보이스");
  expect(rows.find(r=>r.id==="Input_BL")?.guide?.format).toContain("BL이 있는 건만");
  expect(rows.find(r=>r.id==="Input_Extra")?.guide?.owner).toContain("RPA");
});

test("분할 폴더가 없는 설정에서는 분할 보관을 표시하지 않고 잘못된 이름은 거부한다", () => {
  const inputs = mapResourceConfig(settings("완료", null));
  expect(resourcesForUnit("p1.t10.u1.archive", inputs).some(item => item.id === "split_archive")).toBe(false);
  expect(() => mapResourceConfig(settings("완료", "../escape"))).toThrow();
});

test("기초자료와 추출 PDF는 모든 작업에서 연결한 폴더의 경로 키를 사용한다",()=>{
  const yaml=settings("완료").toString().replace("DataDir","Input_Master").replace("Input_Extra","Input_Attach");
  const config=mapResourceConfig(Buffer.from(yaml));
  for(const unit of ["p1.t8.u2.origin","p1.t8.u3.pdf"]){
    expect(resourcesForUnit(unit,config).find(row=>row.id==="origin_xlsx")?.pathKey).toBe("Input_Master");
  }
  for(const unit of ["p1.t7.u10.attachment","p1.t8.u3.pdf"]){
    expect(resourcesForUnit(unit,config).find(row=>row.id==="origin_pdf")?.pathKey).toBe("Input_Attach");
  }
});
