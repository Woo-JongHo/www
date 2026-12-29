/**
 * @moduleApi
 * @architecture arch.native.lifecycle
 * @implements RESP-NATIVE-LIFECYCLE
 */
import { constants, copyFileSync, existsSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import type { FtaNodeMap, MapNode, RpaStandardUnit } from "../../contracts/model/node-map";

export const FTA_ID = "fta-origin";

// 이전 버전에서 Git 업데이트 전에 보관한 SQLite 백업만 복원한다.
export function prepareDevelopmentCatalog(root: string) {
  const file = join(root, "data", "projects.sqlite3");
  if (existsSync(file)) return file;
  mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
  const saved = join(root, ".www", "catalog-backup", "projects.sqlite3");
  if (existsSync(saved)) copyFileSync(saved, file, constants.COPYFILE_EXCL);
  return file;
}

export function openMapStore(file: string) {
  const db = new DatabaseSync(file);
  try { initializeMapStore(db); return db; }
  catch (error) { db.close(); throw error; }
}

// 호출자가 연 쓰기 트랜잭션에서 구형 카탈로그와 목록 뷰를 함께 이전한다.
export function ensureProjectRepositories(db: DatabaseSync, newCatalog = false) {
  const legacy = !db.prepare("SELECT 1 FROM pragma_table_info('projects') WHERE name='repository_url'").get();
  if (legacy) {
    db.exec("ALTER TABLE projects ADD COLUMN repository_url TEXT; DROP VIEW IF EXISTS project_list");
  }
  if (newCatalog) {
    db.exec(`INSERT INTO project_groups(group_id,display_name,sort_order) VALUES ('woo','WOO',1),('rpa','RPA',2);
      INSERT INTO projects(project_id,group_id,display_name,sort_order) VALUES ('www','woo','www',1),('boxbox','woo','BoxBox',2);`);
  }
  if (newCatalog || legacy) {
    const url = db.prepare("UPDATE projects SET repository_url=? WHERE project_id=? AND repository_url IS NULL");
    url.run("https://github.com/Woo-JongHo/www", "www");
    url.run("https://github.com/Woo-JongHo/boxbox", "boxbox");
    url.run("https://github.com/woo-world/GMBKOREA-FTA", FTA_ID);
  }
  db.exec(`CREATE VIEW IF NOT EXISTS project_list AS
    SELECT g.display_name AS project_group, p.project_id, p.display_name, p.repository_url
    FROM projects p JOIN project_groups g USING(group_id) ORDER BY g.sort_order, p.sort_order`);
}

export function initializeMapStore(db: DatabaseSync) {
  db.exec("PRAGMA busy_timeout=5000; PRAGMA foreign_keys=ON; BEGIN IMMEDIATE");
  try {
    const newCatalog = !db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='projects'").get();
    db.exec(`
      CREATE TABLE IF NOT EXISTS project_groups (
        group_id TEXT PRIMARY KEY NOT NULL, display_name TEXT NOT NULL, sort_order INTEGER NOT NULL UNIQUE
      );
      CREATE TABLE IF NOT EXISTS projects (
        project_id TEXT PRIMARY KEY NOT NULL, group_id TEXT NOT NULL REFERENCES project_groups(group_id),
        display_name TEXT NOT NULL, sort_order INTEGER NOT NULL, repository_url TEXT, UNIQUE(group_id,sort_order)
      );
      CREATE TABLE IF NOT EXISTS node_map_snapshots (
        id INTEGER PRIMARY KEY, project_id TEXT NOT NULL REFERENCES projects(project_id),
        digest TEXT NOT NULL, captured_at TEXT NOT NULL, UNIQUE(project_id,digest), UNIQUE(project_id,id)
      );
      CREATE TABLE IF NOT EXISTS node_map_current (
        project_id TEXT PRIMARY KEY, snapshot_id INTEGER NOT NULL,
        FOREIGN KEY(project_id,snapshot_id) REFERENCES node_map_snapshots(project_id,id)
      );
      CREATE TABLE IF NOT EXISTS node_map_nodes (
        snapshot_id INTEGER NOT NULL REFERENCES node_map_snapshots(id), node_key TEXT NOT NULL,
        kind TEXT NOT NULL CHECK(kind IN ('process','task','unit')), name TEXT NOT NULL, position INTEGER NOT NULL,
        PRIMARY KEY(snapshot_id,node_key)
      );
      CREATE TABLE IF NOT EXISTS node_map_edges (
        snapshot_id INTEGER NOT NULL, parent_key TEXT NOT NULL, child_key TEXT NOT NULL,
        PRIMARY KEY(snapshot_id,child_key),
        FOREIGN KEY(snapshot_id,parent_key) REFERENCES node_map_nodes(snapshot_id,node_key),
        FOREIGN KEY(snapshot_id,child_key) REFERENCES node_map_nodes(snapshot_id,node_key)
      );
      CREATE TABLE IF NOT EXISTS node_map_sources (
        snapshot_id INTEGER NOT NULL, node_key TEXT NOT NULL, path TEXT NOT NULL, symbol TEXT NOT NULL,
        first_line INTEGER NOT NULL, last_line INTEGER NOT NULL, digest TEXT NOT NULL,
        PRIMARY KEY(snapshot_id,node_key), FOREIGN KEY(snapshot_id,node_key) REFERENCES node_map_nodes(snapshot_id,node_key)
      );
      CREATE TABLE IF NOT EXISTS node_map_unit_policies (
        snapshot_id INTEGER NOT NULL, node_key TEXT NOT NULL,
        side_effect TEXT NOT NULL CHECK (side_effect IN ('none','read','write_local','write_external')),
        abort_on_fail INTEGER CHECK (abort_on_fail IN (0,1)),
        rerun_safe TEXT NOT NULL CHECK (rerun_safe IN ('true','false','unknown')),
        PRIMARY KEY(snapshot_id,node_key),
        FOREIGN KEY(snapshot_id,node_key) REFERENCES node_map_nodes(snapshot_id,node_key)
      );
      CREATE TABLE IF NOT EXISTS node_map_unit_details (
        snapshot_id INTEGER NOT NULL, node_key TEXT NOT NULL, detail TEXT NOT NULL CHECK(json_valid(detail)),
        PRIMARY KEY(snapshot_id,node_key), FOREIGN KEY(snapshot_id,node_key) REFERENCES node_map_nodes(snapshot_id,node_key)
      );
      CREATE TABLE IF NOT EXISTS node_map_unit_code (
        snapshot_id INTEGER NOT NULL, node_key TEXT NOT NULL, code TEXT NOT NULL,
        PRIMARY KEY(snapshot_id,node_key), FOREIGN KEY(snapshot_id,node_key) REFERENCES node_map_nodes(snapshot_id,node_key)
      );
      CREATE TABLE IF NOT EXISTS node_map_descriptions (
        snapshot_id INTEGER NOT NULL, node_key TEXT NOT NULL, description TEXT NOT NULL, source_line INTEGER NOT NULL,
        PRIMARY KEY(snapshot_id,node_key), FOREIGN KEY(snapshot_id,node_key) REFERENCES node_map_nodes(snapshot_id,node_key)
      );
      CREATE TABLE IF NOT EXISTS node_map_labels (
        project_id TEXT NOT NULL REFERENCES projects(project_id), node_key TEXT NOT NULL, source_name TEXT NOT NULL,
        display_name TEXT NOT NULL, source_ref TEXT NOT NULL, PRIMARY KEY(project_id,node_key)
      );
      CREATE TABLE IF NOT EXISTS node_map_runs (
        id INTEGER PRIMARY KEY, project_id TEXT NOT NULL REFERENCES projects(project_id),
        checked_at TEXT NOT NULL, digest TEXT, error TEXT
      );
      CREATE TABLE IF NOT EXISTS node_map_snapshot_versions (
        snapshot_id INTEGER PRIMARY KEY REFERENCES node_map_snapshots(id), version INTEGER NOT NULL
      );
      CREATE TRIGGER IF NOT EXISTS node_map_keep_newer_format BEFORE INSERT ON node_map_current
      WHEN coalesce((SELECT version FROM node_map_snapshot_versions WHERE snapshot_id=NEW.snapshot_id),0) <
           coalesce((SELECT version FROM node_map_current c JOIN node_map_snapshot_versions v USING(snapshot_id)
                     WHERE c.project_id=NEW.project_id),0)
      BEGIN SELECT RAISE(IGNORE); END;
      -- 실행 중인 구버전 Electron이 기존 포인터를 주기적으로 다시 쓰더라도 상세 지도를 유지한다.
      CREATE TRIGGER IF NOT EXISTS node_map_keep_detailed_current BEFORE INSERT ON node_map_current
      WHEN EXISTS (SELECT 1 FROM node_map_current c JOIN node_map_unit_details d ON d.snapshot_id=c.snapshot_id
                   WHERE c.project_id=NEW.project_id)
       AND NOT EXISTS (SELECT 1 FROM node_map_unit_details WHERE snapshot_id=NEW.snapshot_id)
      BEGIN SELECT RAISE(IGNORE); END;
      CREATE TRIGGER IF NOT EXISTS node_map_ignore_superseded_success BEFORE INSERT ON node_map_runs
      WHEN NEW.error IS NULL AND EXISTS (
        SELECT 1 FROM node_map_current c JOIN node_map_snapshots s ON s.id=c.snapshot_id
        WHERE c.project_id=NEW.project_id AND s.digest<>NEW.digest)
      BEGIN SELECT RAISE(IGNORE); END;
      CREATE INDEX IF NOT EXISTS node_map_project_runs ON node_map_runs(project_id,id);
      CREATE VIEW IF NOT EXISTS current_node_map AS
        SELECT c.project_id,n.node_key,n.kind,n.name,n.position,e.parent_key,s.path,s.symbol,s.first_line,s.last_line
        FROM node_map_current c JOIN node_map_nodes n ON n.snapshot_id=c.snapshot_id
        LEFT JOIN node_map_edges e ON e.snapshot_id=n.snapshot_id AND e.child_key=n.node_key
        LEFT JOIN node_map_sources s ON s.snapshot_id=n.snapshot_id AND s.node_key=n.node_key;
      CREATE VIEW IF NOT EXISTS current_node_map_units AS
        SELECT m.project_id,m.parent_key AS task_key,m.node_key,COALESCE(l.display_name,m.name) AS display_name,
          m.position,m.path,m.symbol,m.first_line,m.last_line,p.side_effect,p.abort_on_fail,p.rerun_safe
        FROM current_node_map m JOIN node_map_current c ON c.project_id=m.project_id
        LEFT JOIN node_map_unit_policies p ON p.snapshot_id=c.snapshot_id AND p.node_key=m.node_key
        LEFT JOIN node_map_labels l ON l.project_id=m.project_id AND l.node_key=m.node_key AND l.source_name=m.name
        WHERE m.kind='unit';`);
    ensureProjectRepositories(db, newCatalog);
    db.exec("COMMIT");
  } catch (error) { db.exec("ROLLBACK"); throw error; }
}

export type CapturedNode = MapNode & { digest: string | null; policy?: RpaStandardUnit };

export function latestFtaRun(db: DatabaseSync) {
  return Number(db.prepare("SELECT max(id) AS id FROM node_map_runs WHERE project_id=?").get(FTA_ID)?.id ?? 0);
}

export function publishMap(db: DatabaseSync, digest: string, nodes: CapturedNode[], expectedRun?: number) {
  const now = new Date().toISOString();
  db.exec("BEGIN IMMEDIATE");
  try {
    // 검사 도중 다른 프로세스가 기록한 결과를 늦게 끝난 검사로 덮지 않는다.
    if (expectedRun !== undefined && latestFtaRun(db) !== expectedRun) {
      db.exec("ROLLBACK");
      return;
    }
    const version = db.prepare("INSERT OR IGNORE INTO node_map_snapshots(project_id,digest,captured_at) VALUES(?,?,?)").run(FTA_ID,digest,now);
    const snapshot = db.prepare("SELECT id FROM node_map_snapshots WHERE project_id=? AND digest=?").get(FTA_ID,digest)!.id;
    if (version.changes) {
      const node = db.prepare("INSERT INTO node_map_nodes VALUES(?,?,?,?,?)");
      const edge = db.prepare("INSERT INTO node_map_edges VALUES(?,?,?)");
      const source = db.prepare("INSERT INTO node_map_sources VALUES(?,?,?,?,?,?,?)");
      nodes.forEach((item, position) => {
        node.run(snapshot,item.id,item.kind,item.name,position);
        if (item.parent) edge.run(snapshot,item.parent,item.id);
        if (item.path && item.symbol && item.line && item.endLine && item.digest)
          source.run(snapshot,item.id,item.path,item.symbol,item.line,item.endLine,item.digest);
      });
    }
    const policy = db.prepare("INSERT INTO node_map_unit_policies VALUES(?,?,?,?,?) ON CONFLICT(snapshot_id,node_key) DO NOTHING");
    const code = db.prepare("INSERT OR IGNORE INTO node_map_unit_code VALUES(?,?,?)");
    const describe=db.prepare("INSERT OR IGNORE INTO node_map_descriptions VALUES(?,?,?,?)");
    const details=db.prepare("INSERT OR IGNORE INTO node_map_unit_details VALUES(?,?,?)");
    for (const item of nodes) {
      if (item.detail) details.run(snapshot,item.id,JSON.stringify(item.detail));
      if (item.description && item.descriptionLine) describe.run(snapshot,item.id,item.description,item.descriptionLine);
      if (item.code) code.run(snapshot,item.id,item.code);
      if (item.policy) {
        const { effect, abort, rerun } = item.policy;
        policy.run(snapshot,item.id,effect,abort === null ? null : Number(abort),String(rerun));
      }
    }
    if(nodes.some(item=>item.detail?.contract)){
      db.prepare("INSERT OR IGNORE INTO node_map_snapshot_versions VALUES(?,4)").run(snapshot);
    }
    db.prepare("INSERT OR REPLACE INTO node_map_current VALUES(?,?)").run(FTA_ID,snapshot);
    db.prepare("INSERT INTO node_map_runs(project_id,checked_at,digest) VALUES(?,?,?)").run(FTA_ID,now,digest);
    db.exec("COMMIT");
  } catch (error) { db.exec("ROLLBACK"); throw error; }
}

export function readStoredMap(db: DatabaseSync): FtaNodeMap {
  const snapshot = db.prepare("SELECT s.digest,s.captured_at FROM node_map_current c JOIN node_map_snapshots s ON s.id=c.snapshot_id WHERE c.project_id=?").get(FTA_ID);
  const run = db.prepare("SELECT error FROM node_map_runs WHERE project_id=? ORDER BY id DESC LIMIT 1").get(FTA_ID);
  // 읽기 전용으로 여는 이전 버전의 배포 DB도 조회할 수 있다.
  const hasDetails=!!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='node_map_unit_details'").get();
  const nodes = db.prepare(`SELECT m.*, ${hasDetails ? "detail.detail" : "NULL"} AS details, u.side_effect,u.abort_on_fail,u.rerun_safe,b.code,d.description,d.source_line, COALESCE(l.display_name,m.name) AS display_name FROM current_node_map m
    JOIN node_map_current c ON c.project_id=m.project_id
    ${hasDetails ? "LEFT JOIN node_map_unit_details detail ON detail.snapshot_id=c.snapshot_id AND detail.node_key=m.node_key" : ""}
    LEFT JOIN node_map_unit_policies u ON u.snapshot_id=c.snapshot_id AND u.node_key=m.node_key
    LEFT JOIN node_map_descriptions d ON d.snapshot_id=c.snapshot_id AND d.node_key=m.node_key
    LEFT JOIN node_map_unit_code b ON b.snapshot_id=c.snapshot_id AND b.node_key=m.node_key
    LEFT JOIN node_map_labels l ON m.project_id=l.project_id AND m.node_key=l.node_key AND m.name=l.source_name
    WHERE m.project_id=? ORDER BY m.position`).all(FTA_ID).map((row): MapNode => {
    if (row.kind !== "process" && row.kind !== "task" && row.kind !== "unit") throw Error("저장된 Node Map 노드 형식 오류");
    const effect = row.side_effect;
    const policy = effect === "read" || effect === "none" || effect === "write_external" || effect === "write_local"
      ? { id:String(row.node_key),effect,abort:row.abort_on_fail === null ? null : row.abort_on_fail === 1,
          rerun:row.rerun_safe === "unknown" ? "unknown" as const : row.rerun_safe === "true" } satisfies RpaStandardUnit : undefined;
    return { id: String(row.node_key), kind: row.kind, policy, detail:typeof row.details==="string" ? JSON.parse(row.details) : undefined, description:typeof row.description === "string" ? row.description : undefined,
      descriptionLine:typeof row.source_line === "number" ? row.source_line : undefined, code:typeof row.code === "string" ? row.code : undefined, name: String(row.display_name), parent: row.parent_key === null ? null : String(row.parent_key),
      path: row.path === null ? null : String(row.path), symbol: row.symbol === null ? null : String(row.symbol),
      line: row.first_line === null ? null : Number(row.first_line), endLine: row.last_line === null ? null : Number(row.last_line) };
  });
  return { nodes, capturedAt: snapshot ? String(snapshot.captured_at) : null, fingerprint: snapshot ? String(snapshot.digest) : null,
    error: run?.error ? String(run.error) : null };
}
