/** @verifies RESP-NATIVE-LIFECYCLE */
import { removeSqliteFixture } from "./fixtures/remove-sqlite-fixture";
import { expect, test } from "bun:test";
import { DatabaseSync } from "node:sqlite";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import snapshot from "../src/architecture.generated.json";
import { initializeMapStore, publishMap, readStoredMap } from "../src/node-map/main/node-map-store";
import { checkWwwMap, publishWwwMap, readWwwMap } from "../src/node-map/main/www-map-store";

test("WWW 지도 전체를 관계·근거·상태 모델로 보존해 읽기 전용 파일에서 복원한다", async () => {
  const directory = mkdtempSync(path.join(tmpdir(), "www-map-"));
  const file = path.join(directory,"portable.sqlite");
  try {
    const db = new DatabaseSync(file);
    try {
      initializeMapStore(db);
      publishWwwMap(db,snapshot);
      const published = readFileSync(file);
      publishWwwMap(db,snapshot);
      expect(readFileSync(file).equals(published)).toBe(true);
      expect(db.prepare("SELECT COUNT(*) AS n FROM node_map_snapshots WHERE project_id='www'").get()?.n).toBe(1);
      expect(db.prepare("PRAGMA foreign_key_check").all()).toEqual([]);
      const edge = snapshot.edges.find(e => e.mode === "type")!;
      expect(db.prepare(`SELECT from_key,to_key,import_mode,relative_path,source_text FROM www_map_edges
        JOIN www_map_evidence USING(snapshot_id,edge_key) WHERE www_map_edges.edge_key=?`).get(edge.id)).toMatchObject({from_key:edge.from,to_key:edge.to,import_mode:"type",relative_path:edge.from,source_text:edge.statement});
    } finally { db.close(); }
    const portable = new DatabaseSync(file,{readOnly:true});
    try { expect(readWwwMap(portable)).toEqual(snapshot); }
    finally { portable.close(); }
  } finally { await removeSqliteFixture(directory); }
});

test("누락된 참조와 digest 충돌은 롤백하고 선택한 WWW 버전과 FTA 지도를 유지한다", () => {
  const db = new DatabaseSync(":memory:");
  try {
    initializeMapStore(db);
    db.exec("INSERT INTO projects(project_id,group_id,display_name,sort_order) VALUES ('fta-origin','rpa','FTA원산지',1)");
    expect(() => readWwwMap(db)).toThrow();
    publishMap(db,"fta-sample",[{id:"p1",name:"FTA",kind:"process",parent:null,path:null,symbol:null,line:null,endLine:null,digest:null}]);
    publishWwwMap(db,snapshot);
    const broken = structuredClone(snapshot);
    broken.digest = "invalid";
    broken.edges[0].to = "missing.ts";
    expect(() => publishWwwMap(db,broken)).toThrow();
    expect(db.prepare("SELECT id FROM node_map_snapshots WHERE digest='invalid'").get()).toBeUndefined();
    expect(() => publishWwwMap(db,{...snapshot,scope:"서로 다른 입력"})).toThrow();
    expect(readWwwMap(db)).toEqual(snapshot);
    const next = {...snapshot,digest:"next",scope:"다음 버전"};
    publishWwwMap(db,next);
    expect(readWwwMap(db)).toEqual(next);
    publishWwwMap(db,snapshot);
    expect(readWwwMap(db)).toEqual(snapshot);
    expect(readStoredMap(db).fingerprint).toBe("fta-sample");
  } finally { db.close(); }
});

test("배포와 재발행은 복원에 쓰이지 않는 추가 근거·간선과 지난 버전의 고아 참조를 거부한다", () => {
  const db = new DatabaseSync(":memory:");
  try {
    initializeMapStore(db);
    publishWwwMap(db,snapshot);
    const archived = Number(db.prepare("SELECT snapshot_id FROM node_map_current WHERE project_id='www'").get()?.snapshot_id);
    const next = {...snapshot,digest:"second"};
    publishWwwMap(db,next);
    const current = Number(db.prepare("SELECT snapshot_id FROM node_map_current WHERE project_id='www'").get()?.snapshot_id);
    const extraEvidence = db.prepare(`INSERT INTO www_map_evidence
      (snapshot_id,evidence_key,kind,node_key,relative_path,first_line,sort_order) VALUES(?,'extra','unexpected',?,'x.ts',1,0)`);
    extraEvidence.run(current,snapshot.nodes[0].id);
    expect(db.prepare("PRAGMA foreign_key_check").all()).toEqual([]);
    expect(() => checkWwwMap(db,next)).toThrow(/예상하지 않은 행/);
    expect(() => publishWwwMap(db,next)).toThrow(/예상하지 않은 행/);
    db.prepare("DELETE FROM www_map_evidence WHERE evidence_key='extra'").run();

    db.prepare(`INSERT INTO www_map_edges(snapshot_id,edge_key,from_key,to_key,kind,sort_order)
      VALUES(?,'surplus',?,?,'verifies',0)`).run(current,snapshot.nodes[0].id,snapshot.nodes[1].id);
    expect(() => checkWwwMap(db,next)).toThrow(/예상하지 않은 행/);
    db.prepare("DELETE FROM www_map_edges WHERE edge_key='surplus'").run();

    db.exec("PRAGMA foreign_keys=OFF");
    extraEvidence.run(archived,"missing");
    expect(() => checkWwwMap(db,next)).toThrow(/참조 오류/);
    expect(() => publishWwwMap(db,snapshot)).toThrow(/참조 오류/);
    expect(readWwwMap(db).digest).toBe(next.digest);
    db.prepare("DELETE FROM www_map_evidence WHERE evidence_key='extra'").run();
    checkWwwMap(db,next);
  } finally { db.close(); }
});
