import { execFileSync } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import ts from "typescript";
import { evaluate, fixedSample, healthVersion, inspect, sourceFile, type Facts } from "./architecture-health.ts";

import { scoreHealth, testRuns } from "./health-score.ts";

const ledger = (file: string) => /^docs\/work\/[^/]+\/[^/]+\/work\.json$/.test(file);
const tracked = (file: string) => sourceFile(file) || ledger(file);
type Evidence = Map<string, ReturnType<typeof testRuns>>;

function git(root: string, args: string[], input?: string) {
  return execFileSync("git", args, { cwd: root, input, maxBuffer: 128 * 1024 * 1024, stdio: ["pipe","pipe","pipe"] });
}

type Tree = Map<string, string>;
function committed(root: string, id: string): Tree {
  const files: Tree = new Map();
  for (const row of git(root, ["ls-tree","-rz",id,"--","src","test","docs/work"]).toString().split("\0")) {
    const match = /^100\d+ blob ([a-f0-9]+)\t(.+)$/s.exec(row);
    if (match && tracked(match[2])) files.set(match[2], match[1]);
  }
  return files;
}

// 병합도 첫 부모 기준으로 diff를 받아 다른 브랜치의 직전 출력과 혼동하지 않는다.
function revisions(root: string) {
  const raw = git(root, ["log","--topo-order","--format=@@%H%x00%P%x00%cI%x00%s","--raw","-z",
    "--find-renames=50%","--no-abbrev","--diff-merges=first-parent","--root","HEAD"]);
  const fields = raw.toString().split("\0");
  const rows = [];
  let i = 0;
  while (i < fields.length-1) {
    const marker = fields[i++];
    if (!/^@@[a-f0-9]{40,64}$/.test(marker)) throw Error("Git 커밋 형식 오류");
    const id = marker.slice(2);
    const parent = fields[i++].split(" ")[0] || null;
    const date = fields[i++];
    const subject = fields[i++];
    const updates: Tree = new Map();
    let moves = 0;
    while (fields[i]?.trimStart().startsWith(":")) {
      const [,mode,,hash,status] = fields[i++].trimStart().split(" ");
      let file = fields[i++];
      if (status.startsWith("R")) {
        const previous = file;
        file = fields[i++];
        if (tracked(previous)) updates.set(previous, "");
        // 양쪽 모두 제품 코드일 때만 삭제·추가 두 경로를 한 파일로 대응한다.
        if ([previous, file].every(path => path.startsWith("src/") && sourceFile(path))) moves++;
      }
      if (tracked(file)) updates.set(file,mode.startsWith("100") ? hash : "");
    }
    rows.push({ id, parent, date, subject, updates, moves });
  }
  return rows.reverse();
}

const reference = "5772b1a719f482ad50803763c74abfb36c818515";
const cutoff    = "6a471c74d2fef6ccfee51456a9d6500a268523cf";

