import { createHash } from "node:crypto";
import { posix } from "node:path";
import ts from "typescript";
import { forwards, units, symbolGraph, type Unit } from "./symbol-impact.ts";

export const healthVersion = "v3";
export const sourceFile = (file: string) => /^(src|test)\/.+\.(?:tsx?|mts)$/.test(file) && !file.endsWith(".d.ts");

export interface Facts {
  forwards: ReturnType<typeof forwards>;
  units: Unit[];
  imports: string[];
  runtime: string[];
  functions: string[];
  complexity: number;
  state: number;
  api: boolean;
  exports: number;
}

export function inspect(file: string, text: string): Facts {
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
  const facts: Facts = { forwards: forwards(source), units: file.startsWith("src/") ? units(source) : [], imports: [], runtime: [], functions: [], complexity: 0, state: 0, api: /@moduleApi\b/.test(text.split("*/", 1)[0] ?? ""), exports: 0 };
  for (const node of source.statements) {
    if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) {
      const spec = node.moduleSpecifier;
      if (spec && ts.isStringLiteral(spec) && spec.text.startsWith(".")) {
        facts.imports.push(spec.text);
        const clause = ts.isImportDeclaration(node) ? node.importClause : node;
        const names = ts.isImportDeclaration(node) ? node.importClause?.namedBindings : node.exportClause;
        const onlyTypes = clause?.isTypeOnly || (ts.isImportDeclaration(node) && node.importClause?.name ? false
          : names && "elements" in names && names.elements.length > 0 && names.elements.every(item => item.isTypeOnly));
        if (!onlyTypes) facts.runtime.push(spec.text);
      }
    }
    if (ts.isExportDeclaration(node)) {
      facts.exports += node.exportClause && ts.isNamedExports(node.exportClause) ? node.exportClause.elements.length : 1;
    } else if (ts.canHaveModifiers(node) && ts.getModifiers(node)?.some(m => m.kind === ts.SyntaxKind.ExportKeyword)) {
      facts.exports++;
    }
  }
  if (file.startsWith("test/")) return facts;
  let branches = 0;
  function visit(node: ts.Node): void {
    if (ts.isImportTypeNode(node) && ts.isLiteralTypeNode(node.argument) && ts.isStringLiteral(node.argument.literal)) {
      facts.imports.push(node.argument.literal.text);
    }
    const fn = ts.isFunctionLike(node) && "body" in node && node.body && ts.isBlock(node.body) ? node.body : undefined;
    const outer = branches;
    if (fn) {
      branches = 0;
      if (fn.statements.length >= 3) {
        const body = fn.getText(source);
        if (body.length >= 120) facts.functions.push(createHash("sha256").update(body).digest("hex"));
      }
    }
    if (ts.isIfStatement(node) || ts.isConditionalExpression(node) || ts.isCaseClause(node)
      || ts.isIterationStatement(node, false) || ts.isCatchClause(node)) branches++;
    if (ts.isCallExpression(node) && /^(?:React\.)?use(?:State|Reducer|Ref)$/.test(node.expression.getText(source))) facts.state++;
    ts.forEachChild(node, visit);
    if (fn) {
      facts.complexity = Math.max(facts.complexity, branches);
      branches = outer;
    }
  }
  visit(source);
  facts.complexity = Math.max(facts.complexity, branches);
  return facts;
}

type Risks = Map<string, number>;
// 과거 폴더 안에 있던 기능도 같은 경계로 센다. 조립 진입점은 별도 영역이다.
function folderArea(file: string) {
  const [, root, child] = file.split("/");
  if (!child) return root === "shared.ts" ? "contracts" : "app";
  if (root === "features") return child;
  if (root !== "workspace") return root;
  if (child === "monitoring") return "monitor";
  return ["selection", "switcher", "sidebar", "verification"].includes(child) ? child : root;
}

// 경계와 점수는 위치 이동 전의 동일한 역할도 현행 소유자로 정규화한다.
export function feature(file: string) {
  if (file === "src/workspace/chat-stage.tsx") return "chat";
  if (file === "src/workspace/line-icon.tsx") return "sidebar";
  if (file === "src/workspace/use-history-page.tsx") return "selection";
  const area = folderArea(file);
  return area === "switcher" ? "projects" : area;
}

