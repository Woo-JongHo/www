// 현재 도구로 신뢰하는 두 소스 사본에 동일한 변경을 각각 적용한다.
import { readFileSync, readdirSync } from "node:fs";
import ts from "typescript";
import { join, relative, resolve } from "node:path";
import { parseArgs } from "node:util";
import { pathToFileURL } from "node:url";
import { inspect, sourceFile } from "./architecture-health.ts";
import { symbolGraph } from "./symbol-impact.ts";
import { replayChanges, type ReplaySuite } from "./replay-changes.ts";

// 요구마다 깨끗한 기준 프로그램을 만든다. 이전 실험의 진단 캐시가 다음 결과에 들어가면 안 된다.
export function incrementalCheck(directory: string) {
  const root = resolve(directory);
  const config = ts.readConfigFile(join(root, "tsconfig.json"), ts.sys.readFile);
  if (config.error) throw Error(ts.flattenDiagnosticMessageText(config.error.messageText, "\n"));
  const { options, fileNames, errors } = ts.parseJsonConfigFileContent(
    { ...config.config, include: ["src"] }, ts.sys, root,
    { noEmit: true, incremental: true, tsBuildInfoFile: join(root, "replay.tsbuildinfo") },
  );
  return (modified: ReadonlyMap<string, string>) => {
    const host = ts.createIncrementalCompilerHost(options);
    host.getCurrentDirectory = () => root;
    const local = (file: string) => relative(root, resolve(root, file)).replaceAll("\\", "/");
    function check(previous?: ts.SemanticDiagnosticsBuilderProgram) {
      const program = ts.createSemanticDiagnosticsBuilderProgram(fileNames, options, host, previous);
      const diagnostics = [...errors, ...program.getOptionsDiagnostics(), ...program.getGlobalDiagnostics(), ...program.getSyntacticDiagnostics()];
      const files = new Set<string>();
      for (let step; (step = program.getSemanticDiagnosticsOfNextAffectedFile());) {
        diagnostics.push(...step.result);
        if ("fileName" in step.affected) {
          const file = local(step.affected.fileName);
          if (file.startsWith("src/")) files.add(file);
        }
      }
      if (diagnostics.length) throw Error(ts.formatDiagnostics(diagnostics.slice(0, 5), host));
      return { program, files };
    }
    const baseline = check();
    const read = host.readFile;
    host.readFile = path => modified.get(local(path)) ?? read(path);
    const { files } = check(baseline.program);
    for (const path of modified.keys()) if (!files.has(path)) throw Error("수정 파일 재검사 누락 " + path);
    return [...files].sort();
  };
}

export function replayImpact(root: string, suite: ReplaySuite = "representative", incremental = false) {
  const files = new Map(readdirSync(join(root, "src"), { recursive: true, encoding: "utf8" })
    .map(path => "src/" + path.replaceAll("\\", "/")).filter(sourceFile).sort()
    .map(path => [path, inspect(path, readFileSync(join(root, path), "utf8"))]));
  const graph = symbolGraph(files);
  return replayChanges(root, suite, incremental ? incrementalCheck(root) : undefined).map(({ task, change, edits, files: touched, rechecked }) => {
    const seeds = new Set<string>();
    for (const { path, lines } of touched) for (const line of lines) {
      const owners = files.get(path)?.units.filter(unit => unit.first <= line && line <= unit.last);
      if (!owners?.length) throw Error("변경 선언을 확인할 수 없습니다. " + path + ":" + line);
      for (const owner of owners) seeds.add(path + "#" + owner.name);
    }
    const readers = graph.impact(seeds);
    const affected = [...new Set([...seeds, ...readers].map(id => id.split("#")[0]))].sort();
    const added = touched.reduce((sum, f) => sum + f.added, 0);
    const deleted = touched.reduce((sum, f) => sum + f.deleted, 0);
    return { task, change, edits, files: touched.length, added, deleted, touched, seeds: [...seeds], readers, affected, ...(rechecked && { rechecked }) };
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { values, positionals } = parseArgs({ allowPositionals: true, options: { incremental: { type: "boolean" }, complex: { type: "boolean" } } });
  const [before, after = process.cwd()] = positionals;
  if (!before || positionals.length > 2) throw Error("사용법: node scripts/replay-impact.ts [--complex] [--incremental] 변경전경로 [변경후경로]");
  const suite = values.complex ? "complex" : "representative";
  console.log(JSON.stringify({ before: replayImpact(before, suite, values.incremental), after: replayImpact(after, suite, values.incremental) }, null, 2));
}
