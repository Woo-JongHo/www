/**
 * @architecture arch.tooling.bundle
 * @implements RESP-TOOLING-BUNDLE
 */
import { copyFileSync, cpSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { generateArchitecture, writeArchitecture } from "./scripts/generate-architecture.ts";
import { buildInfo, ovisNoticePath } from "./scripts/release.ts";
import { verifyMonitorBundle } from "./scripts/verification/chat007-inputs.ts";
const root = import.meta.dir    ;
const out  = join(root, "dist") ;
const verification = process.argv.includes("--verification");
const plugins: Bun.BunPlugin[] = [];
let verificationArchitectureDigest: string | undefined;
if (verification) {
  const snapshot = generateArchitecture(root);
  if (snapshot.diagnostics.length) throw new Error(snapshot.diagnostics.join("\n"));
  verificationArchitectureDigest = snapshot.digest;
  const snapshotPath = join(root, "src", "architecture.generated.json");
  const contents = JSON.stringify(snapshot);
  // 검증 빌드는 현재 구조도를 번들에 넣고 작업 트리의 스냅샷은 쓰지 않는다.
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
  writeArchitecture(root);
}
const info = buildInfo(root, { verificationArchitectureDigest });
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
    external : target === "node" ? ["electron"] : [],
    plugins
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
copyFileSync(join(root, "src", "session-tabs.css"), join(out, "session-tabs.css"));
copyFileSync(join(root, "src", "ecosystem.css"), join(out, "ecosystem.css"));
cpSync(join(root, "src", "fonts"), join(out, "fonts"), { recursive: true });
const policyDirectory = join(out, "agents", "www");
mkdirSync(policyDirectory, { recursive: true });
copyFileSync(join(root, "agents", "www", "review-policy.json"), join(policyDirectory, "review-policy.json"));
const notice = join(out, ovisNoticePath);
mkdirSync(dirname(notice), { recursive: true });
copyFileSync(join(root, "docs", ovisNoticePath), notice);
console.log(`built ${out}`);

writeFileSync(join(out, "build-info.json"), JSON.stringify(info));
