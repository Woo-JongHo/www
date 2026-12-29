/**
 * @moduleApi
 * @architecture arch.native.lifecycle
 * @implements RESP-NATIVE-LIFECYCLE
 */
import type { DatabaseSync, StatementSync } from "node:sqlite";
import { isDeepStrictEqual } from "node:util";
import { ensureProjectRepositories } from "./node-map-store.ts";
import type { WwwMapSnapshot } from "../../shared.ts";

export type { WwwMapSnapshot } from "../../shared.ts";
const formatVersion = 1;
const schema = `
  CREATE TABLE IF NOT EXISTS www_map_nodes (
    snapshot_id INTEGER NOT NULL REFERENCES node_map_snapshots(id),
    node_key TEXT NOT NULL, kind TEXT NOT NULL CHECK(kind IN ('responsibility','module','requirement','test')),
    title TEXT, description TEXT, layer_id TEXT, sort_order INTEGER NOT NULL,
    implementation_required INTEGER, verification_required INTEGER,
    PRIMARY KEY(snapshot_id,node_key), UNIQUE(snapshot_id,kind,sort_order)
  );
  CREATE TABLE IF NOT EXISTS www_map_metadata (
    snapshot_id INTEGER PRIMARY KEY, project_id TEXT NOT NULL DEFAULT 'www' CHECK(project_id='www'),
    format_version INTEGER NOT NULL, root_node_key TEXT NOT NULL, source_digest TEXT NOT NULL,
    structure_digest TEXT NOT NULL, metadata_json TEXT NOT NULL, statechart_metadata_json TEXT NOT NULL,
    FOREIGN KEY(project_id,snapshot_id) REFERENCES node_map_snapshots(project_id,id),
    FOREIGN KEY(snapshot_id,root_node_key) REFERENCES www_map_nodes(snapshot_id,node_key)
  );
  CREATE TABLE IF NOT EXISTS www_map_edges (
    snapshot_id INTEGER NOT NULL, edge_key TEXT NOT NULL, from_key TEXT NOT NULL, to_key TEXT NOT NULL,
    kind TEXT NOT NULL CHECK(kind IN ('hierarchy','owns','allowed','import','requirement','implements','verifies')),
    import_mode TEXT, syntax TEXT, specifier TEXT, sort_order INTEGER NOT NULL,
    PRIMARY KEY(snapshot_id,edge_key),
    FOREIGN KEY(snapshot_id,from_key) REFERENCES www_map_nodes(snapshot_id,node_key),
    FOREIGN KEY(snapshot_id,to_key) REFERENCES www_map_nodes(snapshot_id,node_key)
  );
  CREATE INDEX IF NOT EXISTS www_map_edges_from ON www_map_edges(snapshot_id,from_key,kind,sort_order);
  CREATE INDEX IF NOT EXISTS www_map_edges_to ON www_map_edges(snapshot_id,to_key,kind);
  CREATE TABLE IF NOT EXISTS www_map_evidence (
    snapshot_id INTEGER NOT NULL, evidence_key TEXT NOT NULL, kind TEXT NOT NULL,
    node_key TEXT, edge_key TEXT, relative_path TEXT NOT NULL, first_line INTEGER NOT NULL,
    last_line INTEGER, source_text TEXT, file_digest TEXT, sort_order INTEGER NOT NULL,
    PRIMARY KEY(snapshot_id,evidence_key), CHECK((node_key IS NULL) <> (edge_key IS NULL)),
    FOREIGN KEY(snapshot_id,node_key) REFERENCES www_map_nodes(snapshot_id,node_key),
    FOREIGN KEY(snapshot_id,edge_key) REFERENCES www_map_edges(snapshot_id,edge_key)
  );
  CREATE TABLE IF NOT EXISTS www_map_statecharts (
    snapshot_id INTEGER NOT NULL, model_id TEXT NOT NULL, owner_node_key TEXT NOT NULL,
    sort_order INTEGER NOT NULL, model_json TEXT NOT NULL,
    PRIMARY KEY(snapshot_id,model_id), UNIQUE(snapshot_id,sort_order),
    FOREIGN KEY(snapshot_id,owner_node_key) REFERENCES www_map_nodes(snapshot_id,node_key)
  );`;