// 경로는 최신 위치 우선. 과거 커밋에 역할이 없으면 비용 비교를 중단한다.
const sessionPaths = "session/main/native-session.ts session/main/workspace-metadata.ts";
const scenarios = [
  ["추가 지시와 승인·중단", "session/main/turn-control.ts"],
  ["대화 전환과 Git 조회", sessionPaths],
  ["세션 탭 관리", "projects/session-tabs.tsx projects/use-sessions.ts"],
  ["프로젝트 등록", "node-map/main/node-map-store.ts projects/main/project-catalog.ts projects/project-list-view.tsx"],
  ["채팅 상단 상태", "chat/chat-stage.tsx workspace/selection/conversation-stream.ts verification/use-verification.ts"],
  ["TEST 열기와 복귀", "chat/transcript/transcript-view.tsx chat/transcript/transcript.tsx chat/chat-stage.tsx verification/requests.ts verification/use-verification.ts verification/verification-panel.tsx"],
  ["좌우 패널 전환", "app/renderer.tsx workspace/use-workspace-tab.ts workspace/layout/workspace-app.tsx sidebar/line-icon.tsx monitor/monitoring-view.tsx sidebar/navigation.ts sidebar/sidebar-view.tsx sidebar/sidebar.tsx projects/project-list-view.tsx ecosystem/renderer/ecosystem-view.tsx"],
  ["Hook 실패 기록", "activity/renderer/native-activity-view.tsx activity/model/native-activity.ts diagnostics/activity.ts"],
] as const;

