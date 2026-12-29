/**
 * @architecture arch.native.projects
 * @implements RESP-NATIVE-PROJECTS
 */
import { open, readdir } from "node:fs/promises";
import { join } from "node:path";
import { createInterface } from "node:readline";
import type { DatabaseSync } from "node:sqlite";

import type { FtaRun, FtaCase, FtaAction, FtaMonitoring } from "../../contracts/model/operations";
export type { FtaRun, FtaCase, FtaAction, FtaMonitoring } from "../../contracts/model/operations";

export function initFta(db: DatabaseSync) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS fta_runs(
      runId TEXT PRIMARY KEY,startedAt TEXT NOT NULL,endedAt TEXT,status TEXT NOT NULL,notes TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS fta_cases(
      runId TEXT NOT NULL REFERENCES fta_runs, caseKey TEXT NOT NULL,save TEXT NOT NULL,archive TEXT NOT NULL,
      PRIMARY KEY(runId,caseKey));
    CREATE TABLE IF NOT EXISTS fta_actions(
      id TEXT PRIMARY KEY, runId TEXT NOT NULL,caseKey TEXT NOT NULL,title TEXT NOT NULL,reason TEXT NOT NULL,
      at TEXT NOT NULL,resolvedAt TEXT,unit TEXT NOT NULL,
      FOREIGN KEY(runId,caseKey) REFERENCES fta_cases(runId,caseKey));
    CREATE VIEW IF NOT EXISTS fta_pending_actions AS SELECT * FROM fta_actions WHERE resolvedAt IS NULL;
    CREATE TABLE IF NOT EXISTS fta_source_status(id INTEGER PRIMARY KEY CHECK(id=1),lastChecked TEXT,error TEXT);
    CREATE TABLE IF NOT EXISTS fta_log_files(name TEXT PRIMARY KEY,size INTEGER NOT NULL,modified REAL NOT NULL);
  `);
}

class ParsedRun {
  endedAt: string | null = null;
  currentUnit = "";
  cases = new Map<string, FtaCase>();
  actions = new Map<string, FtaAction>();
  notes = new Set<string>();
  archiveSucceeded = false;
  constructor(readonly runId: string, readonly startedAt: string) {}

  case(key: string) {
    let entry = this.cases.get(key);
    if (!entry) {
      entry = {runId:this.runId,caseKey:key,save:"결과 미확인",archive:"결과 미확인"};
      this.cases.set(key,entry);
    }
    return entry;
  }

  add(key: string, code: string, title: string, reason: string, at: string, unit: string) {
    const id = ["fta",this.runId,key,code].join(":");
    this.case(key);
    if (!this.actions.has(id)) this.actions.set(id,{
      id,runId:this.runId,caseKey:key,title:key+" "+title,reason,at,resolvedAt:null,unit,
    });
  }

  line(logger: string, message: string, at: string) {
    if (logger === "process" && message.startsWith("[FTA] 파이프라인 종료")) this.endedAt=at;
    const unit = /^\[Unit\] (p\d+\.t\d+\.u\d+\.\w+)$/.exec(message);
    if (unit && logger === "core.util.unit_run") this.currentUnit=unit[1];

    const header = /^\[FTA\] ── 신고 건 \d+\/\d+ — (\d{4}-\d{4}) ──/.exec(message);
    if (header && logger === "process") this.case(header[1]);
    const saved = /^\[물품내역\] 임시저장 완료 — (\d{4}-\d{4})$/.exec(message);
    if (saved) this.case(saved[1]).save="임시저장 완료";
    const stopped = /^\[FTA\] (\d{4}-\d{4}) 접음 — (p\d+\.t\d+\.u\d+\.\w+)에서 /.exec(message);
    if (stopped && logger === "process") {
      const [ ,key,step ]=stopped;
      const label=step.endsWith(".save")?"임시저장 실패":"신고 처리 중단";
      this.case(key).save=label;
      this.add(key,"stop",label+" 확인",step+" 단계에서 신고 처리가 중단됐습니다.",at,step);
    }

    const missing = /^\[SETTING-00[23]\] (\d{4}-\d{4}) .+제외/.exec(message);
    const extract = /^\[(\d{4}-\d{4})\] (면장 파싱|인보이스 추출|BL 파싱) 실패 — 제외/.exec(message);
    const split = /^\[면장분할\] (\d{4}-\d{4}) — 제외/.exec(message);
    const excluded = missing || extract || split;
    if (excluded) {
      this.case(excluded[1]).save="신고 건 제외";
      const reason=extract ? extract[2]+" 실패" : split ? "면장 분할 입력 확인 필요" :
        message.startsWith("[SETTING-003]") ? "같은 신고 키의 중복 파일" : "필수 입력 누락";
      this.add(excluded[1],"excluded","제외 사유 확인",reason,at,this.currentUnit);
    }

    this.archiveLine(message, at);
  }

  private archiveLine(message: string, at: string) {
    const archive = /^\[입력자료\] TEMP 이동 실패 — (\d{4}-\d{4}): (.*)/.exec(message);
    if (archive) {
      const [,key,detail]=archive;
      const category=/^(인보이스|면장|BL) 이동 실패/.exec(detail)?.[1] ?? "입력자료";
      const title=category+" 이동 실패";
      const record=this.case(key);
      record.archive=record.archive==="결과 미확인" ? title :
        record.archive.split(" · ").includes(title) ? record.archive : record.archive+" · "+title;
      const reason=detail.includes("[WinError 32]") ? "다른 프로세스가 파일을 사용 중입니다 (WinError 32)." :
        detail.includes("PermissionError") ? "파일 접근 권한을 확인하세요." :
        detail.startsWith("원본 파일 없음") ? "이동할 원본 파일을 찾을 수 없습니다." : title;
      this.add(key,"archive-"+category,category+" 이동 확인",reason,at,"p1.t10.u1.archive");
    }
    const skipped = /^\[입력자료\] TEMP 이동 건너뜀 — (\d{4}-\d{4})/.exec(message);
    if (skipped) this.case(skipped[1]).archive="정리 건너뜀";
    if (/^\[입력자료\] TEMP 정리 완료 — .*건너뜀 0건 · 실패 0건$/.test(message)) this.archiveSucceeded=true;
    if (message.includes("BL 없음(Case2 정상)") && /[1-9]\d*건 BL 없음/.test(message)) this.notes.add("Case2 BL 생략");
    if (message.includes("등록 결과 오브젝트 매칭 확인")) this.notes.add("등록 결과 확인");
  }

  persist(db: DatabaseSync) {
    db.prepare(`INSERT INTO fta_runs VALUES(?,?,?,?,?) ON CONFLICT(runId) DO UPDATE SET
      endedAt=coalesce(excluded.endedAt,fta_runs.endedAt),status=CASE WHEN excluded.endedAt IS NULL THEN fta_runs.status ELSE excluded.status END,
      notes=CASE WHEN excluded.notes='' THEN fta_runs.notes ELSE excluded.notes END`)
      .run(this.runId,this.startedAt,this.endedAt,this.endedAt?"종료":"결과 미확인",[...this.notes].join(" · "));
    const saveCase=db.prepare(`INSERT INTO fta_cases VALUES(?,?,?,?) ON CONFLICT(runId,caseKey) DO UPDATE SET
      save=CASE WHEN excluded.save='결과 미확인' THEN fta_cases.save ELSE excluded.save END,
      archive=CASE WHEN excluded.archive='결과 미확인' THEN fta_cases.archive ELSE excluded.archive END`);
    for (const row of this.cases.values()) {
      const complete=this.archiveSucceeded && row.save==="임시저장 완료" && row.archive==="결과 미확인";
      saveCase.run(this.runId,row.caseKey,row.save,complete?"정리 완료":row.archive);
    }
    const saveAction=db.prepare("INSERT INTO fta_actions VALUES(?,?,?,?,?,?,NULL,?) ON CONFLICT(id) DO NOTHING");
    for (const a of this.actions.values()) saveAction.run(a.id,a.runId,a.caseKey,a.title,a.reason,a.at,a.unit);
  }
}

async function collectFile(db: DatabaseSync, directory: string, name: string) {
  const handle=await open(join(directory,name),"r");
  try {
    const before=await handle.stat();
    if (!before.isFile()) throw Error("일반 로그 파일을 읽을 수 없습니다.");
    if (db.prepare("SELECT 1 FROM fta_log_files WHERE name=? AND size=? AND modified=?")
      .get(name,before.size,before.mtimeMs)) return;
    const stream=handle.createReadStream({encoding:"utf8",autoClose:false});
    const records:ParsedRun[]=[];
    let active:ParsedRun|undefined;
    let selfCheck=false;
    let hasProcess=false;
    for await (const line of createInterface({input:stream,crlfDelay:Infinity})) {
      const row=/^\uFEFF?(\d{4}-\d\d-\d\d) (\d\d:\d\d:\d\d),(\d{3}) \[\w+\s*\] ([\w.]+) \| (.+)$/.exec(line);
      if (!row) continue;
      const [,date,time,ms,logger,message]=row;
      const at=date+"T"+time+"."+ms+"+09:00";
      if (logger==="validator.selfcheck" || logger==="core.runtime.selfcheck") selfCheck=true;
      if (logger==="process") hasProcess=true;
      if (logger==="process" && /^\[FTA\] 파이프라인 시작(?:$| \()/.test(message)) {
        active=new ParsedRun(name.slice(4,-4)+"-"+time.replaceAll(":","")+ms,at);
        records.push(active);
      } else if (active) active.line(logger,message,at);
    }
    if (!active && (!selfCheck || hasProcess)) throw Error("실행 시작 기록을 찾을 수 없습니다.");
    const after=await handle.stat();
    if (before.size!==after.size || before.mtimeMs!==after.mtimeMs) throw Error("파일 기록 중입니다.");
    db.exec("SAVEPOINT fta_file");
    try {
      for (const record of records) record.persist(db);
      db.prepare("INSERT OR REPLACE INTO fta_log_files VALUES(?,?,?)").run(name,before.size,before.mtimeMs);
      db.exec("RELEASE fta_file");
    } catch (error) {
      db.exec("ROLLBACK TO fta_file; RELEASE fta_file");
      throw error;
    }
  } finally { await handle.close(); }
}

export async function importFtaLogs(db: DatabaseSync, directory: string): Promise<void> {
  let error:string|null=null;
  try {
    const files=await readdir(directory,{withFileTypes:true});
    let failed=0;
    for (const file of files) {
      if (!file.isFile() || !/^fta_\d{8}_\d{6}\.log$/i.test(file.name)) continue;
      try { await collectFile(db,directory,file.name); }
      catch { failed++; }
    }
    if (failed) error="실행 로그 "+failed+"개를 확인할 수 없습니다.";
  } catch { error="FTA 운영 로그 폴더를 읽을 수 없습니다."; }
  db.prepare(`INSERT INTO fta_source_status VALUES(1,?,?) ON CONFLICT(id) DO UPDATE SET
    lastChecked=coalesce(excluded.lastChecked,fta_source_status.lastChecked),error=excluded.error`)
    .run(error ? null : new Date().toISOString(),error);
}

export function monitoring(db: DatabaseSync): FtaMonitoring {
  const source=db.prepare("SELECT * FROM fta_source_status WHERE id=1").get();
  const runs=db.prepare("SELECT * FROM fta_runs ORDER BY startedAt DESC").all();
  const cases=db.prepare("SELECT * FROM fta_cases ORDER BY runId DESC,caseKey").all();
  const actions=db.prepare("SELECT * FROM fta_actions ORDER BY at DESC,id").all();
  return {
    runs:runs.map(r=>({runId:String(r.runId),startedAt:String(r.startedAt),endedAt:r.endedAt?String(r.endedAt):null,status:String(r.status),notes:String(r.notes)})),
    cases:cases.map(r=>({runId:String(r.runId),caseKey:String(r.caseKey),save:String(r.save),archive:String(r.archive)})),
    actions:actions.map(r=>({id:String(r.id),runId:String(r.runId),caseKey:String(r.caseKey),title:String(r.title),reason:String(r.reason),
      at:String(r.at),resolvedAt:r.resolvedAt?String(r.resolvedAt):null,unit:String(r.unit)})),
    lastChecked:source?.lastChecked?String(source.lastChecked):null,error:source?.error?String(source.error):null,
  };
}

export function resolveFta(db: DatabaseSync,id: string) {
  const result=db.prepare("UPDATE fta_actions SET resolvedAt=coalesce(resolvedAt,?) WHERE id=?").run(new Date().toISOString(),id);
  if (!result.changes) throw Error("FTA 조치 이력을 찾을 수 없습니다.");
}
