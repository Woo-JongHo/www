/**
 * FTA 개발 검증 및 저장된 지도 조회 CLI.
 * @architecture arch.native.lifecycle
 * @implements RESP-NATIVE-LIFECYCLE
 */
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { setTimeout as wait } from "node:timers/promises";
import { prepareDevelopmentCatalog } from "./node-map/main/node-map-store.ts";
import { loadFtaNodeMap, updateFtaNodeMap } from "./node-map/main/node-map.ts";

const cli = fileURLToPath(import.meta.url);
const database = resolve(process.env.WWW_NODE_MAP_DB || join(dirname(cli),"../data/projects.sqlite3"));
const [command, folder] = process.argv.slice(2);
const events = ["post-commit", "post-merge", "post-checkout", "post-rewrite"] as const;

function shellPath(path: string) {
  return "'" + path.replaceAll("\\","/").replaceAll("'","'\\''") + "'";
}

function installHooks(root: string) {
  const gitPath = (...args: string[]) => realpathSync(resolve(root,execFileSync("git",["-C",root,"rev-parse",...args],
    {encoding:"utf8",windowsHide:true}).trim()));
  if (relative(root,gitPath("--show-toplevel")) !== "") throw Error("FTA 저장소 루트에서 설치하세요.");
  const hookDir = join(gitPath("--git-common-dir"),"hooks");
  const configured = execFileSync("git",["-C",root,"rev-parse","--path-format=absolute","--git-path","hooks"],
    {encoding:"utf8",windowsHide:true}).trim();
  if (relative(hookDir,configured) !== "") throw Error("기존 core.hooksPath가 설정되어 있습니다. 해당 훅에서 node-map check를 호출하세요.");
  mkdirSync(hookDir,{recursive:true});
  const script = ["#!/bin/sh", "# WWW FTA Node Map",
    "export WWW_NODE_MAP_DB=" + shellPath(database),
    "exec " + [process.execPath,cli].map(shellPath).join(" ") + " hook " + shellPath(root), ""].join("\n");
  const paths = events.map(name => join(hookDir,name));
  for (const path of paths) {
    if (existsSync(path) && readFileSync(path,"utf8") !== script) throw Error("기존 훅이 있습니다. " + path);
  }
  for (const path of paths) {
    if (!existsSync(path)) writeFileSync(path,script,{mode:0o755,flag:"wx"});
  }
  console.log("FTA 지도 훅 연결 완료 · " + events.join(", "));
}

async function check(root: string) {
  if (!process.env.WWW_NODE_MAP_DB) prepareDevelopmentCatalog(resolve(dirname(cli), ".."));
  const map = await updateFtaNodeMap(root,database);
  return {nodes:map.nodes.length, capturedAt:map.capturedAt, fingerprint:map.fingerprint, error:map.error};
}

async function main() {
  if (command === "show") {
    console.log(JSON.stringify(loadFtaNodeMap(database),null,2));
    return;
  }
  if (!folder || !["check","install-hooks","hook","watch"].includes(command)) {
    throw Error("node-map show | check <FTA 폴더> | install-hooks <FTA 폴더> | watch <FTA 폴더>");
  }
  const root = realpathSync(resolve(folder));
  // 동일한 .git 디렉터리를 사용하는 다른 worktree에서는 이 작업 폴더의 지도를 바꾸지 않는다.
  if (command === "hook" && relative(root,realpathSync(process.cwd())) !== "") return;
  if (command === "watch") {
    let last = "";
    for (;;) {
      const result = JSON.stringify(await check(root));
      if (result !== last) console.log(result);
      last = result;
      await wait(10000);
    }
  }
  const result = await check(root);
  console.log(JSON.stringify(result));
  if (result.error) process.exitCode = 1;
  else if (command === "install-hooks") installHooks(root);
}

main().catch(error => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
