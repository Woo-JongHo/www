import { expect, test } from "bun:test";
import { execFileSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { evaluate, inspect, feature, fixedSample } from "../scripts/architecture-health.ts";
import { scoreHealth, testRuns } from "../scripts/health-score.ts";
import { symbolGraph } from "../scripts/symbol-impact.ts";
import { completeSample, history, installHook, publishHealth, sampleCommits, sampleFiles } from "../scripts/health-history.ts";

test("기준 커밋에 모든 작업의 도달 표본이 있어야 이후 점수를 재사용한다", () => {
  const sampled = { cochange: { original: 0, retained: 0 } };
  expect(completeSample([])).toBe(false);
  expect(completeSample([sampled, { cochange: undefined }])).toBe(false);
  expect(completeSample([sampled, sampled])).toBe(true);
});

function score(sources: Record<string,string>) {
  return evaluate(new Map(Object.entries(sources).map(([file,code]) => [file,inspect(file,code)])));
}

test("배점과 열 가지 위험을 고정하고 순환·비공개 의존·테스트 부재를 분리한다", () => {
  const left = "src/left/a.ts";
  const right = "src/right/b.ts";
  const files = { [left]: 'import { b } from "../right/b";', [right]: "export const b = 1;" };
  const before = score(files);
  expect(before.metrics.map(m => m.max)).toEqual([12,15,15,10,8,10,10,8,7,5]);
  const after = score({ ...files, [right]: '/** @moduleApi */\nexport * from "../left/a";', "test/b.test.ts": 'import "../src/right/b.ts";' });
  expect(after.metrics[5].files).toEqual([right+" · 1"]);
  expect(after.metrics[7].score).toBeGreaterThan(before.metrics[7].score);
  expect(after.metrics[8].score).toBeLessThan(before.metrics[8].score);
  expect(after.metrics[8].files).toHaveLength(2);
  expect(after.total).toBeCloseTo(after.metrics.reduce((sum,m) => sum+m.score,0),2);
});

test("중복과 상태 집중은 독립적으로 감점하고 동일 입력은 같은 값을 낸다", () => {
  const block = "{ const x = 1; const y = 2; return '"+ "a".repeat(120) +"'; }";
  const single = { "src/a.ts": "function a() "+block };
  const more = { ...single, "src/b.ts": "function b() "+block+"\n"+"useState(0);".repeat(9) };
  const result = score(more);
  expect(result).toEqual(score(more));
  expect(result.metrics[4].score).toBeLessThan(score(single).metrics[4].score);
  expect(result.metrics[6].files).toEqual(["src/b.ts · 1"]);
});

test("실제 Git 훅이 커밋만 읽고 병합은 첫 부모와 비교하며 기존 훅은 보존한다", () => {
  const root = mkdtempSync(join(tmpdir(),"www-health-"));
  const git = (...args: string[]) => execFileSync("git", ["-c","user.email=fixture@example.invalid","-c","user.name=Fixture","-c","commit.gpgSign=false",...args], { cwd: root, encoding: "utf8", stdio: "pipe" }).trim();
  const put = (file: string, text: string) => writeFileSync(join(root,file),text);
  try {
    git("init","-b","main");
    mkdirSync(join(root,"src"));
    mkdirSync(join(root,"scripts"));
    for (const file of ["package.json","health-history.ts","architecture-health.ts","symbol-impact.ts","health-score.ts"]) {
      copyFileSync(resolve("scripts",file),join(root,"scripts",file));
    }
    symlinkSync(resolve("node_modules"),join(root,"node_modules"),"junction");
    put("src/a.ts","export const base = 1;");
    git("add","src/a.ts");
    git("commit","-m","기준");
    git("switch","-c","topic");
    put("src/b.ts",'import "./a";');
    git("add","src/b.ts");
    git("commit","-m","추가");
    git("switch","main");
    put("src/c.ts","export const keep = 1;");
    git("add","src/c.ts");
    put("src/c.ts","useState(1);".repeat(20));
    const hook = installHook(root);
    git("commit","-m","현재");
    const saved = JSON.parse(readFileSync(join(root,".www/health-history.json"),"utf8"));
    expect(saved.entries[0].id).toBe(git("rev-parse","HEAD"));
    expect(saved.entries[0].metrics.map((m: { max: number }) => m.max)).toEqual([25,20,15,15,15,10]);
    expect(saved.entries[0].metrics[2].score).toBe(15);
    put(".gitignore","src/ignored.ts\n");
    put("src/ignored.ts","useState(2);".repeat(20));
    const local = history(root);
    expect(local.entries[0].id).toBe("working");
    expect(local.entries[0].changed).toEqual(["src/c.ts"]);
    expect(local.entries[0].total).toBeLessThan(saved.entries[0].total);
    git("merge","--no-ff","topic","-m","병합");
    const commits = history(root,false).entries;
    const output = join(root,".www/health-history.json");
    const cache = join(root,".git/www-health-cache.json");
    expect(JSON.stringify(publishHealth(root,output,false).entries)).toBe(JSON.stringify(commits));
    const intact = readFileSync(cache,"utf8");
    expect(intact).toContain(commits[0].id);
    writeFileSync(cache,intact.replace(commits[0].id,"invalid"));
    expect(JSON.stringify(publishHealth(root,output,false).entries)).toBe(JSON.stringify(commits));
    expect(readFileSync(cache,"utf8")).toBe(intact);
    expect(commits.length).toBe(4);
    expect(commits[0].parent).toBe(saved.entries[0].id);
    expect(commits[0].changed).toEqual(["src/b.ts"]);
    expect(commits.find(row => row.subject === "추가")?.changed).toEqual(["src/b.ts"]);
    put("src/c.ts","export const keep = 1;");
    mkdirSync(join(root,"docs/work/Test/001"), { recursive: true });
    const ledger = "docs/work/Test/001/work.json";
    const attempt = { executor: "process", requestedCommand: "bun", args: ["test"], completedAt: "2026-12-29T10:00:00Z", exitCode: 1, id: "failure" };
    put(ledger, JSON.stringify({ workflow: { verifications: [attempt] } }));
    const pending = history(root).entries[0];
    expect(publishHealth(root,output).entries[0].metrics).toEqual(pending.metrics);
    expect(pending.changed).toEqual([]);
    expect(pending.metrics[3].measure).toContain("실패 1회");
    expect(history(root,false).entries[0].metrics[3].measure).toContain("기록 없음");
    git("add",ledger);
    git("commit","-m","실패 원장");
    const savedRuns = history(root,false).entries;
    expect(savedRuns[0].metrics[3].score).toBeLessThan(savedRuns[1].metrics[3].score);
    expect(savedRuns[0].metrics[0]).toEqual(savedRuns[1].metrics[0]);
    expect(savedRuns[1].metrics[3].measure).toContain("기록 없음");
    git("mv","src/b.ts","src/moved file.ts");
    git("commit","-m","경로만 변경");
    const renamed = history(root,false).entries[0];
    const incremental = publishHealth(root,output,false);
    expect(JSON.stringify(incremental)).toBe(JSON.stringify(publishHealth(root,output,false,true)));
    expect(incremental.entries[0].id).toBe(git("rev-parse","HEAD"));
    expect(renamed.changed.slice().sort()).toEqual(["src/b.ts","src/moved file.ts"]);
    expect(renamed.metrics[0].measure).toContain("이동 1쌍을 합치면 평균 1파일");
    expect(renamed.metrics[0].measure).toContain("이동 없는 2건 평균 1파일");
    expect(renamed.cost.edges).toBe(commits[0].cost.edges);
    writeFileSync(hook,"# existing");
    expect(() => installHook(root)).toThrow("보존");
    expect(readFileSync(hook,"utf8")).toBe("# existing");
  } finally {
    rmSync(root,{ recursive: true, force: true });
  }
}, 20000);

test("중첩된 기능도 구분하며 경로 이동과 실제 참조 제거를 구별한다", () => {
  const menu = "src/workspace/sidebar/menu.ts";
  const view = "src/workspace/verification/panel.ts";
  const model = "src/chat/model/msg.ts";
  const files = {
    [menu]: 'import "../verification/panel"; import type { Msg } from "../../chat/model/msg";',
    [view]: "export const panel = true;",
    [model]: "export interface Msg {}",
  };
  const before = score(files);
  expect(before.cost).toMatchObject({ edges: 2, runtime: 1, cross: 2, crossRuntime: 1 });
  const after = score({
    "src/features/sidebar/menu.ts": files[menu],
    "src/features/verification/panel.ts": files[view],
    [model]: files[model],
  });
  expect(after.cost).toEqual(before.cost);
  expect(after.metrics[5].score).toBe(before.metrics[5].score);
  expect(score({ ...files, [menu]: 'type Msg = import("../../chat/model/msg").Msg;' }).cost)
    .toMatchObject({ edges: 1, runtime: 0, cross: 1, crossRuntime: 0 });
  expect(before.cost.tasks).toHaveLength(8);
  expect(before.cost.tasks.every(task => task.missing.length > 0)).toBe(true);
});

test("세션 탭의 위치가 바뀌어도 공통 외부 파일은 한 번만 센다", () => {
  for (const folder of ["workspace/switcher", "projects"]) {
    const root = "src/" + folder;
    const prefix = folder === "projects" ? "../" : "../../";
    const shared = 'import "' + prefix + 'contracts/info";';
    const report = score({
      [root + "/session-tabs.tsx"]: shared,
      [root + "/use-sessions.ts"]: 'import "./session-tabs";' + shared,
      "src/contracts/info.ts": "export const info = 1;",
    });
    expect(report.cost.tasks[2]).toMatchObject({ files: 2, areas: 1, neighbors: 1, missing: [] });
  }
});

test("실행 의존은 순환과 중복을 제외하고 모든 진입점의 최단 거리로 센다", () => {
  const report = score({
    "src/projects/session-tabs.tsx": 'import "./a"; import type { T } from "./types";',
    "src/projects/use-sessions.ts": 'import "./b"; import "./session-tabs";',
    "src/projects/a.ts": 'import "./b"; import "./c";',
    "src/projects/b.ts": 'import "./c";',
    "src/projects/c.ts": 'import "./a"; import "./use-sessions";',
    "src/projects/types.ts": "export type T = number;",
  });
  expect(report.cost.tasks[2]).toMatchObject({ neighbors: 3, direct: 2, indirect: 1, missing: [] });
});

test("작업판 참조를 세션 호스트로 옮겨도 호스트 포함 집계에 남는다", () => {
  const session = "src/session/main/native-session.ts";
  const host    = "src/host/main/session-host.ts";
  const files = {
    [session]: 'import "./panel";',
    "src/session/main/workspace-metadata.ts": "export {};",
    "src/session/main/panel.ts": 'import "./binding";',
    "src/session/main/binding.ts": 'import "./native-session";',
  };
  const before = score({ ...files, [host]: 'import "../../session/main/native-session";' });
  const after = score({
    ...files,
    [session]: 'import type { Panel } from "./panel";',
    [host]: 'import "../../session/main/native-session"; import "../../session/main/panel";',
  });
  expect(before.cost.tasks[1]).toMatchObject({ files: 2, direct: 1, indirect: 1, withHost: { direct: 1, indirect: 1 } });
  expect(after.cost.tasks[1]).toMatchObject({ files: 2, direct: 0, indirect: 0, withHost: { direct: 1, indirect: 1 } });
  expect(after.cost.tasks.filter(task => task.withHost !== undefined)).toHaveLength(1);
  expect(score(files).cost.tasks[1].withHost).toBeNull();
  expect(score({ [host]: "export {};" }).cost.tasks[1].withHost).toBeNull();
});

test("이전 소유 폴더와 현재 역할을 구분하고 같은 기능의 의존 수를 보존한다", () => {
  for (const [oldPath, newPath] of [
    ["workspace/switcher/session-tabs.tsx", "projects/session-tabs.tsx"],
    ["workspace/chat-stage.tsx", "chat/chat-stage.tsx"],
    ["workspace/line-icon.tsx", "sidebar/line-icon.tsx"],
    ["workspace/use-history-page.tsx", "workspace/selection/use-history-page.tsx"],
    ["workspace/monitoring/monitoring-view.tsx", "monitor/monitoring-view.tsx"],
    ["renderer.tsx", "app/renderer.tsx"],
  ]) expect(feature("src/" + oldPath)).toBe(feature("src/" + newPath));
});

test("실제 제품의 대표 작업 8개와 Code Map 의존 그래프를 대조한다", () => {
  const graph: { nodes: { id: string }[]; edges: { from: string; to: string; mode: string }[] } =
    JSON.parse(readFileSync("src/architecture.generated.json", "utf8"));
  const files = graph.nodes.filter(node => node.id.startsWith("src/")).map(node => node.id);
  const report = score(Object.fromEntries(files.map(file => [file, readFileSync(file, "utf8")])));
  const edges = graph.edges.filter(edge => files.includes(edge.from) && files.includes(edge.to));
  const pairs = (items: typeof edges) => new Set(items.map(edge => edge.from + ">" + edge.to)).size;
  expect(report.cost.edges).toBe(pairs(edges));
  expect(report.cost.runtime).toBe(pairs(edges.filter(edge => edge.mode !== "type")));
  const runtime = edges.filter(edge => edge.mode !== "type");
  function reachable(entry: string) {
    expect(files).toContain(entry);
    const paths = new Set([entry]);
    for (const file of paths) {
      for (const edge of runtime) if (edge.from === file) paths.add(edge.to);
    }
    return paths;
  }
  for (const entry of ["src/app/renderer.tsx", "src/app/main.ts", "src/session/main/native-session.ts"]) {
    expect(reachable(entry).has("src/shared.ts")).toBe(false);
  }
  for (const entry of ["src/chat/transcript/transcript.tsx", "src/workspace/selection/conversation-stream.ts", "src/verification/verification-panel.tsx"]) {
    const paths = reachable(entry);
    expect(paths.has("src/chat/model/projection/blocks.ts")).toBe(true);
    expect(paths.has("src/chat/model/projection/execution.ts")).toBe(false);
  }
  expect(reachable("src/activity/model/native-activity.ts").has("src/activity/model/resources/ledger.ts")).toBe(false);
  expect(reachable("src/workspace/use-workspace-tab.ts").has("src/monitor/monitoring-view.tsx")).toBe(false);
  expect(report.cost.tasks).toHaveLength(8);
  const anchors = ["src/session/main/native-session.ts", "src/session/main/workspace-metadata.ts", "src/host/main/session-host.ts"];
  const reached = new Set(anchors.flatMap(file => [...reachable(file)]));
  expect(reached.has("src/activity/model/sidebar/catalog.ts")).toBe(true);
  for (const file of ["activity-sidebar.ts", "sidebar/lifecycle.ts", "sidebar/snapshot.ts"]) {
    expect(reached.has("src/activity/model/" + file)).toBe(false);
  }
  expect(reachable("src/activity/model/overview/subagents.ts").has("src/activity/model/native-activity.ts")).toBe(false);
  const direct = new Set(runtime.filter(edge => anchors.includes(edge.from) && !anchors.includes(edge.to)).map(edge => edge.to));
  expect(report.cost.tasks[1].withHost).toEqual({ direct: direct.size, indirect: reached.size - anchors.length - direct.size });
  for (const task of report.cost.tasks) {
    expect(task.missing).toEqual([]);
    expect(task.files).toBeGreaterThan(0);
  }
}, 20_000);

test("v3는 명령 실패와 재시도, 실행 오류, 중복 원장, 최근 200회 경계를 구분한다", () => {
  const snapshot = score({ "src/a.ts": "export const a = 1;" });
  const success = { id: "ok", command: "/bin/node", args: ["--test"], executor: "process", completedAt: "2026-12-29T01:00:00Z", exitCode: 0, result: "failed" };
  const failed = { ...success, id: "fail", exitCode: 1, completedAt: "2026-12-28T01:00:00Z" };
  const runs = testRuns("work.json", JSON.stringify({ workflow: { verifications: [
    failed, success, success, { ...failed, error: "spawn" }, { ...failed, signal: "SIGTERM" },
    { ...failed, executor: "fixture" }, { ...failed, command: "npm", args: ["run","check"] },
  ] } }));
  expect(runs).toHaveLength(3);
  const result = scoreHealth(snapshot, [], runs);
  expect(result.metrics[3].measure).toBe("2회 중 실패 1회");
  expect(result.metrics[3].score).toBe(9);
  expect(result.metrics[4].score).toBeGreaterThan(scoreHealth(snapshot, [], []).metrics[4].score);
  const newer = Array.from({length: 200}, (_,i) => ({ ...runs[1], id: String(i) }));
  expect(scoreHealth(snapshot, [], [...runs, ...newer]).metrics[3].measure).toBe("200회 중 실패 0회");
});

test("v3는 기능을 가로지르는 변경과 한 파일에 집중된 변경을 구분한다", () => {
  const snapshot = score({ "src/a.ts": "export const a = 1;" });
  const a = { id: "a", files: ["src/chat/a.ts"] };
  const b = { id: "b", files: ["src/sidebar/b.ts"] };
  const spread = { id: "c", files: [...a.files, ...b.files] };
  const base = scoreHealth(snapshot, [a,b], []);
  const moved = scoreHealth(snapshot, [{ ...spread, moves: 1 }], []);
  expect(moved.metrics[0].measure).toContain("이동 없는 0건 평균 표본 없음");
  expect(moved.total).toBe(scoreHealth(snapshot, [spread], []).total);
  expect(scoreHealth(snapshot, [a,spread], []).metrics[0].score).toBeLessThan(base.metrics[0].score);
  expect(scoreHealth(snapshot, [a,a], []).metrics[5].score).toBeLessThan(base.metrics[5].score);
  const recent = Array.from({length: 30}, () => a);
  expect(scoreHealth(snapshot, [spread,...recent], [])).toEqual(scoreHealth(snapshot, recent, []));
  expect(base.total).toBeCloseTo(base.metrics.reduce((sum,m) => sum + m.score, 0), 2);
});

test("심볼 영향은 별칭과 간접 소비자를 따라가며 지역 가림과 타입을 제외한다", () => {
  const files = new Map([
    ["src/a.ts", "export const limit = 8; export const other = 1;"],
    ["src/barrel.ts", 'export * from "./loop"; export {limit as max, other} from "./a";'],
    ["src/loop.ts", 'export * from "./barrel";'],
    ["src/b.ts", 'import {max as n, other} from "./loop"; export function ok(){return n+n} function local(n:number){return n} type T = typeof other;'],
    ["src/c.tsx", 'import {ok} from "./b"; export function View(){return <b>{ok()}</b>}'],
  ].map(([path, text]) => [path, inspect(path, text)]));
  const graph = symbolGraph(files);
  expect(graph.impact(new Set(["src/a.ts#limit"]))).toEqual(["src/b.ts#ok", "src/c.tsx#View"]);
  expect(graph.cost(new Set(["src/b.ts"]))).toEqual({ symbols: 1, references: 1 });
  expect(graph.impact(new Set(["src/a.ts#other"]))).toEqual([]);
});

test("Git 표본은 이름 변경을 연결하고 한 커밋의 중복과 큰 변경을 제외한다", () => {
  const first  = "a".repeat(40);
  const second = "b".repeat(40);
  const log = [second, "\nR100", "src/a.ts", "src/b.ts", first, "\nM", "src/a.ts", "M", "src/x.css",
    first, ...Array.from({ length: 11 }, (_, i) => ["M", "src/" + i + ".ts"]).flat(), ""].join("\0");
  expect(sampleFiles(log)).toEqual([["src/b.ts"], ["src/b.ts"]]);
});

test("호스트로 옮긴 동시 변경과 새로 생긴 참조를 기준 관계의 소멸과 구별한다", () => {
  const entry = "src/session/main/native-session.ts";
  const host  = "src/host/main/session-host.ts";
  const old   = "src/old.ts";
  const next  = "src/next.ts";
  const ids = ["a".repeat(40), "b".repeat(40)];
  const sample = fixedSample([[entry, old, old], [entry, old, next]].map((paths, index) => ({
    id: ids[index], changes: paths.map(target => ({ target })),
  })));
  const outside = { commit: ids[1], path: next, state: "outside" as const };
  const moved = (state: "unreached" | "hostOnly") => [...ids.map(commit => ({ commit, path: old, state })), outside];
  function run(main: string, sessionHost: string, keep = true) {
    const source = { [entry]: main, [host]: sessionHost, [next]: "", "src/session/main/workspace-metadata.ts": "" };
    if (keep) Object.assign(source, { [old]: "" });
    return evaluate(new Map(Object.entries(source).map(([file, code]) => [file, inspect(file, code)])), sample).cost.tasks[1].cochange;
  }
  expect(run('import "../../old";', "")).toEqual({ direct: 2, indirect: 0, original: 2, retained: 2, hostOnly: 0, outside: 0, details: [] });
  expect(run('import "../../next";', 'import "../../old";')).toEqual({ direct: 1, indirect: 0, original: 2, retained: 2, hostOnly: 2, outside: 1, details: moved("hostOnly") });
  expect(run('import "../../next";', "")).toEqual({ direct: 1, indirect: 0, original: 2, retained: 0, hostOnly: 0, outside: 1, details: moved("unreached") });
  expect(run("", 'import "../../next";')).toEqual({ direct: 0, indirect: 0, original: 2, retained: 0, hostOnly: 0, outside: 1, details: moved("unreached") });
  expect(run("", "", false)).toBeUndefined();
});

test("이동한 파일과 이전 이름을 재사용한 새 파일은 변경 시점에 따라 분리한다", () => {
  const log = ["f".repeat(40), "\nA", "src/a.ts",
    "e".repeat(40), "\nR100", "src/b.ts", "src/c.ts",
    "d".repeat(40), "\nR095", "src/a.ts", "src/b.ts",
    "c".repeat(40), "\nM", "src/a.ts", ""].join("\0");
  expect(sampleFiles(log)).toEqual([["src/a.ts"], ["src/c.ts"], ["src/c.ts"], ["src/c.ts"]]);
  expect(sampleCommits(log)[2]).toEqual({
    id: "d".repeat(40), changes: [{ status: "R095", from: "src/a.ts", path: "src/b.ts", target: "src/c.ts" }],
  });
});

test("이동 이력과 같은 이름의 새 파일에는 과거 폴더 별칭을 적용하지 않는다", () => {
  const old = "src/workspace/switcher/new.ts";
  const log = ["f".repeat(40), "\nA", old, "e".repeat(40), "\nR100", old, "src/projects/moved.ts",
    "d".repeat(40), "\nM", old, ""].join("\0");
  expect(sampleFiles(log)).toEqual([[old], ["src/projects/moved.ts"], ["src/projects/moved.ts"]]);
});
