/** @verifies RESP-NATIVE-LIFECYCLE */
import { expect, test } from "bun:test";
import { DatabaseSync } from "node:sqlite";
import { initializeMapStore } from "../src/node-map-store";

test("신규 목록에 두 GitHub 저장소를 연결하고 재초기화 시 지정 주소와 NULL을 보존한다", () => {
  const db = new DatabaseSync(":memory:");
  try {
    initializeMapStore(db);
    const links = db.prepare("SELECT project_id, repository_url FROM project_list ORDER BY project_id");
    expect(links.all()).toEqual([
      { project_id: "fta-origin", repository_url: "https://github.com/woo-world/GMBKOREA-FTA" },
      { project_id: "www", repository_url: "https://github.com/Woo-JongHo/www" },
    ]);
    db.exec("UPDATE projects SET repository_url=NULL WHERE project_id='www'");
    db.exec("UPDATE projects SET repository_url='https://github.com/example/fork' WHERE project_id='fta-origin'");
    initializeMapStore(db);
    expect(links.all()).toEqual([
      { project_id: "fta-origin", repository_url: "https://github.com/example/fork" },
      { project_id: "www", repository_url: null },
    ]);
  } finally { db.close(); }
});

test("구형 프로젝트 카탈로그를 이전해도 로컬 프로젝트와 기존 지도 버전이 유지된다", () => {
  const db = new DatabaseSync(":memory:");
  try {
    initializeMapStore(db);
    db.exec(`DROP VIEW project_list;
      ALTER TABLE projects DROP COLUMN repository_url;
      CREATE VIEW project_list AS SELECT project_id, display_name FROM projects;
      INSERT INTO projects VALUES ('local','woo','로컬 전용',2);
      UPDATE projects SET display_name='내 표시 이름' WHERE project_id='www';
      INSERT INTO node_map_snapshots(id,project_id,digest,captured_at) VALUES (7,'www','기존 지도','2026-01-01');
      INSERT INTO node_map_current VALUES ('www',7);`);
    initializeMapStore(db);
    expect(db.prepare("SELECT display_name, repository_url FROM project_list WHERE project_id='www'").get())
      .toEqual({ display_name: "내 표시 이름", repository_url: "https://github.com/Woo-JongHo/www" });
    expect(db.prepare("SELECT repository_url FROM projects WHERE project_id='fta-origin'").get()?.repository_url)
      .toBe("https://github.com/woo-world/GMBKOREA-FTA");
    expect(db.prepare("SELECT repository_url FROM project_list WHERE project_id='local'").get()).toEqual({ repository_url: null });
    expect(db.prepare("SELECT snapshot_id FROM node_map_current WHERE project_id='www'").get()?.snapshot_id).toBe(7);
    expect(db.prepare("PRAGMA foreign_key_check").all()).toEqual([]);
  } finally { db.close(); }
});

test("기존 카탈로그에서 제거된 프로젝트와 그룹은 이전·재시작 후에도 목록에 없다", () => {
  const db = new DatabaseSync(":memory:");
  try {
    initializeMapStore(db);
    db.exec(`DROP VIEW project_list;
      ALTER TABLE projects DROP COLUMN repository_url;
      DELETE FROM projects WHERE project_id='fta-origin';
      INSERT INTO projects VALUES ('private','rpa','로컬 작업',1);
      DELETE FROM projects WHERE project_id='www';
      DELETE FROM project_groups WHERE group_id='woo';
      INSERT INTO project_groups VALUES ('other','다른 그룹',1);`);
    initializeMapStore(db);
    initializeMapStore(db);
    expect(db.prepare("SELECT group_id,sort_order FROM project_groups ORDER BY sort_order").all()).toEqual([
      { group_id: "other", sort_order: 1 }, { group_id: "rpa", sort_order: 2 },
    ]);
    expect(db.prepare("SELECT project_id,sort_order,repository_url FROM projects WHERE group_id='rpa' ORDER BY sort_order").all()).toEqual([
      { project_id: "private", sort_order: 1, repository_url: null },
    ]);
  } finally { db.close(); }
});
