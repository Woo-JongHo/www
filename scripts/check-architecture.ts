/**
 * @architecture arch.tooling.map-validation
 * @implements RESP-TOOLING-MAP-VALIDATION
 */
import path from "node:path";
import { fileURLToPath } from "node:url";
import { checkRepositoryDependencies, sources, productRuntime } from "./architecture-contract.ts";
import { extractArchitectureImports, writeArchitecture } from "./generate-architecture.ts";

export function checkArchitecture(root: string) {
  const snapshot = writeArchitecture(root, true);
  for (const node of snapshot.nodes) productRuntime(node.file);
  // 지도에 표시하지 않는 배포·검증 도구까지 포함해 타입 역참조를 확인한다.
  const files = [...snapshot.nodes.map(node => node.file), ...sources(root, "scripts")];
  const graph = extractArchitectureImports(root, files);
  if (graph.diagnostics.length) throw Error(graph.diagnostics.join("\n"));
  checkRepositoryDependencies(root, graph);
  return snapshot;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const result = checkArchitecture(path.resolve(path.dirname(fileURLToPath(import.meta.url)), ".."));
  console.log(`구조 계약과 지도 현재성 확인: ${result.digest}`);
}
