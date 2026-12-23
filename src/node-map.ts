/**
 * @architecture arch.native.lifecycle
 * @implements RESP-NATIVE-LIFECYCLE
 */
import { DatabaseSync } from "node:sqlite";
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { lstat, readFile, readdir } from "node:fs/promises";
import { dirname, join } from "node:path";
import type { FunctionContract, MapStep, MapLog, UnitMapDetail } from "./shared";
import { resourcesForUnit,mapResourceConfig } from "./node-map-resources.ts";
import { parseMap, parseRpaYaml } from "./rpa-standard.ts";
import { FTA_ID, openMapStore, publishMap, readStoredMap, type CapturedNode } from "./node-map-store.ts";

declare const __WWW_NODE_INSPECTOR__:string;
const hash = (bytes: Buffer | string) => createHash("sha256").update(bytes).digest("hex");
const schema = "fta-python-map-v4";

// 외부 검사기가 없는 기기에서는 Python AST로 선언과 구현을 대조한다. 프로젝트 모듈은 import하지 않는다.
const inspector = String.raw`
import ast, contextlib, io, json, os, re, subprocess, sys
from pathlib import Path
root = Path(sys.argv[1])
tools = Path.home() / ".codex" / "skills" / "woo-rpa-code"
def local_labels(definition, spine):
    # 프로젝트 모듈을 실행하지 않고 생성된 생성자 인수만 읽는다.
    def calls(node, name, count):
        if not isinstance(node, ast.Tuple):
            raise ValueError(name + " 목록 형식 오류")
        for item in node.elts:
            if not (isinstance(item, ast.Call) and isinstance(item.func, ast.Name)
                    and item.func.id == name and len(item.args) == count):
                raise ValueError(name + " 선언 형식 오류")
        return node.elts

    labels = {}
    items = [stmt for stmt in ast.parse(spine).body if isinstance(stmt, ast.Assign)]
    processes = [stmt.value for stmt in items if isinstance(stmt.value, ast.Call)
                 and isinstance(stmt.value.func, ast.Name) and stmt.value.func.id == "Process"]
    for proc, p in zip(processes, definition["processes"], strict=True):
        pid, name, tasks = proc.args
        if ast.literal_eval(pid) != p["id"] or ast.literal_eval(name) != p["name"]:
            raise ValueError("Process 선언 불일치")
        for index, (task, t) in enumerate(zip(calls(tasks,"Task",4), p["tasks"], strict=True), 1):
            if [ast.literal_eval(x) for x in task.args[:3]] != [t["id"], index, t["label"]]:
                raise ValueError("Task 순서 또는 이름 불일치")
            for unit, u in zip(calls(task.args[3],"Unit",2), t["units"], strict=True):
                key = ".".join([p["id"], t["id"], u["key"]])
                policy = {kw.arg:ast.literal_eval(kw.value) for kw in unit.keywords}
                if ast.literal_eval(unit.args[0]) != key or policy != {k:u[k] for k in ("abort_on_fail","side_effect","rerun_safe")}:
                    raise ValueError("Unit 주소 또는 정책 불일치")
                label = ast.literal_eval(unit.args[1])
                if not isinstance(label, str) or not label.strip() or key in labels:
                    raise ValueError("Unit 이름 또는 중복 주소 확인 필요")
                labels[key] = label
    return labels

def check():
    spine = (root / "core/util/rpa_map.py").read_text(encoding="utf-8-sig")
    if tools.exists():
        sys.path.insert(0, str(tools))
        import scaffold
        gate = subprocess.run([sys.executable, "-P", "-X", "utf8", str(tools / "check_rpa_map.py"), str(root)],
                              capture_output=True, encoding="utf-8", timeout=20)
        if gate.returncode:
            findings = [s.strip()[:220] for s in gate.stdout.splitlines() if "[M]" in s][:4]
            raise ValueError("rpa-map.yaml 검사 실패 " + " / ".join(findings))
        labels, errors = scaffold.load_unit_labels(root, definition)
        if errors: raise ValueError(str(errors[0]))
        generated = scaffold.gen_spine(definition, labels)
        if ast.dump(ast.parse(generated)) != ast.dump(ast.parse(spine)):
            raise ValueError("core/util/rpa_map.py와 YAML의 구조 또는 Unit 표시명이 다릅니다.")
    else:
        labels = local_labels(definition, spine)
    rows = []
    for file in sorted((root / "task").rglob("*.py")):
        path = file.relative_to(root).as_posix()
        tree = ast.parse(file.read_text(encoding="utf-8-sig"), filename=path)
        tasks = [n for n in tree.body if isinstance(n, ast.Assign) and any(isinstance(t,ast.Name) and t.id=="__task__" for t in n.targets)]
        funcs = [n for n in tree.body if isinstance(n,(ast.FunctionDef,ast.AsyncFunctionDef)) and re.match(r"^u\d+_",n.name)]
        if not tasks and not funcs: continue
        if len(tasks)!=1 or not isinstance(tasks[0].value,ast.Constant) or not isinstance(tasks[0].value.value,str):
            raise ValueError(path + " · __task__ 선언이 없거나 중복됐습니다.")
        task = tasks[0].value.value
        rows.append([task,path,"__task__",tasks[0].lineno,tasks[0].end_lineno,""])
        for fn in funcs:
            calls = [i.context_expr for n in ast.walk(fn) if isinstance(n,(ast.With,ast.AsyncWith)) for i in n.items
                     if isinstance(i.context_expr,ast.Call) and isinstance(i.context_expr.func,ast.Name) and i.context_expr.func.id=="unit"]
            if len(calls)!=1 or not calls[0].args or not isinstance(calls[0].args[0],ast.Constant):
                raise ValueError(path + " · " + fn.name + "의 명시적 Unit 주소를 확인하세요.")
            key = calls[0].args[0].value
            if not isinstance(key,str) or not key.startswith(task+"."):
                raise ValueError(path + " · " + fn.name + "의 Task 주소 불일치")
            match = re.fullmatch(r"u(\d+)_(\w+)",fn.name)
            expected = task+".u"+str(int(match[1]))+"."+match[2]
            if key!=expected: raise ValueError(path+" · "+key+" / 함수명 "+fn.name+" 불일치")
            rows.append([key,path,fn.name,fn.lineno,fn.end_lineno,labels.get(key,"")])
    # 실제 실행 진입점의 순서, 주소, 모듈, 함수까지 대조한다.
    process = ast.parse((root / "process.py").read_text(encoding="utf-8-sig"))
    modules = {alias.asname or alias.name: "task/"+alias.name+".py"
               for stmt in process.body if isinstance(stmt,ast.ImportFrom) and stmt.module=="task"
               for alias in stmt.names}
    for stmt in process.body:
        if isinstance(stmt,ast.Import):
            for alias in stmt.names:
                if alias.asname and alias.name.startswith("task."):
                    modules[alias.asname] = alias.name.replace(".","/")+".py"
    plans = [fn for fn in process.body if isinstance(fn,ast.FunctionDef) and fn.name=="_pipeline"]
    if len(plans)!=1: raise ValueError("process.py · _pipeline 정의를 확인하세요.")
    body = [stmt for stmt in plans[0].body if not isinstance(stmt,ast.Expr) or not isinstance(stmt.value,ast.Constant)]
    if len(body)!=1 or not isinstance(body[0],ast.Return) or not isinstance(body[0].value,(ast.Tuple,ast.List)):
        raise ValueError("process.py · _pipeline 실행 순서를 정적으로 확인할 수 없습니다.")
    expected = [proc["id"]+"."+task["id"]+"."+unit["key"] for proc in definition["processes"]
                for task in proc["tasks"] for unit in task["units"]]
    steps = body[0].value.elts
    if len(steps)!=len(expected): raise ValueError("process.py · _pipeline Unit 개수 불일치")
    bindings = {row[0]:(row[1],row[2]) for row in rows}
    for key,step in zip(expected,steps):
        if not isinstance(step,(ast.Tuple,ast.List)) or len(step.elts)!=2:
            raise ValueError("process.py · "+key+"의 실행 단계 형식 확인 필요")
        address,call = step.elts
        if not (isinstance(address,ast.Constant) and address.value==key and isinstance(call,ast.Attribute)
                and isinstance(call.value,ast.Name) and (modules.get(call.value.id),call.attr)==bindings.get(key)):
            raise ValueError("process.py:"+str(step.lineno)+" · "+key+" 실행 순서 또는 연결 함수 불일치")
    details = inspect_units(root, {key:bindings[key] for key in expected})
    for row in rows:
        row.append(details.get(row[0]))
    return rows
try:
    print(json.dumps({"rows":check()},ensure_ascii=True))
except Exception as err:
    print(json.dumps({"error":str(err)[:800]},ensure_ascii=True))
`;