const tables = ["www_map_nodes", "www_map_metadata", "www_map_edges", "www_map_evidence", "www_map_statecharts"] as const;
type MapTable = typeof tables[number];
type MapValue = string | number | null;
type WriteRow = (table: MapTable, ...values: MapValue[]) => void;

function visitRows(sid: number, snapshot: WwwMapSnapshot, write: WriteRow) {
  const {structure, statecharts, nodes, edges, digest, ...metadata} = snapshot;
  const {models, ...chartMetadata} = statecharts;
  function relation(kind: string, from: string, to: string, order: number) {
    write("www_map_edges",sid, JSON.stringify([kind, from, to, order]), from, to, kind, null, null, null, order);
  }

  structure.nodes.forEach((r, i) => write("www_map_nodes",sid,r.id,"responsibility",r.title,r.description,null,i,null,null));
  nodes.forEach((m, i) => write("www_map_nodes",sid,m.id,"module",m.title,m.role,m.layer,i,null,null));
  structure.requirements.forEach((r, i) =>
    write("www_map_nodes",sid,r.id,"requirement",null,r.description,null,i,Number(r.implementationRequired),Number(r.verificationRequired)));
  structure.tests.forEach((t, i) => write("www_map_nodes",sid,t.file,"test",null,null,null,i,null,null));

  write("www_map_metadata",sid,"www",formatVersion,structure.rootId,digest,structure.digest,JSON.stringify(metadata),JSON.stringify(chartMetadata));
  structure.nodes.forEach((r, i) => {
    if (r.parent !== null) relation("hierarchy", r.parent, r.id, i);
    r.allowedDependencies.forEach((to, j) => relation("allowed",r.id,to,j));
  });
  nodes.forEach((m, i) => {
    relation("owns",m.structureId,m.id,i);
    write("www_map_evidence",sid,"module/"+m.id,"module",m.id,null,m.file,m.line,m.lines,null,m.digest,i);
  });
  edges.forEach((e, i) => {
    write("www_map_edges",sid,e.id,e.from,e.to,"import",e.mode,e.syntax,e.specifier,i);
    write("www_map_evidence",sid,"import/"+e.id,"import",null,e.id,e.from,e.line,e.endLine,e.statement,null,i);
  });
  structure.requirements.forEach((r, i) => {
    relation("requirement",r.nodeId,r.id,i);
    write("www_map_evidence",sid,"requirement/"+r.id,"requirement",r.id,null,r.file,r.line,null,null,null,i);
  });
  structure.declarations.forEach((d, i) => {
    write("www_map_evidence",sid,"declaration/"+d.file,"declaration",d.file,null,d.file,d.line,null,null,null,i);
    d.requirementIds.forEach((to,j) => relation("implements",d.file,to,j));
  });
  structure.tests.forEach((t, i) => {
    write("www_map_evidence",sid,"test/"+t.file,"test",t.file,null,t.file,t.line,null,null,null,i);
    t.requirementIds.forEach((to,j) => relation("verifies",t.file,to,j));
  });
  models.forEach(({id,structureId,...body}, i) => write("www_map_statecharts",sid,id,structureId,i,JSON.stringify(body)));
}

function insertRows(db: DatabaseSync, sid: number, snapshot: WwwMapSnapshot) {
  const statements = new Map<MapTable, StatementSync>();
  visitRows(sid, snapshot, (table, ...row) => {
    let statement = statements.get(table);
    if (!statement) {
      statement = db.prepare(`INSERT INTO ${table} VALUES(${row.map(() => "?").join(",")})`);
      statements.set(table,statement);
    }
    statement.run(...row);
  });
}

interface NodeRow {
  node_key: string; kind: string; title: string; description: string; layer_id: string;
  implementation_required: number; verification_required: number;
}
interface EdgeRow {
  edge_key: string; from_key: string; to_key: string; kind: string; import_mode: string; syntax: string; specifier: string;
}
interface EvidenceRow {
  kind: string; node_key: string; edge_key: string; relative_path: string;
  first_line: number; last_line: number; source_text: string; file_digest: string;
}

