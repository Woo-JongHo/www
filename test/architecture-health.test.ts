import { expect, test } from "bun:test";
import { execFileSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { evaluate, inspect } from "../scripts/architecture-health.ts";
import { history, installHook } from "../scripts/health-history.ts";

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
    for (const file of ["package.json","health-history.ts","architecture-health.ts"]) {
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
    expect(saved.entries[0].metrics[6].score).toBe(10);
    put(".gitignore","src/ignored.ts\n");
    put("src/ignored.ts","useState(2);".repeat(20));
    const local = history(root);
    expect(local.entries[0].id).toBe("working");
    expect(local.entries[0].changed).toEqual(["src/c.ts"]);
    expect(local.entries[0].total).toBeLessThan(saved.entries[0].total);
    git("merge","--no-ff","topic","-m","병합");
    const commits = history(root,false).entries;
    expect(commits.length).toBe(4);
    expect(commits[0].parent).toBe(saved.entries[0].id);
    expect(commits[0].changed).toEqual(["src/b.ts"]);
    expect(commits.find(row => row.subject === "추가")?.changed).toEqual(["src/b.ts"]);
    writeFileSync(hook,"# existing");
    expect(() => installHook(root)).toThrow("보존");
    expect(readFileSync(hook,"utf8")).toBe("# existing");
  } finally {
    rmSync(root,{ recursive: true, force: true });
  }
}, 20000);
