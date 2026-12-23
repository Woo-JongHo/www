import * as fs from "node:fs";

import      { expect, test  } from "bun:test"           ;
import      { spawnSync     } from "node:child_process" ;
import      { tmpdir        } from "node:os"            ;
import      { join, resolve } from "node:path"          ;

const encode = JSON.stringify;

const tool = resolve("scripts/woo-commit.ts");
const data = {
  title        : "선택 상태를 보존한다"                           ,
  problem      : "이전 응답이 선택을 덮는다."                     ,
  decision     : "역순 응답에서 재현했다."                        ,
  solution     : "현재 요청만 적용해 순서를 보장한다."            ,
  verification : "역순 응답 검사 한 건 통과. 통합 검사는 미실행." ,
  refs         : "#208"                                           ,
};

function fixture(run: (exec: (args: string[], input?: string, fail?: boolean) => string, root: string) => void) {
  const root = fs.mkdtempSync(join(tmpdir(), "woo commit 한글 "));

  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith("GIT_")));

  env.GIT_CONFIG_GLOBAL = join(root, "empty");
  env.GIT_CONFIG_NOSYSTEM = "1";
  function exec(args: string[], input = "", fail = false) {
    const [command, ...rest] = args;
    const result = spawnSync(command, rest, { cwd: root, env, input, encoding: "utf8" });
    if (result.error) throw result.error;
    if ((result.status === 0) === fail) throw new Error(args.join(" ") + result.stderr);
    return fail ? result.stderr : result.stdout.trim();
  }
  try {
    exec(["git", "init", "-b", "main"]);
    exec(["git", "config", "user.email", "fixture@example.invalid"]);
    exec(["git", "config", "user.name", "Fixture"]);
    exec(["git", "commit", "--allow-empty", "-m", "base"]);
    fs.writeFileSync(join(root, "a"), "a");
    exec(["git", "add", "a"]);
    run(exec, root);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
}

function prepare(exec: (args: string[], input: string) => string, input: string) {
  return JSON.parse(exec(cli("prepare"), input));
}

const cli = (action: string, ...args: string[]) => ["node", tool, action, "ko", ...args];

test("후보와 메시지를 묶고 실제 훅을 거쳐 로컬에만 커밋한다", () => fixture((exec, root) => {
  exec(["git", "init", "--bare", join(root, "remote.git")]);
  exec(["git", "remote", "add", "origin", "./remote.git"]);
  exec(cli("status"), "", true);
  exec(cli("install"));
  exec(cli("status"));
  exec(cli("install"), "", true);
  exec(["git", "commit", "-m", "Revert 변경", "-m", "This reverts commit abc."], "", true);
  for (const body of ["", "Refs #208", "문제\n판단\n해결\n검증", "문제\na\n판단\nb\n해결\nc\n검증\nRefs #208"]) {
    expect(exec(["git", "commit", "-m", "제목", "-m", body], "", true)).toMatch(/누락|필요/);
  }
  const input = encode (data       ) ;
  const plan  = prepare(exec, input) ;
  for (const directive of ["Closes #208", "fixes Woo-JongHo/www#208", "Resolved https://github.com/Woo-JongHo/www/issues/208"]) {
    expect(exec(["git", "commit", "-m", plan.message + "\n" + directive], "", true)).toContain("종료 지시어");
  }
  exec(cli("commit", plan.token), JSON.stringify({ ...data, title: "변경" }), true);
  exec(["git", "switch", "-c", "other"]);
  exec(cli("commit", plan.token), input, true);
  exec(["git", "switch", "main"]);
  exec(cli("commit", plan.token), input);
  expect(exec(["git", "log", "-1", "--format=%B"])).toBe(plan.message);
  exec(cli("range", plan.head, exec(["git", "rev-parse", "HEAD"])));
  expect(exec(["git", "ls-remote", "origin"])).toBe("");
}), 30000);

test("후보 대상 변경과 필수 입력 누락을 거부하고 영어 양식도 지원한다", () => fixture((exec, root) => {
  for (const key of Object.keys(data).filter(key => key !== "refs")) {
    exec(cli("prepare"), JSON.stringify({ ...data, [key]: " " }), true);
  }
  const input = encode (data       ) ;
  const plan  = prepare(exec, input) ;
  fs.writeFileSync(join(root, "a"), "b");
  exec(["git", "add", "a"]);
  exec(cli("commit", plan.token), input, true);
  expect(exec(["git", "rev-parse", "HEAD"])).toBe(plan.head);
  const english = JSON.stringify({
    title        : "Keep selection"       ,
    problem      : "Late reply"           ,
    decision     : "Reproduced race"      ,
    solution     : "Ignore stale updates" ,
    verification : "One test passed"      ,
  });

  const draft   = JSON.parse(exec(["node", tool, "prepare", "en"], english));
  exec(["node", tool, "commit", "en", draft.token], english);
  expect(exec(["git", "log", "-1", "--format=%B"])).toContain("Verification\nOne test passed");
}), 30000);

