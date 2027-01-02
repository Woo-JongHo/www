/**
 * @verifies RESP-CHAT-MESSAGES-EXECUTION
 * @verifies RESP-CHAT-MESSAGES-PREVIEW
 */
import { describe, expect, spyOn, test } from "bun:test";
import { commandLogTokens, commandOutput, jsonTokens, shellTokens } from "../src/chat/model/command-preview";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readTestOutput } from "../src/platform/model/test-observation.mts";
import { summarizeTestRuns } from "../src/verification/requests";
import { CommandView } from "../src/chat/renderer/command-card";
import { ChatRowMemoryContext } from "../src/chat/renderer/chat-row-state";
import { project } from "../src/chat/model/projection";
import type { AppEvent } from "../src/shared";

function renderCommand(block: Extract<ReturnType<typeof project>["blocks"][number], { kind: "command" }>, open = true, raw = false) {
  const memory = new Map([[`command-card:${block.id}`, open], [`${block.id}:raw-output`, raw]]);
  return renderToStaticMarkup(createElement(ChatRowMemoryContext.Provider, { value: memory }, createElement(CommandView, { block })));
}

test("접힌 명령은 상태와 미리보기를 표시하고 펼친 뒤 전체 명령·경로·출력을 읽는다", () => {
  for (const output of ["", "짧은 출력", "긴 출력".repeat(2000)]) {
    const item = { id: "shell", type: "commandExecution", command: "git status\n다음 명령", cwd: "/프로젝트", status: "completed", exitCode: 0, aggregatedOutput: output };
    const block = project([{ seq: 1, at: "2026-11-13T00:00:00Z", kind: "notification", method: "item/completed", params: { item } }]).blocks[0];
    if (block?.kind !== "command") throw Error("명령 없음");
    const collapsed = renderCommand(block, false);
    expect(collapsed).toContain("git status");
    expect(collapsed).toContain("실행 종료");
    expect(collapsed).toContain('aria-expanded="false"');
    expect(collapsed.replace(/<[^>]+>/g, "")).toContain("다음 명령");
    expect(collapsed).toContain("command-command-sample");
    for (const hidden of ["/프로젝트", "command-details", "원문 복사"]) expect(collapsed).not.toContain(hidden);
    const expanded = renderCommand(block);
    for (const shown of ["다음 명령", "/프로젝트", output || "출력 없음"]) expect(expanded.replace(/<[^>]+>/g, "")).toContain(shown);
    expect(expanded).toContain('aria-expanded="true"');
  }
});

test("실패 명령은 상태와 종료 코드를 유지하며 기본 접힘과 개별 펼침을 구분한다", () => {
  const output = Array.from({ length: 11 }, (_, index) => `실패-${index}`).join("\n");
  const block = project([{ seq: 1, at: "2026-11-13T00:00:00Z", kind: "notification", method: "item/completed", params: { item: { id: "failed", type: "commandExecution", status: "failed", exitCode: 1, aggregatedOutput: output } } }]).blocks[0];
  if (block?.kind !== "command") throw Error("명령 없음");
  const render = (memory: Map<string, boolean>) => renderToStaticMarkup(createElement(ChatRowMemoryContext.Provider, { value: memory }, createElement(CommandView, { block })));
  const collapsed = render(new Map());
  expect(collapsed).toContain("종료 코드 1");
  expect(collapsed).toContain('aria-expanded="false"');
  expect(collapsed).toContain("command-output-sample");
  expect(collapsed).not.toContain("command-details");
  expect(render(new Map([[`command-card:${block.id}`, true]]))).toContain("실패-10");
});

test("접힌 카드도 셸·혼합 로그를 강조하고 보관 원문을 바꾸지 않는다", () => {
  const command = "node --version --trace-warnings";
  const output = "[ERROR] 검사 실패 {\"code\":42}\nplain output\n";
  const block = project([{ seq: 1, at: "2026-12-16T00:00:00Z", kind: "notification", method: "item/completed", params: {
    item: { id: "collapsed-highlight", type: "commandExecution", command, status: "failed", exitCode: 1, aggregatedOutput: output },
  } }]).blocks[0];
  if (block?.kind !== "command") throw Error("명령 없음");
  const html = renderCommand(block, false);
  expect(html).toContain('class="syntax-option">--version');
  expect(html).toContain('class="syntax-error">ERROR');
  expect(html).toContain('class="syntax-number">42');
  expect(shellTokens(command).map(token => token.text).join("")).toBe(command);
  expect(commandLogTokens(output).map(token => token.text).join("")).toBe(output);
});

