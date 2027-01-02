import { spawn, type ChildProcess } from "node:child_process";
import { promises as fs } from "node:fs";
import { createHash } from "node:crypto";
import { createServer } from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { DatabaseSync } from "node:sqlite";
import { writeArchitecture } from "./generate-architecture.ts";
import { parseWorkflowStatechart, type StatechartModel } from "./workflow/statechart.ts";
import { openWork, verifyWork } from "./workflow/work.ts";
import { finishWorkReport } from "./workflow/report-lifecycle.ts";
import { seedProbeProjects } from "./verification/project-catalog-fixture.ts";

type Data = Record<string, unknown>;
function isObject(value: unknown): value is Data { return value !== null && typeof value === "object" && !Array.isArray(value); }
function object(value: unknown): Data { return isObject(value) ? value : {}; }

const root                         = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")        ;
const evidence                     = path.join(root, ".www/evidence")                                       ;
await fs.mkdir(evidence, { recursive: true });
const directory                    = await fs.mkdtemp(path.join(evidence, "architecture-"))                  ;
const checks : string[]            = []                                                                      ;
const pause                        = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)) ;
let child    : ChildProcess | null = null                                                                    ;
let socket   : WebSocket | null    = null                                                                    ;

async function prepareWorkEvidence(workspace: string) {
  await fs.mkdir(path.join(workspace, "docs/work"), { recursive: true });
  await fs.mkdir(path.join(workspace, "agents/www"), { recursive: true });
  await fs.copyFile(path.join(root, "agents/www/review-policy.json"), path.join(workspace, "agents/www/review-policy.json"));
  await fs.writeFile(path.join(workspace, "docs/work/INDEX.md"), "# 작업 목차\n");
  const input = path.join(workspace, "source.txt");
  await fs.writeFile(input, "검증 대상 원문\n");
  const command = process.execPath ;
  const args    = ["--version"]    ;
  const { record } = await openWork({
    repo: workspace, role: "www-dev", direct: true, requestId: "architecture-stale-work",
    request: "상태도에서 오래된 검증과 보고서를 읽는지 확인한다.",
    decision: { intent: "verify", area: "Home", title: "상태도 오래된 검증", criteria: [{ id: "EVIDENCE", description: "현재 기술 입력을 검사한다." }] },
    inputs: ["source.txt"], approval: { verifierCommands: [JSON.stringify([command, ...args])] },
  });
  const workId  = record.id                                                                                ;
  const attempt = await verifyWork({ repo: workspace, workId, command, args, criterionIds: ["EVIDENCE"] }) ;
  if (attempt.result !== "passed") throw Error("오래된 근거를 만들기 위한 기준 검증 실패");
  await finishWorkReport({ repo: workspace, workId, narrative: {
    summary: "변경 전 입력을 확인한 시험 보고서다.",
    before: "원본 입력이다.", after: "검증을 실행했다.", changes: [], decisions: [],
    limitations: ["상태도 동작을 확인하기 위한 시험 데이터다."], next: [],
  } });
  await fs.writeFile(input, "검증 뒤 교체한 원문\n");

  const failureArgs = ["-e", "process.exit(7)"];
  const failedWork = await openWork({
    repo: workspace, role: "www-dev", direct: true, requestId: "architecture-failed-work",
    request: "상태도에서 실제 검증 실패와 완료 거부를 확인한다.",
    decision: { intent: "verify", area: "Home", title: "상태도 실패한 검증", criteria: [{ id: "EVIDENCE", description: "현재 기술 입력을 검사한다." }] },
    inputs: ["source.txt"], approval: { verifierCommands: [JSON.stringify([command, ...failureArgs])] },
  });
  const failure = await verifyWork({
    repo: workspace, workId: failedWork.record.id, command, args: failureArgs, criterionIds: ["EVIDENCE"],
  });
  if (failure.result !== "failed" || failure.exitCode !== 7) throw Error("실패 사례의 실제 검사 종료 코드가 7이 아닙니다.");
  return { staleWorkId: workId, failedWorkId: failedWork.record.id };
}

async function freePort(): Promise<number> {
  const server = createServer();
  await new Promise<void>((resolve, reject) => { server.once("error", reject); server.listen(0, "127.0.0.1", resolve); });
  const address = server.address();
  if (!address || typeof address === "string") throw Error("검사용 포트가 없습니다.");
  await new Promise<void>((resolve) => server.close(() => resolve()));
  return address.port;
}

const checkViolation = process.argv.includes("--statechart-violation");

async function prepareViolationApp(model: StatechartModel, structureIds: string[]): Promise<string> {
  const changed = structuredClone(model);

  const completion = changed.transitions.find(transition => transition.id === "transition.complete");
  if (!completion || !completion.guards.includes("rule.criteria-current")) throw Error("F14 시험의 완료 전이와 조건이 없습니다.");
  completion.guards = completion.guards.filter(guard => guard !== "rule.criteria-current");
  try {
    parseWorkflowStatechart(changed, structureIds);
    throw Error("F14 변형이 모델 검사를 통과했습니다.");
  } catch (error) {
    if (!(error instanceof Error) || !error.message.includes("완료 전이의 현재성 조건 누락 transition.complete")
      || !error.message.includes("반례: 검증 통과 → 대상 소스 변경 → 완료 요청")) throw error;
    checks.push("F14 변형을 공식 상태도 검사가 반례와 함께 거부");
  }

  changed.transitions.push({
    ...completion,
    id: "transition.injected-complete",
    event: "변형 모델의 추가 완료 전이",
    effect: "번들 변형에서 정의한 완료 효과",
  });

  const fixtureRoot = path.join(directory, "violation-app");
  await fs.mkdir(fixtureRoot);
  await fs.copyFile(path.join(root, "package.json"), path.join(fixtureRoot, "package.json"));
  await fs.cp(path.join(root, "dist"), path.join(fixtureRoot, "dist"), { recursive: true });
  const { id, structureId, ...payload } = changed;
  const digest = createHash("sha256").update(JSON.stringify(changed)).digest("hex");
  const database = new DatabaseSync(path.join(fixtureRoot, "dist/projects.sqlite3"));
  try {
    database.exec("BEGIN IMMEDIATE");
    const current = database.prepare("SELECT snapshot_id FROM node_map_current WHERE project_id='www'").get();
    if (!current) throw Error("F14 시험용 게시 WWW 지도가 없습니다.");
    const body = database.prepare("UPDATE www_map_statecharts SET model_json=? WHERE snapshot_id=? AND model_id=? AND owner_node_key=?")
      .run(JSON.stringify(payload), current.snapshot_id, id, structureId);
    const metadata = database.prepare("UPDATE www_map_metadata SET statechart_metadata_json=json_set(statechart_metadata_json,'$.modelDigest',?) WHERE snapshot_id=?")
      .run(digest, current.snapshot_id);
    if (body.changes !== 1 || metadata.changes !== 1) throw Error("F14 시험의 SQLite 모델이나 식별값을 바꾸지 못했습니다.");
    database.exec("COMMIT");
  } finally { database.close(); }
  return fixtureRoot;
}

