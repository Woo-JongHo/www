/**
 * @architecture arch.tooling.bundle
 * @implements RESP-TOOLING-BUNDLE
 */
import { execFileSync } from "node:child_process";
import { copyFileSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { dirname, join } from "node:path";
import { writeArchitecture } from "./scripts/generate-architecture.ts";
import { verifyMonitorBundle } from "./scripts/verification/chat007-inputs.ts";
import { buildInfo, ovisNoticePath } from "./scripts/release.ts";
const root = import.meta.dir    ;
const out  = join(root, "dist") ;
function checkCatalog(file: string) {
  execFileSync("node", [join(root, "src", "www-map-cli.ts"), "check", file], { stdio: "inherit" });
}
const sourceCatalog = join(root, "data", "projects.sqlite3");
writeArchitecture(root, true);
checkCatalog(sourceCatalog);
const info = buildInfo(root);
rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
async function bundle(entry: string, target: "node" | "browser", format: "cjs" | "iife") {
  const result = await Bun.build({
    entrypoints : [join(root, "src", entry)] ,
    metafile: process.env.WWW_CHAT007_OBSERVE_INPUTS === "1",
    outdir      : out                        ,
    target                                   ,
    format                                   ,
    define: {
      __WWW_BUILD_INFO__: JSON.stringify(info),
      ...(target === "browser" ? { "process.env.NODE_ENV": JSON.stringify("production") } : {}),
    },
    minify   : false                           ,
    naming   : entry.replace(/\.tsx?$/, ".js") ,
    external : target === "node" ? ["electron"] : []
  });
  if (process.env.WWW_CHAT007_OBSERVE_INPUTS === "1") {
    if (!result.metafile) throw Error("AC-11 실제 번들 입력 누락");
    verifyMonitorBundle(root, result.metafile.inputs, result.metafile.outputs, entry);
  }
  if (!result.success) throw new AggregateError(result.logs, `Failed to build ${entry}`);
}
await bundle(  "main.ts"   ,  "node"  , "cjs" );
await bundle( "preload.ts" ,  "node"  , "cjs" );
await bundle("renderer.tsx", "browser", "iife");
copyFileSync(join(root, "src", "index.html"), join(out, "index.html"));
copyFileSync(join(root, "src", "native-activity.css"), join(out, "native-activity.css"));
copyFileSync(join(root, "src", "chat.css"), join(out, "chat.css"));
copyFileSync(join(root, "src", "agent-overview.css"), join(out, "agent-overview.css"));
copyFileSync(join(root, "src", "dashboard.css"), join(out, "dashboard.css"));
const distributableCatalog = join(out, "projects.sqlite3")                       ;
const mapCatalog           = new DatabaseSync(sourceCatalog, { readOnly: true }) ;
try { mapCatalog.prepare("VACUUM INTO ?").run(distributableCatalog); }
finally { mapCatalog.close(); }
checkCatalog(distributableCatalog);
copyFileSync(join(root, "src", "node-map.css"), join(out, "node-map.css"));
copyFileSync(join(root, "src", "rpa-node-map-theme.css"), join(out, "rpa-node-map-theme.css"));
copyFileSync(join(root, "src", "session-tabs.css"), join(out, "session-tabs.css"));
copyFileSync(join(root, "src", "ecosystem.css"), join(out, "ecosystem.css"));
const policyDirectory = join(out, "agents", "www");
mkdirSync(policyDirectory, { recursive: true });
copyFileSync(join(root, "agents", "www", "review-policy.json"), join(policyDirectory, "review-policy.json"));
const notice = join(out, ovisNoticePath);
mkdirSync(dirname(notice), { recursive: true });
copyFileSync(join(root, "docs", ovisNoticePath), notice);
console.log(`built ${out}`);

writeFileSync(join(out, "build-info.json"), JSON.stringify(info));