test("실행 중 접힌 출력은 원문이고 종료 뒤 같은 출력은 강조한다", () => {
  const output = '[ERROR] still running {"code":42}\n';
  const block = project([{ seq: 1, at: "2026-12-16T00:00:00Z", kind: "notification", method: "item/completed", params: {
    item: { id: "live-output", type: "commandExecution", command: "node inspect", status: "completed", exitCode: 0, aggregatedOutput: output },
  } }]).blocks[0];
  if (block?.kind !== "command") throw Error("명령 없음");
  const live = renderCommand({ ...block, running: true }, false);
  expect(live).toContain('class="syntax-executable">node');
  expect(live).not.toContain('class="syntax-error">ERROR');
  expect(live).not.toContain('class="syntax-number">42');

  const settled = renderCommand(block, false);
  expect(settled).toContain('class="syntax-error">ERROR');
  expect(settled).toContain('class="syntax-number">42');
});

test("접힌 명령의 실행 중 JSON 출력은 파싱하지 않고 종료 후 강조한다", () => {
  const output = '{"runningPreview":42}';
  const block = project([{ seq: 1, at: "2026-12-16T00:00:00Z", kind: "notification", method: "item/completed", params: {
    item: { id: "json-output", type: "commandExecution", command: "node inspect", status: "completed", exitCode: 0, aggregatedOutput: output },
  } }]).blocks[0];
  if (block?.kind !== "command") throw Error("명령 없음");
  const parse = spyOn(JSON, "parse");
  try {
    expect(renderCommand({ ...block, running: true }, false)).toContain("runningPreview");
    expect(parse.mock.calls.some(([text]) => text === output)).toBe(false);
    expect(renderCommand(block, false)).toContain('class="syntax-number">42');
    expect(parse.mock.calls.some(([text]) => text === output)).toBe(true);
  } finally {
    parse.mockRestore();
  }
});

test("셸 실행 파일·옵션·경로·문자열과 여러 명령을 구분하면서 heredoc 원문을 보존한다", () => {
  const shell = "MODE=check ./tools/run --config src/config.json \"두 단어\" && node scripts/check.ts";
  const tokens = shellTokens(shell);
  expect(tokens).toContainEqual({ text: "./tools/run", kind: "executable" });
  expect(tokens).toContainEqual({ text: "--config", kind: "option" });
  expect(tokens).toContainEqual({ text: "src/config.json", kind: "path" });
  expect(tokens).toContainEqual({ text: "\"두 단어\"", kind: "string" });
  expect(tokens).toContainEqual({ text: "node", kind: "executable" });
  expect(tokens).toContainEqual({ text: "scripts/check.ts", kind: "path" });
  expect(tokens.map(token => token.text).join("")).toBe(shell);

  const heredoc = "cat <<'EOF'\n--not-an-option $value\nEOF\n";
  expect(shellTokens(heredoc).map(token => token.text).join("")).toBe(heredoc);
});

test("접힌 카드의 여러 줄 JSON은 키·문자열·숫자를 강조하고 공백을 보존한다", () => {
  const output = '{\n  "file": "src/app.ts",\n  "count": 42\n}\n';
  const tokens = commandLogTokens(output);
  expect(tokens).toContainEqual({ text: '"file"', kind: "key" });
  expect(tokens).toContainEqual({ text: '"src/app.ts"', kind: "string" });
  expect(tokens).toContainEqual({ text: "42", kind: "number" });
  expect(tokens.map(token => token.text).join("")).toBe(output);

  const block = project([{ seq: 1, at: "2026-12-16T00:00:00Z", kind: "notification", method: "item/completed", params: {
    item: { id: "collapsed-json", type: "commandExecution", command: "node inspect", status: "completed", exitCode: 0, aggregatedOutput: output },
  } }]).blocks[0];
  if (block?.kind !== "command") throw Error("명령 없음");
  const html = renderCommand(block, false);
  expect(html).toContain('class="syntax-key">&quot;file&quot;');
  expect(html).toContain('class="syntax-number">42');
});

