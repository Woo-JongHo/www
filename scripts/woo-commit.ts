import * as fs from "node:fs";

import      { execFileSync  } from "node:child_process" ;
import      { createHash    } from "node:crypto"        ;
import      { resolve       } from "node:path"          ;
import      { fileURLToPath } from "node:url"           ;

const sections = {
  ko: ["문제", "판단", "해결", "검증"],
  en: ["Problem", "Decision", "Solution", "Verification"],
};

function git(...args: string[]) {
  return execFileSync("git", args, { encoding: "utf8", maxBuffer: 32 * 1024 * 1024 }).trimEnd();
}

function language(value: string) {
  if (value === "ko" || value === "en") return value;
  throw new Error("언어를 ko 또는 en으로 지정하세요.");
}

function validate(text: string, labels: string[]) {
  const closing = /\b(?:close[sd]?|fix(?:es|ed)?|resolve[sd]?):?\s+(?:(?:[\w.-]+\/[\w.-]+)?#|https?:\/\/github\.com\/[^/]+\/[^/]+\/issues\/)\d+/i;
  if (closing.test(text)) throw new Error("이슈 종료 지시어는 승인된 PR 본문에만 사용하세요.");
  const cleaned = text.split("\n").filter(row => !row.startsWith("#")).join("\n");
  const [title, blank, ...body] = cleaned.replaceAll("\r\n", "\n").trimEnd().split("\n");
  if (!title.trim() || blank !== "") throw new Error("제목 다음 빈 줄과 본문이 필요합니다.");
  let index  = -1    ;
  let filled = false ;
  for (const row of body) {
    const line = row.trim();
    if (!line || /^(?:Refs(?:\s|:|$)|(?:Link|Signed-off-by|Co-authored-by):)/i.test(line)) continue;
    if (labels.includes(line)) {
      if (index >= 0 && !filled) throw new Error(`${labels[index]} 내용 누락`);
      if (line !== labels[++index]) throw new Error(`항목 순서 또는 중복 오류: ${line}`);
      filled = false;
    } else if (index < 0) {
      throw new Error(`${labels[0]} 항목 누락`);
    } else if (!/^\[.*\]$/.test(line) && /[\p{L}\p{N}]/u.test(line)) {
      filled = true;
    }
  }
  if (index >= 0 && !filled) throw new Error(`${labels[index]} 내용 누락`);
  if (index < labels.length - 1) throw new Error(`${labels[index + 1]} 항목 누락`);
}

function compose(labels: string[]) {
  const data: unknown = JSON.parse(fs.readFileSync(0, "utf8"));
  if (!data || typeof data !== "object" || Array.isArray(data)) throw new Error("후보 객체가 필요합니다.");
  function field(key: string) {
    const value: unknown = Reflect.get(Object(data), key);
    if (typeof value !== "string" || !value.trim() || /[\r\0]/.test(value)) throw new Error(`잘못된 항목: ${key}`);
    return value.trim();
  }
  const title = field("title")                                      ;
  const keys  = ["problem", "decision", "solution", "verification"] ;
  const parts = keys.map((key, i) => labels[i] + "\n" + field(key)) ;
  if (title.includes("\n")) throw new Error("제목은 한 줄입니다.");
  if ("refs" in data) {
    const refs = field("refs");
    if (refs.includes("\n")) throw new Error("참조는 한 줄입니다.");
    parts.push("Refs " + refs);
  }
  const message = [title, ...parts].join("\n\n");
  validate(message, labels);
  return message;
}

function gitPath(name: string) {
  return resolve(git("rev-parse", "--git-path", name));
}

function activeHook(path: string) {
  return fs.existsSync(path) && (process.platform === "win32" || Boolean(fs.statSync(path).mode & 0o111));
}

function candidate(message: string, lang: string, expected?: string) {
  const root   = git("rev-parse", "--show-toplevel" ) ;
  const branch = git("symbolic-ref", "HEAD"         ) ;
  const head   = git("rev-parse", "--verify", "HEAD") ;
  const tree   = git("write-tree"                   ) ;

  const states = ["MERGE_HEAD", "CHERRY_PICK_HEAD", "REVERT_HEAD", "rebase-merge", "rebase-apply", "sequencer"];
  if (states.some(name => fs.existsSync(gitPath(name)))) throw new Error("진행 중인 Git 작업을 확인하세요.");
  if (tree === git("rev-parse", "HEAD^{tree}")) throw new Error("staged 변경 없음");
  git("diff", "--cached", "--check");
  const token = createHash("sha256").update(JSON.stringify([root, branch, head, tree, message])).digest("hex");
  if (expected === undefined) {
    console.log(JSON.stringify({ root, branch, head, tree, token, message }, null, 2));
    return;
  }
  if (expected !== token) throw new Error("검토한 후보와 메시지 또는 Git 상태가 다릅니다.");
  if (activeHook(gitPath("hooks/prepare-commit-msg"))) throw new Error("외부 prepare-commit-msg 훅을 먼저 확인하세요.");
  if (activeHook(gitPath("hooks/commit-msg"))) hook("verify", lang);
  execFileSync("git", ["commit", "--cleanup=verbatim", "-F", "-"], { input: message + "\n", stdio: ["pipe", "inherit", "inherit"] });
  const hash = git("rev-parse", "HEAD");

  const info = git("show", "-s", "--format=%P%n%T%n%B", hash);
  if (info !== [head, tree, message].join("\n") || git("symbolic-ref", "HEAD") !== branch) {
    throw new Error(`커밋 생성 후 불일치: ${hash}. 게시·재시도하지 마세요.`);
  }
  console.log(hash);
}

function checkRange(base: string, head: string, labels: string[]) {
  if (![base, head].every(id => /^[a-f0-9]{40}$/.test(id))) throw new Error("전체 SHA 두 개가 필요합니다.");
  const ids = git("rev-list", base + ".." + head).split("\n").filter(Boolean);
  for (const id of ids) {
    try {
      validate(git("show", "-s", "--format=%B", id), labels);
    } catch (error) {
      console.error(id, String(error));
      process.exitCode = 1;
    }
  }
  console.log(`개별 커밋 ${ids.length}건 검사`);
}

function hook(action: string, lang: string) {
  const path = gitPath("hooks/commit-msg");
  if (path !== resolve(git("rev-parse", "--git-common-dir"), "hooks/commit-msg")) throw new Error("사용자 지정 hooksPath는 변경하지 않습니다.");
  const tool = fileURLToPath(import.meta.url).replaceAll("\\", "/").replaceAll("'", "'\\''");

  const body = `#!/bin/sh\nexec node '${tool}' check ${lang} "$1"\n`;
  if (action === "install") fs.writeFileSync(path, body, { flag: "wx", mode: 0o755 });
  if (!activeHook(path) || fs.readFileSync(path, "utf8") !== body) {
    throw new Error(`관리 훅 비활성 또는 다른 훅 사용 중: ${path}`);
  }
  if (action !== "verify") console.log(path);
}

function main() {
  const [action, lang, arg, end] = process.argv.slice(2);
  const labels = sections[language(lang)];
  switch (action) {
    case "prepare": return candidate(compose(labels), lang);
    case "commit":
      if (!arg) throw new Error("검토한 후보 token이 필요합니다.");
      return candidate(compose(labels), lang, arg);
    case "check": {
      const raw = fs.readFileSync(arg, "utf8");
      validate(raw, labels);
      // Git은 편집기의 주석을 훅 실행 후에 제거한다. 저장될 본문에도 공통 규칙을 적용한다.
      validate(execFileSync("git", ["stripspace", "--strip-comments"], {
        input: raw, encoding: "utf8",
      }), labels);
      return;
    }
    case "range"  : return checkRange(arg, end, labels);

    case "install":
    case "status" : return hook(action, lang);
    default: throw new Error("prepare | commit | check | range | install | status");
  }
}

try {
  main();
} catch (error) {
  console.error(String(error));
  process.exitCode = 1;
}