function previousPath(file: string) {
  return file.replace("workspace/layout/", "workspace/").replace(/^projects\/(?!main\/)/, "workspace/switcher/")
    .replace(/^chat\/chat-stage/, "workspace/chat-stage")
    .replace(/^app\//, "").replace(/^sidebar\/line-icon/, "workspace/line-icon")
    .replace(/^monitor\//, "workspace/monitoring/")
    .replace(/^(sidebar|verification)\//, "workspace/$1/");
}

function staticReach(anchors: ReadonlySet<string>, runtimeTargets: ReadonlyMap<string, Set<string>>) {
  // 먼저 모든 진입점의 이웃을 모아 최단 거리가 1인 파일을 간접 집계에서 제외한다.
  const reached = new Set(anchors);
  for (const file of anchors) {
    for (const target of runtimeTargets.get(file) ?? []) reached.add(target);
  }
  const first = new Set(reached);
  // Set 순회 중 추가된 파일도 방문하므로 순환과 중복 경로를 한 번씩만 처리한다.
  for (const file of reached) {
    if (anchors.has(file)) continue;
    for (const target of runtimeTargets.get(file) ?? []) reached.add(target);
  }
  return {
    counts: { direct: first.size - anchors.size, indirect: reached.size - first.size },
    distance: (path: string) => anchors.has(path) ? 0 : first.has(path) ? 1 : reached.has(path) ? 2 : undefined,
  };
}

type Reach = ReturnType<typeof staticReach>;

// 같은 작업·커밋·파일을 추적한다. 다른 경로의 증가가 원래 관계의 감소를 가리지 않게 한다.
type SampleFile = { commit: string; path: string };
type SampleDetail = SampleFile & { state: "unreached" | "hostOnly" | "outside" };

export function fixedSample(commits: readonly { id: string; changes: readonly { target: string }[] }[]) {
  const samples = new Map<string, SampleFile[]>();
  const baseline = new Map<string, Set<string>>();
  for (const [name, paths] of scenarios) {
    const anchors = new Set(paths.split(" ").map(path => "src/" + path));
    samples.set(name, commits.flatMap(({ id, changes }) => {
      const files = [...new Set(changes.map(change => change.target))];
      if (!files.some(path => anchors.has(path))) return [];
      return files.filter(path => !anchors.has(path)).map(path => ({ commit: id, path }));
    }));
  }
  return (name: string, reach: Reach, extended: Reach | undefined, files: ReadonlyMap<string, unknown>) => {
    const sample = samples.get(name) ?? [];
    const initial = baseline.get(name) ?? new Set(sample.filter(row => reach.distance(row.path) !== undefined).map(row => row.path));
    baseline.set(name, initial);
    // 삭제와 경로 변경을 구별할 수 없으면 개선으로 집계하지 않는다.
    if ([...initial].some(path => !files.has(path))) return undefined;
    let direct   = 0;
    let indirect = 0;
    let original = 0;
    let retained = 0;
    let hostOnly = 0;
    let outside  = 0;
    const details: SampleDetail[] = [];
    for (const row of sample) {
      const { path } = row;
      const distance = reach.distance(path);
      if (distance === 1) direct++;
      if (distance === 2) indirect++;
      const viaHost = distance === undefined && !!extended?.distance(path);
      if (!initial.has(path)) {
        if (distance || viaHost) {
          outside++;
          details.push({ ...row, state: "outside" });
        }
        continue;
      }
      original++;
      if (distance !== undefined) retained++;
      else if (viaHost) {
        retained++;
        hostOnly++;
        details.push({ ...row, state: "hostOnly" });
      } else details.push({ ...row, state: "unreached" });
    }
    return { direct, indirect, original, retained, hostOnly, outside, details };
  };
}

function changeCost(graph: ReturnType<typeof symbolGraph>, dependencies: Map<string, Set<string>>, runtimeTargets: Map<string, Set<string>>, sample?: ReturnType<typeof fixedSample>) {
  let edges = 0;
  let runtime = 0;
  let cross = 0;
  let crossRuntime = 0;
  for (const [from, targets] of dependencies) {
    for (const to of targets) {
      const runs = runtimeTargets.get(from)?.has(to);
      edges++;
      if (runs) runtime++;
      if (feature(from) === feature(to)) continue;
      cross++;
      if (runs) crossRuntime++;
    }
  }
  const tasks = scenarios.map(([name, paths], index) => {
    const anchors = new Set<string>();
    const missing: string[] = [];
    for (const path of paths.split(" ")) {
      const file = [path, previousPath(path)].map(value => "src/" + value).find(value => dependencies.has(value));
      if (file) anchors.add(file);
      else missing.push(path);
    }
    const areas = new Set([...anchors].map(folderArea));
    // 두 작업의 chat.css와 패널 작업의 ecosystem.css 소유 영역만 반영한다.
    if (index === 4 || index === 6) areas.add("chat");
    if (index === 6) areas.add("ecosystem");
    const neighbors = new Set<string>();
    for (const file of anchors) {
      for (const target of dependencies.get(file) ?? []) if (!anchors.has(target)) neighbors.add(target);
    }
    const reach = staticReach(anchors, runtimeTargets);
    // 호스트로 옮긴 참조를 작업 범위 감소와 구분한다. 원래 기준 파일과 지표는 유지한다.
    const host = "src/host/main/session-host.ts";
    const extended = paths !== sessionPaths ? undefined
      : missing.length || !dependencies.has(host) ? null
      : staticReach(new Set([...anchors, host]), runtimeTargets);
    const withHost = extended ? extended.counts : extended;
    const cochange = missing.length || extended === null ? undefined : sample?.(name, reach, extended, dependencies);
    return { name, ...graph.cost(anchors), files: anchors.size, areas: areas.size, neighbors: neighbors.size, ...reach.counts, withHost, cochange, missing };
  });
  return { edges, runtime, cross, crossRuntime, tasks };
}
const round = (n: number) => Math.round(n * 100) / 100;

export function evaluate(files: ReadonlyMap<string, Facts>, sample?: ReturnType<typeof fixedSample>) {
  const product = [...files.keys()].filter(f => f.startsWith("src/")).sort();
  if (!product.length) throw Error("분석할 제품 소스가 없습니다.");
  const dependencies = new Map<string, Set<string>>();
  const runtimeTargets = new Map<string, Set<string>>();
  const callers = new Map<string, Set<string>>();
  const tested = new Set<string>();
  const violations = new Map<string, number>();
  const bodies = new Map<string, string[]>();
  for (const [file, facts] of files) {
    const runtime = new Set<string>();
    runtimeTargets.set(file, runtime);
    const targets = new Set<string>();
    for (const spec of facts.imports) {
      const path = posix.join(posix.dirname(file), spec).replace(/\.(m?js|tsx?|mts)$/, "");
      const target = [path+".ts", path+".tsx", path+".mts", path+"/index.ts", path+"/index.tsx"].find(t => files.has(t));
      if (target?.startsWith("src/")) {
        targets.add(target);
        if (facts.runtime.includes(spec)) runtime.add(target);
      }
    }
    if (file.startsWith("test/")) {
      for (const target of targets) tested.add(target);
      continue;
    }
    dependencies.set(file, targets);
    for (const target of targets) {
      const incoming = callers.get(target) ?? new Set<string>();
      incoming.add(file);
      callers.set(target, incoming);
      if (feature(file) !== feature(target) && !files.get(target)?.api) {
        violations.set(file, (violations.get(file) ?? 0) + 1);
      }
    }
    for (const id of facts.functions) {
      const same = bodies.get(id) ?? [];
      same.push(file);
      bodies.set(id, same);
    }
  }
  const duplicates = new Map<string, number>();
  for (const group of bodies.values()) {
    if (group.length > 1) for (const file of group) duplicates.set(file, (duplicates.get(file) ?? 0) + 1);
  }
  function cyclic(start: string): number {
    const seen = new Set<string>();
    const queue = [...(dependencies.get(start) ?? [])];
    for (const file of queue) {
      if (file === start) return 1;
      if (seen.has(file)) continue;
      seen.add(file);
      for (const next of dependencies.get(file) ?? []) queue.push(next);
    }
    return 0;
  }
  function excess(value: (file: string, fact: Facts) => number, limit = 0): Risks {
    const result = new Map<string, number>();
    for (const file of product) {
      const facts = files.get(file);
      if (!facts) continue;
      const amount = value(file, facts) - limit;
      if (amount > 0) result.set(file, amount);
    }
    return result;
  }
  function metric(name: string, max: number, description: string, risks: Risks, scale: number) {
    const count = [...risks.values()].reduce((a,b) => a+b, 0);
    const score = round(max * scale / (scale + count));
    const files = [...risks].sort(([a,x],[b,y]) => y-x || a.localeCompare(b,"en")).slice(0,6).map(([file,n]) => file+" · "+n);
    const measure = description+" "+count;
    const detail = "위험 합계가 작을수록 좋습니다. "+max+" × "+scale+" / ("+scale+" + 위험 합계). 파일별 상위 6개를 표시합니다.";
    return { name, score, max, measure, detail, files };
  }
  const metrics = [
    metric("응집도", 12, "파일별 외부 기능 3개 초과분", excess(f => new Set([...(dependencies.get(f) ?? [])].filter(t => feature(t) !== feature(f)).map(feature)).size, 3), 30),
    metric("결합도", 15, "파일별 직접 의존 10개 초과분", excess(f => dependencies.get(f)?.size ?? 0, 10), 100),
    metric("변경 용이성", 15, "파일별 참조자 6개 초과분", excess(f => callers.get(f)?.size ?? 0, 6), 240),
    metric("복잡도", 10, "파일별 최대 함수 분기 15개 초과분", excess((_,v) => v.complexity, 15), 250),
    metric("중복성", 8, "동일한 블록 본문 수 (3문장·120자 이상)", duplicates, 30),
    metric("경계 명확성", 10, "다른 기능의 비공개 파일 참조 수", violations, 8),
    metric("상태 관리", 10, "파일별 상태·리듀서·참조 훅 8개 초과분", excess((_,v) => v.state, 8), 50),
    metric("테스트 용이성", 8, "테스트에서 직접 참조하지 않은 제품 파일 수", excess(f => tested.has(f) ? 0 : 1), 160),
    metric("장애 격리", 7, "정적 순환 참조에 포함된 파일 수", excess(cyclic), 8),
    metric("확장성", 5, "파일별 내보내기 선언 12개 초과분", excess((_,v) => v.exports, 12), 160),
  ];
  return { productFiles: product.length, directlyTested: tested.size, cost: changeCost(symbolGraph(files), dependencies, runtimeTargets, sample), metrics, total: round(metrics.reduce((sum,m) => sum + m.score, 0)) };
}