test("HTML과 혼합 로그는 태그·스택·JSON을 색 토큰으로만 구분하며 CRLF와 엔티티를 보존한다", () => {
  const raw = '[ERROR] 검사 실패 {"code":42}\r\n    at check (test.ts:9:2)\r\n<img src=x onerror=alert(1)>&amp;\r\n';
  const tokens = commandLogTokens(raw);
  expect(tokens.map(({ text }) => text).join("")).toBe(raw);
  expect(tokens).toContainEqual({ text: "ERROR", kind: "error" });
  expect(tokens).toContainEqual({ text: "at check (test.ts:9:2)", kind: "option" });
  expect(tokens).toContainEqual({ text: "42", kind: "number" });
  expect(tokens).toContainEqual({ text: "<img src=x onerror=alert(1)>", kind: "key" });

  const block = project([{ seq: 1, at: "2026-11-13T00:00:00Z", kind: "notification", method: "item/completed", params: {
    item: { id: "raw-log", type: "commandExecution", status: "failed", exitCode: 42, aggregatedOutput: raw },
  } }]).blocks[0];
  if (block?.kind !== "command") throw Error("명령 없음");
  const highlighted = renderCommand(block);
  expect(highlighted).toContain("로그 · 구문 강조");
  expect(highlighted).toContain('class="syntax-option">at check');
  expect(highlighted).toContain("&lt;img src=x onerror=alert(1)&gt;");
  expect(highlighted).toContain("&amp;amp;");
  expect(highlighted).not.toContain("<img");
  const original = renderCommand(block, true, true);
  expect(original).not.toContain('class="syntax-option">at check');
  expect(original).toContain(raw.replaceAll('"', "&quot;").replace("<img src=x onerror=alert(1)>&amp;", "&lt;img src=x onerror=alert(1)&gt;&amp;amp;"));
});

test("짧은 원문 출력은 끝 개행과 들여쓰기를 그대로 표시한다", () => {
  const outputs = ["", "  한 줄\n", Array.from({ length: 10 }, (_, index) => `  줄 ${index}`).join("\n") + "\n", '{"value": 1}\n'];
  for (const [index, output] of outputs.entries()) {
    const block = project([{ seq: 1, at: "2026-11-13T00:00:00Z", kind: "notification", method: "item/completed", params: { item: { id: `short-${index}`, type: "commandExecution", status: "completed", exitCode: 0, aggregatedOutput: output } } }]).blocks[0];
    if (block?.kind !== "command") throw Error("명령 없음");
    const html = renderCommand(block, true, true);
    const content = html.match(/<pre[^>]*data-testid="command-preview"[^>]*>([\s\S]*?)<\/pre>/)?.[1];
    expect(content?.replaceAll("&quot;", '"')).toBe(output || "출력 없음");
    expect(html).toContain('aria-expanded="true"');
  }
});

test("명령별 펼침과 JSON 원문 선택은 서로 독립적이다", () => {
  const output = JSON.stringify(Object.fromEntries(Array.from({ length: 12 }, (_, index) => [`key${index}`, index])));
  const blocks = project(["first", "second"].map((id, index) => ({ seq: index + 1, at: "2026-11-13T00:00:00Z", kind: "notification" as const, method: "item/completed", params: { item: { id, type: "commandExecution", status: "completed", exitCode: 0, aggregatedOutput: output } } }))).blocks;
  const first = blocks[0];
  const second = blocks[1];
  if (first?.kind !== "command" || second?.kind !== "command") throw Error("명령 없음");
  const memory = new Map([[`command-card:${first.id}`, true], [`${second.id}:raw-output`, true]]);
  const render = (block: typeof first) => renderToStaticMarkup(createElement(ChatRowMemoryContext.Provider, { value: memory }, createElement(CommandView, { block })));
  const firstHtml = render(first);
  const secondHtml = render(second);
  expect(firstHtml )    .toContain("key11"               ) ;
  expect(firstHtml )    .toContain('aria-expanded="true"') ;
  expect(secondHtml).toContain('aria-expanded="false"');
  expect(secondHtml).not.toContain("command-details");
  memory.set(`command-card:${second.id}`, true);
  expect(render(second)).toContain('aria-pressed="true"');
});

