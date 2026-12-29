// 현재 도구로 신뢰하는 두 소스 사본에 동일한 변경을 각각 적용한다.
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { inspect, sourceFile } from "./architecture-health.ts";
import { symbolGraph } from "./symbol-impact.ts";
import { replayChanges } from "./replay-changes.ts";

export function replayImpact(root: string) {
  const files = new Map(readdirSync(join(root, "src"), { recursive: true, encoding: "utf8" })
    .map(path => "src/" + path.replaceAll("\\", "/")).filter(sourceFile).sort()
    .map(path => [path, inspect(path, readFileSync(join(root, path), "utf8"))]));
  const graph = symbolGraph(files);
  return replayChanges(root).map(({ task, change, edits, files: touched }) => {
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
    return { task, change, edits, files: touched.length, added, deleted, touched, seeds: [...seeds], readers, affected };
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const before = process.argv[2];
  if (!before) throw Error("비교할 변경 전 저장소 경로가 필요합니다.");
  console.log(JSON.stringify({ before: replayImpact(before), after: replayImpact(process.argv[3] ?? process.cwd()) }, null, 2));
}
