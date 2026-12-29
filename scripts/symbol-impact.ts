import { posix } from "node:path";
import ts from "typescript";

interface Reference { source: string; name: string }
export interface Unit { name: string; first: number; last: number; refs: Reference[] }

// 한 파일씩 바인딩해 Git blob 캐시를 재사용한다. 중첩 콜백은 감싸는 최상위 선언에 귀속한다.
export function units(file: ts.SourceFile): Unit[] {
  const options = { noResolve: true, noLib: true, target: ts.ScriptTarget.Latest };
  const host = ts.createCompilerHost(options);
  host.getSourceFile = name => name === file.fileName ? file : undefined;
  const checker = ts.createProgram([file.fileName], options, host).getTypeChecker();
  const bindings = new Map<ts.Symbol, Reference>();
  const owners = new Map<ts.Node, string>();
  function bind(id: ts.Identifier, source = "", name = id.text) {
    const symbol = checker.getSymbolAtLocation(id);
    if (symbol) bindings.set(symbol, { source, name });
  }
  for (const node of file.statements) {
    if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)) {
      const clause = node.importClause;
      if (!clause || clause.isTypeOnly || !node.moduleSpecifier.text.startsWith(".")) continue;
      const names = clause.namedBindings;
      if (names && ts.isNamedImports(names)) for (const spec of names.elements) {
        if (!spec.isTypeOnly) bind(spec.name, node.moduleSpecifier.text, (spec.propertyName ?? spec.name).text);
      }
    } else if (ts.isVariableStatement(node)) {
      for (const d of node.declarationList.declarations) if (ts.isIdentifier(d.name)) {
        bind(d.name);
        owners.set(d, d.name.text);
      }
    } else if ((ts.isFunctionDeclaration(node) || ts.isClassDeclaration(node)) && node.name) {
      bind(node.name);
      owners.set(node, node.name.text);
    }
  }
  const line = (offset: number) => file.getLineAndCharacterOfPosition(offset).line + 1;
  return Array.from(owners, ([node, name]) => {
    const refs = new Set<Reference>();
    function visit(child: ts.Node) {
      if (ts.isTypeNode(child)) return;
      if (ts.isIdentifier(child)) {
        const symbol = ts.isShorthandPropertyAssignment(child.parent)
          ? checker.getShorthandAssignmentValueSymbol(child.parent) : checker.getSymbolAtLocation(child);
        const ref = symbol && bindings.get(symbol);
        if (ref && (ref.source || ref.name !== name)) refs.add(ref);
      }
      ts.forEachChild(child, visit);
    }
    visit(node);
    return { name, first: line(node.getStart(file)), last: line(node.end), refs: [...refs] };
  });
}

export function forwards(file: ts.SourceFile) {
  const result: Array<Reference & { alias: string }> = [];
  for (const node of file.statements) {
    if (!ts.isExportDeclaration(node) || node.isTypeOnly || !node.moduleSpecifier || !ts.isStringLiteral(node.moduleSpecifier)) continue;
    const source = node.moduleSpecifier.text;
    if (!node.exportClause) result.push({ source, name: "*", alias: "*" });
    else if (ts.isNamedExports(node.exportClause)) for (const item of node.exportClause.elements) {
      if (!item.isTypeOnly) result.push({ source, name: (item.propertyName ?? item.name).text, alias: item.name.text });
    }
  }
  return result;
}

export function symbolGraph(files: ReadonlyMap<string, { units: Unit[]; forwards: ReturnType<typeof forwards> }>) {
  const incoming = new Map<string, Set<string>>();
  const outgoing = new Map<string, Set<string>>();
  function resolve(path: string, ref: Reference, seen = new Set<string>()): string | undefined {
    const base = posix.join(posix.dirname(path), ref.source).replace(/\.(m?js|tsx?|mts)$/, "");
    const target = !ref.source ? path : [".ts", ".tsx", ".mts", "/index.ts", "/index.tsx"].map(ext => base + ext).find(f => files.has(f));
    if (!target) return;
    const key = target + "#" + ref.name;
    if (incoming.has(key)) return key;
    if (seen.has(key)) return;
    seen.add(key);
    const links = files.get(target)?.forwards ?? [];
    const named = links.find(item => item.alias === ref.name);
    if (named) return resolve(target, named, seen);
    for (const link of links) if (link.alias === "*") {
      const id = resolve(target, { source: link.source, name: ref.name }, seen);
      if (id) return id;
    }
  }
  for (const [path, facts] of files) for (const unit of facts.units) {
    incoming.set(path + "#" + unit.name, new Set());
    outgoing.set(path + "#" + unit.name, new Set());
  }
  for (const [path, facts] of files) for (const unit of facts.units) {
    const from = path + "#" + unit.name;
    for (const ref of unit.refs) {
      const to = resolve(path, ref);
      if (!to) continue;
      incoming.get(to)?.add(from);
      outgoing.get(from)?.add(to);
    }
  }
  function impact(seeds: Set<string>) {
    const seen = new Set(seeds);
    for (const id of seen) for (const ref of incoming.get(id) ?? []) seen.add(ref);
    return [...seen].filter(id => !seeds.has(id)).sort();
  }
  function cost(anchors: Set<string>) {
    const targets = new Set<string>();
    let references = 0;
    for (const file of anchors) for (const unit of files.get(file)?.units ?? []) {
      for (const id of outgoing.get(file + "#" + unit.name) ?? []) {
        if (anchors.has(id.split("#")[0])) continue;
        references++;
        targets.add(id);
      }
    }
    return { references, symbols: targets.size };
  }
  return { impact, cost };
}