test("원본 보관 한도 초과는 보관된 범위의 미리보기와 원본 줄 수 미확인으로 안내한다", () => {
  const output          = Array.from({ length: 10000 }, (_, index) => `  출력 ${index}`).join("\n")                                                                                                                                       ;
  const event: AppEvent = { seq: 1, at: "2026-11-13T00:00:00Z", kind: "notification", method: "item/completed", params: { item: { id: "large", type: "commandExecution", status: "completed", exitCode: 0, aggregatedOutput: output } } } ;
  const block           = project([event]).blocks[0]                                                                                                                                                                                      ;
  if (block?.kind !== "command") throw Error("명령 투영 없음");
  const html = renderCommand(block);
  expect(block.outputTruncated).toBe(true);
  expect(html).toContain("UTF-16 코드 단위");
  expect(html                 ).toContain("제거된 원본 줄 수는 미확인"    ) ;
  expect(html                 ).toContain("중간 줄에서 시작할 수 있습니다") ;
});

test("명령 거절과 턴 중단의 미확인 결과 문구를 구별한다", () => {
  for (const status of ["declined", "unknown"]) {
    const event: AppEvent = { seq: 1, at: "2026-11-13T00:00:00Z", kind: "notification", method: "item/completed", params: { item: { id: "stop", type: "commandExecution", status } } } ;
    const block           = project([event]).blocks[0]                                                                                                                                 ;
    if (block?.kind !== "command") throw Error("명령 투영 없음");
    if (status === "unknown") block.turnInterrupted = true;
    const html = renderToStaticMarkup(createElement(CommandView, { block }));
    expect(html).toContain(status === "declined" ? "거절" : "턴 중단 · 명령 종료 미확인");
  }
});


