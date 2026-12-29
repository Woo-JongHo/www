import { strict as assert } from "node:assert";
import { test } from "node:test";
import { mkdtempSync, rmSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import * as engine from "./cloud-dev.ts";
import { gate, paths } from "./cloud-dev.ts";

const head   = "1".repeat(40);
const checks = ["validate", "messages"].map(name => ({ name, conclusion: "success", app: { slug: "github-actions" } }));
const human  = { user: { type: "User", login: "owner" }, author_association: "OWNER", state: "APPROVED", commit_id: head };
const names  = checks.map(c => c.name);

test("현재 SHA의 사람 승인과 명시된 검사가 모두 필요하다", () => {
  assert.equal(gate(checks, [human], head, names), "merge");
  assert.equal(gate(checks, [], head, names), "wait");
  assert.equal(gate(checks, [human], "2".repeat(40), names), "wait");
  assert.equal(gate(checks.slice(1), [human], head, names), "wait");
  assert.equal(gate(checks, [{ ...human, user: { type: "Bot", login: "app" } }], head, names), "wait");
  assert.equal(gate(checks, [{ ...human, author_association: "NONE" }], head, names), "wait");
  assert.equal(gate(checks, [human, { ...human, state: "CHANGES_REQUESTED" }], head, names), "wait");
  assert.throws(() => gate(checks, [human], head, []));
});
test("위장 검사와 대기 중인 검사, 실패를 구분한다", () => {
  assert.equal(gate(checks.map(c => ({ ...c, app: { slug: "other" } })), [human], head, names), "wait");
  assert.equal(gate(checks.map(c => ({ ...c, conclusion: null })), [human], head, names), "wait");
  assert.equal(gate(checks.map(c => ({ ...c, conclusion: "skipped" })), [human], head, names), "wait");
  assert.equal(gate(checks.map(c => ({ ...c, conclusion: "failure" })), [], head, names), "repair");
});
test("허용된 구현과 테스트 경로만 받는다", () => {
  const files = ["src/a.ts", "test/a.test.ts"];
  assert.deepEqual(paths(files), files.slice(1));
  for (const bad of ["src/../a.ts", "src/.env", ".github/workflows/a.yml", "src/a;b.ts", "test/util.ts"])
    assert.throws(() => paths([...files, bad]));
  assert.throws(() => paths(files.slice(1)));
  assert.throws(() => paths(files.slice(0, 1)));
});
test("실제 Git 인덱스에서 새 일반 파일과 심볼릭 링크를 구별한다", () => {
  const dir    = mkdtempSync(join(tmpdir(), "cloud-test-"));
  const script = new URL("./cloud-dev.ts", import.meta.url);
  const output = join(dir, "out");
  function add(name: string, mode = "100644") {
    return ["diff --git a/" + name + " b/" + name, "new file mode " + mode, "--- /dev/null", "+++ b/" + name, "@@ -0,0 +1 @@", "+value", ""].join("\n");
  }
  function apply(patch: string) {
    const env = { ...process.env, PATCH: Buffer.from(patch).toString("base64"), GITHUB_OUTPUT: output };
    execFileSync(process.execPath, [script.pathname, "apply"], { cwd: dir, env, stdio: "pipe" });
  }
  try {
    execFileSync("git", ["init", "-q"], { cwd: dir });
    apply(add("src/a.ts") + add("test/a.test.ts"));
    assert.equal(readFileSync(output, "utf8"), "tests=test/a.test.ts\n");
    assert.throws(() => apply(add("src/b.ts", "120000")));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("이슈 접수, 제안 보류, 실패 복원과 재시도 한도를 API 대역으로 확인한다", async context => {
  const child = (await import("node:child_process")).default;
  const { syncBuiltinESMExports } = await import("node:module");
  const dir = mkdtempSync(join(tmpdir(), "cloud-state-"));
  const before = { ...process.env };
  const comments: { user: { login: string }; body: string }[] = [];
  const issue = { number: 42, title: "[AI] 요청", body: "요청", state: "open", user: { login: "demo[bot]" } };
  const output = join(dir, "output");
  const calls: string[] = [];
  const stub = context.mock.method(child, "execFileSync", (cmd: string, args: string[], options: { input?: string }) => {
    if (cmd === "git" && args[0] === "rev-parse") return head;
    assert.equal(cmd, "gh");
    const path = args[1].split("?")[0];
    const method = args[5];
    calls.push(method + " " + path);
    if (path === "repos/demo/app/issues") return JSON.stringify(method === "GET" ? [issue] : issue);
    if (path === "repos/demo/app/issues/42") return JSON.stringify(issue);
    assert.equal(path, "repos/demo/app/issues/42/comments");
    if (method === "POST") {
      const data: unknown = JSON.parse(options.input || "");
      assert(data && typeof data === "object" && "body" in data && typeof data.body === "string");
      comments.push({ user: issue.user, body: data.body });
    }
    return JSON.stringify(comments);
  });
  try {
    syncBuiltinESMExports();
    Object.assign(process.env, { APP_BOT: "demo[bot]", GITHUB_REPOSITORY: "demo/app", GITHUB_OUTPUT: output, REQUEST: "요청", PROPOSAL: "" });
    for (let i = 1; i <= 3; i++) {
      engine.plan();
      const rows = readFileSync(output, "utf8").trim().split("\n");
      const task = rows.filter(row => row.startsWith("task=")).at(-1);
      assert(task);
      assert.match(comments.at(-1)?.body || "", new RegExp("시도 " + i));
      Object.assign(process.env, { TASK: task.slice(5), REQUEST: "", REPORT: "CHANGE\n수정", RESULT: "success/failure/success", DETAIL: Buffer.from("오류 원인").toString("base64") });
      engine.publish();
      assert.match(comments.at(-1)?.body || "", /오류 원인/);
    }
    assert.match(comments.at(-1)?.body || "", /중단/);
    engine.plan();
    assert.equal(comments.length, 6);
    assert.equal(calls.filter(call => call === "POST repos/demo/app/issues").length, 1);
    process.env.REQUEST = "두 번째 요청";
    engine.plan();
    process.env.TASK = readFileSync(output, "utf8").split("\n").filter(row => row.startsWith("task=")).at(-1)?.slice(5);
    process.env.REPORT = "PROPOSE\n제품 결정이 필요합니다";
    engine.publish();
    assert.match(comments.at(-1)?.body || "", /제안/);
    process.env.PROPOSAL = "42";
    process.env.REQUEST = "승인한 범위";
    engine.plan();
    assert.match(comments.at(-1)?.body || "", /시도 1/);
    assert.throws(() => engine.plan(), /승인 대기/);
    assert(!calls.some(call => call.includes("/pulls")));
  } finally {
    stub.mock.restore();
    syncBuiltinESMExports();
    for (const key of Object.keys(process.env)) if (!(key in before)) delete process.env[key];
    Object.assign(process.env, before);
    rmSync(dir, { recursive: true, force: true });
  }
});