async function inputs(root: string, helper:string) {
  const inputs = new Map<string, Buffer>();
  let size = 0;
  async function file(path: string) {
    const info = await lstat(join(root,path));
    if (!info.isFile() || info.size > 3_000_000 || size + info.size > 32_000_000) throw Error(path + " 파일 형식·크기 확인 필요");
    const bytes = await readFile(join(root,path));
    size += bytes.length;
    inputs.set(path,bytes);
  }
  async function scripts(dir: string) {
    if (!(await lstat(join(root,dir))).isDirectory()) throw Error(dir + " 디렉터리를 확인하세요.");
    for (const entry of (await readdir(join(root,dir),{withFileTypes:true})).sort((a,b)=>a.name.localeCompare(b.name,"en"))) {
      if (entry.name === "__pycache__" || entry.name.startsWith(".")) continue;
      const path = dir + "/" + entry.name;
      if (entry.isSymbolicLink()) throw Error(path + " 링크 경로는 검사할 수 없습니다.");
      if (entry.isDirectory()) await scripts(path);
      else if (entry.name.endsWith(".py")) await file(path);
    }
  }
  for (const path of ["rpa-workspace.json","rpa-map.yaml","rpa-map.md","process.py","run.py"]) await file(path);
  for (const dir of ["task","core"]) await scripts(dir);
  for (const path of ["config/internal.yaml","config/process1.yaml"]) {
    try { await file(path); }
    catch(error) { if(!(error instanceof Error && "code" in error && error.code==="ENOENT")) throw error; }
  }
  const config=mapResourceConfig(inputs.get("config/internal.yaml")??inputs.get("config/process1.yaml"));
  const definition = parseRpaYaml(inputs.get("rpa-map.yaml")!);
  const processes = parseMap(definition, "FTA원산지");
  const inventory=processes.flatMap(p=>p.tasks.flatMap(t=>t.units.map(u=>resourcesForUnit(u.id,config))));
  const digest = hash(JSON.stringify([schema,hash(helper),hash(inspector),inventory, ...Array.from(inputs, ([path,data]) => [path,hash(data)])]));
  return { inputs, digest, config, processes, definition };
}

