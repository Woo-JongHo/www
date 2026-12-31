#!/usr/bin/env node
// 실제 Electron 화면·IPC·stdio와 디스크를 유지한 재시작을 검증한다. 모델은 합성 fixture다.
import { createPressPrompt } from "./verification/prompt-key.ts";
import { execFileSync, spawn, type ChildProcess } from "node:child_process";
import { createHash } from "node:crypto";
import { promises as fs } from "node:fs";
import { createServer } from "node:net";
import { createServer as createHttpServer } from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { cleanVerificationCaches, stopVerificationApp } from "./evidence-retention.ts";
import { seedProbeProjects } from "./verification/project-catalog-fixture.ts";
import { openWork, setCurrentTask, setDecompositionPlan, verifyWork } from "./workflow/work.ts";
import { assertPreviewBuiltSource, buildInfo } from "./release.ts";

type Data = Record<string, unknown>;
const object    = (value: unknown): Data => value && typeof value === "object" && !Array.isArray(value) ? value as Data : {} ;
const root      = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")                                           ;
const directory = await fs.mkdtemp(path.join(root, ".www/evidence/chat-ui-"))                                                ;
const workspace = path.join(directory, "workspace")                                                                          ;
const profile     = path.join(directory, "profile")                                                                            ;
const nativeSlash = process.argv.includes("--native-slash");
const nativeSteer = process.argv.includes("--native-steer");
const nativeTurnSummary = process.argv.includes("--native-turn-summary");
const fixtureTurnSummary = process.argv.includes("--fixture-turn-summary");
const nativeProbe = nativeSlash || nativeSteer || nativeTurnSummary;
const linkWindowProbe = process.argv.includes("--chat-link-window-only");
const linkProbeHtmlName = "비교 시안 #100%20.html";
let linkProbeUrl = "";
let releaseSlowLink: (() => void) | undefined;
let linkServer: ReturnType<typeof createHttpServer> | null = null;
const workVerificationProbe = process.argv.includes("--work-verification-only");
const workPanelProbe = workVerificationProbe || process.argv.includes("--work-panel-only");
await fs.mkdir(workspace);
const checks  : string[] = []                                                                      ;
const metrics : Data[]   = []                                                                      ;
const pause              = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)) ;

const reviewOutput = '{"id":"review-readable","provider":"anthropic","model":"opus","verdict":"not_run","readOnly":true,"execution":{"exitCode":1,"error":null},"large":9007199254740993,"path":"' + 'long-path/'.repeat(70) + '","findings":[]}\n';
const gjcPath = "/workspaces/path/segment/";
const gjcCommand = [
  "python3 - <<'PY'",
  "# 한국어 " + gjcPath.repeat(5),
  ...Array.from({ length: 5 }, (_, index) => "# 명령 " + (index + 2)),
  "for i in range(1, 19): print(f'출력 {i:02} ' + ('/workspaces/path/segment/' * 6 if i in (11, 18) else '- ok'))",
  "raise SystemExit(7)",
  "PY",
].join("\n");
const gjcOutput = Array.from({ length: 18 }, (_, index) => {
  const line = index + 1;
  const value = line === 11 || line === 18 ? gjcPath.repeat(6) : "- ok";
  return `출력 ${String(line).padStart(2, "0")} ${value}\n`;
}).join("") + "\n".repeat(10) + " \t\n";

const mixedCommand = Array.from({ length: 20 }, () => "printf mixed").join("\n");
const bashCommand = "git status --short\n    git log --oneline -1\nprintf '%s\\n' " + "x".repeat(1000);
const promptCommand = "git status --short\r\n7z l archive.zip\r\necho `date`";
const promptParagraph = "dev@workstation MINGW64 ~/www\r\n$ " + promptCommand.replaceAll("\r\n", "\r\n$ ");
const mixedOutput = [
  '[ERROR] 변환 실패 {"code":42}',
  '    at convert (test.ts:9:2)',
  '<img src="/verify-cannot-load.png" onerror="window.__commandOutputExecuted=1">&amp;',
  '긴 출력 ' + 'data-'.repeat(1300),
].join("\r\n") + "\r\n";

async function seedHistory() {
  const output    = Array.from({ length: 11 }, (_, index) => `    명령 출력 ${index + 1}`).join("\n")                                                                                                      ;
  const wideTable = "| " + Array.from({ length: 24 }, (_, index) => `열 ${index + 1}`).join(" | ") + " |\n| " + Array(24).fill("---").join(" | ") + " |\n| " + Array(24).fill("값").join(" | ") + " |\n\n" ;

  const answer = "## 저장된 답변\n\n**이어갈 작업**을 확인했습니다. [검증 문서](https://example.com/verification) [**강조 링크**](https://example.com/emphasis)\n\n| 항목 | 상태 |\n| --- | --- |\n| 저장 | 완료 |\n\n" + wideTable + "```ts\n    const saved = true;\n" + "    // 긴 코드 " + "x".repeat(1200) + "\n```\n\n[긴 URL](https://example.com/" + "path".repeat(400) + ")\n\nhttps://example.com/" + "long".repeat(400) + "\n\n" + Array.from({ length: 35 }, (_, index) => `기록 문단 ${index}\n\n`).join("") + "마지막 문장 접근 확인.";

  const workFlow = process.argv.includes("--work-flow-only") || process.argv.includes("--activity-sidebar-only");
  await fs.writeFile(path.join(workspace, "fixture-history.json"), JSON.stringify({
    "history-a": [{ id: "saved-turn-a", status: "completed", items: [
      ...((process.argv.includes("--performance-only") || process.argv.includes("--editing-layout-only")) ? Array.from({length:60}, (_, index) => ({id:`perf-${index}`,type:"commandExecution",command:`printf performance-${index}`,cwd:workspace,status:"completed",exitCode:0,aggregatedOutput:JSON.stringify({index,output:"기록 ".repeat(7500)})})) : []),
      {
        id: "saved-user", type: "userMessage",
        content: [{ type: "text", text: "저장된 작업 요청" }]
      },
      {
        id: "saved-summary", type: "reasoning",
        summary: ["공개 요약입니다."], content: ["PRIVATE_REASONING_DO_NOT_RENDER"]
      },
      {
        id: "saved-command", type: "commandExecution", command: "printf saved", cwd: workspace,
        status: "completed", exitCode: 0, aggregatedOutput: output
      },
      {
        id: "failed-command", type: "commandExecution", command: "printf failed", cwd: workspace,
        status: "failed", exitCode: 1, aggregatedOutput: "    실패한 출력\n    오류 확인"
      },
      {
        id: "truncated-command", type: "commandExecution", command: "printf truncated", cwd: workspace,
        status: "failed", exitCode: 1, aggregatedOutput: Array.from({ length: 5000 }, (_, index) => `    긴 출력 ${index + 1}`).join("\n")
      },
      ...(process.argv.includes("--command-cards") ? [{
        id: "mixed-command", type: "commandExecution", command: mixedCommand, cwd: workspace,
        status: "failed", exitCode: 42, aggregatedOutput: mixedOutput,
      }, {
        id: "gjc-reference", type: "commandExecution", command: gjcCommand, cwd: workspace,
        status: "failed", exitCode: 7, aggregatedOutput: gjcOutput,
      }] : []),
      {
        id: "auto-transition-command", type: "commandExecution", command: "printf auto-transition", cwd: workspace,
        status: "completed", exitCode: 0, aggregatedOutput: "자동 상태 전환 확인"
      },
      {
        id: "review-readable", type: "commandExecution", command: "node --input-type=module -e '" + "console.log(review);".repeat(30) + "'", cwd: workspace,
        status: "completed", exitCode: 0, aggregatedOutput: reviewOutput
      },
      {
        id: "saved-answer", type: "agentMessage",
        phase: "final_answer", text: linkWindowProbe
          ? `## 링크 검증\n\n[웹 문서](${linkProbeUrl}) [HTML 문서](<${path.join(workspace, linkProbeHtmlName)}>) [PNG 이미지](${path.join(workspace, "safe.png")}) [없는 파일](${path.join(workspace, "missing.html")}) [상대 경로](./safe.html)\n\n` + "읽기 위치 보존 문단입니다.\n\n".repeat(100)
          : process.argv.includes("--bash-reading-only")
          ? answer + "\n\n### 셸 명령\n\n```bash\n" + bashCommand + "\n```\n\n" +
            promptParagraph +
            "\n\n문장 속 `git status`는 인라인 코드로 읽습니다.\n\n$ 100.00은 비용입니다.\n\n$ git is a version control system.\n$ cat is a pet."
          : answer + (process.argv.includes("--chat-panels-only") ? "\n\n" + "긴 문단의 현재 읽는 줄을 확인합니다. ".repeat(180) + Array.from({ length: 35 }, (_, index) => `\n\n후속 문단 ${index}`).join("") : "")
      }
    ] }],
    "history-b": [{ id: "saved-turn-b", status: "completed", items: [
      ...(workFlow ? [
        {
          id: "b-user", type: "userMessage",
          content: [{ type: "text", text: "두 번째 저장 요청" }]
        },
        {
          id: "b-summary", type: "agentMessage", phase: "commentary",
          text: "공개 설명을 남겼습니다."
        },
        {
          id: "b-command", type: "commandExecution", command: "npm run typecheck", cwd: workspace,
          status: "completed", exitCode: 0, aggregatedOutput: output
        },
        {
          id: "b-files", type: "fileChange", status: "completed",
          changes: [{ path: "src/sample.ts", diff: "const checked = true;" }]
        }
      ] : []),
      {
        id: "b-answer", type: "agentMessage", phase: "final_answer",
        text: (workFlow ? "1. **한 일** — 두 번째 저장 대화" : "두 번째 저장 대화") + "\n\n[웹 문서](https://example.com/www-answer-guide)\n\n[로컬 파일](file:///workspace/sample.txt)" +
          (workFlow ? "\n\n" + "긴 최종 답변.\n\n".repeat(60) : ""),
      }
    ] }],
    ...(workFlow ? {
      "history-c": [{ id: "saved-turn-c", status: "completed", items: [
        { id: "c-user", type: "userMessage", content: [{ type: "text", text: "답변이 없는 저장 요청" }] }
      ] }]
    } : {})
  }));
}

async function freePort(): Promise<number> {
  const server = createServer();
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (!address || typeof address === "string") throw Error("검사용 포트가 없습니다.");
  const port = address.port;
  await new Promise<void>((resolve) => server.close(() => resolve()));
  return port;
}

async function resolveNativeExecutable() {
  const selected = execFileSync("/usr/bin/which", ["codex"], { encoding: "utf8" }).trim();
  const executable = await fs.realpath(selected);
  const version = execFileSync(executable, ["--version"], { encoding: "utf8", timeout: 10_000 }).trim();
  if (!/^codex-cli \d+\.\d+\.\d+/.test(version)) throw new Error("Native 검증에 사용할 Codex CLI 버전을 확인하지 못했습니다.");
  return { selected, executable, version };
}

if (nativeProbe && process.argv.includes("--transition-overflow-only")) throw Error("대화 전환 한도 검사는 합성 Native 전용입니다.");
const nativeExecutable = nativeProbe ? await resolveNativeExecutable() : null;
if (nativeExecutable) await fs.writeFile(path.join(directory, "native-executable.json"), JSON.stringify(nativeExecutable, null, 2));

async function externalLinkProbe(round: number): Promise<string> {
  const appRoot = path.join(directory, "external-link-probe");
  await fs.mkdir(appRoot, { recursive: true });
  await fs.writeFile(path.join(appRoot, "package.json"), JSON.stringify({ name: "www", main: "main.cjs" }));
  await fs.writeFile(path.join(appRoot, "main.cjs"), `
    const { app, shell } = require("electron");
    const { appendFileSync } = require("node:fs");
    app.getAppPath = () => ${JSON.stringify(root)};
    shell.openExternal = async url => appendFileSync(${JSON.stringify(path.join(directory, "external-links-" + round + ".jsonl"))}, JSON.stringify(url) + "\\n");
    require(${JSON.stringify(path.join(root, "dist/main.js"))});
  `);
  return appRoot;
}

async function start(round: number, selectedWorkspace = workspace) {
  const callsBefore = await fs.readFile(path.join(selectedWorkspace, "fixture-calls.jsonl"), "utf8").catch(() => "");

  const port   = await freePort()                                                          ;
  const stdout = await fs.open(path.join(directory, "electron-" + round + ".stdout"), "w") ;
  const stderr = await fs.open(path.join(directory, "electron-" + round + ".stderr"), "w") ;
  const env    = { ...process.env }                                                        ;
  delete env.ELECTRON_RUN_AS_NODE;
  env.WWW_CODEX_BIN = nativeExecutable?.executable ?? path.join(root, "test/fixtures/chat-ui-app-server.ts");
  const binary = path.join(root, "node_modules/electron/dist/Electron.app/Contents/MacOS/Electron");
  const appRoot = workPanelProbe ? workspace : (process.argv.includes("--reading-colors-only") || linkWindowProbe) ? await externalLinkProbe(round) : root;
  const child: ChildProcess = spawn(binary, [appRoot, "--remote-debugging-port=" + port, "--user-data-dir=" + profile], {
    cwd: root, stdio: ["ignore", stdout.fd, stderr.fd],
    env: { ...env, WWW_PROBE_SHOW_WINDOW: process.argv.includes("--performance-only") ? "1" : "0", WWW_PROBE_PATH: path.join(directory, "disabled-probe.json"), WWW_NATIVE_PROBE: "1", WWW_PROBE_WORKSPACE: selectedWorkspace, WWW_CODEX_BIN: nativeExecutable?.executable ?? path.join(root, "test/fixtures/chat-ui-app-server.ts"), WWW_PROBE_NATIVE_REPORTS: "0" }
  });
  let ws: WebSocket | null = null;
  const terminate = async () => {
    ws?.close();
    try { await stopVerificationApp(child); }
    finally { await Promise.all([stdout.close(), stderr.close()]); }
  };
  try {
    const deadline = Date.now() + 25_000 ;
    let endpoint   = ""                  ;
    while (!endpoint && Date.now() < deadline) {
      if (child.exitCode !== null) throw Error("Electron 조기 종료: " + child.exitCode);
      try {
        const value: unknown = await (await fetch("http://127.0.0.1:" + port + "/json/list")).json();
        if (Array.isArray(value)) {
          const target = value.map(object).find((entry) => entry.type === "page");
          if (target && typeof target.webSocketDebuggerUrl === "string") endpoint = target.webSocketDebuggerUrl;
        }
      } catch {}
      if (!endpoint) await pause(60);
    }
    if (!endpoint) throw Error("Electron debugger 연결 제한 시간");
    const socket = new WebSocket(endpoint);
    ws = socket;
    await new Promise<void>((resolve, reject) => { socket.addEventListener("open", () => resolve(), { once: true }); socket.addEventListener("error", () => reject(Error("debugger WebSocket 오류")), { once: true }); });
    let nextId    = 0                                                                                                                      ;
    const pending = new Map<number, { resolve(value: unknown): void; reject(error: Error): void; timer: ReturnType<typeof setTimeout> }>() ;
    socket.addEventListener("message", (event) => {
      const message = object(JSON.parse(String(event.data)));
      if (typeof message.id !== "number") return;
      const waiting = pending.get(message.id);
      if (!waiting) return;
      pending.delete(message.id);
      clearTimeout(waiting.timer);
      if (message.error) waiting.reject(Error(JSON.stringify(message.error)));
      else waiting.resolve(message.result);
    });
    const command = (method: string, params: Data = {}): Promise<unknown> => new Promise((resolve, reject) => {
      const id    = ++nextId                                                                                     ;
      const timer = setTimeout(() => { pending.delete(id); reject(Error("CDP 제한 시간: " + method)); }, 12_000) ;
      pending.set(id, { resolve, reject, timer });
      socket.send(JSON.stringify({ id, method, params }));
    });
    const evaluate = async (expression: string): Promise<unknown> => {
      const result = object(await command("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true, userGesture: true }));
      if (result.exceptionDetails) throw Error(JSON.stringify(result.exceptionDetails));
      return object(result.result).value;
    };
    const wait = async (expression: string, label: string, timeoutMs = 20_000, retryResourceTransition = false) => {
      const until     = Date.now() + timeoutMs                                                                                                  ;
      const transient = [
        "대화를 전환하고 있습니다. 리소스 조회를 다시 시도해 주세요.",
        "프로젝트 선택이 변경됐습니다. 다시 시도해 주세요.",
      ].map(message => `Error invoking remote method 'activity:resources': Error: ${message}`);
      const predicate = retryResourceTransition
        ? "(async()=>{try{return Boolean(await (" + expression + "));}catch(error){if(error instanceof Error && " + JSON.stringify(transient) + ".includes(error.message))return false;throw error;}})()"
        : "(async()=>Boolean(await (" + expression + ")))()";
      while (Date.now() < until) {
        if (await evaluate(predicate)) { checks.push(label); return; }
        await pause(40);
      }
      throw Error("화면 조건 실패: " + label + " / " + String(await evaluate("document.body.innerText")));
    };
    const pressPrompt = createPressPrompt(evaluate, command);
    const click = async (selector: string) => {
      await evaluate("(() => { const selector=" + JSON.stringify(selector) + "; const node=document.querySelector(selector); if(!(node instanceof HTMLElement))throw Error('요소 없음: '+selector); if(node instanceof HTMLButtonElement && node.disabled)throw Error('비활성 요소: '+selector); node.click(); })()");
    };
    const input = async (value: string) => {
      await evaluate("(() => { const node=document.querySelector('[data-testid=\"prompt-input\"]'); const setter=Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set; setter.call(node," + JSON.stringify(value) + "); node.dispatchEvent(new Event('input',{bubbles:true})); })()");
      await wait("document.querySelector('[data-testid=\"prompt-input\"]').value===" + JSON.stringify(value), "입력 반영");
    };
    const removeFirstImage = async () => {
      await evaluate("document.querySelector('[data-testid=chat-attachment]').focus()");
      await command("Input.dispatchKeyEvent", { type: "keyDown", key: "Delete", code: "Delete", windowsVirtualKeyCode: 46 });
      await command("Input.dispatchKeyEvent", { type: "keyUp", key: "Delete", code: "Delete", windowsVirtualKeyCode: 46 });
    };
    const screenshot = async (name: string, selector?: string) => {
      const clip = selector ? await evaluate(`(() => {
        const {x,y,width,height}=document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect();
        return {x,y,width,height,scale:1};
      })()`) : undefined;
      const result = object(await command("Page.captureScreenshot", { format: "png", ...(clip ? {clip} : {}) }));
      if (typeof result.data !== "string") throw Error("화면 캡처가 없습니다.");
      await fs.writeFile(path.join(directory, name + ".png"), Buffer.from(result.data, "base64"));
    };
    const measureNavigation = async (label: string) => {
      const measurement = object(await evaluate(`(() => {
        const sidebar = document.querySelector('.sidebar').getBoundingClientRect();
        const failures = [];
        const rows = Array.from(document.querySelectorAll('.sidebar .srow, .sidebar .srow>*, .workspace-nav button')).map(node => {
          const rect = node.getBoundingClientRect();
          if (rect.width > 0 && (rect.left < sidebar.left - 1 || rect.right > sidebar.right + 1)) failures.push(node.className || node.tagName);
          return { className: node.className, left: rect.left, right: rect.right };
        });
        return { sidebar: { left: sidebar.left, right: sidebar.right }, rows, failures };
      })()`));
      metrics.push({ label, ...measurement });
      if (!Array.isArray(measurement.failures) || measurement.failures.length) throw Error("탐색 행이 사이드바 밖으로 침범했습니다: " + JSON.stringify(measurement));
      checks.push(label + " 선택행·아이콘·탐색 배경의 지역 경계 보전");
    };
    const measureLayout = async (label: string) => {
      await measureNavigation(label);
      const measurement = object(await evaluate(`(() => {
        const failures = [];
        const dimensions = (node) => {
          const rect = node.getBoundingClientRect();
          return { top: rect.top, bottom: rect.bottom, left: rect.left, right: rect.right,
            width: rect.width, height: rect.height, clientWidth: node.clientWidth,
            clientHeight: node.clientHeight, scrollWidth: node.scrollWidth,
            scrollHeight: node.scrollHeight, scrollTop: node.scrollTop, scrollLeft: node.scrollLeft,
            overflowX: getComputedStyle(node).overflowX, overflowY: getComputedStyle(node).overflowY };
        };
        const visible = (rect) => rect.width > 0 && rect.height > 0 && rect.top >= 0 && rect.left >= 0 && rect.bottom <= innerHeight && rect.right <= innerWidth;
        const documentSize = dimensions(document.documentElement);
        const bodySize = dimensions(document.body);
        if (documentSize.scrollWidth > innerWidth || documentSize.scrollHeight > innerHeight) failures.push('documentElement 전체 넘침');
        if (bodySize.scrollWidth > innerWidth || bodySize.scrollHeight > innerHeight) failures.push('body 전체 넘침');
        const result = { viewport: { width: innerWidth, height: innerHeight }, documentElement: documentSize, body: bodySize, failures };
        for (const [key, selector] of [['root', '#root'], ['footer', 'footer.status'], ['compose', '.compose'], ['transcript', '.transcript']]) {
          const node = document.querySelector(selector);
          if (!node) { failures.push(selector + ' 없음'); continue; }
          const size = dimensions(node);
          result[key] = size;
          if (!visible(size)) failures.push(selector + ' 가시 범위 이탈');
          if (key === 'transcript') {
            result.transcriptAncestors = [];
            for (let ancestor = node.parentElement; ancestor; ancestor = ancestor.parentElement) {
              result.transcriptAncestors.push({ tag: ancestor.tagName, className: ancestor.className, ...dimensions(ancestor) });
            }
            const surfaces = node.closest('.session-surfaces');
            if (surfaces && (surfaces.scrollTop !== 0 || surfaces.scrollLeft !== 0)) failures.push('탭 표면 전체 스크롤');
            const original = node.scrollTop;
            node.scrollTop = 0;
            const from = node.scrollTop;
            node.scrollTop = Math.min(64, node.scrollHeight - node.clientHeight);
            const to = node.scrollTop;
            node.scrollTop = original;
            result.transcriptMovement = { from, to, restored: node.scrollTop };
            if (size.scrollHeight <= size.clientHeight || to <= from) failures.push('transcript 내부 세로 스크롤 불가');
          }
        }
        if (result.transcript && result.compose && result.transcript.bottom > result.compose.top + 1) failures.push('transcript와 compose 겹침');
        for (const [key, node] of [['code', document.querySelector('.chat-code pre')], ['table', Array.from(document.querySelectorAll('.chat-markdown table')).at(-1)]]) {
          if (!node) { failures.push(key + ' 없음'); continue; }
          const size = dimensions(node);
          const original = node.scrollLeft;
          node.scrollLeft = 0;
          const from = node.scrollLeft;
          node.scrollLeft = Math.min(64, node.scrollWidth - node.clientWidth);
          const to = node.scrollLeft;
          node.scrollLeft = original;
          result[key] = { ...size, movement: { from, to, restored: node.scrollLeft } };
          if (key==='table' && (size.clientWidth<=0 || size.scrollWidth<=size.clientWidth || to<=from || !['auto','scroll'].includes(size.overflowX))) failures.push('table 가로 이동 불가');
          if(key==='code' && (size.scrollWidth>size.clientWidth+1 || size.overflowY==='auto' || size.overflowY==='scroll')) failures.push('code 독립 스크롤 또는 넘침');
        }
        return result;
      })()`));
      metrics.push({ label, ...measurement });
      return measurement;
    };
    await command("Emulation.setFocusEmulationEnabled", { enabled: true });
    const projectEntry = workPanelProbe ? ".home-www" : '.home-project-entry[title=' + JSON.stringify(await fs.realpath(selectedWorkspace)) + ']';
    await wait("document.querySelector('[data-testid=\"global-dashboard-nav\"]')", "프로젝트 선택 전 시작 화면");
    if (workPanelProbe) await wait("document.querySelector('.home-www:not(:disabled)')", "격리 WWW 프로젝트 선택 가능");
    await click('[data-testid="global-dashboard-nav"]');
    await wait(`document.querySelector('[data-testid="view-page"]') && document.querySelector(${JSON.stringify(projectEntry)})`, "프로젝트 선택 전 전체 보기");
    if (round === 1) {
      const blocked = await evaluate(`(async () => {
        const selected = await window.www.workspace();
        const before = await window.www.listProjects(selected);
        try { await window.www.switchProject(selected, ${JSON.stringify(directory)}); }
        catch (error) {
          const current = await window.www.workspace();
          const after = await window.www.listProjects(current);
          return String(error).includes('등록된 프로젝트가 없습니다')
            && current.workspaceKey === selected.workspaceKey && current.selectionEpoch === selected.selectionEpoch
            && JSON.stringify(before) === JSON.stringify(after) && !('chooseWorkspace' in window.www);
        }
        return false;
      })()`);
      if (!blocked) throw Error("미등록 폴더의 프로젝트 선택 또는 등록을 차단하지 못했습니다.");
      checks.push("미등록 폴더 요청 거부 뒤 선택과 SQLite 프로젝트 목록 보존");
    }
    await pause(250);
    const callsAtHome = await fs.readFile(path.join(selectedWorkspace, "fixture-calls.jsonl"), "utf8").catch(() => "");
    if (callsAtHome !== callsBefore) throw Error("프로젝트 선택 전 Native 호출이 발생했습니다.");
    checks.push("전체 보기에서 Native 자동 실행 없음");
    await screenshot("home-" + round);
    await click(projectEntry);
    await wait("document.querySelector('[data-testid=\"target-dashboard\"]')", "현재 프로젝트 대시보드 진입");
    await click('[data-testid="chat-nav"]');
    if (!nativeProbe) await wait("document.querySelector('[data-thread-id=\"history-a\"]')", "프로젝트 저장 대화 목록");
    const toggleMonitor = async () => { const opened = await evaluate("!document.querySelector('[data-testid=\"session-monitoring\"]').hidden"); await click(opened ? '[data-testid="chat-nav"]' : '[data-testid="monitoring-nav"]'); };
    return { command, evaluate, wait, click, pressPrompt, removeFirstImage, input, screenshot, measureLayout, measureNavigation, terminate, toggleMonitor, port };
  } catch (error) { await terminate(); throw error; }
}

// AppEvent를 주입하지 않고 실제 버튼·preload IPC·fixture stdio로만 경계를 만든다.
// 실제 앱을 종료하지 않고 유휴 자식만 교체해 자동 복원과 사용자의 명시적 재선택을 구분한다.
async function verifyTransitionOverflow(session: Awaited<ReturnType<typeof start>>) {
  const count = async (method: string) => {
    const calls = await fs.readFile(path.join(workspace, "fixture-calls.jsonl"), "utf8");
    return calls.trim().split("\n").filter(line => object(JSON.parse(line)).method === method).length;
  };
  const row = '[data-testid="conversation-item"][data-thread-id="history-a"]';
  await session.click(row);
  await session.wait("document.querySelector('.transcript')?.textContent.includes('이어갈 작업') && !document.querySelector('[data-testid=new-conversation]').disabled", "이전 대화 복원");
  await session.input("경계 유휴 종료 준비");
  await session.pressPrompt("Enter");
  await session.wait(`(async () => {
    const selected = await window.www.workspace();
    const events = await window.www.events(selected);
    return events.some(event => event.method === 'transport/closed') && !document.querySelector('[data-testid=new-conversation]').disabled;
  })()`, "유휴 연결 종료");
  const starts = await count("turn/start");
  await fs.writeFile(path.join(workspace, "fixture-overflow-once"), "armed");
  await session.input("경계 유휴 종료 후 이어가기");
  await session.pressPrompt("Enter");
  await session.wait("document.body.innerText.includes('보관 한도')", "사건 2,001건 입력 후 명시적 복원 안내");
  if (await count("turn/start") !== starts) throw Error("사건 한도 초과 직후 요청이 전송됐습니다.");
  const reads = await count("thread/read");
  await session.click(row);
  await session.wait("!document.body.innerText.includes('보관 한도') && !document.querySelector('[data-testid=new-conversation]').disabled && document.querySelector('.transcript')?.textContent.includes('경계 유휴 종료 이전 답변')", "같은 대화 버튼으로 복원");
  if (await count("thread/read") !== reads + 1) throw Error("재선택 시 같은 대화를 한 번만 읽어야 합니다.");
  if (await count("turn/start") !== starts) throw Error("복원 중 자동으로 재전송했습니다.");
  await session.wait("document.querySelector('[data-testid=prompt-input]')?.value === '경계 유휴 종료 후 이어가기'", "수동 복원 뒤 초안 유지");
  await session.pressPrompt("Enter");
  await session.wait("document.querySelector('.transcript')?.textContent.includes('경계 재연결 후속 답변') && !document.querySelector('[data-testid=new-conversation]').disabled", "명시적 재전송 뒤 후속 답변과 턴 종료");
  if (await count("turn/start") !== starts + 1) throw Error("명시적 재전송 횟수가 다릅니다.");
  checks.push("한도 초과와 재선택 중 전송 없음, 사용자가 다시 보낸 요청만 한 번 접수");
}


async function verifyNativeBoundaries(session: Awaited<ReturnType<typeof start>>) {
  const readCalls = async () => (await fs.readFile(path.join(workspace, "fixture-calls.jsonl"), "utf8")).trim().split("\n").map((line) => object(JSON.parse(line)));
  const readEvents = async () => {
    const events = await session.evaluate("(async()=>{const selected=await window.www.workspace();return window.www.events(selected);})()");
    if (!Array.isArray(events)) throw Error("실제 IPC 사건 배열이 없습니다.");
    return events.map(object);
  };
  const submit = async (prompt: string) => {
    const monitored = await session.evaluate("!document.querySelector('[data-testid=\"session-monitoring\"]').hidden");
    if (monitored) await session.click('[data-testid="chat-nav"]');
    await session.input(prompt); await session.pressPrompt("Enter");
    if (monitored) await session.click('[data-testid="monitoring-nav"]');
  }                                                                                                                                                                                                                                                 ;
  const idle            = (label: string) => session.wait("!document.querySelector('[data-testid=\"new-conversation\"]').disabled && !document.querySelector('[data-testid=prompt-input][data-working=true]')", label)                                                                                                                                                                              ;
  const visibleApproval = (command: string) => `(() => { const cards=Array.from(document.querySelectorAll('.approval.open')); const button=cards[0]?.querySelector('[data-decision="accept"]'); return cards.length===1 && cards[0].innerText.includes(${JSON.stringify(command)}) && button instanceof HTMLButtonElement && !button.disabled && button.getClientRects().length>0; })()` ;
  const approval = async (command: string) => {
    await session.wait(visibleApproval(command), command + "은 실제 main이 허용한 승인 버튼 표시");
    const event = (await readEvents()).reverse().find((event) => event.kind === "request" && event.supported === true && object(event.params).command === command);
    if (!event || typeof event.approvalToken !== "string" || !event.approvalToken || (typeof event.requestId !== "number" && typeof event.requestId !== "string")) throw Error("main 발급 승인 token/ID가 없습니다: " + command);
    return event;
  };
  const rejectOldToken = async (event: Data, oldToken: string, command: string) => {
    const before = (await readCalls()).filter((call) => call.method === "response").length;
    // 고정된 새 계약: respond(selection, id, decision, token). 옛 3인자 API로 낮추지 않는다.
    const result = object(await session.evaluate("(async()=>{const selected=await window.www.workspace();try{await window.www.respond(selected," + JSON.stringify(event.requestId) + ",'decline'," + JSON.stringify(oldToken) + ");return {rejected:false};}catch(error){return {rejected:true,message:String(error)};}})()"));
    if (result.rejected !== true || (await readCalls()).filter((call) => call.method === "response").length !== before) throw Error("이전 승인 token이 실제 Native 응답까지 전달됐습니다.");
    await session.wait(visibleApproval(command), "오래된 token 거부 뒤 새 승인 버튼 보존");
    checks.push("실제 IPC는 이전 token 응답을 거부하고 fixture response 수를 늘리지 않음");
  };
  const repeatedBefore = await readCalls();
  await submit("경계 승인 ID 재사용");
  const tokens: string[] = [];
  for (let index = 0; index < 4; index++) {
    const command = "printf boundary-approval-" + (index + 1) ;
    const event   = await approval(command)                   ;
    const token   = String(event.approvalToken)               ;
    if (event.requestId !== (index < 2 ? 42 : "42") || tokens.includes(token)) throw Error("ID 형식 또는 승인별 token 고유성이 유지되지 않았습니다.");
    if (index === 1 || index === 3) await rejectOldToken(event, tokens[index - 1], command);
    tokens.push(token);
    await session.click('.approval.open [data-decision="accept"]');
  }
  await idle("동일 프로세스 numeric/string 승인 ID 네 번의 실제 응답 완료");
  const repeatedCalls     = (await readCalls()).slice(repeatedBefore.length)           ;
  const repeatedResponses = repeatedCalls.filter((call) => call.method === "response") ;
  if (JSON.stringify(repeatedResponses.map((call) => call.id)) !== JSON.stringify([42, 42, "42", "42"]) || new Set(repeatedResponses.map((call) => call.pid)).size !== 1 || repeatedResponses.some((call) => object(call.result).decision !== "accept")) throw Error("같은 Native process의 ID 재사용 응답 원문이 다릅니다.");
  checks.push("같은 Native PID에서 42/42/문자열42/문자열42를 각각 한 번 승인");

  await submit("경계 승인 해소 대기");
  const resolved = await approval("printf boundary-resolved-first");
  await session.pressPrompt("Escape");
  await session.wait("(async()=>{const selected=await window.www.workspace();const events=await window.www.events(selected);return events.some(event=>event.method==='serverRequest/resolved' && event.params?.requestId==='boundary-resolved') && !events.some(event=>event.method==='turn/completed' && event.params?.turn?.id===" + JSON.stringify(object(resolved.params).turnId) + ") && !document.querySelector('.approval.open') && !!document.querySelector('[data-testid=prompt-input][data-working=true]');})()", "실제 resolved 알림만으로 턴 종료 전에 대기 승인 카드 닫힘");
  await fs.writeFile(path.join(workspace, "fixture-resolved-release"), "release\n");
  await idle("승인 해소 뒤 실제 interrupted 종료와 선택 복구");
  await submit("경계 해소 ID 후속 승인");
  const nextResolved = await approval("printf boundary-resolved-next");
  if (nextResolved.requestId !== resolved.requestId || nextResolved.approvalToken === resolved.approvalToken) throw Error("해소한 ID 재사용에 새 token이 발급되지 않았습니다.");
  await rejectOldToken(nextResolved, String(resolved.approvalToken), "printf boundary-resolved-next");
  await session.click('.approval.open [data-decision="accept"]');
  await idle("해소한 request ID를 새 token으로 정상 승인");

  await submit("경계 공개 설명 교차 순서");
  await session.wait("Array.from(document.querySelectorAll('.transcript [data-testid=\"public-explanation\"] .chat-markdown')).map(node=>node.textContent.trim()).filter(text=>['경계 요약 A','경계 설명 B','경계 요약 C'].includes(text)).join('|')==='경계 요약 A|경계 설명 B|경계 요약 C'", "실제 stdio summary A·commentary B·summary C의 DOM 수신 순서");
  await fs.writeFile(path.join(workspace, "fixture-summary-release"), "release\n");
  await session.wait("Array.from(document.querySelectorAll('.transcript [data-testid=\"public-explanation\"] .chat-markdown')).map(node=>node.textContent.trim()).filter(text=>['경계 요약 A','경계 설명 B','경계 요약 C','경계 최종 요','약','경계 최종 요약'].includes(text)).join('|')==='경계 최종 요|경계 설명 B|약'", "완료 요약은 기존 두 조각 위치와 commentary 상대 순서를 보존하고 A/C를 제거");
  await session.wait("document.querySelector('.comm-warning')?.getAttribute('title')==='공개 요약 완료 내용이 정정되어 조각별 시간 위치의 대응은 미확인입니다.'", "정정된 요약 조각의 시간 위치 대응은 미확인 경고로 명시");
  await idle("교차 공개 설명 턴 종료");

  await session.toggleMonitor();
  await session.wait("!document.querySelector('[data-testid=\"activity-panel\"]').hidden", "복원 pulse를 검사할 실제 상세 모니터 열기");
  await submit("경계 유휴 종료 준비");
  await session.wait("document.querySelector('[data-row-id=\"hook:boundary-hook\"]')?.classList.contains('has-activity')", "Native Hook 사건은 실제 카탈로그 행에 관측됨");
  await session.wait("(async()=>{const selected=await window.www.workspace();const events=await window.www.events(selected);return events.some(event=>event.method==='transport/closed') && !document.querySelector('[data-testid=\"new-conversation\"]').disabled;})()", "idle Native subprocess 종료를 실제 transport closed로 수신");
  await session.wait("document.querySelector('[data-row-id=\"hook:boundary-hook\"]') && !document.querySelector('[data-row-id=\"hook:boundary-hook\"]').classList.contains('is-reacting')", "종료 전 실제 Hook pulse가 끝난 뒤 복원 관측 시작");
  const beforeReconnect = await readCalls()                                                                                                                          ;
  const idleCall        = [...beforeReconnect].reverse().find((call) => call.method === "turn/start" && JSON.stringify(call.params).includes("경계 유휴 종료 준비")) ;
  if (!idleCall || typeof idleCall.pid !== "number") throw Error("종료한 Native PID 근거가 없습니다.");
  await session.evaluate(`(() => {
    globalThis.__chatBoundaryReactions=[];
    const inspect=(node)=>{if(node instanceof Element){const rows=[...(node.matches('[data-row-id="hook:boundary-hook"]')?[node]:[]),...node.querySelectorAll('[data-row-id="hook:boundary-hook"]')];for(const row of rows)if(row.classList.contains('is-reacting'))globalThis.__chatBoundaryReactions.push(row.className);}};
    globalThis.__chatBoundaryObserver=new MutationObserver(records=>{for(const record of records){if(record.type==='attributes')inspect(record.target);else for(const node of record.addedNodes)inspect(node);}});
    globalThis.__chatBoundaryObserver.observe(document.querySelector('[data-testid="activity-panel"]'),{subtree:true,childList:true,attributes:true,attributeFilter:['class']});
  })()`);
  await submit("경계 유휴 종료 후 이어가기");
  await session.wait("Array.from(document.querySelectorAll('.transcript .chat-markdown')).filter(node=>node.textContent.trim()==='경계 유휴 종료 이전 답변').length===1 && Array.from(document.querySelectorAll('.transcript .chat-markdown')).filter(node=>node.textContent.trim()==='경계 재연결 새 공개 설명').length===1 && Array.from(document.querySelectorAll('.transcript .chat-markdown')).filter(node=>node.textContent.trim()==='경계 재연결 후속 답변').length===1", "재연결은 과거 본문을 한 번 교체하고 새 live 설명·답변을 보존");
  await idle("idle 종료 뒤 동일 thread 후속 턴 완료");
  const reconnectedEvents = await readEvents()                                                                            ;
  const marker            = [...reconnectedEvents].reverse().find((event) => event.method === "conversation/reconnected") ;
  const markerParams      = object(marker?.params)                                                                        ;
  if (!marker || markerParams.threadId !== "history-a" || !Array.isArray(markerParams.events)) throw Error("main의 실제 conversation/reconnected snapshot이 없습니다.");
  const snapshot = markerParams.events.map(object);
  if (!snapshot.length || snapshot.some((event) => event.historical !== true || event.method === "conversation/reconnected" || typeof event.seq !== "number" || typeof marker.seq !== "number" || event.seq >= marker.seq || event.workspaceKey !== marker.workspaceKey || event.selectionEpoch !== marker.selectionEpoch || event.processEpoch !== marker.processEpoch)) throw Error("복원 snapshot의 역사·선택 scope·marker 이전 seq 경계가 다릅니다.");
  const freshPrompt = reconnectedEvents.find((event) => event.method === "turn/userPrompt" && object(event.params).text === "경계 유휴 종료 후 이어가기");
  if (!freshPrompt || typeof freshPrompt.seq !== "number" || typeof marker.seq !== "number" || freshPrompt.seq <= marker.seq || freshPrompt.historical === true) throw Error("새 요청이 복원 marker 뒤 live 사건으로 보전되지 않았습니다.");
  const newCalls     = (await readCalls()).slice(beforeReconnect.length)                                                                                                        ;
  const resumedTurn  = newCalls.find((call) => call.method === "turn/start" && JSON.stringify(call.params).includes("경계 유휴 종료 후 이어가기"))                              ;
  const startIndex   = newCalls.indexOf(resumedTurn ?? {})                                                                                                                      ;
  const priorMethods = newCalls.slice(0, startIndex).filter((call) => call.pid === resumedTurn?.pid && object(call.params).threadId === "history-a").map((call) => call.method) ;
  if (!resumedTurn || resumedTurn.pid === idleCall.pid || object(resumedTurn.params).threadId !== "history-a" || !["thread/read", "thread/resume", "thread/turns/list"].every((method) => priorMethods.includes(method))) throw Error("새 Native process에서 같은 thread의 read/resume/원장 읽기가 후속 turn보다 먼저 실행되지 않았습니다.");
  const reactions = await session.evaluate("(() => {globalThis.__chatBoundaryObserver.disconnect();return globalThis.__chatBoundaryReactions;})()");
  if (!Array.isArray(reactions) || reactions.length !== 0) throw Error("복원된 과거 Hook을 새 pulse로 재생했습니다: " + JSON.stringify(reactions));
  checks.push("재연결 marker는 scope가 같은 historical snapshot이며 fresh userPrompt보다 앞섬", "새 Native PID의 read/resume/turns-list 뒤 같은 thread 후속 요청", "복원 중 과거 Hook pulse 추가 0개");
  await session.toggleMonitor();

  await submit("경계 재연결 실패 준비");
  await session.wait("(async()=>{const selected=await window.www.workspace();const events=await window.www.events(selected);const start=events.findLast(event=>event.method==='turn/userPrompt' && event.params?.text==='경계 재연결 실패 준비');return start && events.some(event=>event.method==='transport/closed' && event.seq>start.seq) && !document.querySelector('[data-testid=\"new-conversation\"]').disabled;})()", "실패 복구 검사 전 idle Native 종료");
  const beforeFailure = await readCalls()                   ;
  const failedDraft   = "  경계 재연결 후 전송 실패 확인\n" ;
  const failedText    = failedDraft.trim()                  ;
  await submit(failedDraft);
  await session.wait("(async()=>{const selected=await window.www.workspace();const events=await window.www.events(selected);return events.some(event=>event.method==='conversation/reconnected' && event.seq>" + marker.seq + ") && events.some(event=>event.method==='fixture/reconnectFailureReady') && document.querySelector('.transcript')?.textContent.includes('경계 재연결 실패 이전 답변');})()", "전송 오류 전에 실제 재연결 snapshot이 화면에 수용됨");
  const failureMarker = [...await readEvents()].reverse().find((event) => event.method === "conversation/reconnected") ;
  const failureCalls  = (await readCalls()).slice(beforeFailure.length)                                                ;
  const failedTurn = failureCalls.find((call) => {
    const input = object(call.params).input;
    return call.method === "turn/start" && Array.isArray(input) && object(input[0]).text === failedText;
  });
  const failedIndex     = failureCalls.indexOf(failedTurn ?? {})                                                                                                                       ;
  const restoredMethods = failureCalls.slice(0, failedIndex).filter((call) => call.pid === failedTurn?.pid && object(call.params).threadId === "history-a").map((call) => call.method) ;
  if (!failureMarker || !failedTurn || !["thread/read", "thread/resume", "thread/turns/list"].every((method) => restoredMethods.includes(method))) throw Error("실패 요청 전에 실제 Native read/resume/snapshot 경계를 통과하지 않았습니다.");
  await fs.writeFile(path.join(workspace, "fixture-reconnect-failure-release"), "release\n");
  await session.wait("document.body.innerText.includes('합성 재연결 전송 실패') && document.querySelector('[data-testid=\"prompt-input\"]').value===" + JSON.stringify(failedDraft) + " && (document.querySelector('[data-testid=prompt-input]').dataset.canSubmit === 'true')", "재연결 뒤 같은 turn/start 실패는 비운 초안을 정확 복원");
  const failedTurns = (await readCalls()).slice(beforeFailure.length).filter((call) => call.method === "turn/start" && JSON.stringify(call.params).includes(failedText));
  if (failedTurns.length !== 1) throw Error("재연결 실패 요청을 자동 재전송했습니다.");
  await fs.writeFile(path.join(directory, "reconnect-draft.json"), JSON.stringify({ draft: failedDraft, preserved: true, markerSeq: failureMarker.seq, nativePid: failedTurn.pid, restoredMethods, turnStartCount: failedTurns.length }, null, 2));
  checks.push("실제 idle 종료→read/resume→snapshot 수용 뒤 turn/start 오류에서도 초안 보존·자동 재전송 0회");
  await session.input("");

  await fs.rm(path.join(workspace, "fixture-reconnect-failure-release"), { force: true });
  const conflictBefore = await readCalls()                                                      ;
  const conflictSeq    = Math.max(0, ...(await readEvents()).map((event) => Number(event.seq))) ;
  const newDraft       = "  전송 중 작성한 새 초안\n"                                           ;
  await submit(failedDraft);
  await session.wait("(async()=>{const selected=await window.www.workspace();return (await window.www.events(selected)).some(event=>event.method==='fixture/reconnectFailureReady' && event.seq>" + conflictSeq + ");})()", "충돌 검사 요청이 실제 Native 오류 gate에서 대기함");
  await session.input(newDraft);
  await fs.writeFile(path.join(workspace, "fixture-reconnect-failure-release"), "release\n");
  await session.wait("document.querySelector('[data-testid=\"failed-request-text\"]')?.textContent===" + JSON.stringify(failedDraft) + " && document.querySelector('[data-testid=\"prompt-input\"]').value===" + JSON.stringify(newDraft), "실제 전송 실패 원문과 새 초안을 공백·줄바꿈까지 별도로 보존");
  await session.wait("document.querySelector('[data-testid=\"restore-failed-request\"]').disabled && (document.querySelector('[data-testid=prompt-input]').dataset.canSubmit !== 'true') && document.querySelector('[data-testid=\"new-conversation\"]').disabled && document.querySelector('[data-testid=\"failed-request\"]').innerText.includes('대화·프로젝트 전환이 일시 중지')", "충돌 원문을 해결하기 전 중복 전송·선택 전환을 막고 이유와 해결 버튼 표시");
  await session.click('[data-testid="view-page-nav"]');
  await session.wait(`document.querySelector('[data-project-id="www"] .home-project-entry')?.disabled === true`, "초안 충돌 중 등록된 다른 프로젝트로의 전환 차단");
  await session.click('[data-testid="project-list-close"]');
  await session.screenshot("reconnect-draft-conflict");
  await session.click('[data-testid="reports-nav"]');
  await session.wait("document.querySelector('main.work').hidden && document.querySelector('.workspace-nav button[aria-label=\"대화\"]').innerText.includes('실패한 요청 확인')", "리포트 화면에서도 실패 원문을 확인할 대화 복귀 안내 표시");
  await session.click('.workspace-nav button[aria-label="대화"]');
  await session.wait("document.querySelector('[data-testid=\"failed-request\"]').getClientRects().length>0", "화면 전환 뒤에도 대화 탭으로 돌아와 원문 해결 가능");
  await session.input("");
  await session.wait("!document.querySelector('[data-testid=\"restore-failed-request\"]').disabled", "새 초안을 비운 뒤 원문 복원 허용");
  await session.click('[data-testid="restore-failed-request"]');
  await session.wait("!document.querySelector('[data-testid=\"failed-request\"]') && document.querySelector('[data-testid=\"prompt-input\"]').value===" + JSON.stringify(failedDraft) + " && (document.querySelector('[data-testid=prompt-input]').dataset.canSubmit === 'true')", "명시적 원문 복원은 입력창만 채우고 충돌 보관을 해제");
  const conflictTurns = (await readCalls()).slice(conflictBefore.length).filter((call) => call.method === "turn/start");
  if (conflictTurns.length !== 1) throw Error("실패 원문 보관·복원 또는 화면 전환 중 자동 전송이 발생했습니다.");
  await fs.writeFile(path.join(directory, "reconnect-draft-conflict.json"), JSON.stringify({ failedDraft, newDraft, bothPreserved: true, explicitRestoreOnly: true, viewReturnAvailable: true, turnStartCount: conflictTurns.length }, null, 2));
  checks.push("전송 중 새 초안과 실패 원문을 따로 보존하고 명시적 복원만 허용·자동 전송 0회");
  await session.input("");

  const activeBefore = await readCalls();
  await submit("경계 실행 중 종료");
  await session.wait("(async()=>{const selected=await window.www.workspace();const events=await window.www.events(selected);const start=events.findLast(event=>event.method==='turn/userPrompt' && event.params?.text==='경계 실행 중 종료');return start && events.some(event=>event.method==='transport/closed' && event.seq>start.seq);})()", "실행 중 Native subprocess 종료 수신");
  await session.evaluate("new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))");
  const afterCrash      = (await readCalls()).slice(activeBefore.length)            ;
  const afterCrashTurns = afterCrash.filter((call) => call.method === "turn/start") ;
  if (afterCrashTurns.length !== 1 || !JSON.stringify(afterCrashTurns[0]?.params).includes("경계 실행 중 종료")) throw Error("실행 중 단절 뒤 사용자의 새 요청 없이 Native mutation을 자동 전송했습니다.");
  await idle("실행 중 단절 결과를 확인한 뒤 수동 요청 가능");
  await session.click('[data-testid="conversation-item"][data-thread-id="history-b"]');
  await session.wait("document.querySelector('[data-thread-id=\"history-b\"]')?.getAttribute('aria-current')==='true' && document.querySelector('.transcript')?.textContent.includes('두 번째 저장 대화')", "미확정 턴 뒤 다른 대화를 실제 UI로 명시적으로 열기");
  await session.wait("(() => { const button=document.querySelector('[data-testid=\"conversation-item\"][data-thread-id=\"history-a\"]'); return button instanceof HTMLButtonElement && !button.disabled && button.getClientRects().length>0; })()", "목록 갱신 뒤 원래 대화 A 버튼 표시·활성 대기");
  await session.click('[data-testid="conversation-item"][data-thread-id="history-a"]');
  await session.wait("document.querySelector('[data-thread-id=\"history-a\"]')?.getAttribute('aria-current')==='true' && document.querySelector('.transcript')?.textContent.includes('경계 유휴 종료 이전 답변') && !document.querySelector('[data-testid=\"new-conversation\"]').disabled", "원래 Native 대화를 명시적으로 다시 열어 수동 복구 허용");
  await submit("경계 실행 종료 후 수동 후속");
  await session.wait("Array.from(document.querySelectorAll('.transcript .chat-markdown')).some(node=>node.textContent.trim()==='경계 수동 복구 후속 답변')", "명시한 수동 후속 요청의 새 실제 답변 수신");
  await idle("단절 뒤 사용자가 명시한 새 후속 요청만 완료");
  const finalCalls = (await readCalls()).slice(activeBefore.length);
  if (finalCalls.filter((call) => call.method === "turn/start" && JSON.stringify(call.params).includes("경계 실행 중 종료")).length !== 1 || finalCalls.filter((call) => call.method === "turn/start" && JSON.stringify(call.params).includes("경계 실행 종료 후 수동 후속")).length !== 1) throw Error("미확정 요청이 수동 복구 도중 재전송됐습니다.");
  checks.push("실행 중 단절의 미확정 turn/start는 자동·수동 복구 뒤에도 총 1회");
  await fs.writeFile(path.join(directory, "native-boundaries.json"), JSON.stringify({ repeatedApprovalIds: repeatedResponses.map((call) => call.id), repeatedApprovalPid: repeatedResponses[0]?.pid, staleTokensRejected: true, resolvedBeforeTurnCompleted: true, idleNativePid: idleCall.pid, resumedNativePid: resumedTurn.pid, threadId: "history-a", restoreMarkerSeq: marker.seq, freshPromptSeq: freshPrompt.seq, historicalSnapshotEvents: snapshot.length, replayedHookPulses: reactions.length, interruptedTurnSentOnce: true }, null, 2));
}

type ImeScenario = "반복" | "확정 우선" | "키 해제 뒤 확정" | "키 해제 뒤 취소" | "취소" | "줄바꿈";

// CDP에서 실행한다. 비신뢰 키 이벤트는 OS IME를 구동하지 않아 조합 확정 input도 명시한다.
async function dispatchImeGesture(scenario: ImeScenario, prefix: string) {
  const input = document.querySelector('[data-testid="prompt-input"]');
  if (!(input instanceof HTMLTextAreaElement)) throw Error("입력창이 없습니다.");
  input.focus();
  const key = (type: string, code: number, composing = false, repeat = false) => input.dispatchEvent(new KeyboardEvent(type, {
    bubbles: true, cancelable: true, key: code === 229 ? "Process" : "Enter", code: "Enter",
    keyCode: code, isComposing: composing, repeat, shiftKey: scenario === "줄바꿈",
  }));
  const compose = (type: string, data: string) => input.dispatchEvent(new CompositionEvent(type, { bubbles: true, data }));
  const commitText = (text: string) => {
    const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set;
    if (!setter) throw Error("입력값 설정자를 찾을 수 없습니다.");
    setter.call(input, text);
    input.dispatchEvent(new InputEvent("input", { bubbles: true, data: "각", inputType: "insertCompositionText" }));
  };
  compose("compositionstart", "가");
  if (scenario !== "확정 우선") key("keydown", 229, true);
  if (scenario === "반복") key("keydown", 229, true, true);
  const releasedBeforeCommit = scenario === "키 해제 뒤 확정" || scenario === "키 해제 뒤 취소";
  if (releasedBeforeCommit) {
    key("keyup", 13);
    await new Promise(resolve => setTimeout(resolve, 30));
  }
  const canceled = scenario === "취소" || scenario === "키 해제 뒤 취소";
  compose("compositionend", canceled ? "" : "각");
  commitText(canceled ? prefix : prefix + "각");
  if (scenario === "확정 우선") key("keydown", 229);
  if (scenario === "반복") key("keydown", 13);
  if (!releasedBeforeCommit) key("keyup", 13);
}

async function verifyImeEnter(session: Awaited<ReturnType<typeof start>>) {
  const readStarts = async () => {
    const log = await fs.readFile(path.join(workspace, "fixture-calls.jsonl"), "utf8");
    return log.trim().split("\n").filter(Boolean).map(line => object(JSON.parse(line))).filter(call => call.method === "turn/start").map(call => {
      const input = object(call.params).input;
      return Array.isArray(input) ? object(input[0]).text : null;
    });
  };
  const before = (await readStarts()).length;
  const expected: string[] = [];
  const field = "document.querySelector('[data-testid=\u0022prompt-input\u0022]')";
  const scenarios: ImeScenario[] = ["취소", "줄바꿈", "반복", "확정 우선", "키 해제 뒤 확정", "키 해제 뒤 취소"];
  for (const scenario of scenarios) {
    const prefix = "합성 한글 " + scenario + " ";
    await session.input(prefix + "가");
    await session.evaluate("(" + dispatchImeGesture.toString() + ")(" + JSON.stringify(scenario) + "," + JSON.stringify(prefix) + ")");
    if (scenario === "취소" || scenario === "키 해제 뒤 취소" || scenario === "줄바꿈") {
      const text = scenario === "줄바꿈" ? prefix + "각" : prefix;
      await session.wait(field + ".value===" + JSON.stringify(text), scenario + "는 조합 입력을 전송하지 않음");
      continue;
    }
    expected.push(prefix + "각");
    await session.wait(field + ".value==='' && document.querySelector('.transcript').textContent.includes(" + JSON.stringify(prefix + "각") + ") && !document.querySelector('[data-testid=\u0022new-conversation\u0022]').disabled", scenario + " Enter 한 번으로 최종 받침 전송 완료");
    const actual = (await readStarts()).slice(before);
    if (JSON.stringify(actual) !== JSON.stringify(expected)) throw Error("조합 요청의 횟수 또는 본문 불일치 " + JSON.stringify({ expected, actual }));
  }
  checks.push("IME 확정 순서별 최종 본문을 fixture turn/start에서 각각 1회 확인");
}

async function verifyClipboardImage(session: Awaited<ReturnType<typeof start>>) {
  const png = "iVBORw0KGgoAAAANSUhEUgAAAAIAAAABCAIAAAB7QOjdAAAAD0lEQVR4nGP4z8DA8J8BAAf/Af8Bf4mnAAAAAElFTkSuQmCC";
  const input = "document.querySelector('[data-testid=prompt-input]')";
  const preview = "document.querySelector('[data-testid=chat-attachment] img')";
  await session.evaluate(input + ".focus()");
  const pasteFixtureImage = () => session.evaluate(`(() => {
    const data = new DataTransfer();
    const bytes = Uint8Array.from(atob(${JSON.stringify(png)}), character => character.charCodeAt(0));
    data.items.add(new File([bytes], "screenshot.png", {type:"image/png"}));
    ${input}.dispatchEvent(new ClipboardEvent("paste", {clipboardData:data,bubbles:true,cancelable:true}));
  })()`);
  const textPasteUnblocked = await session.evaluate(`(() => {
    const data = new DataTransfer(); data.setData("text/plain", "여러 줄\\n텍스트");
    const event = new ClipboardEvent("paste", {clipboardData:data,bubbles:true,cancelable:true});
    ${input}.dispatchEvent(event); return !event.defaultPrevented;
  })()`);
  if (textPasteUnblocked !== true) throw Error("기존 텍스트 붙여넣기를 이미지 첨부가 가로챘습니다.");
  await pasteFixtureImage();
  await session.wait(`${preview}?.naturalWidth===2 && ${preview}?.naturalHeight===1 && (document.querySelector('[data-testid=prompt-input]').dataset.canSubmit === 'true')`, "실제 이미지 미리보기와 단독 전송 가능");
  await session.removeFirstImage();
  await session.wait(`!${preview} && (document.querySelector('[data-testid=prompt-input]').dataset.canSubmit !== 'true')`, "이미지 제거 후 빈 입력 전송 차단");
  await pasteFixtureImage();
  await session.wait(`!!${preview}`, "이미지 다시 첨부");
  await session.input("이미지 전송 실패 확인");
  await session.pressPrompt("Enter");
  await session.wait(`!!${preview} && ${input}.value==='이미지 전송 실패 확인' && document.body.innerText.includes('합성 전송 실패')`, "전송 실패 시 이미지와 텍스트 복원");
  await session.input("");
  await session.pressPrompt("Enter");
  await session.wait(`!${preview} && ${input}.value===''`, "이미지만 보내고 초안 비우기");
  // 초안은 전송 직전에 비워진다. 응답이 끝난 뒤 수신 측의 요청 기록을 확인한다.
  await session.wait("document.querySelector('[data-testid=working-status]')?.textContent.includes('응답 종료')", "단독 이미지 요청 응답 종료");
  const calls = (await fs.readFile(path.join(workspace, "fixture-calls.jsonl"), "utf8")).trim().split("\n").map(line => object(JSON.parse(line)));
  const turns = calls.filter(call => call.method === "turn/start").map(call => object(call.params).input);
  const url = "data:image/png;base64," + png;
  if (!Array.isArray(turns[0]) || turns[0].length !== 2 || object(turns[0][0]).text !== "이미지 전송 실패 확인"
      || object(turns[0][1]).url !== url || object(turns[0][1]).type !== "image"
      || !Array.isArray(turns[1]) || turns[1].length !== 1 || object(turns[1][0]).type !== "image" || object(turns[1][0]).url !== url) {
    throw Error("텍스트와 이미지의 Native stdio 요청이 일치하지 않습니다.");
  }
  await pasteFixtureImage();
  await session.wait(`!!${preview}`, "명령 접두어와 함께 보낼 이미지 첨부");
  await session.input("/model");
  await session.wait("!document.querySelector('[data-testid=slash-command-list]') && (document.querySelector('[data-testid=prompt-input]').dataset.canSubmit === 'true')", "이미지와 슬래시 텍스트를 함께 일반 메시지로 보낼 수 있음");
  await session.pressPrompt("Enter");
  await session.wait("document.querySelector('[data-testid=working-status]')?.textContent.includes('응답 종료') && !document.querySelector('dialog[open]')", "이미지가 붙은 슬래시 텍스트로 일반 응답을 받고 모델 선택기는 열지 않음");
  const mixedCalls = (await fs.readFile(path.join(workspace, "fixture-calls.jsonl"), "utf8")).trim().split("\n").map(line => object(JSON.parse(line)));
  const mixed = object(mixedCalls.filter(call => call.method === "turn/start").at(-1)?.params).input;
  if (!Array.isArray(mixed) || object(mixed[0]).text !== "/model" || object(mixed[1]).url !== url) {
    throw Error("이미지가 붙은 슬래시 텍스트가 일반 Native 요청과 일치하지 않습니다.");
  }
  checks.push("텍스트·이미지 혼합 전송, 이미지 단독 전송, 슬래시 텍스트가 붙은 이미지 전송, 제거와 실패 초안 복원, 텍스트 붙여넣기 비차단 확인");
}

async function verifyMultipleImages(session: Awaited<ReturnType<typeof start>>) {
  const pngs = ["iVBORw0KGgoAAAANSUhEUgAAAAIAAAABCAIAAAB7QOjdAAAAD0lEQVR4nGP4z8DA8J8BAAf/Af8Bf4mnAAAAAElFTkSuQmCC", "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGNgYPgPAAEDAQAIicLsAAAAAElFTkSuQmCC"];
  const urls = pngs.map(png => "data:image/png;base64," + png);
  const field = "document.querySelector('[data-testid=prompt-input]')";
  const previews = "Array.from(document.querySelectorAll('[data-testid=chat-attachment] img'))";
  const attach = (indices: number[], select = false) => session.evaluate(`(() => {
    const data = new DataTransfer();
    for (const index of ${JSON.stringify(indices)}) data.items.add(new File([Uint8Array.from(atob(${JSON.stringify(pngs)}[index]), character => character.charCodeAt(0))], 'screen-' + index + '.png', {type:'image/png'}));
    if (${select}) { const input = document.querySelector('[data-testid=image-file-input]'); input.files = data.files; input.dispatchEvent(new Event('change', {bubbles:true})); }
    else ${field}.dispatchEvent(new ClipboardEvent('paste', {clipboardData:data,bubbles:true,cancelable:true}));
  })()`);
  await session.evaluate(`(() => {
    document.querySelector('[data-testid=image-file-input]').addEventListener('click', event => {
      event.preventDefault();
      event.target.dataset.pickerOpened = 'true';
    }, { once: true });
    ${field}.focus();
  })()`);
  await session.command("Input.dispatchKeyEvent", {
    type: "keyDown", key: "O", code: "KeyO", windowsVirtualKeyCode: 79, modifiers: 10,
  });
  await session.command("Input.dispatchKeyEvent", {
    type: "keyUp", key: "O", code: "KeyO", windowsVirtualKeyCode: 79, modifiers: 10,
  });
  await session.wait("document.querySelector('[data-testid=image-file-input]')?.dataset.pickerOpened === 'true'", "파일 선택 단축키");
  const dimensions = Object.fromEntries(urls.map((url,index) => [url,index === 0 ? [2,1] : [1,1]]));
  const expectImages = (expected: string[], label: string) => session.wait(
    `(() => { const images = ${previews}; return images.length === ${expected.length} && images.every((image, index) => image.complete && image.src.startsWith('blob:') && image.naturalWidth === ${JSON.stringify(expected.map(url => dimensions[url]))}[index][0] && image.naturalHeight === ${JSON.stringify(expected.map(url => dimensions[url]))}[index][1]); })()`,
    label,
  );
  await session.evaluate(`(async () => {
    const canvas = document.createElement('canvas');
    canvas.width = 1200;
    canvas.height = 800;
    const context = canvas.getContext('2d');
    context.fillStyle = 'green';
    context.fillRect(0, 0, 1200, 800);
    const blob = await new Promise(resolve => canvas.toBlob(resolve));
    const data = new DataTransfer();
    data.items.add(new File([blob], 'large.png', {type:'image/png'}));
    ${field}.dispatchEvent(new ClipboardEvent('paste', {clipboardData:data,bubbles:true,cancelable:true}));
  })()`);
  await session.wait(`(() => { const [image] = ${previews}; return image?.naturalWidth === 320 && image.naturalHeight === 213 && image.src.startsWith('blob:'); })()`, "1200px 원본의 320px 미리보기");
  const thumbnailUrl = await session.evaluate(`${previews}[0].src`);
  await session.removeFirstImage();
  await expectImages([], "큰 이미지 개별 제거");
  await session.wait(`new Promise(resolve => { const image = new Image(); image.onload = () => resolve(false); image.onerror = () => resolve(true); image.src = ${JSON.stringify(thumbnailUrl)}; })`, "제거한 미리보기 Blob URL 해제");
  await attach([0]); await expectImages([urls[0]], "첫 스크린샷");
  await attach([1]); await expectImages(urls, "순차 붙여넣기 두 장 순서");
  await session.screenshot('multiple-image-previews');
  await session.removeFirstImage(); await expectImages([urls[1]], "첫 이미지만 제거");
  await attach([0], true);
  const reversed = [urls[1], urls[0]];
  await expectImages(reversed, "파일 선택 append");
  await session.wait("!document.querySelector('.compose-shell button, .chat-attachments button')", "첨부 후 입력창과 미리보기에도 버튼이 없음");
  await session.input("여러 이미지 전송 실패 확인"); await session.pressPrompt("Enter");
  await expectImages(reversed, "실패 후 이미지 순서 복원");
  await session.wait(`${field}.value==='여러 이미지 전송 실패 확인' && document.body.innerText.includes('합성 전송 실패')`, "실패 텍스트 복원");
  await session.screenshot('multiple-image-failed-restored');
  await session.input(''); await session.pressPrompt("Enter"); await expectImages([], "이미지 단독 전송");
  await session.wait("document.querySelector('[data-testid=working-status]')?.textContent.includes('응답 종료')", "이미지 요청 종료");
  await attach([0, 1]); await expectImages(urls, "클립보드 복수 파일 순서");
  const oldPreview = await session.evaluate(`${previews}[0].src`);
  await session.input('대화별 이미지 초안'); await session.click('[data-thread-id="history-a"]'); await expectImages([], "다른 대화 격리");
  await session.wait(`new Promise(resolve => { const image = new Image(); image.onload = () => resolve(false); image.onerror = () => resolve(true); image.src = ${JSON.stringify(oldPreview)}; })`, "대화 전환으로 이전 미리보기 Blob URL 해제");
  await session.wait('!!document.querySelector(\'[data-thread-id="thread-new"]\')', "새 대화 목록 갱신");
  await session.click('[data-thread-id="thread-new"]'); await expectImages(urls, "복귀 시 이미지 순서 복원");
  await session.wait(`${field}.value==='대화별 이미지 초안'`, "복귀 시 텍스트 복원");
  await attach([0, 1, 0, 1, 0, 1, 0]); await session.wait("document.querySelector('.chat-compose-note')?.textContent.includes('8장')", "장수 제한 안내"); await expectImages(urls, "제한 초과 기존 첨부 보존");
  await session.input('중단 확인'); await session.pressPrompt("Enter");
  await session.wait("(document.querySelector('[data-testid=prompt-input]')?.dataset.steer === 'true')", "추가 지시 가능한 턴");
  await attach([1, 0]); await expectImages(reversed, "진행 중 복수 이미지");
  await session.wait("!document.querySelector('.compose-shell button, .chat-attachments button')", "실행 중에도 버튼이 없음");
  await session.pressPrompt("Enter"); await expectImages([], "이미지만 추가 지시");
  await session.wait("!(document.querySelector('[data-testid=prompt-input]').dataset.sending === 'true')", "추가 지시 접수");
  const calls = (await fs.readFile(path.join(workspace, "fixture-calls.jsonl"), "utf8")).trim().split("\n").map(line => object(JSON.parse(line)));
  const inputs = calls.filter(call => call.method === 'turn/start' || call.method === 'turn/steer').map(call => object(call.params).input);
  const imageUrls = (value: unknown) => Array.isArray(value) ? value.filter(item => object(item).type === 'image').map(item => object(item).url) : [];
  if (JSON.stringify(inputs.map(imageUrls)) !== JSON.stringify([reversed, reversed, urls, reversed]) || !calls.some(call => call.method === 'turn/steer')) throw Error('복수 이미지 Native 입력 순서 불일치');
  await session.screenshot('multiple-image-steer-accepted'); await session.pressPrompt("Escape");
  await session.wait("document.querySelector('[data-testid=working-status]').textContent.includes('턴 중단됨')", "Escape로 추가 지시 대상 턴 중단 완료");
  checks.push('순차·복수 paste, 파일 선택 append, 개별 제거, 실패 복원, 이미지 단독 start·steer, 대화 전환과 장수 제한: 실제 Electron IPC·stdio 확인');
}

let session: Awaited<ReturnType<typeof start>> | null = null;
async function seedPanelWorks() {
  await fs.cp(path.join(root, "dist"), path.join(workspace, "dist"), { recursive: true });
  await fs.writeFile(path.join(workspace, "package.json"), JSON.stringify({ name: "www", version: "0.1.0", main: "dist/main.js" }));
  await fs.mkdir(path.join(workspace, "docs/work"), { recursive: true });
  await fs.writeFile(path.join(workspace, "docs/work/INDEX.md"), "# 작업 목차\n");
  const sourcePath = "fixture-input.txt";
  const source = path.join(workspace, sourcePath);
  await fs.writeFile(source, "현재 검증 근거\n");
  const verifier = { command: process.execPath, args: ["--version"] };

  const create = (title: string) => openWork({
    repo: workspace, role: "www-dev", direct: true, requestId: title, request: title,
    decision: { intent: "verify", area: "Chat", title, criteria: [
      { id: "WORK-PASS", description: "현재 증거 있음" },
      { id: "WORK-PENDING", description: "아직 수행하지 않은 검사" }
    ] },
    approval: { writePaths: ["first-result.txt", "second-result.txt"], verifierCommands: [JSON.stringify([verifier.command, ...verifier.args])] },
    inputs: [sourcePath],
  });
  const selected = await create("화면에 연결할 작업 A");
  const other = await create("격리된 작업 B");
  const tasks = ["첫 확인", "후속 확인"].map((goal, index) => {
    const result = index === 0 ? "first-result.txt" : "second-result.txt";
    return {
      taskId: index === 0 ? "first" : "second", goal, inputs: [sourcePath],
      writePaths: [result], excludedPaths: [], dependencies: index === 0 ? [] : ["first"],
      artifacts: [result], criterionIds: ["WORK-PASS"], verification: verifier, resultPath: result,
    };
  });
  await setDecompositionPlan({ repo: workspace, workId: selected.record.id, plan: { units: tasks } });
  await setCurrentTask({ repo: workspace, workId: selected.record.id, taskId: "first" });
  const attempt = await verifyWork({ repo: workspace, workId: selected.record.id, ...verifier, criterionIds: ["WORK-PASS"] });
  if (attempt.result !== "passed") throw Error("실제 검증 시도에서 통과 증거를 확보하지 못했습니다.");
  const blocked = JSON.parse(await fs.readFile(other.path, "utf8"));
  blocked.criteria[1].result = "blocked";
  blocked.blockedReason = "사용자 기준 대기";
  await fs.writeFile(other.path, JSON.stringify(blocked));
  return { selected, other, source };
}

async function verifyWorkEvidence() {
  await seedPanelWorks();
  const tap = (name: string, pass = true) => `TAP version 13\n${pass ? "ok" : "not ok"} 1 - ${name}\n1..1\n`;
  const logPath = ".www/evidence/focused-test.log";
  const log = tap("하위 세션 집중 사례");
  const registeredPath = "verification-reference.md";
  const priorLog = "prior.tap";
  await fs.writeFile(path.join(workspace, priorLog), tap("이전 실행의 참고 사례"));
  await fs.writeFile(path.join(workspace, registeredPath), "실행 전에 준비한 참고 자료");
  await fs.mkdir(path.join(workspace, ".www/evidence"), { recursive: true });
  const scripts = [
    `process.stdout.write(${JSON.stringify(tap("이전 실패 사례", false))}); process.exitCode = 1;`,
    `process.stdout.write(${JSON.stringify(tap("전체 테스트 사례"))});`,
    `process.stdout.write(${JSON.stringify(log)});`,
    'require("node:fs").writeFileSync("fixture-input.txt", "실행 중 바뀐 검증 소스")',
    'console.log(" 92 pass\\n 0 fail\\nRan 92 tests across 4 files.")',
  ];
  const commands = scripts.map(script => [process.execPath, "-e", script]);
  const selected = await openWork({
    repo: workspace, role: "www-dev", direct: true, requestId: "evidence-fixture", request: "검증 화면 시나리오",
    decision: { intent: "verify", area: "Chat", title: "전체와 집중 검사의 작업", criteria: [
      { id: "FULL", description: "전체 테스트" }, { id: "FOCUS", description: "다른 프로세스의 집중 테스트" },
    ] },
    approval: { verifierCommands: commands.map(command => JSON.stringify(command)) },
    inputs: ["fixture-input.txt"],
  });
  const run = async (index: number, criterionId: string, outputArtifactPaths?: string[]) => {
    const invocation = { workId: selected.record.id, command: commands[index][0], args: commands[index].slice(1), criterionIds: [criterionId], outputArtifactPaths, artifactPaths: index === 1 ? [registeredPath] : index === 4 ? [priorLog] : [] };
    if (!outputArtifactPaths) return (await verifyWork({ repo: workspace, ...invocation })).id;
    // 별도 프로세스가 같은 작업 UUID를 검증한다. 대화 턴의 명령 출력은 공유하지 않는다.
    const output = execFileSync(process.execPath, [path.join(root, "scripts/workflow/work.ts"), JSON.stringify({ action: "verify", repo: workspace, ...invocation })], { encoding: "utf-8" });
    const attempt = object(JSON.parse(output));
    if (attempt.result !== "passed" || typeof attempt.id !== "string") throw Error("별도 검증 프로세스의 실제 실행 기록이 없습니다.");
    return attempt.id;
  };
  const summaryOnly = await run(4, "FULL");
  const failed = await run(0, "FULL");
  const invalidated = await run(3, "FULL");
  const full = await run(1, "FULL");
  const focused = await run(2, "FOCUS", [logPath]);
  const done = JSON.parse(await fs.readFile(selected.path, "utf8"));
  if (done.criteria.some((criterion: { result: string }) => criterion.result !== "passed")) throw Error("검증 시도에서 두 기준을 통과하지 못했습니다.");
  // 수용 완료는 fixture로 넣고, 검증 실행·아티팩트·현재성·IPC·복원은 실제 경로에서 읽는다.
  done.status = "done";
  await fs.writeFile(selected.path, JSON.stringify(done));
  const completion = '[data-testid="work-verification-complete"]';
  const surface = '[data-testid="test-view"][data-test-scope="work"]';
  const ready = (selector: string) => `document.querySelector(${JSON.stringify(selector)})?.checkVisibility()`;
  const scoped = (group: string, attempt: string) =>
    `${surface} [data-testid="work-verification-${group}"] [data-attempt-id="${attempt}"]`;
  const checkWork = async (app: Awaited<ReturnType<typeof start>>) => {
    await app.click(completion);
    await app.wait(`(() => {
      const row = document.querySelector(${JSON.stringify(scoped("history", summaryOnly))});
      const reference = row?.querySelector("[data-testid=registered-test-reference]");
      return row?.textContent.includes("전체 92개") && row.textContent.includes("개별 결과 92개")
        && reference?.textContent.includes("이전 실행의 참고 사례") && reference.textContent.includes("실행 결과 집계에서 제외")
        && Array.from(row.querySelectorAll("[data-testid=observed-test-case]")).every(item => reference.contains(item));
    })()`, "공식 검증 이력도 합계만 받은 92개와 상세 미수집을 구분");
    await app.wait(ready(scoped("current", full)), "전체 테스트가 완료 근거에 나타남");
    await app.wait(`${ready(scoped("current", focused))} && document.querySelector(${JSON.stringify(scoped("current", focused))}).textContent.includes("하위 세션 집중 사례")`, "별도 프로세스의 파일 출력과 테스트 사례가 같은 작업에 나타남");
    await app.wait(`!!document.querySelector(${JSON.stringify(scoped("history", failed))}) && !document.querySelector(${JSON.stringify(scoped("current", failed))})`, "소스 변경 전 실패는 이력에 남고 완료 근거와 구분됨");
    await app.wait(`(() => {
      const attempt = document.querySelector(${JSON.stringify(scoped("history", invalidated))});
      return attempt?.textContent.includes("검증 근거 불충족") && attempt.textContent.includes("정상 종료")
        && attempt.textContent.includes("실행 중 검증 입력이 변경됨");
    })()`, "정상 종료한 명령의 검증 근거 불충족을 실행 실패와 구별");
  };
  session = await start(1);
  await session.click('[data-thread-id="history-a"]');
  await session.wait("document.querySelector('[data-testid=prompt-input]:not(:disabled)') && document.querySelector('.transcript')?.textContent.includes('저장된 답변')", "저장 대화 로드 및 입력 준비");
  await session.input(`/plan ${selected.record.id}`);
  await session.pressPrompt("Enter");
  await session.wait("!document.querySelector('[data-testid=new-conversation]')?.disabled", "대화에 검증 작업 연결");
  await session.click('[data-testid="resource-sidebar"]:not([hidden]) [data-testid="test-view-nav"]');
  await session.wait(ready(scoped("current", focused)), "최근 요청에 테스트가 없으면 TEST에서 연결된 작업의 집중 검증을 바로 엶");
  await session.click(surface + " header button:nth-of-type(2)");
  await session.wait("document.querySelector('[data-test-scope=turn] [role=status]')?.textContent.includes('최근 요청에서 관측한 테스트 항목이 없습니다')", "최근 요청 범위로 바꾸면 관측 없음 안내를 표시");
  await session.click('[data-testid="test-view"] header button');
  await session.toggleMonitor();
  await session.wait(ready(completion), "공식 적용성 기준을 읽어 완료 문구 표시");
  await checkWork(session);
  const artifacts = scoped("current", focused) + ' [data-artifact-path=".www/evidence/focused-test.log"]';
  await session.click(artifacts);
  await session.wait(`document.querySelector('[data-testid="work-verification-artifact-text"]')?.textContent.includes("TAP version 13")`, "같은 실행의 원본 로그 표시");
  const report = scoped("current", full) + ' [data-testid="work-verification-report"]';
  await session.wait(`${ready(report)} && document.querySelector(${JSON.stringify(report)}).textContent.includes("작업 검증 기록 보기") && !document.querySelector(${JSON.stringify(scoped("current", full) + ' [data-testid="work-verification-artifact"]')} )`, "수정 가능한 검증 기록과 실행 원문은 다른 동작으로 표시");
  const registered = scoped("current", full) + ' [data-testid="work-verification-registered"]';
  await session.wait(`${ready(registered)} && document.querySelector(${JSON.stringify(registered)}).textContent.includes("등록 자료 보기")`, "실행 전에 등록한 자료를 실행 원문으로 표시하지 않음");
  const verificationFile = path.join(path.dirname(selected.path), "verification.md");
  const fullReport = await fs.readFile(verificationFile, "utf8");
  await fs.writeFile(verificationFile, fullReport.replace('id="' + full + '"', 'id="other-attempt"'));
  await session.wait("!(" + ready(report) + ")", "원장 변경 없이 검증 기록에서 발췌가 삭제되면 버튼 갱신");
  await fs.writeFile(verificationFile, fullReport);
  await session.wait(ready(report), "검증 기록 발췌 복원 뒤 버튼 갱신");
  await session.click(artifacts);
  await session.wait("document.querySelector('[data-testid=work-verification-artifact-text]')?.textContent.includes('TAP version 13')", "기록 갱신 뒤 열린 실행 원문 확인");
  await session.screenshot("work-verification-evidence");
  await fs.writeFile(path.join(workspace, logPath), "교체된 출력");
  await session.wait("!document.querySelector('[data-testid=work-verification-artifact-text]') && document.querySelector('[data-testid=work-verification-results]')?.textContent.includes('실행 원문을 확인할 수 없습니다')", "열린 원문이 변경되면 이전 내용을 내리고 조회 오류 표시");
  const rejects = await session.evaluate(`(async () => {
    try { await window.www.workVerificationArtifact(await window.www.workspace(), "history-a", ${JSON.stringify(selected.record.id)}, ${JSON.stringify(focused)}, ${JSON.stringify(logPath)}); return false; }
    catch (error) { return String(error).includes("실행 당시 기록과 다릅니다"); }
  })()`);
  if (rejects !== true) throw Error("실행 후 교체된 로그를 원본으로 읽었습니다.");
  checks.push("실행 후 교체된 원본 로그의 조회를 거부");
  await fs.writeFile(path.join(workspace, logPath), log);
  await session.click(surface + " header button");
  await session.toggleMonitor();
  await session.click('[data-thread-id="history-b"]');
  await session.wait("document.querySelector('.transcript')?.textContent.includes('두 번째 저장 대화')", "분리 대화 로드 완료");
  await session.toggleMonitor();
  await session.wait(`!(${ready(completion)})`, "연결 없는 다른 대화에 완료 판정이 섞이지 않음");
  await session.terminate();
  session = await start(2);
  await session.click('[data-thread-id="history-a"]');
  await session.wait("document.querySelector('[data-testid=prompt-input]:not(:disabled)') && document.querySelector('.transcript')?.textContent.includes('저장된 답변')", "재시작 뒤 저장 대화 로드 완료");
  await session.toggleMonitor();
  await session.wait(ready(completion), "재시작 후 연결한 작업과 완료 근거 복원");
  await checkWork(session);
  await session.click(surface + " header button");
  await session.toggleMonitor();
  await session.wait("document.querySelector('[data-testid=prompt-input]:not(:disabled)')", "이어갈 요청 입력 준비");
  await session.input("프레임 계측 확인");
  await session.pressPrompt("Enter");
  await session.toggleMonitor();
  await session.wait("document.querySelector('[data-testid=work-panel-verification]')?.textContent.includes('검증 현재성 확인 중') && !document.querySelector('[data-testid=work-verification-complete]')", "활성 요청은 이전 검증 완료를 현재 판정으로 내보내지 않음");
  await fs.writeFile(path.join(workspace, "fixture-input.txt"), "새 요청에서 검증 입력 변경");
  await fs.writeFile(path.join(workspace, "fixture-timing-accept"), "");
  await fs.writeFile(path.join(workspace, "fixture-timing-first-native"), "");
  await session.wait("document.querySelector('[data-criterion-id=FULL]')?.dataset.applicability === 'stale' && !document.querySelector('[data-testid=work-verification-complete]')", "요청 종료 후 변경된 소스의 이전 완료 근거는 현재성 없음으로 갱신");
  await session.terminate();
  session = null;
  const outcome = { result: "passed", evidence: path.relative(root, directory), checks };
  await fs.writeFile(path.join(directory, "summary.json"), JSON.stringify(outcome, null, 2));
  console.log(JSON.stringify(outcome));
}

async function verifyWorkPanel() {
  const { selected, other, source } = await seedPanelWorks();
  const panel = 'document.querySelector("[data-testid=work-panel]")';
  const verification = 'document.querySelector("[data-testid=work-panel-verification]")';
  const choose = (threadId: string) => '[data-testid="conversation-item"][data-thread-id="' + threadId + '"]';
  const idle = "document.querySelector('[data-testid=new-conversation]')?.disabled === false";
  type App = Awaited<ReturnType<typeof start>>;
  // 숨은 모니터는 관측을 멈춘다. 입력과 검증은 사용자가 실제로 보는 화면에서 한다.
  const show = async (app: App, view: "chat" | "monitoring") => {
    const target = view === "chat" ? "prompt-input" : "work-panel";
    const visible = `document.querySelector('[data-testid=${target}]')?.checkVisibility()`;
    if (await app.evaluate(visible)) return;
    await app.click(`[data-testid="${view}-nav"]`);
    await app.wait(visible, view === "chat" ? "입력 화면 복귀" : "현재 대화 작업판 표시");
  };
  const select = async (app: App, threadId: string) => {
    await show(app, "chat");
    await app.click(choose(threadId));
    const selectedRow = JSON.stringify(choose(threadId));
    await app.wait(`${idle} && document.querySelector(${selectedRow})?.getAttribute("aria-current") === "true"`, "선택한 대화 전환 완료");
    await show(app, "monitoring");
  };
  const scope = async (app: Awaited<ReturnType<typeof start>>, id: string, label: string) =>
    app.wait(`${panel}?.dataset.workId === ${JSON.stringify(id)} && ${panel}.dataset.workDigest?.length === 64`, label);
  const send = async (app: Awaited<ReturnType<typeof start>>, text: string) => {
    await app.wait(idle, "대화 전환 완료");
    await show(app, "chat");
    await app.input(text);
    await app.wait("(document.querySelector('[data-testid=prompt-input]')?.dataset.canSubmit === 'true')", "전송 가능");
    await app.pressPrompt("Enter");
    await app.wait(`document.querySelector('.transcript')?.innerText.includes(${JSON.stringify(text)}) && ${idle}`, "요청과 Native 종료 확인");
    await show(app, "monitoring");
  };
  const checkInput = async (app: Awaited<ReturnType<typeof start>>, turnId: string, prompt: string, taskId: string, id: string | null) => {
    const calls = (await fs.readFile(path.join(workspace, "fixture-calls.jsonl"), "utf8")).trim().split("\n").map(line => object(JSON.parse(line)));
    const method = calls.filter(call => call.method === "turn/start" && object(call.params).threadId === turnId).at(-1);
    const params = object(method?.params);
    const input = Array.isArray(params.input) ? object(params.input[0]).text : null;
    const context = object(object(params.additionalContext).www_work_panel);
    const digest = await app.evaluate(`${panel}?.dataset.workDigest ?? null`);
    if (input !== prompt || (id ? typeof context.value !== "string" || context.kind !== "untrusted"
      || !context.value.includes(id) || !context.value.includes(String(digest)) || !context.value.includes(taskId) : Object.hasOwn(params, "additionalContext"))) {
      throw Error("실제 stdio에서 대화의 작업·원문·최신 검증 지문 일치를 확인하지 못했습니다.");
    }
    checks.push(id ? "패널 작업·현재 과제·지문과 Native 입력이 일치" : "연결 없는 대화에는 하네스 컨텍스트 미전달");
  };

  session = await start(1);
  await select(session, "history-a");
  const first = `/plan ${selected.record.id}`;
  await send(session, first);
  await scope(session, selected.record.id, "WORK-1 공식 원장의 작업 A 연결");
  await session.wait(`${panel}.querySelector('[data-current=true]').innerText.includes('첫 확인')`, "공식 계획의 명시된 현재 작업 표시");
  await session.wait(`${verification}.querySelector('[data-criterion-id=WORK-PASS]').dataset.applicability==='current'
    && ${verification}.querySelector('[data-criterion-id=WORK-PENDING]').innerText.includes('미검증')
    && ${panel}.innerText.includes('verifying')`, "WORK-3 일부 통과와 미검증, 업무 검증 중 구분");
  await checkInput(session, "history-a", first, "first", selected.record.id);

  await setCurrentTask({ repo: workspace, workId: selected.record.id, taskId: "second" });
  await fs.writeFile(source, "관련 소스 변경 뒤 과거 증거\n");
  await session.wait(`${panel}.querySelector('[data-current=true]').innerText.includes('후속 확인')
    && ${verification}.querySelector('[data-criterion-id=WORK-PASS]').dataset.applicability==='stale'`, "원장 및 관련 입력 변경 뒤 현재 과제와 재검증 표시 갱신");
  await session.wait("!document.querySelector('[data-testid=activity-panel]').hidden", "상세 모니터의 하네스 작업 패널을 열 수 있음");
  await session.wait(`(() => {
    const region = ${verification};
    const scroll = region.closest('aside').querySelector('.na-scroll');
    const before = region.getBoundingClientRect().top;
    scroll.scrollTop = scroll.scrollHeight;
    return region.getBoundingClientRect().height > 0 && Math.abs(before - region.getBoundingClientRect().top) < 1;
  })()`, "계획 스크롤 동안 오른쪽 검증 영역 고정");
  await session.screenshot("work-panel-stale");
  const followUp = "현재 과제에 이어서 답해 주세요";
  await send(session, followUp);
  await checkInput(session, "history-a", followUp, "second", selected.record.id);

  await select(session, "history-b");
  await session.wait(`${panel}?.innerText.includes('연결한 작업이 없습니다')`, "WORK-2 분리 대화에 작업 A가 나타나지 않음");
  const unrelated = "연결 없는 다른 대화입니다";
  await send(session, unrelated);
  await checkInput(session, "history-b", unrelated, "", null);
  const second = `/plan ${other.record.id}`;
  await send(session, second);
  await scope(session, other.record.id, "대화 B를 별개 작업 B로 연결");
  await session.wait(`${panel}.innerText.includes('사용자 기준 대기') && !${panel}.innerText.includes('후속 확인')`, "작업 B의 차단 사유와 계획 격리");

  await session.terminate();
  session = null;
  session = await start(2);
  await select(session, "history-a");
  await scope(session, selected.record.id, "재시작 후 A의 작업 바인딩 복원");
  const restored = "재시작 후 현재 과제를 이어서 확인";
  await send(session, restored);
  await checkInput(session, "history-a", restored, "second", selected.record.id);
  await select(session, "history-b");
  await scope(session, other.record.id, "재시작 후 B의 다른 작업 바인딩 복원");

  await fs.rename(other.path, other.path + ".absent");
  await session.wait(`${panel}.dataset.state==='failed' && ${verification}.innerText.includes('미확인')`, "원장 누락 때 이전 결과 대신 조회 실패 표시");
  const unreadable = "작업 원장을 찾지 못한 경우 확인";
  await send(session, unreadable);
  const lines = (await fs.readFile(path.join(workspace, "fixture-calls.jsonl"), "utf8")).trim().split("\n");
  const lastTurn = lines.map(line => object(JSON.parse(line))).filter(call => call.method === "turn/start").at(-1);
  const context = object(lastTurn?.params).additionalContext;
  if (JSON.stringify(context) !== "{}") throw Error("원장 누락 후 과거 컨텍스트를 다시 전송했습니다.");
  checks.push("WORK-4 실제 Native 입력에서 누락된 작업 컨텍스트 제거");

  await session.screenshot("work-panel-missing");
  await fs.rename(other.path + ".absent", other.path);
  await select(session, "history-a");
  await scope(session, selected.record.id, "추가 지시 전에 대화 A의 작업 복원");
  const holdTurn = async () => {
    await show(session!, "chat");
    await session!.input("작업판 전환 중단 확인");
    await session!.pressPrompt("Enter");
    await session!.wait("(document.querySelector('[data-testid=prompt-input]').dataset.steer === 'true')", "작업 전환용 활성 Native 턴");
  };
  const waitSteer = async (prompt: string, event: string) => {
    await session!.wait(`(async () => {
      const events = await window.www.events(await window.www.workspace());
      return events.some(item => item.method === ${JSON.stringify(event)} && item.params?.text === ${JSON.stringify(prompt)});
    })()`, event + " " + prompt.split("\n").at(-1));
  };
  const steer = async (plan: string, suffix: string, event: string) => {
    const prompt = plan + "\n" + suffix;
    await show(session!, "chat");
    await session!.input(prompt);
    await session!.pressPrompt("Enter");
    await waitSteer(prompt, event);
    await show(session!, "monitoring");
    return prompt;
  };
  const bindings = path.join(workspace, ".www", "work-panel");
  const savedBindingForA = async () => {
    for (const name of await fs.readdir(bindings)) {
      if (!name.endsWith(".json")) continue;
      const binding = object(JSON.parse(await fs.readFile(path.join(bindings, name), "utf8")));
      if (binding.threadId === "history-a") return binding;
    }
    return null;
  };
  const originalBinding = async (label: string) => {
    if (await session!.evaluate(`${panel}.dataset.workId`) !== selected.record.id
      || (await savedBindingForA())?.workId !== selected.record.id) throw Error(label);
    checks.push(label);
  };
  await holdTurn();
  await steer(second, "작업판 전환 거절", "turn/steerFailed");
  await originalBinding("거절된 추가 지시는 작업판과 저장 연결을 보존");
  await steer(second, "작업판 전환 미확인", "turn/steerUncertain");
  await session.wait(`${panel}.dataset.state === 'failed' && ${panel}.innerText.includes('전환 접수를 확인하지 못했습니다') && ${verification}.innerText.includes('미확인')`, "접수 여부를 확인할 수 없는 전환은 즉시 연결 미확인");
  const uncertainBinding = await savedBindingForA();
  if (uncertainBinding?.state !== "pending" || uncertainBinding.workId !== other.record.id) throw Error("접수 미확정 기록이 이전 작업으로 되돌아갔습니다.");
  await session.terminate();
  session = await start(3);
  await select(session, "history-a");
  await session.wait(`${panel}.dataset.state === 'failed' && ${verification}.innerText.includes('미확인')`, "접수 여부 미확인 뒤 다시 열어도 이전 작업을 확정으로 복원하지 않음");
  const uncertainTurn = "접수 미확인 뒤 일반 Native 입력";
  await send(session, uncertainTurn);
  const withoutContext = (await fs.readFile(path.join(workspace, "fixture-calls.jsonl"), "utf8")).trim().split("\n")
    .map(line => object(JSON.parse(line))).filter(call => call.method === "turn/start").at(-1);
  if (JSON.stringify(object(withoutContext?.params).additionalContext) !== "{}") throw Error("접수 미확인 뒤 오래된 작업 컨텍스트를 전달했습니다.");
  checks.push("접수를 확인하지 못한 뒤 다음 Native 입력의 이전 작업 컨텍스트 제거");
  await send(session, first);
  await scope(session, selected.record.id, "접수 미확인 뒤 명시 선택으로 작업 A 복원");
  await holdTurn();
  await steer(second, "작업판 전환 접수", "fixture/panelSteerWaiting");
  const pending = await savedBindingForA();
  if (pending?.state !== "pending" || pending.workId !== other.record.id || await session.evaluate(`${panel}.dataset.workId`) !== selected.record.id) {
    throw Error("접수 대기 중에는 작업 A 화면과 재시작용 B의 미확정 기록을 유지해야 합니다.");
  }
  checks.push("접수 응답 대기 중 작업 A 화면과 작업 B의 미확정 파일 기록을 보존");
  await fs.writeFile(path.join(workspace, "fixture-panel-steer-release"), "release");
  await scope(session, other.record.id, "접수 응답 뒤 요청에 쓴 작업 B를 작업판에 게시");
  const switches = (await fs.readFile(path.join(workspace, "fixture-calls.jsonl"), "utf8")).trim().split("\n")
    .map(line => object(JSON.parse(line))).filter(call => call.method === "turn/steer");
  const accepted = object(switches.at(-1)?.params);
  const acceptedContext = object(object(accepted.additionalContext).www_work_panel);
  const acceptedDigest = await session.evaluate(`${panel}.dataset.workDigest`);
  if (switches.length !== 3 || object((accepted.input as unknown[])[0]).text !== second + "\n작업판 전환 접수"
    || acceptedContext.kind !== "untrusted" || typeof acceptedContext.value !== "string"
    || !acceptedContext.value.includes(String(acceptedDigest))
    || (await savedBindingForA())?.workId !== other.record.id || (await savedBindingForA())?.state !== "bound") {
    throw Error("접수된 추가 지시의 원문·실제 stdio 지문·게시와 저장이 일치하지 않습니다.");
  }
  checks.push("접수한 추가 지시 원문과 Native 지문·작업판·파일 연결 일치");
  await session.screenshot("work-panel-steer-accepted");
  await session.terminate();
  session = await start(4);
  await select(session, "history-a");
  await scope(session, other.record.id, "재시작 후 접수된 추가 지시의 작업 B 복원");
  await holdTurn();
  const failedSave = await steer(first, "작업판 전환 저장 장애", "fixture/panelSteerWaiting");
  await fs.rename(bindings, bindings + ".saved");
  try {
    await fs.writeFile(bindings, "검증용 파일로 디렉터리 접근 차단");
    await fs.writeFile(path.join(workspace, "fixture-panel-save-failure-release"), "release");
    await waitSteer(failedSave, "turn/steerAccepted");
    await session.wait(`${panel}.dataset.state === 'failed' && ${panel}.innerText.includes('저장하지 못했습니다')`, "Native 접수 뒤 연결 저장 실패와 검증 미확인 표시");
  } finally {
    await fs.rm(bindings, { force: true });
    await fs.rename(bindings + ".saved", bindings);
  }
  const pendingAfterFailure = await savedBindingForA();
  if (pendingAfterFailure?.state !== "pending" || pendingAfterFailure.workId !== selected.record.id) throw Error("저장 실패 뒤 미확정 연결 기록이 사라졌습니다.");
  await session.screenshot("work-panel-binding-failed");
  await session.terminate();
  session = await start(5);
  await select(session, "history-a");
  await session.wait(`${panel}.dataset.state === 'failed' && ${panel}.innerText.includes('연결이 확정되지 않았습니다') && ${verification}.innerText.includes('미확인')`, "저장 실패 뒤 재시작에서도 이전 작업 B 복원 방지");
  const uncertainFollowup = "미확정 작업 연결 후 일반 요청";
  await send(session, uncertainFollowup);
  const afterFailure = (await fs.readFile(path.join(workspace, "fixture-calls.jsonl"), "utf8")).trim().split("\n")
    .map(line => object(JSON.parse(line))).filter(call => call.method === "turn/start").at(-1);
  if (JSON.stringify(object(afterFailure?.params).additionalContext) !== "{}") throw Error("저장 미확정 작업을 다음 Native 입력에 넣었습니다.");
  checks.push("연결 저장 미확인 뒤 다음 Native 입력의 이전 하네스 컨텍스트 제거");

  await send(session, first);
  await scope(session, selected.record.id, "명시 선택으로 미확정 연결 교체");
  const multiple = first + " " + other.record.id;
  await holdTurn();
  await steer(multiple, "모호한 작업 선택 접수", "turn/steerAccepted");
  await session.wait(`${panel}.dataset.state === 'ambiguous'`, "여러 UUID의 추가 지시는 검증 상태를 모호로 표시");
  if ((await savedBindingForA())?.state !== "ambiguous") throw Error("모호한 연결을 저장하지 않았습니다.");
  await session.terminate();
  session = await start(6);
  await select(session, "history-a");
  await session.wait(`${panel}.dataset.state === 'ambiguous' && ${verification}.innerText.includes('미확인')`, "여러 UUID가 접수된 대화의 재시작에서 이전 작업 복원 방지");
  await send(session, first);
  await scope(session, selected.record.id, "모호한 연결을 하나의 명시 UUID로 교체");
  await send(session, multiple);
  await session.wait(`${panel}.dataset.state === 'ambiguous'`, "여러 UUID의 새 요청은 검증 상태를 모호로 표시");
  if ((await savedBindingForA())?.state !== "ambiguous") throw Error("모호한 새 요청 뒤 이전 UUID가 저장돼 있습니다.");
  await session.terminate();
  session = null;
  const summary = { ok: true, scope: "work-panel-only", evidence: directory, checks };
  await fs.writeFile(path.join(directory, "summary.json"), JSON.stringify(summary, null, 2));
  console.log(JSON.stringify(summary));
}

async function verifyCurrentTodos(session: Awaited<ReturnType<typeof start>>) {
  const todo = 'document.querySelector("[data-testid=resource-sidebar]")';
  await session.input("사이드바 첫 요청 확인");
  await session.pressPrompt("Enter");
  const toggle = '[data-testid="resource-sidebar"] [data-testid="agent-plan-toggle"]';
  const detail = `${todo}?.querySelector('[data-testid="agent-plan-detail"]')`;
  await session.wait(`${detail}?.textContent === "공개 상세 확인" && !${detail}.checkVisibility()`, "진행 중 할 일의 상세는 기본으로 접힘");
  await session.click(toggle);
  await session.wait(`${detail}?.checkVisibility()`, "할 일 제목을 눌러 공개 설명 표시");
  await session.evaluate(`document.querySelector(${JSON.stringify(toggle)}).focus()`);
  const enter = { key: "Enter", code: "Enter", windowsVirtualKeyCode: 13 };
  await session.command("Input.dispatchKeyEvent", { type: "keyDown", ...enter, text: "\r" });
  await session.command("Input.dispatchKeyEvent", { type: "keyUp", ...enter });
  await session.wait(`${detail} && !${detail}.checkVisibility()`, "Enter로 할 일 상세 접기");
  await session.click(toggle);
  const children = `${todo}?.querySelectorAll('[data-testid="agent-plan-child"]')`;
  await session.wait(`(() => {
    const sidebar = ${todo};
    const rows = [...(${children} ?? [])];
    return rows.length === 3
      && rows.every(row => row.dataset.parentPlanIndex === '0')
      && rows.map(row => row.dataset.planStatus).join(',') === 'completed,inProgress,pending'
      && rows[1].innerText.includes('현재 하위 확인')
      && !sidebar.querySelector('.ao-request-title, [data-testid="agent-progress"], [data-testid="work-panel"]');
  })()`, "오른쪽 할 일에서 실제 수신한 두 계층과 세 상태를 표시");
  await session.wait(`(async () => {
    const events = await window.www.events(await window.www.workspace());
    const update = events.filter(event => event.method === 'www/todoPublished').at(-1);
    const sidebar = ${todo};
    const judgment = sidebar?.querySelector('[data-testid="agent-judgment"]');
    const time = sidebar?.querySelector('[data-testid="agent-plan"] time');
    return !!update && !!time && update.at === time.dateTime && !judgment;
  })()`, "공개 할 일의 실제 수신 시각을 표시하고 기본 Agent에서 공개 판단 요약을 숨김");
  await session.wait(`[...(${children} ?? [])].filter(row => row.dataset.planStatus === 'completed').length === 3`, "하위 항목의 완료 갱신을 표시");
  await session.screenshot("chat-todo");
  await session.wait("!document.querySelector('[data-testid=new-conversation]').disabled", "계획 첫 요청 종료");
  await session.input("사이드바 두 번째 요청 확인");
  await session.pressPrompt("Enter");
  await session.wait(`${todo}?.innerText.includes("아직 받은 할 일이 없습니다.") && !${todo}.innerText.includes("첫 요청 전용 단계")`, "다음 요청이 시작되면 이전 요청의 할 일을 제거");
  await session.wait(`${todo}?.innerText.includes("두 번째 요청 전용 단계") && !${todo}.innerText.includes("첫 요청 전용 단계") && !${detail} && (${children})?.length === 0`, "다음 요청의 평면 계획만 체크리스트에 표시");
}

async function verifyPublicSummaryPreview(session: Awaited<ReturnType<typeof start>>) {
  const selector = '[data-testid="turn-process"]';
  await session.input("접힌 공개 요약 확인");
  await session.pressPrompt("Enter");
  await session.wait(`(() => {
    const process = document.querySelector('${selector}');
    return process?.querySelector('details')?.open &&
      process.querySelector('[aria-label="Native 공개 추론 요약"]')?.innerText.includes('첫 공개 요약만 수신');
  })()`, "명령이 오기 전에도 실시간 공개 추론 요약을 본문에서 읽음");
  await session.click(`${selector} summary`);
  await session.wait(`(() => {
    const process = document.querySelector('${selector}');
    const preview = process?.querySelector('[data-testid="public-summary-preview"]');
    return process?.querySelector('details')?.open === false && preview?.checkVisibility() &&
      preview.innerText.includes('첫 공개 요약만 수신') && !process.querySelector('.turn-process-preview-commentary');
  })()`, "공개 추론 요약만 도착해도 접힌 채팅 본문에서 바로 표시");
  await fs.writeFile(path.join(workspace, "fixture-visible-summary-continue"), "");
  await session.wait(`(() => {
    const process = document.querySelector('${selector}');
    return process?.querySelector('[data-testid="public-summary-preview"]')?.innerText.includes('첫 공개 요약만 수신 뒤 요약 조각') &&
      process?.querySelector('.turn-process-preview-commentary')?.innerText.includes('뒤이어 온 공개 설명') &&
      !process?.textContent.includes('fixture-private-summary-sentinel');
  })()`, "설명이 사이에 와도 공개 요약의 두 조각을 모두 보존하고 비공개 원문은 표시하지 않음");
  await fs.writeFile(path.join(workspace, "fixture-visible-summary-reconcile"), "");
  await session.wait(`document.querySelector('${selector} [data-testid="public-summary-preview"]')?.innerText.includes('교차 도착한 공개 요약 전체')`,
    "완료 때 정정된 공개 요약 전체가 접힌 미리보기의 기존 조각을 대체");
  await session.click(`${selector} summary`);
  await session.wait(`(() => {
    const process = document.querySelector('${selector}');
    return process.querySelector('details')?.open && !process.querySelector('[data-testid="public-summary-preview"]').checkVisibility() &&
      !process.querySelector('.turn-process-preview-commentary').checkVisibility() &&
      process.querySelector('[aria-label="Native 공개 추론 요약"]')?.checkVisibility();
  })()`, "펼친 작업 과정에서 같은 요약을 읽고 접힌 미리보기는 중복 표시하지 않음");
  await fs.writeFile(path.join(workspace, "fixture-visible-summary-finish"), "");
  await session.wait("document.querySelector('.transcript')?.textContent.includes('공개 요약 검사를 마쳤습니다.')", "최종 답변까지 표시");
  await session.input("접힌 공개 요약 승인 경계 확인");
  await session.pressPrompt("Enter");
  await session.wait("document.querySelector('.approval.open')", "두 공개 요약 조각 사이에 승인 카드 표시");
  await fs.writeFile(path.join(workspace, "fixture-visible-summary-approval"), "");
  await session.wait(`document.querySelectorAll('${selector} [data-testid="public-summary-preview"]').length >= 3`, "승인 전후의 공개 요약 두 구간 수신");
  for (const offset of [2, 1]) {
    const summary = `(() => {
      const rows = document.querySelectorAll('${selector}');
      return rows[rows.length - ${offset}]?.querySelector('details[open] > summary');
    })()`;
    await session.evaluate(`${summary}?.click()`);
  }
  await session.wait(`(() => {
    const previews = [...document.querySelectorAll('${selector} [data-testid="public-summary-preview"]')].slice(-2);
    return previews.length === 2 && previews[0].textContent.includes(${JSON.stringify('승인 이전 공개 조각\n\n승인 이전 둘째 문단')}) &&
      previews[1].innerText.includes('승인 이후 공개 조각') && !previews[1].innerText.includes('승인 이전 둘째 문단');
  })()`, "권한 승인 전후의 작업 과정 각각에서 해당 공개 조각만 표시");
  await fs.writeFile(path.join(workspace, "fixture-visible-summary-approval-reconcile"), "");
  const receivedApprovalFragments = `(() => {
    const previews = [...document.querySelectorAll('${selector} [data-testid="public-summary-preview"]')].slice(-2);
    return previews.length === 2 && previews.every(preview => preview.textContent.includes('수신 조각')) &&
      previews[0].textContent.includes(${JSON.stringify('승인 이전 공개 조각\n\n승인 이전 둘째 문단')}) &&
      previews[1].textContent.includes('승인 이후 공개 조각') &&
      !previews[1].textContent.includes('문단');
  })()`;
  await session.wait(receivedApprovalFragments, "완료 스냅샷의 문단 구분자가 다른 승인 구간으로 원문을 옮기지 않음");
  await fs.writeFile(path.join(workspace, "fixture-visible-summary-approval-finish"), "");
  await session.wait("document.querySelector('.transcript')?.textContent.includes('요약 승인 경계 검사 완료')", "승인 경계의 후속 턴 종료");
  await session.wait(receivedApprovalFragments, "완료 요약을 짧게 정정해도 승인 후 수신 조각을 유지");
  await session.input("접힌 공개 요약 보관 한도 확인");
  await session.pressPrompt("Enter");
  await session.wait(`Array.from(document.querySelectorAll('${selector}')).at(-1)?.querySelector('[data-testid="public-summary-preview-truncated"]')`, "보관 한도에 도달한 실시간 요약 수신");
  await session.evaluate(`Array.from(document.querySelectorAll('${selector}')).at(-1)?.querySelector('details[open] > summary')?.click()`);
  await session.wait(`(() => {
    const rows = document.querySelectorAll('${selector}');
    const process = rows[rows.length - 1];
    const note = process?.querySelector('[data-testid="public-summary-preview-truncated"]');
    return process?.querySelector('details')?.open === false && note?.checkVisibility() && note.innerText.includes('일부 내용을 생략');
  })()`, "접힌 작업 과정에서도 공개 추론 요약의 보관 한도 초과를 안내");
  await fs.writeFile(path.join(workspace, "fixture-visible-summary-limit-finish"), "");
  await session.wait("document.querySelector('.transcript')?.textContent.includes('요약 보관 한도 검사 완료')", "보관 한도 사례의 최종 응답 표시");
  console.log(JSON.stringify({ ok: true, scope: "public-summary-preview", evidence: directory, checks }));
  await session.terminate();
}

// 실제 실행 로그를 격리된 Native 이력에 넣어 수집 경계부터 렌더까지 대조한다.
async function seedSessionEvidence(log: string) {
  const report = await fs.readFile(log, "utf8");
  const count = Number(/^\s*(\d+) pass\s*$/m.exec(report)?.[1]);
  if (!Number.isSafeInteger(count) || count <= 0 || !/^\s*0 fail\s*$/m.test(report)) throw Error("성공한 Bun 전체 로그가 필요합니다.");
  const history = Array.from({ length: 405 }, (_, index) => ({
    id: "long-" + index, status: "completed",
    items: [
      { id: "u-" + index, type: "userMessage", content: [{ type: "text", text: "검증 요청 [" + index + "]" }] },
      ...(index === 202 ? [{ id: "compact-middle", type: "contextCompaction", startedAtMs: 1794470000000, completedAtMs: 1794470001800 }] : []),
      ...(index === 403 ? [{ id: "no-output", type: "commandExecution", status: "completed", command: "bun test > prior.log", cwd: workspace, exitCode: 0 }] : []),
      ...(index === 404 ? [{ id: "focused-result", type: "commandExecution", status: "completed", command: "bun test", cwd: workspace, exitCode: 0, aggregatedOutput: report }] : []),
      { id: "a-" + index, type: "agentMessage", phase: "final_answer", text: "검증 결과 [" + index + "]" },
    ],
  }));
  const second = [{ id: "tail", status: "completed", items: [
    { id: "tail-user", type: "userMessage", content: [{type: "text", text: "출력 일부만 받은 요청"}] },
    { id: "tail-command", type: "commandExecution", status: "completed", command: "bun test > run.log 2>&1; tail -8 run.log", cwd: workspace, exitCode: 0,
      aggregatedOutput: report.trimEnd().split("\n").slice(-8).join("\n") },
    { id: "tail-answer", type: "agentMessage", phase: "final_answer", text: "요약만 수신" },
  ] }];
  await fs.writeFile(path.join(workspace, "fixture-history.json"), JSON.stringify({ "history-a": history, "history-b": second }));
  await fs.writeFile(path.join(workspace, "fixture-paged-turns"), "enabled");
  return count;
}

async function verifySessionEvidence(app: Awaited<ReturnType<typeof start>>, count: number, reopened: boolean) {
  const long = '[data-testid="conversation-item"][data-thread-id="history-a"]';
  const other = '[data-testid="conversation-item"][data-thread-id="history-b"]';
  const panel = '[data-testid="test-view"]';
  const openTests = () => app.click('[data-testid="resource-sidebar"]:not([hidden]) [data-testid="test-view-nav"]');
  const cases = 'document.querySelectorAll(\'[data-testid="test-view"] [data-testid="observed-test-case"]\').length';
  const context = '[data-testid="session-monitoring"]:not([hidden]) [data-testid="context-history"]';
  await app.click(long);
  for (let page = 0; page <= 20; page++) {
    if (page) await app.click('[data-testid="history-older"]');
    const end = 405 - page * 20;
    const start = Math.max(0, end - 20);
    const wanted = Array.from({ length: end - start }, (_, i) => start + i);
    if (page) wanted.push(...Array.from({ length: 20 }, (_, i) => 385 + i));
    await app.wait(`(() => {
      const text = document.querySelector('.transcript')?.textContent ?? '';
      const numbers = Array.from(text.matchAll(/검증 결과 \\[(\\d+)\\]/g), m => Number(m[1]));
      return (${page} === 0 || document.querySelector('.transcript').scrollTop < 3) && JSON.stringify(numbers) === '${JSON.stringify(wanted)}' && text.includes('검증 요청 [${start}]') && !text.includes('요약만 수신');
    })()`, (reopened ? "재시작" : "처음 열기") + " · 이전 결과 " + start + "–" + (end - 1) + " 및 최신 범위 순서·중복 확인");
    if (page === 10) {
      await app.toggleMonitor();
      await app.wait(`document.querySelector('${context} summary')?.textContent.includes('완료 1회')`, "조회한 이력 중간의 압축 완료 1건");
      await app.click(context + ' summary');
      await app.wait(`['2026-11-12T07:53:20.000Z', '2026-11-12T07:53:21.800Z'].every(stamp =>
        Array.from(document.querySelectorAll('${context} time')).some(node => node.dateTime === stamp)) &&
        document.querySelector('${context}').innerText.includes('원인 미확인') && !!document.querySelector('${context} [data-testid=context-history-partial]')`, "압축 시작·완료 시각과 미확인 원인을 구분하고 현재 조회 범위의 부분 집계 안내");
      await app.screenshot(reopened ? "context-reopened" : "context-history");
      await app.toggleMonitor();
    }
  }
  await app.wait("!document.querySelector('[data-testid=history-older]')", "첫 요청에 도달하면 이전 페이지 종료");
  await openTests();
  await app.wait(`${cases} === ${count}`, "실제 Bun 로그의 사례 수와 전용 TEST 목록 일치");
  await app.screenshot(reopened ? "observed-reopened" : "observed-full");
  await app.evaluate(`(() => {
    const select = document.querySelector('[data-testid=observed-test-request-select]');
    const prior = Array.from(select?.options ?? []).find(option => option.textContent.includes('검증 요청 [403]'));
    if (!prior) throw Error("출력 없는 이전 테스트 요청이 선택 목록에서 사라짐");
    select.value = prior.value;
    select.dispatchEvent(new Event("change", { bubbles: true }));
  })()`);
  await app.wait(`${cases} === 0 && document.querySelector('[data-testid=observed-test-unavailable]')?.textContent.includes('수집되지 않았습니다')`, "출력 없는 이전 요청은 최근 사례나 0건 대신 미수집으로 표시");
  if (reopened) return;
  await app.click(panel + " header button");
  await app.click(other);
  await app.wait("document.querySelector('.transcript').innerText.includes('요약만 수신')", "별도 대화로 전환");
  await app.toggleMonitor();
  await app.wait(`document.querySelector('${context} summary')?.textContent.includes('완료 0회')`, "다른 세션에 압축 이력 혼입 없음");
  await app.toggleMonitor();
  await openTests();
  await app.wait(`${cases} === 0 && document.querySelector('${panel}')?.innerText.includes('개별 결과 ${count}개')`, "꼬리 출력의 합계만 표시하고 다른 대화 사례를 가져오지 않음");
  await app.screenshot("observed-tail");
  await app.click(panel + " header button");
  await app.click(long);
  await app.wait("document.querySelector('.transcript').textContent.includes('검증 결과 [404]')", "대화 전환 후 최신 구간 우선 복원");
  await fs.writeFile(path.join(workspace, "fixture-hold-history"), "");
  await app.click('[data-testid="history-older"]');
  const live = "document.querySelector('.transcript').textContent.split('이전 페이지 대기 중 도착').length === 2";
  await app.wait(live + " && document.querySelector('[data-testid=history-older]')?.disabled", "이전 페이지 응답 전 실시간 결과 표시");
  await fs.writeFile(path.join(workspace, "fixture-release-history"), "");
  await app.wait(live + " && document.querySelector('.transcript').textContent.includes('검증 결과 [365]')", "과거 페이지와 실시간 결과를 중복 없이 병합");
}

// 실제 저장 대화의 Markdown 링크를 CDP 입력으로 클릭하고 별도 page를 관측한다.
async function verifyChatLinkWindows(app: Awaited<ReturnType<typeof start>>) {
  await app.click('[data-testid="conversation-item"][data-thread-id="history-a"]');
  await app.wait("document.querySelector('.chat-markdown a[data-chat-link]')", "저장 답변 Markdown 링크 표시");
  await app.input("새 창 검증 중 보존할 초안");
  const pages = async (): Promise<Data[]> => {
    const value: unknown = await (await fetch(`http://127.0.0.1:${app.port}/json/list`)).json();
    if (!Array.isArray(value)) throw Error("CDP 대상 목록을 읽지 못했습니다.");
    return value.map(object).filter(target => target.type === "page");
  };
  const inspect = async (target: Data, expression: string): Promise<unknown> => {
    if (typeof target.webSocketDebuggerUrl !== "string") throw Error("새 창 디버거 주소가 없습니다.");
    const socket = new WebSocket(target.webSocketDebuggerUrl);
    try {
      await new Promise<void>((resolve, reject) => { socket.addEventListener("open", () => resolve(), { once: true }); socket.addEventListener("error", () => reject(Error("새 창 디버거 연결 실패")), { once: true }); });
      const result = await new Promise<Data>((resolve, reject) => {
        const timer = setTimeout(() => reject(Error("새 창 평가 제한 시간")), 5000);
        socket.addEventListener("message", event => { const message = object(JSON.parse(String(event.data))); if (message.id === 1) { clearTimeout(timer); resolve(message); } });
        socket.send(JSON.stringify({ id: 1, method: "Runtime.evaluate", params: { expression, returnByValue: true } }));
      });
      if (result.error || object(result.result).exceptionDetails) throw Error(JSON.stringify(result));
      return object(object(result.result).result).value;
    } finally { socket.close(); }
  };
  const initial = await pages();
  if (initial.length !== 1) throw Error("초기 채팅 page가 하나가 아닙니다: " + initial.length);
  await app.click('.chat-markdown a[data-chat-link="' + linkProbeUrl + '"]');
  const externalLog = path.join(directory, "external-links-1.jsonl");
  let external = "";
  for (let attempt = 0; attempt < 100 && !external; attempt++) { external = await fs.readFile(externalLog, "utf8").catch(() => ""); if (!external) await pause(50); }
  if (external.trim() !== JSON.stringify(linkProbeUrl) || (await pages()).length !== 1) throw Error("일반 클릭의 외부 열기 또는 창 수가 다릅니다.");
  checks.push("일반 클릭은 외부 열기, Command 클릭은 별도 창");
  const wrongSelection = object(await app.evaluate(`(async () => {
    const selection = await window.www.workspace();
    return window.www.openChatLinkWindow(${JSON.stringify(linkProbeUrl)}, { ...selection, selectionEpoch: selection.selectionEpoch + 1 });
  })()`));
  if (wrongSelection.ok !== false || (await pages()).length !== 1) throw Error("선택 세대가 다른 요청에서 창이 생성됐습니다.");
  checks.push("클릭 때의 대화 선택 세대와 일치하지 않는 요청 거부");
  for (const [label, kind] of [["웹 문서", "web"], ["HTML 문서", "html"], ["PNG 이미지", "png"], ["없는 파일", "missing"]]) {
    const selector = `.chat-markdown a[data-chat-link]`;
    const position = object(await app.evaluate(`(() => { const node=[...document.querySelectorAll(${JSON.stringify(selector)})].find(a=>a.textContent===${JSON.stringify(label)}); if(!node)throw Error('링크 없음'); node.scrollIntoView({block:'center'}); const r=node.getBoundingClientRect(); return {x:r.x+r.width/2,y:r.y+r.height/2,scroll:document.querySelector('.transcript').scrollTop}; })()`));
    const before = await pages();
    await app.command("Input.dispatchMouseEvent", { type: "mousePressed", x: position.x, y: position.y, button: "left", clickCount: 1, modifiers: 4 });
    await app.command("Input.dispatchMouseEvent", { type: "mouseReleased", x: position.x, y: position.y, button: "left", clickCount: 1, modifiers: 4 });
    if (kind === "missing") {
      await app.wait("document.querySelector('.chat-message [role=status]')?.textContent.includes('파일을 찾을 수 없습니다')", "없는 파일 오류 표시");
      await pause(300);
      if ((await pages()).length !== before.length) throw Error("없는 파일에서 창이 생성됐습니다.");
    } else {
      let after: Data[] = [];
      for (let attempt = 0; attempt < 100; attempt++) { after = await pages(); if (after.length > before.length) break; await pause(50); }
      await pause(300);
      after = await pages();
      if (after.length !== before.length + 1) throw Error(`${label}: 창이 정확히 하나 생성되지 않았습니다: ${before.length} → ${after.length}`);
      const added = after.find(target => !before.some(previous => previous.id === target.id));
      if (!added) throw Error("새 창을 찾지 못했습니다.");
      let facts: Data = {};
      for (let attempt = 0; attempt < 100; attempt++) {
        facts = object(await inspect(added, "({url:location.href,text:document.body?.innerText,hasNode:typeof require!=='undefined',hasBridge:typeof window.www!=='undefined',image:!!document.querySelector('img'),executed:window.__linkProbeExecuted===true})"));
        if (kind === "web" && String(facts.text).includes("loopback link probe") || kind === "html" && facts.executed || kind === "png" && facts.image) break;
        await pause(50);
      }
      if (facts.hasNode || facts.hasBridge) throw Error("새 창에 앱 권한이 노출됐습니다.");
      if (kind === "web" && !String(facts.text).includes("loopback link probe")) throw Error("웹 창 문서를 확인하지 못했습니다.");
      if (kind === "html" && (!String(facts.text).includes("local HTML probe") || !facts.executed)) throw Error("로컬 HTML 문서 또는 실행 확인 실패");
      if (kind === "png" && !facts.image) throw Error("PNG 표시를 확인하지 못했습니다.");
      checks.push(label + " 실제 Markdown 클릭으로 독립 창 하나와 안전 UI 확인");
    }
    const preserved = object(await app.evaluate("({draft:document.querySelector('[data-testid=prompt-input]').value,scroll:document.querySelector('.transcript').scrollTop})"));
    if (preserved.draft !== "새 창 검증 중 보존할 초안" || preserved.scroll !== position.scroll) throw Error(label + " 클릭 뒤 초안 또는 스크롤이 바뀌었습니다.");
  }
  checks.push("없는 파일은 창 없이 오류 표시", "원래 대화의 초안과 클릭 직전 스크롤 보존");
  const unsupported = object(await app.evaluate(`(() => {
    const link = [...document.querySelectorAll(".chat-markdown a")].find(a => a.textContent === "상대 경로");
    if (!link) throw Error("상대 링크가 없습니다.");
    link.scrollIntoView({block:"center"});
    const r = link.getBoundingClientRect();
    return {x:r.x + r.width / 2, y:r.y + r.height / 2};
  })()`));
  const afterKnownLinks = (await pages()).length;
  await app.command("Input.dispatchMouseEvent", { type: "mousePressed", x: unsupported.x, y: unsupported.y, button: "left", clickCount: 1, modifiers: 4 });
  await app.command("Input.dispatchMouseEvent", { type: "mouseReleased", x: unsupported.x, y: unsupported.y, button: "left", clickCount: 1, modifiers: 4 });
  await app.wait("document.querySelector('.chat-message [role=status]')?.textContent.includes('로컬 절대 경로')", "지원하지 않는 상대 주소의 차단 이유 표시");
  if ((await pages()).length !== afterKnownLinks) throw Error("지원하지 않는 주소에서 창이 생성됐습니다.");

  const original = object(await app.evaluate("window.www.workspace()"));
  const currentSession = "document.querySelector('.session-surface:not([hidden])')?.dataset.sessionId";
  await app.click('.session-surface:not([hidden]) .session-tab-create');
  await app.wait(`${currentSession} && ${currentSession} !== ${JSON.stringify(original.sessionId)}`, "원래 대화의 초안을 유지한 채 다른 탭으로 전환");
  const otherTab = await app.evaluate(currentSession);
  const fromOrigin = object(await app.evaluate(`window.www.openChatLinkWindow(${JSON.stringify(linkProbeUrl)}, ${JSON.stringify(original)})`));
  if (fromOrigin.ok !== true || (await pages()).length !== afterKnownLinks + 1 || await app.evaluate(currentSession) !== otherTab) {
    throw Error("다른 탭 표시 중 클릭한 대화의 별도 창 열기 또는 탭 유지 실패");
  }
  checks.push("다른 탭 표시 중에도 클릭한 대화에 연결한 링크를 별도 창에서 열기");

  const beforeDelayed = (await pages()).length;
  const otherSelection = object(await app.evaluate(`window.www.workspace(${JSON.stringify(otherTab)})`));
  const delayed = app.evaluate(`window.www.openChatLinkWindow(${JSON.stringify(linkProbeUrl + "?slow")}, ${JSON.stringify(otherSelection)})`);
  try {
    for (let attempt = 0; attempt < 100 && !releaseSlowLink; attempt++) await pause(50);
    if (!releaseSlowLink) throw Error("느린 웹 링크의 요청을 관측하지 못했습니다.");
    await app.evaluate(`window.www.newConversation(${JSON.stringify(otherSelection)})`);
  } finally {
    releaseSlowLink?.();
  }
  const invalidated = object(await delayed);
  if (invalidated.ok !== false || (await pages()).length !== beforeDelayed) throw Error("로드 중 대상 대화가 바뀐 링크의 창을 차단하지 못했습니다.");
  checks.push("느린 링크를 읽는 동안 같은 탭의 대화가 바뀌면 창을 닫고 실패 반환");

  const refreshed = object(await app.evaluate(`window.www.workspace(${JSON.stringify(otherTab)})`));
  await app.evaluate(`(() => {
    window.__wwwStalledLinkResult = null;
    window.www.openChatLinkWindow(${JSON.stringify(linkProbeUrl + "?stalled")}, ${JSON.stringify(refreshed)})
      .then(result => { window.__wwwStalledLinkResult = result; });
    return true;
  })()`);
  await app.wait("window.__wwwStalledLinkResult !== null", "응답 지연 탐지와 처리 완료", 20_000);
  const stalled = object(await app.evaluate("window.__wwwStalledLinkResult"));
  if (stalled.ok !== false || !String(stalled.message).includes("시간이 초과") || (await pages()).length !== beforeDelayed) {
    throw Error("응답을 완료하지 않는 링크에서 시간 초과 또는 창 정리를 확인하지 못했습니다.");
  }
  checks.push("응답이 멈춘 웹 링크를 제한 시간 뒤에 정리하고 이유 표시");
}

async function verifyChat() {
try {
  const panelProbe = process.argv.includes("--chat-panels-only");
  const namedTestsProbe = process.argv.includes("--named-tests-only");
  const panelBuild = panelProbe ? ["npm", "run", "build", "--", "--verification"] : null;
  if (panelBuild) {
    execFileSync(panelBuild[0], panelBuild.slice(1), { cwd: root, stdio: "inherit" });
  }
  const namedTestsBuild = namedTestsProbe ? ["run", "build"] : null;
  if (namedTestsBuild) execFileSync("npm", namedTestsBuild, { cwd: root, stdio: "inherit" });
  const namedTestsSource = namedTestsBuild ? buildInfo(root) : null;
  const linkSource = linkWindowProbe ? buildInfo(root) : null;
  const linkBuild = linkSource ? JSON.parse(await fs.readFile(path.join(root, "dist/build-info.json"), "utf8")) as unknown : null;
  if (linkSource) assertPreviewBuiltSource(linkSource, linkSource, linkBuild, true);
  await seedProbeProjects(root, profile, [workspace]);
  const evidenceIndex = process.argv.indexOf("--session-evidence-only");
  if (evidenceIndex >= 0) {
    const log = process.argv[evidenceIndex + 1];
    if (!log) throw Error("실행한 Bun 전체 로그 경로가 필요합니다.");
    const count = await seedSessionEvidence(log);
    for (const round of [1, 2]) {
      session = await start(round);
      await verifySessionEvidence(session, count, round === 2);
      await session.terminate();
      session = null;
    }
    console.log(JSON.stringify({ evidence: directory, checks }));
    return;
  }
  if (linkWindowProbe) {
    linkServer = createHttpServer((request, response) => {
      const finish = () => {
        if (response.destroyed) return;
        response.writeHead(200, { "content-type": "text/html" });
        response.end("<!doctype html><body>loopback link probe</body>");
      };
      if (request.url?.endsWith("?slow")) releaseSlowLink = finish;
      else if (request.url?.endsWith("?stalled")) {
        response.writeHead(200, { "content-type": "text/html" });
        response.flushHeaders();
      }
      else finish();
    });
    await new Promise<void>(resolve => linkServer!.listen(0, "127.0.0.1", resolve));
    const address = linkServer.address();
    if (!address || typeof address === "string") throw Error("링크 검사용 서버 포트가 없습니다.");
    linkProbeUrl = `http://127.0.0.1:${address.port}/link`;
    await fs.writeFile(path.join(workspace, linkProbeHtmlName), '<!doctype html><body>local HTML probe<script>window.__linkProbeExecuted=true</script></body>');
    await fs.writeFile(path.join(workspace, "비교 시안 #100 .html"), "<!doctype html><body>다른 파일</body>");
    await fs.writeFile(path.join(workspace, "safe.png"), Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/aWQAAAAASUVORK5CYII=", "base64"));
  }
  if (!nativeProbe) await seedHistory();
  if (workVerificationProbe) return await verifyWorkEvidence();
  if (workPanelProbe) {
    await verifyWorkPanel();
    return;
  }
  const catalogProbe = process.argv.includes("--catalog-pages-only");
  if (catalogProbe) await fs.writeFile(path.join(workspace, "fixture-paged-catalog"), "enabled\n");
  session = await start(1);
  if (linkWindowProbe) {
    if (!linkSource) throw Error("링크 검사에서 빌드의 소스 식별을 확인할 수 없습니다.");
    await session.wait(`document.title === ${JSON.stringify(`WWW ${linkSource.label}`)}`, "현재 소스와 설치한 Electron 빌드 식별 일치");
    try { await verifyChatLinkWindows(session); }
    finally {
      if (linkServer) {
        await new Promise<void>(resolve => {
          linkServer!.close(() => resolve());
          linkServer!.closeAllConnections();
        });
        linkServer = null;
      }
    }
    await session.terminate();
    session = null;
    assertPreviewBuiltSource(linkSource, buildInfo(root), linkBuild, true);
    const summary = { result: "passed", scope: "chat-link-window-only", evidence: directory, checks };
    await fs.writeFile(path.join(directory, "summary.json"), JSON.stringify(summary, null, 2));
    console.log(JSON.stringify(summary));
    return;
  }
  if (process.argv.includes("--transition-overflow-only")) {
    await verifyTransitionOverflow(session);
    await session.terminate();
    session = null;
    const summary = { result: "passed", evidence: directory, checks };
    await fs.writeFile(path.join(directory, "summary.json"), JSON.stringify(summary, null, 2));
    console.log(JSON.stringify(summary));
    return;
  }
  if (process.argv.includes("--public-summary-preview-only")) return await verifyPublicSummaryPreview(session);
  if (nativeTurnSummary || fixtureTurnSummary) {
    const evidence = `(async()=>{
      const events=await window.www.events(await window.www.workspace());
      const ended=events.filter(event=>event.method==="turn/completed" && event.params?.turn?.status==="completed");
      const answers = Array.from(document.querySelectorAll('.transcript .final-answer'));
      const statuses = Array.from(document.querySelectorAll('.transcript [data-testid="turn-status"]'));
      const oldCards = document.querySelectorAll('[data-testid="result-summary"]').length;
      const turns=ended.map(({params})=>({
        threadId:params.threadId, id:params.turn.id,
        items:events.filter(event=>event.params?.threadId===params.threadId && event.params?.turnId===params.turn.id && event.method==="item/completed")
          .map(({params})=>({type:params.item?.type,phase:params.item?.phase,text:params.item?.type==="agentMessage"?params.item.text:undefined})),
        plan:events.some(event=>event.method==="turn/plan/updated" && event.params?.threadId===params.threadId && event.params?.turnId===params.turn.id),
      }));
      return {turns, answers:answers.map(node=>node.textContent), statuses:statuses.map(node=>node.textContent), oldCards,
        transcript:document.querySelector(".transcript").innerText,
        nativeEvents:events.filter(event=>["turn/plan/updated","www/todoPublished","item/completed","turn/completed"].includes(event.method))};
    })()`;
    const prompts = fixtureTurnSummary ? [
      { request: "요약 검증 첫째", expected: "첫째 결과 확인" },
      { request: "요약 검증 둘째", expected: "둘째 결과 확인" },
    ] : [
      { request: "이것은 앱의 Native 사건 검증입니다. 제공된 update_plan 도구로 두 단계 계획을 등록하고, 사용자에게 공개되는 진행 설명을 한 문장 남기세요. 읽기 전용 하위 작업 하나를 만들어 상수 2+3만 계산하도록 하고 결과를 기다리세요. 부모는 읽기 전용 명령 printf summary-first를 한 번 실행하세요. 제공되지 않은 도구나 작업을 시행했다고 쓰지 말고, 최종 답변에 확인한 값과 ‘첫째 결과 확인’을 포함하세요.", expected: "첫째 결과 확인" },
      { request: "이번에는 도구 없이 짧게 답하세요. 이전 요청의 문구를 반복하지 말고 이번 답변에 ‘둘째 결과 확인’을 포함하세요.", expected: "둘째 결과 확인" },
    ];
    const nativeAgent = `${evidence}.then(state=>{
      const first = state.turns[0];
      const artifacts = state.nativeEvents.filter(event=>event.params?.threadId===first?.threadId && event.params?.turnId===first?.id);
      const items = artifacts.filter(event=>event.method==="item/completed").map(event=>event.params.item);
      const completed = items.find(item=>item?.type==="subAgentActivity" && item.kind==="completed");
      const progress = items.findLast(item=>item?.type==="agentMessage" && item.phase==="commentary")?.text;
      const summary = items.findLast(item=>item?.type==="reasoning" && item.summary?.length)?.summary.join("\\n\\n");
      const sidebar = document.querySelector('[data-testid="resource-sidebar"]');
      const agents = Array.from(sidebar.querySelectorAll('[data-agent-id]'));
      const widget = agents.find(node=>node.dataset.agentStatus==="completed");
      const native = artifacts.findLast(event=>event.method==="turn/plan/updated");
      const todo = artifacts.findLast(event=>event.method==="www/todoPublished" && !event.historical);
      const fromTodo = !!todo && (!native || todo.params.items.some(row=>row.description || row.children?.length));
      const source = fromTodo ? todo : native;
      const rows = fromTodo ? todo.params.items : native?.params.plan;
      const panel = sidebar.querySelector('[data-testid="agent-plan"]');
      const displayed = Array.from(panel?.querySelectorAll('[data-plan-index]') ?? []);
      const planMatches = source ? !!panel && panel.querySelector("time")?.dateTime===source.at
        && panel.querySelector(".ao-section-title").textContent.includes("공개 할 일")===fromTodo
        && rows.length===displayed.length && rows.every((row,index)=>{
          const node = displayed[index];
          const copy = node.querySelector(".ao-plan-copy");
          const children = Array.from(node.querySelectorAll('[data-testid="agent-plan-child"]'));
          return node.dataset.planStatus===row.status && (copy.querySelector("summary span") ?? copy.firstChild).textContent===row.step
            && copy.querySelector(".ao-plan-detail")?.textContent===row.description
            && children.length===(row.children?.length ?? 0) && children.every((child,i)=>
              child.dataset.planStatus===row.children[i].status && child.lastElementChild.firstChild.textContent===row.children[i].step);
        }) : !panel;
      return { id:completed?.agentThreadId, path:completed?.agentPath, progress, summary, plan:first?.plan,
        source:source?.method, rows, planMatches, visiblePlan:!!panel, agentCount:agents.length,
        widgetId:widget?.dataset.agentId, widgetPath:widget?.querySelector("strong")?.textContent,
        visibleProgress:document.querySelector(".transcript .turn-process-preview-commentary")?.textContent,
        visibleSummary:document.querySelector('.transcript [data-testid="public-summary-preview"]')?.lastChild.textContent };
    })`;
    for (const [index, { request, expected }] of prompts.entries()) {
      await session.input(request);
      await session.pressPrompt("Enter");
      await session.wait(`${evidence}.then(state=>state.turns.length===${index + 1}
        && state.turns[${index}].items.some(item=>item.type==="agentMessage" && (${fixtureTurnSummary} || item.phase==="final_answer") && item.text?.includes(${JSON.stringify(expected)}))
        && state.answers[${index}]?.includes(${JSON.stringify(expected)}) && state.answers.length===${index + 1} && state.oldCards===0)`, `실제 Native ${index + 1}번째 종료와 같은 턴의 최종 답변·요약`, 60_000);
      if (!fixtureTurnSummary && index === 0) {
        await session.wait(`${nativeAgent}.then(agent=>agent.id && agent.id===agent.widgetId && agent.progress
          && agent.agentCount===1 && agent.path===agent.widgetPath && agent.visibleProgress===agent.progress
          && agent.summary===agent.visibleSummary && agent.planMatches)`, "첫째 Native 공개 진행과 완료된 하위 작업의 원문·Agent 표시 일치, 계획 수신 여부 대조");
        await fs.writeFile(path.join(directory, "first-agent.json"), JSON.stringify(await session.evaluate(nativeAgent), null, 2));
      }
    }
    const live = object(await session.evaluate(evidence));
    const turns = Array.isArray(live.turns) ? live.turns.map(object) : [];
    const threadId = turns[0]?.threadId;
    if (typeof threadId !== "string" || turns[1]?.threadId !== threadId || turns[0].id === turns[1].id) throw Error("두 Native 턴의 대화 식별이 일치하지 않습니다.");
    const previousFailure = `${evidence}.then(({statuses})=>statuses.length===1
      && statuses[0].includes("도구 실행 실패") && statuses[0].includes("하위 작업 실패"))`;
    if (fixtureTurnSummary) await session.wait(previousFailure, "첫째 실패가 두 번째 턴으로 이동하지 않음");
    await fs.writeFile(path.join(directory, "live-turns.json"), JSON.stringify(live, null, 2));
    await session.terminate();
    session = await start(2);
    const conversation = `[data-testid="conversation-item"][data-thread-id=${JSON.stringify(threadId)}]`;
    await session.wait(`document.querySelector(${JSON.stringify(conversation)})`, "실제 Native의 같은 저장 대화를 다시 찾음");
    await session.click(conversation);
    await session.wait(`document.querySelector(".transcript").innerText.includes("둘째 결과 확인")`, "저장 대화의 선택과 복원 완료 뒤 Native 원문 조회");
    await session.wait(`${evidence}.then(state=>state.turns.length===2
      && state.oldCards===0 && state.answers[0]?.includes("첫째 결과 확인") && state.answers[1]?.includes("둘째 결과 확인"))`,
    "실제 Electron 재시작 뒤 두 턴의 종료·최종 답변·요약 복원", 40_000);
    if (fixtureTurnSummary) await session.wait(previousFailure, "저장 대화 재열기 뒤 첫째 실패가 같은 요약에 남음");
    if (!fixtureTurnSummary) {
      const firstAgent = object(JSON.parse(await fs.readFile(path.join(directory, "first-agent.json"), "utf8")));
      await session.wait(`${nativeAgent}.then(agent=>agent.id===${JSON.stringify(firstAgent.id)} && agent.plan===${JSON.stringify(firstAgent.plan)} && agent.agentCount===0 && !agent.visiblePlan
        && agent.progress===${JSON.stringify(firstAgent.progress)} && agent.progress===agent.visibleProgress
        && agent.summary===${JSON.stringify(firstAgent.summary)} && agent.summary===agent.visibleSummary)`,
        "재열기 뒤 첫째 턴의 하위 작업과 계획 상태를 복원하고 둘째 턴 Agent 패널에 섞지 않음");
    }
    await fs.writeFile(path.join(directory, "reopened-turns.json"), JSON.stringify(await session.evaluate(evidence), null, 2));
    await session.terminate();
    session = null;
    console.log(JSON.stringify({ evidence: directory, nativeExecutable, checks }));
    return;
  }
  if (namedTestsBuild && namedTestsSource) {
    const buildPath = path.join(root, "dist/build-info.json");
    const embedded: unknown = JSON.parse(await fs.readFile(buildPath, "utf8"));
    assertPreviewBuiltSource(namedTestsSource, buildInfo(root), embedded, true);
    const loadedBuild = `document.title === ${JSON.stringify(`WWW ${namedTestsSource.label}`)}`;
    await session.wait(loadedBuild, "새로 빌드한 소스 식별과 Electron 창 제목 일치");
    const historyA = '[data-testid="conversation-item"][data-thread-id="history-a"]';
    const historyB = '[data-testid="conversation-item"][data-thread-id="history-b"]';
    const sidebar = '[data-testid="resource-sidebar"]:not([hidden])';
    const panel = '[data-testid="test-view"]';
    const openTestView = async () => {
      const point = object(await session!.evaluate(`(() => {
        const button = document.querySelector('${sidebar} [data-testid="test-view-nav"]');
        button.scrollIntoView({ block: "nearest" });
        const rect = button.getBoundingClientRect();
        const x = rect.x + rect.width / 2;
        const y = rect.y + rect.height / 2;
        if (!button.contains(document.elementFromPoint(x, y))) throw Error("Agent TEST 버튼이 가려졌습니다.");
        return { x, y };
      })()`));
      for (const type of ["mousePressed", "mouseReleased"]) {
        await session!.command("Input.dispatchMouseEvent", { type, button: "left", clickCount: 1, ...point });
      }
    };
    const closeTestView = () => session!.click(panel + ' header button');
    const caseRows = (scope: string) => `Array.from(document.querySelectorAll(${JSON.stringify(scope + ' [data-testid="observed-test-case"]')}))`;
    const group = (scope: string, key: string) => scope + ` [data-test-group="${key}"]`;
    const parsingKey = "file:test/test-observation.test.ts";
    const windowsKey = "file:test/workflow-windows-command.test.ts";
    const observedGroups = (scope: string) => `(() => {
      const read = key => document.querySelector(${JSON.stringify(scope)} + ' [data-test-group="' + key + '"]');
      const parsing = read(${JSON.stringify(parsingKey)});
      const windows = read(${JSON.stringify(windowsKey)});
      const unknown = read('unknown');
      const summary = group => group?.querySelector('summary')?.innerText ?? '';
      return ${caseRows(scope)}.length === 6
        && parsing?.open === true && parsing.querySelector('li')?.dataset.testOutcome === 'failed'
        && ['테스트 출력 해석', '출력 조각 복원 사례', '통과 1개', '실패 1개', '건너뜀 1개', 'TODO 1개'].every(text => summary(parsing).includes(text))
        && ['Windows 실행 파일 선택', '실제 Windows 실행 파일 선택', '통과 1개'].every(text => summary(windows).includes(text))
        && ['분류 미확인', '원장 읽기 유지 사례', '통과 1개'].every(text => summary(unknown).includes(text));
    })()`;
    const turnButton = '[data-testid="turn-test"]';
    const topStatus = '.chat-top-status';
    const topTestButton = topStatus + ' button';
    const button = `document.querySelector('${turnButton}')`;
    const exactTurn = `(() => {
      const target = document.querySelector('[data-testid="turn-test"]');
      const view = document.querySelector('[data-testid="test-view"]');
      return target?.dataset.turn && view?.dataset.testScope === 'turn'
        && view.dataset.testRequest === target.dataset.turn
        && !view.querySelector('select,[data-testid^="work-verification-"]')
        && ${observedGroups(panel)};
    })()`;
    await session.click(historyA);
    await session.wait("document.querySelector('.transcript').innerText.includes('저장된 답변')", "같은 대화의 기존 응답 로드");
    await session.input("테스트 사례 관측 확인");
    await session.pressPrompt("Enter");
    await session.wait(`${caseRows(sidebar)}.length === 0 && document.querySelector(${JSON.stringify(sidebar + ' [data-testid="test-view-nav"]')})?.textContent === 'TEST'`, "사이드바에는 테스트 제목만 표시");
    await openTestView();
    await session.wait("document.activeElement?.tagName === 'H1' && document.activeElement.textContent === 'TEST'", "전용 TEST 화면으로 초점 이동");
    await session.wait(`${caseRows(panel)}.length===1 && document.querySelector(${JSON.stringify(group(panel, parsingKey) + ' summary')})?.innerText.includes('출력 조각 복원 사례')`, "Bun 출력 중 완료된 테스트 줄과 파일 그룹만 TEST 화면에 표시");
    if (await session.evaluate(button)) throw Error("실행 중인 턴에 본문 TEST가 표시됨");
    await fs.writeFile(path.join(workspace, "fixture-test-cases-release"), "release");
    await session.wait(observedGroups(panel), "한 명령의 두 대상과 분류 미확인 그룹에 Bun·TAP 사례 및 네 가지 판정 표시");
    await session.wait(`(async () => {
      const turn = document.querySelector('${panel}').dataset.testRequest;
      const events = await window.www.events(await window.www.workspace());
      const output = events.find(event => event.method === "item/completed" && event.params?.turnId === turn
        && event.params.item?.type === "commandExecution" && event.params.item.command.startsWith("bun test "))?.params.item.aggregatedOutput;
      return output && ${caseRows(panel)}.every(row => output.includes(row.querySelector("span").textContent));
    })()`, "같은 요청의 Bun·TAP 완료 출력과 접힌 그룹을 포함한 TEST 사례명 대조");
    const windows = group(panel, windowsKey);
    const windowsGroup = `document.querySelector(${JSON.stringify(windows)})`;
    await session.wait(`${windowsGroup}?.open === false`, "통과한 그룹은 접힌 상태에서 요약을 표시");
    await session.command("Emulation.setFocusEmulationEnabled", { enabled: true });
    await session.evaluate(`${windowsGroup}.querySelector('summary').focus()`);
    const enter = { key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, nativeVirtualKeyCode: 13 };
    await session.command("Input.dispatchKeyEvent", { type: "keyDown", ...enter, text: "\r", unmodifiedText: "\r" });
    await session.command("Input.dispatchKeyEvent", { type: "keyUp", ...enter });
    await session.wait(`${windowsGroup}.open && ${caseRows(windows)}.some(row => row.dataset.testOutcome === 'passed' && row.innerText.includes('실제 Windows 실행 파일 선택'))`, "Enter로 그룹을 펼쳐 사례명과 판정을 읽음");
    await session.screenshot("named-tests");
    await session.click(panel + " .na-test-output");
    await session.wait("document.activeElement?.getAttribute('data-testid')==='command-preview' && document.activeElement.innerText.includes('의도적인 오류 표시 사례')", "TEST 화면에서 같은 명령의 원본 출력으로 이동");
    await session.wait(`document.querySelector('[data-testid="turn-status"][data-current-turn]')?.textContent.includes('실패')
      && [...document.querySelectorAll('.transcript .final-answer')].some(answer => answer.textContent.includes('명령 출력에서 확인한 테스트입니다.'))
      && !document.querySelector('[data-testid="result-summary"]')`, "채팅으로 돌아온 뒤 실패 근거와 해당 턴 최종 답변을 확인");
    await session.wait(button, "완료된 테스트 턴의 본문 버튼");
    await session.wait(`document.querySelector('${topTestButton}')?.textContent === 'TEST 보기'
      && document.querySelector('${topStatus} [role="status"]')?.textContent.includes('실패')
      && !document.querySelector('.transcript').contains(document.querySelector('${topStatus}'))`, "스크롤 영역 위에 현재 요청의 테스트와 상태 표시");
    for (const width of [860, 1440]) {
      await session.command("Emulation.setDeviceMetricsOverride", { width, height: 680, deviceScaleFactor: 1, mobile: false });
      await session.wait(`(() => {
        const status = document.querySelector('${topStatus}');
        const bounds = status.getBoundingClientRect();
        const pane = status.parentElement.getBoundingClientRect();
        const transcript = document.querySelector('.transcript').getBoundingClientRect();
        const input = document.querySelector('[data-testid="prompt-input"]').getBoundingClientRect();
        return bounds.height > 0 && bounds.height < pane.height / 3
          && transcript.height > 0 && transcript.top >= bounds.bottom && input.top >= transcript.bottom - 1
          && input.bottom <= pane.bottom + 1;
      })()`, `${width}px 창에서 상태 줄·대화 본문·입력창 배치 확인`);
    }
    await session.command("Emulation.clearDeviceMetricsOverride");
    await session.click(topTestButton);
    await session.wait(`${exactTurn} && document.activeElement?.tagName === 'H1'`, "상단 버튼으로 같은 요청의 TEST를 열고 제목에 초점 이동");
    await closeTestView();
    await session.wait(`document.activeElement === document.querySelector('${topTestButton}')`, "상단 TEST 버튼으로 초점 복원");
    const history = object(JSON.parse(await fs.readFile(path.join(workspace, "fixture-history.json"), "utf8")));
    const turns = history["history-a"];
    if (!Array.isArray(turns)) throw Error("저장 대화 A 누락");
    const targetId = object(turns.at(-1)).id;
    if (typeof targetId !== "string" || !targetId) throw Error("관측 테스트 턴 ID 누락");
    await session.wait(`document.querySelectorAll('${turnButton}').length === 1
      && ${button}.dataset.turn === ${JSON.stringify(targetId)}
      && document.querySelectorAll('.transcript [data-testid="turn-process"]').length >= 2
      && ${button}.parentElement.querySelector('[data-testid="turn-status"]')`, "승인 분할 뒤 결과 앵커에 본문 TEST 하나만 표시");
    await session.click(turnButton);
    await session.wait(exactTurn, "분할된 턴에서 정확한 요청의 여섯 사례만 표시");
    await session.click(historyB);
    await session.wait(`!document.querySelector('${panel}') && !${button}
      && document.activeElement?.dataset.testid !== 'turn-test'`, "대화 전환 시 기존 TEST와 원점 제거");
    await session.wait("document.querySelector('.transcript').innerText.includes('두 번째 저장 대화')", "다른 저장 대화 선택");
    await session.command("Emulation.setDeviceMetricsOverride", { width: 1040, height: 680, deviceScaleFactor: 1, mobile: false });
    await session.wait("document.querySelector('.workspace-agent-toggle')?.ariaExpanded === 'false'", "최소 창 너비에서 Agent 기본 접힘");
    await session.click(".workspace-agent-toggle");
    await session.wait(`document.querySelector('${sidebar} .na-header [data-testid="test-view-nav"]')?.checkVisibility()`, "1040px에서도 스크롤 영역 밖 Agent 헤더에 TEST 유지");
    await openTestView();
    await session.wait(`${caseRows(panel)}.length === 0 && document.querySelector(${JSON.stringify(panel + ' [role=status]')})?.textContent.includes('최근 요청에서 관측한 테스트 항목이 없습니다')`, "다른 대화에서는 조회가 끝나면 빈 TEST 상태이며 앞 대화 결과가 섞이지 않음");
    await closeTestView();
    await session.wait("document.activeElement?.dataset.testid === 'test-view-nav'", "돌아갈 때 TEST 버튼으로 초점 복원");
    await session.command("Emulation.clearDeviceMetricsOverride");
    await session.click(historyA);
    await session.wait("document.querySelector('.transcript').innerText.includes('저장된 답변')", "원래 저장 대화 선택");
    await openTestView();
    await session.wait(observedGroups(panel), "원래 대화로 돌아오면 같은 그룹과 판정을 표시");
    await session.terminate();
    session = await start(2);
    await session.wait(loadedBuild, "재시작한 Electron에서도 빌드 식별 일치");
    await session.click(historyA);
    await session.wait("document.querySelector('.transcript').innerText.includes('저장된 답변')", "원래 저장 대화 선택");
    await openTestView();
    await session.wait(observedGroups(panel), "재실행 후 명령 원장에서 그룹과 상태 복원");
    await session.screenshot("named-tests-restored");
    await closeTestView();
    await session.wait("document.activeElement?.dataset.testid === 'test-view-nav'", "복원한 TEST에서 돌아온 뒤 초점 이동 완료");
    await session.input("프레임 계측 확인");
    await session.wait("document.querySelector('[data-testid=prompt-input]')?.dataset.canSubmit === 'true'", "복원한 대화의 새 요청 전송 준비");
    await session.pressPrompt("Enter");
    await session.wait(`!document.querySelector('${topTestButton}')
      && !document.querySelector('${topStatus} [role="status"]')?.textContent.includes('실패')`, "새 요청을 보낼 때 상단의 이전 테스트 결과 제거");
    await openTestView();
    await session.wait(`${caseRows(panel)}.length === 0 && document.querySelector('[data-testid=observed-test-request-select]')?.selectedOptions[0]?.textContent.includes("관측 결과 확인 중") && document.querySelector(${JSON.stringify(panel + ' [role=status]')})?.textContent.includes('현재 요청을 확인하는 중')`, "새 턴 ID를 기다리는 동안 이전 테스트를 숨김");
    await fs.writeFile(path.join(workspace, "fixture-timing-accept"), "");
    await session.wait(`${caseRows(panel)}.length === 0 && document.querySelector('${panel} [role=status]')?.textContent.includes('현재 요청을 실행 중입니다')`, "요청 수락 후 테스트가 아직 없으면 종료가 아닌 실행 중 상태 표시");
    await fs.writeFile(path.join(workspace, "fixture-timing-first-native"), "");
    await session.wait(`${caseRows(panel)}.length === 0 && document.querySelector(${JSON.stringify(panel + ' [role=status]')})?.textContent.includes('최근 요청에서 관측한 테스트 항목이 없습니다')`, "새 요청에 테스트가 없음을 표시");
    await session.evaluate(`(() => {
      const choices = document.querySelector('[data-testid="observed-test-request-select"]');
      const previous = Array.from(choices.options).find(option => option.textContent.includes("이전 요청") && option.textContent.includes("테스트 사례 관측 확인"));
      if (!previous) throw Error("이전 테스트 요청 선택지 누락");
      choices.value = previous.value;
      choices.dispatchEvent(new Event('change', { bubbles: true }));
    })()`);
    await session.wait(observedGroups(panel), "이전 요청을 명시적으로 선택해 기존 여섯 사례를 중복 없이 조회");
    await closeTestView();
    await session.wait(`document.querySelectorAll('${turnButton}').length === 1
      && ${button}.dataset.turn === ${JSON.stringify(targetId)}`, "테스트 없는 최근 턴을 제외하고 복원한 과거 턴만 표시");
    await session.input("복귀할 초안");
    const reading = `JSON.stringify([
      document.querySelector('.transcript').scrollTop,
      document.querySelector('${sidebar} .na-scroll')?.scrollTop,
      document.querySelector('[data-testid=prompt-input]').value,
      document.querySelector('[data-testid=prompt-input]').dataset.canSubmit,
      document.querySelector('.work').innerText.includes('전송 실패')
    ])`;
    await session.evaluate(`${button}.scrollIntoView({block:'center'})`);
    await session.evaluate(`(() => {
      const transcript = document.querySelector('.transcript');
      transcript.scrollTop = Math.min(transcript.scrollTop, transcript.scrollHeight - transcript.clientHeight - 64);
      transcript.dispatchEvent(new Event('scroll'));
    })()`);
    await session.wait("document.querySelector('.transcript').dataset.readingEarlier === 'true'", "대화의 과거 읽기 위치에서 TEST를 열 준비");
    const before = await session.evaluate(reading);
    let savedTop: unknown;
    for (const escape of [false, true]) {
      await session.click(turnButton);
      await session.wait(exactTurn, "최근 요청에 테스트가 없어도 과거 턴의 사례만 표시");
      const scroll = `document.querySelector('${panel}').scrollTop`;
      if (!escape) await session.evaluate(`${scroll} = 24`);
      const testTop = await session.evaluate(scroll);
      if (escape && testTop !== savedTop) throw Error("같은 턴의 TEST 읽기 위치 유실");
      savedTop = testTop;
      if (escape) {
        await session.evaluate(`document.querySelector('${panel} h1').dispatchEvent(new KeyboardEvent('keydown', {key:'Escape', bubbles:true}))`);
      } else await closeTestView();
      try {
        await session.wait(`document.activeElement === ${button} && ${reading} === ${JSON.stringify(before)}`, "복귀 후 원점·초안·읽기 위치 유지");
      } catch (error) {
        const after = await session.evaluate(reading);
        const focus = await session.evaluate(`document.activeElement === ${button}`);
        throw Error(`TEST 복귀 전후 상태 불일치: ${before} → ${after}, 버튼 초점 ${focus}`, { cause: error });
      }
    }
    for (const [prompt, label] of [["테스트 후 턴 실패", "실행 실패"], ["테스트 후 턴 중단", "턴 중단됨"]]) {
      await session.input(prompt);
      await session.pressPrompt("Enter");
      await session.wait(`document.querySelector('${topStatus} strong')?.textContent === ${JSON.stringify(label)}
        && document.querySelector('${topTestButton}')?.textContent === 'TEST 보기'`, `${label} 상태에서도 상단에 TEST 표시`);
      await session.click(topTestButton);
      await session.wait(`document.querySelector('${panel}')?.dataset.testRequest !== ${JSON.stringify(targetId)}
        && ${observedGroups(panel)}`, `${label} 상태에서 해당 요청의 여섯 사례 표시`);
      await closeTestView();
      await session.wait(`document.activeElement === document.querySelector('${topTestButton}')`, `${label} 상태에서 상단 버튼으로 초점 복원`);
    }
    await session.terminate();
    session = null;
    const finalEmbedded: unknown = JSON.parse(await fs.readFile(buildPath, "utf8"));
    assertPreviewBuiltSource(namedTestsSource, buildInfo(root), finalEmbedded, true);
    const outcome = { result: "passed", evidence: path.relative(root, directory), checks, build: namedTestsSource };
    await fs.writeFile(path.join(directory, "summary.json"), JSON.stringify(outcome, null, 2));
    console.log(JSON.stringify(outcome));
    return;
  }
  if (process.argv.includes("--interrupt-terminals-only")) {
    const observed = session;
    const startAndInterrupt = async (prompt: string, command: string) => {
      await observed.input(prompt);
      await observed.pressPrompt("Enter");
      const card = `Array.from(document.querySelectorAll('[data-testid="command-card"]')).find(node=>node.querySelector('.command-summary')?.textContent===${JSON.stringify(command)})`;
      await observed.wait(`${card}?.querySelector('.command-heading')`, "중단할 명령의 카드 표시");
      await observed.evaluate(`${card}.querySelector('.command-heading[aria-expanded="false"]')?.click()`);
      await observed.wait(`document.querySelector('[data-testid=prompt-input][data-working=true]') && Array.from(document.querySelectorAll('.cmdline')).some(node=>node.textContent===${JSON.stringify(command)})`, "실행 중 Native 명령과 입력 상태 표시");
      await observed.pressPrompt("Escape");
      await observed.wait("!document.querySelector('[data-testid=prompt-input][data-working=true]') && document.querySelector('[data-testid=\"working-status\"]')?.textContent.includes('턴 중단됨')", "현재 턴의 최종 중단을 확인");
    };
    await startAndInterrupt("선택한 터미널 중단", "printf terminal-owned");
    await observed.wait("Array.from(document.querySelectorAll('[data-testid=\"command-card\"]')).some(card=>card.querySelector('.cmdline')?.textContent==='printf terminal-owned' && card.querySelector('.command-state')?.textContent.includes('명령 종료 확인'))", "Native가 확인한 현재 턴 명령 종료 표시");
    await observed.screenshot("selected-terminal-stopped");
    await fs.writeFile(path.join(workspace, "fixture-no-terminal-api"), "enabled");
    await startAndInterrupt("종료 API 미지원 확인", "printf terminal-unsupported");
    await observed.wait("(async()=>{const selected=await window.www.workspace();return (await window.www.events(selected)).some(event=>event.method==='fixture/terminalListUnavailable');})()", "과거 Native의 미지원 응답 관측");
    await observed.wait("Array.from(document.querySelectorAll('[data-testid=\"command-card\"]')).some(card=>card.querySelector('.cmdline')?.textContent==='printf terminal-unsupported' && card.querySelector('.command-state')?.textContent.includes('명령 종료 미확인'))", "미지원이면 명령 종료 미확인 상태 유지");
    const calls = (await fs.readFile(path.join(workspace, "fixture-calls.jsonl"), "utf8")).trim().split("\n").map(line => object(JSON.parse(line)));
    const stops = calls.filter(call => call.method === "thread/backgroundTerminals/terminate").map(call => object(call.params));
    if (stops.length !== 1 || stops[0].processId !== "owned-terminal" || stops[0].threadId !== "thread-new") throw Error("다른 턴의 터미널 종료를 요청했습니다.");
    if (!calls.some(call => call.method === "thread/backgroundTerminals/list" && object(call.params).cursor === "owned-terminal-page")) throw Error("대상 터미널의 다음 페이지를 찾지 않았습니다.");
    checks.push("현재 thread의 중단한 턴에서 확인된 터미널 ID 하나만 Native에 종료 요청");
    const result = { result: "passed", evidence: directory, checks, stops };
    await fs.writeFile(path.join(directory, "interrupt-terminals-summary.json"), JSON.stringify(result, null, 2));
    await observed.terminate();
    session = null;
    console.log(JSON.stringify(result));
    return;
  }
  if (catalogProbe) {
    const catalog = session;
    const search = '[data-testid="conversation-search"]';
    const first = '[data-testid="conversation-item"][data-thread-id="history-a"]';
    const older = '[data-testid="conversation-item"][data-thread-id="history-b"]';
    const more = '[data-testid="load-more-conversations"]';
    const refresh = '[aria-label="대화 목록 새로고침"]';
    const settled = "document.querySelector(" + JSON.stringify(refresh) + ")?.disabled===false";
    const has = (selector: string) => "!!document.querySelector(" + JSON.stringify(selector) + ")";
    await catalog.wait(has(first) + " && !" + has(older), "첫 페이지는 최근 대화만 표시");
    await catalog.evaluate(`(() => {
      const input = document.querySelector(${JSON.stringify(search)});
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, '저장 작업 B');
      input.dispatchEvent(new Event('input', { bubbles: true }));
    })()`);
    await catalog.wait("document.body.innerText.includes('불러온 대화 중 일치하는 항목이 없습니다.')", "아직 불러오지 않은 대화는 목록 검색에 없음");
    await catalog.click(more);
    await catalog.wait(has(older) + " && !" + has(more), "Native 두 번째 페이지로 찾은 이전 대화와 목록 끝");
    await catalog.click(older);
    await catalog.wait("document.querySelector('.transcript').innerText.includes('두 번째 저장 대화') && " + settled, "검색 결과에서 이전 대화 열기");
    const capture = async (label: string) => {
      const row = object(await catalog.evaluate(`({
        shown: ${has(older)}, query: document.querySelector(${JSON.stringify(search)}).value,
        active: document.querySelector(${JSON.stringify(older)})?.getAttribute('aria-current') ?? null,
        more: ${has(more)}
      })`));
      await catalog.screenshot(label);
      return { label, shown: row.shown, query: row.query, active: row.active, more: row.more };
    };
    const observations = [await capture("catalog-after-open")];
    await catalog.toggleMonitor();
    await catalog.wait("!document.querySelector('[data-testid=\"session-monitoring\"]').hidden", "같은 대화에서 모니터링 열기");
    await catalog.toggleMonitor();
    await catalog.wait("!document.querySelector('main.work').hidden && " + settled, "모니터링에서 같은 대화로 돌아오기");
    observations.push(await capture("catalog-after-monitor"));
    await catalog.input("이전 대화의 검색 결과 보존 확인");
    await catalog.pressPrompt("Enter");
    await catalog.wait(`(async()=> {
      const selected = await window.www.workspace();
      const events = await window.www.events(selected);
      return events.some(event => event.method === 'turn/completed' && !event.historical &&
        event.params.threadId === 'history-b' && event.params.turn.status === 'completed') && ${settled};
    })()`, "이전 대화에서 실제 후속 턴 종료와 목록 갱신");
    observations.push(await capture("catalog-after-followup"));
    const ok = observations.every(row => row.shown === true && row.active === "true" && row.query === "저장 작업 B" && row.more === false);
    if (ok) {
      await catalog.click(refresh);
      await catalog.wait(settled + " && !" + has(older) + " && " + has(more), "명시적 목록 새로고침은 첫 페이지 기준");
      const pageError = path.join(workspace, "fixture-catalog-page-error");
      await fs.writeFile(pageError, "enabled");
      const eventList = "await window.www.events(await window.www.workspace())";
      const firstSeq = await catalog.evaluate(`(async()=>{const events=${eventList};return events.at(-1)?.seq ?? 0;})()`);
      await catalog.input("이전 목록 불러오기와 턴 종료 경합");
      await catalog.pressPrompt("Enter");
      await catalog.wait(settled, "동시 실행의 첫 자동 목록 갱신 종료");
      await catalog.click(more);
      await catalog.wait(`(async()=>{const events=${eventList};return events.some(event=>event.method==='fixture/catalogPageWaiting');})()`, "이전 페이지 Native 응답을 지연시킨 상태");
      const toggle = '[data-testid="sidebar-toggle"]';
      const hidden = "document.querySelector('.target-sidebar .chat-conversations')?.hidden";
      await catalog.click(toggle);
      await catalog.wait(hidden + " === true", "이전 페이지 응답 대기 중 목록 접기");
      await catalog.click(toggle);
      await catalog.wait(hidden + " === false", "같은 프로젝트로 돌아와 이전 페이지 요청 유지");
      await fs.writeFile(path.join(workspace, "fixture-catalog-turn-release"), "release");
      await catalog.wait(`(async()=>{const events=${eventList};return events.some(event=>event.method==='turn/completed' && event.seq>${JSON.stringify(firstSeq)});})()`, "이전 페이지가 대기하는 사이 후속 턴 종료");
      await fs.writeFile(path.join(workspace, "fixture-catalog-page-release"), "release");
      await catalog.wait(settled, "실패한 이전 페이지 요청 종료");
      const failureVisible = await catalog.evaluate("document.querySelector('.chat-list-error')?.textContent.includes('이전 대화 페이지 시험 오류')===true");
      await catalog.screenshot("catalog-page-error");
      await fs.writeFile(path.join(directory, "catalog-page-error-summary.json"), JSON.stringify({ failureVisible, priorPageResult: await capture("catalog-after-page-error") }));
      if (failureVisible !== true) throw Error("대화 종료의 자동 갱신이 이전 페이지 요청 오류를 덮었습니다.");
      checks.push("후속 턴 자동 갱신과 경합해도 이전 페이지 오류를 화면에 유지");
      await fs.unlink(pageError);
      await catalog.click(more);
      await catalog.wait(has(older) + " && !" + has(more) + " && !document.querySelector('.chat-list-error')", "이전 페이지 재시도 후 검색 결과와 선택 복구");
    }
    const calls = (await fs.readFile(path.join(workspace, "fixture-calls.jsonl"), "utf8")).trim().split("\n").map(line => object(JSON.parse(line)));
    const loadedEarlier = calls.some(call => call.method === "thread/list" && object(call.params).cursor === "older-catalog");
    const resumedEarlier = calls.some(call => call.method === "thread/resume" && object(call.params).threadId === "history-b");
    const sentEarlier = calls.some(call => call.method === "turn/start" && object(call.params).threadId === "history-b");
    const passed = ok && loadedEarlier && resumedEarlier && sentEarlier;
    const result = { result: passed ? "passed" : "failed", evidence: directory, checks, observations, nativeCalls: { loadedEarlier, resumedEarlier, sentEarlier } };
    await fs.writeFile(path.join(directory, "catalog-pages-summary.json"), JSON.stringify(result, null, 2));
    console.log(JSON.stringify(result));
    if (!passed) throw Error("이전 페이지 대화의 검색 결과 또는 Native 연결이 사용자 흐름 중 유지되지 않았습니다.");
    await catalog.terminate();
    session = null;
    return;
  }
  if (process.argv.includes("--bash-reading-only")) {
    await session.command("Emulation.setDeviceMetricsOverride", { width: 860, height: 680, deviceScaleFactor: 1, mobile: false });
    await session.click('[data-thread-id="history-a"]');
    const shell = ".agent .chat-code.is-shell";
    await session.wait(`document.querySelectorAll('${shell}').length===2`, "Bash 코드 블록과 셸 프롬프트 문단 구분");
    await session.wait(`(() => {
      const blocks = Array.from(document.querySelectorAll('${shell}'));
      const pre = blocks[0].querySelector('pre');
      const start = pre.scrollLeft;
      pre.scrollLeft = 64;
      const moved = pre.scrollLeft > start;
      pre.scrollLeft = start;
      return blocks[0].querySelector('.chat-code-heading span').textContent === 'Bash'
        && blocks[1].querySelector('.chat-code-heading span').textContent === 'Git Bash'
        && blocks[1].querySelector('pre').textContent === ${JSON.stringify(promptParagraph)}
        && [...document.querySelectorAll('.chat-markdown p code')].some(code => code.textContent === 'git status')
        && [...document.querySelectorAll('.chat-markdown p')].some(p => p.textContent === '$ 100.00은 비용입니다.')
        && [...document.querySelectorAll('.chat-markdown p')].some(p => p.textContent === ${JSON.stringify("$ git is a version control system.\n$ cat is a pet.")})
        && moved && pre.scrollWidth > pre.clientWidth && innerWidth === 860
        && document.documentElement.scrollWidth === innerWidth
        && document.querySelector('.compose').getBoundingClientRect().bottom < innerHeight;
    })()`, "명령 라벨, 일반 문장과 인라인 코드 보존, 860px 셸 내부 스크롤");
    for (const [index, expected] of [bashCommand, promptCommand].entries()) {
      await session.evaluate(`document.querySelectorAll('${shell}')[${index}].querySelector('.chat-copy').focus()`);
      await session.command("Input.dispatchKeyEvent", {
        type: "keyDown", key: "Enter", code: "Enter", text: "\r", unmodifiedText: "\r",
        windowsVirtualKeyCode: 13, nativeVirtualKeyCode: 13,
      });
      await session.command("Input.dispatchKeyEvent", { type: "keyUp", key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, nativeVirtualKeyCode: 13 });
      await session.wait("navigator.clipboard.readText().then(text=>text===" + JSON.stringify(expected) + ")", "키보드로 명령을 복사하고 원문 대조");
    }
    await session.screenshot("bash-reading-860");
    const summary = { result: "passed", evidence: directory, checks };
    await fs.writeFile(path.join(directory, "summary.json"), JSON.stringify(summary, null, 2));
    await session.terminate();
    session = null;
    console.log(JSON.stringify(summary));
    return;
  }
  if (panelBuild) {
    const left = '[data-testid="sidebar-toggle"]';
    const right = '.workspace-agent-toggle';
    const panelState = (navigation: boolean, agent: boolean) => `[[${JSON.stringify(left)}, ${navigation}], [${JSON.stringify(right)}, ${agent}]].every(([selector, open]) => {
      const button = document.querySelector(selector);
      const panel = document.getElementById(button?.getAttribute('aria-controls'));
      return button?.checkVisibility() && button.getAttribute('aria-expanded') === String(open) && (selector === ${JSON.stringify(left)}
        ? panel?.dataset.sidebarMode === (open ? 'expanded' : 'rail') && (open || panel.getBoundingClientRect().width === 64)
        : panel?.checkVisibility() === open);
    })`;
    await session.command("Emulation.setDeviceMetricsOverride", { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
    await session.click('[data-testid="dashboard-nav"]');
    await session.wait("document.querySelector('[data-testid=target-dashboard]')?.checkVisibility()", "프로젝트 대시보드 진입");
    await session.wait(panelState(true, false), "대시보드의 Agent는 접힌 상태에서 시작");
    const dashboardWidth = await session.evaluate("document.querySelector('.dashboard-shell:not([hidden])').getBoundingClientRect().width");
    if (typeof dashboardWidth !== "number") throw Error("Agent를 열기 전 대시보드 폭 측정 실패");
    await session.click(right);
    await session.wait(panelState(true, true) + ` && document.querySelector('.dashboard-shell:not([hidden])').getBoundingClientRect().width < ${dashboardWidth}`, "대시보드에서 Agent를 열면 본문 옆에 배치");
    const agentTest = '[data-testid="resource-sidebar"] [data-testid="test-view-nav"]';
    await session.click(agentTest);
    await session.wait("document.querySelector('[data-testid=test-view]')?.checkVisibility()", "대시보드 Agent에서 TEST 진입");
    await session.click('[data-testid="test-view"] .monitoring-identity button');
    await session.wait(panelState(true, true) + ` && document.querySelector('[data-testid=target-dashboard]')?.checkVisibility()
      && document.activeElement?.matches(${JSON.stringify(agentTest)})`, "TEST 복귀 시 대시보드와 Agent의 원래 버튼 초점 복원");
    await session.click(left);
    await session.wait("document.querySelector('.sidebar[data-sidebar-mode=rail]:not([hidden])')?.getBoundingClientRect().width === 64", "대시보드에서 아이콘 레일로 접기");
    await session.click('[data-testid="chat-nav"]');
    await session.wait(panelState(false, true), "채팅으로 이동해도 왼쪽 레일과 오른쪽 Agent 유지");
    const catalogHidden = "document.querySelector('.target-sidebar .chat-conversations')?.hidden";
    await session.wait(catalogHidden + " === true", "아이콘 레일에서 대화 목록 숨김");
    await session.click(left);
    await session.wait(catalogHidden + " === false && document.querySelector('[data-thread-id=history-a]')?.checkVisibility()", "왼쪽 패널을 펼치면 대화 목록 복귀");
    await session.click('[data-thread-id="history-a"]');
    await session.wait("document.querySelector('.transcript')?.textContent.includes('기록 문단 20') && !document.querySelector('[data-testid=prompt-input]').disabled", "긴 저장 대화와 입력 준비");
    await session.input("패널 전환 뒤 보존할 초안");
    await session.wait(`(() => {
      const transcript = document.querySelector('.transcript');
      const answer = transcript.querySelector('.final-answer');
      const offset = answer.getBoundingClientRect().top - transcript.getBoundingClientRect().top;
      if (transcript.dataset.readingEarlier === 'true' && Math.abs(offset + 40) <= 2) return true;
      transcript.scrollTop += offset + 40;
      return false;
    })()`, "입력 초안과 과거 답변 읽기 위치 준비");
    const anchor = `(() => {
      const answer = document.querySelector('.transcript .final-answer');
      const top = document.querySelector('.transcript').getBoundingClientRect().top;
      return [...answer.querySelectorAll('p, pre, li, h1, h2, h3, h4, h5, h6, tr')]
        .find(block => block.getBoundingClientRect().bottom > top)?.getBoundingClientRect().top - top;
    })()`;
    const readingOffset = await session.evaluate(anchor);
    if (typeof readingOffset !== "number") throw Error("읽기 위치를 측정하지 못했습니다.");
    const width = "document.querySelector('main.work:not([hidden])').getBoundingClientRect().width";
    const initialWidth = await session.evaluate(width);
    if (typeof initialWidth !== "number") throw Error("초기 채팅 폭을 측정하지 못했습니다.");
    await session.wait(panelState(true, true), "기본 양쪽 패널 열림");
    await session.click(left);
    await session.wait(panelState(false, true), "왼쪽 패널만 접기");
    await session.wait(catalogHidden + " === true", "패널만 접어도 대화 목록 숨김");
    await session.click('[data-testid="view-page-nav"]');
    await session.wait("document.querySelector('[data-testid=project-list-close]')?.checkVisibility()", "접힌 사이드바에서 프로젝트 목록 열기");
    await session.click('[data-testid="project-list-close"]');
    await session.wait(panelState(true, true) + " && document.activeElement === document.querySelector('[data-testid=view-page-nav]')", "목록을 닫으면 탐색만 펼치고 프로젝트 버튼으로 포커스 복귀");
    await session.wait(`Math.abs((${anchor}) - ${readingOffset}) <= 2 && document.querySelector('[data-testid=prompt-input]').value === '패널 전환 뒤 보존할 초안'`, "프로젝트 목록 전환 후에도 읽기 위치와 초안 유지");
    await session.click(left);
    await session.wait(panelState(false, true), "프로젝트 목록에서 돌아와 왼쪽 패널 다시 접기");
    await session.click(right);
    await session.wait(panelState(false, false) + ` && ${width} > ${initialWidth}`, "두 패널을 접으면 채팅이 남은 폭 사용");
    await session.wait(`Math.abs((${anchor}) - ${readingOffset}) <= 2 && document.querySelector('[data-testid="prompt-input"]').value === '패널 전환 뒤 보존할 초안'`, "본문 읽기 위치와 초안 보존");
    await session.screenshot("chat-panels-closed");
    await session.wait(`(() => {
      const transcript = document.querySelector('.transcript');
      const paragraph = [...transcript.querySelectorAll('.final-answer p')].find(row => row.textContent.startsWith('긴 문단의 현재 읽는 줄'));
      if (!paragraph) return false;
      const range = document.createRange();
      range.setStart(paragraph.firstChild, 900);
      range.collapse(true);
      const top = transcript.getBoundingClientRect().top;
      const offset = range.getBoundingClientRect().top - top;
      if (Math.abs(offset - 10) <= 2 && transcript.dataset.readingEarlier === 'true') {
        const caret = document.caretRangeFromPoint(paragraph.getBoundingClientRect().left + 2, top + 2);
        if (!caret || !paragraph.contains(caret.startContainer)) return false;
        window.__chatPanelReadingRange = caret;
        window.__chatPanelReadingTop = caret.getBoundingClientRect().top - top;
        return true;
      }
      transcript.scrollTop += offset - 10;
      return false;
    })()`, "화면보다 긴 문단의 중간 줄로 이동");
    await session.click(right);
    await session.wait(panelState(false, true) + ` && Math.abs(window.__chatPanelReadingRange.getBoundingClientRect().top - document.querySelector('.transcript').getBoundingClientRect().top - window.__chatPanelReadingTop) <= 2`,
    "폭이 달라져도 긴 문단의 같은 줄을 유지");
    await session.click(right);
    const pressPanelKey = async (key: "Enter" | " " | "Tab") => {
      const code = key === " " ? "Space" : key;
      const windowsVirtualKeyCode = key === "Enter" ? 13 : key === "Tab" ? 9 : 32;
      const text = key === "Enter" ? "\r" : key === " " ? " " : undefined;
      await session!.command("Input.dispatchKeyEvent", { type: "keyDown", key, code, text, unmodifiedText: text, windowsVirtualKeyCode });
      await session!.command("Input.dispatchKeyEvent", { type: "keyUp", key, code, windowsVirtualKeyCode });
    };
    const focused = (selector: string) => `document.activeElement?.matches(${JSON.stringify(selector)})`;
    await session.evaluate(`document.querySelector(${JSON.stringify(left)}).focus()`);
    await pressPanelKey("Enter");
    await session.wait(panelState(true, false) + " && document.querySelector('[data-thread-id=history-a]')?.getAttribute('aria-current') === 'true'", "Enter로 왼쪽을 열고 원래 대화 확인");
    await pressPanelKey(" ");
    await session.wait(panelState(false, false) + ` && ${focused(left)}`, "Space로 왼쪽을 닫고 버튼 초점 유지");
    await session.evaluate(`document.querySelector(${JSON.stringify(right)}).focus()`);
    await pressPanelKey("Enter");
    await session.wait(panelState(false, true), "Enter로 오른쪽만 열기");
    await pressPanelKey(" ");
    await session.wait(panelState(false, false) + ` && ${focused(right)}`, "Space로 오른쪽을 닫고 버튼 초점 유지");
    await session.command("Emulation.setDeviceMetricsOverride", { width: 680, height: 680, deviceScaleFactor: 1, mobile: false });
    await session.click(left);
    await session.click(right);
    await session.wait(panelState(true, true) + " && document.querySelector('[data-testid=prompt-input]').getBoundingClientRect().width > 180", "좁은 창에서도 양쪽 패널을 열고 입력 가능");
    await session.input("승인 확인");
    await session.pressPrompt("Enter");
    await session.wait("document.querySelector('.approval.open [data-decision=accept]')?.checkVisibility()", "실행 중 미결 승인 대기");
    await session.click(left);
    await session.click(right);
    await session.wait(panelState(false, false) + " && document.querySelector('.approval.open [data-decision=accept]')?.checkVisibility()", "두 패널을 닫아도 미결 승인 유지");
    await session.click('.approval.open [data-decision="accept"]');
    await session.wait("document.querySelector('.transcript')?.textContent.includes('같은 대화에서 이어졌습니다.')", "아이콘 레일 상태에서 승인 후 실행 완료");
    await session.click(right);
    const previousPanel = await session.evaluate("document.querySelector('.session-surface:not([hidden])')?.id");
    await session.click('.session-surface:not([hidden]) .session-tab-create');
    await session.wait(`(() => {
      const panel = document.querySelector('.session-surface:not([hidden])');
      const agentButton = panel?.querySelector('.workspace-agent-toggle');
      const agentPanel = document.getElementById(agentButton?.getAttribute('aria-controls'));
      return panel && panel.id !== ${JSON.stringify(previousPanel)}
        && panel.querySelector('.sidebar:not([hidden])')?.getBoundingClientRect().width === 64
        && panel.querySelector('[data-testid=sidebar-toggle]')?.getAttribute('aria-expanded') === 'false'
        && agentButton?.getAttribute('aria-expanded') === 'true' && panel.contains(agentPanel) && agentPanel.checkVisibility();
    })()`, "새 대화 탭에서도 왼쪽 레일과 오른쪽 Agent 상태를 유지하고 패널은 현재 탭에 귀속");
    const buildInfo = JSON.parse(await fs.readFile(path.join(root, "dist/build-info.json"), "utf8"));
    const summary = { result: "passed", scope: "chat-panels-only", evidence: directory, checks, build: { command: panelBuild, info: buildInfo } };
    await fs.writeFile(path.join(directory, "summary.json"), JSON.stringify(summary, null, 2));
    await session.terminate();
    session = null;
    console.log(JSON.stringify(summary));
    return;
  }
  if (process.argv.includes("--activity-sidebar-only")) {
    await verifyCurrentTodos(session);
    const summary = { result: "passed", scope: "activity-sidebar-only", evidence: directory, checks };
    await fs.writeFile(path.join(directory, "summary.json"), JSON.stringify(summary, null, 2));
    await session.terminate();
    session = null;
    console.log(JSON.stringify(summary));
    return;
  }
  if (process.argv.includes("--work-flow-only")) {
    const [flow, result, jump] = ['[data-testid="work-flow"]', '[data-testid="turn-status"][data-current-turn]', ".chat-answer-jump"];
    const [flowNode, resultNode, jumpNode] = [flow, result, jump].map(selector => `document.querySelector(${JSON.stringify(selector)})`);
    const focusAt = (text: string) => `(() => {
      const focused = document.activeElement;
      const transcript = focused?.closest(".transcript");
      if (!focused || !transcript || focused.id !== ${jumpNode}?.getAttribute("aria-controls")) return false;
      const gap = focused.getBoundingClientRect().top - transcript.getBoundingClientRect().top;
      return focused.textContent.includes(${JSON.stringify(text)}) && gap >= -1 && gap < 48 && transcript.scrollTop > 0;
    })()`;
    const openSavedTurn = async (thread: string) => {
      const selector = `[data-thread-id="${thread}"]:not(:disabled)`;
      await session!.wait(`document.querySelector(${JSON.stringify(selector)})`, "저장 대화 선택 준비 " + thread);
      await session!.click(selector);
    };
    await openSavedTurn("history-a");
    await session.wait(`${resultNode}?.innerText.includes('실패') && !${flowNode}`, "실패한 명령이 있는 저장 대화는 상세 결과 즉시 노출");
    await openSavedTurn("history-b");
    await session.wait(`!${flowNode} && !${resultNode}
      && document.querySelector('.final-answer .chat-markdown ol li')?.textContent.includes('두 번째 저장 대화')
      && !document.querySelector('[data-testid="result-summary"]')`, "저장된 번호 목록 답변과 별도 결과 카드 제거 확인");
    const process = 'document.querySelector("[data-testid=turn-process]")';
    await session.wait(`${process}?.querySelector('summary').textContent === '작업 과정' && !${process}.querySelector('details').open && !${process}.innerText.includes('npm run typecheck')`, "저장 턴의 작업 과정은 접힌 상태로 시작");
    await session.command("Emulation.setFocusEmulationEnabled", { enabled: true });
    const processEnter = { key: "Enter", code: "Enter", text: "\r", unmodifiedText: "\r", windowsVirtualKeyCode: 13, nativeVirtualKeyCode: 13 };
    await session.evaluate(`${process}.querySelector('summary').focus()`);
    await session.command("Input.dispatchKeyEvent", { type: "keyDown", ...processEnter });
    await session.command("Input.dispatchKeyEvent", { type: "keyUp", ...processEnter });
    await session.wait(`${process}.querySelector('details').open && ${process}.innerText.includes('npm run typecheck')`, "키보드로 작업 과정을 펼쳐 현재 턴의 명령을 확인");
    await session.click('[data-testid=turn-process] summary');
    await session.wait(`!${process}.querySelector('details').open`, "작업 과정을 다시 접음");
    await session.command("Emulation.setDeviceMetricsOverride", { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
    await session.wait("innerWidth === 1440 && innerHeight === 900", "기본 창 크기에서 같은 대화와 작업 과정 확인");
    await session.screenshot("work-flow-compact");
    await session.command("Emulation.setDeviceMetricsOverride", { width: 1040, height: 680, deviceScaleFactor: 1, mobile: false });
    await session.wait(`(() => {
      const transcript = document.querySelector('.transcript');
      return innerWidth === 1040 && transcript.clientWidth >= 450
        && transcript.querySelector('.final-answer .chat-markdown ol li')?.textContent.includes('두 번째 저장 대화')
        && !!${jumpNode};
    })()`, "1040px 창에서 번호 목록 답변과 답변 이동 유지");
    await session.screenshot("work-flow-1040");
    await session.command("Emulation.clearDeviceMetricsOverride");
    await session.command("Emulation.setFocusEmulationEnabled", { enabled: true });
    await session.evaluate(`${jumpNode}.focus()`);
    const enter = { key: "Enter", code: "Enter", text: "\r", unmodifiedText: "\r", windowsVirtualKeyCode: 13, nativeVirtualKeyCode: 13 };
    await session.command("Input.dispatchKeyEvent", { type: "keyDown", ...enter });
    await session.command("Input.dispatchKeyEvent", { type: "keyUp", ...enter });
    await session.wait(focusAt("두 번째 저장 대화"), "키보드로 같은 턴의 답변 시작과 키보드 초점 이동");
    const point = object(await session.evaluate(`(() => {
      const button = ${jumpNode};
      button.scrollIntoView({ block: "center" });
      const rect = button.getBoundingClientRect();
      return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
    })()`));
    await session.command("Input.dispatchMouseEvent", { type: "mousePressed", button: "left", clickCount: 1, ...point });
    await session.command("Input.dispatchMouseEvent", { type: "mouseReleased", button: "left", clickCount: 1, ...point });
    await session.wait(`document.activeElement?.id === ${jumpNode}?.getAttribute("aria-controls") && document.activeElement.textContent.includes('두 번째 저장 대화')`, "마우스로 현재 턴의 답변으로 이동");
    await openSavedTurn("history-c");
    await session.wait(`${resultNode}?.innerText.includes('최종 답변') && !${jumpNode}`, "최종 답변이 없는 종료에는 상세 요약을 표시하고 이동 버튼 없음");
    await openSavedTurn("history-b");
    await session.wait(`!${resultNode} && !${flowNode} && document.querySelector('.final-answer .chat-markdown ol li')`, "저장 대화로 복원");
    await session.input("승인 확인");
    await session.pressPrompt("Enter");
    await session.wait(`document.querySelector('[data-decision="accept"]') && !${flowNode} && !${jumpNode}`, "새 요청의 승인은 바로 표시하고 이전 답변 이동 버튼은 제거");
    await session.click('[data-decision="accept"]');
    await session.wait(`!${resultNode} && !${flowNode} && document.querySelector('.final-answer .chat-markdown ol li')`, "승인 후 실시간 정상 종료 요약");
    await session.wait(`[...document.querySelectorAll('.final-answer ol')].some(list =>
      list.children.length === 2 && list.textContent.includes('같은 대화에서 이어졌습니다.'))
      && !document.querySelector('[data-testid="result-summary"]')`, "같은 대화의 새 턴에서 번호 목록 Markdown 답변을 표시");
    await session.input("턴 중단 확인");
    await session.pressPrompt("Enter");
    await session.wait(`${resultNode}?.tagName === 'SECTION' && ${resultNode}.dataset.turn === 'interrupted' && ${resultNode}.innerText.includes('실행 결과를 확인하지 못했습니다')`, "중단과 실행 결과 미확인 상세는 즉시 표시");
    await session.input("결과 미확인 확인");
    await session.pressPrompt("Enter");
    await session.wait(`${resultNode}?.dataset.turn === 'unknown' && !document.querySelector('[data-testid=new-conversation]').disabled && !${flowNode}`, "결과 미확인 종료의 상세 결과와 다음 요청 준비");
    await session.input("경계 승인 해소 대기");
    await session.pressPrompt("Enter");
    await session.wait("document.querySelector('.approval.open [data-decision]')", "서버 종료 전 승인에 바로 접근");
    await session.pressPrompt("Escape");
    await session.wait("Array.from(document.querySelectorAll('[data-testid=approval-card]')).some(card => card.innerText.includes('승인 요청 종료') && card.innerText.includes('더 이상 활성 상태가 아닙니다') && !card.querySelector('[data-decision]') && !card.closest('details'))", "이미 종료된 승인의 안내를 작업 과정 밖에 표시");
    await fs.writeFile(path.join(workspace, "fixture-resolved-release"), "release\n");
    await session.wait(`${resultNode}?.dataset.turn === 'interrupted'`, "승인 종료 이후 턴 중단 상태 확인");
    await session.input("실시간 카드 확인");
    await session.evaluate("(() => { const transcript = document.querySelector('.transcript'); transcript.scrollTop = 0; transcript.dispatchEvent(new Event('scroll')); })()");
    await session.pressPrompt("Enter");
    await session.wait(`(() => {
      const live = document.querySelector('.transcript [data-testid="turn-process"][data-live]');
      const command = live?.querySelector('.command-card');
      const progress = live?.querySelector('[data-testid="public-explanation"]');
      return live?.querySelector('details').open
        && command?.checkVisibility() && command.innerText.includes('printf live')
        && progress?.checkVisibility() && progress.innerText.includes('출력을 확인하고 있습니다.')
        && Boolean(command.compareDocumentPosition(progress) & Node.DOCUMENT_POSITION_FOLLOWING)
        && !${flowNode};
    })()`, "실시간 명령과 공개 설명은 가운데에 도착 순서로 바로 표시");
    await session.wait("document.querySelector('.new-content') && document.querySelector('.transcript').scrollTop < 2", "과거 답변을 읽는 위치에서 실시간 사건을 받아도 자동 이동하지 않음");
    await session.evaluate("const transcript = document.querySelector('.transcript'); transcript.scrollTop = transcript.scrollHeight;");
    await session.screenshot("chat-live-activity");
    await session.wait("!document.querySelector('[data-testid=new-conversation]').disabled", "실시간 요청 종료");
    await verifyCurrentTodos(session);
    await session.terminate();
    session = null;
    const summary = { result: "passed", scope: "work-flow-only", evidence: directory, checks };
    await fs.writeFile(path.join(directory, "summary.json"), JSON.stringify(summary, null, 2));
    console.log(JSON.stringify(summary));
    return;
  }
  if (process.argv.includes("--buttonless-composer-only")) {
    const app = session;
    const field = "document.querySelector('[data-testid=prompt-input]')";
    const height = () => app.evaluate(field + ".getBoundingClientRect().height");
    const checkButtonless = (label: string) => app.wait(
      "!document.querySelector('.compose-shell button, .compose .actions, .chat-attachments button')",
      label,
    );
    const paste = (value: string) => app.evaluate(`(() => {
      const input = ${field};
      const data = new DataTransfer();
      data.setData('text/plain', ${JSON.stringify(value)});
      return input.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
    })()`);
    const startTexts = async () => (await fs.readFile(path.join(workspace, "fixture-calls.jsonl"), "utf8"))
      .split("\n").filter(Boolean).map(line => object(JSON.parse(line)))
      .filter(call => call.method === "turn/start")
      .map(call => {
        const input = object(call.params).input;
        return Array.isArray(input) ? object(input[0]).text : null;
      });
    await checkButtonless("빈 입력창에 버튼과 하단 줄이 없음");
    for (const width of [1440, 860]) {
      await app.command("Emulation.setDeviceMetricsOverride", { width, height: 850, deviceScaleFactor: 1, mobile: false });
      await app.input("한 줄");
      const single = await height();
      await app.evaluate(field + ".focus()");
      await app.command("Input.dispatchKeyEvent", { type: "keyDown", key: "Enter", code: "Enter", text: "\r", modifiers: 8, windowsVirtualKeyCode: 13 });
      await app.command("Input.dispatchKeyEvent", { type: "keyUp", key: "Enter", code: "Enter", modifiers: 8, windowsVirtualKeyCode: 13 });
      await app.wait(field + ".value.includes('\\n')", "Shift+Enter 줄바꿈");
      if (Number(await height()) <= Number(single)) throw Error("줄바꿈으로 입력창이 늘어나지 않았습니다.");
      await app.input("자동 줄 감김 ".repeat(24));
      if (Number(await height()) <= Number(single)) throw Error("자동 줄 감김으로 입력창이 늘어나지 않았습니다.");
      await app.input("한 줄");
      if (await height() !== single) throw Error("줄을 줄였을 때 입력창 높이가 돌아오지 않았습니다.");
    }
    await app.input("/");
    await app.wait("document.querySelector('[data-testid=slash-command-list]')", "슬래시 목록");
    await checkButtonless("슬래시 후보에도 버튼이 없음");
    await app.pressPrompt("Escape");
    await app.input("");
    const short = "x".repeat(1000);
    if (!(await paste(short))) throw Error("1,000자 붙여넣기는 브라우저의 기본 편집을 사용해야 합니다.");
    // 합성 paste 이벤트는 기본 편집을 실행하지 않는다. Chromium 입력 명령으로 그 편집을 수행한다.
    await app.evaluate(field + ".focus()");
    await app.command("Input.insertText", { text: short });
    await app.wait(field + ".value === " + JSON.stringify(short), "1,000자가 접히지 않고 입력창에 그대로 표시");
    await app.pressPrompt("Enter");
    await app.wait(field + ".value === '' && document.querySelector('[data-testid=working-status]').textContent.includes('응답 종료')", "짧은 붙여넣기 요청 완료");
    if ((await startTexts()).at(-1) !== short) throw Error("1,000자 원문이 그대로 전달되지 않았습니다.");
    const cliSample = "x".repeat(1001);
    if (await paste(cliSample)) throw Error("1,001자 붙여넣기가 접히지 않았습니다.");
    await app.wait(field + ".value === '[Pasted Content 1001 chars]'", "Codex CLI와 동일한 글자 수 표시");
    await app.evaluate(`(() => { const input = ${field}; input.focus(); input.setSelectionRange(7, 7); })()`);
    await app.command("Input.insertText", { text: "!" });
    await app.wait(field + ".value === '[Pasted Content 1001 chars]!'", "접힌 표시 중간에 입력해도 원문은 유지하고 문자는 뒤에 추가");
    await app.pressPrompt("Enter");
    await app.wait(field + ".value === '' && document.querySelector('[data-testid=working-status]').textContent.includes('응답 종료')", "접힌 원문을 편집한 요청 완료");
    if ((await startTexts()).at(-1) !== cliSample + "!") throw Error("접힌 표시를 편집하는 동안 원문이 손실됐습니다.");
    await app.input("");
    await app.input("x".repeat(99_999));
    if (!(await paste("\r\n"))) throw Error("텍스트 영역에 한 글자로 들어가는 CRLF를 입력 한도에서 허용해야 합니다.");
    await app.input("");
    await app.click('[data-thread-id="history-a"]');
    await app.wait("document.querySelector('[data-thread-id=history-a]')?.getAttribute('aria-current') === 'true' && !" + field + ".disabled", "저장 대화 A 입력 준비");
    const raw = "  전송 실패 확인\r\n" + "x".repeat(1001) + "\n  ";
    const label = `[Pasted Content ${raw.length} chars]`;
    await paste(raw);
    await app.wait(field + ".value === " + JSON.stringify(label), "긴 붙여넣기를 글자 수로 접음");
    await app.click('[data-thread-id="history-b"]');
    await app.wait("document.querySelector('[data-thread-id=history-b]')?.getAttribute('aria-current') === 'true' && " + field + ".value === '' && !" + field + ".disabled", "다른 대화의 입력에 접힌 초안이 섞이지 않음");
    await app.click('[data-thread-id="history-a"]');
    await app.wait(field + ".value === " + JSON.stringify(label) + " && !" + field + ".disabled", "원래 대화로 돌아오면 접힌 초안 복원");
    if (await paste("x".repeat(100_000))) throw Error("접힌 원문을 포함한 입력 한도가 적용되지 않았습니다.");
    await app.wait("document.querySelector('.chat-compose-note').textContent.includes('입력 한도를')", "펼친 길이를 기준으로 초과 붙여넣기 안내");
    await app.screenshot("buttonless-folded-paste", ".compose-shell");
    await app.pressPrompt("Enter");
    await app.wait(`${field}.value === ${JSON.stringify(label)} && document.body.innerText.includes('합성 전송 실패')`, "실패 후 접힌 초안 복원");
    if ((await startTexts()).at(-1) !== raw) throw Error("Native로 전달된 공백과 줄바꿈이 원문과 다릅니다.");
    await app.input("");
    const empty = await height();
    const successful = "  " + cliSample + "\n  ";
    await paste(successful);
    await app.pressPrompt("Enter");
    await app.wait(field + ".value === '' && document.querySelector('[data-testid=working-status]').textContent.includes('응답 종료')", "전송 후 입력창이 비워짐");
    if ((await startTexts()).at(-1) !== successful || await height() !== empty) throw Error("원문 전송 또는 전송 후 높이 복원이 실패했습니다.");
    checks.push("버튼 없음, 1440·860px 자동 높이, 1,000/1,001자 경계, 원문 요청·실패 복원·한도 확인");
    await app.terminate();
    session = null;
    const summary = { result: "passed", scope: "buttonless-composer-only", evidence: directory, checks };
    await fs.writeFile(path.join(directory, "summary.json"), JSON.stringify(summary, null, 2));
    console.log(JSON.stringify(summary));
    return;
  }
  if (process.argv.includes("--compose-note-only")) {
    const input = '[data-testid="prompt-input"]';
    const note = ".chat-compose-note";
    const emptyNote = `(()=>{const node=document.querySelector(${JSON.stringify(note)});return node?.textContent === '' && node.getBoundingClientRect().height === 0;})()`;
    const turnStarts = async () => (await fs.readFile(path.join(workspace, "fixture-calls.jsonl"), "utf8").catch(() => ""))
      .split("\n").filter(Boolean).map(line => object(JSON.parse(line))).filter(call => call.method === "turn/start").length;
    const enter = async () => {
      await session!.evaluate(`document.querySelector(${JSON.stringify(input)}).focus()`);
      const event = { key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, nativeVirtualKeyCode: 13 };
      await session!.command("Input.dispatchKeyEvent", { type: "keyDown", ...event });
      await session!.command("Input.dispatchKeyEvent", { type: "keyUp", ...event });
    };
    await session.wait(emptyNote, "빈 입력에서 상시 안내와 빈 줄 높이 제거");
    await session.input("작성 중인 초안");
    await session.wait(emptyNote, "작성 중인 초안의 글자 수와 단축키가 표시되지 않음");
    await session.input("Enter 전송 확인");
    const before = await turnStarts();
    await enter();
    await session.wait(`document.querySelector(${JSON.stringify(input)}).value === '' && document.querySelector('.transcript')?.textContent.includes('Enter 전송 확인')`, "Enter 전송 유지");
    for (let attempt = 0; attempt < 50 && await turnStarts() !== before + 1; attempt += 1) await pause(20);
    if (await turnStarts() !== before + 1) throw Error("Enter 전송이 fixture turn/start 한 번과 일치하지 않습니다.");
    await session.input("붙여넣기 전 초안");
    const rejected = await session.evaluate(`(() => {
      const field = document.querySelector(${JSON.stringify(input)});
      if (!(field instanceof HTMLTextAreaElement)) return false;
      const data = new DataTransfer();
      data.setData("text/plain", "가".repeat(field.maxLength + 1));
      return !field.dispatchEvent(new ClipboardEvent("paste", { bubbles: true, cancelable: true, clipboardData: data }));
    })()`);
    if (!rejected) throw Error("한도 초과 붙여넣기 이벤트가 차단되지 않았습니다.");
    await session.wait(`document.querySelector(${JSON.stringify(input)}).value === "붙여넣기 전 초안" && document.querySelector(${JSON.stringify(note)})?.textContent.includes("입력 한도를")`, "붙여넣기 한도 초과 알림과 기존 초안 유지");
    checks.push("빈·작성 중 입력의 기본 안내와 빈 높이 없음, Enter 한 번 전송, 초과 붙여넣기 알림·초안 보존");
    await session.terminate();
    session = null;
    const summary = { result: "passed", scope: "compose-note-only", evidence: directory, checks };
    await fs.writeFile(path.join(directory, "summary.json"), JSON.stringify(summary, null, 2));
    console.log(JSON.stringify(summary));
    return;
  }
  if (process.argv.includes("--multiple-images-only")) {
    await verifyMultipleImages(session); await session.terminate(); session = null;
    const summary = { result: "passed", scope: "multiple-images-only", checks, limitations: ["실제 Electron과 합성 Native; OS 클립보드와 실제 모델은 별도 검증"] };
    await fs.writeFile(path.join(directory, "summary.json"), JSON.stringify(summary, null, 2));
    console.log(JSON.stringify({ evidence: directory, summary })); return;
  }
  if (process.argv.includes("--clipboard-image-only")) {
    await verifyClipboardImage(session);
    await session.terminate();
    session = null;
    const summary = { result: "passed", scope: "clipboard-image-only", checks };
    await fs.writeFile(path.join(directory, "summary.json"), JSON.stringify(summary, null, 2));
    console.log(JSON.stringify({ evidence: directory, summary }));
    return;
  }
  if (process.argv.includes("--ime-enter-only")) {
    await verifyImeEnter(session);
    await session.terminate();
    session = null;
    const summary = { result: "passed", scope: "ime-enter-only", evidence: directory, checks };
    await fs.writeFile(path.join(directory, "summary.json"), JSON.stringify(summary, null, 2));
    console.log(JSON.stringify(summary));
    return;
  }
  if (nativeSteer) {
    await session.input("도구를 사용하지 말고 001부터 250까지 숫자를 한 줄에 하나씩 출력하세요.");
    await session.pressPrompt("Enter");
    await session.wait("document.querySelector('.transcript .agent .chat-markdown')?.textContent.match(/00[1-9]/) && (document.querySelector('[data-testid=prompt-input]').dataset.steer === 'true')", "실제 Native 응답 스트리밍과 추가 지시 버튼", 35_000);
    await session.input("현재 응답의 끝에 확인이라고 덧붙여 주세요.");
    await session.pressPrompt("Enter");
    await session.wait(`(async()=>{const events=await window.www.workspace().then(scope=>window.www.events(scope));
      const start=events.find(event=>event.method==='turn/started');
      return !!start && events.some(event=>event.method==='turn/steerAccepted'
        && event.params.threadId===start.params.threadId && event.params.turnId===start.params.turn.id);})()`, "실제 Native가 스트리밍 중 같은 턴에 추가 지시를 접수", 30_000);
    await session.wait("!document.querySelector('[data-testid=prompt-input][data-working=true]')", "실제 턴 종료 뒤 검사용 앱 종료", 45_000);
    await fs.writeFile(path.join(directory, "native-steer-summary.txt"), checks.join("\n") + "\n");
    await session.terminate();
    session = null;
    console.log(JSON.stringify({ evidence: directory, nativeExecutable, checks }));
    return;
  }
  if (nativeSlash) {
    await session.input("/model");
    await session.pressPrompt("Enter");
    await session.wait("document.querySelectorAll('dialog[open] .chat-model-options button').length>0", "실제 Native 모델 목록 표시", 30_000);
    await session.click('dialog[open] > button:last-child');
    await session.input("도구를 사용하지 말고 검증 준비 완료라고 한 문장으로 답하세요.");
    await session.pressPrompt("Enter");
    await session.wait("document.querySelector('[data-testid=\"working-status\"]').textContent.includes('응답 종료')", "실제 Native 대화 이력 생성", 45_000);
    await session.input("/compact");
    await session.pressPrompt("Enter");
    await session.wait("document.querySelector('.chat-compose-note').textContent.includes('대화 압축 완료')", "실제 Native 압축 완료 표시", 80_000);
    await session.input("도구를 사용하지 말고 압축 이후 이어가기 확인이라고 답하세요.");
    await session.pressPrompt("Enter");
    await session.wait("document.querySelector('[data-testid=\"working-status\"]').textContent.includes('응답 종료') && Array.from(document.querySelectorAll('.chat-message:not(.is-streaming)')).some(message=>message.textContent.includes('압축 이후 이어가기 확인'))", "압축 후 같은 탭에서 일반 응답 종료", 45_000);
    await session.terminate();
    session = null;
    console.log(JSON.stringify({ evidence: directory, checks }));
    return;
  }
  if (process.argv.includes("--renderer-timing-only")) {
    const awaitingTiming = (phase: string, status: string, nextPhase: string) => `(async () => {
      const events = await window.www.events(await window.www.workspace());
      const timings = events.filter(e => !e.historical && e.method === 'diagnostics/timing');
      const boundary = timings.find(e => e.params.phase === ${JSON.stringify(phase)} && e.params.status === ${JSON.stringify(status)});
      return !!boundary && !timings.some(e => e.params.traceId === boundary.params.traceId
        && e.params.phase === ${JSON.stringify(nextPhase)} && e.params.status === 'completed');
    })()`;
    await session.input("프레임 계측 확인");
    await session.pressPrompt("Enter");
    await session.wait(awaitingTiming("turn/start", "started", "turn/start"), "접수 전에는 Native 요청 시작만 확인됨");
    await pause(200);
    await fs.writeFile(path.join(workspace, "fixture-timing-accept"), "");
    await session.wait(awaitingTiming("turn/start", "completed", "first-native"), "접수 후에도 첫 Native 내용 대기 구간을 구분");
    await pause(200);
    await fs.writeFile(path.join(workspace, "fixture-timing-first-native"), "");
    const timingSummary = `(async () => {
      const events = await window.www.events(await window.www.workspace());
      const timings = events.filter(e => !e.historical && e.method === 'diagnostics/timing');
      const first = timings.find(e => e.params.phase === 'first-native' && e.params.status === 'completed');
      if (!first) return null;
      const trace = timings.filter(e => e.params.traceId === first.params.traceId);
      if (!trace.some(e => e.params.phase === 'request' && e.params.status === 'completed')) return null;
      if (!events.some(e => e.seq >= first.seq && e.method === 'turn/completed' && e.params?.threadId === first.params.threadId)) return null;
      const rpc = trace.filter(e => e.params.phase === 'turn/start');
      const sent = rpc.find(e => e.params.status === 'started');
      const accepted = rpc.find(e => e.params.status === 'completed');
      if (!sent || !accepted) return null;
      const expected = trace.map(e => e.seq);
      const details = performance.getEntriesByName('www:renderer-commit-frame').map(e => e.detail);
      const actual = details.filter(e => e.traceId === first.params.traceId).map(e => e.seq);
      return { expected, actual, waitForAcceptanceMs: accepted.params.elapsedMs - sent.params.elapsedMs,
        waitForNativeContentMs: first.params.elapsedMs - accepted.params.elapsedMs };
    })()`;
    await session.wait(`(async () => {
      const summary = await ${timingSummary};
      return summary && summary.waitForAcceptanceMs >= 150 && summary.waitForNativeContentMs >= 150
        && summary.expected.length > 1 && summary.expected.length === summary.actual.length
        && summary.expected.every((seq, i) => seq === summary.actual[i]);
    })()`, "두 대기 구간을 구분하고 timing 사건이 프레임에 순서대로 한 번씩 연결됨");
    const summary = await session.evaluate(timingSummary);
    await fs.writeFile(path.join(directory, "renderer-timing.json"), JSON.stringify(summary));
    console.log(JSON.stringify({ evidence: directory, summary }));
    await session.terminate();
    session = null;
    return;
  }
  if (process.argv.includes("--editing-layout-only")) {
    const input = "document.querySelector('[data-testid=prompt-input]')";
    await session.command("Emulation.setDeviceMetricsOverride", { width: 860, height: 680, deviceScaleFactor: 1, mobile: false });
    await session.command("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "reduce" }] });
    await session.input("/theme");
    await session.pressPrompt("Enter");
    await session.wait("document.querySelector('dialog[open]')", "테마 선택기 열림");
    await session.evaluate("Array.from(document.querySelectorAll('dialog[open] button')).find(b=>b.textContent==='WWW Mint').click()");
    await session.click('[data-thread-id="history-a"]');
    await session.wait("document.querySelectorAll('.command-card').length>=65 && innerWidth===860 && matchMedia('(prefers-reduced-motion: reduce)').matches && document.querySelector('main.work').dataset.chatTheme==='www-mint'", "좁은 창과 모션 축소, Mint에서 긴 대화 복원");
    await session.input("편집 상태 중단 확인");
    await session.pressPrompt("Enter");
    const status = "document.querySelector('[data-testid=working-status]')";
    await session.wait(status + ".textContent.includes('Working')", "긴 대화의 실제 실행 상태 표시");
    const transcript = "document.querySelector('.transcript')";
    await session.evaluate(input + ".focus({preventScroll:true});" + transcript + ".scrollTop=0;" + transcript + ".dispatchEvent(new Event('scroll'))");
    await session.command("Input.insertText", { text: "첫 끝" });
    await session.evaluate(input + ".setSelectionRange(2, 2)");
    await session.evaluate(input + ".addEventListener('compositionstart', () => document.body.dataset.editingComposition='started', { once: true })");
    await session.command("Input.imeSetComposition", { text: "가운", selectionStart: 2, selectionEnd: 2 });
    await session.wait("document.body.dataset.editingComposition==='started' && " + input + ".value.includes('가운')", "실행 중 입력칸에서 Chromium 한글 조합 시작");
    await session.command("Input.insertText", { text: "가운데 " });
    await session.wait(input + ".value==='첫 가운데 끝' && " + input + ".selectionStart===6", "커서 위치에서 중간 편집 후 캐럿 보존");
    await session.evaluate(input + ".setSelectionRange(2, 5)");
    const pasteAllowed = await session.evaluate(`(() => {
      const node = ${input};
      const dispatch = text => {
        const clipboardData = new DataTransfer();
        clipboardData.setData('text/plain', text);
        return node.dispatchEvent(new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true }));
      };
      return !dispatch('가'.repeat(node.maxLength + 1)) && node.value === '첫 가운데 끝' && dispatch('두 줄\\n내용');
    })()`);
    if (!pasteAllowed) throw Error("붙여넣기 한도 초과 보호 또는 선택 범위 허용 실패");
    checks.push("합성 클립보드 사건으로 초과 붙여넣기 거부·초안 보존·정상 길이 허용");
    await session.command("Input.insertText", { text: "두 줄\n내용" });
    await session.wait(input + ".value===" + JSON.stringify("첫 두 줄\n내용 끝") + " && document.activeElement===" + input, "선택 구간 여러 줄 교체와 포커스 보존");
    await session.wait(transcript + ".scrollHeight>" + transcript + ".clientHeight+100 && " + transcript + ".scrollTop<40 && (()=>{const r=" + status + ".getBoundingClientRect();return r.height>0 && r.top>=0 && r.bottom<=innerHeight})()", "지난 대화를 읽는 위치와 고정 상태줄 유지");
    const history = JSON.parse(await fs.readFile(path.join(workspace, "fixture-history.json"), "utf8"));
    await session.click('.chat-message-actions button:last-child');
    const answer = history["history-a"][0].items.find((item: Data) => item.id === "saved-answer")?.text;
    if (typeof answer !== "string" || !answer.startsWith("## 저장된 답변")) throw Error("인용 원문을 확인할 수 없습니다.");
    const draft = "첫 두 줄\n내용 끝\n\n" + answer.split("\n").map(line => "> " + line).join("\n") + "\n\n";
    await session.wait(input + ".value===" + JSON.stringify(draft), "현재 초안에 원래 답변 전체가 인용됨");
    await session.pressPrompt("Escape");
    await session.wait("!document.querySelector('[data-testid=prompt-input][data-working=true]') && !" + status + ".textContent.includes('Working') && " + input + ".value===" + JSON.stringify(draft), "중단 후 상태가 바뀌고 편집 초안 보존");
    await session.click('[data-thread-id="history-b"]');
    await session.wait("document.querySelector('.transcript').textContent.includes('두 번째 저장 대화') && " + input + ".value!==" + JSON.stringify(draft), "다른 대화로 전환해 초안 격리 확인");
    await session.click('[data-thread-id="history-a"]');
    await session.wait(input + ".value===" + JSON.stringify(draft), "원래 대화에 돌아와 인용과 여러 줄 초안 복원");
    const summary = { checks, viewport: [860, 680], theme: "www-mint", reducedMotion: true, limits: ["여러 줄 입력은 CDP Input.insertText로 전달했다. OS 시스템 클립보드와 실제 IME는 별도 관찰 대상이다."] };
    await fs.writeFile(path.join(directory, "editing-layout.json"), JSON.stringify(summary, null, 2));
    await session.terminate();
    session = null;
    console.log(JSON.stringify({ directory, summary }));
    return;
  }
  if (process.argv.includes("--theme-only")) {
    const openPicker = async () => {
      await session!.input("/theme");
      await session!.pressPrompt("Enter");
      await session!.wait("document.querySelector('dialog[open] h2')?.textContent==='채팅 테마 선택'", "테마 선택기 열기");
    };
    const key = async (name: string, code: number, text?: string) => {
      const physical = name === " " ? "Space" : name;
      await session!.command("Input.dispatchKeyEvent", { type: "keyDown", key: name, code: physical, windowsVirtualKeyCode: code, nativeVirtualKeyCode: code, ...(text ? { text, unmodifiedText: text } : {}) });
      await session!.command("Input.dispatchKeyEvent", { type: "keyUp", key: name, code: physical, windowsVirtualKeyCode: code, nativeVirtualKeyCode: code });
    };
    const themeFile = path.join(profile, "chat-theme.json");
    const mint = `document.querySelector('.session-surface:not([hidden]) main.work').dataset.chatTheme==='www-mint'`;
    const workbench = `document.querySelector('.session-surface:not([hidden]) main.work').dataset.chatTheme==='www-workbench'`;
    const basic = 'getComputedStyle(document.querySelector(".session-surface:not([hidden]) main.work")).backgroundColor==="rgb(245, 244, 240)"';
    const focused = "document.activeElement===document.querySelector('[data-testid=\"prompt-input\"]')";
    const panelColors = (background: string, foreground: string) => `(() => {
      const surface=document.querySelector('.session-surface:not([hidden])');
      const panels=['.target-sidebar','[data-testid="resource-sidebar"]'];
      return innerWidth>=1000 && panels.every(selector=>{
        const panel=surface?.querySelector(selector);
        if(!panel||panel.getBoundingClientRect().width===0) return false;
        const style=getComputedStyle(panel);
        return style.backgroundColor===${JSON.stringify(background)} && style.color===${JSON.stringify(foreground)};
      });
    })()`;
    const basicPanels = panelColors("rgb(245, 244, 240)", "rgb(32, 33, 30)");
    const mintPanels = panelColors("rgb(12, 14, 13)", "rgb(230, 232, 230)");
    const themed = (selector: string, background: string, foreground: string) => `(() => {
      const node=document.querySelector(${JSON.stringify(selector)});
      const shell=document.querySelector('.session-shell');
      if(!node||!shell||!node.checkVisibility({opacityProperty:true,visibilityProperty:true})) return false;
      const style=getComputedStyle(node), root=getComputedStyle(shell);
      return style.getPropertyValue('--bg').trim()===${JSON.stringify(background)}
        && style.getPropertyValue('--text').trim()===${JSON.stringify(foreground)}
        && root.getPropertyValue('--bg').trim()===${JSON.stringify(background)}
        && root.getPropertyValue('--text').trim()===${JSON.stringify(foreground)};
    })()`;
    const verifyAppSurfaces = async (background: string, foreground: string, label: string) => {
      const rgb = `rgb(${background.slice(1).match(/../g)?.map(channel => Number.parseInt(channel, 16)).join(", ")})`;
      await session!.wait(themed('.session-tabs-bar', background, foreground), `${label} 세션 탭에 테마 토큰 적용`);
      await session!.click('[data-testid="view-page-nav"]');
      await session!.wait(themed('.home-sidebar', background, foreground), `${label} 프로젝트 목록에 테마 토큰 적용`);
      await session!.click('[data-testid="project-list-close"]');
      await session!.click('[data-testid="dashboard-nav"]');
      await session!.wait(`${themed('[data-testid="dashboard"]', background, foreground)} && getComputedStyle(document.querySelector('[data-testid="dashboard"]')).backgroundColor===${JSON.stringify(rgb)}`, `${label} 대시보드에 테마 적용`);
      await session!.click('[data-testid="ecosystem-nav"]');
      await session!.wait(themed('.ecosystem-shell', background, foreground), `${label} 생태계 기본 화면에 테마 토큰 적용`);
      await session!.click('[data-testid="architecture-tab"]');
      await session!.wait(themed('.ecosystem-work', background, foreground), `${label} 기능·책임 지도에 테마 토큰 적용`);
      await session!.click('[data-testid="system-map-tab"]');
      await session!.click('[data-testid="reports-nav"]');
      await session!.wait(`${themed('.reports-work', background, foreground)} && getComputedStyle(document.querySelector('.reports-work')).backgroundColor===${JSON.stringify(rgb)}`, `${label} 보고서에 테마 적용`);
      await session!.click('[data-testid="monitoring-nav"]');
      const monitorColor = background === '#08090a' ? "" : ` && getComputedStyle(document.querySelector('.native-activity-panel')).backgroundColor===${JSON.stringify(rgb)}`;
      await session!.wait(themed('[data-testid="session-monitoring"]', background, foreground) + monitorColor, `${label} 모니터링에 테마 적용`);
      await session!.click('[data-testid="chat-nav"]');
      await session!.wait(`${themed('main.work', background, foreground)} && document.querySelector('main.work:not([hidden])')`, `${label} 대화로 돌아와 테마 유지`);
    };
    await session.click('[data-thread-id="history-a"]');
    await session.wait("document.querySelector('.command-card')", "기존 명령 카드가 있는 대화 열기");
    await session.wait(workbench, "미설정 프로필의 WWW 기본 테마");
    await verifyAppSurfaces('#08090a', '#f2eeeb', 'WWW 기본');
    await openPicker();
    await session.evaluate("[...document.querySelectorAll('dialog[open] .chat-model-options button')].find(button => button.textContent === 'Terminal Basic').click()");
    await session.wait(`${basic} && getComputedStyle(document.querySelector('.command-card')).backgroundColor==='rgb(255, 254, 253)'`, "선택한 Terminal Basic 배경색이 채팅과 명령 카드에 적용");
    await session.wait(basicPanels, "넓은 창의 대화 목록과 Agent 패널에 Basic 배경색·글자색 적용");
    await verifyAppSurfaces('#f5f4f0', '#20211e', 'Basic');
    await session.evaluate(`(() => {
      const card = document.querySelector('.session-surface:not([hidden]) .command-card');
      const disclosure = card?.closest('details');
      if (disclosure && !disclosure.open) disclosure.querySelector('summary')?.click();
    })()`);
    await session.wait("document.querySelector('.session-surface:not([hidden]) .command-card .command-state')?.checkVisibility()", "명령 카드 공개 상태에 적용된 색 확인 가능");
    for (let step = 0; step < 160; step++) {
      await key("Tab", 9);
      if (await session.evaluate(`document.activeElement.matches('.session-surface:not([hidden]) textarea:focus-visible')`)) break;
    }
    const ratios = await session.evaluate(`(() => {
      const luminance = rgb => rgb.match(/[\\d.]+/g).slice(0, 3).map(Number).map(channel => {
        const c = channel / 255;
        return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
      }).reduce((sum, c, i) => sum + c * [0.2126, 0.7152, 0.0722][i], 0);
      const surface = document.querySelector('.session-surface:not([hidden])');
      const status = surface.querySelector('[data-testid="working-status"]');
      const original = status?.className;
      const check = (selector, focus = false) => {
        const element = surface.querySelector(selector);
        const minimum = focus ? 3 : 4.5;
        if (!element || !element.checkVisibility({opacityProperty:true, visibilityProperty:true})) return {selector, ratio: 0, minimum, reason: element ? 'hidden' : 'absent'};
        // 포커스는 입력창에 있고 테두리는 해당 입력창을 감싸는 작성 영역에 그려진다.
        const painted = focus ? element.closest('.compose') : element;
        if (!painted) return {selector, ratio: 0, minimum, reason: 'missing focus surface'};
        let node = painted;
        while (node && getComputedStyle(node).backgroundColor === "rgba(0, 0, 0, 0)") node = node.parentElement;
        if (!node) return {selector, ratio: 0, minimum};
        const style = getComputedStyle(painted);
        if (focus && (document.activeElement !== element || style.outlineStyle === 'none' || parseFloat(style.outlineWidth) < 2)) return {selector, ratio: 0, minimum};
        const ink = focus ? style.outlineColor : style.color;
        if (!ink.startsWith("rgb(") || !getComputedStyle(node).backgroundColor.startsWith("rgb(")) return {selector, ratio: 0, minimum, ink, background: getComputedStyle(node).backgroundColor};
        for (let ancestor = element; ancestor; ancestor = ancestor.parentElement) {
          if (Number(getComputedStyle(ancestor).opacity) !== 1) return {selector, ratio: 0, minimum, opacity: getComputedStyle(ancestor).opacity};
        }
        if (focus && -parseFloat(style.outlineOffset) < parseFloat(style.outlineWidth)) return {selector, ratio: 0, minimum};
        const fg = luminance(ink), bg = luminance(getComputedStyle(node).backgroundColor);
        return {selector, ratio: (Math.max(fg, bg) + 0.05) / (Math.min(fg, bg) + 0.05), minimum};
      };
      try {
        const text = ['main.work','textarea','.command-card .command-state','.target-sidebar','[data-testid="resource-sidebar"]','.chat-markdown a'];
        const rows = text.map(selector => check(selector));
        for (const tone of ['waiting', 'failed']) {
          if (status) status.className = 'chat-working-status is-' + tone;
          rows.push(check('[data-testid="working-status"].is-' + tone));
        }
        return [...rows, check('textarea:focus-visible', true)];
      } finally { if (status) status.className = original; }
    })()`);
    if (!Array.isArray(ratios) || ratios.length !== 9 || ratios.some(row => typeof row.ratio !== "number" || !(row.ratio >= row.minimum))) throw Error("Basic 화면 명암비 부족: " + JSON.stringify(ratios));
    checks.push("Basic 화면 텍스트·초점 명암비 " + JSON.stringify(ratios));
    await session.screenshot("terminal-basic", ".session-surface:not([hidden]) main.work");
    await openPicker();
    await session.wait("document.querySelector('dialog[open] button[aria-pressed=true]')?.textContent==='Terminal Basic'", "Basic 기본 선택 표시");
    await key("Tab", 9);
    await session.wait("document.activeElement?.textContent==='WWW Mint'", "키보드로 WWW Mint 이동");
    await key(" ", 32, " ");
    await session.wait(`${mint} && ${focused} && !document.querySelector('dialog[open]')`, "키보드 적용·입력창 초점 복귀");
    await session.wait(mintPanels, "테마를 선택하면 대화 목록과 Agent 패널도 Mint로 전환");
    await session.wait("getComputedStyle(document.querySelector('.command-card')).backgroundColor==='rgb(20, 24, 21)'", "명령 카드의 배경색도 Mint로 전환");
    await verifyAppSurfaces('#0c0e0d', '#e6e8e6', 'Mint');
    await openPicker();
    await key("Escape", 27);
    await session.wait(`${mint} && ${focused} && !document.querySelector('dialog[open]')`, "Escape 취소 시 테마·입력창 초점 유지");
    await session.click(".session-tab-create");
    await session.wait(`${mint} && document.querySelectorAll('main.work[data-chat-theme=www-mint]').length===2`, "기존 탭과 새 탭에 같은 테마 적용");
    await session.click("button[role=tab]");
    await openPicker();
    await fs.rename(themeFile, themeFile + ".preserved");
    await fs.mkdir(themeFile);
    try {
      await session.click("dialog[open] .chat-model-options button");
      await session.wait(`${mint} && document.querySelector('.chat-compose-note').textContent.includes('테마를 저장하지 못했습니다')`, "저장 실패 알림과 기존 테마 유지");
    } finally {
      await fs.rmdir(themeFile);
      await fs.rename(themeFile + ".preserved", themeFile);
    }
    const calls = (await fs.readFile(path.join(workspace, "fixture-calls.jsonl"), "utf8")).trim().split("\n").map(line => object(JSON.parse(line)));
    if (calls.some(call => call.method === "turn/start" || call.method === "turn/steer")) throw Error("테마 명령이 Native 사용자 요청을 발행했습니다.");
    await session.terminate();
    session = await start(2);
    await session.wait(`${mint} && ${mintPanels}`, "같은 앱 프로필 재시작 후 대화와 두 패널에 선택 테마 복원");
    await session.terminate();
    session = null;
    await fs.writeFile(themeFile, '"obsolete-theme"');
    session = await start(3);
    await session.wait(workbench, "지원하지 않는 저장값에서 WWW 기본 적용");
    await session.terminate();
    session = null;
    console.log(JSON.stringify({ evidence: directory, checks }));
    return;
  }
  if (process.argv.includes("--reading-colors-only")) {
    const openThemePicker = async () => {
      await session!.input("/theme");
      await session!.pressPrompt("Enter");
      await session!.wait("document.querySelector('dialog[open] h2')?.textContent==='채팅 테마 선택'", "테마 선택기 열기");
    };
    const verifyReadingColors = async (theme: string, themeLabel: string) => {
      await session!.click('[data-thread-id="history-a"]');
      await session!.wait("document.querySelector('.chat-markdown h2')?.textContent==='저장된 답변'", themeLabel + " 저장 답변 복원");
      await session!.input("입력창 색상 확인");
      await session!.evaluate("document.querySelector('[data-testid=prompt-input]').focus()");
      const reading = object(await session!.evaluate(`(() => {
        const surface = document.querySelector('.session-surface:not([hidden])');
        const work = surface?.querySelector('main.work');
        const question = surface?.querySelector('[data-testid="user-request"]');
        const answer = surface?.querySelector('.agent');
        const composer = work.querySelector('.compose');
        const input = composer.querySelector('textarea');
        const transcript = work.querySelector('.transcript');
        const padding = getComputedStyle(transcript);
        const available = transcript.clientWidth - parseFloat(padding.paddingLeft) - parseFloat(padding.paddingRight);
        const inputRect = input.getBoundingClientRect();

        const color = selector => getComputedStyle(answer.querySelector(selector)).color;
        const background = element => {
          for (let node = element; node; node = node.parentElement) {
            const value = getComputedStyle(node).backgroundColor;
            if (value !== 'rgba(0, 0, 0, 0)') return value;
          }
          return '';
        };
        const channels = value => {
          if (value.startsWith('#')) return value.slice(1).match(/../g).map(pair => parseInt(pair, 16));
          const values = value.match(/[\\d.]+/g)?.slice(0, 3).map(Number);
          if (!values || values.length !== 3) return null;
          return value.startsWith('color(srgb') ? values.map(channel => channel * 255) : values;
        };
        const luminance = value => {
          const rgb = channels(value);
          if (!rgb) return null;
          return rgb.map(channel => {
            const normalized = channel / 255;
            return normalized <= 0.04045 ? normalized / 12.92 : ((normalized + 0.055) / 1.055) ** 2.4;
          }).reduce((sum, channel, index) => sum + channel * [0.2126, 0.7152, 0.0722][index], 0);
        };
        const ratio = (foreground, backdrop) => {
          const fg = luminance(foreground), bg = luminance(backdrop);
          return fg === null || bg === null ? 0 : (Math.max(fg, bg) + 0.05) / (Math.min(fg, bg) + 0.05);
        };
        const contrast = selector => {
          const element = answer.querySelector(selector);
          return ratio(getComputedStyle(element).color, background(element));
        };
        return {
          composerNeutral: channels(background(composer)).join() === channels(getComputedStyle(work).getPropertyValue('--surface').trim()).join(),
          inputContrast: ratio(getComputedStyle(input).color, background(input)),
          inputFocused: input === document.activeElement && getComputedStyle(composer).outlineStyle === 'solid' &&
            ratio(getComputedStyle(composer).outlineColor, background(composer)) >= 3 && input.dataset.canSubmit === 'true',
          answerFullWidth: Math.abs(answer.getBoundingClientRect().width - available) <= 1,
          singleLineComposer: composer.offsetHeight <= 42 && !composer.querySelector('button, .actions') && inputRect.width >= composer.clientWidth - 14,
          balancedBorders: [transcript.querySelector('.explanation'), transcript.querySelector('.command-card.item-failed'), surface.querySelector('.chat-conversation-list .is-current')].every(node => {
            const style = getComputedStyle(node);
            return style.borderLeftWidth === style.borderRightWidth && style.borderLeftColor === style.borderRightColor;
          }),
          theme: work?.dataset.chatTheme,
          scheme: getComputedStyle(work).colorScheme,
          roles: [question?.querySelector('.chat-role-question')?.textContent, answer?.querySelector('.chat-role-answer')?.textContent],
          questionBorder: getComputedStyle(question).borderWidth,
          questionRadius: getComputedStyle(question).borderRadius,
          questionBackground: getComputedStyle(question).backgroundColor,
          answerBackground: getComputedStyle(answer).backgroundColor,
          questionContrast: (() => {
            const label = question.querySelector('.chat-role-question');
            return ratio(getComputedStyle(label).color, background(label));
          })(),
          questionBodyContrast: (() => {
            const body = question.querySelector(':scope > div');
            return ratio(getComputedStyle(body).color, background(body));
          })(),
          answerRoleContrast: contrast('.chat-role-answer'),
          answerBodyContrast: contrast('.chat-markdown p'),
          colors: ['h2', 'strong', 'a', 'th'].map(selector => color('.chat-markdown ' + selector)),
          contrasts: ['h2', 'strong', 'a', 'th'].map(selector => contrast('.chat-markdown ' + selector)),
          underline: getComputedStyle(answer.querySelector('.chat-markdown a')).textDecorationLine,
          nestedEmphasis: (() => {
            const link = getComputedStyle(answer.querySelector('.chat-markdown a:has(strong)'));
            return color('.chat-markdown a strong') === color('.chat-markdown p > strong') &&
              contrast('.chat-markdown a strong') >= 4.5 &&
              link.textDecorationLine.includes('underline') && link.textDecorationColor === color('.chat-markdown a');
          })(),
          tableScrollable: (() => {
            const table = Array.from(answer.querySelectorAll('.chat-markdown table')).at(-1);
            if (!table) return false;
            const before = table.scrollLeft;
            table.scrollLeft = 48;
            const moved = table.scrollLeft > before;
            table.scrollLeft = before;
            return table.scrollWidth > table.clientWidth && moved && ['auto', 'scroll'].includes(getComputedStyle(table).overflowX);
          })()
        };
      })()`));
      if (reading.theme !== theme ||
          !Array.isArray(reading.roles) || reading.roles.join("|") !== "내 질문|Codex 답변" ||
          reading.questionBorder !== "0px" || reading.questionRadius !== "0px" ||
          reading.questionBackground === reading.answerBackground ||
          typeof reading.questionContrast !== "number" || reading.questionContrast < 4.5 ||
          typeof reading.questionBodyContrast !== "number" || reading.questionBodyContrast < 4.5 ||
          typeof reading.answerRoleContrast !== "number" || reading.answerRoleContrast < 4.5 ||
          typeof reading.answerBodyContrast !== "number" || reading.answerBodyContrast < 4.5 ||
          !Array.isArray(reading.colors) || new Set(reading.colors).size !== 4 ||
          !Array.isArray(reading.contrasts) || reading.contrasts.some(value => typeof value !== "number" || value < 4.5) ||
          typeof reading.underline !== "string" || !reading.underline.includes("underline") ||
          reading.nestedEmphasis !== true || reading.tableScrollable !== true) {
        throw Error(themeLabel + " 질문·답변·Markdown 읽기 색상 오류: " + JSON.stringify(reading));
      }
      checks.push(themeLabel + " 질문·답변 본문, 화자 표시와 Markdown 계층의 4.5:1 대비, 강조 링크의 파란 밑줄");
      if (reading.composerNeutral !== true || reading.inputFocused !== true ||
          typeof reading.inputContrast !== "number" || reading.inputContrast < 4.5) {
        throw Error(themeLabel + " 입력창 표면·포커스·대비 확인 실패: " + JSON.stringify(reading));
      }
      checks.push(themeLabel + " 중립 입력창과 키보드 초점, 입력 대비 4.5:1");
      if (reading.answerFullWidth !== true || reading.singleLineComposer !== true) {
        throw Error(themeLabel + " 답변 폭 또는 입력창 배치 오류: " + JSON.stringify(reading));
      }
      checks.push(themeLabel + " 답변은 대화 전체 폭을 쓰고 버튼 없이 입력이 전체 폭을 사용");
      if (reading.balancedBorders !== true) throw Error(themeLabel + " 한쪽 테두리 강조가 남아 있습니다.");
      checks.push(themeLabel + " 공개 설명·실패한 명령·선택된 대화에는 왼쪽에만 있는 강조선이 없음");
      const measureComposer = `(() => {
        const work = document.querySelector('main.work:not([hidden])');
        const transcript = work.querySelector('.transcript');
        const answer = transcript.querySelector('.agent .chat-message');
        const composer = work.querySelector('.compose');
        const input = composer.querySelector('textarea');
        const style = getComputedStyle(transcript);
        const available = transcript.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
        return { width: innerWidth, answerWidth: answer.getBoundingClientRect().width, available,
          composerHeight: composer.offsetHeight, inputHeight: input.clientHeight, scrollHeight: input.scrollHeight,
          buttonless: !composer.querySelector('button, .actions')
        };
      })()`;
      for (const width of [1440, 860]) {
        await session!.command("Emulation.setDeviceMetricsOverride", { width, height: 850, deviceScaleFactor: 1, mobile: false });
        await session!.input("");
        const empty = object(await session!.evaluate(measureComposer));
        await session!.input("여러 줄 입력\n두 번째 줄\n세 번째 줄");
        const multi = object(await session!.evaluate(measureComposer));
        await session!.input(Array(40).fill("입력창 내부 스크롤 확인").join("\n"));
        const capped = object(await session!.evaluate(measureComposer));
        metrics.push({ themeLabel, width, empty, multi, capped });
        if (empty.width !== width || Math.abs(Number(empty.answerWidth) - Number(empty.available)) > 1 ||
            Number(empty.composerHeight) > 42 || empty.buttonless !== true || Number(multi.inputHeight) <= Number(empty.inputHeight) ||
            Number(capped.inputHeight) > 384 || Number(capped.scrollHeight) <= Number(capped.inputHeight)) {
          throw Error(themeLabel + " " + width + "px 답변과 입력창 치수 오류: " + JSON.stringify({ empty, multi, capped }));
        }
        checks.push(themeLabel + " " + width + "px 답변 가용 폭과 입력 높이 상한 확인");
      }
      await session!.command("Emulation.clearDeviceMetricsOverride");
      await session!.input("");

      await session!.evaluate("document.querySelector('[data-testid=\\\"user-request\\\"] .chat-role-question').scrollIntoView({block:'start'})");
      await session!.evaluate("new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))");
      await session!.screenshot("reading-question-" + reading.theme, ".session-surface:not([hidden]) main.work");
      await session!.evaluate("document.querySelector('.agent .chat-role-answer').scrollIntoView({block:'start'})");
      await session!.evaluate("new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))");
      await session!.screenshot("reading-answer-" + reading.theme, ".session-surface:not([hidden]) main.work");
      await session!.evaluate("document.querySelector('.chat-markdown h2').scrollIntoView({block:'start'})");
      await session!.evaluate("new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))");
      await session!.screenshot("reading-markdown-" + reading.theme, ".session-surface:not([hidden]) main.work");
    };
    const verifyStreamingColors = async (themeLabel: string) => {
      await session!.input("Markdown 읽기 색상 중단 확인");
      await session!.pressPrompt("Enter");
      await session!.wait(`(() => {
        const stream = document.querySelector('.agent.streaming');
        const restored = document.querySelector('.agent:not(.streaming)');
        if (stream?.querySelector('.chat-role-answer')?.textContent !== 'Codex 답변' ||
            !stream.querySelector('.chat-markdown p')?.textContent.includes('일반 본문') ||
            !restored) return false;
        const paint = node => {
          if (!node) return null;
          const style = getComputedStyle(node);
          let background = style.backgroundColor;
          for (let parent = node.parentElement; background === 'rgba(0, 0, 0, 0)' && parent; parent = parent.parentElement) {
            background = getComputedStyle(parent).backgroundColor;
          }
          return [style.color, background, style.textDecorationLine, style.textDecorationColor].join('|');
        };
        const heading = stream.querySelector('.chat-markdown h2');
        const link = stream.querySelector('.chat-markdown a');
        return heading?.textContent === '스트리밍 답변' &&
          link?.href === 'https://example.com/verification' &&
          ['p', 'h2', 'strong', 'a', 'th', 'a:has(strong)', 'a strong'].every(tag => {
            const selector = '.chat-markdown ' + tag;
            const live = paint(stream.querySelector(selector));
            return live !== null && live === paint(restored.querySelector(selector));
          });
      })()`, themeLabel + " 스트리밍 본문·제목·강조·링크·표 헤더가 저장 답변과 같은 스타일");
      await session!.pressPrompt("Escape");
      await session!.wait("!document.querySelector('.agent.streaming') && !document.querySelector('[data-testid=prompt-input][data-working=true]')", themeLabel + " 스트리밍 중단 정산");
    };
    const chooseTheme = async (theme: string, label: string) => {
      await openThemePicker();
      await session!.evaluate(`(() => {
        const button = [...document.querySelectorAll('dialog[open] .chat-model-options button')]
          .find(option => option.textContent === ${JSON.stringify(label)});
        if (!button) throw Error("테마 선택 버튼이 없습니다.");
        button.click();
      })()`);
      await session!.wait(`document.querySelector('.session-surface:not([hidden]) main.work').dataset.chatTheme === ${JSON.stringify(theme)}`, label + " 전환");
    };
    const readingViewport = (width: number, height: number) => session!.command("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: false });
    await readingViewport(1440, 900);
    await verifyReadingColors("www-workbench", "WWW 기본");
    await session.wait("document.querySelector('.session-surface>.agent-sidebar').getBoundingClientRect().width > 0", "1440px에서 Agent와 대화가 함께 표시");
    await readingViewport(1040, 680);
    await session.wait(`document.querySelector('.session-surface>.agent-sidebar').getBoundingClientRect().width === 0
      && document.querySelector('main.work .compose').getBoundingClientRect().bottom <= innerHeight
      && document.querySelector('.transcript').clientWidth > 700`, "1040px에서 접힌 Agent와 입력 접근");
    await session.screenshot("workbench-1040x680");
    await session.evaluate("document.querySelector('[data-testid=monitoring-nav]').focus()");
    await session.wait("document.activeElement?.dataset.testid==='monitoring-nav'", "1040px 모니터 버튼 초점");
    await session.command("Input.dispatchKeyEvent", { type: "keyDown", key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, text: "\r" });
    await session.command("Input.dispatchKeyEvent", { type: "keyUp", key: "Enter", code: "Enter", windowsVirtualKeyCode: 13 });
    await session.wait("document.querySelector('[data-testid=session-monitoring]:not([hidden])')", "1040px에서 키보드로 Agent 모니터 열기");
    await session.click('[data-testid=activity-panel] button[aria-label="상세 모니터 닫기"]');
    await session.wait("document.activeElement?.dataset.testid==='monitoring-nav' && document.querySelector('main.work:not([hidden])')", "Agent 닫기 뒤 열기 버튼 초점 복귀");
    await readingViewport(1440, 900);
    await chooseTheme("terminal-basic", "Terminal Basic");
    await verifyReadingColors("terminal-basic", "Terminal Basic");
    await verifyStreamingColors("Terminal Basic");
    await chooseTheme("www-mint", "WWW Mint");
    await verifyReadingColors("www-mint", "WWW Mint");
    await session.wait(`(() => {
      const sidebar = document.querySelector('[data-testid=resource-sidebar]:not([hidden])');
      const heading = sidebar?.querySelector('.na-header h2');
      return heading?.textContent === 'Agent' && !sidebar.querySelector('[data-testid=work-panel], [data-testid=agent-progress], .ao-request-title') &&
        (sidebar.querySelector('[data-testid=agent-plan]') || sidebar.innerText.includes('아직 받은 할 일이 없습니다.'));
    })()`, "오른쪽 Agent의 일반 화면에는 할 일을 표시하고 별도 요청·진행·하네스 영역을 숨김");
    await session.screenshot("compact-todo-and-composer");
    await session.click('[data-testid="monitoring-nav"]');
    const diagnostics = '[data-testid=activity-panel]:not([hidden]) [data-testid=agent-stage-diagnostics]';
    await session.wait(`document.querySelector('${diagnostics}')?.open === false`, "상세 모니터에서 접힌 단계 관측 진단");
    await session.click(diagnostics + " summary");
    await session.wait(`document.querySelector('${diagnostics}[open]')?.innerText.includes('다른 프로젝트의 단계 관측 미연결')`, "별도 작업 폴더에 저장된 대화의 관측 연결 상태 확인");
    await session.click('[data-testid=activity-panel] button[aria-label="상세 모니터 닫기"]');
    await session.wait("document.querySelector('main.work:not([hidden]) .compose')", "상세 모니터 닫고 채팅으로 복귀");
    await session.wait(
      "document.querySelector('.chat-markdown a')?.href==='https://example.com/verification'",
      "저장 답변의 외부 링크 주소 보존"
    );
    await session.click('.agent .chat-markdown a[href="https://example.com/verification"]');
    const opened = await fs.readFile(path.join(directory, "external-links-1.jsonl"), "utf8")
      .catch(async () => {
        for (let attempt = 0; attempt < 20; attempt += 1) {
          await pause(50);
          const recorded = await fs.readFile(path.join(directory, "external-links-1.jsonl"), "utf8").catch(() => "");
          if (recorded) return recorded;
        }
        throw Error("Electron 외부 링크 열기 호출을 관찰하지 못했습니다.");
      });
    if (opened.trim() !== JSON.stringify("https://example.com/verification")) throw Error("외부 링크 전달 주소 불일치");
    checks.push("답변 링크 클릭에서 Electron 외부 열기 어댑터까지 HTTPS 주소 확인");
    const history = JSON.parse(await fs.readFile(path.join(workspace, "fixture-history.json"), "utf8"));
    const savedAnswer = history["history-a"][0].items
      .find((item: Data) => item.id === "saved-answer")?.text;
    if (typeof savedAnswer !== "string" || !savedAnswer) throw Error("저장 답변 원문을 찾을 수 없습니다.");
    await session.click('.chat-message-actions button[aria-label="답변 복사"]');
    await session.wait(
      "navigator.clipboard.readText().then(text=>text===" + JSON.stringify(savedAnswer) + ")",
      "Markdown 답변 전체를 원문 그대로 클립보드에 복사"
    );
    checks.push("저장 답변의 외부 링크 주소와 전체 Markdown 복사 원문 확인");
    await session.click('.chat-code button');
    await session.wait("document.querySelector('.chat-code button')?.textContent.includes('복사됨')", "Markdown 코드 복사 상태 표시");
    await session.click('.chat-message-actions button:last-child');
    await session.wait("document.querySelector('[data-testid=\"prompt-input\"]').value.includes('> ## 저장된 답변')", "Markdown 답변 인용이 초안에 추가");
    await session.input("");
    await verifyStreamingColors("WWW Mint");
    await session.input("스트리밍 이력 절단 중단 확인");
    await session.pressPrompt("Enter");
    await session.wait("document.querySelector('.agent.streaming .chat-role-answer')?.textContent==='Codex 답변' && document.querySelector('.agent.streaming .chat-markdown')?.textContent.includes('이력 절단 뒤에도 들어온 응답')", "스트리밍 답변에도 Codex 화자 표시");
    await session.pressPrompt("Escape");
    await session.wait("!document.querySelector('.agent.streaming')", "스트리밍 중단 뒤 화자 표시 상태 정산");
    await session.terminate();
    session = null;
    const summary = { result: "passed", scope: "reading-colors-only", evidence: directory, checks, metrics };
    await fs.writeFile(path.join(directory, "summary.json"), JSON.stringify(summary, null, 2));
    console.log(JSON.stringify(summary));
    return;
  }
  if (process.argv.includes("--goal-only")) {
    const active = '[role=tabpanel]:not([hidden])';
    const submitGoal = async (command: string, expected: string, label: string) => {
      await session!.evaluate(`(()=>{const input=document.querySelector(${JSON.stringify(active + " textarea")});Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set.call(input,${JSON.stringify(command)});input.dispatchEvent(new Event('input',{bubbles:true}));})()`);
      await session!.pressPrompt("Enter", active);
      await session!.wait(`document.querySelector(${JSON.stringify(active + ' .chat-compose-note')})?.textContent.includes(${JSON.stringify(expected)})`, label);
    };
    await session.input("/go");
    await session.wait("document.querySelector('[data-testid=slash-command-option]')?.textContent==='/goal'", "슬래시 추천에서 목표 명령 발견");
    await session.click('[data-testid=slash-command-option]');
    await session.wait("document.querySelector('.chat-compose-note')?.textContent.includes('설정된 대화 목표가 없습니다')", "빈 새 대화의 목표 조회");
    const objective = "회귀 검사 통과를 확인한다";
    await submitGoal("/goal " + objective, "활성 · " + objective, "빈 새 대화에서 스레드와 목표 설정");
    await submitGoal("/goal pause", "일시정지 · " + objective, "현재 대화 목표 일시정지");
    await submitGoal("/goal resume", "활성 · " + objective, "현재 대화 목표 재개");
    await session.click(active + ' [data-thread-id="history-a"]');
    await session.wait("document.querySelector('[data-thread-id=history-a]')?.getAttribute('aria-current')==='true'", "다른 저장 대화 선택");
    await submitGoal("/goal", "설정된 대화 목표가 없습니다", "다른 대화에 목표가 전파되지 않음");
    await session.click(active + ' [data-thread-id="thread-new"]');
    await session.wait("document.querySelector('[data-thread-id=thread-new]')?.getAttribute('aria-current')==='true'", "기존 목표가 있는 저장 대화 다시 열기");
    await submitGoal("/goal", "활성 · " + objective, "같은 스레드의 호스트 목표 복원");
    await session.input("목표를 바꾸지 않는 일반 요청");
    await session.pressPrompt("Enter", active);
    await session.wait(
      "document.querySelector('.transcript')?.textContent.includes('목표를 바꾸지 않는 일반 요청') && document.querySelector('[data-testid=working-status]')?.textContent.includes('응답 종료')",
      "목표가 활성인 대화의 일반 턴 종료"
    );
    await submitGoal("/goal", "활성 · " + objective, "일반 턴 완료 후에도 활성 목표 유지");
    const goalStore = path.join(workspace, "fixture-goals.json");
    await fs.writeFile(goalStore, JSON.stringify({
      "thread-new": { threadId: "thread-new", objective, status: "complete" },
    }));
    await submitGoal("/goal", "호스트 완료 보고 (조건 미확인) · " + objective, "호스트 상태를 앱의 완료 조건 확인과 구분");

    await session.click(".session-tab-create");
    await session.wait("document.querySelectorAll('[role=tab]').length===2 && Array.from(document.querySelectorAll('[role=tablist] [role=tab]')).at(-1)?.getAttribute('aria-selected')==='true'", "별도 대화 탭 준비");
    await submitGoal("/goal", "설정된 대화 목표가 없습니다", "새 탭에는 원래 탭의 목표가 없음");
    await session.click('[role=tablist] [role=tab][aria-selected=false]');
    await submitGoal("/goal clear", "대화 목표를 해제했습니다", "원래 스레드의 목표 해제");
    await submitGoal("/goal", "설정된 대화 목표가 없습니다", "해제 후 목표 없음");
    await submitGoal("/goal pause", "설정된 목표가 없습니다", "목표 없는 스레드의 일시정지 실패 표시");
    const unsupported = path.join(workspace, "fixture-goals-unsupported");
    await fs.writeFile(unsupported, "unsupported");
    try {
      await submitGoal("/goal", "현재 Native 호스트가 대화 목표를 지원하지 않습니다", "호스트 미지원 표시");
    } finally { await fs.rm(unsupported); }
    const calls = (await fs.readFile(path.join(workspace, "fixture-calls.jsonl"), "utf8")).trim().split("\n").map(line => object(JSON.parse(line)));
    const mutations = calls.filter(call => call.method === "thread/goal/set" || call.method === "thread/goal/clear").map(call => object(call.params));
    const ordinaryTurns = calls.filter(call => call.method === "turn/start");
    if (ordinaryTurns.length !== 1 || !JSON.stringify(ordinaryTurns[0]?.params).includes("목표를 바꾸지 않는 일반 요청") ||
      calls.some(call => call.method === "turn/steer") || mutations.length !== 5 ||
      mutations.some(params => params.origin !== "user" || params.threadId !== "thread-new")) throw Error("목표가 해당 스레드의 직접 지시로만 전달되지 않았습니다.");
    checks.push("일반 요청만 턴 1회 전송, 추가 지시 없이 현재 스레드의 명시적 목표 변경만 전송");
    await session.terminate();
    session = null;
    const summary = { result: "passed", scope: "goal-only", evidence: directory, checks };
    await fs.writeFile(path.join(directory, "summary.json"), JSON.stringify(summary, null, 2));
    console.log(JSON.stringify(summary));
    return;
  }
  if (process.argv.includes("--slash-only")) {
    await fs.writeFile(path.join(workspace, "fixture-effort-models"), "effort");
    const input = '[data-testid="prompt-input"]';
    const key = async (name: string, code: number) => {
      await session!.command("Input.dispatchKeyEvent", { type: "keyDown", key: name, code: name, windowsVirtualKeyCode: code, nativeVirtualKeyCode: code });
      await session!.command("Input.dispatchKeyEvent", { type: "keyUp", key: name, code: name, windowsVirtualKeyCode: code, nativeVirtualKeyCode: code });
    };
    const focusInput = async () => { await session!.evaluate("document.querySelector(" + JSON.stringify(input) + ").focus()"); };
    const readCalls = async () => (await fs.readFile(path.join(workspace, "fixture-calls.jsonl"), "utf8").catch(() => ""))
      .split("\n").filter(Boolean).map(line => object(JSON.parse(line)));
    const readTurns = async () => (await readCalls()).filter(call => call.method === "turn/start");
    const turnStarts = async () => (await readTurns()).length;
    await session.input("/");
    await session.wait("Array.from(document.querySelectorAll('[data-testid=slash-command-option]'), option => option.textContent).join(',')==='/model,/compact,/btw,/goal,/theme'", "빈 입력의 슬래시 명령 다섯 개 표시");
    await session.screenshot("slash-command-menu", '[data-testid="slash-command-list"]');
    await session.input("/mo");
    await session.wait("document.querySelectorAll('[data-testid=slash-command-option]').length===1 && document.querySelector('[data-testid=slash-command-option]').textContent==='/model'", "접두어에 따른 슬래시 명령 필터링");
    await focusInput();
    await key("Escape", 27);
    await session.wait("!document.querySelector('[data-testid=slash-command-list]') && document.querySelector(" + JSON.stringify(input) + ").value==='/mo'", "Escape로 메뉴만 닫고 초안 유지");
    await session.input("/");
    await focusInput();
    await key("ArrowUp", 38);
    await session.wait("document.querySelectorAll('[data-testid=slash-command-option]')[4]?.getAttribute('aria-selected')==='true'", "방향키로 앞 명령 선택");
    const before = await turnStarts();
    await key("Enter", 13);
    await session.wait("document.querySelector('dialog[open] h2')?.textContent==='채팅 테마 선택'", "Enter 선택은 기존 테마 명령 실행");
    if (await turnStarts() !== before) throw Error("슬래시 메뉴의 Enter 선택이 일반 turn/start를 발행했습니다.");
    await session.click("dialog[open] button:last-child");
    await session.wait("!document.querySelector('dialog[open]') && document.activeElement===document.querySelector(" + JSON.stringify(input) + ")", "테마 명령 취소 뒤 입력창 초점 복귀");
    await session.input("/the");
    await session.wait("document.querySelectorAll('[data-testid=slash-command-option]').length===1 && document.querySelector('[data-testid=slash-command-option]').textContent==='/theme'", "마우스 선택 전 theme 후보 확인");
    await session.click('[data-testid="slash-command-option"]');
    await session.wait("document.querySelector('dialog[open] h2')?.textContent==='채팅 테마 선택'", "마우스 선택은 기존 테마 명령 실행");
    if (await turnStarts() !== before) throw Error("슬래시 메뉴의 마우스 선택이 일반 turn/start를 발행했습니다.");
    await session.click("dialog[open] button:last-child");
    await session.wait("!document.querySelector('dialog[open]') && document.activeElement===document.querySelector(" + JSON.stringify(input) + ")", "마우스 테마 명령 취소 뒤 입력창 초점 복귀");
    const submit = async (value: string) => {
      await session!.input(value);
      await session!.pressPrompt("Enter");
    };
    await submit("/compact");
    await session.wait("document.querySelector('.chat-compose-note').textContent.includes('압축할 이력')", "빈 대화 압축 방지");
    await submit("/model");
    await session.wait("document.querySelector('dialog[open] button[aria-pressed=true]')?.textContent==='기본 모델'", "현재 모델 선택기에 표시");
    await session.wait("document.querySelector('[data-testid=model-effort]')?.value==='medium'", "기본 모델의 추론 노력 기본값 표시");
    await session.click('dialog[open] .chat-model-options button:nth-child(2)');
    await session.wait("document.querySelector('[data-testid=model-effort]')?.value==='low'", "모델을 바꾸면 해당 모델의 추론 노력 기본값 표시");
    await session.evaluate("(()=>{const effort=document.querySelector('[data-testid=model-effort]');effort.value='high';effort.dispatchEvent(new Event('change',{bubbles:true}));})()");
    await session.click('[data-testid="model-settings-apply"]');
    await submit("/model");
    await session.wait("document.querySelector('dialog[open] button[aria-pressed=true]')?.textContent==='다른 모델' && document.querySelector('[data-testid=model-effort]')?.value==='high'", "적용한 모델과 추론 노력 유지");
    await session.click('dialog[open] .chat-model-options button:first-child');
    await session.wait("document.querySelector('[data-testid=model-effort]')?.value==='medium'", "선택 초안은 대상 모델의 값으로 전환");
    await session.click('dialog[open] > button:last-child');
    await session.wait("document.activeElement===document.querySelector('[data-testid=\"prompt-input\"]')", "모델 선택 취소 시 입력창으로 초점 복귀");
    const hideOtherModel = path.join(workspace, "fixture-hide-other-model");
    await fs.writeFile(hideOtherModel, "hide");
    try {
      await submit("/model");
      await session.wait("document.querySelector('[data-testid=\"unavailable-current-option\"]')?.textContent.includes('fixture-other') && document.querySelector('dialog[open] .chat-model-options').textContent.includes('기본 모델') && !document.querySelector('dialog[open] button[aria-pressed=true]')", "목록에서 빠진 현재 모델과 선택 가능한 모델을 함께 표시");
      await session.click('dialog[open] > button:last-child');
    } finally {
      await fs.rm(hideOtherModel);
    }
    const limitedEffort = path.join(workspace, "fixture-low-effort-only");
    await fs.writeFile(limitedEffort, "limit");
    try {
      await submit("/model");
      await session.wait("document.querySelector('[data-testid=model-effort-stale]')?.textContent.includes('high') && document.querySelector('[data-testid=model-effort]')?.value==='low'", "사라진 적용값과 대체 기본값을 구분해 표시");
      await session.click('dialog[open] > button:last-child');
      const starts = await turnStarts();

      const blockedText = "지원 목록 변경 뒤 초안";
      await submit(blockedText);
      await session.wait("document.body.innerText.includes('호스트가 더 이상 지원하지 않습니다') && document.querySelector('[data-testid=prompt-input]').value===" + JSON.stringify(blockedText), "사라진 추론 노력으로 전송하지 않고 초안을 복원");
      if (await turnStarts() !== starts) throw Error("지원 목록에서 사라진 추론 노력이 전송되었습니다.");
    } finally {
      await fs.rm(limitedEffort);
    }
    await submit("/model이 아닌 일반 요청");
    await session.wait("document.querySelector('[data-testid=\"working-status\"]').textContent.includes('응답 종료')", "문장에 포함된 슬래시 일반 전송");
    const rejectCompaction = path.join(workspace, "fixture-compact-reject");
    await fs.writeFile(rejectCompaction, "reject");
    try {
      await submit("/compact");
      await session.wait("document.querySelector('.chat-compose-note').textContent.includes('합성 압축 요청 거절') && !document.querySelector('.chat-compose-note').textContent.includes('대화 압축 중')", "Native 접수 거절 알림과 압축 잠금 해제");
    } finally {
      await fs.rm(rejectCompaction);
    }
    await submit("/compact");
    await session.wait("document.querySelector('.chat-compose-note').textContent.includes('대화 압축 중')", "Native 압축 진행 표시");
    await session.wait("document.querySelector('.chat-compose-note').textContent.includes('대화 압축 완료')", "Native 압축 완료 표시");
    await submit("/model");
    await session.wait("document.querySelector('[data-testid=model-effort]')?.value==='high'", "취소와 모델 목록 갱신 뒤 적용한 추론 노력 보존");
    await session.click('dialog[open] .chat-model-options button:first-child');
    await session.click('[data-testid="model-settings-apply"]');
    await submit("성능 스트리밍 중단 확인");
    await session.wait("document.querySelector('[data-testid=prompt-input][data-working=true]')", "실행 중 입력 상태");
    await session.input("/");
    await session.wait("document.querySelectorAll('[data-testid=slash-command-option]').length===1 && document.querySelector('[data-testid=slash-command-option]').textContent==='/btw'", "실행 중에는 사이드 질문만 명령 목록에 표시");
    await session.pressPrompt("Escape");
    await session.wait("!document.querySelector('[data-testid=slash-command-list]')", "첫 Escape로 명령 목록을 닫음");
    await session.pressPrompt("Escape");
    await session.wait("!document.querySelector('[data-testid=prompt-input][data-working=true]')", "중단 뒤 슬래시 명령 입력 게이트 해제");
    const calls = await readCalls();
    const turns = calls.filter(call => call.method === "turn/start");
    const compactions = calls.filter(call => call.method === "thread/compact/start");
    const [first, second] = turns.map(({ params }) => object(params));
    if (turns.length !== 2 || compactions.length !== 2 || first?.model !== "fixture-other" || first.effort !== "high" ||
      second?.model !== "fixture" || second.effort !== "medium" || compactions.some(call => object(call.params).threadId !== object(turns[1]?.params).threadId) || calls.some(call => call.method === "turn/steer")) {
      throw Error("슬래시 명령의 stdio 전달 범위가 일치하지 않습니다.");
    }
    await submit("/model");
    await session.wait("document.querySelector('[data-testid=model-effort]')?.value==='medium'", "기존 탭의 모델 설정 다시 열기");
    await session.click('dialog[open] .chat-model-options button:nth-child(2)');
    await session.click('[data-testid="model-settings-apply"]');
    await session.click(".session-tab-create");
    await session.wait("document.querySelectorAll('[role=tab]').length===2 && !!document.querySelector('[role=tabpanel]:not([hidden]) [data-testid=prompt-input]')", "새 탭의 채팅 입력 준비");
    const sendInActive = async (value = "/model") => {
      const panel = "[role=tabpanel]:not([hidden])";
      await session!.evaluate(`(()=>{const input=document.querySelector(${JSON.stringify(panel + " textarea")});Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set.call(input,${JSON.stringify(value)});input.dispatchEvent(new Event('input',{bubbles:true}));})()`);
      await session!.wait(`document.querySelector(${JSON.stringify(panel + " textarea")})?.dataset.canSubmit === 'true'`, "활성 탭의 초안 전송 준비");
      await session!.pressPrompt("Enter", panel);
    };
    await sendInActive();
    await session.wait("document.querySelector('[data-testid=model-effort]')?.value==='medium'", "새 대화 탭에는 이전 모델의 추론 노력 미적용");
    await session.click('dialog[open] > button:last-child');
    const unavailableModels = path.join(workspace, "fixture-model-list-reject");
    await fs.writeFile(unavailableModels, "reject");
    try {
      await sendInActive();
      await session.wait("!document.querySelector('dialog[open]') && document.querySelector('[role=tabpanel]:not([hidden]) .chat-compose-note')?.textContent.includes('합성 모델 목록 조회 실패')", "모델 목록 실패를 현재 탭에 안내");
    } finally {
      await fs.rm(unavailableModels);
    }
    await session.click('[role=tabpanel]:not([hidden]) [data-thread-id="history-b"]');
    await session.wait("document.querySelector('[role=tabpanel]:not([hidden]) [data-thread-id=history-b]')?.getAttribute('aria-current')==='true'", "새 탭에서 다른 저장 대화 선택");
    await sendInActive("새 탭에서 수동 모델 설정 없이 전송");
    await session.wait("document.querySelector('[role=tabpanel]:not([hidden]) [data-testid=working-status]')?.textContent.includes('응답 종료')", "새 탭의 일반 요청 완료");
    const autoTurn = object((await readTurns()).at(-1)?.params);
    if (autoTurn.threadId !== "history-b" || "model" in autoTurn || "effort" in autoTurn) throw Error("명시적으로 적용한 설정이 없는 탭의 모델 기본값을 덮어썼습니다.");
    await session.click('[role=tablist] [role=tab][aria-selected=false]');
    await sendInActive();
    await session.wait("document.querySelector('[data-testid=model-effort]')?.value==='low'", "첫 탭으로 돌아오면 선택한 모델의 추론 노력 유지");
    await session.click('dialog[open] > button:last-child');
    const startsBeforeReject = await turnStarts();

    const rejectedDraft = "effort 선택 뒤 전송 실패 확인";
    await submit(rejectedDraft);
    await session.wait("document.body.innerText.includes('합성 전송 실패') && document.querySelector('[data-testid=prompt-input]').value===" + JSON.stringify(rejectedDraft), "호스트의 전송 거절 뒤 초안 복원");
    if (await turnStarts() !== startsBeforeReject + 1) throw Error("거절된 추론 노력 요청의 전송 횟수가 다릅니다.");
    const legacyModel = path.join(workspace, "fixture-legacy-model");
    await fs.writeFile(legacyModel, "legacy");
    try {
      await submit("/model");
      await session.wait("!!document.querySelector('[data-testid=model-settings-apply]')", "이전 호스트의 모델 선택 준비");
      await session.click('dialog[open] .chat-model-options button:first-child');
      await session.wait("!!document.querySelector('[data-testid=model-effort-unavailable]') && !document.querySelector('[data-testid=model-effort]')", "추론 노력 목록이 없는 모델의 사용 범위 표시");
      await session.click('[data-testid="model-settings-apply"]');
      await submit("이전 호스트의 일반 전송");
      await session.wait("document.querySelector('[data-testid=working-status]').textContent.includes('응답 종료')", "추론 노력 없이 일반 전송 유지");
      const last = object((await readTurns()).at(-1)?.params);
      if (last.model !== "fixture" || "effort" in last) throw Error("미지원 호스트에 추론 노력이 전달되었습니다.");
    } finally {
      await fs.rm(legacyModel);
    }
    await session.terminate();
    session = null;
    const summary = { result: "passed", scope: "slash-only", evidence: directory, checks: [...checks, "슬래시 메뉴의 키보드·마우스 선택은 기존 명령을 실행하고 turn/start를 발행하지 않음", "실제 stdio 요청에서 선택한 추론 노력과 모델 변경 후 기본값을 각각 확인"] };
    await fs.writeFile(path.join(directory, "summary.json"), JSON.stringify(summary, null, 2));
    console.log(JSON.stringify(summary));
    return;
  }
  if (process.argv.includes('--performance-only')) {
    const measure = async (label: string) => {
      const value = await session!.evaluate(`(async()=>{
        const node=document.querySelector('[data-testid="prompt-input"]');
        const probe=await window.www.probeReady();
        if (!probe.windowVisible || document.visibilityState!=="visible") throw Error("표시된 Electron 창에서만 입력 성능을 측정합니다.");
        const setter=Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set;
        const durations=[], tasks=[];let mutations=0;
        const observer=new PerformanceObserver(list=>tasks.push(...list.getEntries().map(e=>e.duration)));
        observer.observe({type:'longtask',buffered:false});
        const changes=new MutationObserver(records=>{mutations+=records.length});
        document.querySelectorAll('.command-card').forEach(card=>changes.observe(card,{childList:true,subtree:true,characterData:true}));
        node.focus();
        for(let i=0;i<40;i++){
          const before=performance.now();setter.call(node,'입력 계측 '+i+' 가운데 편집');node.dispatchEvent(new Event('input',{bubbles:true}));
          await new Promise(resolve=>requestAnimationFrame(resolve));
          if (document.hidden || document.activeElement!==node) throw Error("표본 수집 중 창 가시성 또는 입력 포커스 변경");
          durations.push(performance.now()-before);
          if(node.value!=='입력 계측 '+i+' 가운데 편집')throw Error('입력 원문 누락');
        }
        changes.disconnect();observer.disconnect();durations.sort((a,b)=>a-b);
        return {windowVisible:probe.windowVisible,visibility:document.visibilityState,samples:durations.length,p50:durations[19],p95:durations[37],max:durations.at(-1),longTasks:tasks,commandDomMutations:mutations,commands:document.querySelectorAll('.command-card').length,viewport:{width:innerWidth,height:innerHeight},userAgent:navigator.userAgent};
      })()`);
      metrics.push({label,...object(value)});
    };
    await measure('short');

    await session.evaluate(`(() => {
      const original = Range.prototype.getBoundingClientRect;
      let outside = 0;
      Range.prototype.getBoundingClientRect = function () {
        const viewport = this.startContainer.parentElement?.closest('.command-preview-window');
        if (viewport) {
          const { top, bottom } = viewport.getBoundingClientRect();
          if (top > innerHeight + 200 || bottom < -200) outside++;
        }
        return original.call(this);
      };
      window.finishPreviewProbe = () => {
        Range.prototype.getBoundingClientRect = original;
        delete window.finishPreviewProbe;
        return outside;
      };
    })()`);
    const restore = { startedAt: performance.now(), deadlineMs: 12_000 };

    await session.click('[data-thread-id="history-a"]');

    const remainingMs = restore.deadlineMs - (performance.now() - restore.startedAt);

    await session.wait("document.querySelectorAll('.command-card').length>=65", '성능 최대 보관 출력·완료 카드 60개 복원', remainingMs);

    const durationMs = performance.now() - restore.startedAt;

    if (durationMs > restore.deadlineMs) throw Error(`긴 기록 복원 제한 시간 초과: ${durationMs}ms`);
    const offscreenRanges = await session.evaluate("window.finishPreviewProbe()");
    if (offscreenRanges !== 0) throw Error(`복원 중 화면 밖의 명령 미리보기 문자 경계를 ${offscreenRanges}회 측정했습니다.`);
    const inaccessible = await session.evaluate(`Array.from(document.querySelectorAll('.command-preview-window')).some(viewport => {
      const pre = viewport.querySelector('pre');
      return pre?.textContent && pre.getAttribute('aria-hidden') === 'true' && !viewport.querySelector('.sr-only')?.textContent;
    })`);
    if (inaccessible) throw Error("스크린리더가 읽을 수 없는 명령 미리보기가 있습니다.");
    metrics.push({label:'restore-long',durationMs,deadlineMs:restore.deadlineMs,offscreenRanges});
    if (await session.evaluate("document.querySelectorAll('.panel[hidden] .pbody .entry').length") !== 0) {
      throw Error("숨긴 상세 모니터가 저장 이력의 이벤트 행을 렌더링했습니다.");
    }
    await measure('long-idle');
    const scrollStart=await session.evaluate(`(() => {
      const node=document.querySelector('.transcript');node.scrollTop=0;
      const r=node.getBoundingClientRect();const intervals=[];let last=performance.now();
      window.__wwwBenchScroll={intervals,active:true,start:node.scrollTop};
      const step=now=>{if(!window.__wwwBenchScroll.active)return;intervals.push(now-last);last=now;requestAnimationFrame(step);};
      requestAnimationFrame(step);
      return {x:Math.floor(r.right-3),y:Math.floor(r.top+3)};
    })()`);
    for(let n=0;n<12;n++){
      await session.command('Input.dispatchMouseEvent',{type:'mouseWheel',x:object(scrollStart).x,y:object(scrollStart).y,deltaX:0,deltaY:120});
      await pause(20);
    }
    const scroll=await session.evaluate(`(() => {
      const state=window.__wwwBenchScroll;state.active=false;
      const node=document.querySelector('.transcript');const intervals=state.intervals.slice(1).sort((a,b)=>a-b);
      return {samples:intervals.length,scrolled:node.scrollTop-state.start,p95:intervals[Math.ceil(intervals.length*.95)-1],max:intervals.at(-1)};
    })()`);
    metrics.push({label:'scroll-long-idle',...object(scroll)});
    if(Number(object(scroll).scrolled)<=0||Number(object(scroll).samples)<10)throw Error('휠 스크롤 프레임이 확인되지 않았습니다: '+JSON.stringify(scroll));
    await session.input('성능 스트리밍 중단 확인');
    await session.pressPrompt("Enter");
    await session.wait("document.querySelector('[data-testid=prompt-input][data-working=true]')", '성능 실행 중 상태');
    await measure('long-running');
    const serialization = await session.evaluate(`(async()=>{
      const original=JSON.stringify;
      let calls=0, units=0;
      JSON.stringify=function(value,...rest){
        if(value?.kind==="command" && typeof value.output==="string"){calls++;units+=value.output.length;}
        return original.call(JSON,value,...rest);
      };
      const transcript=document.querySelector('.transcript');
      let mutations=0;
      const observer=new MutationObserver(changes=>{mutations+=changes.length;});
      observer.observe(transcript,{childList:true,characterData:true,subtree:true});
      try{await new Promise(done=>setTimeout(done,350));}
      finally {JSON.stringify=original;observer.disconnect();}
      return {calls,units,mutations};
    })()`);
    metrics.push({label:"stream-command-serialization",...object(serialization)});
    await session.screenshot('performance');
    await session.click('[data-testid="monitoring-nav"]');
    await session.click('[data-testid=activity-panel]:not([hidden]) .na-nav button:last-child');
    await session.wait(
      "Array.from(document.querySelectorAll('.panel:not([hidden]) .pbody .entry')).some(row=>row.textContent.includes('item/commandExecution/outputDelta'))",
      "상세에서 최신 명령 출력 이벤트 표시"
    );
    await session.click('.panel button[aria-label="상세 모니터 닫기"]');
    await session.wait(
      "document.querySelector('.panel').hidden && !document.querySelector('.panel .pbody .entry')",
      "상세를 닫으면 이벤트 행을 제거"
    );
    await session.terminate();
    session = null;
    await fs.writeFile(path.join(directory,'performance.json'),JSON.stringify({metrics,checks,build:JSON.parse(await fs.readFile(path.join(root,'dist/build-info.json'),'utf8')),limitations:['합성 input→다음 frame 근사이며 OS 키보드/IME·React commit 측정과 다름','현재 fixture 실행 상태의 출력 빈도에 한정','최대 사건 2000개 경계는 별도 projection 집중검사']},null,2));
    console.log(JSON.stringify({evidence:directory,metrics}));return;
  }
  if (process.argv.includes("--steer-tabs-only")) {
    const active = ".session-surface:not([hidden])";
    const draft = '[data-testid="prompt-input"]';
    const requests = '[data-testid="user-request"]';
    await session.input("탭 격리 중단 확인");
    await session.pressPrompt("Enter");
    await session.wait("(document.querySelector('[data-testid=prompt-input]').dataset.steer === 'true')", "첫 탭에서 활성 턴 확인");
    const prefix = "첫 추가 지시 ";
    await session.input(prefix + "가");
    await session.evaluate("(" + dispatchImeGesture.toString() + ")(\"반복\"," + JSON.stringify(prefix) + ")");
    await session.wait("Array.from(document.querySelectorAll('[data-testid=user-request]')).some(row=>row.textContent.includes('첫 추가 지시') && row.textContent.includes('접수됨'))", "첫 추가 지시 접수");
    await session.input("대기 추가 지시");
    await session.pressPrompt("Enter");
    await session.wait("(document.querySelector('[data-testid=prompt-input]').dataset.canSubmit !== 'true')", "두 번째 추가 지시 접수 대기");
    await session.click(".session-tab-create");
    await session.wait("document.querySelectorAll('.session-surface').length===2 && !document.querySelectorAll('.session-surface')[1].hidden", "두 번째 탭으로 전환");
    const otherInput = JSON.stringify(active + " " + draft);
    await session.evaluate(`(() => { const node=document.querySelector(${otherInput});Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set.call(node,'둘째 탭 초안');node.dispatchEvent(new Event('input',{bubbles:true})); })()`);
    await fs.writeFile(path.join(workspace,"fixture-steer-release"),"release");
    await session.wait("Array.from(document.querySelectorAll('.session-surface[hidden] [data-testid=user-request]')).some(row=>row.textContent.includes('대기 추가 지시') && row.textContent.includes('접수됨'))", "배경 첫 탭에서 두 번째 지시 접수");
    const visibleRows = JSON.stringify(active + " " + requests);
    await session.wait(`document.querySelector(${otherInput}).value==='둘째 탭 초안' && document.querySelectorAll(${visibleRows}).length===0`, "현재 탭에 첫 탭 지시 유입 없이 초안 보존");
    await session.click("button[role=tab]");
    await session.wait("Array.from(document.querySelectorAll('.session-surface:not([hidden]) [data-testid=user-request]')).filter(row=>row.textContent.includes('접수됨')).length===2", "첫 탭 복귀 후 두 지시 각각 한 번 접수");
    const calls = (await fs.readFile(path.join(workspace,"fixture-calls.jsonl"),"utf8")).trim().split("\n").map(line=>object(JSON.parse(line)));
    const starts = calls.filter(call=>call.method==="turn/start");
    const steers = calls.filter(call=>call.method==="turn/steer").map(call=>object(call.params));
    const turns = steers.map(steer=>steer.expectedTurnId);
    const ids = steers.map(steer=>steer.clientUserMessageId);
    const texts = steers.map(steer=>Array.isArray(steer.input) && object(steer.input[0]).text);
    if (starts.length!==1 || steers.length!==2 || calls.some(call=>call.method==="turn/interrupt") ||
        !turns[0] || new Set(turns).size!==1 || ids.some(id=>!id) || new Set(ids).size!==2 ||
        steers.some(steer=>steer.threadId!==object(starts[0]?.params).threadId) ||
        JSON.stringify(texts)!==JSON.stringify(["첫 추가 지시 각","대기 추가 지시"])) throw Error("탭 사이의 Native 호출 또는 지시 원문 불일치");
    await session.terminate();session=null;
    await fs.writeFile(path.join(directory,"steer-tabs.json"),JSON.stringify({checks,starts:starts.length,steers},null,2));
    console.log(directory);return;
  }
  if (process.argv.includes("--side-question-only")) {
    const active = '[role=tabpanel]:not([hidden])';
    const side = active + ' [data-testid="side-question"]';
    const approval = active + " .approval.open";
    await session.click('[data-thread-id="history-a"]');
    await session.wait("document.querySelector('[data-thread-id=history-a]')?.getAttribute('aria-current')==='true' && document.querySelector('.transcript')?.textContent.includes('이어갈 작업')", "현재 저장 대화의 공개 맥락 준비");
    await session.input("/bt");
    await session.wait("document.querySelector('[data-testid=slash-command-option]')?.textContent==='/btw'", "슬래시 목록에서 사이드 질문 발견");
    await session.click('[data-testid="slash-command-option"]');
    await session.wait("document.querySelector('.chat-compose-note')?.textContent.includes('짧은 질문을 입력')", "인자 없는 사이드 명령 사용법 안내");
    await session.input("경계 사이드 질문 승인 대기");
    await session.pressPrompt("Enter");
    await session.wait(`document.querySelector(${JSON.stringify(approval)})?.textContent.includes('printf side-question-approval')`, "기본 턴의 승인 요청을 열린 상태로 유지");
    await session.input("/btw 저장된 대화의 다음 작업은?");
    await session.pressPrompt("Enter", active);
    await session.wait(`document.querySelector(${JSON.stringify(side)})?.textContent.includes('저장 대화 맥락에서 읽은 별도 답변') && !!document.querySelector(${JSON.stringify(approval)}) && !document.querySelector(${JSON.stringify(active + ' .transcript')})?.textContent.includes('저장 대화 맥락에서 읽은 별도 답변')`, "실행 중 별도 답변 완료, 원래 승인과 이력 유지");
    await session.click(".session-tab-create");
    await session.wait(`document.querySelectorAll('[role=tab]').length===2 && Array.from(document.querySelectorAll('[role=tablist] [role=tab]')).at(-1)?.getAttribute('aria-selected')==='true' && !document.querySelector(${JSON.stringify(side)})`, "새 탭에서 원래 사이드 질문과 답변이 보이지 않음");
    await session.click('[role=tablist] [role=tab][aria-selected=false]');
    await session.wait(`!!document.querySelector(${JSON.stringify(side)}) && !!document.querySelector(${JSON.stringify(approval)})`, "원래 탭의 질문·답변과 승인이 유지됨");
    await session.click(approval + ' [data-decision="accept"]');
    await session.wait(`!document.querySelector(${JSON.stringify(approval)}) && document.querySelector(${JSON.stringify(active + ' .transcript')})?.textContent.includes('후속 요청 완료')`, "사이드 답변 후 기본 턴을 계속 완료");
    await session.evaluate(`(()=>{const input=document.querySelector(${JSON.stringify(active + " textarea")});Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set.call(input,'/btw 사이드 실패 확인');input.dispatchEvent(new Event('input',{bubbles:true}));})()`);
    await session.pressPrompt("Enter", active);
    await session.wait(`document.querySelector(${JSON.stringify(side)})?.textContent.includes('사이드 질문 실행에 실패')`, "사이드 프로세스 오류를 해당 탭에 표시");
    const calls = (await fs.readFile(path.join(workspace, "fixture-calls.jsonl"), "utf8")).trim().split("\n").map(line => object(JSON.parse(line)));
    const turns = calls.filter(call => call.method === "turn/start");
    if (turns.length !== 1 || !JSON.stringify(turns[0]).includes("경계 사이드 질문 승인 대기") || calls.some(call => call.method === "turn/steer" || call.method === "thread/fork")) throw Error("사이드 질문이 기본 Native 턴으로 전달되었습니다.");
    checks.push("기본 Native 연결에는 초기 턴 1회, 사이드 질문과 추가 지시 0회");
    await session.terminate();
    session = null;
    const summary = { result: "passed", scope: "side-question-only", evidence: directory, checks };
    await fs.writeFile(path.join(directory, "summary.json"), JSON.stringify(summary, null, 2));
    console.log(JSON.stringify(summary));
    return;
  }
  if (process.argv.includes('--steer-only')) {
    await session.input('스트리밍 이력 절단 중단 확인');await session.pressPrompt("Enter");
    await session.wait(`(async()=>{const events=await window.www.workspace().then(scope=>window.www.events(scope));
      return events.length===2000 && !events.some(event=>['transport/connected','turn/started','turn/startAccepted'].includes(event.method))
        && document.querySelector('.transcript').textContent.includes('이력 절단 뒤에도 들어온 응답');})()`, '연결과 턴 시작이 이력에서 밀려난 뒤에도 스트리밍 표시');
    await session.wait("document.querySelector('[data-testid=\"working-status\"]').textContent.includes('Working') && (document.querySelector('[data-testid=prompt-input]').dataset.steer === 'true')", '같은 입력창의 Steer와 고정 Working');
    await session.wait("document.querySelector('.agentmark')?.nextElementSibling?.textContent==='실행 중' && document.querySelector('footer.status').textContent.includes('연결 connected') && document.querySelector('footer.status').textContent.includes('실행 중')", '이력이 잘려도 사이드바와 하단에 현재 실행 상태 표시');
    await session.click('[data-testid="monitoring-nav"]');
    await session.click('.panel button.ptab:nth-of-type(3)');
    await session.wait("document.querySelector('.panel .headline .h')?.textContent==='실행 중' && document.querySelector('.panel .headline .sub')?.textContent.includes('연결 connected') && document.querySelector('.panel .headline .sub')?.textContent.includes('턴 running')", '상세 모니터에도 현재 Native 연결과 실행 턴 표시');
    await session.click('.panel button[aria-label="상세 모니터 닫기"]');
    await session.input('대기 추가 지시');await session.pressPrompt("Enter");
    await session.input('접수 중 작성한 다음 초안');
    await session.wait("(document.querySelector('[data-testid=prompt-input]').dataset.canSubmit !== 'true') && !document.querySelector('[data-testid=\"prompt-input\"]').disabled", '추가 지시 pending 중 편집 허용·중복 전송 잠금');
    await session.pressPrompt("Enter");
    await fs.writeFile(path.join(workspace,'fixture-steer-release'),'release');
    await session.wait("Array.from(document.querySelectorAll('[data-testid=\"user-request\"]')).some(node=>node.textContent.includes('대기 추가 지시')&&node.textContent.includes('접수됨')) && document.querySelector('[data-testid=\"prompt-input\"]').value==='접수 중 작성한 다음 초안'", '접수는 원문과 다음 초안을 보존하고 반영 완료와 구분');
    await session.input('대기 추가 지시');await session.pressPrompt("Enter");
    await session.wait("Array.from(document.querySelectorAll('[data-testid=\"user-request\"]')).filter(node=>node.textContent.includes('대기 추가 지시')&&node.textContent.includes('접수됨')).length===2", '같은 원문 두 번의 의도적 추가 지시는 두 메시지');
    await session.input('mismatch');await session.pressPrompt("Enter");
    await session.wait("document.querySelector('[data-testid=\"prompt-input\"]').value==='mismatch' && document.querySelector('.transcript').textContent.includes('접수 여부 미확인')", '응답 턴 불일치는 미확인과 원문 복원·자동재전송 없음');
    await session.click('[data-testid="view-page-nav"]');
    await session.wait("!document.querySelector('main.work').hidden", '실행 중 프로젝트 목록은 중앙 대화를 유지');
    await session.click('[data-testid="project-list-close"]');
    await session.click('[data-testid="monitoring-nav"]');await session.screenshot('steer-monitoring');
    await session.click('[data-testid="monitoring-return-chat"]');
    await session.wait("document.querySelector('[data-testid=\"working-status\"]').textContent.includes('Working')", '모니터 왕복에도 같은 활성 턴 유지');
    await session.pressPrompt("Escape");
    await session.wait("!document.querySelector('[data-testid=prompt-input][data-working=true]')", '별도 중단 조작 후 실제 턴 종료');
    await session.wait("document.querySelector('[data-testid=\"working-status\"]').textContent.includes('중단됨') && document.querySelector('[data-testid=\"turn-status\"][data-current-turn]')?.dataset.turn === 'interrupted'", '시작 사건이 잘린 뒤에도 실제 중단 결과와 요약 표시');
    const calls=(await fs.readFile(path.join(workspace,'fixture-calls.jsonl'),'utf8')).trim().split('\n').map(line=>object(JSON.parse(line)));
    const turns=calls.filter(call=>call.method==='turn/start'), steers=calls.filter(call=>call.method==='turn/steer'), stops=calls.filter(call=>call.method==='turn/interrupt');
    if(turns.length!==1||steers.length!==3||stops.length!==1||new Set(steers.map(call=>object(call.params).clientUserMessageId)).size!==3||new Set(steers.map(call=>object(call.params).expectedTurnId)).size!==1)throw Error('Steer 실제 stdio 중복/같은턴 경계 오류');
    await session.input('스트리밍 승인 보존');
    await session.pressPrompt("Enter");
    await session.wait(`(async()=>{const scope=await window.www.workspace();const events=await window.www.events(scope);
      return events.length===2000 && !events.some(event=>event.kind==='request') && Array.from(document.querySelectorAll('.approval.open')).some(node=>node.textContent.includes('printf retained-approval') && !node.querySelector('[data-decision="decline"]')?.disabled);})()`, '원본 승인 사건이 이력에서 빠져도 거절 버튼을 제공');
    await session.click('.approval.open [data-decision="decline"]');
    await session.wait("!document.querySelector('.approval.open') && document.querySelector('[data-testid=\"working-status\"]').textContent.includes('응답 종료')", '보존한 승인 요청을 실제 거절하면 대기가 해소됨');
    await session.terminate();session=null;await fs.writeFile(path.join(directory,'summary.json'),JSON.stringify({result:'passed',scope:'steer-only',checks,turnStarts:turns.length,steers:steers.length,interrupts:stops.length,limitations:['합성 Native 및 실제 Electron. 실제 모델의 추가 지시 반영과 OS IME는 별도 근거']},null,2));console.log(JSON.stringify({evidence:directory,checks}));return;
  }
  let falsePredicateRejected = false;
  try { await session.wait("Promise.resolve(false)", "의도적인 비동기 false 조건", 100); }
  catch (error) {
    if (!String(error).includes("화면 조건 실패: 의도적인 비동기 false 조건")) throw error;
    falsePredicateRejected = true;
  }
  if (!falsePredicateRejected) throw Error("비동기 false 조건을 참으로 오인했습니다.");
  checks.push("실제 비동기 false 조건은 대기 만료로 거부");
  const a = '[data-thread-id="history-a"]' ;
  const b = '[data-thread-id="history-b"]' ;
  await session.click(a);
  await session.wait("document.querySelector('.chat-markdown h2')?.textContent==='저장된 답변'", "저장 대화 Markdown 복원");
  metrics.push({ label: "renderer timing", entries: await session.evaluate("performance.getEntriesByName('www:renderer-commit-frame').map(e=>({name:e.name,startTime:e.startTime,detail:e.detail}))") });
  await session.wait("document.querySelector('.chat-markdown table') && document.querySelector('.chat-code pre')", "표와 fenced code 실제 DOM");
  await session.wait("!document.body.innerText.includes('PRIVATE_REASONING_DO_NOT_RENDER')", "비공개 reasoning 미노출");
  await session.click('[data-testid="turn-process"] summary');
  await session.wait("document.querySelector('[data-testid=turn-process] details').open", "작업 과정을 펼쳐 명령 카드에 접근");
  await session.wait("Array.from(document.querySelectorAll('.command-card')).length >= 4 && Array.from(document.querySelectorAll('.command-card')).every(c=>c.dataset.expanded==='false' && c.querySelector('[data-testid=command-command-sample]') && !c.querySelector('.command-details'))", "복원한 명령은 상태와 시각행 미리보기부터 표시");
  await session.evaluate("for (const card of document.querySelectorAll('.command-card')) card.dataset.verifyCommand=card.querySelector('.command-summary').textContent.split(' ').slice(0,2).join('-')");
  const savedCard = '[data-verify-command="printf-saved"]';
  const reviewCard = '[data-verify-command="node---input-type=module"]';
  const failedCard = '[data-verify-command="printf-failed"]';
  const truncatedCard = '[data-verify-command="printf-truncated"]';
  await session.wait(`(() => {
    const button = document.querySelector('${failedCard} .command-heading');
    const shortcut = button?.querySelector('kbd');
    return shortcut?.checkVisibility() && shortcut.textContent === '^T'
      && shortcut.getBoundingClientRect().width > 0
      && button.getAttribute('aria-keyshortcuts')?.split(' ').includes('Control+T');
  })()`, "명령 펼침 버튼에 보이는 ^T와 실제 Control+T 접근성 표시");
  await session.click(failedCard + ' button[aria-expanded] kbd');
  await session.wait(`document.querySelector('${failedCard} pre')?.textContent.includes('오류 확인')`, "짧은 실패 카드도 원문 확인 가능");
  await session.click(failedCard + ' button[aria-expanded]');
  await session.click(savedCard + ' button[aria-expanded]');
  await session.wait(`document.querySelector('${savedCard} pre')?.textContent.startsWith('    명령 출력 1') && document.querySelector('${savedCard} pre')?.textContent.includes('명령 출력 11')`, "마우스로 펼친 전체 출력·들여쓰기");
  await session.click(savedCard + ' button[aria-expanded]');
  const cardSession = session                              ;
  const activateByKey = async (selector: string, label: string, space = false) => {
    await cardSession.evaluate(`document.querySelector(${JSON.stringify(selector)}).focus()`);
    await cardSession.wait(`document.activeElement===document.querySelector(${JSON.stringify(selector)})`, label + ' 포커스');
    const key     = space ? ' ' : 'Enter'     ;
    const code    = space ? 'Space' : 'Enter' ;
    const text    = space ? ' ' : '\r'        ;
    const keyCode = space ? 32 : 13           ;
    await cardSession.command('Input.dispatchKeyEvent', { type: 'keyDown', key, code, text, unmodifiedText: text, windowsVirtualKeyCode: keyCode, nativeVirtualKeyCode: keyCode });
    await cardSession.command('Input.dispatchKeyEvent', { type: 'keyUp', key, code, windowsVirtualKeyCode: keyCode, nativeVirtualKeyCode: keyCode });
  };

  const toggleShortcut = async (selector: string) => {
    await cardSession.evaluate(`document.querySelector(${JSON.stringify(selector)}).focus()`);
    await cardSession.command('Input.dispatchKeyEvent', { type: 'keyDown', key: 't', code: 'KeyT', modifiers: 2, windowsVirtualKeyCode: 84, nativeVirtualKeyCode: 84 });
    await cardSession.command('Input.dispatchKeyEvent', { type: 'keyUp', key: 't', code: 'KeyT', modifiers: 2, windowsVirtualKeyCode: 84, nativeVirtualKeyCode: 84 });
  };
  await toggleShortcut(savedCard + ' [aria-expanded]');
  await session.wait(`document.querySelector(${JSON.stringify(savedCard)}).querySelector('[aria-expanded]').getAttribute('aria-expanded')==='true' && document.querySelector('${reviewCard} [aria-expanded]').getAttribute('aria-expanded')==='false'`, 'Ctrl+T는 포커스된 첫 카드만 펼침');
  await toggleShortcut(reviewCard + ' [aria-expanded]');
  await session.wait(`document.querySelector(${JSON.stringify(savedCard)}).querySelector('[aria-expanded]').getAttribute('aria-expanded')==='true' && document.querySelector('${reviewCard} [aria-expanded]').getAttribute('aria-expanded')==='true'`, 'Ctrl+T는 두 번째 카드만 독립 전환');
  await toggleShortcut(savedCard + ' [aria-expanded]');
  await toggleShortcut(reviewCard + ' [aria-expanded]');
  await session.wait(`document.querySelector(${JSON.stringify(savedCard)}).querySelector('[aria-expanded]').getAttribute('aria-expanded')==='false' && document.querySelector('${reviewCard} [aria-expanded]').getAttribute('aria-expanded')==='false'`, '각 카드 Ctrl+T 접힘 독립 유지');
  await activateByKey(reviewCard + ' [aria-expanded]', '출력 펼침 Enter');
  await session.wait(`(() => { const c=document.querySelector('${reviewCard}'); return c?.innerText.includes('실행 종료') && c.innerText.includes('종료 코드 0') && c.innerText.includes('미실행') && c.innerText.includes('보고값') && c.querySelector('[data-testid="command-preview"]').textContent.includes('\\n  "id": "review-readable"'); })()`, "종료 코드 0과 검토 미실행 분리·JSON 2칸 정렬");
  await session.wait(`(() => { const c=document.querySelector('${reviewCard}'); const key=c.querySelector('.syntax-key'); const string=c.querySelector('pre .syntax-string'); const number=c.querySelector('pre .syntax-number'); const literal=c.querySelector('pre .syntax-literal'); return [key,string,number,literal].every(Boolean) && new Set([key,string,number,literal].map(n=>getComputedStyle(n).color)).size===4 && c.querySelector('.cmdline .syntax-option') && c.querySelector('.cmdline').scrollWidth<=c.querySelector('.cmdline').clientWidth+1; })()`, "실제 JSON 4종 색상·셸 옵션 강조·긴 명령 자동 줄바꿈");
  await session.wait(`document.querySelector('${reviewCard} pre').textContent.includes('9007199254740993') && document.querySelector('${reviewCard} pre').scrollWidth<=document.querySelector('${reviewCard} pre').clientWidth+1`, "정렬된 전체 출력의 큰 정수 보존·긴 줄 자동 줄바꿈");
  await session.evaluate(`document.querySelector('${reviewCard}').scrollIntoView({block:'start'})`);
  await session.screenshot('command-json-formatted');
  await session.evaluate(`document.querySelector('${reviewCard} button[aria-pressed]').focus()`);
  await session.wait(`document.activeElement===document.querySelector('${reviewCard} button[aria-pressed]')`, "원문 전환 버튼 키보드 포커스");
  await session.command("Input.dispatchKeyEvent", { type: "keyDown", key: "Enter", code: "Enter", text: "\r", unmodifiedText: "\r", windowsVirtualKeyCode: 13, nativeVirtualKeyCode: 13 });
  await session.command("Input.dispatchKeyEvent", { type: "keyUp", key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, nativeVirtualKeyCode: 13 });
  await session.wait(`document.querySelector('${reviewCard} button[aria-pressed]').getAttribute('aria-pressed')==='true' && document.querySelector('${reviewCard} pre').textContent===` + JSON.stringify(reviewOutput), "키보드 원문 전환과 종료 개행까지 원본 일치");
  await activateByKey(reviewCard + ' .command-output-tools button:not([aria-expanded]):not([aria-pressed])', '원문 복사 Enter');
  await session.wait(`document.querySelector('${reviewCard} [role="status"]').textContent==='원문 복사됨'`, "원문 클립보드 쓰기 성공 안내");
  await session.wait("navigator.clipboard.readText().then(text=>text===" + JSON.stringify(reviewOutput) + ")", "실제 클립보드 원문 완전 일치");
  await session.click(reviewCard + ' button[aria-pressed]');
  await activateByKey(reviewCard + ' [aria-expanded]', '출력 접기 Space', true);
  await session.wait(`document.querySelector('${reviewCard} [aria-expanded]').getAttribute('aria-expanded')==='false' && document.querySelector('${reviewCard} [data-testid=command-output-sample]')`, 'Space로 출력 미리보기 복원');
  await session.wait(`(() => {
    const card = document.querySelector('${reviewCard}');
    const sample = card?.querySelector('[data-testid=command-command-sample]');
    const executable = sample?.querySelector('.syntax-executable');
    const option = sample?.querySelector('.syntax-option');
    const key = card?.querySelector('[data-testid=command-output-sample] .syntax-key');
    return executable?.textContent === 'node' && option?.textContent === '--input-type=module'
      && !!key && getComputedStyle(executable).color !== getComputedStyle(option).color;
  })()`, "접힌 셸 명령에서 실행 파일·옵션을 다른 색으로 보이고 JSON 키를 강조");
  if (process.argv.includes("--command-cards")) {
    await session.wait(`(async () => {
      await document.fonts.ready;
      const work = document.querySelector('.work:not([hidden])');
      const paragraph = document.querySelector('.agent .chat-markdown p');
      return work?.dataset.chatTheme === 'www-workbench' &&
        getComputedStyle(work).backgroundColor === 'rgb(8, 9, 10)' &&
        getComputedStyle(work).fontFamily.includes('WWW Pretendard') &&
        getComputedStyle(paragraph).fontFamily.includes('WWW Noto Serif KR') &&
        [...document.fonts].filter(font => font.family.includes('WWW')).every(font => font.status === 'loaded');
    })()`, '어두운 Workbench 기본값과 배포한 두 글꼴 확인');
    const gjcCard = '[data-command-id$=":gjc-reference"]';
    await session.wait(`(() => {
      const card = [...document.querySelectorAll('.command-card')].find(node => node.dataset.commandId.endsWith(':gjc-reference'));
      if (!card || !card.innerText.includes('종료 코드 7')) return false;
      return ['command', 'output'].every((part, index) => {
        const section = card.querySelector('[data-testid="command-' + part + '-sample"]');
        const full = section?.querySelector('pre');
        const clip = full?.parentElement;
        if (!full || !clip) return false;
        const lineHeight = Number.parseFloat(getComputedStyle(full).lineHeight);
        const viewport = clip.getBoundingClientRect();
        const content = full.getBoundingClientRect();
        const limit = index === 0 ? 5 : 10;
        return Math.abs(viewport.height - limit * lineHeight) < 1 &&
          Math.abs(index === 0 ? viewport.top - content.top : viewport.bottom - content.bottom) < 1 &&
          full.innerText.includes(index === 0 ? '한국어' : '출력 18') &&
          content.height > viewport.height && section.innerText.includes('행 생략');
      });
    })()`, 'GJC와 같은 heredoc·한글·경로에서 앞 5개 명령 시각행과 뒤 10개 출력 시각행 확인');
    await session.wait(`document.querySelector(${JSON.stringify(gjcCard + ' [data-testid="command-output-sample"] pre')}).textContent === ${JSON.stringify(gjcOutput.trimEnd())}`, "GJC처럼 접힌 미리보기에서 출력 끝 공백과 빈 줄을 제외");
    await session.evaluate(`(() => {
      const transcript = document.querySelector('.transcript');
      transcript.scrollTop = transcript.scrollHeight;
    })()`);
    await session.wait(`(() => {
      const card = document.querySelector(${JSON.stringify(gjcCard)});
      const transcript = document.querySelector('.transcript');
      const output = card.querySelector('[data-testid="command-output-sample"]');
      const raw = output.querySelector('pre');
      const readable = output.querySelector('.sr-only');
      return card.getBoundingClientRect().bottom < transcript.getBoundingClientRect().top - 160
        && raw.getAttribute('aria-hidden') === 'true'
        && readable && !readable.textContent.includes('출력 01 ');
    })()`, "화면 밖 접힌 카드의 접근성 트리에서 생략한 원문 제외");
    await session.evaluate(`[...document.querySelectorAll('.command-card')].find(node => node.dataset.commandId.endsWith(':gjc-reference')).scrollIntoView({block:'center'})`);
    await session.wait(`(() => {
      const card = document.querySelector(${JSON.stringify(gjcCard)});
      return ['command', 'output'].every((part, index) => {
        const viewport = card.querySelector('[data-testid="command-' + part + '-sample"] .command-preview-window');
        const pre = viewport.querySelector('pre');
        const source = pre.textContent;
        const preview = viewport.querySelector('.sr-only')?.textContent;
        if (!preview || preview.length >= source.length) return false;
        const output = index === 1;
        if (!(output ? source.endsWith(preview) : source.startsWith(preview))) return false;
        const boundary = output ? source.length - preview.length : preview.length;
        const center = (index) => {
          const walker = document.createTreeWalker(pre, NodeFilter.SHOW_TEXT);
          for (let node = walker.nextNode(); node; node = walker.nextNode()) {
            if (index < node.length) {
              const range = document.createRange();
              range.setStart(node, index);
              range.setEnd(node, index + 1);
              const rect = range.getBoundingClientRect();
              return rect.top + rect.height / 2;
            }
            index -= node.length;
          }
          return Number.NaN;
        };
        const clip = viewport.getBoundingClientRect();
        const edge = output ? clip.top : clip.bottom;
        return center(boundary - 1) < edge && center(boundary) >= edge;
      });
    })()`, "접힌 명령과 출력의 접근성 텍스트가 화면에 보이는 시각행의 경계와 일치");
    const tree = object(await session.command("Accessibility.getFullAXTree", {}));
    const accessibleText = Array.isArray(tree.nodes) ? tree.nodes.flatMap(node => {
      const item = object(node);
      return item.ignored === false && object(item.role).value === 'StaticText' ? [String(object(item.name).value)] : [];
    }) : [];
    if (!accessibleText.some(value => value.includes("python3 - <<'PY'") && value.includes("한국어") && !value.includes("raise SystemExit"))
      || !accessibleText.some(value => value.includes("출력 18") && !value.includes("출력 01"))) {
      throw Error("실제 Electron 접근성 트리에 보이는 명령 앞부분과 출력 뒷부분이 없습니다.");
    }
    checks.push("Electron 접근성 트리에서 접힌 명령 앞부분과 출력 뒷부분 확인");
    await session.screenshot('gjc-card-collapsed');
    await session.evaluate(`document.querySelector(${JSON.stringify(gjcCard + " button")}).focus()`);
    const allCardsKey = { key: 'o', code: 'KeyO', modifiers: 2, windowsVirtualKeyCode: 79, nativeVirtualKeyCode: 79 };
    await session.command('Input.dispatchKeyEvent', { type: 'keyDown', ...allCardsKey });
    await session.command('Input.dispatchKeyEvent', { type: 'keyUp', ...allCardsKey });
    await session.wait(`[...document.querySelectorAll('.command-card')].every(card => card.dataset.expanded === 'true')`, 'Ctrl+O로 활성 대화의 명령 카드 함께 펼침');
    await session.wait(`document.querySelector(${JSON.stringify(gjcCard + " .cmdline")}).textContent === ${JSON.stringify(gjcCommand)} && document.querySelector(${JSON.stringify(gjcCard + " pre")}).textContent === ${JSON.stringify(gjcOutput)}`, '보관된 동일 명령과 출력이 원문과 일치');
    await session.evaluate(`document.querySelector(${JSON.stringify(gjcCard)}).scrollIntoView({block:'center'})`);
    await session.screenshot('gjc-card-expanded');
    await session.command('Input.dispatchKeyEvent', { type: 'keyDown', ...allCardsKey });
    await session.command('Input.dispatchKeyEvent', { type: 'keyUp', ...allCardsKey });
    await session.wait(`[...document.querySelectorAll('.command-card')].every(card => card.dataset.expanded === 'false')`, 'Ctrl+O로 활성 대화의 명령 카드 함께 접기');
    const mixedCard = '[data-verify-command="printf-mixed"]';
    await session.wait(`(() => { const c=document.querySelector('${mixedCard}'); return c.innerText.includes('종료 코드 42') && c.querySelector('.command-summary').textContent==='printf mixed' && c.querySelectorAll('.command-preview-note').length===2 && !c.querySelector('.command-details'); })()`, '여러 줄 명령과 긴 실패 출력의 생략 표시');
    await toggleShortcut(mixedCard + ' [aria-expanded]');
    await session.wait(`(() => { const c=document.querySelector('${mixedCard}'); return c.querySelector('[aria-expanded]').getAttribute('aria-expanded')==='true' && [c.querySelector('.cmdline'),c.querySelector('pre')].every(n=>n.scrollWidth<=n.clientWidth+1 && n.scrollHeight<=n.clientHeight+1); })()`, '여러 줄 명령·긴 출력 모두 내부 가로·세로 스크롤 없음');
    await session.wait(`(() => { const p=document.querySelector('${mixedCard} pre'); return p.querySelector('.syntax-option').textContent.includes('at convert') && p.querySelector('.syntax-number').textContent==='42' && p.querySelector('.syntax-key') && p.textContent.includes('&amp;') && !p.querySelector('img,script') && !window.__commandOutputExecuted; })()`, '혼합 로그 스택·JSON·HTML 강조 및 활성 HTML 부재');
    await activateByKey(mixedCard + ' button[aria-pressed]', '혼합 원문 전환 Enter');
    await session.wait(`document.querySelector('${mixedCard} pre').textContent===` + JSON.stringify(mixedOutput), '원문 보기는 CRLF와 엔티티를 보존');
    await activateByKey(mixedCard + ' .command-output-tools button:not([aria-expanded]):not([aria-pressed])', '혼합 원문 복사 Enter');
    await session.wait("navigator.clipboard.readText().then(text=>text===" + JSON.stringify(mixedOutput) + ")", "실제 혼합 원문 클립보드 일치");
    await activateByKey(mixedCard + ' button[aria-expanded]', '혼합 출력 접기 Space', true);
    await session.wait(`document.querySelector('${mixedCard} [aria-expanded]').getAttribute('aria-expanded')==='false'`, '키보드 접기 뒤 요약 복원');
  }
  await session.click(truncatedCard + ' button[aria-expanded]');
  await session.wait(`document.querySelector('${truncatedCard}').innerText.includes('제거된 원본 줄 수는 미확인')`, "보관 한도 초과 안내");
  await session.evaluate(`document.querySelector('${truncatedCard} pre').scrollIntoView({block:'start'})`);
  const wheelBefore = object(await session.evaluate(`(() => { const t=document.querySelector('.transcript'); const p=document.querySelector('${truncatedCard} pre'); const r=p.getBoundingClientRect(); const input=document.querySelector('[data-testid="prompt-input"]').getBoundingClientRect(); return {x:r.left+20,y:Math.max(t.getBoundingClientRect().top,r.top)+20,transcript:t.scrollTop,document:document.documentElement.scrollTop,body:document.body.scrollTop,input:{x:input.x,y:input.y,width:input.width,height:input.height}}; })()`));
  await session.command('Input.dispatchMouseEvent', { type: 'mouseWheel', x: wheelBefore.x, y: wheelBefore.y, deltaX: 0, deltaY: 400 });
  await session.wait(`document.querySelector('.transcript').scrollTop>${wheelBefore.transcript} && document.querySelector('${truncatedCard} pre').scrollTop===0`, '출력 위 실제 휠이 대화 본문을 이동');
  const blankPoint = object(await session.evaluate(`(() => { const t=document.querySelector('.transcript'); const r=t.getBoundingClientRect(); return {x:r.right-3,y:r.top+3,top:t.scrollTop}; })()`));
  await session.command('Input.dispatchMouseEvent', { type: 'mouseWheel', x: blankPoint.x, y: blankPoint.y, deltaX: 0, deltaY: -300 });
  await session.wait(`document.querySelector('.transcript').scrollTop<${blankPoint.top}`, '대화 빈 영역 휠은 대화 스크롤');
  const wheelAfter = object(await session.evaluate(`(() => { const input=document.querySelector('[data-testid="prompt-input"]').getBoundingClientRect(); return {document:document.documentElement.scrollTop,body:document.body.scrollTop,input:{x:input.x,y:input.y,width:input.width,height:input.height}}; })()`));
  metrics.push({ label: '실제 CDP 휠 전후', before: wheelBefore, after: wheelAfter });
  if (wheelAfter.document !== wheelBefore.document || wheelAfter.body !== wheelBefore.body || JSON.stringify(wheelAfter.input) !== JSON.stringify(wheelBefore.input)) throw Error('휠이 문서 또는 입력 위치를 변경했습니다: ' + JSON.stringify({ wheelBefore, wheelAfter }));
  checks.push('실제 휠 전후 문서 scrollTop과 입력 사각형 불변');
  await session.click(truncatedCard + ' button[aria-expanded]');
  await session.evaluate("(() => { const transcript=document.querySelector('.transcript'); transcript.scrollTop=transcript.scrollHeight; transcript.dispatchEvent(new Event('scroll')); })()");
  await session.wait("(() => { const t=document.querySelector('.transcript'); const last=document.querySelector('.agent .chat-markdown>:last-child'); const input=document.querySelector('.compose'); return last.textContent.includes('마지막 문장 접근 확인') && last.getBoundingClientRect().bottom<=t.getBoundingClientRect().bottom+1 && t.getBoundingClientRect().bottom<=input.getBoundingClientRect().top+1; })()", "긴 답변 마지막 문장과 입력창 분리");
  await session.measureLayout("기준선 DOM 치수");
  await session.wait("document.documentElement.scrollWidth<=window.innerWidth && document.querySelector('.chat-code pre').scrollWidth<=document.querySelector('.chat-code pre').clientWidth+1", "긴 URL과 코드 줄바꿈으로 가로 넘침 방지");
  for (const [width, height] of [[1040, 680], [1040, 900], [1440, 680], [860, 680], [1440, 900]]) {
    await session.command("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: false });
    await session.evaluate("new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))");
    const measurement = await session.measureLayout(`viewport ${width}x${height}`);
    if (object(measurement.viewport).width !== width || object(measurement.viewport).height !== height || !Array.isArray(measurement.failures) || measurement.failures.length) throw Error("창 치수 검증 실패: " + JSON.stringify(measurement));
    checks.push(`창 ${width}x${height} 전체 넘침·프레임 가시 범위·본문 세로 이동·코드/긴 표 가로 이동`);
    await session.wait("(() => { const t=document.querySelector('.transcript'); const input=document.querySelector('.compose'); return t.clientHeight>0 && t.getBoundingClientRect().bottom<=input.getBoundingClientRect().top+1 && input.getBoundingClientRect().bottom<window.innerHeight && document.documentElement.scrollWidth<=window.innerWidth; })()", `창 폭 ${width}에서 본문·입력 접근`);
    await session.wait(`(() => { const c=document.querySelector('${reviewCard}'); const t=document.querySelector('.transcript'); return c.getBoundingClientRect().width<=t.clientWidth && [...c.querySelectorAll('.command-preview-window')].every(p=>p.scrollWidth<=p.clientWidth+1) && document.documentElement.scrollWidth<=innerWidth; })()`, `창 ${width} 명령 미리보기와 카드 폭 확인`);
    await session.screenshot(height === 900 ? `chat-width-${width}` : `chat-viewport-${width}x${height}`);
  }
  if (process.argv.includes('--command-cards')) {
    await session.click(savedCard + ' button[aria-expanded]');
    await session.click(b);
    await session.wait("!document.querySelector('[data-command-id$=saved-command]')", "다른 대화에는 원래 카드 상태가 나타나지 않음");
    await session.click(a);
    await session.wait("document.querySelector('[data-command-id$=saved-command]')?.dataset.expanded==='true'", "대화를 다시 열면 개별 펼침을 복원");
    await session.evaluate("document.querySelector('[data-command-id$=saved-command] button[aria-expanded]').click()");
    await session.input("실시간 카드 확인");
    await session.pressPrompt("Enter");
    const live = 'Array.from(document.querySelectorAll(".command-card")).find(card=>card.querySelector(".command-summary")?.textContent==="printf live")';
    await session.wait(`Boolean(${live})`, 'Native 진행 중 카드 수신');
    await session.evaluate(`(${live}).closest('details').open = true`);
    await session.wait(`(() => {
      const card = ${live};
      const output = card?.querySelector('[data-testid=command-output-sample]');
      return card?.innerText.includes('실행 중') && card.dataset.expanded === 'false' &&
        output?.innerText.includes('실시간 출력 11') && output.innerText.includes('뒤 10행 표시')
        && !output.querySelector('.syntax-literal');
    })()`, '실행 중 출력은 마지막 10개 시각행을 평문으로 표시');
    await session.wait("!document.querySelector('[data-testid=new-conversation]')?.disabled", "실시간 카드 턴 종료");
    await session.evaluate(`(() => {
      const details = (${live})?.closest('details');
      if (details && !details.open) details.querySelector('summary')?.click();
    })()`);
    await session.wait(`(() => { const card = ${live}; return card?.classList.contains('item-failed')
       && card.querySelector('.command-duration')?.textContent.includes('종료 코드 1')
       && card.querySelector('[data-testid=command-output-sample] .syntax-literal')?.textContent === 'INFO'
       && card.dataset.expanded === 'false'; })()`, '작업 과정을 다시 펼쳐 실패 종료 코드·로그 강조·접힘 유지 확인');
    await session.input("턴 중단 확인");
    await session.pressPrompt("Enter");
    await session.wait(`[...document.querySelectorAll('.command-card')].some(card =>
      card.querySelector('.command-summary')?.textContent === 'printf unfinished' &&
      card.querySelector('.command-state')?.textContent === '턴 중단 · 명령 종료 미확인')`, '턴 중단과 명령 종료 미확인을 함께 표시');
    await session.terminate();
    session = null;
    const summary = { ok: true, scope: 'command-cards', evidence: directory, fixture: '합성 Native 이력의 명령 카드·원문·클립보드·폭별 레이아웃만 검사. 실제 모델·후속 재연결·Windows·OS IME는 미검증.', checks, metrics };
    await fs.writeFile(path.join(directory, 'summary.json'), JSON.stringify(summary, null, 2));
    console.log(JSON.stringify(summary));
    return;
  }
  const panelState = (sidebar: boolean, detail: boolean, _sidebarEnabled = sidebar) => `(() => {
    const visible = node => node instanceof HTMLElement && node.getClientRects().length>0 && node.getBoundingClientRect().width>0;
    return visible(document.querySelector('[data-testid="resource-sidebar"]'))===${sidebar} && visible(document.querySelector('[data-testid="activity-panel"]'))===${detail};
  })()`;
  const wheelFrame = async (selector: string, atEnd: boolean, label: string) => {
    const before = object(await cardSession.evaluate(`(() => { const node=document.querySelector(${JSON.stringify(selector)}); if(${atEnd})node.scrollTop=node.scrollHeight; const r=node.getBoundingClientRect(); const input=document.querySelector('[data-testid="prompt-input"]').getBoundingClientRect(); return { x:r.right-4,y:r.top+4,document:document.documentElement.scrollTop,body:document.body.scrollTop,input:{x:input.x,y:input.y,width:input.width,height:input.height} }; })()`));
    await cardSession.command('Input.dispatchMouseEvent', { type: 'mouseWheel', x: before.x, y: before.y, deltaX: 0, deltaY: 400 });
    await pause(150);
    const after = object(await cardSession.evaluate(`(() => { const input=document.querySelector('[data-testid="prompt-input"]').getBoundingClientRect(); return {document:document.documentElement.scrollTop,body:document.body.scrollTop,input:{x:input.x,y:input.y,width:input.width,height:input.height}}; })()`));
    metrics.push({ label, before, after });
    if (after.document !== before.document || after.body !== before.body || JSON.stringify(after.input) !== JSON.stringify(before.input)) throw Error(label + ' 프레임 이동: ' + JSON.stringify({ before, after }));
    checks.push(label + ' 실제 휠 뒤 문서 scrollTop·입력 사각형 유지');
  };
  await session.wait(panelState(true,false), '기본 할 일과 모니터링 분리');
  await session.wait("document.querySelector('[data-testid=\"resource-sidebar\"] [data-testid=agent-overview] .ao-empty[role=status]')?.innerText==='아직 받은 할 일이 없습니다.' && !document.querySelector('[data-testid=resource-sidebar] [data-testid=agent-plan]') && !document.querySelector('[data-testid=\"resource-sidebar\"] [data-skill-id]') && !document.querySelector('[data-testid=\"resource-sidebar\"] [data-testid=\"activity-hook-row\"]')", '계획 없는 저장 대화의 빈 할 일 안내와 상세 Hook 분리');
  await session.wait("!document.querySelector('[data-testid=\"detail-monitor-toggle\"]') && !document.querySelector('[data-testid=\"resource-sidebar-toggle\"]')", '기존 토글은 DOM과 초점 순서에 없음');
  await session.input('모니터 전환 뒤 보존할 초안');
  await session.evaluate("(()=>{const t=document.querySelector('.transcript');t.scrollTop=80;t.dispatchEvent(new Event('scroll'));})()");
  const monitorScrollTop = Number(await session.evaluate("document.querySelector('.transcript').scrollTop"))                                                                                                ;
  const chatPreserved    = `document.querySelector('[data-testid="prompt-input"]').value==='모니터 전환 뒤 보존할 초안' && Math.abs(document.querySelector('.transcript').scrollTop-${monitorScrollTop})<2` ;
  await session.click('[data-testid="view-page-nav"]');
  await session.wait("document.querySelector('.home-sidebar') && !document.querySelector('main.work').hidden", '프로젝트 목록 탐색 중 중앙 대화 유지');
  await session.click('[data-testid="open-current-workspace"]');
  await session.click('[data-testid="chat-nav"]');
  await session.wait(chatPreserved, '현재 프로젝트 재선택은 초안과 읽기 위치 보존');
  await session.toggleMonitor();
  await session.wait(panelState(false,true), '모니터링 메뉴의 세션 상세');
  await session.wait("document.querySelector('[data-testid=\"session-monitoring\"]').innerText.includes('세션') && document.querySelector('[data-testid=\"session-monitoring\"]').innerText.includes('history-a')", '관측 대상 세션과 대화 식별');
  await session.screenshot('session-monitoring');
  const pressEscape = async () => {
    const key = { key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 };
    await cardSession.command("Input.dispatchKeyEvent", { ...key, type: "keyDown" });
    await cardSession.command("Input.dispatchKeyEvent", { ...key, type: "keyUp" });
  };
  const monitorMenuFocused = "document.activeElement===document.querySelector('[data-testid=\"monitoring-nav\"]')";
  await pressEscape();
  await session.wait(panelState(true,false), 'Escape로 대화 복귀');
  await session.wait(chatPreserved, '모니터링 왕복 후 초안과 과거 읽기 보존');
  await session.wait("document.activeElement===document.querySelector('[data-testid=\"monitoring-nav\"]')", '모니터 닫기 뒤 의미 있는 메뉴 초점 복귀');
  await session.click('[data-testid="view-page-nav"]');
  await session.wait("document.querySelector('.home-sidebar')?.contains(document.activeElement)", '프로젝트 목록에 초점 진입');
  await session.evaluate("document.querySelector('[data-testid=\"project-list-close\"]').focus()");
  await session.click('[data-testid="project-list-close"]');
  await session.wait("document.activeElement===document.querySelector('[data-testid=\"view-page-nav\"]')", '프로젝트 목록을 닫으면 열기 버튼으로 초점 복귀');
  await session.input("");
  await session.screenshot("restored-chat");
  await session.click('.chat-code button');
  await session.wait("document.querySelector('.chat-code button')?.textContent.includes('복사됨')", "코드 복사 클릭 성공");
  await session.click('.chat-message-actions button:last-child');
  await session.wait("document.querySelector('[data-testid=\"prompt-input\"]').value.includes('> ## 저장된 답변')", "인용은 초안에 추가");
  const draft = String(await session.evaluate("document.querySelector('[data-testid=\"prompt-input\"]').value"));
  await session.evaluate("document.querySelector('.transcript').scrollTop=0; document.querySelector('.transcript').dispatchEvent(new Event('scroll'))");
  await session.click(b);
  await session.wait("document.body.innerText.includes('두 번째 저장 대화')", "다른 저장 대화 선택");
  await session.wait(`(() => {
    const answer = Array.from(document.querySelectorAll('.chat-markdown')).find(node => node.innerText.includes('두 번째 저장 대화'));
    const webLink = answer?.querySelector('a[href="https://example.com/www-answer-guide"]');
    const fileLabel = Array.from(answer?.querySelectorAll('p') ?? []).find(node => node.innerText === '로컬 파일');
    return webLink?.innerText === '웹 문서' && fileLabel && !fileLabel.querySelector('a[href]');
  })()`, "웹 주소는 링크로, 열 수 없는 파일 주소는 일반 텍스트로 표시");
  await wheelFrame('.transcript', true, '짧은 대화 여백');
  await session.input("B의 보존할 초안");
  const history = object(JSON.parse(await fs.readFile(path.join(workspace, "fixture-history.json"), "utf8")));
  for (const turn of Array.isArray(history["history-a"]) ? history["history-a"] : []) {
    const items = object(turn).items;
    for (const item of Array.isArray(items) ? items : []) {
      if (["saved-command", "auto-transition-command"].includes(String(object(item).id))) Object.assign(object(item), { status: "failed", exitCode: 1 });
    }
  }
  await fs.writeFile(path.join(workspace, "fixture-history.json"), JSON.stringify(history));
  await session.click(a);
  await session.wait("document.querySelector('[data-testid=\"prompt-input\"]').value===" + JSON.stringify(draft), "대화별 인용 초안 보존");
  await session.wait("document.querySelector('.transcript').scrollTop<2", "대화별 읽기 위치 보존");
  await session.wait("!document.querySelector('.new-content')", "저장 내용 복원에는 새 내용 표시 없음", 2500);
  const readingParagraph = '.chat-markdown p[data-verify-reading-anchor]';
  await session.evaluate(`(() => {
    const transcript = document.querySelector('.transcript');
    const paragraph = Array.from(transcript.querySelectorAll('.chat-markdown p')).find(p => p.textContent === '기록 문단 14');
    paragraph.dataset.verifyReadingAnchor = 'true';
    transcript.scrollTop += paragraph.getBoundingClientRect().top - transcript.getBoundingClientRect().top - 20;
    transcript.dispatchEvent(new Event('scroll'));
  })()`);
  const paragraphHeld = `(() => {
    const paragraph = document.querySelector('${readingParagraph}');
    const transcript = document.querySelector('.transcript');
    return paragraph && Math.abs(paragraph.getBoundingClientRect().top - transcript.getBoundingClientRect().top - 20) < 2;
  })()`;
  await session.wait(paragraphHeld, "과거 대화의 기준 문장을 화면에서 선택");
  const positionBeforeGrowth = Number(await session.evaluate(`(() => {
    const transcript = document.querySelector('.transcript');
    const earlier = document.querySelector('${readingParagraph}').parentElement.querySelector('p');
    const scrollTop = transcript.scrollTop;
    earlier.style.paddingBottom = '160px';
    return scrollTop;
  })()`));
  await session.wait(`${paragraphHeld} && document.querySelector('.transcript').scrollTop >= ${positionBeforeGrowth + 150}`, "읽는 문장 앞의 답변이 커져도 같은 문장 유지");
  await session.input("앵커 갱신 뒤 후속 요청");
  await session.pressPrompt("Enter");
  await session.wait("document.body.innerText.includes('같은 대화에서 이어졌습니다.') && !document.querySelector('[data-testid=new-conversation]').disabled", "과거 읽기 중 새 Native 응답 완료");
  await session.wait(paragraphHeld, "새 사건 뒤에도 과거 문장의 화면 위치 유지");
  await session.evaluate(`document.querySelector('${readingParagraph}').parentElement.querySelector('p').style.removeProperty('padding-bottom')`);
  await session.wait("Array.from(document.querySelectorAll('.command-card')).some((card)=>card.dataset.commandId.endsWith(':auto-transition-command') && card.classList.contains('item-failed') && card.dataset.expanded==='false' && card.querySelector('[data-testid=command-command-sample]'))", "재마운트 뒤 짧은 실패 미리보기 유지");
  await session.wait("Array.from(document.querySelectorAll('.command-card')).some((card)=>card.querySelector('.command-summary')?.textContent==='printf saved' && card.classList.contains('item-failed') && card.querySelector('[aria-expanded]')?.getAttribute('aria-expanded')==='false')", "재마운트 뒤 수동 접힘은 새 실패에도 유지");
  const currentSidebar = "document.querySelector('[data-testid=\"resource-sidebar\"]')";
  await session.wait("!document.querySelector('[data-testid=\"resource-sidebar\"]').hidden && document.querySelector('[data-testid=\"activity-panel\"]').hidden", "신규 계약은 실제 보이는 기본 사이드바에서 검사");
  await session.input("사이드바 첫 요청 확인");
  await session.pressPrompt("Enter");
  await session.wait("document.querySelector('[data-testid=\"subagent-list\"] [data-agent-id=\"sidebar-child\"][data-agent-status=\"running\"]')", "오른쪽 Agent에서 하위 작업 진행 확인");
  await session.wait("(async()=>{await new Promise(r=>setTimeout(r,300));return document.querySelector('[data-testid=\"subagent-list\"] [data-agent-id=\"sidebar-child\"][data-agent-status=\"running\"]')})()", "도구 호출 완료만으로 하위 작업 완료 처리하지 않음");
  await session.wait("document.querySelector('[data-testid=\"subagent-list\"] [data-agent-id=\"sidebar-child\"][data-agent-status=\"completed\"]')", "Native 상태 완료 후 하위 작업 완료 표시");
  await session.wait(currentSidebar + ".innerText.includes('첫 요청 전용 단계') && !document.querySelector('[data-testid=\"resource-sidebar\"]').innerText.includes('preToolUse')", "기본 사이드바의 실제 첫 요청 plan과 Hook 제외");
  await session.wait("document.querySelector('[data-testid=\"resource-sidebar\"] [data-testid=agent-plan]') && !document.querySelector('[data-testid=\"resource-sidebar\"] [data-skill-id]') && !document.querySelector('[data-testid=\"resource-sidebar\"] [data-testid=\"activity-hook-row\"]')", '오른쪽 할 일과 상세 Hook 분리');
  await session.wait("!document.querySelector('[data-testid=\"new-conversation\"]').disabled", "첫 요청 종료");
  await session.toggleMonitor();
  await session.click('[data-testid="native-activity-details"] > summary');
  await session.wait("(() => { const rows=Array.from(document.querySelectorAll('[data-testid=\"native-activity-details\"] [data-testid=\"activity-entry\"]')).filter(row=>row.innerText.includes('preToolUse')); return rows.length===2 && rows.some(row=>row.innerText.includes('실패')) && rows.some(row=>row.innerText.includes('완료')); })()", "상세 모니터에 두 Hook 실패·완료 보존");
  await session.toggleMonitor();
  await session.wait("(async()=>{const selected=await window.www.workspace();const state=await window.www.activityResources(selected);const docs=state.observations.filter(row=>row.resource.kind==='document');return docs.length===2 && new Set(docs.map(row=>row.resource.identity)).size===2 && docs.every(row=>/^document-sha256:[a-f0-9]{64}$/.test(row.resource.identity)) && !JSON.stringify(state.observations).includes('.private-');})()", "실제 main 해시 경계에서 미등록 문서 두 개·중복 병합·비공개 경로 비저장 확인", 20_000, true);
  await session.screenshot("sidebar-first-request");
  await session.input("사이드바 두 번째 요청 확인");
  await session.pressPrompt("Enter");
  await session.wait("!" + currentSidebar + ".innerText.includes('첫 요청 전용 단계') && !" + currentSidebar + ".innerText.includes('preToolUse')", "B 전송 중 기본 사이드바에서 A plan·Hook 결과를 제거");
  await session.wait(`(() => {
    const panel = ${currentSidebar};
    return panel && !panel.querySelector('.ao-request-title, [data-testid="agent-plan"], [data-testid="agent-progress"], [data-testid="subagent-list"]')
      && !panel.innerText.includes('첫 요청 전용 단계');
  })()`, "B 제목 수락 후 이전 A의 계획·진행·완료된 하위 작업이 보이지 않음");
  await session.wait(currentSidebar + ".innerText.includes('두 번째 요청 전용 단계') && !" + currentSidebar + ".innerText.includes('첫 요청 전용 단계') && !" + currentSidebar + ".innerText.includes('preToolUse')", "B의 새 plan만 기본 사이드바에 갱신");
  await session.screenshot("sidebar-second-request");
  await session.wait("!document.querySelector('[data-testid=\"new-conversation\"]').disabled", "기본 사이드바 두 번째 요청 종료");
  await session.input("영문 Enter keyboard");
  await session.evaluate("document.querySelector('[data-testid=\"prompt-input\"]').focus()");
  await session.command("Input.dispatchKeyEvent", { type: "keyDown", key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, nativeVirtualKeyCode: 13 });
  await session.command("Input.dispatchKeyEvent", { type: "keyUp", key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, nativeVirtualKeyCode: 13 });
  await session.wait("document.querySelector('[data-testid=\"prompt-input\"]').value==='' && document.body.innerText.includes('영문 Enter keyboard')", "Electron 키보드 Enter 전송");
  await session.wait("!document.querySelector('[data-testid=\"new-conversation\"]')?.disabled", "키보드 전송 종료");
  await session.input("Shift 줄바꿈");
  await session.evaluate("(() => { const t=document.querySelector('[data-testid=\"prompt-input\"]'); t.focus(); t.setSelectionRange(t.value.length,t.value.length); })()");
  await session.command("Input.dispatchKeyEvent", { type: "keyDown", key: "Enter", code: "Enter", text: "\r", unmodifiedText: "\r", modifiers: 8, windowsVirtualKeyCode: 13, nativeVirtualKeyCode: 13 });
  await session.command("Input.dispatchKeyEvent", { type: "keyUp", key: "Enter", code: "Enter", text: "\r", unmodifiedText: "\r", modifiers: 8, windowsVirtualKeyCode: 13, nativeVirtualKeyCode: 13 });
  await session.wait("document.querySelector('[data-testid=\"prompt-input\"]').value==='Shift 줄바꿈\\n'", "Electron Shift+Enter 줄바꿈");
  await verifyImeEnter(session);
  await session.input("전송 실패 확인");
  await session.pressPrompt("Enter");
  await session.wait("document.querySelector('[data-testid=\"prompt-input\"]').value==='전송 실패 확인' && document.querySelector('.status')?.innerText.includes('합성 전송 실패')", "전송 실패 뒤 초안 보존과 오류 표시");
  await session.input("실시간 카드 확인");
  await session.evaluate("document.querySelector('.transcript').scrollTop=0; document.querySelector('.transcript').dispatchEvent(new Event('scroll'))");
  const started = Date.now();
  await session.pressPrompt("Enter");
  await session.toggleMonitor();
  await session.wait(panelState(false,true), "실시간 관측은 모니터링 페이지에서 확인");
  await session.wait("document.querySelector('[data-testid=working-status]')?.textContent.match(/Working.*[0-4]초/)", "후속 요청 경과 시간은 현재 턴에서 시작");
  await session.wait("Array.from(document.querySelectorAll('.command-card')).some(card=>card.querySelector('.command-summary')?.textContent==='printf live' && card.querySelector('.command-state')?.textContent.includes('실행 중') && card.querySelector('[data-testid=command-command-sample]'))", "실행 중 명령도 미리보기와 함께 진행 상태 표시");
  await session.wait("document.querySelector('[data-testid=\"activity-live-monitor\"]')?.innerText.includes('최근 통신 경고') && document.querySelector('[data-testid=\"activity-live-monitor\"]')?.innerText.includes('Native 연결됨') && !document.querySelector('.status')?.innerText.includes('연결 error')", "잘못된 JSON 경고와 살아 있는 연결·명령 스트리밍 구분");
  checks.push("요청 클릭→실시간 카드 관측 " + (Date.now() - started) + "ms (수신→반영 지연과 별개)");
  await session.wait("document.querySelector('.new-content') && document.querySelector('.transcript').scrollTop<2", "실시간 사건 중 과거 읽기 위치 유지");
  const failedLiveCard = "Array.from(document.querySelectorAll('.command-card.item-failed')).find(card=>card.querySelector('.command-summary')?.textContent==='printf live')";

  const livePreview = failedLiveCard + "?.querySelector('[data-testid=\"command-preview\"]')?.textContent";
  await session.wait(failedLiveCard + "?.dataset.expanded==='false' && !" + livePreview, "실패 종료 뒤 접힘 유지");
  await session.evaluate(failedLiveCard + "?.querySelector('[aria-expanded=false]').click()");
  await session.wait(failedLiveCard + "?.dataset.expanded==='true' && " + livePreview + "===Array.from({length:11},(_,i)=>'    [INFO] 실시간 출력 '+(i+1)).join('\\n')", "실패 카드에서 보관 출력 펼침");
  await session.wait("!document.querySelector('[data-testid=\"new-conversation\"]')?.disabled", "실시간 카드 턴 종료");
  await session.toggleMonitor();
  await session.wait(panelState(true, false), "실시간 관측 뒤 상세 닫기와 기본 사이드바 복원");
  await session.input("무활동 확인");
  await session.pressPrompt("Enter");
  await session.wait("document.querySelector('[data-testid=\"working-status\"]')?.innerText.includes('새 활동 대기')", "15초 무활동은 실패가 아닌 대기로 표시");
  await session.wait("!document.querySelector('[data-testid=\"new-conversation\"]')?.disabled", "무활동 턴 종료");
  await session.input("결과 미확인 확인");
  await session.pressPrompt("Enter");
  await session.wait("document.querySelector('[data-testid=\"turn-status\"][data-current-turn]')?.dataset.turn === 'unknown'", "알 수 없는 턴 종료의 상태 안내");
  await session.wait("!document.querySelector('[data-testid=\"new-conversation\"]')?.disabled", "결과 미확인 턴 종료");
  await session.evaluate("Array.from(document.querySelectorAll('.command-card')).find((card)=>card.querySelector('.command-summary')?.textContent==='printf live')?.scrollIntoView({block:'center'})");
  await session.screenshot("live-command");
  for (const [prompt, command, expected] of [
    ["명령 거절 확인", "printf declined", "거절"],
    ["턴 중단 확인", "printf unfinished", "턴 중단 · 명령 종료 미확인"]
  ]) {
    await session.input(prompt);
    await session.pressPrompt("Enter");
    await session.wait("Array.from(document.querySelectorAll('.command-card')).some((card)=>card.querySelector('.command-summary')?.textContent===" + JSON.stringify(command) + " && card.querySelector('.command-state')?.textContent.includes(" + JSON.stringify(expected) + "))", prompt + "은 실제 수신 상태를 표시");
    await session.wait("!document.querySelector('[data-testid=\"new-conversation\"]')?.disabled", prompt + " 턴 종료");
  }
  await session.input("같은 대화 후속 요청");
  await session.pressPrompt("Enter");
  await session.wait("document.body.innerText.includes('같은 대화에서 이어졌습니다.')", "재개 후 실제 turn 요청과 답변");
  await session.wait("!document.querySelector('[data-testid=\"new-conversation\"]')?.disabled", "후속 요청 최종 종료");
  await session.input("승인 확인");
  await session.pressPrompt("Enter");
  await session.wait("document.querySelector('[data-decision=\"accept\"]')", "Native 승인 대기 표시");
  await session.wait("document.querySelector('.status')?.innerText.includes('사용자 결정 대기')", "상태 표시줄의 승인 대기");
  await session.wait("document.querySelector('[data-testid=\"new-conversation\"]')?.disabled===true", "실행 중 대화 변경 차단");
  const busyProject = await session.evaluate("(async () => { const selected = await window.www.workspace(); try { await window.www.switchProject(selected, 'www'); return 'allowed'; } catch (error) { return String(error); } })()");
  if (typeof busyProject !== "string" || !busyProject.includes("실행 또는 승인")) throw Error("승인 중 프로젝트 전환이 보전되지 않았습니다: " + String(busyProject));
  await session.wait("document.querySelector('[data-decision=\"accept\"]')", "프로젝트 전환 거부 후 기존 승인 보전");
  await session.click('[data-decision="accept"]');
  await session.wait("!document.querySelector('[data-decision=\"accept\"]')", "승인 응답 왕복");
  await session.wait("!document.querySelector('[data-testid=\"new-conversation\"]')?.disabled && !document.querySelector('[data-testid=prompt-input][data-working=true]')", "승인 턴 실제 종료 뒤 다음 요청 허용");
  await verifyNativeBoundaries(session);
  await session.input("중단 확인");
  await session.pressPrompt("Enter");
  await session.wait("Array.from(document.querySelectorAll('[data-testid=\"user-request\"]')).at(-1)?.querySelector(':scope > div')?.textContent==='중단 확인' && document.querySelector('[data-testid=prompt-input][data-working=true]')", "현재 중단 요청의 실행 상태");
  await session.pressPrompt("Escape");
  await session.wait("document.querySelector('.status')?.innerText.includes('중단 확인')", "중단 최종 결과 확인");
  await session.wait("document.querySelector('[data-testid=\"turn-status\"][data-current-turn]')?.dataset.turn === 'interrupted'", "중단 턴의 상태 안내");
  await session.click('[data-testid="new-conversation"]');
  await session.wait("!document.querySelector('.chat-markdown h2')", "새 대화 이력 분리");
  await session.input("새 대화 시작\n" + "긴 첫 요청의 끝 위치 확인\n".repeat(50));
  await session.pressPrompt("Enter");
  await session.wait("document.querySelector('[data-testid=\"pending-user-request\"]')?.innerText.includes('요청을 보내는 중')", "새 스레드 생성 전 낙관적 접수 카드");
  const transcriptAtTail = `(() => {
    const node = document.querySelector('.transcript');
    return node.scrollTop > 0 && node.scrollHeight - node.clientHeight - node.scrollTop < 2;
  })()`;
  await session.wait(transcriptAtTail, "긴 첫 요청의 자동 끝 위치");
  const delayedScroll = await session.evaluate(`(() => {
    const transcript = document.querySelector('.transcript');
    const content = transcript.querySelector('.transcript-content');
    const previousTop = transcript.scrollTop;
    content.style.paddingBottom = '180px';
    const gap = transcript.scrollHeight - transcript.clientHeight - transcript.scrollTop;
    if (gap < 48 || transcript.scrollTop !== previousTop) return false;
    transcript.dispatchEvent(new Event('scroll'));
    return true;
  })()`);
  if (delayedScroll !== true) throw new Error("출력 증가 뒤 이전 자동 스크롤 위치의 이벤트를 재현하지 못했습니다.");
  await session.wait(transcriptAtTail, "늦은 자동 스크롤 이벤트 뒤에도 끝 위치 유지");
  await session.evaluate("document.querySelector('.transcript-content').style.removeProperty('padding-bottom')");
  await session.wait("document.body.innerText.includes('같은 대화에서 이어졌습니다.')", "새 Native 스레드 요청");
  await session.wait(transcriptAtTail, "긴 첫 요청이 실제 이력과 답변으로 바뀐 뒤 최신 따라가기");
  await session.screenshot("new-chat");
  await session.terminate();
  session = await start(2);
  await session.click(a);
  await session.wait("document.body.innerText.includes('같은 대화 후속 요청')", "앱 재시작 뒤 Native 저장 이력 재열기");
  await session.screenshot("restart-chat");
  await session.wait("(async () => { const selected = await window.www.workspace(); const state = await window.www.activityResources(selected); return state?.observations.length > 0 && state.storage === 'saved' && state.revision === state.durableRevision; })()", "재시작 뒤 실제 대화 원장과 마지막 저장 revision 복원", 20_000, true);
  const beforeA   = object(await session.evaluate("(async () => { const selected = await window.www.workspace(); return { selected, resources: await window.www.activityResources(selected) }; })()")) ;
  const selectedA = object(beforeA.selected)                                                                                                                                                           ;
  const rowsA     = object(beforeA.resources).observations                                                                                                                                             ;
  if (!Array.isArray(rowsA)) throw Error("프로젝트 A의 관측 배열이 없습니다.");
  const idsA      = rowsA.map((row) => String(object(row).id)).sort()                                   ;
  const favoriteA = `button[aria-label=${JSON.stringify(path.basename(workspace) + " 즐겨찾기 추가")}]` ;
  await session.click('[data-testid="view-page-nav"]');
  await session.wait("document.querySelector('.home-sidebar')", "즐겨찾기 조작을 위한 프로젝트 목록");
  await session.evaluate("document.querySelector(" + JSON.stringify(favoriteA) + ").focus()");
  await session.wait("document.activeElement===document.querySelector(" + JSON.stringify(favoriteA) + ")", "접근 가능한 이름으로 프로젝트 즐겨찾기 키보드 초점 접근");
  await session.command("Input.dispatchKeyEvent", { type: "keyDown", key: "Enter", code: "Enter", text: "\r", unmodifiedText: "\r", windowsVirtualKeyCode: 13, nativeVirtualKeyCode: 13 });
  await session.command("Input.dispatchKeyEvent", { type: "keyUp", key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, nativeVirtualKeyCode: 13 });
  await session.wait("(async () => { const selected = await window.www.workspace(); const projects = await window.www.listProjects(selected); return projects.some(project => project.workspaceKey === selected.workspaceKey && project.favorite); })()", "실제 즐겨찾기 저장");
  await session.terminate();
  const workspaceB = path.join(directory, "workspace-b-아주 긴 한국어 프로젝트 이름과 경계 확인");
  await fs.mkdir(workspaceB);
  await seedProbeProjects(root, profile, [workspaceB]);
  session = await start(3, workspaceB);
  await session.command("Emulation.setDeviceMetricsOverride", { width: 860, height: 680, deviceScaleFactor: 1, mobile: false });
  await session.measureNavigation("긴 한국어 프로젝트 860×680");
  await session.screenshot("project-navigation-narrow");
  await session.command("Emulation.setDeviceMetricsOverride", { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
  const projectIdA = "probe-" + path.basename(workspace)  ;
  const projectIdB = "probe-" + path.basename(workspaceB) ;
  await session.wait(`(async () => {
    const selected = await window.www.workspace();
    const projects = await window.www.listProjects(selected);
    const a = projects.find(project => project.projectId === ${JSON.stringify(projectIdA)});
    const b = projects.find(project => project.projectId === ${JSON.stringify(projectIdB)});
    return a?.path === ${JSON.stringify(workspace)} && a.favorite && b?.path === ${JSON.stringify(workspaceB)} && b.workspaceKey === selected.workspaceKey;
  })()`, "다른 프로젝트로 재시작한 뒤 등록 목록과 경로·즐겨찾기 복원");
  await session.click(a);
  await session.wait("(async () => { const selected = await window.www.workspace(); const state = await window.www.activityResources(selected); return state?.scope.threadId === 'history-a' && state.observations.length > 0; })()", "같은 thread 문자열의 프로젝트 B 관측 복원", 20_000, true);
  const beforeB   = object(await session.evaluate("(async () => { const selected = await window.www.workspace(); return { selected, resources: await window.www.activityResources(selected) }; })()")) ;
  const selectedB = object(beforeB.selected)                                                                                                                                                           ;
  const rowsB     = object(beforeB.resources).observations                                                                                                                                             ;
  if (!Array.isArray(rowsB) || selectedB.workspaceKey === selectedA.workspaceKey) throw Error("다른 실제 프로젝트 경계가 합쳐졌습니다.");
  const idsB = rowsB.map((row) => String(object(row).id)).sort();
  if (idsB.some((id) => idsA.includes(id))) throw Error("서로 다른 프로젝트의 관측 ID가 섞였습니다.");
  const staleBefore  = await fs.readFile(path.join(workspaceB, "fixture-calls.jsonl"), "utf8")                                                                                                                                                  ;
  const staleProject = await session.evaluate("(async () => { try { await window.www.startTurn(" + JSON.stringify(selectedA) + ", 'history-a', 'stale-project-must-not-run'); return 'allowed'; } catch(error) { return String(error); } })()") ;
  const staleAfter   = await fs.readFile(path.join(workspaceB, "fixture-calls.jsonl"), "utf8")                                                                                                                                                  ;
  if (typeof staleProject !== "string" || !["프로젝트 선택이 변경", "세션을 찾을 수 없습니다"].some(message => staleProject.includes(message)) || staleAfter.slice(staleBefore.length).includes("stale-project-must-not-run")) throw Error("이전 프로세스·프로젝트 요청이 Native에 차단되지 않았습니다: " + String(staleProject));
  const nativeCallsB         = path.join(workspaceB, "fixture-calls.jsonl")                                                                                                                           ;
  const initializations      = async () => (await fs.readFile(nativeCallsB, "utf8")).trim().split("\n").map((line) => object(JSON.parse(line))).filter((call) => call.method === "initialize").length ;
  const ownerInitializations = await initializations()                                                                                                                                                ;
  const secondaryEnv         = { ...process.env }                                                                                                                                                     ;
  delete secondaryEnv.ELECTRON_RUN_AS_NODE;
  const secondary = spawn(path.join(root, "node_modules/electron/dist/Electron.app/Contents/MacOS/Electron"), [root, "--user-data-dir=" + profile], {
    cwd: root, stdio: "ignore", env: { ...secondaryEnv, WWW_PROBE_PATH: path.join(directory, "secondary-disabled-probe.json"), WWW_NATIVE_PROBE: "1", WWW_PROBE_WORKSPACE: workspaceB, WWW_CODEX_BIN: path.join(root, "test/fixtures/chat-ui-app-server.ts"), WWW_PROBE_NATIVE_REPORTS: "0" }
  });
  const secondaryExit = await Promise.race([new Promise<number | null>((resolve, reject) => { secondary.once("error", reject); secondary.once("close", resolve); }), pause(5000).then(() => null)]);
  if (secondaryExit !== 0) { await stopVerificationApp(secondary); throw Error("비소유 Electron main이 정상 종료하지 않았습니다: " + secondaryExit); }
  if (await initializations() !== ownerInitializations) throw Error("비소유 main이 두 번째 Native를 시작했습니다.");
  const switchA = `[data-project-id=${JSON.stringify(projectIdA)}] .home-project-entry` ;
  const switchB = `[data-project-id=${JSON.stringify(projectIdB)}] .home-project-entry` ;
  const switchProject = async (selector: string, key: unknown, label: string) => {
    await session!.click('[data-testid="view-page-nav"]');
    await session!.wait("document.querySelector('.home-sidebar')", label + " 프로젝트 목록");
    await session!.click(selector);
    await session!.wait("document.querySelector('[data-testid=\"target-dashboard\"]')?.checkVisibility() && !document.querySelector('.home-sidebar') && window.www.workspace().then(s=>s.workspaceKey===" + JSON.stringify(key) + ")", label + " 대시보드");
    await session!.click('[data-testid="chat-nav"]');
    await session!.wait("document.querySelector('[data-testid=\"conversation-item\"][data-thread-id=\"history-a\"]')?.matches(':enabled')", label + " 대화 목록 활성화");
  };
  await session.input("프로젝트 B만의 초안");
  await switchProject(switchA, selectedA.workspaceKey, "실제 프로젝트 전환과 대화 목록 재연결");
  await session.click(a);
  await session.wait("document.body.innerText.includes('같은 대화 후속 요청')", "프로젝트 A의 원래 Native 대화 재연결");
  const afterA = object(await session.evaluate("(async () => { const selected = await window.www.workspace(); return await window.www.activityResources(selected); })()"));
  if (!Array.isArray(afterA.observations) || JSON.stringify(afterA.observations.map((row) => String(object(row).id)).sort()) !== JSON.stringify(idsA)) throw Error("전환 뒤 프로젝트 A의 누적 ID가 유실되거나 중복됐습니다.");
  if (await session.evaluate("document.querySelector('[data-testid=\"prompt-input\"]').value") === "프로젝트 B만의 초안") throw Error("다른 프로젝트의 동일 thread에 초안이 섞였습니다.");
  await session.input("프로젝트 A만의 초안");
  await switchProject(switchB, selectedB.workspaceKey, "프로젝트 B 복귀");
  await session.click(a);
  await session.wait("document.querySelector('[data-testid=\"prompt-input\"]').value === '프로젝트 B만의 초안'", "동일 thread 문자열의 프로젝트별 초안 격리·복원");
  await session.screenshot("project-isolation");
  const projectEvidence = { workspaceA: selectedA.workspaceKey, workspaceB: selectedB.workspaceKey, threadId: "history-a", observationIdsA: idsA, observationIdsB: idsB, staleRequestRejected: true, secondaryExit, duplicateNativeStarted: false, favoritesRestored: true, draftsIsolated: true };
  await fs.writeFile(path.join(directory, "project-isolation.json"), JSON.stringify(projectEvidence, null, 2));
  checks.push("서로 다른 프로젝트의 동일 thread 관측·초안 격리", "재시작 후 즐겨찾기·누적 원장 복원", "동일 userData의 두 번째 main은 Native 시작 없이 종료", "이전 선택 요청과 승인 중 프로젝트 전환 차단");
  const ledgerFile      = path.join(profile, "activity-v1", String(selectedB.workspaceKey), createHash("sha256").update("history-a").digest("hex") + ".json") ;
  const preservedLedger = ledgerFile + ".probe-preserved"                                                                                                     ;
  await fs.rename(ledgerFile, preservedLedger);
  await fs.mkdir(ledgerFile);
  try {
    await session.input("원장 저장 실패 확인");
    await session.pressPrompt("Enter");
    await session.wait("(async()=>{const selected=await window.www.workspace();const state=await window.www.activityResources(selected);return state?.storage==='volatile' && state.revision>state.durableRevision && !document.querySelector('[data-testid=\"new-conversation\"]').disabled;})()", "격리 profile 실제 파일 경로 방해로 원장 저장 실패와 미확정 revision 재현", 20_000, true);
    await switchProject(switchA, selectedA.workspaceKey, "저장 실패 뒤 A 전환");
    await session.wait("document.querySelector('.project-storage-warning')?.textContent.includes('workspace-b')", "다른 프로젝트로 전환해도 이전 B의 저장 미확정 경고 보전");
    const failureStillBelongsToB = "(()=>{const node=document.querySelector('.project-storage-warning');if(!node?.hasAttribute('data-failed-scopes'))return false;const scopes=JSON.parse(node.getAttribute('data-failed-scopes'));return Array.isArray(scopes)&&scopes.length===1&&scopes[0].workspaceKey===" + JSON.stringify(selectedB.workspaceKey) + "&&scopes[0].threadId==='history-a';})()";
    await session.wait(failureStillBelongsToB, "전체 flush의 실제 실패 scope B만 진단하고 정상 A로 귀속하지 않음");
    await session.wait("(async()=>{const selected=await window.www.workspace();return selected.workspaceKey===" + JSON.stringify(selectedA.workspaceKey) + " && await window.www.activityResources(selected)===null;})()", "이전 저장 경고를 새 프로젝트의 원장 데이터로 수용하지 않음", 20_000, true);
    await session.click('[data-testid="view-page-nav"]');
    await session.wait("document.querySelector('.home-sidebar') && " + failureStillBelongsToB, "전체 보기에서도 실제 실패 scope 진단 유지");
    await session.screenshot("project-storage-warning");
    await session.click(switchB);
    await session.wait("document.querySelector('[data-testid=\"target-dashboard\"]') && " + failureStillBelongsToB, "B 실패 후 정상 A에서 다시 전환해도 A를 실패 대상으로 덮지 않음");
    await session.click('[data-testid="chat-nav"]');
    await session.wait("(async()=>{const selected=await window.www.workspace();return selected.workspaceKey===" + JSON.stringify(selectedB.workspaceKey) + " && await window.www.activityResources(selected)===null;})()", "미선택 실패 thread의 경고와 새 빈 대화 리소스는 왕복 뒤에도 분리", 20_000, true);
    await session.screenshot("project-storage-warning-roundtrip");
  } finally {
    await fs.rmdir(ledgerFile);
    await fs.rename(preservedLedger, ledgerFile);
  }
  await session.terminate();
  session = null;
  const calls    = (await fs.readFile(path.join(workspace, "fixture-calls.jsonl"), "utf8")).trim().split("\n").map((line) => object(JSON.parse(line))) ;
  const resumed  = calls.some((call) => call.method === "thread/resume" && object(call.params).threadId === "history-a")                               ;
  const followed = calls.some((call) => call.method === "turn/start" && object(call.params).threadId === "history-a")                                  ;
  if (!resumed || !followed) throw Error("동일 Native thread 요청 근거가 없습니다.");
  const summary = { result: "passed", evidence: path.relative(root, directory), coverage: "실제 Electron DOM·preload IPC·stdio·합성 Native 원장·앱 재시작. 창 크기 검사는 CDP renderer viewport이며 폭 999px 이하는 실제 Native 최소 창보다 작은 합성 viewport다. 실제 모델·Windows·실제 한국어 IME는 미검증.", checks, metrics, sameNativeThread: true };
  await fs.writeFile(path.join(directory, "summary.json"), JSON.stringify(summary, null, 2));
  console.log(JSON.stringify(summary));
} catch (error) {
  if (linkServer) { await new Promise<void>(resolve => linkServer!.close(() => resolve())); linkServer = null; }
  await fs.writeFile(path.join(directory, "partial-checks.json"), JSON.stringify(checks, null, 2));
  await fs.writeFile(path.join(directory, "partial-metrics.json"), JSON.stringify(metrics, null, 2));
  if (session) {
    try {
      await session.screenshot("failure-screen");
      await fs.writeFile(path.join(directory, "failure-dom.txt"), String(await session.evaluate("document.body.innerText")));
    } catch {}
  }
  await session?.terminate();
  await fs.writeFile(path.join(directory, "failure.txt"), String(error));
  console.error(String(error) + "\n증거: " + directory);
  process.exitCode = 1;
}

}

await verifyChat();
await cleanVerificationCaches(directory);