describe("명령 카드 구조화 출력", () => {
  test("숫자·중복 키·이스케이프 토큰을 바꾸지 않고 들여쓴다", () => {
    const raw = ' {"n":9007199254740993,"n":-0,"e":1e+09,"s":"\\u003cscript>\\n","a":[true,null,{},[]]}\n';
    const view = commandOutput(raw, false, false);
    expect(view.json                                              ).toBe     (true                                                ) ;
    expect(view.text                                              ).toContain('\n  "n": 9007199254740993,\n  "n": -0,'            ) ;
    expect(view.text                                              ).toContain('"e": 1e+09'                                        ) ;
    expect(view.text                                              ).toContain('"s": "\\u003cscript>\\n"'                          ) ;
    expect(JSON.parse(view.text)                                  ).toEqual  (JSON.parse(raw)                                     ) ;
    expect(jsonTokens(view.text).map(token => token.text).join('')).toBe     (view.text                                           ) ;
    expect(new Set(jsonTokens(view.text).map(token => token.kind))).toEqual  (new Set(['plain','key','number','string','literal'])) ;
  });
  test("일반 로그·NDJSON·스칼라·실시간·절단·깊이 제한은 원문 그대로다", () => {
    for (const raw of ['  log\n\tkeep', '{"a":', '{"a":1}\n{"b":2}', 'true', '"text"', '['.repeat(25)+'0'+']'.repeat(25), ' '.repeat(32768)+'{}']) {
      expect(commandOutput(raw, false, false)).toEqual({ text: raw, json: false, review: null });
    }
    for (const [running, truncated] of [[true,false],[false,true]]) {
      expect(commandOutput('{"a":1}', running, truncated)).toEqual({ text:'{"a":1}',json:false,review:null });
    }
  });
  test("검토 형태의 종료 출력만 판정을 보고하며 원문·프로세스 상태를 바꾸지 않는다", () => {
    for (const verdict of ['pass','fail','not_run'] as const) {
      const raw = JSON.stringify({id:'review-example',provider:'anthropic',model:'opus',verdict});
      expect(commandOutput(raw,false,false).review).toBe(verdict);
      expect(commandOutput(raw,true,false).review).toBeNull();
      const block = project([{seq:1,at:'2026-11-15T00:00:00Z',kind:'notification',method:'item/completed',params:{item:{id:'review',type:'commandExecution',command:'node --input-type=module -e \'test\'',status:'completed',exitCode:0,aggregatedOutput:raw}}}]).blocks[0];
      if (block?.kind !== 'command') throw Error('명령 없음');
      const html = renderCommand(block);
      expect(html        ).toContain('실행 종료'                                             ) ;
      expect(html        ).toContain('종료 코드 0'                                           ) ;
      expect(html        ).toContain({pass:'통과',fail:'수정 필요',not_run:'미실행'}[verdict]) ;
      expect(html        ).toContain('업무 완료를 보증하지 않습니다'                         ) ;
      expect(html        ).toContain('syntax-option'                                         ) ;
      expect(html        ).toContain('syntax-string'                                         ) ;
      expect(block.output).toBe     (raw                                                     ) ;
    }
    expect(commandOutput('{"verdict":"pass"}',false,false).review).toBeNull();
  });
  test("앞부분이 누락된 남은 JSON을 완전한 검토 판정으로 표시하지 않는다", () => {
    const raw = JSON.stringify({ id: "review-incomplete", provider: "openai", model: "terra", verdict: "pass" });
    const item = { id: "review", type: "commandExecution", command: "npm run check", status: "completed", exitCode: 0, aggregatedOutput: raw };
    const block = project([{ seq: 1, at: "2026-11-15T00:00:00Z", kind: "notification", method: "item/completed", params: { item } }]).blocks[0];
    if (block?.kind !== "command") throw Error("명령 없음");
    const html = renderCommand({ ...block, earlierOutputOmitted: true });
    expect(html).toContain("일부 출력은 보관 범위를 벗어났습니다.");
    expect(html).not.toContain("출력의 검토 판정");
    expect(html).not.toContain("JSON · 2칸 들여쓰기");
  });
  test("HTML은 텍스트로 이스케이프되고 명령 토큰은 원문을 보존한다", () => {
    const command = 'node --input-type=module -e \'console.log("<script>alert(1)</script>")\'';
    expect(shellTokens(command).map(token=>token.text).join('')).toBe(command);
    const block = project([{seq:1,at:'2026-11-15T00:00:00Z',kind:'notification',method:'item/completed',params:{item:{id:'xss',type:'commandExecution',command,status:'completed',exitCode:0,aggregatedOutput:'{"html":"<img src=x onerror=alert(1)>"}'}}}]).blocks[0];
    if (block?.kind !== 'command') throw Error('명령 없음');
    const html = renderCommand(block);
    expect(html).not.toContain('<script>' ) ;
    expect(html).not.toContain('<img'     ) ;
    expect(html)    .toContain('&lt;img'  ) ;
    expect(html)    .toContain('원문 보기') ;
    expect(html)    .toContain('원문 복사') ;
  });
});

test('JSON 정렬 팽창은 32768 표시 상한 안에서만 사용하고 보관 원문을 보존한다', () => {
  const raw = JSON.stringify(Array.from({length:7000},()=>0));
  expect(raw.length).toBeLessThan(32768);
  expect(commandOutput(raw,false,false)).toEqual({text:raw,json:false,review:null});
  const small = commandOutput(JSON.stringify({value:[1,2,3]}),false,false);
  expect(small.json).toBe(true);
  expect(small.text.length).toBeLessThanOrEqual(32768);
  const review = JSON.stringify({ id: "review-large", provider: "openai", model: "terra", verdict: "fail", data: Array(7000).fill(0) });
  expect(review.length).toBeLessThan(32768);
  expect(commandOutput(review, false, false)).toEqual({ text: review, json: false, review: "fail" });
  expect(commandOutput(review, false, true).review).toBeNull();
});

test("요청 개요는 결과가 없는 명령과 실제 0건 합계를 구분한다", () => {
  const full = readTestOutput(" 92 pass\n 0 fail\nRan 92 tests across 4 files. [15.95s]");
  const empty = readTestOutput("");
  expect(summarizeTestRuns([full, undefined, empty])).toBe("부분 결과 · 명령 2개 출력 미수집 · 테스트 결과 통과 92개 · 실패 0개");
  expect(summarizeTestRuns([undefined, empty])).toBe("테스트 결과 출력 미수집");
  expect(summarizeTestRuns([])).toBeUndefined();
  expect(summarizeTestRuns([full, { ...empty, summary: { passed: 0, failed: 0, skipped: 0, todo: 0, total: 0 } }]))
    .toBe("테스트 결과 통과 92개 · 실패 0개");
});

