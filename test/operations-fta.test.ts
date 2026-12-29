import { expect,test } from "bun:test";
import { mkdtemp,writeFile,rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { initFta,importFtaLogs,monitoring,resolveFta } from "../src/operations/main/operations-fta";

const name="fta_20261201_131950.log";
const example=[
  "root | 로그 파일: C:\\PRIVATE-LOGS\\secret",
  "process | [FTA] 파이프라인 시작",
  "task._04_extract_bl | bl 완료 — BL 파싱 0건 성공, 0건 제외, 1건 BL 없음(Case2 정상)",
  "process | [FTA] ── 신고 건 1/1 — 2026-2902 ──",
  "task._08_unipass_items | [물품내역] 수출란등록 후속 확인창이 3초 안에 뜨지 않았다",
  "task._08_unipass_items | [물품내역] 등록 결과 오브젝트 매칭 확인 — 확인창 없이 다음 단계로 진행",
  "task._08_unipass_items | [물품내역] 임시저장 완료 — 2026-2902",
  "task._10_cleanup | [입력자료] TEMP 이동 실패 — 2026-2902: 인보이스 이동 실패: PermissionError: [WinError 32] C:\\PRIVATE-LOGS\\secret.xlsx",
  "task._10_cleanup | [입력자료] TEMP 정리 완료 — 이동 1건 · 중복 원본삭제 0건 · 건너뜀 0건 · 실패 1건",
  "process | [FTA] 파이프라인 종료 (t1 setting … t10 cleanup)",
];
const log=(messages:string[])=>messages.map((m,i)=>"2026-12-01 13:20:00,"+String(i).padStart(3,"0")+" [INFO   ] "+m).join("\r\n");

test("저장 성공과 후처리 실패를 분리해 수집하고 재수집·복원 후에도 완료 처리를 유지한다", async()=>{
  const folder=await mkdtemp(join(tmpdir(),"www-fta-"));
  const db=new DatabaseSync(":memory:");
  try {
    initFta(db);
    expect(monitoring(db).lastChecked).toBeNull();
    await writeFile(join(folder,name),log(example.slice(0,-1)));
    await importFtaLogs(db,folder);
    let state=monitoring(db);
    expect(state.runs[0].status).toBe("결과 미확인");
    expect(state.cases[0]).toMatchObject({caseKey:"2026-2902",save:"임시저장 완료",archive:"인보이스 이동 실패"});
    expect(state.actions).toHaveLength(1);
    expect(state.actions[0].reason).toContain("WinError 32");
    expect(JSON.stringify(state)).not.toContain("PRIVATE-LOGS");
    resolveFta(db,state.actions[0].id);
    await writeFile(join(folder,name),log(example));
    await importFtaLogs(db,folder);
    await importFtaLogs(db,folder);
    state=monitoring(db);
    expect(state.runs).toHaveLength(1);
    expect(state.runs[0].status).toBe("종료");
    expect(state.actions[0].resolvedAt).toBeTruthy();
    expect(db.prepare("select * from fta_pending_actions").all()).toHaveLength(0);
    await writeFile(join(folder,"fta_20261202_131950.log"),log(example).replaceAll("2026-12-01","2026-12-02"));
    await importFtaLogs(db,folder);
    expect(db.prepare("select * from fta_pending_actions").all()).toHaveLength(1);
    await importFtaLogs(db,join(folder,"missing"));
    expect(monitoring(db).error).toBeTruthy();
    expect(monitoring(db).actions).toHaveLength(2);
  } finally { db.close();await rm(folder,{recursive:true,force:true}); }
});

test("불완전한 로그와 정상적으로 수집한 빈 폴더를 구별하고 신고 건 제외를 보존한다",async()=>{
  const folder=await mkdtemp(join(tmpdir(),"www-fta-"));
  const db=new DatabaseSync(":memory:");
  try {
    initFta(db);
    await writeFile(join(folder,"fta_20261101_000000.log"),log(["validator.selfcheck | [selfcheck] 통과 — 배포본이 열린다"]));
    await importFtaLogs(db,folder);
    expect(monitoring(db)).toMatchObject({runs:[],actions:[],error:null});
    await writeFile(join(folder,name),"not a run");
    await writeFile(join(folder,"fta_20261202_101010.log"),log([
      example[1],"core.util.unit_run | [Unit] p1.t1.u3.worklist",
      "task._01_setting | [SETTING-002] 2026-2902 면장 결측 — 제외 (둘 다 필수)",
      "process | [FTA] 2026-2903 접음 — p1.t8.u9.save에서 실패. 다음 건으로 간다",
    ]));
    await importFtaLogs(db,folder);
    const state=monitoring(db);
    expect(state.error).toContain("1개");
    expect(state.actions.map(a=>a.unit).sort()).toEqual(["p1.t1.u3.worklist","p1.t8.u9.save"]);
    expect(state.cases.map(c=>c.save)).toEqual(["신고 건 제외","임시저장 실패"]);
  } finally {db.close();await rm(folder,{recursive:true,force:true});}
});