function readRows(db: DatabaseSync, sid: number): WwwMapSnapshot {
  const meta = db.prepare("SELECT * FROM www_map_metadata WHERE snapshot_id=?").get(sid);
  if (!meta || meta.format_version !== formatVersion) throw new Error("WWW Node-Map의 저장 형식을 확인할 수 없습니다.");
  const nodes = db.prepare("SELECT * FROM www_map_nodes WHERE snapshot_id=? ORDER BY sort_order").all(sid) as unknown as NodeRow[];
  const edges = db.prepare("SELECT * FROM www_map_edges WHERE snapshot_id=? ORDER BY sort_order").all(sid) as unknown as EdgeRow[];
  const evidence = db.prepare("SELECT * FROM www_map_evidence WHERE snapshot_id=? ORDER BY sort_order").all(sid) as unknown as EvidenceRow[];
  const charts = db.prepare("SELECT * FROM www_map_statecharts WHERE snapshot_id=? ORDER BY sort_order").all(sid);
  const incoming = new Map<string, string>();
  const outgoing = new Map<string, string[]>();
  for (const e of edges) {
    const from = e.kind+"/"+e.from_key;
    const targets = outgoing.get(from);
    if (targets) targets.push(e.to_key);
    else outgoing.set(from,[e.to_key]);
    incoming.set(e.kind+"/"+e.to_key,e.from_key);
  }
  const sources = new Map(evidence.map(e => [e.kind+"/"+(e.node_key ?? e.edge_key),e]));
  function source(kind: string, key: string) {
    const row = sources.get(kind+"/"+key);
    if (!row) throw new Error("WWW Node-Map의 근거가 누락됐습니다. "+key);
    return row;
  }
  function owner(kind: string, key: string) {
    const parent = incoming.get(kind+"/"+key);
    if (parent === undefined) throw new Error("WWW Node-Map의 소속 연결이 누락됐습니다. "+key);
    return parent;
  }
  const statecharts: WwwMapSnapshot["statecharts"] = {
    ...JSON.parse(String(meta.statechart_metadata_json)),
    models: charts.map(c => ({...JSON.parse(String(c.model_json)),id:c.model_id,structureId:c.owner_node_key})),
  };
  return {
    ...JSON.parse(String(meta.metadata_json)), digest:String(meta.source_digest),
    nodes: nodes.filter(n => n.kind === "module").map(n => {
      const e = source("module",n.node_key);
      return {id:n.node_key,file:e.relative_path,title:n.title,layer:n.layer_id,role:n.description,line:e.first_line,
        lines:e.last_line,digest:e.file_digest,structureId:owner("owns",n.node_key)};
    }),
    edges: edges.filter(e => e.kind === "import").map(e => {
      const s = source("import",e.edge_key);
      return {id:e.edge_key,from:e.from_key,to:e.to_key,mode:e.import_mode,syntax:e.syntax,specifier:e.specifier,
        line:s.first_line,endLine:s.last_line,statement:s.source_text};
    }),
    structure: {
      rootId:String(meta.root_node_key),digest:String(meta.structure_digest),statecharts,
      nodes: nodes.filter(n => n.kind === "responsibility").map(n => ({
        id:n.node_key,parent:incoming.get("hierarchy/"+n.node_key) ?? null,title:n.title,description:n.description,
        allowedDependencies:outgoing.get("allowed/"+n.node_key) ?? [],
      })),
      requirements: nodes.filter(n => n.kind === "requirement").map(n => {
        const e = source("requirement",n.node_key);
        return {id:n.node_key,nodeId:owner("requirement",n.node_key),description:n.description,
          implementationRequired:Boolean(n.implementation_required),verificationRequired:Boolean(n.verification_required),
          file:e.relative_path,line:e.first_line};
      }),
      declarations: evidence.filter(e => e.kind === "declaration").map(e => ({
        file:e.relative_path,nodeId:owner("owns",e.node_key),requirementIds:outgoing.get("implements/"+e.node_key) ?? [],line:e.first_line,
      })),
      tests: nodes.filter(n => n.kind === "test").map(n => ({
        file:n.node_key,requirementIds:outgoing.get("verifies/"+n.node_key) ?? [],line:source("test",n.node_key).first_line,
      })),
    },
    statecharts,
  };
}

