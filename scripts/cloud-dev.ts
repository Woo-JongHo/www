import { execFileSync } from "node:child_process";
import { appendFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { strict as assert } from "node:assert";

const env  = process.env;
const repo = env.GITHUB_REPOSITORY;
const base = env.DEFAULT_BRANCH || "main";
const link = "https://github.com/" + repo + "/actions/runs/" + env.GITHUB_RUN_ID;

const sha  = /^[a-f0-9]{40}$/;

function run(command: string, args: string[], input?: string) {
  return execFileSync(command, args, { input, encoding: "utf8", maxBuffer: 4000000 }).trimEnd();
}
function git(...args: string[]) {
  return run("git", args);
}
function output(key: string, value: string) {
  assert(!/[\r\n]/.test(value));
  appendFileSync(String(env.GITHUB_OUTPUT), key + "=" + value + "\n");
}
function encode(value: string) {
  return Buffer.from(value).toString("base64");
}
function decode(value = "") {
  return Buffer.from(value, "base64").toString();
}
function api(path: string, method = "GET", data?: object): unknown {
  const args = ["api", "repos/" + env.GITHUB_REPOSITORY + "/" + path, "-H", "X-GitHub-Api-Version: 2026-03-10", "-X", method];
  if (data) args.push("--input", "-");
  return JSON.parse(run("gh", args, JSON.stringify(data)) || "null");
}
function field(item: unknown, key: string): unknown {
  assert(item && typeof item === "object" && Object.hasOwn(item, key), "응답 필드 누락 " + key);
  return Reflect.get(item, key);
}
function str(item: unknown, key: string) {
  const value = field(item, key);
  assert.equal(typeof value, "string");
  return String(value);
}
function id(item: unknown, key = "number") {
  const n = field(item, key);
  assert(typeof n === "number" && Number.isSafeInteger(n) && n > 0);
  return n;
}
function list(value: unknown): unknown[] {
  assert(Array.isArray(value) && value.length < 100, "응답 잘림 가능성. 수동 확인 필요");
  return value;
}
function login(item: unknown) {
  return str(field(item, "user"), "login");
}
export function paths(names: string[]) {
  assert(names.length && names.length <= 12);
  const tests = names.filter(name => /^test\/.+\.test\.tsx?$/.test(name));
  assert(tests.length && names.some(name => name.startsWith("src/")), "구현과 회귀 검사가 모두 필요합니다");
  for (const name of names) {
    assert(/^(src|test)\/([\w-]+\/)*[\w.-]+\.tsx?$/.test(name) && !name.includes(".."), name);
    assert(name.startsWith("src/") || tests.includes(name));
  }
  return tests;
}
export function applyPatch(patch: string) {
  assert(patch.length && patch.length <= 75000);
  run("git", ["apply", "--index", "--whitespace=error"], patch);
  const changes = git("diff", "--cached", "--raw", "--no-renames").split("\n");
  const names   = changes.map(line => {
    assert(/^:(000000|100644) 100644 [a-f0-9]+ [a-f0-9]+ [AM]\t/.test(line), line);
    const name = line.split("\t")[1];
    if (name.startsWith("test/")) assert(line.includes(" A\t"), "기존 테스트 변경 금지");
    return name;
  });
  return paths(names);
}
export function gate(checks: unknown[], reviews: unknown[], head: string, required: string[]) {
  assert(sha.test(head) && required.length && required.every(Boolean));
  const approved = new Map<string, boolean>();
  for (const r of reviews) {
    const state = str(r, "state");
    if (state === "CHANGES_REQUESTED") approved.set(login(r), false);
    if (state === "DISMISSED") approved.delete(login(r));
    if (state === "APPROVED" && str(r, "commit_id") === head &&
        str(field(r, "user"), "type") === "User" &&
        ["OWNER", "MEMBER", "COLLABORATOR"].includes(str(r, "author_association"))) approved.set(login(r), true);
  }
  const failed = checks.filter(c => ["failure", "timed_out", "action_required"].includes(String(field(c, "conclusion"))));
  if (failed.length) return "repair";
  if (!approved.size || [...approved.values()].includes(false)) return "wait";
  if (checks.some(c => !["success", "neutral", "skipped"].includes(String(field(c, "conclusion"))))) return "wait";
  return required.every(name => checks.some(c => str(c, "name") === name &&
    str(field(c, "app"), "slug") === "github-actions" && field(c, "conclusion") === "success")) ? "merge" : "wait";
}

type Task = { issue: number; auto: boolean; tries: number; head: string; pr: number; phase: string; run: number };
function parse(raw: string): Task {
  const value: unknown = JSON.parse(decode(raw));
  const auto  = field(value, "auto");
  const head  = str(value, "head");
  assert(typeof auto === "boolean" && sha.test(head));
  function count(key: string) {
    const n = field(value, key);
    assert(typeof n === "number" && Number.isSafeInteger(n) && n >= 0);
    return n;
  }
  return { issue: id(value, "issue"), auto, head, tries: count("tries"), pr: count("pr"), run: count("run"), phase: str(value, "phase") };
}
function save(t: Task, phase: string, note: string) {
  t.phase = phase;
  const body = "<!-- cloud " + encode(JSON.stringify(t)) + " -->\n**" + phase + "** · [Actions](" + link + ")\n\n" + note.slice(0, 5000);
  api("issues/" + t.issue + "/comments", "POST", { body });
}
function latest(issue: number) {
  const comments = list(api("issues/" + issue + "/comments?per_page=100"));
  for (const c of comments.reverse()) {
    if (login(c) !== env.APP_BOT) continue;
    const body = str(c, "body");
    const tag  = /^<!-- cloud ([a-zA-Z0-9+/=]+) -->/.exec(body);
    if (tag) {
      const t = parse(tag[1]);
      assert(t.issue === issue);
      return { t, body };
    }
  }
}
function schedule(t: Task, request: string, reason = "") {
  if (t.tries >= 3) return save(t, "중단", "수정 횟수 소진\n" + reason);
  t.tries++;
  save(t, "개발", "시도 " + t.tries + "\n" + reason);
  output("task", encode(JSON.stringify(t)));
  output("head", t.head);
  output("auto", String(t.auto && !t.pr));
  output("prompt", JSON.stringify({ request: request.slice(0, 8000), reason: reason.slice(-6000), auto: t.auto }));
  return true;
}
function pull(t: Task) {
  const pr   = api("pulls/" + t.pr);
  const head = field(pr, "head");
  assert(login(pr) === env.APP_BOT && str(head, "ref").startsWith("cloud/" + t.issue + "/") &&
    str(field(head, "repo"), "full_name") === repo && str(head, "sha") === t.head &&
    str(field(pr, "base"), "ref") === base, "외부 변경으로 중단");
  return pr;
}
function deploy(t: Task, merged: string) {
  assert(sha.test(merged));
  if (str(field(api("branches/" + encodeURIComponent(base)), "commit"), "sha") !== merged)
    return save(t, "중단", "기본 브랜치가 이동했습니다. 배포 대상 확인 필요");
  save(t, "배포 요청", merged);
  const result = api("actions/workflows/" + encodeURIComponent(env.RELEASE || "release.yml") + "/dispatches", "POST", { ref: base });
  t.run  = id(result, "workflow_run_id");
  t.head = merged;
  save(t, "배포 확인", str(result, "html_url"));
}
function monitor(t: Task, request: string) {
  if (t.phase === "배포 확인") {
    const runInfo = api("actions/runs/" + t.run);
    assert(str(runInfo, "head_sha") === t.head);
    if (field(runInfo, "status") !== "completed") return;
    const ok = field(runInfo, "conclusion") === "success";
    save(t, ok ? "워크플로 성공" : "배포 실패", str(runInfo, "html_url") + " · " + t.head);
    if (ok) api("issues/" + t.issue, "PATCH", { state: "closed" });
    else if (t.tries < 3 && field(runInfo, "conclusion") === "failure") {
      const jobs = list(field(api("actions/runs/" + t.run + "/jobs?per_page=100"), "jobs"));
      const failed = jobs.filter(job => field(job, "conclusion") === "failure").map(job => str(job, "name"));
      t.pr = 0;
      t.run = 0;
      return schedule(t, request, "배포 실패. 원인 재현 후 소스 결함만 수정. 인프라나 정책 문제면 PROPOSE. " + failed.join(", "));
    }
    return;
  }
  const pr = pull(t);
  if (field(pr, "merged")) return deploy(t, str(pr, "merge_commit_sha"));
  if (field(pr, "state") !== "open") return save(t, "중단", "PR 닫힘");
  const checks  = list(field(api("commits/" + t.head + "/check-runs?filter=latest&per_page=100"), "check_runs"));
  const reviews = list(api("pulls/" + t.pr + "/reviews?per_page=100"));
  const action  = gate(checks, reviews, t.head, (env.CHECKS || "").split(",").map(name => name.trim()));
  if (action === "repair") {
    const failures = checks.filter(c => field(c, "conclusion") !== "success").map(c => {
      const info = field(c, "output");
      return [str(c, "name"), field(c, "details_url"), String(field(info, "summary")).slice(0, 1000)];
    });
    return schedule(t, request, JSON.stringify(failures));
  }
  if (action !== "merge" || env.AUTO_MERGE !== "true" || field(pr, "draft") ||
      field(pr, "mergeable_state") !== "clean" || field(pr, "mergeable") !== true) return;
  const voters = new Map<string, boolean>();
  for (const r of reviews) {
    if (field(r, "state") === "APPROVED" && field(r, "commit_id") === t.head && str(field(r, "user"), "type") === "User")
      voters.set(login(r), true);
    if (["DISMISSED", "CHANGES_REQUESTED"].includes(str(r, "state"))) voters.delete(login(r));
  }
  if (![...voters.keys()].some(user => ["admin", "write", "maintain"].includes(
    str(api("collaborators/" + encodeURIComponent(user) + "/permission"), "permission")))) return;
  const status = api("commits/" + t.head + "/status");
  if (field(status, "total_count") !== 0 && field(status, "state") !== "success") return;
  const result = api("pulls/" + t.pr + "/merge", "PUT", { sha: t.head, merge_method: "squash" });
  assert(field(result, "merged") === true);
  deploy(t, str(result, "sha"));
}
export function plan() {
  const bot = env.APP_BOT;
  assert(bot && /^[\w-]+\[bot\]$/.test(bot));
  const request = env.REQUEST?.trim();
  assert(!request || request.length <= 8000, "요청은 8000자 이내로 입력하세요");
  const auto    = env.DISCOVER === "true";
  const proposal = env.PROPOSAL?.trim();
  if (proposal) {
    assert(request && /^[1-9]\d*$/.test(proposal), "제안 이슈 번호와 확정한 요구가 필요합니다.");
    const item = api("issues/" + proposal);
    assert(login(item) === bot && field(item, "state") === "open" && !Object.hasOwn(Object(item), "pull_request"));
    const state = latest(id(item));
    assert(state && state.t.phase === "제안", "승인 대기 제안만 재개할 수 있습니다.");
    const t = state.t;
    if (t.pr) assert(field(pull(t), "state") === "open");
    else t.head = git("rev-parse", "HEAD");
    t.auto = false;
    t.tries = 0;
    api("issues/" + proposal, "PATCH", { body: request });
    return schedule(t, request, "사용자가 승인한 범위만 구현합니다. 기존 제안은 참고 자료입니다.\n" + state.body.slice(-2000));
  }
  const queue   = list(api("issues?state=open&creator=" + encodeURIComponent(bot) + "&per_page=100"));
  if (!request) {
    for (const item of queue) {
      if (login(item) !== bot || !str(item, "title").startsWith("[AI] ") || Object.hasOwn(Object(item), "pull_request")) continue;
      const state = latest(id(item));
      if (!state) continue;
      const { t, body } = state;
      if (process.exitCode) continue;
      if (t.phase === "재시도" || t.phase === "개발") return schedule(t, str(item, "body"), body.split("\n").slice(2).join("\n"));
      if (["검사와 승인 대기", "배포 확인"].includes(t.phase)) {
        try {
          if (monitor(t, str(item, "body"))) return;
        } catch (error) {
          console.error("작업 확인 실패 #" + t.issue, error);
          if (error instanceof assert.AssertionError || t.phase === "배포 요청")
            save(t, "중단", "커밋 또는 API 응답 확인 필요. 실행 로그를 확인하세요.");
          process.exitCode = 1;
        }
      }
    }
    if (process.exitCode || !auto || queue.some(item => str(item, "title").startsWith("[AI] 정기 점검") && latest(id(item))?.t.phase !== "제안")) return;
  }
  const body  = request || "재현 가능한 버그 또는 검증 가능한 기술 부채 한 건을 찾아 개선하세요.";
  const title = "[AI] " + (request?.split("\n")[0].slice(0, 90) || "정기 점검");
  const issue = id(api("issues", "POST", { title, body }));
  schedule({ issue, auto: !request, tries: 0, pr: 0, head: git("rev-parse", "HEAD"), run: 0, phase: "" }, body);
}
export function publish() {
  const t = parse(env.TASK || "");
  const current = latest(t.issue)?.t;
  assert(current && current.phase === "개발" && current.tries === t.tries && current.head === t.head);
  assert(field(api("issues/" + t.issue), "state") === "open");
  const report = (env.REPORT || "").slice(0, 2500).replace(/\b(close[sd]?|fix(?:es|ed)?|resolve[sd]?)\b/gi, "관련");
  const review = (env.REVIEW || "").slice(0, 2000);
  if (/^PROPOSE\b/.test(report) || /^PROPOSE\b/.test(review)) return save(t, "제안", report + "\n" + review);
  if (report.startsWith("NONE") && t.auto && !t.pr) {
    save(t, "대상 없음", report);
    api("issues/" + t.issue, "PATCH", { state: "closed", state_reason: "not_planned" });
    return;
  }
  if (env.RESULT !== "success/success/success" || !/^PASS\n/.test(review) || !/^CHANGE\n/.test(report))
    return save(t, t.tries < 3 ? "재시도" : "중단", [env.RESULT, report, review, decode(env.DETAIL).replace(/\x1b\[[0-9;]*m/g, "")].join("\n"));
  const existing = t.pr ? pull(t) : null;
  if (existing) assert(field(existing, "state") === "open");
  assert(git("rev-parse", "HEAD") === t.head);
  assert(env.PREPARED === "success", "검증된 인덱스가 없습니다");
  const branch = existing ? str(field(existing, "head"), "ref") : "cloud/" + t.issue + "/" + t.tries;
  assert(/^cloud\/\d+\/[123]$/.test(branch));
  const title  = "개발 요청 #" + t.issue + "의 검증된 변경을 반영한다";
  const message = title + "\n\n문제\n이슈 #" + t.issue + "의 요청을 해결해야 한다.\n\n판단\n회귀 검사로 결과를 확인한다.\n왜? 변경 효과를 추적해야 한다.\n\n해결\n" +
    report.slice(7) + "\n왜? 요청 범위 안에서 원인을 수정한다.\n\n검증\n집중 검사 및 독립 검토 통과. 전체 검사는 PR에서 실행한다.\n" + link;
  git("-c", "user.name=" + env.APP_BOT, "-c", "user.email=cloud@users.noreply.github.com", "commit", "-m", message);
  run("gh", ["auth", "setup-git"]);
  git("push", "origin", "HEAD:refs/heads/" + branch);
  t.head = git("rev-parse", "HEAD");
  if (!t.pr) t.pr = id(api("pulls", "POST", { title, head: branch, base, body: "Refs #" + t.issue + "\n\n" + report }));
  save(t, "검사와 승인 대기", "PR #" + t.pr + " · " + t.head + "\n" + review);
  api("issues/" + t.pr + "/comments", "POST", { body: "독립 검토 · " + t.head + "\n" + review + "\n" + link });
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  switch (process.argv[2]) {
    case "plan": plan(); break;
    case "publish": publish(); break;
    case "apply": output("tests", applyPatch(decode(env.PATCH)).join(" ")); break;
    case "diff": {
      git("add", "--", "src", "test");
      const patch = execFileSync("git", ["diff", "--cached", "--no-ext-diff", "--no-renames", "HEAD"], { encoding: "utf8" });
      assert(Buffer.byteLength(patch) <= 75000);
      output("patch", encode(patch));
      break;
    }
    default: throw new Error("지원하지 않는 단계");
  }
}