type Logic = Omit<UnitMapDetail,"io">;
function record(value:unknown):value is Record<string,unknown> { return !!value && typeof value==="object"; }
function location(value:Record<string,unknown>) {
  return typeof value.path==="string" && /^(task|core)\/[\w./-]+\.py$/.test(value.path) &&
    !value.path.split("/").includes("..") && typeof value.line==="number" && Number.isSafeInteger(value.line) && value.line>0;
}
function contract(value:unknown):value is FunctionContract {
  return record(value) && typeof value.returns==="string" && Array.isArray(value.parameters) &&
    value.parameters.every((p:unknown)=>record(p) && typeof p.name==="string" && typeof p.value==="string");
}
function step(value:unknown):value is MapStep {
  return record(value) && contract(value.contract) && location(value) && typeof value.title==="string" && typeof value.condition==="string" &&
    typeof value.symbol==="string" && typeof value.code==="string" && typeof value.endLine==="number" && value.endLine>=Number(value.line);
}
function logEntry(value:unknown):value is MapLog {
  return record(value) && location(value) && typeof value.text==="string" && typeof value.condition==="string" &&
    typeof value.level==="string" && ["success","failure","summary","progress","warning","runner"].includes(String(value.kind));
}
function logic(value:unknown):Logic {
  if(!record(value) || !contract(value.contract) || !Array.isArray(value.steps) || !value.steps.length || !value.steps.every(step) ||
    !Array.isArray(value.logs) || !value.logs.every(logEntry) || !Array.isArray(value.unresolved) ||
    !value.unresolved.every((entry:unknown)=>typeof entry==="string")) throw Error("Unit 단계 또는 로그의 근거 형식 오류");
  return {contract:value.contract,steps:value.steps,logs:value.logs,unresolved:value.unresolved};
}

interface Anchor { detail?:Logic; path: string; symbol: string; line: number; endLine: number; label: string }
function anchors(output: string) {
  const response: unknown = JSON.parse(output);
  if (!response || typeof response !== "object") throw Error("AST 응답 오류");
  if ("error" in response) throw Error(String(response.error));
  if (!("rows" in response) || !Array.isArray(response.rows)) throw Error("AST 위치 정보 누락");
  const result = new Map<string, Anchor>();
  for (const row of response.rows) {
    if (!Array.isArray(row) || row.length !== 7) throw Error("AST 위치 정보 오류");
    const [id,path,symbol,line,endLine,label] = row;
    if (typeof id!=="string" || typeof path!=="string" || typeof symbol!=="string" || typeof label!=="string" ||
        !Number.isSafeInteger(line) || !Number.isSafeInteger(endLine) || line<1 || endLine<line) throw Error("AST 위치 정보 오류");
    if (result.has(id)) throw Error(id+" 중복 선언 · "+path+" / "+result.get(id)!.path);
    result.set(id,{path,symbol,line,endLine,label,detail:symbol==="__task__"?undefined:logic(row[6])});
  }
  return result;
}

