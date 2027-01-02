/**
 * @architecture arch.tooling.bundle
 * @implements RESP-TOOLING-BUNDLE
 */
import { execFileSync } from "node:child_process";
import { copyFileSync, cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { architectureCanonicalTool, canonicalArchitectureJson, generateArchitecture, writeArchitecture } from "./scripts/generate-architecture.ts";
import { buildInfo, ovisNoticePath } from "./scripts/release.ts";
import { verifyMonitorBundle } from "./scripts/verification/chat007-inputs.ts";
const root = import.meta.dir    ;
const out  = join(root, "dist") ;
let catalogSnapshot: string | undefined;
const verification = process.argv.includes("--verification");
const inlineArchitecture = process.argv.includes("--inline-architecture");
const plugins: Bun.BunPlugin[] = [];
let verificationArchitectureDigest: string | undefined;
let inlineFiles: ReadonlyMap<string, string> | undefined;
let statechart: ReturnType<typeof generateArchitecture>["statecharts"];
if (verification || inlineArchitecture) {
  const snapshot = generateArchitecture(root);
  statechart = snapshot.statecharts;
  if (snapshot.diagnostics.length) throw new Error(snapshot.diagnostics.join("\n"));
  if (verification) verificationArchitectureDigest = snapshot.digest;
  const snapshotPath = join(root, "src", "architecture.generated.json");
  const contents = canonicalArchitectureJson(root, snapshot, architectureCanonicalTool(root));
  catalogSnapshot = contents;
  // inline 산출물은 write 뒤의 동일 bytes를 식별에 넣되, 추적 snapshot은 바꾸지 않는다.
  if (inlineArchitecture) inlineFiles = new Map([["src/architecture.generated.json", contents]]);
  plugins.push({
    name: "verification-architecture",
    setup(builder) {
      builder.onResolve({ filter: /architecture\.generated\.json$/ }, ({ importer, path }) => {
        if (importer && resolve(dirname(importer), path) === snapshotPath) {
          return { path: snapshotPath, namespace: "www-verification" };
        }
      });
      builder.onLoad({ filter: /architecture\.generated\.json$/, namespace: "www-verification" }, () => ({ contents, loader: "json" }));
    }
  });
} else {
  statechart = writeArchitecture(root).statecharts;
}
if (!statechart) throw new Error("번들에 개발 작업 상태도가 없습니다.");
const { modelDigest, sourceDigest, sources } = statechart;
const info = buildInfo(root, { verificationArchitectureDigest, inlineFiles });
rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
async function bundle(entry: string, target: "node" | "browser", format: "cjs" | "iife") {
  const result = await Bun.build({
    entrypoints : [join(root, "src", "app", entry)] ,
    metafile: process.env.WWW_CHAT007_OBSERVE_INPUTS === "1",
    outdir      : out                        ,
    target                                   ,
    format                                   ,
    define: {
      __WWW_BUILD_INFO__: JSON.stringify(info),
      ...(entry==="main.ts" ? {__WWW_NODE_INSPECTOR__:JSON.stringify(readFileSync(join(root,"scripts","node-map-inspect.py"),"utf8"))} : {}),
      ...(target === "browser" ? {
        "process.env.NODE_ENV": JSON.stringify("production"),
        __WWW_STATECHART_FINGERPRINTS__: JSON.stringify({ modelDigest, sourceDigest, sources }),
      } : {}),
    },
    minify   : false                           ,
    naming   : entry.replace(/\.tsx?$/, ".js") ,
    external : target === "node" ? ["electron"] : [],
    plugins
  });
  if (process.env.WWW_CHAT007_OBSERVE_INPUTS === "1") {
    if (!result.metafile) throw Error("AC-11 실제 번들 입력 누락");
    verifyMonitorBundle(root, result.metafile.inputs, result.metafile.outputs, entry);
  }
  if (!result.success) throw new AggregateError(result.logs, `Failed to build ${entry}`);
}
async function bundleTool(entry: string) {
  const result = await Bun.build({
    entrypoints: [join(root, "scripts", entry)],
    outdir: out,
    target: "node",
    format: "cjs",
    minify: false,
    naming: entry.replace(/\.ts$/, ".js"),
  });
  if (!result.success) throw new AggregateError(result.logs, `Failed to build ${entry}`);
}
await bundle(  "main.ts"   ,  "node"  , "cjs" );
await bundle( "preload.ts" ,  "node"  , "cjs" );
await bundle("renderer.tsx", "browser", "iife");
await bundleTool("app-update.ts");
copyFileSync(join(root, "src", "index.html"), join(out, "index.html"));
copyFileSync(join(root, "src", "app", "www.png"), join(out, "www.png"));
copyFileSync(join(root, "src", "activity/renderer/native-activity.css"), join(out, "native-activity.css"));
copyFileSync(join(root, "src", "chat/renderer/chat.css"), join(out, "chat.css"));
copyFileSync(join(root, "src", "activity/renderer/agent-overview.css"), join(out, "agent-overview.css"));
writeFileSync(join(out, "dashboard.css"), ["dashboard", "work", "work-flow", "work-test", "work-decision"]
  .map(name => readFileSync(join(root, "src", "dashboard/renderer", name + ".css"), "utf8")).join("\n"));
// 개인 프로젝트와 FTA 이력이 있는 개발 DB를 배포 입력으로 사용하지 않는다.
execFileSync("node", [join(root, "scripts/health-history.ts"), "--build"], { cwd: root, stdio: "inherit" });
const catalogArgs = [join(root, "src", "www-map-cli.ts"), "create", join(out, "projects.sqlite3")];
if (catalogSnapshot) catalogArgs.push("--stdin");
execFileSync("node", catalogArgs, { input: catalogSnapshot, stdio: ["pipe", "inherit", "inherit"] });
copyFileSync(join(root, "src", "node-map/renderer/node-map.css"), join(out, "node-map.css"));
copyFileSync(join(root, "src", "node-map/renderer/rpa-node-map-theme.css"), join(out, "rpa-node-map-theme.css"));
copyFileSync(join(root, "src", "workspace/session-tabs.css"), join(out, "session-tabs.css"));
copyFileSync(join(root, "src", "sidebar/sidebar.css"), join(out, "sidebar.css"));
copyFileSync(join(root, "src", "ecosystem/renderer/ecosystem.css"), join(out, "ecosystem.css"));
cpSync(join(root, "src", "fonts"), join(out, "fonts"), { recursive: true });
const policyDirectory = join(out, "agents", "www");
mkdirSync(policyDirectory, { recursive: true });
copyFileSync(join(root, "agents", "www", "review-policy.json"), join(policyDirectory, "review-policy.json"));
const notice = join(out, ovisNoticePath);
mkdirSync(dirname(notice), { recursive: true });
copyFileSync(join(root, "docs", ovisNoticePath), notice);
console.log(`built ${out}`);

writeFileSync(join(out, "build-info.json"), JSON.stringify(info));
