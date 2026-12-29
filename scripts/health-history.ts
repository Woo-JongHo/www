import { execFileSync } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { evaluate, healthVersion, inspect, sourceFile, type Facts } from "./architecture-health.ts";

function git(root: string, args: string[], input?: string) {
  return execFileSync("git", args, { cwd: root, input, maxBuffer: 128 * 1024 * 1024, stdio: ["pipe","pipe","pipe"] });
}

type Tree = Map<string, string>;
function committed(root: string, id: string): Tree {
  const files: Tree = new Map();
  for (const row of git(root, ["ls-tree","-rz",id,"--","src","test"]).toString().split("\0")) {
    const match = /^100\d+ blob ([a-f0-9]+)\t(.+)$/s.exec(row);
    if (match && sourceFile(match[2])) files.set(match[2], match[1]);
  }
  return files;
}

// 병합도 첫 부모 기준으로 diff를 받아 다른 브랜치의 직전 출력과 혼동하지 않는다.
function revisions(root: string) {
  const raw = git(root, ["log","--topo-order","--format=@@%H%x00%P%x00%cI%x00%s","--raw","-z",
    "--no-renames","--no-abbrev","--diff-merges=first-parent","--root","HEAD"]);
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
    while (fields[i]?.trimStart().startsWith(":")) {
      const [,mode,,hash] = fields[i++].trimStart().split(" ");
      const file = fields[i++];
      if (sourceFile(file)) updates.set(file,mode.startsWith("100") ? hash : "");
    }
    rows.push({ id, parent, date, subject, updates });
  }
  return rows.reverse();
}

function working(root: string, cache: Map<string, Facts>): Tree {
  const files: Tree = new Map();
  const visible = existsSync(join(root,".git"))
    ? new Set(git(root,["ls-files","--cached","--others","--exclude-standard","-z","--","src","test"]).toString().split("\0"))
    : null;
  const algorithm = visible ? git(root,["rev-parse","--show-object-format"]).toString().trim() : "sha1";
  for (const directory of ["src","test"]) {
    if (!existsSync(join(root,directory))) continue;
    for (const item of readdirSync(join(root,directory), { recursive: true, withFileTypes: true })) {
      if (!item.isFile()) continue;
      const file = join(item.parentPath,item.name).slice(root.length + 1).replaceAll("\\","/");
      if (!sourceFile(file) || (visible && !visible.has(file))) continue;
      const contents = readFileSync(join(root,file));
      const id = createHash(algorithm).update("blob "+contents.length+"\0").update(contents).digest("hex");
      files.set(file,id);
      cache.set(file+":"+id, inspect(file,contents.toString()));
    }
  }
  return files;
}

// 변경된 파일만 Git 객체에서 읽는다. 과거 커밋의 코드는 실행하지 않는다.
function readFacts(root: string, tree: Tree, cache: Map<string, Facts>) {
  const missing = [...tree].filter(([file,id]) => !cache.has(file+":"+id));
  if (missing.length) {
    const data = git(root, ["cat-file","--batch"], missing.map(([,id]) => id+"\n").join(""));
    let offset = 0;
    for (const [file,id] of missing) {
      const end = data.indexOf(10,offset);
      const [hash,type,size] = data.toString("ascii",offset,end).split(" ");
      if (end < 0 || hash !== id || type !== "blob" || !/^\d+$/.test(size)) throw Error("Git 소스 조회 실패");
      offset = end + 1;
      cache.set(file+":"+id,inspect(file,data.toString("utf8",offset,offset+Number(size))));
      offset += Number(size) + 1;
    }
  }
  const facts = new Map<string,Facts>();
  for (const [file,id] of tree) {
    const fact = cache.get(file+":"+id);
    if (!fact) throw Error("파일 분석 결과 누락");
    facts.set(file,fact);
  }
  return evaluate(facts);
}

function changes(current: Tree, parent: Tree) {
  return [...new Set([...current.keys(),...parent.keys()])].filter(file => current.get(file) !== parent.get(file)).sort();
}

function gitHasHead(root: string) {
  try { git(root,["rev-parse","--verify","HEAD"]); return true; }
  catch { return false; }
}

export function history(root: string, includeWork = true) {
  root = resolve(root);
  const cache = new Map<string, Facts>();
  const local = includeWork ? working(root,cache) : null;
  const entries = [];
  let warning = "";
  let previous: Tree = new Map();
  let head: string | null = null;
  try {
    const trees = new Map<string, Tree>();
    for (const {id,parent,date,subject,updates} of revisions(root)) {
      const base = parent ? trees.get(parent) : new Map<string,string>();
      if (!base) throw Error("부모 커밋 누락");
      const tree = new Map(base);
      for (const [file,hash] of updates) {
        if (hash) tree.set(file,hash);
        else tree.delete(file);
      }
      trees.set(id,tree);
      if ([...tree.keys()].some(file => file.startsWith("src/"))) {
        entries.push({ id, parent, subject, date, changed: changes(tree,base), ...readFacts(root,tree,cache) });
      }
      previous = tree;
      head = id;
    }
    if (head && changes(previous,committed(root,head)).length) throw Error("Git 트리 대조 실패");
    if (git(root,["rev-parse","--is-shallow-repository"]).toString().trim() === "true") warning = "얕은 복제에서 확인 가능한 이력만 표시합니다.";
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
      changed, ...readFacts(root,local,cache),
    });
  }
  return { version: healthVersion, entries: entries.reverse(), warning };
}

export function publishHealth(root: string, destination: string, includeWork = true) {
  const report = history(root,includeWork);
  mkdirSync(dirname(destination), { recursive: true });
  const temporary = destination+"."+randomUUID()+".tmp";
  writeFileSync(temporary,JSON.stringify(report), { flag: "wx" });
  renameSync(temporary,destination);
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
  const result = publishHealth(root,join(root,directory,"health-history.json"),!process.argv.includes("--committed"));
  console.log("Code Map",result.version,result.entries.length,"건",result.entries[0]?.id,result.entries[0]?.total, result.warning);
}