export async function updateFtaNodeMap(root: string, database: string) {
  const db = openMapStore(database);
  let digest: string | null = null;
  try {
    const helper=typeof __WWW_NODE_INSPECTOR__==="string" ? __WWW_NODE_INSPECTOR__ :
      await readFile(new URL("../scripts/node-map-inspect.py",import.meta.url),"utf8");
    const first = await inputs(root,helper);
    digest = first.digest;
    const previous = readStoredMap(db);
    if (previous.fingerprint === digest && !previous.error && previous.nodes.every(node => node.kind !== "unit" || node.code && node.detail?.contract) &&
        !db.prepare("SELECT 1 FROM current_node_map_units WHERE side_effect IS NULL LIMIT 1").get()) return previous;
    const profile = JSON.parse(first.inputs.get("rpa-workspace.json")!.toString("utf8"));
    if (profile.projectId !== "FTA원산지" || profile.map !== "rpa-map.yaml") throw Error("FTA원산지 프로필과 지도 경로를 확인하세요.");
    const processes = first.processes;
    const stdout=await new Promise<string>((resolve,reject)=>{
      const child=execFile(process.platform==="win32"?"python":"python3",["-P","-X","utf8","-",root],
        {timeout:60000,maxBuffer:32_000_000,windowsHide:true,cwd:dirname(process.execPath),encoding:"utf8"},
        (error,out,stderr)=>error?reject(Error("Python 지도 검사 실패 · "+(stderr.trim().split("\n").at(-1)||error.code))):resolve(out));
      child.stdin?.on("error",reject);
      const definition = JSON.stringify(JSON.stringify(first.definition));
      child.stdin?.end(helper + "\nimport json\ndefinition = json.loads(" + definition + ")\n" + inspector,"utf8");
    });
    const bindings = anchors(stdout);
    const nodes: CapturedNode[] = [];
    const descriptions = new Map<string,{text:string;line:number}>();
    for (const [path, bytes] of first.inputs) {
      if (!path.startsWith("task/")) continue;
      bytes.toString("utf8").split(/\r?\n/).forEach((line,index) => {
        const cells=line.trim().split("|").map(cell=>cell.trim());
        if (/^#\s*(?:UNIT\d*|MODULE)$/i.test(cells[0]) && cells.length===6 && /^u\d+_\w+$/.test(cells[1]) && cells[5])
          descriptions.set(path+"/"+cells[1],{text:cells[5],line:index+1});
      });
    }
    function add(id: string, kind: CapturedNode["kind"], name: string, parent: string | null, policy?: CapturedNode["policy"]) {
      const source = bindings.get(id);
      if (kind !== "process" && !source) throw Error(id + " · YAML에 선언된 Python 구현이 없습니다.");
      if (source) bindings.delete(id);
      const code = kind === "unit" && source ? first.inputs.get(source.path)!.toString("utf8")
        .split(/\r?\n/).slice(source.line-1,source.endLine).join("\n") : undefined;
      const description = source && descriptions.get(source.path+"/"+source.symbol);
      const detail=source?.detail ? {...source.detail,io:resourcesForUnit(id,first.config)} : undefined;
      nodes.push({ id,kind,detail,policy,code,description:description?.text,descriptionLine:description?.line,name:source?.label || name,parent,path:source?.path ?? null,symbol:source?.symbol ?? null,
        line:source?.line ?? null,endLine:source?.endLine ?? null,digest:source ? hash(first.inputs.get(source.path)!) : null });
    }
    for (const process of processes) {
      add(process.id,"process",process.name,null);
      for (const task of process.tasks) {
        add(task.id,"task",task.name,process.id);
        for (const unit of task.units) add(unit.id,"unit",unit.id.slice(task.id.length+1),task.id,unit);
      }
    }
    for (const [id,source] of bindings) throw Error(id + " · YAML에 없는 구현 · " + source.path);
    if ((await inputs(root,helper)).digest !== digest) throw Error("검사 중 입력 변경 · 다음 검사에서 다시 읽습니다.");
    publishMap(db,digest,nodes);
  } catch (cause) {
    const error = cause instanceof Error ? cause.message.split("\n")[0].replaceAll(root + "/", "").replaceAll(root + "\\", "").slice(0,900) : "Node Map 검사 실패";
    const last = db.prepare("SELECT digest,error FROM node_map_runs WHERE project_id=? ORDER BY id DESC LIMIT 1").get(FTA_ID);
    if (!last || last.digest !== digest || last.error !== error)
      db.prepare("INSERT INTO node_map_runs(project_id,checked_at,digest,error) VALUES(?,?,?,?)").run(FTA_ID,new Date().toISOString(),digest,error);
  } finally { db.close(); }
  return loadFtaNodeMap(database);
}

export function loadFtaNodeMap(database: string) {
  const db = new DatabaseSync(database,{readOnly:true});
  try { return readStoredMap(db); } finally { db.close(); }
}