// 발행·배포 검사에서는 화면에 투영되지 않는 행과 컬럼까지 표 형식 원본과 대조한다.
function verifyRows(db: DatabaseSync, sid: number, snapshot: WwwMapSnapshot) {
  const remaining = new Map<MapTable, Map<string, unknown[]>>();
  for (const table of tables) {
    const actual = db.prepare(`SELECT * FROM ${table} WHERE snapshot_id=?`).all(sid);
    // v1의 첫 열은 snapshot_id, 둘째 열은 snapshot 내부의 키다 (metadata는 프로젝트당 단일 행).
    const rows = actual.map(row => Object.values(row));
    remaining.set(table, new Map(rows.map(row => [String(row[1]),row])));
  }
  visitRows(sid, snapshot, (table, ...expected) => {
    const rows = remaining.get(table)!;
    const key = String(expected[1]);
    if (!isDeepStrictEqual(rows.get(key),expected)) throw Error(`WWW 지도 행 불일치: ${table} / ${key}`);
    rows.delete(key);
  });
  for (const [table,rows] of remaining) {
    if (rows.size) throw Error(`WWW 지도에 예상하지 않은 행이 있습니다: ${table} / ${rows.keys().next().value}`);
  }
}

function verifySnapshots(db: DatabaseSync, currentId: number, expected: WwwMapSnapshot) {
  for (const table of tables) {
    const unowned = db.prepare(`SELECT 1 FROM ${table} r WHERE NOT EXISTS
      (SELECT 1 FROM node_map_snapshots s WHERE s.id=r.snapshot_id AND s.project_id='www') LIMIT 1`).get();
    if (unowned || db.prepare(`PRAGMA foreign_key_check(${table})`).get()) throw Error(`WWW 지도 참조 오류: ${table}`);
  }
  const snapshots = db.prepare("SELECT id,digest FROM node_map_snapshots WHERE project_id='www'").all();
  if (!snapshots.some(s => Number(s.id) === currentId)) throw Error("현재 WWW snapshot을 찾을 수 없습니다.");
  for (const entry of snapshots) {
    const sid = Number(entry.id);
    const restored = readRows(db,sid);
    if (restored.digest !== entry.digest || (sid === currentId && !isDeepStrictEqual(restored,expected))) {
      throw Error("WWW Node-Map의 정본과 SQLite 복원 결과가 다릅니다.");
    }
    verifyRows(db,sid,sid === currentId ? expected : restored);
  }
}

export function checkWwwMap(db: DatabaseSync, snapshot: WwwMapSnapshot): void {
  db.exec("BEGIN");
  try {
    const current = db.prepare("SELECT snapshot_id FROM node_map_current WHERE project_id='www'").get();
    if (!current) throw Error("게시된 WWW Node-Map이 없습니다.");
    verifySnapshots(db,Number(current.snapshot_id),snapshot);
    db.exec("COMMIT");
  } catch (error) { db.exec("ROLLBACK"); throw error; }
}

export function publishWwwMap(db: DatabaseSync, snapshot: WwwMapSnapshot): void {
  db.exec("PRAGMA foreign_keys=ON; BEGIN IMMEDIATE");
  try {
    ensureProjectRepositories(db);
    db.exec(schema);
    const existing = db.prepare("SELECT id FROM node_map_snapshots WHERE project_id='www' AND digest=?").get(snapshot.digest);
    const sid = existing ? Number(existing.id) : Number(db.prepare(
      "INSERT INTO node_map_snapshots(project_id,digest,captured_at) VALUES('www',?,?)"
    ).run(snapshot.digest,new Date().toISOString()).lastInsertRowid);
    if (!existing) insertRows(db,sid,snapshot);
    verifySnapshots(db,sid,snapshot);
    db.prepare(`INSERT INTO node_map_current VALUES('www',?) ON CONFLICT(project_id)
      DO UPDATE SET snapshot_id=excluded.snapshot_id WHERE node_map_current.snapshot_id<>excluded.snapshot_id`).run(sid);
    db.exec("COMMIT");
  } catch (error) { db.exec("ROLLBACK"); throw error; }
}

export function readWwwMap(db: DatabaseSync): WwwMapSnapshot {
  db.exec("BEGIN");
  try {
    const current = db.prepare("SELECT snapshot_id FROM node_map_current WHERE project_id='www'").get();
    if (!current) throw new Error("게시된 WWW Node-Map이 없습니다.");
    const result = readRows(db,Number(current.snapshot_id));
    db.exec("COMMIT");
    return result;
  } catch (error) { db.exec("ROLLBACK"); throw error; }
}