function samplePath(path: string) {
  return path.replace(/^src\/workspace\/switcher\//, "src/projects/")
    .replace(/^src\/workspace\/monitoring\//, "src/monitor/")
    .replace(/^src\/workspace\/(sidebar\/|verification\/)/, "src/$1")
    .replace("src/workspace/line-icon.", "src/sidebar/line-icon.")
    .replace(/^src\/workspace\/(workspace-app|status-bar)\./, "src/workspace/layout/$1.")
    .replace("src/workspace/chat-stage.", "src/chat/chat-stage.")
    .replace(/^src\/(main|preload|renderer)\./, "src/app/$1.");
}

// 최신 커밋부터 거슬러 올라간다. 옛 경로에 새로 생긴 파일은 과거 이동을 따라가지 않는다.
export function sampleCommits(log: string) {
  const fields = log.split("\0");
  const moves = new Map<string, string>();
  const commits = [];
  const renamed = new Set<string>();
  const hash = /^[a-f0-9]{40}$/;
  let i = 0;
  while (i < fields.length - 1) {
    const id = fields[i++];
    if (!hash.test(id)) throw Error("동시 변경 커밋 형식 오류");
    const changes = [];
    const origins = new Map<string, string>();
    const added = new Set<string>();
    while (i < fields.length - 1 && !hash.test(fields[i])) {
      const status = fields[i++].trimStart();
      const from = status.startsWith("R") ? fields[i++] : undefined;
      const path = fields[i++];
      const target = moves.get(path) ?? path;
      if (from) {
        origins.set(from, target);
        renamed.add(from);
      }
      if (from || status === "A") added.add(path);
      if (/\.(tsx?|mts)$/.test(path)) changes.push({ status, from, path, target });
    }
    // 같은 커밋의 이동은 동시에 적용한다. 표본 밖의 대규모 폴더 이동도 연결한다.
    for (const path of added) moves.delete(path);
    for (const [from, target] of origins) moves.set(from, target);
    if (changes.length && changes.length <= 10) commits.push({ id, changes });
  }
  // 명시적인 이동 기록이 없는 옛 디렉터리만 위치 별칭으로 보완한다.
  for (const { changes } of commits) {
    for (const change of changes) if (!renamed.has(change.target)) change.target = samplePath(change.target);
  }
  return commits;
}

export function sampleFiles(log: string) {
  return sampleCommits(log).map(commit => commit.changes.map(change => change.target));
}

function working(root: string, cache: Map<string, Facts>, evidence: Evidence): Tree {
  const files: Tree = new Map();
  const visible = existsSync(join(root,".git"))
    ? new Set(git(root,["ls-files","--cached","--others","--exclude-standard","-z","--","src","test","docs/work"]).toString().split("\0"))
    : null;
  const algorithm = visible ? git(root,["rev-parse","--show-object-format"]).toString().trim() : "sha1";
  for (const directory of ["src","test","docs/work"]) {
    if (!existsSync(join(root,directory))) continue;
    for (const item of readdirSync(join(root,directory), { recursive: true, withFileTypes: true })) {
      if (!item.isFile()) continue;
      const file = join(item.parentPath,item.name).slice(root.length + 1).replaceAll("\\","/");
      if (!tracked(file) || (visible && !visible.has(file))) continue;
      const contents = readFileSync(join(root,file));
      const id = createHash(algorithm).update("blob "+contents.length+"\0").update(contents).digest("hex");
      files.set(file,id);
      if ((ledger(file) ? evidence : cache).has(file+":"+id)) continue;
      if (ledger(file)) evidence.set(file+":"+id, testRuns(file,contents.toString()));
      else cache.set(file+":"+id, inspect(file,contents.toString()));
    }
  }
  return files;
}

// 변경된 파일만 Git 객체에서 읽는다. 과거 커밋의 코드는 실행하지 않는다.
function readFacts(root: string, tree: Tree, cache: Map<string, Facts>, evidence: Evidence, sample?: ReturnType<typeof fixedSample>) {
  const missing = [...tree].filter(([file,id]) => !(ledger(file) ? evidence : cache).has(file+":"+id));
  if (missing.length) {
    const data = git(root, ["cat-file","--batch"], missing.map(([,id]) => id+"\n").join(""));
    let offset = 0;
    for (const [file,id] of missing) {
      const end = data.indexOf(10,offset);
      const [hash,type,size] = data.toString("ascii",offset,end).split(" ");
      if (end < 0 || hash !== id || type !== "blob" || !/^\d+$/.test(size)) throw Error("Git 소스 조회 실패");
      offset = end + 1;
      const text = data.toString("utf8",offset,offset+Number(size));
      if (ledger(file)) evidence.set(file+":"+id,testRuns(file,text));
      else cache.set(file+":"+id,inspect(file,text));
      offset += Number(size) + 1;
    }
  }
  const facts = new Map<string,Facts>();
  const runs: ReturnType<typeof testRuns> = [];
  for (const [file,id] of tree) {
    if (ledger(file)) {
      for (const run of evidence.get(file+":"+id) ?? []) runs.push(run);
      continue;
    }
    const fact = cache.get(file+":"+id);
    if (!fact) throw Error("파일 분석 결과 누락");
    facts.set(file,fact);
  }
  return { snapshot: evaluate(facts, sample), runs };
}

function changes(current: Tree, parent: Tree) {
  return [...new Set([...current.keys(),...parent.keys()])].filter(file => current.get(file) !== parent.get(file)).sort();
}

function gitHasHead(root: string) {
  try { git(root,["rev-parse","--verify","HEAD"]); return true; }
  catch { return false; }
}

type Entry = ReturnType<typeof scoreHealth> & {
  id: string; parent: string | null; date: string; subject: string; changed: string[];
};

// 기준점에 파일이 빠지면 최초 도달 범위가 이후 커밋에서 정해질 수 있다.
export function completeSample(tasks: readonly { cochange?: unknown }[]) {
  return tasks.length > 0 && tasks.every(task => task.cochange !== undefined);
}

interface Saved {
  entries: [string, Entry][];
  files: [string, Facts][];
}

// 저장소에 체크인할 수 없는 Git 관리 디렉터리에만 분석 중간값을 둔다.
function storage(root: string) {
  if (!existsSync(join(root,".git"))) return;
  try {
    if (git(root,["rev-parse","--is-shallow-repository"]).toString().trim() !== "false") return;
    const directory = git(root,["rev-parse","--absolute-git-dir"]).toString().trim();
    const file = join(directory,"www-health-cache.json");
    const key = createHash("sha256").update(JSON.stringify([ts.version,process.version,process.platform]));
    for (const name of ["health-history","architecture-health","symbol-impact","health-score"]) {
      key.update(readFileSync(new URL("./"+name+".ts",import.meta.url)));
    }
    const checksum = (data: string) => key.copy().update(data).digest("hex");
    return {
      read(): Saved | undefined {
        try {
          const raw = readFileSync(file,"utf8");
          const data = raw.slice(65);
          if (raw[64] !== "\n" || checksum(data) !== raw.slice(0,64)) return;
          const saved: Saved = JSON.parse(data);
          if (Array.isArray(saved.entries) && Array.isArray(saved.files)) return saved;
        } catch { /* 최초 실행이나 손상된 캐시는 전체 계산으로 복구한다. */ }
      },
      write(saved: Saved) {
        try {
          const data = JSON.stringify(saved);
          atomicWrite(file,checksum(data)+"\n"+data);
        } catch { /* 읽기 전용 Git 디렉터리에서도 결과는 발행한다. */ }
      },
    };
  } catch { return; }
}

export function history(root: string, includeWork = true) {
  return calculate(root,includeWork);
}

function calculate(root: string, includeWork: boolean, store?: ReturnType<typeof storage>, full = false) {
  root = resolve(root);
  const saved = full ? undefined : store?.read();
  const cache = new Map<string, Facts>(saved?.files);
  const priorScores = new Map(saved?.entries);
  const scores = new Map<string, Entry>();
  const evidence: Evidence = new Map();
  const local = includeWork ? working(root,cache,evidence) : null;
  type Window = Parameters<typeof scoreHealth>[1];
  const windows = new Map<string, Window>();
  const samples = new Map<string, ReturnType<typeof fixedSample>>();
  function measure(tree: Tree, recent: Window, sample?: ReturnType<typeof fixedSample>) {
    const { snapshot, runs } = readFacts(root,tree,cache,evidence,sample);
    return scoreHealth(snapshot,recent,runs);
  }
  const entries: Entry[] = [];
  let warning = "";
  let previous: Tree = new Map();
  let baseline: Tree = new Map();
  let sampleReady = false;
  let head: string | null = null;
  try {
    const trees = new Map<string, Tree>();
    const keys = new Map<string, string>();
    const shallow = git(root,["rev-parse","--is-shallow-repository"]).toString().trim() === "true";
    for (const {id,parent,date,subject,updates,moves} of revisions(root)) {
      let sampleKey = "";
      if (id === reference && !shallow && trees.has(cutoff)) {
        const log = git(root, ["log","--topo-order","--no-merges","-M50%","--name-status","-z","--format=%H",cutoff,"--","src"]);
        sampleKey = createHash("sha256").update(log).digest("hex");
        samples.set(id, fixedSample(sampleCommits(log.toString())));
      } else if (parent && samples.has(parent)) samples.set(id, samples.get(parent)!);
      const base = parent ? trees.get(parent) : new Map<string,string>();
      if (!base) throw Error("부모 커밋 누락");
      const tree = new Map(base);
      for (const [file,hash] of updates) {
        if (hash) tree.set(file,hash);
        else tree.delete(file);
      }
      trees.set(id,tree);
      if (id === reference) baseline = tree;
      const changed = changes(tree,base).filter(sourceFile);
      const product = changed.filter(file => file.startsWith("src/"));
      const prior = parent ? windows.get(parent) ?? [] : [];
      const recent = parent && product.length ? [...prior,{ id, files: product, moves }].slice(-30) : prior;
      windows.set(id,recent);
      const key = createHash("sha256").update(JSON.stringify([
        id, parent && keys.get(parent), date, subject, moves, [...updates], sampleKey,
      ])).digest("hex");
      keys.set(id,key);
      if ([...tree.keys()].some(file => file.startsWith("src/"))) {
        const reusable = id !== reference && (!samples.has(id) || sampleReady);
        const hit = reusable ? priorScores.get(key) : undefined;
        const entry = hit ?? { id, parent, subject, date, changed, ...measure(tree,recent,samples.get(id)) };
        if (id === reference) sampleReady = completeSample(entry.cost.tasks);
        entries.push(entry);
        scores.set(key,entry);
      }
      previous = tree;
      head = id;
    }
    if (head && changes(previous,committed(root,head)).length) throw Error("Git 트리 대조 실패");
    if (shallow) warning = "얕은 복제에서 확인 가능한 이력만 표시합니다.";
  } catch (error) {
    if (!local || existsSync(join(root,".git")) && gitHasHead(root)) throw error;
    warning = "Git 이력을 불러올 수 없어 작업본만 표시합니다.";
    entries.length = 0;
    head = null;
  }
  if (local) {
    const changed = head ? changes(local,previous) : [];
    if (!entries.length || changed.length) entries.push({
      id: "working", parent: head, subject: "측정 시점의 작업본", date: new Date().toISOString(),
      changed: changed.filter(sourceFile), ...measure(local,head ? windows.get(head) ?? [] : [],head ? samples.get(head) : undefined),
    });
  }
  if (store && head && !warning) {
    const files = new Map<string,Facts>();
    for (const [file,id] of [...baseline,...previous,...(local ?? [])]) {
      const fact = cache.get(file+":"+id);
      if (fact) files.set(file+":"+id,fact);
    }
    store.write({ entries: [...scores], files: [...files] });
  }
  return { version: healthVersion, entries: entries.reverse(), warning };
}

function atomicWrite(destination: string, data: string) {
  mkdirSync(dirname(destination), { recursive: true });
  const temporary = destination+"."+randomUUID()+".tmp";
  writeFileSync(temporary,data, { flag: "wx" });
  renameSync(temporary,destination);
}

export function publishHealth(root: string, destination: string, includeWork = true, full = false) {
  const report = calculate(root,includeWork,storage(root),full);
  atomicWrite(destination,JSON.stringify(report));
  return report;
}

export function installHook(root: string) {
  const hook = resolve(root,git(root,["rev-parse","--git-path","hooks/post-commit"]).toString().trim());
  const expected = resolve(root,git(root,["rev-parse","--git-common-dir"]).toString().trim(),"hooks/post-commit");
  if (hook !== expected) throw Error("사용자 지정 hooksPath는 변경하지 않습니다.");
  const node = process.execPath.replaceAll("\\","/").replaceAll("'","'\\''");
  const body = "#!/bin/sh\n# WWW architecture health\n[ -f scripts/health-history.ts ] || exit 0\nexec '"+node+"' scripts/health-history.ts --committed\n";
  if (existsSync(hook)) {
    if (readFileSync(hook,"utf8") !== body) throw Error("기존 post-commit 훅을 보존합니다.");
  } else {
    mkdirSync(dirname(hook),{ recursive: true });
    writeFileSync(hook,body,{ flag: "wx", mode: 0o755 });
  }
  return hook;
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  const root = process.cwd();
  if (process.argv.includes("--install")) console.log(installHook(root));
  const directory = process.argv.includes("--build") ? "dist" : ".www";
  const result = publishHealth(root,join(root,directory,"health-history.json"),!process.argv.includes("--committed"),process.argv.includes("--full"));
  console.log("Code Map",result.version,result.entries.length,"건",result.entries[0]?.id,result.entries[0]?.total, result.warning);
}
