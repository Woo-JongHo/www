/**
 * @verifies RESP-TOOLING-STRUCTURE-CONTRACT
 */
import { expect, test } from "bun:test";
import { checkModuleBoundaries, checkRepositoryDependencies, productRuntime } from "../scripts/architecture-contract.ts";
import { extractArchitectureImports } from "../scripts/generate-architecture.ts";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const model = "src/reports/model/report.ts";
const host = "src/reports/main/export.ts";
const ui = "src/reports/renderer/view.tsx";
const other = "src/dashboard/model/status.ts";

function check(from: string, to: string) {
  checkModuleBoundaries({ edges: [{ from, to }], excluded: [] }, new Set([to]));
}

test("메인과 화면은 모델을 소비하며 preload는 공용 계약만 읽는다", () => {
  check(host, model);
  check(ui, model);
  check("src/app/preload.ts", "src/shared.ts");
  for (const [from, to] of [[ui, host], [host, ui], [model, ui], ["src/app/preload.ts", host], [ui, "scripts/workflow/work.ts"]]) {
    expect(() => check(from, to)).toThrow(/환경|도구/);
  }
  expect(() => productRuntime("src/misc.ts")).toThrow("위치");
});

test("같은 기능 내부 접근만 허용하며 파일이 달라도 기능 역참조를 차단한다", () => {
  checkModuleBoundaries({ edges: [{ from: ui, to: model }], excluded: [] }, new Set());
  const edges = [{ from: ui, to: other }];
  expect(() => checkModuleBoundaries({ edges, excluded: [] }, new Set())).toThrow("비공개");
  edges.push({ from: other, to: model });
  expect(() => checkModuleBoundaries({ edges, excluded: [] }, new Set([other, model]))).toThrow("기능 순환");
});

test("타입 참조와 재노출도 순환 검사 대상이다", () => {
  const root = mkdtempSync(join(tmpdir(), "www-cycle-"));
  try {
    for (const file of [model, other]) mkdirSync(join(root, file, ".."), { recursive: true });
    writeFileSync(join(root, model), 'import type { Status } from "../../dashboard/model/status";');
    writeFileSync(join(root, other), 'export type { Status } from "../../reports/model/report";');
    const graph = extractArchitectureImports(root, [model, other]);
    expect(graph.edges.map(edge => edge.mode)).toEqual(["type", "type"]);
    expect(() => checkModuleBoundaries(graph, new Set([model, other]))).toThrow("파일 순환");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("브라우저의 Node 내장 모듈, 기능의 직접 Electron 접근과 검사 밖 참조를 거부한다", () => {
  for (const specifier of ["fs", "node:fs/promises", "electron", "electron/renderer"]) {
    const excluded = [{ file: ui, specifier, reason: "external" }];
    expect(() => checkModuleBoundaries({ edges: [], excluded }, new Set())).toThrow("실행 환경");
  }
  const excluded = [{ file: host, specifier: "../../../other", reason: "outside-scope" }];
  expect(() => checkModuleBoundaries({ edges: [], excluded }, new Set())).toThrow("범위 밖");
});

test("preload는 공개 모델 중에서도 브리지 계약만 직접 가져올 수 있다", () => {
  expect(() => check("src/app/preload.ts", model)).toThrow("preload");
  const edges = [{ from: "scripts/workflow/work.ts", to: model }];
  expect(() => checkModuleBoundaries({ edges, excluded: [] }, new Set())).toThrow("비공개");
});

test("생성 지도와 지정된 상태도만 데이터 계약으로 읽고 일반 JSON은 거부한다", () => {
  const root = mkdtempSync(join(tmpdir(), "www-data-"));
  try {
    const state = "src/ecosystem/model/workflow-statechart.ts";
    const chart = "docs/architecture/statecharts/development-work.json";
    for (const file of [state, chart, ui]) mkdirSync(join(root, file, ".."), { recursive: true });
    writeFileSync(join(root, chart), "{}");
    writeFileSync(join(root, "package.json"), "{}");
    writeFileSync(join(root, "src/shared.ts"), 'import type map from "./architecture.generated.json";');
    writeFileSync(join(root, state), 'import chart from "../../../' + chart + '";');
    const allowed = extractArchitectureImports(root, ["src/shared.ts", state]);
    expect(allowed.diagnostics).toEqual([]);
    checkModuleBoundaries(allowed, new Set());
    for (const file of ["package.json", chart]) {
      writeFileSync(join(root, ui), 'import data from "../../../' + file + '";');
      const graph = extractArchitectureImports(root, [ui]);
      expect(graph.diagnostics).toEqual([]);
      expect(() => checkModuleBoundaries(graph, new Set())).toThrow("범위 밖");
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("로컬 절대 경로와 파일 URL을 외부 패키지로 오인하지 않는다", () => {
  const root = mkdtempSync(join(tmpdir(), "www-path-"));
  try {
    for (const file of [ui, host]) mkdirSync(join(root, file, ".."), { recursive: true });
    writeFileSync(join(root, host), "export const value = 1;");
    const paths = [join(root, host), "file://" + join(root, host), "C:/www/" + host, "C:\\www\\host.ts", "//server/app/" + host, "#host", "pkg/../../" + host];
    for (const specifier of paths) {
      writeFileSync(join(root, ui), "import " + JSON.stringify(specifier) + ";");
      const graph = extractArchitectureImports(root, [host, ui]);
      expect(graph.excluded).toEqual([]);
      expect(graph.diagnostics).toHaveLength(1);
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("지도에 표시하지 않는 배포 도구도 제품의 비공개 구현을 읽지 않는다", () => {
  const root = mkdtempSync(join(tmpdir(), "www-tool-"));
  try {
    const tool = "scripts/deploy.ts";
    for (const file of [tool, host]) mkdirSync(join(root, file, ".."), { recursive: true });
    writeFileSync(join(root, tool), 'import "../src/reports/main/export";');
    writeFileSync(join(root, host), "export const value = 1;");
    const checkTool = () => checkRepositoryDependencies(root, extractArchitectureImports(root, [tool, host]));
    expect(checkTool).toThrow("비공개");
    writeFileSync(join(root, host), "/** @moduleApi */\nexport const value = 1;");
    expect(checkTool).not.toThrow();
  } finally { rmSync(root, { recursive: true, force: true }); }
});