verification: try {
  const snapshot = writeArchitecture(root, true);
  checks.push(`현재 소스 snapshot 일치: ${snapshot.digest}`);
  const profile = path.join(directory, "profile");
  await fs.mkdir(profile);
  const profileDatabase = path.join(profile, "projects.sqlite3");
  await fs.copyFile(path.join(root, "dist/projects.sqlite3"), profileDatabase);
  const ftaProfile = new DatabaseSync(profileDatabase);
  const localFta = "probe-user-fta";
  try {
    ftaProfile.exec("DELETE FROM node_map_current WHERE project_id='www'");
    ftaProfile.exec("INSERT INTO projects(project_id,group_id,display_name,sort_order) VALUES ('fta-origin','rpa','FTA원산지',1)");
    if (ftaProfile.prepare("SELECT 1 FROM node_map_snapshots WHERE project_id='fta-origin'").get()) {
      throw Error("배포 DB에 기기별 FTA 지도가 포함되어 있습니다.");
    }
    const { lastInsertRowid } = ftaProfile.prepare(
      "INSERT INTO node_map_snapshots(project_id,digest,captured_at) VALUES('fta-origin',?,?)"
    ).run(localFta, new Date().toISOString());
    ftaProfile.prepare("INSERT INTO node_map_nodes(snapshot_id,node_key,kind,name,position) VALUES(?,'p1','process','프로필 전용 프로세스',0)").run(lastInsertRowid);
    ftaProfile.prepare("INSERT INTO node_map_current(project_id,snapshot_id) VALUES('fta-origin',?)").run(lastInsertRowid);
  } finally { ftaProfile.close(); }
  const workspace   = path.join(directory, "workspace") ;
  const alternateMonitorWorkspace = path.join(directory, "alternate-monitor");
  await fs.mkdir(alternateMonitorWorkspace);
  const { staleWorkId, failedWorkId } = await prepareWorkEvidence(workspace);
  await seedProbeProjects(root, profile, [workspace, alternateMonitorWorkspace]);
  const developmentModel = snapshot.structure.statecharts?.models.find(model => model.structureId === "arch.development.records.state");
  if (checkViolation && !developmentModel) throw Error("F14 시험할 개발 작업 상태도가 없습니다.");
  const appRoot = checkViolation && developmentModel
    ? await prepareViolationApp(developmentModel, snapshot.structure.nodes.map(node => node.id))
    : root;
  const port        = await freePort()                  ;

  const env         = { ...process.env }                ;
  for (const key of ["ELECTRON_RUN_AS_NODE", "WWW_PROBE_ACTIVITY", "WWW_PROBE_REPORTS", "WWW_PROBE_NATIVE_REPORTS", "WWW_PROBE_DEVELOPMENT_WORK_ID"]) delete env[key];
  const binary = process.platform === "darwin" ? path.join(root, "node_modules/electron/dist/Electron.app/Contents/MacOS/Electron") : path.join(root, "node_modules/electron/dist", process.platform === "win32" ? "electron.exe" : "electron") ;
  const output = await fs.open(path.join(directory, "electron.log"), "w")                                                                                                                                                                       ;
  try {
    child = spawn(binary, [appRoot, `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`], {
      cwd: root, stdio: ["ignore", output.fd, output.fd],
      env: { ...env, WWW_PROBE_PATH: path.join(directory, "disabled-probe.json"), WWW_NATIVE_PROBE: "1", WWW_PROBE_WORKSPACE: workspace, WWW_CODEX_BIN: path.join(root, "test/fixtures/sessions-app-server.ts"), WWW_SESSION_FIXTURE_DIR: directory },
    });
    let spawnError: Error | null = null;
    child.once("error", (error) => { spawnError = error; });
    const deadline = Date.now() + 25_000 ;
    let endpoint   = ""                  ;
    while (!endpoint && Date.now() < deadline) {
      if (spawnError) throw spawnError;
      if (child.exitCode !== null) throw Error(`Electron 조기 종료: ${child.exitCode}`);
      try {
        const targets: unknown = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
        if (Array.isArray(targets)) {
          const target = targets.map(object).find((item) => item.type === "page");
          if (target && typeof target.webSocketDebuggerUrl === "string") endpoint = target.webSocketDebuggerUrl;
        }
      } catch {}
      if (!endpoint) await pause(60);
    }
    if (!endpoint) throw Error("Electron debugger 연결 시간 초과");
    const ws = new WebSocket(endpoint);
    socket = ws;
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(Error("debugger WebSocket 연결 시간 초과")), 12_000);
      ws.addEventListener("open", () => { clearTimeout(timer); resolve(); }, { once: true });
      ws.addEventListener("error", () => { clearTimeout(timer); reject(Error("debugger WebSocket 오류")); }, { once: true });
    });
    let nextId    = 0                                                                                                                      ;
    const pending = new Map<number, { resolve(value: unknown): void; reject(error: Error): void; timer: ReturnType<typeof setTimeout> }>() ;
    ws.addEventListener("message", (event) => {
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
      const timer = setTimeout(() => { pending.delete(id); reject(Error(`CDP 시간 초과: ${method}`)); }, 12_000) ;
      pending.set(id, { resolve, reject, timer });
      ws.send(JSON.stringify({ id, method, params }));
    });
    const evaluate = async (expression: string): Promise<unknown> => {
      const result = object(await command("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true, userGesture: true }));
      if (result.exceptionDetails) throw Error(JSON.stringify(result.exceptionDetails));
      return object(result.result).value;
    };
    const assert = async (expression: string, label: string) => {
      const until = Date.now() + 10_000;
      while (Date.now() < until) {
        if (await evaluate(`(async()=>Boolean(await (${expression})))()`)) { checks.push(label); return; }
        await pause(40);
      }
      const state = await evaluate(`({
        view: [...document.querySelectorAll(".dashboard-shell")].map(node=>({test:node.dataset.testid,hidden:node.hidden})),
        projects:[...document.querySelectorAll(".home-project-entry")].map(node=>({name:node.textContent,test:node.dataset.testid,disabled:node.disabled})),
        alert:document.querySelector('[role="alert"]')?.textContent
      })`);
      throw Error(`화면 조건 실패: ${label} / ${JSON.stringify(state)}`);
    };
    const click = async (selector: string) => {
      const point = object(await evaluate(`(() => { const node=document.querySelector(${JSON.stringify(selector)}); if(!node) throw Error('클릭 대상 없음'); node.scrollIntoView({block:'center',inline:'center'}); const r=node.getBoundingClientRect(); return {x:r.left+r.width/2,y:r.top+r.height/2}; })()`));
      if (typeof point.x !== 'number' || typeof point.y !== 'number') throw Error('클릭 좌표 누락');
      await command('Input.dispatchMouseEvent', { type: 'mousePressed', x: point.x, y: point.y, button: 'left', buttons: 1, clickCount: 1 });
      await command('Input.dispatchMouseEvent', { type: 'mouseReleased', x: point.x, y: point.y, button: 'left', buttons: 0, clickCount: 1 });
      await pause(80);
    };
    const search = async (value: string) => {
      await evaluate(`(() => { const input=document.querySelector('.blueprint-work input'); const setter=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set; setter.call(input,${JSON.stringify(value)}); input.dispatchEvent(new Event('input',{bubbles:true})); })()`);
      await pause(80);
    };
    const key = async (value: string, code = value, modifiers = 0) => {
      const specialKeys = new Map<string, number>([
        ['Enter', 13],
        [' ', 32],
        ['Tab', 9],
        ['Escape', 27],
        ['ArrowDown', 40],
        ['ArrowUp', 38],
        ['ArrowLeft', 37],
        ['ArrowRight', 39],
        ['Backspace', 8],
      ]);
      const windowsVirtualKeyCode = specialKeys.get(value) ?? (value.length === 1 ? value.toUpperCase().charCodeAt(0) : 0);

      const text = modifiers & 7 ? "" : value === "Enter" ? "\r" : value.length === 1 ? value : "";

      await command("Input.dispatchKeyEvent", { type: "keyDown", key: value, code, windowsVirtualKeyCode, modifiers, text });
      await command("Input.dispatchKeyEvent", { type: "keyUp", key: value, code, windowsVirtualKeyCode, modifiers });
      await pause(50);
    };
    const capture = async (name: string) => {
      const result = object(await command("Page.captureScreenshot", { format: "png" }));
      if (typeof result.data !== "string") throw Error("화면 캡처 데이터가 없습니다.");
      await fs.writeFile(path.join(directory, `${name}.png`), Buffer.from(result.data, "base64"));
    };
    await command("Emulation.setFocusEmulationEnabled", { enabled: true });
    await assert("document.querySelector('[data-testid=workbench-start]') && document.querySelector('[data-testid=global-dashboard-nav]')", "시작 화면과 전체 대시보드 버튼 준비");
    await evaluate("document.querySelector('[data-testid=global-dashboard-nav]').click()");
    await assert("(()=>{const b=document.querySelector('[data-testid=open-current-workspace]');return document.querySelector('[data-testid=view-page]') && b && !b.disabled && b.getBoundingClientRect().width>0})()", "전체 보기와 현재 프로젝트 활성 버튼 준비");
    const homeEntry = await evaluate("(async()=>{const b=document.querySelector('[data-testid=open-current-workspace]');return {label:b.textContent,disabled:b.disabled,rect:b.getBoundingClientRect().toJSON(),workspace:await window.www.workspace()}})()");
    await fs.writeFile(path.join(directory, "home-entry.json"), JSON.stringify(homeEntry, null, 2));
    await assert("!document.querySelector('[data-project-id=fta-origin], [data-testid=fta-map-saved]')", "이전 프로필의 FTA는 프로젝트 탐색에서 제외");
    await click('[data-testid="open-current-workspace"]');
    await assert("document.querySelector('[data-testid=target-dashboard]:not([hidden])')", "현재 프로젝트 대시보드 진입");
    await click('[data-testid="sidebar-toggle"]');
    await click('[data-testid="ecosystem-nav"]');
    await command('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
    await assert("document.querySelector('[data-testid=system-map]')?.getBoundingClientRect().width>0 && document.querySelectorAll('[data-testid^=system-question-]').length===5", "Node Map에서 시스템 구조와 핵심 질문 다섯 개로 시작");
    await command("Emulation.setDeviceMetricsOverride", { width: 1040, height: 680, deviceScaleFactor: 1, mobile: false });
    const agentButton = '.workspace-agent-toggle';
    const mapWidth = await evaluate("document.querySelector('.ecosystem-shell').getBoundingClientRect().width");
    await assert("getComputedStyle(document.querySelector('.workspace-agent-rail')).position==='absolute' && document.querySelector('.workspace-agent-toggle')?.getAttribute('aria-expanded')==='false'", "좁은 Node Map의 Agent 버튼에는 전용 열이 없음");
    await evaluate("document.querySelector('.workspace-agent-toggle').focus()");
    await key("Enter");
    await assert("document.querySelector('.agent-sidebar')?.checkVisibility() && document.activeElement?.matches('.workspace-agent-toggle[aria-expanded=true]')", "Node Map 키보드로 Agent 열기와 포커스 유지");
    await click(agentButton);
    await assert(`!document.querySelector('.agent-sidebar')?.checkVisibility() && document.querySelector('.ecosystem-shell').getBoundingClientRect().width===${JSON.stringify(mapWidth)}`, "Node Map에서 Agent를 닫아 본문 폭 다시 확인");
    await command("Emulation.setDeviceMetricsOverride", { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
    await click('[data-testid=code-map-tab]');
    await assert("document.querySelector('.code-map')?.textContent.includes('정적 모듈 참조')", "파일 지도 분석 범위와 정적 참조 안내");
    await evaluate("document.querySelectorAll('.code-map-tree details').forEach(e => e.open = true)");
    await click('[data-file-path="src/ecosystem/renderer/system-map.tsx"]');
    await assert("document.querySelector('[data-testid=code-map-selected]')?.textContent === 'src/ecosystem/renderer/system-map.tsx' && document.querySelector('.code-map-detail')?.textContent.includes('src/ecosystem/model/architecture-tree.ts') && document.querySelector('.code-map-detail')?.textContent.includes('타입 전용')", "파일 전체 경로와 타입 전용 참조");
    await click('.code-map-reference button');
    await assert("document.querySelector('[aria-label=\"이 파일을 참조하는 파일\"]')?.textContent.includes('src/ecosystem/renderer/system-map.tsx')", "대상 파일에서 들어오는 참조 확인");
    await click('[data-testid=system-map-tab]');
    await click('[data-testid="architecture-tab"]');
    await assert("document.querySelector('.blueprint-work')?.getBoundingClientRect().width>0", "기능·책임 지도로 전환");
    if (checkViolation) {
      await click('[data-testid="architecture-workflow-locate"]');
      await assert(`(() => {
        const status = document.querySelector('[data-testid=workflow-statechart-model-status]');
        const evidence = document.querySelector('[data-testid=workflow-evidence-status]');
        return status?.dataset.status === 'violation' && status.textContent.includes('모델 위반 발견')
          && status.textContent.includes('transition.complete') && status.textContent.includes('rule.criteria-current')
          && evidence?.dataset.status === 'missing';
      })()`, "F14 모델 위반의 전이와 누락 조건을 작업 실행 근거와 구별");
      await evaluate("document.querySelector('[data-testid=workflow-statechart-model-status]').scrollIntoView({block:'start'})");
      await capture("statechart-model-violation");
      await click('[data-transition-id="transition.complete"]');
      await assert(`(() => {
        const transition = document.querySelector('[data-testid=workflow-statechart-transition]');
        const guards = transition?.querySelector('[aria-label="전이 조건과 규칙"]');
        return transition?.textContent.includes('번들 스냅샷의 조건과 규칙')
          && guards?.textContent.includes('rule.report-current') && !guards.textContent.includes('rule.criteria-current');
      })()`, "완료 전이 상세는 번들에 실제 있는 조건을 표시하고 빠진 조건은 표시하지 않음");
      await capture("statechart-violation-transition");
      await click('[data-transition-id="transition.injected-complete"]');
      await assert(`(() => {
        const status = document.querySelector('[data-testid=workflow-statechart-model-status]');
        const detail = document.querySelector('[data-testid=workflow-statechart-transition]');
        return status?.textContent.includes('transition.injected-complete')
          && detail?.textContent.includes('transition.injected-complete')
          && detail.textContent.includes('번들 변형에서 정의한 완료 효과');
      })()`, "번들에 추가된 위반 전이도 목록에서 선택해 실제 효과를 확인");
      await capture("statechart-violation-injected-transition");
      await click('.workflow-counterexamples details summary');
      await assert("document.querySelector('.workflow-counterexamples details')?.open && document.querySelector('.workflow-counterexamples details')?.textContent.includes('rule.criteria-current')", "F14 위반에 연결된 반례를 펼쳐 확인");
      await capture("statechart-violation-counterexample");
      const result = { result: "passed", checks, evidence: path.relative(root, directory), coverage: "격리 F14 모델 변형의 실제 Electron 표시" };
      await fs.writeFile(path.join(directory, "result.json"), JSON.stringify(result, null, 2) + "\n");
      console.log(JSON.stringify(result));
      break verification;
    }
    const rootId       = snapshot.structure.rootId                                                                                        ;
    const rootChildren = snapshot.structure.nodes.filter((entry) => entry.parent === rootId).map((entry) => entry.id).sort()              ;
    const current      = (id: string) => `document.querySelector('.blueprint-work')?.dataset.currentId===${JSON.stringify(id)}`            ;
    const selected     = (id: string) => `document.querySelector('.blueprint-detail').dataset.selectedId===${JSON.stringify(id)}`         ;
    const nodeSelector = (id: string) => `[data-node-id="${id}"]`                                                                         ;
    const focus        = async (id: string) => { await evaluate(`document.querySelector(${JSON.stringify(nodeSelector(id))}).focus()`); } ;
    await assert(current(rootId), '최초 arch.www 경로');
    const stored = object(await evaluate("(async () => { const map = await window.www.wwwNodeMap(); return { digest: map.digest, root: map.structure.rootId, childCount: map.structure.nodes.filter(node => node.parent === map.structure.rootId).length }; })()"));
    if (stored.digest !== snapshot.digest || stored.root !== rootId || stored.childCount !== rootChildren.length) throw Error("SQLite에서 읽은 WWW 지도와 빌드 입력이 다릅니다.");
    checks.push("현재 FTA만 연결된 프로필에서 Electron preload를 거쳐 번들의 WWW 지도 루트와 자식 수, digest 조회");
    await click('[data-testid="health-tab"]');
    await assert("document.querySelectorAll('[data-testid=health-metric]').length === 6 && !document.querySelector('[data-testid=health-refresh]').disabled", "Code Map 건전성 지표 6개 표시");
    await assert("document.querySelector('[data-testid=health-view]').innerText.includes('v3') && document.querySelector('[data-testid=health-view]').innerText.includes('안정성')", "Git·테스트 이력 평가 v3 로드");
    await click('[data-testid="health-cost"] summary');
    await assert("document.querySelectorAll('[data-testid=health-task]').length === 8 && !document.querySelector('[data-testid=health-cost]').innerText.includes('측정 불가')", "대표 작업 8개 측정과 파일 매핑 확인");
    await evaluate("document.querySelector('[data-testid=health-cost]').scrollIntoView({block:'center'})");
    await assert("Array.from(document.querySelectorAll('[data-testid=health-task]')).every(row => row.cells.length === 8 && [4,5,6,7].every(i => /^\\d+/.test(row.cells[i].innerText)))", "직접·간접 정적 참조와 심볼 및 연결 수가 8개 작업에 표시됨");
    await assert("/직접 \\d+.*간접 \\d+/.test(document.querySelector('[data-testid=health-session-host]')?.innerText)", "세션 호스트를 포함한 직접·간접 참조를 별도 표시");
    const history: ReturnType<typeof import("./health-history.ts").history> = JSON.parse(await fs.readFile(path.join(root, "dist/health-history.json"), "utf8"));
    if (!history.warning && history.entries.some(entry => entry.id === "5772b1a719f482ad50803763c74abfb36c818515")) {
      const rows = history.entries[0].cost?.tasks.map(({ name, cochange }) => {
        if (!cochange) throw Error(name + " 동시 변경 집계 누락");
        const { direct, indirect, original, retained, hostOnly } = cochange;
        return [name, direct, indirect, original, retained, hostOnly, original - retained, cochange.outside ?? "—"].map(String);
      });
      if (rows?.length !== 8) throw Error("Git 표본 작업 수 불일치");
      const totals = [1,2,3,4,5,6,7].map(i =>
        rows.some(row => row[i] === "—") ? "—" : String(rows.reduce((n, row) => n + Number(row[i]), 0)));
      if (totals[2] !== "97") throw Error("기준 Git 교집합 재현 실패");
      const expected = JSON.stringify([...rows, ["합계", ...totals]]);
      await assert(`JSON.stringify(Array.from(document.querySelectorAll('[data-testid=health-cochange] tr')).slice(1).map(row => Array.from(row.cells, cell => cell.innerText))) === ${JSON.stringify(expected)}`, "Git 교집합 8개 작업의 모든 수치와 합계 대조");
      const reasons = { unreached: "미검출", hostOnly: "호스트에만 잔존", outside: "기준 외" };
      const details = history.entries[0].cost?.tasks.flatMap(task => (task.cochange?.details ?? []).map(row =>
        [task.name, reasons[row.state], row.commit.slice(0, 7), row.path])) ?? [];
      const detailCount = Number(totals[4]) + Number(totals[5]) + Number(totals[6]);
      if (totals[6] !== "—" && details.length !== detailCount) throw Error("Git 경로별 상세 수와 합계 불일치");
      if (details.length) {
        await click('[data-testid="health-sample-details"] summary');
        await assert(`JSON.stringify(Array.from(document.querySelectorAll('[data-testid=health-sample-details][open] tbody tr')).map(row => Array.from(row.cells, cell => cell.innerText))) === ${JSON.stringify(JSON.stringify(details))}`, "Git 경로별 구분·동시 변경 커밋·파일 대조");
        await capture("health-sample-details");
        await click('[data-testid="health-sample-details"] summary');
      }
    }
    await capture("health");
    await click('[data-testid="health-cost"] summary');
    await click('[data-testid="health-metric"] summary');
    await assert("document.querySelector('[data-testid=health-metric][open] .health-evidence').innerText.includes('위험 합계')", "건전성 산식 열기");
    await evaluate("(()=>{const s=document.querySelector('[data-testid=health-commit]'); if(s.options.length>1){s.selectedIndex=1;s.dispatchEvent(new Event('change',{bubbles:true}))}})()");
    await click('[data-testid="health-refresh"]');
    await assert("(()=>{const s=document.querySelector('[data-testid=health-commit]');return !document.querySelector('[data-testid=health-refresh]').disabled && s.selectedIndex===Math.min(1,s.options.length-1)})()", "커밋 선택을 유지하며 측정 기록 갱신");
    await click('[data-testid="architecture-tab"]');
    const fta = object(await evaluate("(async () => { const map = await window.www.ftaNodeMap(await window.www.workspace()); return { digest: map.fingerprint, count: map.nodes.length }; })()"));
    if (fta.digest !== localFta || typeof fta.count !== "number" || fta.count < 1) throw Error("이전 프로필의 FTA 지도가 보존되지 않았습니다.");
    checks.push("WWW 번들을 사용하는 동안 기존 프로필에만 있는 FTA 지도 조회");
    await assert("document.querySelector('.blueprint-detail').hidden && document.querySelector('.sidebar').getBoundingClientRect().width===64", '지도도 전환 전에 접은 64px 레일을 유지하고 상세는 접힌 상태로 시작');
    await assert("document.querySelector('.blueprint-viewport').clientWidth>=innerWidth*.9 && document.querySelector('.blueprint-viewport').clientHeight>=document.querySelector('.blueprint-work').clientHeight*.6", '중앙 지도가 가로 90%·main 높이 60% 이상 차지');
    await assert("getComputedStyle(document.querySelector('.sidebar>.agents')).display==='none'", '레일에서 프로젝트·대화 목록 접힘');
    const callsBefore = await fs.readFile(path.join(directory, "calls.jsonl"), "utf8").catch((error: NodeJS.ErrnoException) => { if (error.code === "ENOENT") return ""; throw error; });
    if (callsBefore.trim()) throw Error("접힌 지도 진입만으로 합성 Native가 시작됐습니다.");
    const seeded = object(await evaluate("(async()=>window.www.startThread(await window.www.workspace()))()"));
    if (typeof seeded.threadId !== "string") throw Error("목록 관측용 합성 thread 사전 준비 실패");
    await fs.writeFile(path.join(directory, "navigation-fixture.json"), JSON.stringify({ threadId: seeded.threadId, modelCalls: 0, scope: "실제 IPC와 합성 Native의 thread/list. 실제 계정 저장 대화/모델 결과가 아님." }, null, 2));
    await evaluate("document.querySelector('[data-testid=sidebar-toggle]').focus()");
    await key('Enter');
    await assert("document.querySelector('[data-testid=sidebar-toggle]').getAttribute('aria-expanded')==='true' && document.querySelector('.sidebar').getBoundingClientRect().width>64 && getComputedStyle(document.querySelector('.sidebar>.agents')).display!=='none'", '명시적으로 탐색을 열어 기존 목록 접근');
    const listVisible = await evaluate("(()=>{const panel=document.querySelector('.chat-conversations');const search=document.querySelector('[data-testid=conversation-search]');return panel instanceof HTMLElement && !panel.closest('[hidden]') && panel.getBoundingClientRect().height>0 && search instanceof HTMLInputElement && search.getBoundingClientRect().width>0})()");
    await capture("navigation-conversation-panel");
    if (listVisible !== true) throw Error("탐색을 펼친 지도에서 저장 대화 구획·검색이 실제 보이지 않습니다.");
    await click('[data-testid="system-map-tab"]');
    await assert(`(() => {
      const canvas = document.querySelector('.sm-canvas').getBoundingClientRect();
      const map = document.querySelector('.system-map').getBoundingClientRect();
      const nodes = [...document.querySelectorAll('.sm-node')];
      return canvas.width >= map.width * .97 && canvas.height >= map.height * .75 && nodes.length === 6
        && nodes.every(node => {
          const r = node.getBoundingClientRect();
          return r.left >= canvas.left && r.right <= canvas.right && r.top >= canvas.top && r.bottom <= canvas.bottom;
        });
    })()`, "전체 구조는 지도 폭과 높이를 확보하고 첫 화면에서 여섯 영역을 모두 표시");
    await capture("system-map");
    await assert(`new Set([...document.querySelectorAll('.sm-node,.sm-channel')].map(n=>n.offsetWidth)).size===4 &&
      [...document.querySelectorAll('.sm-node')].every(n=>n.scrollHeight<=n.clientHeight+1 && n.querySelector('.sm-part').checkVisibility())`, "네 크기와 확대 시 세부 책임 표시");
    const resizeMap = async (side: string, delta: number) => {
      const selector = `.panel-divider[data-side="${side}"]`;
      const position = `document.querySelector('${selector}').getBoundingClientRect().x+4`;
      const x = Number(await evaluate(position));
      const mouse = (type: string, at: number, clickCount = 1) => command("Input.dispatchMouseEvent", {
        type, x: at, y: 320, button: "left", buttons: type === "mouseReleased" ? 0 : 1, clickCount,
      });
      await mouse("mousePressed", x);
      await mouse("mouseMoved", x + delta);
      await mouse("mouseReleased", x + delta);
      await assert(`Math.abs((${position})-${x+delta})<2`, side + " 경계 드래그");
      await evaluate(`document.querySelector('${selector}').focus()`);
      await key("ArrowRight");
      await assert(`Math.abs((${position})-${x+delta+10})<2`, side + " 방향키 이동");
      await mouse("mousePressed", x + delta + 10, 2);
      await mouse("mouseReleased", x + delta + 10, 2);
      await assert(`Math.abs((${position})-${x})<2`, side + " 기본 폭 복원");
    };
    await resizeMap("mapNavigation", 50);
    const systemZoom = "parseInt(document.querySelector('[data-testid=system-zoom]').textContent)";
    const initialZoom = Number(await evaluate(systemZoom));
    await click('[data-testid="system-wide"]');
    await assert(`document.querySelector('.system-map').clientWidth===innerWidth && document.querySelector('.system-map').clientHeight===innerHeight && ${systemZoom}>${initialZoom}`, "지도만 보기에서 창 전체 사용");
    await capture("system-wide");
    await key("Escape");
    await assert(`document.querySelector('[data-testid=system-wide]').getAttribute('aria-pressed')==='false' && ${systemZoom}===${initialZoom}`, "Escape로 원래 지도 크기와 탐색 복구");
    const wheelAnchor = "(() => {const r=document.querySelector('.sm-board').getBoundingClientRect();return [(730-r.left)/r.width,(425-r.top)/r.height]})()";
    const beforeWheel = await evaluate(wheelAnchor);
    await command("Input.dispatchMouseEvent", { type: "mouseWheel", x: 730, y: 425, deltaX: 0, deltaY: -100 });
    await assert(`${systemZoom} > ${initialZoom}`, "휠로 지도 확대");
    await assert(`${wheelAnchor}.every((v,i)=>Math.abs(v-${JSON.stringify(beforeWheel)}[i]) < .003)`, "휠 확대 기준점 유지");
    await click('[data-testid="system-fit"]');
    await click('[data-testid="system-plus"]');
    await assert(`${systemZoom} > ${initialZoom}`, "시스템 구조 확대");
    const mapPoint = object(await evaluate(`(() => {
      const canvas = document.querySelector('.sm-canvas');
      const r = canvas.getBoundingClientRect();
      return {x:r.left + r.width/2 + 90,y:r.top + r.height/2,scroll:canvas.scrollLeft};
    })()`));
    if (typeof mapPoint.x !== "number" || typeof mapPoint.y !== "number" || typeof mapPoint.scroll !== "number") throw Error("배경 좌표 없음");
    await command("Input.dispatchMouseEvent", { type: "mousePressed", x: mapPoint.x, y: mapPoint.y, button: "left", buttons: 1, clickCount: 1 });
    await command("Input.dispatchMouseEvent", { type: "mouseMoved", x: mapPoint.x - 70, y: mapPoint.y, button: "left", buttons: 1 });
    await command("Input.dispatchMouseEvent", { type: "mouseReleased", x: mapPoint.x - 70, y: mapPoint.y, button: "left", buttons: 0, clickCount: 1 });
    await assert(`document.querySelector('.sm-canvas').scrollLeft > ${mapPoint.scroll + 55}`, "배경을 끌어 지도 이동");
    const dragged = Number(await evaluate("document.querySelector('.sm-canvas').scrollLeft"));
    await click('[data-testid="architecture-tab"]');
    await click('[data-testid="system-map-tab"]');
    await assert(`${systemZoom} > ${initialZoom} && Math.abs(document.querySelector('.sm-canvas').scrollLeft - ${dragged}) < 2`, "다른 구조 탭을 오가도 확대와 이동 유지");
    await click('[data-testid="system-minus"]');
    await assert(`${systemZoom} === ${initialZoom}`, "시스템 구조 축소");
    await click('[data-testid="system-fit"]');
    await assert("Math.abs(document.querySelector('.sm-canvas').scrollLeft - document.querySelector('.sm-board').getBoundingClientRect().width / 2) < 2", "크기 맞춤으로 전체 지도 중앙 복귀");
    await click('[data-testid="system-node-main"]');
    await resizeMap("detail", -60);
    await assert("document.querySelector('.sm-summary').checkVisibility() && !document.querySelector('.sm-part').checkVisibility()", "중간 배율은 역할과 책임 수 표시");
    await assert("document.querySelectorAll('.sm-detail .sm-child').length===3 && document.querySelector('.sm-detail').textContent.includes('턴 실행과 승인')", "메인 프로세스의 내부 구성 펼침");
    await click('.sm-detail .sm-child:nth-of-type(2)');
    await assert("document.querySelector('.sm-source').textContent.includes('src/session/main/conversations.ts')", "내부 대화 복원의 담당 파일");
    await click('[data-testid="system-map-locate"]');
    await assert(`${selected("arch.chat.sessions.restore")} && !document.querySelector('.blueprint-detail').hidden`, "내부 책임에서 코드 상세 진입");
    await click('[data-testid="system-map-tab"]');
    await assert("document.querySelector('.sm-source').textContent.includes('src/session/main/conversations.ts')", "지도 복귀 시 내부 선택 보존");
    await click('[data-testid="system-close"]');
    for (const [index, total, edge] of [[0, 9, "bridge-renderer"], [1, 9, "rpc-main"], [2, 8, "engine-harness"]] as const) {
      await click(`[data-testid="system-flow-${index}"]`);
      await assert(`document.querySelectorAll('.sm-steps li').length===${total} && document.querySelector('[data-edge="${edge}"]').dataset.active==='true' && document.querySelector('[data-node=storage]').dataset.active==='false'`, `흐름 ${index + 1}의 처리 순서와 경로 강조`);
      await click('.sm-steps li:nth-child(2) button');
      await assert(`document.querySelector('.sm-steps [aria-current=step] strong').textContent===document.querySelector('.sm-board [aria-pressed=true] strong, .sm-board [data-selected=true] strong').textContent`, "단계에서 지도 위치 선택");
      await capture("system-flow-" + index);
    }
    await click('[data-testid="system-questions"]');
    await click('[data-testid="system-question-1"]');
    await assert("document.querySelector('[data-testid=system-question-1]').getAttribute('aria-pressed')==='true' && document.querySelector('.sm-source').textContent.includes('arch.chat.work.panel')", "질문을 선택해 작업판의 실제 책임 ID 확인");
    await capture("system-question");
    await command("Emulation.setDeviceMetricsOverride", { width: 860, height: 680, deviceScaleFactor: 1, mobile: false });
    await assert("document.documentElement.scrollWidth<=innerWidth && document.querySelector('.system-map').scrollWidth<=document.querySelector('.system-map').clientWidth+1", "좁은 창에서 시스템 구조 및 질문 가로 넘침 없음");
    await assert("document.querySelector('.sm-board').dataset.density==='small' && [...document.querySelectorAll('.sm-node-title strong')].every(n=>n.scrollHeight<=n.closest('button').clientHeight && n.scrollWidth<=n.closest('button').clientWidth)", "좁은 창에서도 노드 제목은 카드 안에서 표시");
    await assert("!document.querySelector('.sm-summary').checkVisibility() && !document.querySelector('.sm-part').checkVisibility() && !document.querySelector('.panel-divider[data-side=detail]').checkVisibility() && document.querySelector('.sm-detail').getBoundingClientRect().top >= document.querySelector('.sm-canvas').getBoundingClientRect().bottom-1", "축소 시 제목 중심으로 표시하고 상세는 아래에 배치");
    await capture("system-narrow");
    await command("Emulation.setDeviceMetricsOverride", { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
    await click('[data-testid="system-map-locate"]');
    await assert(`${selected("arch.chat.work.panel")} && !document.querySelector('.blueprint-detail').hidden`, "질문에서 담당 코드 상세로 이동");
    await click('[data-testid="architecture-detail-close"]');
    await click('[data-testid="architecture-root"]');
    await assert(current(rootId), "코드 지도에서 루트로 돌아오기");
    await assert("(()=>{const row=Array.from(document.querySelectorAll('[data-testid=conversation-item]')).find(node=>node.dataset.threadId===" + JSON.stringify(seeded.threadId) + ");return row instanceof HTMLButtonElement && row.getBoundingClientRect().height>0 && !row.closest('[hidden]')})()", '지도 탐색에 실제 합성 thread/list의 고유 대화 항목 표시');
    await evaluate("document.querySelector('[data-testid=conversation-search]').focus()");
    await command("Input.insertText", { text: seeded.threadId });
    await assert("document.activeElement===document.querySelector('[data-testid=conversation-search]') && document.activeElement.value===" + JSON.stringify(seeded.threadId), '지도 대화 검색 키보드 초점·실제 입력');
    await evaluate("document.querySelector('[data-testid=sidebar-toggle]').focus()");
    await key(' ', 'Space');
    await assert("document.querySelector('.sidebar').getBoundingClientRect().width===64 && document.querySelector('.chat-conversations').getBoundingClientRect().height===0", '탐색 접기 후 지도 폭 복구와 대화 목록 비가시');
    await key('Enter');
    await assert("document.querySelector('[data-testid=conversation-search]').value===" + JSON.stringify(seeded.threadId) + " && document.querySelector('[data-testid=conversation-item]')?.getBoundingClientRect().height>0", '탐색 재열기 뒤 검색·대화 항목 보존');
    await evaluate("document.querySelector('[data-testid=conversation-search]').focus()");
    await key("Escape");
    await assert("document.activeElement===document.querySelector('[data-testid=conversation-search]') && document.activeElement.value===''", "Escape로 대화 검색어 초기화 및 초점 유지");
    await evaluate("document.querySelector('[data-testid=sidebar-toggle]').focus()");
    await key(' ', 'Space');
    await assert("document.querySelector('.sidebar').getBoundingClientRect().width===64", '다시 접고 원래 지도 검사 계속');

    await assert(`JSON.stringify([...document.querySelectorAll('.blueprint-node')].map(n=>n.dataset.nodeId).sort())===${JSON.stringify(JSON.stringify(rootChildren))}`, '처음은 정본 root의 직계 자식만 표시');
    await assert(`document.querySelector('.blueprint-parent').dataset.nodeId===${JSON.stringify(rootId)} && document.querySelectorAll('.blueprint-hierarchy').length===${rootChildren.length}`, '정본 부모와 각 직계 책임의 계층 연결 표시');
    await assert("[...document.querySelectorAll('.blueprint-hierarchy title')].every(node=>node.textContent.includes('계층') && node.textContent.includes('실행 순서 아님'))", '계층 관계를 실행 추적으로 위장하지 않음');
    await assert(`document.querySelector('.blueprint-summary>code').title===${JSON.stringify(snapshot.digest)}`, '구조 지도 화면이 SQLite에서 조회한 빌드 digest 표시');
    const readable = "[...document.querySelectorAll('.blueprint-node text')].every(t=>{const r=t.getBoundingClientRect();const v=document.querySelector('.blueprint-viewport').getBoundingClientRect();return r.left>=v.left && r.right<=v.right && r.width>0 && r.height>=11})" ;
    const overview = `document.querySelectorAll('.blueprint-node').length===${rootChildren.length}
      && [...document.querySelectorAll('.blueprint-node rect')].every(n=>{const r=n.getBBox();return r.width===360 && r.height===112})`;
    await assert(overview, `1440×900 root ${rootChildren.length}개가 같은 360×112 규격으로 표시`);
    await assert("[...document.querySelectorAll('.blueprint-edge')].every(edge=>{const nodes=[...document.querySelectorAll('.blueprint-node')].map(n=>{const r=n.querySelector('rect').getBBox();const m=n.transform.baseVal.consolidate().matrix;return {x:m.e,y:m.f,w:r.width,h:r.height}});for(let d=0;d<=edge.getTotalLength();d+=2){const p=edge.getPointAtLength(d);if(nodes.some(n=>p.x>n.x && p.x<n.x+n.w && p.y>n.y && p.y<n.y+n.h))return false}const marker=edge.closest('svg').querySelector('marker');return marker && edge.getAttribute('marker-end')==='url(#'+marker.id+')'})", '실제 모든 SVG 간선의 노드 비관통·방향 화살표 유지');
    await assert(readable, 'root 모든 제목·역할 가독 크기와 수평 범위');
    await assert("document.querySelectorAll('.blueprint-edge').length===0", '기본 구성 보기에는 계층만 표시');
    await assert("[...document.querySelectorAll('.blueprint-node,.blueprint-parent')].every(n=>{const r=n.querySelector('rect').getBBox();return r.width===360 && r.height===112})", '부모와 하위 구성의 규격 통일');
    await assert("[...document.querySelectorAll('.blueprint-node-description')].every(n=>n.textContent && n.querySelectorAll('tspan').length<=2)", '노드 역할을 두 줄 이내 요약으로 표시');
    await assert("[...document.querySelectorAll('.blueprint-node rect')].every(n=>getComputedStyle(n).fill!=='rgb(0, 0, 0)' && getComputedStyle(n).stroke!=='none')", '노드의 표면·경계선 스타일이 SVG title 뒤에도 적용');
    await assert("new Set([...document.querySelectorAll('.blueprint-node')].map(n=>n.transform.baseVal.consolidate().matrix.e)).size===3", '1440px 구성 지도에서 세 열로 공간 활용');
    await capture('root');
    await click('[data-testid="architecture-reference-mode"]');
    await assert("document.querySelectorAll('.blueprint-hierarchy').length===0 && document.querySelectorAll('.blueprint-reference').length>0", '코드 의존 보기와 포함 관계를 분리');
    await assert("[...document.querySelectorAll('.blueprint-edge')].every(edge=>{const nodes=[...document.querySelectorAll('.blueprint-node')].map(n=>{const r=n.querySelector('rect').getBBox();const m=n.transform.baseVal.consolidate().matrix;return {x:m.e,y:m.f,w:r.width,h:r.height}});for(let d=0;d<=edge.getTotalLength();d+=2){const p=edge.getPointAtLength(d);if(nodes.some(n=>p.x>n.x && p.x<n.x+n.w && p.y>n.y && p.y<n.y+n.h))return false}const marker=edge.closest('svg').querySelector('marker');return marker && edge.getAttribute('marker-end')==='url(#'+marker.id+')'})", '실제 의존선은 모든 노드 바깥을 통과');
    await assert("[...document.querySelectorAll('.blueprint-reference')].every(n=>{const pair=[...document.querySelectorAll('.blueprint-reference')].find(m=>m.dataset.from===n.dataset.to && m.dataset.to===n.dataset.from);return !pair || pair.querySelector('path').getAttribute('d')!==n.querySelector('path').getAttribute('d')})", '실제 양방향 참조 경로 분리');
    await evaluate("(() => {const select=document.querySelector('[aria-label=\"참조 강조 대상\"]');select.value='arch.chat';select.dispatchEvent(new Event('change',{bubbles:true}));})()");
    await assert("[...document.querySelectorAll('.blueprint-reference')].every(n=>n.dataset.from==='arch.chat'||n.dataset.to==='arch.chat') && document.querySelectorAll('.blueprint-reference').length>0", '선택 책임의 들어오는/나가는 참조만 표시');
    await assert("document.querySelector('.blueprint-stage-dependencies').textContent.includes('→') && document.querySelectorAll('.blueprint-edge-number').length===document.querySelectorAll('.blueprint-dependency-row').length", '간선 번호와 방향을 사람이 읽는 목록에 연결');
    await assert("document.querySelector('.blueprint-detail').hidden && document.querySelector('.blueprint-selection-summary').dataset.selectedId==='arch.chat'", '참조 강조도 요약만 갱신하고 상세를 열지 않음');
    await capture('references-focused');
    await click('[data-testid="architecture-structure-mode"]');

    await click(nodeSelector('arch.chat'));
    await assert(current('arch.chat'), '실제 첫 클릭: arch.chat 진입');
    await click(nodeSelector('arch.chat.sessions'));
    await assert(current('arch.chat.sessions'), '실제 두 번째 클릭: arch.chat.sessions 진입');
    await assert("document.querySelector('.blueprint-detail').hidden && document.querySelector('.blueprint-selection-summary').dataset.selectedId==='arch.chat.sessions' && document.querySelector('.blueprint-selection-summary').textContent.includes('대화별 초안') && document.querySelector('.blueprint-viewport').clientWidth>=innerWidth*.9", '대화 세션 선택은 중앙 요약과 지도 폭 유지');
    await capture('selection-summary');
    await evaluate("document.querySelector('[data-testid=architecture-detail-toggle]').focus()");
    await key(' ', 'Space');
    await assert("!document.querySelector('.blueprint-detail').hidden && document.querySelector('[data-testid=architecture-detail-toggle]').getAttribute('aria-expanded')==='true'", '사용자가 자세히 보기를 눌러 상세 열기');

    await assert(`JSON.stringify([...document.querySelectorAll('.blueprint-node')].map(n=>n.dataset.nodeId).sort())===${JSON.stringify(JSON.stringify(snapshot.structure.nodes.filter((entry) => entry.parent === 'arch.chat.sessions').map((entry) => entry.id).sort()))}`, '중간 단계는 해당 책임의 직계 자식만 표시');
    await assert("document.querySelector('[aria-label=\"역할과 책임\"]').textContent.includes('대화별 초안') && document.querySelector('[aria-label=\"역할과 책임\"]').textContent.includes('요청')", '대화 세션의 구체적인 역할·책임 설명');
    await assert("document.querySelectorAll('.blueprint-component-list button').length===3 && document.querySelector('.blueprint-component-list').textContent.includes('Native 대화 요청 구성') && document.querySelector('.blueprint-component-list').textContent.includes('Native 대화 목록과 복원') && document.querySelector('.blueprint-component-list').textContent.includes('대화별 초안과 읽기 상태')", '대화 세션의 세 구성과 각 설명 표시');
    await assert("['src/chat/model/chat-state.ts','src/session/main/conversations.ts','src/codex/model/native-chat.ts'].every(file=>document.querySelector('.blueprint-owned-code').textContent.includes(file))", 'branch 상세에서 하위 담당 코드까지 확인');
    await capture('intermediate');
    await click(nodeSelector('arch.chat.sessions.restore'));
    await assert(selected('arch.chat.sessions.restore'), '실제 세 번째 클릭: 복원 leaf 선택');
    await click('.blueprint-evidence>summary');
    const requirement  = snapshot.structure.requirements.find((entry) => entry.nodeId === 'arch.chat.sessions.restore'       ) ;
    const declaration  = snapshot.structure.declarations.find((entry) => entry.nodeId === 'arch.chat.sessions.restore'       ) ;
    const verification = snapshot.structure.tests       .find((entry) => entry.requirementIds.includes(requirement?.id ?? '')) ;
    if (!requirement || !declaration || !verification) throw Error('복원 leaf의 정본 근거 누락');
    for (const [selector, value, label] of [
      ['.blueprint-requirements', `${requirement.file}:${requirement.line}`, 'leaf 명세 실제 파일·행'],
      ['.blueprint-declarations', `${declaration.file}:${declaration.line}`, 'leaf 구현 실제 파일·행'],
      ['.blueprint-tests', `${verification.file}:${verification.line}`, 'leaf 검증 선언 실제 파일·행'],
    ]) await assert(`document.querySelector(${JSON.stringify(selector)}).textContent.includes(${JSON.stringify(value)})`, label!);
    await assert(`document.querySelector('.blueprint-requirements').textContent.includes(${JSON.stringify(requirement.id)})`, 'leaf의 동일 요구 ID 연결');
    await assert("document.querySelector('.blueprint-detail').textContent.includes('테스트 등록은 현재 테스트 실행 결과나 통과 판정이 아닙니다')", '검증 선언과 실행 통과를 구분');
    await capture('leaf');
    await click('[data-testid="architecture-detail-close"]');
    await assert(`document.querySelector('.blueprint-detail').hidden && document.activeElement.dataset.nodeId===${JSON.stringify(requirement.nodeId)}`, '상세 닫기 후 같은 선택 노드로 키보드 초점 복귀');
    await click('[data-testid="architecture-detail-toggle"]');
    await assert(`!document.querySelector('.blueprint-detail').hidden && ${selected(requirement.nodeId)}`, '상세를 다시 열어도 안정 선택 ID 유지');
    await click('[data-ancestor-id="arch.chat"]');
    await assert(current('arch.chat'), 'ancestor breadcrumb 복귀');
    await click('[data-testid="architecture-root"]');
    await assert(overview, '부모 root 복귀 시 전체 배치 복구');
    await focus('arch.chat');
    await key('ArrowDown');
    await assert("document.activeElement.dataset.nodeId==='arch.development'", '실제 방향키로 다음 책임 초점 이동');
    await focus('arch.chat');
    await key('Enter');
    await assert(current('arch.chat'), '실제 Enter로 branch 진입');
    await focus('arch.chat.sessions');
    await key(' ', 'Space');
    await assert(current('arch.chat.sessions'), '실제 Space로 추가 하위 책임 진입');
    await focus('arch.chat.sessions.restore');
    await key('Enter');
    await assert(selected('arch.chat.sessions.restore'), '실제 Enter로 leaf 선택');
    await key('Tab');
    await assert("!document.activeElement.matches('[data-node-id=\"arch.chat.sessions.restore\"]')", '실제 Tab으로 선택 뒤 탐색');
    await click('[data-testid="architecture-root"]');
    await search(requirement.id);
    await assert("document.querySelectorAll('.ecosystem-results [data-result-id]').length===1", '요구 ID 전역 검색');
    await click(`[data-result-id="${requirement.nodeId}"]`);
    await assert(`${current('arch.chat.sessions')} && ${selected(requirement.nodeId)}`, '검색 선택은 대상 부모 경로와 leaf 선택을 함께 갱신');
    await assert("document.querySelector('.blueprint-detail').hidden && document.querySelector('.blueprint-selection-summary').dataset.selectedId==='arch.chat.sessions.restore'", '검색 결과도 상세 자동 열기 없이 선택 요약 표시');
    await click('[data-testid="architecture-detail-toggle"]');

    await search('CONVERSATIONS.TS');
    await assert(`document.querySelector('[data-result-id="${requirement.nodeId}"]')`, '대소문자 무관 구현 파일 검색');
    await click('.ecosystem-clear');
    await search('존재하지않는구조');
    await assert("document.querySelector('.ecosystem-results').textContent.includes('일치하는 구조가 없습니다')", '검색 빈 결과 안내');
    await click('.ecosystem-clear');
    await assert("!document.querySelector('.ecosystem-results')", '빈 검색은 현재 계층을 유지');
    const target = object(await evaluate("(() => { const button=document.querySelector('.blueprint-connection button'); return button ? {id:button.dataset.targetId} : {}; })()"));
    if (typeof target.id !== 'string') throw Error('실제 외부 참조 이동 대상 누락');
    const targetNode = snapshot.structure.nodes.find((entry) => entry.id === target.id);
    if (!targetNode) throw Error('외부 참조 정본 ID 누락');
    await click('.blueprint-connection button');
    await assert(`${current(targetNode.parent ?? rootId)} && ${selected(targetNode.id)}`, '참조 선택은 대상 부모와 선택 ID를 맞춰 이동');
    await evaluate("document.querySelector('.blueprint-connection details').open=true");
    await assert("document.querySelector('.blueprint-connection pre').textContent.includes('import')", '실제 import 원문 열람');
    await click('[data-testid="architecture-root"]');
    await click('[data-testid="architecture-reference-mode"]');
    await assert("document.querySelectorAll('.blueprint-edge').length>0", '직계 하위 책임 사이 실제 의존 간선 표시');
    await assert("document.querySelector('.blueprint-stage-dependencies').textContent.includes('실행') && document.querySelector('.blueprint-stage-dependencies').textContent.includes('혼합') && document.querySelector('.blueprint-stage-dependencies').textContent.includes('타입')", '방향과 mode별 의존 집계 설명');
    await click('[data-testid="architecture-structure-mode"]');
    await assert("[...document.querySelectorAll('.blueprint-node')].every(n=>{const r=n.querySelector('rect');return [...n.querySelectorAll('text')].every(t=>t.getBBox().x+t.getBBox().width<=Number(r.getAttribute('width'))-8)})", '제목·역할 레이블이 노드 안에 표시');
    const zoomBefore = Number(await evaluate("document.querySelector('[data-testid=architecture-zoom]').textContent.replace('%','')"));
    await click('[aria-label="설계도 확대"]');
    await pause(200);
    await assert(`Number(document.querySelector('[data-testid=architecture-zoom]').textContent.replace('%',''))>${zoomBefore}`, '확대');
    await click('[aria-label="설계도 축소"]');
    await assert(`Number(document.querySelector('[data-testid=architecture-zoom]').textContent.replace('%',''))===${zoomBefore}`, '축소');
    await click('[data-testid="architecture-fit"]');
    await assert("Number(document.querySelector('[data-testid=architecture-zoom]').textContent.replace('%',''))>=100 && Number(document.querySelector('[data-testid=architecture-zoom]').textContent.replace('%',''))<=110", '현재 계층은 글자를 줄이지 않는 크기 맞춤');
    for (let step = 0; step < 10; step++) await click('[aria-label="설계도 확대"]');
    await evaluate("document.querySelector('.blueprint-viewport').scrollTo(0,0)");
    const point = object(await evaluate("(() => {const r=document.querySelector('.blueprint-viewport').getBoundingClientRect();return {x:r.left+8,y:r.top+r.height/2};})()"));
    if (typeof point.x !== 'number' || typeof point.y !== 'number') throw Error('드래그 좌표 누락');
    await command('Input.dispatchMouseEvent', { type: 'mousePressed', x: point.x, y: point.y, button: 'left', buttons: 1, clickCount: 1 });
    await command('Input.dispatchMouseEvent', { type: 'mouseMoved', x: point.x - 70, y: point.y - 70, button: 'left', buttons: 1 });
    await command('Input.dispatchMouseEvent', { type: 'mouseReleased', x: point.x - 70, y: point.y - 70, button: 'left', buttons: 0, clickCount: 1 });
    await assert("document.querySelector('.blueprint-viewport').scrollLeft>0 && document.querySelector('.blueprint-viewport').scrollTop>0", '실제 포인터 배경 drag 이동');
    await search(requirement.id);
    await click(`[data-result-id="${requirement.nodeId}"]`);
    await assert("Number(document.querySelector('[data-testid=architecture-zoom]').textContent.replace('%',''))<=110", '수동 확대 후 계층 이동 시 배율 복구');
    await click('[data-testid="architecture-detail-toggle"]');
    for (const width of [860, 760]) {
      await command('Emulation.setDeviceMetricsOverride', { width, height: 560, deviceScaleFactor: 1, mobile: false });
      await pause(150);
      await assert("document.documentElement.scrollWidth<=innerWidth && document.querySelector('.ecosystem-page').scrollHeight>document.querySelector('.ecosystem-page').clientHeight", `${width}px 수평 넘침 없음·내부 세로 스크롤`);
      await assert(readable, `${width}px 모든 제목·역할 가독 크기와 수평 범위`);
      await assert("Number(document.querySelector('[data-testid=architecture-zoom]').textContent.replace('%',''))<=110 && document.querySelector('.blueprint-viewport').scrollWidth<=document.querySelector('.blueprint-viewport').clientWidth", `${width}px resize 배율 복구·지도 수평 잘림 없음`);
      await capture(`narrow-${width}`);
      await evaluate("document.querySelector('.blueprint-evidence').open=true; document.querySelector('.blueprint-tests').scrollIntoView({block:'center'})");
      await assert("document.querySelector('.blueprint-tests').getBoundingClientRect().bottom<=innerHeight && document.querySelector('.blueprint-tests').getBoundingClientRect().top>=0", `${width}px leaf 검증 참조 접근`);
      await capture(`detail-narrow-${width}`);
      await evaluate("document.querySelector('.ecosystem-page').scrollTop=0");
    }
    await click('[data-testid="architecture-root"]');
    await assert("document.querySelector('.blueprint-viewport').scrollHeight>document.querySelector('.blueprint-viewport').clientHeight", '좁은 root는 지도 내부 스크롤 유지');
    await capture('root-narrow');
    await search('없는검색');
    await pause(100);
    await click('[aria-label="설계도 확대"]');
    const manualZoom = await evaluate("document.querySelector('[data-testid=architecture-zoom]').textContent");
    await search('다른없는검색');
    await assert(`document.querySelector('[data-testid=architecture-zoom]').textContent===${JSON.stringify(manualZoom)}`, '일반 검색 렌더는 수동 배율 보존');
    await click('.ecosystem-clear');
    await command('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
    await assert(overview, '수동 확대·좁은 창 이후 desktop resize 전체 배치 복구');
    await assert(readable, 'desktop resize 후 모든 제목·역할 가독성');
    await capture('root-resized');
    const beforeStatechart = await evaluate("JSON.stringify({current:document.querySelector('.blueprint-work').dataset.currentId,selected:document.querySelector('.blueprint-selection-summary').dataset.selectedId,zoom:document.querySelector('[data-testid=architecture-zoom]').textContent})");
    await click('[data-testid="architecture-statechart-open"]');
    await assert("document.querySelector('[data-testid=workflow-statechart-empty]')?.textContent.includes('상태 모델이 등록되지 않았습니다')", '모델 없는 책임의 빈 상태를 실제 화면에서 구분');
    await capture('statechart-no-model');
    await click('[data-testid="workflow-statechart-close"]');
    await assert(`JSON.stringify({current:document.querySelector('.blueprint-work').dataset.currentId,selected:document.querySelector('.blueprint-selection-summary').dataset.selectedId,zoom:document.querySelector('[data-testid=architecture-zoom]').textContent})===${JSON.stringify(beforeStatechart)}`, '상태 모델 없음에서 원래 선택·경로·배율로 복귀');
    await click('[data-testid="architecture-workflow-locate"]');
    await assert("document.querySelector('[data-testid=workflow-statechart-model-status]')?.dataset.status==='unverified' && document.querySelector('[data-testid=workflow-statechart]')?.textContent.includes('실시간 실행 상태나 형식 증명이 아닙니다')", '같은 책임 ID의 상태 정의와 실제 행동 검증 미실행 구분');
    await click('[data-transition-id="transition.complete"]');
    await assert(`(() => {
      const transition = document.querySelector('[data-testid=workflow-statechart-transition]');
      const text = transition?.textContent ?? '';
      return ['rule.criteria-current', 'rule.report-current', '담당 코드', 'scripts/workflow/work.ts', 'completeWork',
        '검사 선언', 'test/workflow-completion-faults.test.ts', 'F09/F11'].every(value => text.includes(value))
        && transition.getBoundingClientRect().height > 0;
    })()`, '완료 전이의 현재성 조건·담당 코드·검사 선언 읽기');
    await capture('statechart-completion-guards');
    await click('.workflow-counterexamples details summary');
    await assert("document.querySelector('.workflow-counterexamples details')?.open===true && document.querySelector('.workflow-counterexamples details')?.textContent.includes('거부 규칙')", '반례 사건 순서와 실제 검사 선언 펼치기');
    await evaluate("document.querySelector('.workflow-counterexamples details').scrollIntoView({block:'center'})");
    await capture('statechart-counterexample');
    await evaluate(`(()=>{const n=document.querySelector('[aria-label="상태도의 작업 UUID"]');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(n,${JSON.stringify(staleWorkId)});n.dispatchEvent(new Event('input',{bubbles:true}));})()`);
    await click('[data-testid="workflow-evidence-read"]');
    await assert("document.querySelector('[data-testid=workflow-evidence-status]')?.dataset.status==='stale'", '선택 프로젝트 작업의 오래된 실제 검증을 완료 허용과 구별');
    await click('[data-testid="workflow-report-read"]');
    await assert("document.querySelector('[data-testid=workflow-report-frame]')?.getAttribute('sandbox')==='' && document.querySelector('[data-testid=workflow-report-status]')?.dataset.status==='stale'", '같은 UUID의 실제 보고서와 오래된 적용성을 sandbox에서 읽기');
    await capture('statechart-stale-work-evidence');
    await evaluate(`(()=>{const n=document.querySelector('[aria-label="상태도의 작업 UUID"]');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(n,${JSON.stringify(failedWorkId)});n.dispatchEvent(new Event('input',{bubbles:true}));})()`);
    await click('[data-testid="workflow-evidence-read"]');
    await assert("document.querySelector('[data-testid=workflow-evidence-status]')?.dataset.status==='failed'", '실제 종료 코드 7 검사를 상태도에서 검증 실패로 구별');
    await evaluate("document.querySelector('[data-testid=workflow-evidence-status]').scrollIntoView({block:'center'})");
    await capture('statechart-failed-work-evidence');
    await command('Emulation.setDeviceMetricsOverride', { width: 640, height: 900, deviceScaleFactor: 1, mobile: false });
    const fitsViewport = (selector: string) => `(() => {
      const node = document.querySelector(${JSON.stringify(selector)});
      if (!node || node.closest('[hidden]')) return false;
      const rect = node.getBoundingClientRect();
      return rect.width > 0 && rect.height > 0 && rect.left >= 0 && rect.right <= innerWidth + 1
        && rect.bottom > 0 && rect.top < innerHeight;
    })()`;
    await assert(`${fitsViewport('[data-testid=workflow-statechart-close]')} && ${fitsViewport('.workflow-statechart-states')} && document.documentElement.scrollWidth<=innerWidth+1`, '640px 상태 목록과 지도 복귀 버튼이 가로 잘림 없이 표시');
    await capture('statechart-narrow');
    await click('[data-testid="workflow-evidence-read"]');
    await assert(`${fitsViewport('[data-testid=workflow-evidence-read]')} && document.querySelector('[data-testid=workflow-evidence-status]')?.dataset.status==='failed'`, '640px 작업 근거 조회 버튼을 조작해 실패 기록 재조회');
    await click('[data-testid="workflow-report-read"]');
    await assert(`${fitsViewport('[data-testid=workflow-report-read]')} && ${fitsViewport('[data-testid=workflow-report-empty]')} && document.documentElement.scrollWidth<=innerWidth+1`, '640px 보고서 버튼 조작과 보고서 없음 안내 접근');
    await capture('statechart-narrow-evidence');
    await command('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
    await key('Escape');
    await assert("!document.querySelector('[data-testid=workflow-statechart]') && document.activeElement===document.querySelector('[data-testid=architecture-statechart-open]')", '실제 Escape로 상태도 닫고 책임 노드 조작에 초점 복귀');
    await search(requirement.id);
    await click(`[data-result-id="${requirement.nodeId}"]`);
    await click('[aria-label="설계도 확대"]');
    await evaluate("document.querySelector('.blueprint-viewport').scrollTop=64");
    const mapState      = "JSON.stringify({current:document.querySelector('.blueprint-work').dataset.currentId,selected:document.querySelector('.blueprint-detail').dataset.selectedId,zoom:document.querySelector('[data-testid=architecture-zoom]').textContent,top:document.querySelector('.blueprint-viewport').scrollTop})" ;
    const savedMapState = await evaluate(mapState)                                                                                                                                                                                                                                                                               ;
    await click('[data-testid="chat-nav"]');
    await assert("document.querySelector('.ecosystem-shell').hidden && !document.querySelector('main.work').hidden", '지도 숨김이 채팅 레이아웃을 점유하지 않음');
    await assert("document.querySelector('.sidebar').getBoundingClientRect().width===64 && !document.querySelector('.chat-conversations').checkVisibility()", '생태계에서 접은 레일 상태를 채팅에서도 유지');
    await click('[data-testid="sidebar-toggle"]');
    await assert("document.querySelector('.sidebar').getBoundingClientRect().width>64 && document.querySelector('.chat-conversations').checkVisibility()", '채팅에서 레일을 펼쳐 저장 대화 목록 복구');
    await click('[data-testid="sidebar-toggle"]');

    await evaluate("(() => { const input=document.querySelector('[data-testid=prompt-input]'); const setter=Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set; setter.call(input,'지도 왕복 초안'); input.dispatchEvent(new Event('input',{bubbles:true})); })()");
    await click('[data-testid="ecosystem-nav"]');
    await assert(`${mapState}===${JSON.stringify(savedMapState)}`, '채팅 왕복 후 지도 경로·선택·배율·이동 위치 유지');
    await click('[data-testid="ecosystem-guide-tab"]');
    await assert("document.querySelector('.eco-node').getBoundingClientRect().width>0 && document.querySelector('.blueprint-work').closest('.ecosystem-page').hidden", '개념 처리 관계와 책임 지도는 별도 화면으로 보존');
    await assert("document.querySelector('.ecosystem-badge').textContent.includes('실행 추적 아님')", '개념 처리 관계와 실제 실행 추적 구별');
    const sourceTarget = await evaluate("document.querySelector('.ecosystem-page:not([hidden]) .blueprint-source-link code')?.textContent");
    if (typeof sourceTarget !== 'string' || !snapshot.structure.nodes.some((node) => node.id === sourceTarget)) throw Error('개념 관계에서 이동할 실제 구조 ID 근거가 없습니다.');
    await click('.ecosystem-page:not([hidden]) .blueprint-source-link');
    await assert(`${selected(sourceTarget)} && !document.querySelector('.blueprint-detail').hidden && document.querySelector('[data-testid=architecture-tab]').getAttribute('aria-pressed')==='true'`, '기능·개념 관계의 파일 근거에서 같은 안정 ID와 담당 코드로 이동');
    await key('Escape');
    await assert("document.querySelector('.blueprint-detail').hidden", 'Escape로 선택 상세 닫기');
    await click('[data-testid="chat-nav"]');
    await assert("document.querySelector('[data-testid=prompt-input]').value==='지도 왕복 초안'", '지도 탐색·상세 닫기 후 채팅 초안 유지');
    await click('[data-testid="ecosystem-nav"]');
    await capture('node-map-final');
    const destinations = ["arch.development.execution", "arch.native.lifecycle", "arch.chat.sessions.restore", "arch.development.review"];
    for (const [offset, id] of destinations.entries()) {
      await click('[data-testid="system-map-tab"]');
      await click('[data-testid="system-questions"]');
      await click(`[data-testid="system-question-${offset + 2}"]`);
      await assert("document.querySelectorAll('.sm-steps li').length>1 && document.querySelectorAll('.sm-lines [data-active=true]').length>0 && document.querySelectorAll('.sm-board [data-node][data-active=true]').length>1", "핵심 질문의 처리 단계와 관련 노드·연결선 표시");
      await click('[data-testid="system-map-locate"]');
      await assert(`${selected(id)} && !document.querySelector('.blueprint-detail').hidden`, `질문 ${offset + 2}에서 ${id} 담당 코드로 이동`);
    }
    await click('[data-testid="sidebar-toggle"]');
    await click('[data-testid="new-conversation"]');
    await assert("!document.querySelector('main.work').hidden && document.querySelector('[data-testid=prompt-input]').value==='지도 왕복 초안'", "같은 빈 대화로 돌아와도 기존 초안 유지");
    // 앞에서 IPC로 만든 대화를 실제 목록에서 열고 새 대화를 선택해 화면과 Native의 선택을 맞춘다.
    const setDraft = async (value: string) => evaluate(`(() => {
      const input = document.querySelector('[data-testid=prompt-input]');
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set.call(input,${JSON.stringify(value)});
      input.dispatchEvent(new Event('input',{bubbles:true}));
      input.focus();
    })()`);
    await setDraft("");
    await click('[data-testid="conversation-item"]');
    await assert("document.querySelector('[data-testid=conversation-item][aria-current=true]') && !document.querySelector('[data-testid=new-conversation]').disabled", "합성 저장 대화 선택");
    await click('[data-testid="new-conversation"]');
    await assert("!document.querySelector('[data-testid=conversation-item][aria-current=true]') && !document.querySelector('[data-testid=prompt-input]').disabled", "실행할 새 대화 준비");
    await setDraft("승인 대기 중 복귀 확인");
    await key("Enter");
    const approvalPending = "window.www.listSessions().then(s=>s.some(tab=>tab.approvalCount===1))";
    await assert(approvalPending, "합성 실행이 승인 대기에 진입");
    await click('[data-testid="ecosystem-nav"]');
    const currentRow = '[data-testid=conversation-item][aria-current=true]';
    await assert(`document.querySelector('${currentRow}')?.disabled===false && document.querySelector('[data-testid=new-conversation]').disabled && document.querySelector('[data-testid=conversation-item]:not([aria-current])')?.disabled`, "실행 중 현재 대화만 복귀 가능");
    await click(currentRow);
    await assert(`!document.querySelector('main.work').hidden && ${approvalPending}`, "현재 대화 복귀 후 승인 대기 유지");
    await click('[data-testid="monitoring-nav"]');
    await assert("document.querySelector('.monitoring-sessions')?.checkVisibility() && document.querySelector('.monitoring-sessions li button[aria-label$=\"승인 대기 열기\"]')", "열린 대화 모니터에서 실제 승인 대기 탭을 표시");
    await click('.monitoring-sessions li button[aria-label$="승인 대기 열기"]');
    await assert("document.querySelector('.session-surface:not([hidden]) main.work:not([hidden])')", "모니터 목록에서 대상 대화로 전환");
    await assert("document.activeElement?.matches('[data-testid=approval-card].open')", "모니터에서 같은 세션의 대기 중인 승인 카드로 복귀");
    const approvingTab = await evaluate("document.querySelector('.session-surface:not([hidden])')?.dataset.sessionId");
    const otherTab = await evaluate(`(async()=>{
      const selection = await window.www.workspace(${JSON.stringify(approvingTab)});
      const tab = await window.www.createSession(selection);
      const otherSelection = await window.www.workspace(tab.id);
      await window.www.switchProject(otherSelection, "probe-alternate-monitor");
      return tab.id;
    })()`);
    await click('[data-testid="monitoring-nav"]');
    const monitorItem = '.session-surface:not([hidden]) .monitoring-sessions li button';
    await assert(`document.querySelector('${monitorItem}[aria-label^="alternate-monitor "]') && document.querySelector('${monitorItem}[aria-label$="승인 대기 열기"]')`, "서로 다른 두 프로젝트의 열린 대화와 현재 상태를 함께 표시");
    await click(`${monitorItem}[aria-label^="alternate-monitor "]`);
    await assert(`document.querySelector('.session-surface:not([hidden])')?.dataset.sessionId===${JSON.stringify(otherTab)} && document.querySelector('.session-surface:not([hidden]) .monitoring-sessions')?.checkVisibility() && !document.querySelector('.session-surface:not([hidden]) [data-testid=approval-card].open')`, "다른 프로젝트로 이동해도 승인 기록이 섞이지 않음");
    await click(`${monitorItem}[aria-label$="승인 대기 열기"]`);
    await assert(`document.querySelector('.session-surface:not([hidden])')?.dataset.sessionId===${JSON.stringify(approvingTab)} && document.activeElement?.matches('[data-testid=approval-card].open')`, "다른 프로젝트의 모니터에서 승인 대기 원래 탭으로 이동");
    const result = { result: "passed", checks, evidence: path.relative(root, directory), coverage: "실제 Electron DOM·CDP 입력·화면 캡처, Native는 합성 fixture" };
    await fs.writeFile(path.join(directory, "result.json"), JSON.stringify(result, null, 2) + "\n");
    console.log(JSON.stringify(result));
  } finally { await output.close(); }
} catch (error) {
  const result = { result: "failed", error: String(error), checks, evidence: path.relative(root, directory) };
  await fs.writeFile(path.join(directory, "result.json"), JSON.stringify(result, null, 2) + "\n");
  console.error(JSON.stringify(result));
  process.exitCode = 1;
} finally {
  socket?.close();
  if (child && child.exitCode === null) {
    child.kill("SIGTERM");
    await Promise.race([new Promise<void>((resolve) => child!.once("close", () => resolve())), pause(3000)]);
    if (child.exitCode === null) child.kill("SIGKILL");
  }
}