test("혼합 PR에서 누락과 되돌리기 커밋을 식별하고 본문이 빠진 병합도 거부한다", () => fixture(exec => {
  const input = encode (data       ) ;
  const plan  = prepare(exec, input) ;
  exec(cli("commit", plan.token), input);
  exec(cli("status"), "", true);
  exec(["git", "switch", "-c", "side"]);
  exec(["git", "commit", "--allow-empty", "-m", "누락", "-m", "Refs #208"]);
  const missing = exec(["git", "rev-parse", "HEAD"]);
  exec(["git", "switch", "main"]);
  exec(["git", "merge", "--no-ff", "side", "-m", "병합"]);
  const merge = exec(["git", "rev-parse", "HEAD"]);
  exec(["git", "revert", "--no-edit", "HEAD^1"]);
  const revert = exec(["git", "rev-parse", "HEAD"]             ) ;
  const errors = exec(cli("range", plan.head, revert), "", true) ;
  expect(errors)    .toContain(missing) ;
  expect(errors)    .toContain(revert ) ;
  expect(errors)    .toContain(merge  ) ;
}), 30000);


for (const name of ["prepare-commit-msg", "commit-msg"]) {
  test(`${name} 외부 훅은 변경하거나 우회하지 않고 커밋 전에 중단한다`, () => fixture((exec, root) => {
    const input = encode(data);
    const plan = prepare(exec, input);
    const path = join(root, ".git/hooks", name);
    const hook = '#!/bin/sh\necho modified >> "$1"\n';
    fs.writeFileSync(path, hook, { mode: 0o755 });
    expect(exec(cli("commit", plan.token), input, true)).toContain(name);
    expect(exec(["git", "rev-parse", "HEAD"])).toBe(plan.head);
    expect(fs.readFileSync(path, "utf8")).toBe(hook);
  }), 30000);
}

test("로컬 병합도 기본 제목만으로 통과하지 않고 작성한 본문을 받는다", () => fixture(exec => {
  const plan = prepare(exec, encode(data));
  exec(["git", "switch", "-c", "side"]);
  exec(["git", "commit", "-m", plan.message]);
  exec(["git", "switch", "main"]);
  exec(cli("install"));
  exec(["git", "merge", "--no-ff", "side"], "", true);
  exec(["git", "commit", "-m", plan.message]);
  exec(cli("range", plan.head, exec(["git", "rev-parse", "HEAD"])));
}), 30000);

test("편집기 주석만 있는 항목은 저장 전과 PR에서 모두 거부한다", () => fixture(exec => {
  exec(cli("install"));
  const base = exec(["git", "rev-parse", "HEAD"]);
  for (const marker of ["#", "!"]) {
    exec(["git", "config", "core.commentChar", marker]);
    const body = ["제목", "", "문제", marker + " 설명", "판단", "근거", "해결", "방법", "검증", "결과"].join("\n");
    expect(exec(["git", "-c", "core.editor=true", "commit", "-e", "-m", body], "", true)).toContain("문제 내용 누락");
    expect(exec(["git", "rev-parse", "HEAD"])).toBe(base);
    const stored = exec(["git", "stripspace", "--strip-comments"], body);
    const id = exec(["git", "commit-tree", exec(["git", "write-tree"]), "-p", base], stored);
    exec(["git", "config", "--unset", "core.commentChar"]);
    expect(exec(cli("range", base, id), "", true)).toContain("문제 내용 누락");
  }
}), 30000);

test("로컬 주석 문자가 달라도 PR의 기본 주석만으로 항목을 채울 수 없다", () => fixture(exec => {
  exec(["git", "config", "core.commentChar", "!"]);
  exec(cli("install"));
  const body = "제목\n\n문제\n# 설명\n판단\n근거\n해결\n방법\n검증\n결과";
  expect(exec(["git", "commit", "-m", body], "", true)).toContain("문제 내용 누락");
  const base = exec(["git", "rev-parse", "HEAD"]);
  const id = exec(["git", "commit-tree", exec(["git", "write-tree"]), "-p", base], body);
  exec(["git", "config", "--unset", "core.commentChar"]);
  expect(exec(cli("range", base, id), "", true)).toContain("문제 내용 누락");
}), 30000);

test("verbatim으로 보존될 공백 줄도 훅과 PR에서 같은 기준으로 거부한다", () => fixture(exec => {
  exec(cli("install"));
  const body = "제목\n   \n문제\n설명\n판단\n근거\n해결\n방법\n검증\n결과";
  const base = exec(["git", "rev-parse", "HEAD"]);
  expect(exec(["git", "commit", "--cleanup=verbatim", "-F", "-"], body, true)).toContain("빈 줄");
  expect(exec(["git", "rev-parse", "HEAD"])).toBe(base);
  const id = exec(["git", "commit-tree", exec(["git", "write-tree"]), "-p", base], body);
  expect(exec(cli("range", base, id), "", true)).toContain("빈 줄");
}), 30000);
