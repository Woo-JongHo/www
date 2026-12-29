import { createHash } from "node:crypto";
import { posix } from "node:path";
import ts from "typescript";

export const healthVersion = "v1";
export const sourceFile = (file: string) => /^(src|test)\/.+\.(?:tsx?|mts)$/.test(file) && !file.endsWith(".d.ts");

export interface Facts {
  imports: string[];
  functions: string[];
  complexity: number;
  state: number;
  api: boolean;
  exports: number;
}

export function inspect(file: string, text: string): Facts {
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, false);
  const facts: Facts = { imports: [], functions: [], complexity: 0, state: 0, api: /@moduleApi\b/.test(text.split("*/", 1)[0] ?? ""), exports: 0 };
  for (const node of source.statements) {
    if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) {
      const spec = node.moduleSpecifier;
      if (spec && ts.isStringLiteral(spec) && spec.text.startsWith(".")) facts.imports.push(spec.text);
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
const feature = (file: string) => file.split("/")[1] ?? "";
const round = (n: number) => Math.round(n * 100) / 100;

export function evaluate(files: ReadonlyMap<string, Facts>) {
  const product = [...files.keys()].filter(f => f.startsWith("src/")).sort();
  if (!product.length) throw Error("분석할 제품 소스가 없습니다.");
  const dependencies = new Map<string, Set<string>>();
  const callers = new Map<string, Set<string>>();
  const tested = new Set<string>();
  const violations = new Map<string, number>();
  const bodies = new Map<string, string[]>();
  for (const [file, facts] of files) {
    const targets = new Set<string>();
    for (const spec of facts.imports) {
      const path = posix.join(posix.dirname(file), spec).replace(/\.(m?js|tsx?|mts)$/, "");
      const target = [path+".ts", path+".tsx", path+".mts", path+"/index.ts", path+"/index.tsx"].find(t => files.has(t));
      if (target?.startsWith("src/")) targets.add(target);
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
      if (file.split("/").length > 2 && target.split("/").length > 2 && feature(file) !== feature(target) && !files.get(target)?.api) {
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
    metric("응집도", 12, "파일별 외부 기능 3개 초과분", excess(f => new Set([...(dependencies.get(f) ?? [])].filter(t => t.split("/").length > 2 && feature(t) !== feature(f)).map(feature)).size, 3), 30),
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
  return { metrics, total: round(metrics.reduce((sum,m) => sum + m.score, 0)) };
}