test("셸 래퍼 안의 명령과 혼합 출력을 접힌 카드와 상세에서 강조한다", () => {
  const command = `/bin/zsh -lc "git diff --stat src/app.ts; sed -n '1,8p' build.ts | head -3"`;
  const output = [
    " 59 expect() calls", "Ran 8 tests across 1 file. [264.00ms]",
    " src/app.ts | 12 +++--", " 1 file changed, 3 insertions(+), 2 deletions(-)",
    "  const snapshot = generateArchitecture(root);", '  if (snapshot.errors) throw new Error("중단");',
    "  // 원문 보존", " 0 fail", " 3 pass", "WARN: 확인", "@@ -1 +1 @@", "+new", "-old", "",
  ].join("\r\n");
  const item  = { id: "mixed", type: "commandExecution", command, status: "completed", exitCode: 0, aggregatedOutput: output }                ;
  const block = project([{ seq: 1, at: "2027-01-02T00:00:00Z", kind: "notification", method: "item/completed", params: { item } }]).blocks[0] ;
  if (block?.kind !== "command") throw Error("명령 없음");
  for (const open of [false, true]) {
    const html = renderCommand(block, open);
    for (const [kind, text] of [
      ["muted", "/bin/zsh -lc"], ["executable", "git"], ["option", "--stat"], ["executable", "head"],
      ["path", "src/app.ts"], ["number", "59"], ["duration", "264.00ms"], ["success", "+++"],
      ["error", "--"], ["keyword", "const"], ["function", "generateArchitecture"], ["comment", "// 원문 보존"],
      ["success", "0 fail"], ["success", "3 pass"], ["warning", "WARN"], ["success", "+new"], ["error", "-old"],
    ]) expect(html).toContain('class="syntax-' + kind + '">' + text);
  }
  expect(shellTokens(command).map(t => t.text).join("")    )    .toBe     (command         ) ;
  expect(commandLogTokens(output).map(t => t.text).join(""))    .toBe     (output          ) ;
  expect(renderCommand(block, true, true)                  ).not.toContain("syntax-keyword") ;
});

test("따옴표와 불완전한 셸 입력, 코드와 일반 문장을 손실 없이 구분한다", () => {
  for (const cmd of ["bash -c 'echo a && npm test'", '/bin/zsh -lc "echo 미완성', "echo 'git diff --stat'", "sh -c 'ls'\n"]) {
    expect(shellTokens(cmd).map(t => t.text).join("")).toBe(cmd);
  }
  expect(shellTokens("echo 'git diff --stat'")        ).toContainEqual({ kind: "string", text: "'git diff --stat'" }) ;
  expect(commandLogTokens("일반 메시지 123")          ).toEqual       ([{ kind: "plain", text: "일반 메시지 123" }] ) ;
  expect(commandLogTokens('const message = "2 fail";')).toContainEqual({ kind: "string", text: '"2 fail"' }         ) ;
  expect(commandLogTokens("2 fail")                   ).toContainEqual({ kind: "error", text: "2 fail" }            ) ;
  expect(commandLogTokens('print("hello")')           ).toContainEqual({ kind: "function", text: "print" }          ) ;
});

test("일반 로그의 기호와 셸 줄 연속을 변경 줄이나 명령으로 오인하지 않는다", () => {
  const log = commandLogTokens("+ warning: failed\n- Connection refused");
  expect(log.some(token => token.kind === "success")).toBe          (false                                ) ;
  expect(log                                        ).toContainEqual({ kind: "warning", text: "warning" } ) ;
  expect(shellTokens("echo hello\\\nworld")         ).toContainEqual({ kind: "plain", text: "world" }     ) ;
  expect(shellTokens("echo hello\nworld")           ).toContainEqual({ kind: "executable", text: "world" }) ;
});
