import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, rmdirSync, mkdirSync, mkdtempSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { removeSqliteFixture } from "./fixtures/remove-sqlite-fixture";
import { expect, test } from "bun:test";
import { loadFtaNodeMap } from "../src/node-map/main/node-map";
import { DatabaseSync } from "node:sqlite";
import { prepareDevelopmentCatalog, initializeMapStore, latestFtaRun, publishMap, readStoredMap, type CapturedNode } from "../src/node-map/main/node-map-store";

test("읽기 전용 FTA 조회는 없는 데이터베이스를 생성하지 않는다", () => {
  const root = mkdtempSync(join(tmpdir(), "www-fta-missing-"));
  try {
    const file = join(root, "missing.sqlite3");
    expect(() => loadFtaNodeMap(file)).toThrow();
    expect(existsSync(file)).toBe(false);
  } finally { rmdirSync(root); }
});

test("조회는 정상 스냅샷만 보며 중복 입력과 부분 쓰기 실패를 처리한다", async () => {
  const db = new DatabaseSync(":memory:");
  // 빈 데이터베이스에서 실제 카탈로그 초기화까지 검증한다.
  initializeMapStore(db);
  db.exec("INSERT INTO projects(project_id,group_id,display_name,sort_order) VALUES ('fta-origin','rpa','FTA원산지',1)");
  try {
    const process: CapturedNode = { id:"p1",name:"FTA",kind:"process",parent:null,path:null,symbol:null,line:null,endLine:null,digest:null };
    const task: CapturedNode = { ...process,id:"p1.t1",kind:"task",parent:"p1",name:"setup" };
    const unit: CapturedNode = { ...task,id:"p1.t1.u1.setup",kind:"unit",parent:task.id,path:"task/setting.py",symbol:"u01_setup",line:12,endLine:16,description:"환경을 준비한다",descriptionLine:8,digest:"file1",policy:{id:"p1.t1.u1.setup",effect:"read",abort:true,rerun:"unknown"} };
    unit.detail={contract:{parameters:[{name:"ctx",value:"{}"}],returns:"{}"},io:[{id:"invoice",direction:"input",kind:"file",label:"인보이스"}],steps:[{
      title:"경로 확인",condition:"",path:"task/setting.py",symbol:"u01_setup",line:12,endLine:16,code:"return ctx"
    }],logs:[],unresolved:[]};
    const before = latestFtaRun(db);
    publishMap(db,"v1",[process,task,unit],before);
    publishMap(db,"stale",[process,task,unit],before);
    expect(readStoredMap(db).fingerprint).toBe("v1");
    expect(db.prepare("SELECT count(*) AS total FROM node_map_snapshots").get()?.total).toBe(1);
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

test("외부 도구 없는 기기에서 폴더를 읽고 선언 불일치 때 기존 지도를 보존한다", async () => {
  const root = mkdtempSync(join(tmpdir(), "www-local-map-"));
  const file = join(root, "projects.sqlite3");
  try {
    mkdirSync(join(root, "core/util"), { recursive: true });
    mkdirSync(join(root, "task"));
    const write = (name: string, text: string) => writeFileSync(join(root, name), text);
    write("rpa-workspace.json", JSON.stringify({ projectId: "FTA원산지", map: "rpa-map.yaml" }));
    write("rpa-map.yaml", JSON.stringify({ project: "FTA원산지", processes: [{
      id: "p1", name: "Process", tasks: [{ id: "t1", label: "Task", units: [
        { key: "u1.setup", side_effect: "read", abort_on_fail: true, rerun_safe: true },
      ] }],
    }] }));
    write("rpa-map.md", "# Map");
    write("run.py", "");
    write("process.py", 'from task import setup\ndef _pipeline():\n    return [("p1.t1.u1.setup", setup.u01_setup)]');
    write("task/setup.py", '__task__ = "p1.t1"\ndef u01_setup():\n    with unit("p1.t1.u1.setup"):\n        return 1');
    const declaration = `from dataclasses import dataclass
@dataclass(frozen=True)
class Unit:
    key: str
    name: str
    abort_on_fail: bool = True
    side_effect: str = 'none'
    rerun_safe: bool | str | None = None
@dataclass(frozen=True)
class Task:
    key: str
    index: int
    label: str
    units: tuple[Unit, ...]
@dataclass(frozen=True)
class Process:
    id: str
    name: str
    tasks: tuple[Task, ...]
P1 = Process("p1","Process",(Task("t1",1,"Task",(Unit("p1.t1.u1.setup","Setup",abort_on_fail=True,side_effect="read",rerun_safe=True),)),))
ALL_PROCESSES = [P1]
def task_key(unit_key: str) -> str:
    return '.'.join(unit_key.split('.')[:2])
def task(key: str) -> Task:
    for proc in ALL_PROCESSES:
        for tk in proc.tasks:
            if f'{proc.id}.{tk.key}' == key:
                return tk
    raise KeyError(f'unknown task_key: {key}')
def unit(key: str) -> Unit:
    for proc in ALL_PROCESSES:
        for task in proc.tasks:
            for u in task.units:
                if u.key == key:
                    return u
    raise KeyError(f'unknown unit_key: {key}')`;
    write("core/util/rpa_map.py", declaration);
    const db = new DatabaseSync(file);
    try {
      initializeMapStore(db);
      db.exec("INSERT INTO projects(project_id,group_id,display_name,sort_order) VALUES ('fta-origin','rpa','FTA원산지',1)");
    } finally { db.close(); }
    const check = () => spawnSync("node", ["src/node-map-cli.ts", "check", root], {
      env: { ...process.env, HOME: root, USERPROFILE: root, WWW_NODE_MAP_DB: file }, encoding: "utf8",
    });
    const initial = check();
    expect(JSON.parse(initial.stdout)).toMatchObject({ nodes: 3, error: null });
    expect(initial.status).toBe(0);
    const setup = readFileSync(join(root, "task/setup.py"), "utf8");
    write("task/setup.py", setup + "\nu01_setup = lambda: None");
    expect(check().status).toBe(1);
    for (const header of ["if False:", "def never_called():"]) {
      write("task/setup.py", setup.replace("    with unit", "    " + header + "\n        with unit").replace("        return 1", "            return 1"));
      const invalid = check();
      expect(invalid.status).toBe(1);
      expect(JSON.parse(invalid.stdout).fingerprint).toBe(JSON.parse(initial.stdout).fingerprint);
    }
    write("task/setup.py", setup);
    const pipeline = readFileSync(join(root, "process.py"), "utf8");
    for (const override of ["setup = other", "setup.u01_setup = other", "from other import setup", "def run():\n    setup.u01_setup = other"]) {
      write("process.py", pipeline + "\n" + override);
      const rejected = check();
      expect(rejected.status).toBe(1);
      expect(JSON.parse(rejected.stdout).fingerprint).toBe(JSON.parse(initial.stdout).fingerprint);
    }
    write("process.py", pipeline);
    const yaml = readFileSync(join(root, "rpa-map.yaml"), "utf8");
    write("rpa-map.yaml", yaml.replace('"abort_on_fail":true,', ""));
    expect(check().status).toBe(0);
    write("core/util/rpa_map.py", declaration.replace("abort_on_fail=True,", ""));
    expect(check().status).toBe(0);
    write("rpa-map.yaml", yaml);
    const processLine = declaration.split("\n").find(line => line.startsWith("P1 = ")) ?? "";
    write("core/util/rpa_map.py", processLine + "\n" + declaration.replace(processLine, ""));
    expect(check().status).toBe(1);
    write("core/util/rpa_map.py", processLine);
    expect(check().status).toBe(1);
    write("core/util/rpa_map.py", declaration.replace("class Unit:", "class Unit: pass\nclass Unused:"));
    expect(check().status).toBe(1);
    for (const extra of ["P1 = None", "ALL_PROCESSES = []", "P1.tasks = ()", "class Unit: pass", "def unit(key): return None"]) {
      write("core/util/rpa_map.py", declaration + "\n" + extra);
      const invalid = check();
      expect(invalid.status).toBe(1);
      expect(JSON.parse(invalid.stdout).nodes).toBe(3);
    }
    write("core/util/rpa_map.py", declaration);
    expect(check().status).toBe(0);
    write("core/util/rpa_map.py", declaration.replace('"read"', '"none"'));
    const mismatch = check();
    expect(mismatch.status).toBe(1);
    expect(JSON.parse(mismatch.stdout)).toMatchObject({
      nodes: 3, fingerprint: JSON.parse(initial.stdout).fingerprint, error: expect.stringContaining("정책 불일치"),
    });
  } finally {
    await removeSqliteFixture(root);
  }
}, 90_000);

test("기존 체크아웃에서 추적 DB 삭제 후 기기별 지도와 연결을 복원하고 최신 DB를 덮지 않는다", async () => {
  const root = mkdtempSync(join(tmpdir(), "www-catalog-update-"));
  const file = join(root, "data/projects.sqlite3");
  const backup = join(root, ".www/catalog-backup/projects.sqlite3");
  const bindings = join(root, "projects-v1.json");
  const git = (...args: string[]) => execFileSync("git", args, {
    cwd: root, stdio: "pipe", env: Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith("GIT_"))),
  });
  try {
    git("init", "-q", "-b", "old");
    git("config", "user.name", "Fixture");
    git("config", "user.email", "fixture@example.invalid");
    git("config", "commit.gpgSign", "false");
    git("config", "core.hooksPath", ".disabled-hooks");
    mkdirSync(join(root, "data"));
    mkdirSync(join(root, ".www/catalog-backup"), { recursive: true });
    const local = JSON.stringify({ projects: [{ projectId: "fta-origin", path: root }] });
    writeFileSync(bindings, local);
    const initial = new DatabaseSync(file);
    try {
      initializeMapStore(initial);
      initial.exec("INSERT INTO projects(project_id,group_id,display_name,sort_order) VALUES ('fta-origin','rpa','FTA원산지',1)");
    } finally { initial.close(); }
    if (process.platform === "win32") Bun.gc(true);
    git("add", "-f", "data/projects.sqlite3");
    git("commit", "-qm", "fixture baseline");
    git("checkout", "-qb", "updated");
    git("rm", "data/projects.sqlite3");
    git("commit", "-qm", "fixture remove tracked database");
    git("checkout", "-q", "old");
    const db = new DatabaseSync(file);
    try {
      initializeMapStore(db);
      publishMap(db, "local-only", [{ id: "p1", kind: "process", name: "local", parent: null,
        path: null, symbol: null, line: null, endLine: null, digest: null }]);
      db.prepare("VACUUM INTO ?").run(backup);
    } finally { db.close(); }
    if (process.platform === "win32") Bun.gc(true);
    expect(() => git("merge", "--ff-only", "updated")).toThrow();
    const saved = join(root, ".www/catalog-backup/original.sqlite3");
    const original = readFileSync(file);
    renameSync(file, saved);
    git("merge", "--ff-only", "updated");
    expect(readFileSync(saved).equals(original)).toBe(true);
    expect(prepareDevelopmentCatalog(root)).toBe(file);
    expect(readFileSync(file).equals(readFileSync(backup))).toBe(true);
    const restored = new DatabaseSync(file);
    try {
      expect(readStoredMap(restored).fingerprint).toBe("local-only");
      restored.exec("UPDATE projects SET display_name='newer' WHERE project_id='www'");
    } finally { restored.close(); }
    const newer = readFileSync(file);
    prepareDevelopmentCatalog(root);
    expect(readFileSync(file).equals(newer)).toBe(true);
    expect(readFileSync(bindings, "utf8")).toBe(local);
  } finally { await removeSqliteFixture(root); }
});
