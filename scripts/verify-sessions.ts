#!/usr/bin/env node
// 실제 Electron·IPC·stdio 검증이며 Native는 합성 fixture다.
import { createPressPrompt } from "./verification/prompt-key.ts";
import      { seedProbeProjects } from "./verification/project-catalog-fixture.ts" ;
import      { spawn             } from "node:child_process"                        ;
import      { promises as fs    } from "node:fs"                                   ;
import      { createServer      } from "node:net"                                  ;
import path from "node:path";
import      { fileURLToPath     } from "node:url"                                  ;

type Data = Record<string, unknown>;
const obj       = (value: unknown): Data => value && typeof value === "object" && !Array.isArray(value) ? value as Data : {} ;
const root      = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")                                           ;
const evidence  = await fs.mkdtemp(path.join(root, ".www/evidence/sessions-ui-"))                                            ;
const workspace = path.join(evidence, "workspace")                                                                           ;
await fs.mkdir(workspace);
await seedProbeProjects(root, path.join(evidence, "profile"), [workspace]);
const checks: string[] = []                                                                    ;
const pause            = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms)) ;
const server           = createServer()                                                        ;
await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
const address = server.address();
if (!address || typeof address === "string") throw Error("포트 없음");
const port = address.port;
await new Promise<void>(resolve => server.close(() => resolve()));
const stdout                 = await fs.open(path.join(evidence, "electron.stdout"), "w")                                                                                                                                                                                                                ;
const stderr                 = await fs.open(path.join(evidence, "electron.stderr"), "w")                                                                                                                                                                                                                ;
const env: NodeJS.ProcessEnv = { ...process.env, WWW_PROBE_PATH: path.join(evidence, "disabled.json"), WWW_NATIVE_PROBE: "1", WWW_PROBE_WORKSPACE: workspace, WWW_CODEX_BIN: path.join(root, "test/fixtures/sessions-app-server.ts"), WWW_PROBE_NATIVE_REPORTS: "0", WWW_SESSION_FIXTURE_DIR: evidence } ;
delete env.ELECTRON_RUN_AS_NODE;
const child                  = spawn(path.join(root, "node_modules/electron/dist/Electron.app/Contents/MacOS/Electron"), [root, `--remote-debugging-port=${port}`, `--user-data-dir=${path.join(evidence, "profile")}`], { cwd: root, env, stdio: ["ignore", stdout.fd, stderr.fd] }) ;
let socket: WebSocket | null = null                                                                                                                                                                                                                                                   ;
try {
  let endpoint = "";
  for (let i = 0; i < 400 && !endpoint; i++) {
    if (child.exitCode !== null) throw Error(`Electron 조기 종료: ${child.exitCode}`);
    try { const targets: unknown = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json(); if (Array.isArray(targets)) endpoint = String(obj(targets.find(value => obj(value).type === "page")).webSocketDebuggerUrl ?? ""); } catch {}
    if (!endpoint) await pause(50);
  }
  if (!endpoint) throw Error("CDP 연결 실패");
  socket = new WebSocket(endpoint);
  await new Promise<void>((resolve, reject) => { socket!.addEventListener("open", () => resolve(), { once: true }); socket!.addEventListener("error", () => reject(Error("CDP 연결 오류")), { once: true }); });
  let nextId    = 0                                                                                ;
  const pending = new Map<number, { resolve(value: unknown): void; reject(error: Error): void }>() ;
  socket.addEventListener("message", event => { const message = obj(JSON.parse(String(event.data))); if (typeof message.id !== "number") return; const waiter = pending.get(message.id); if (!waiter) return; pending.delete(message.id); if (message.error) waiter.reject(Error(JSON.stringify(message.error))); else waiter.resolve(message.result); });
  const command  = (method: string, params: Data = {}): Promise<unknown> => new Promise((resolve, reject) => { const id = ++nextId; pending.set(id, { resolve, reject }); socket!.send(JSON.stringify({ id, method, params })); })                                                                       ;
  const evaluate = async (expression: string) => { const value = obj(await command("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true, userGesture: true })); if (value.exceptionDetails) throw Error(JSON.stringify(value.exceptionDetails)); return obj(value.result).value; }  ;
  const wait     = async (expression: string, label: string) => { for (let i = 0; i < 400; i++) { if (await evaluate(`(async()=>Boolean(await (${expression})))()`)) { checks.push(label); return; } await pause(50); } throw Error(`${label}: ${String(await evaluate("document.body.innerText"))}`); } ;
  const pressPrompt = createPressPrompt(evaluate, command);
  const click         = async (selector: string) => { await evaluate(`(()=>{const n=document.querySelector(${JSON.stringify(selector)});if(!(n instanceof HTMLElement)||n.closest('[hidden]')||('disabled' in n&&n.disabled))throw Error('클릭 불가: '+${JSON.stringify(selector)});n.click()})()`); }                                                                   ;
  const input         = async (id: string, value: string) => { await evaluate(`(()=>{const n=document.querySelector(${JSON.stringify(`[data-session-id="${id}"] [data-testid="prompt-input"]`)});Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set.call(n,${JSON.stringify(value)});n.dispatchEvent(new Event('input',{bubbles:true}))})()`); } ;
  const surface       = (id: string) => `[data-session-id="${id}"]`                                                                                                                                                                                                                                                                                                      ;
  const tab           = (id: string) => `[id="session-tab-${id}"]`                                                                                                                                                                                                                                                                                                       ;
  const activeSurface = ".session-surface:not([hidden])"                                                                                                                                                                                                                                                                                                                 ;
  const switcher      = activeSurface + " .sidebar:not([hidden]) .session-tabs-switcher"                                                                                                                                                                                                                                                                                 ;
  const focusedTab    = (id: string) => `document.activeElement.id===${JSON.stringify("session-tab-" + id)}`                                                                                                                                                                                                                                                             ;
  const key = async (name: string) => {
    await command("Input.dispatchKeyEvent", { type: "keyDown", key: name });
    await command("Input.dispatchKeyEvent", { type: "keyUp", key: name });
  };
  const select = async (id: string) => { await click(tab(id)); await wait(`document.querySelector(${JSON.stringify(surface(id))})?.hidden===false`, `탭 ${id} 활성화`); };
  const chat = async (id: string) => {
    await wait(`document.querySelector(${JSON.stringify(surface(id) + ' [data-testid="prompt-input"]')})`, "세션 화면 준비");
    if (await evaluate(`Boolean(document.querySelector(${JSON.stringify(surface(id) + ':not([hidden]) main.work:not([hidden])')}))`)) return;
    const activeNav=surface(id)+' .target-sidebar:not([hidden]) [data-testid="chat-nav"]';
    if (await evaluate("Boolean(document.querySelector("+JSON.stringify(activeNav)+"))")) {
      await click(activeNav);
      return;
    }
    const globalNav=surface(id)+' [data-testid="global-dashboard-nav"]';
    await wait("document.querySelector("+JSON.stringify(globalNav)+")", "전체 대시보드 선택 준비");
    await click(globalNav);
    const currentWorkspace = surface(id) + ' [data-testid="open-current-workspace"]:not(:disabled)' ;
    const openWww          = surface(id) + ' [data-testid="open-www"]:not(:disabled)'               ;
    const hasCurrent       = `Boolean(document.querySelector(${JSON.stringify(currentWorkspace)}))` ;
    await wait(`${hasCurrent} || document.querySelector(${JSON.stringify(openWww)})`, "현재 프로젝트 준비");
    await click(await evaluate(hasCurrent) ? currentWorkspace : openWww);
    await wait(`document.querySelector(${JSON.stringify(surface(id) + ' [data-testid="target-dashboard"]')})`, "프로젝트 대시보드 진입");
    await click(surface(id) + ' [data-testid="chat-nav"]');
  };
  const sessions   = async () => { const rows = await evaluate("window.www.listSessions()"); if (!Array.isArray(rows)) throw Error("세션 목록 없음"); return rows.map(obj); }                                                      ;
  const calls      = async () => (await fs.readFile(path.join(evidence, "calls.jsonl"), "utf8")).trim().split("\n").map(line => obj(JSON.parse(line)))                                                                             ;
  const screenshot = async (name: string) => { const value = obj(await command("Page.captureScreenshot", { format: "png" })); await fs.writeFile(path.join(evidence, name + ".png"), Buffer.from(String(value.data), "base64")); } ;
  await command("Emulation.setFocusEmulationEnabled", { enabled: true });
  await wait(`document.querySelector(${JSON.stringify(switcher)})?.open===false && !document.querySelector('main.work .session-tabs-bar')`, "전체 대시보드에서는 사이드바 메뉴 안에 초기 탭이 접혀 있음");
  await wait(`(() => {
    const current = document.querySelector('.home-sidebar .home-project-entry[aria-current=true]');
    const rows = Array.from(document.querySelectorAll('.home-sidebar .home-project-entry'));
    return current && rows.length >= 2 && rows.every(row => getComputedStyle(row).borderTopWidth === '0px') &&
      rows.some(row => row !== current && getComputedStyle(row).backgroundColor === 'rgba(0, 0, 0, 0)');
  })()`, "왼쪽 프로젝트는 테두리 없는 행이며 현재 프로젝트만 배경으로 구별");
  await screenshot("project-list");
  const first = (await sessions())[0] ;
  const a     = String(first?.id)     ;
  // 실제 시계를 가속하지 않고 이 세션에서 생긴 타이머의 등록·해제만 추적한다.
  await evaluate(`(() => {
    const start = window.setInterval, cancel = window.clearInterval, periods = new Map();
    window.setInterval = (fn, ms, ...args) => {
      const id = start.call(window, fn, ms, ...args);
      periods.set(id, ms);
      return id;
    };
    window.clearInterval = id => { periods.delete(id); cancel.call(window, id); };
    window.sessionPeriods = () => Array.from(periods.values());
    window.dashboardTimer = () => Array.from(periods).find(([, ms]) => ms === 15000)?.[0];
    window.restorePeriods = () => {
      window.setInterval = start; window.clearInterval = cancel;
      delete window.sessionPeriods; delete window.dashboardTimer; delete window.restorePeriods;
    };
  })()`);
  await chat(a);
  await wait("document.querySelector('main.work:not([hidden]) > .session-tabs-bar [role=tablist][aria-orientation=horizontal]') && !document.querySelector('.session-shell > .session-tabs-bar')", "대화 본문에만 가로 탭 표시");
  await wait("document.querySelector('[data-testid=activity-panel][hidden]') && !document.querySelector('[data-testid=activity-turn-select]')", "첫 모니터 열기 전 대화 활동 본문은 생성하지 않음");
  await click(surface(a) + ' [data-testid="reports-nav"]');
  await wait("document.querySelector('main.reports-work') && window.sessionPeriods().includes(5000)", "보고서를 열면 갱신 타이머 시작");
  await click(surface(a) + ' [data-testid="dashboard-nav"]');
  await wait("window.sessionPeriods().includes(15000) && !window.sessionPeriods().includes(5000)", "보고서를 벗어나면 보고서 갱신을 멈추고 대시보드만 갱신");
  await click(surface(a) + ' [data-testid="chat-nav"]');
  await wait("!window.sessionPeriods().includes(15000)", "채팅 복귀 시 대시보드 타이머 해제");
  await wait("window.www.feedback === undefined", "피드백 서비스가 없는 검증 호스트는 피드백 조회를 노출하지 않음");
  await screenshot("chat-tabs");
  await input(a, "session-A");
  await pressPrompt("Enter", surface(a));
  await wait(`window.www.listSessions().then(s=>s.find(x=>x.id===${JSON.stringify(a)})?.approvalCount===1)`, "A 승인과 실행 중");
  const firstSession = (await sessions()).find(item => item.id === a) ;
  const threadA      = String(firstSession?.threadId)                 ;
  const expandCommand = async (session: string) => {
    const processDetails = surface(session) + ' [data-testid="turn-process"] details';
    await wait(`Boolean(document.querySelector(${JSON.stringify(processDetails)}))`, "세션별 작업 과정 준비");
    await evaluate(`(()=>{const d=document.querySelector(${JSON.stringify(processDetails)});if(!d.open)d.querySelector("summary").click()})()`);
    const toggle = surface(session) + ' .command-card .command-heading';
    await wait(`Boolean(document.querySelector(${JSON.stringify(toggle)}))`, "세션별 명령 한 줄 요약");
    await evaluate(`(()=>{const n=document.querySelector(${JSON.stringify(toggle)});if(n.getAttribute("aria-expanded")==="false")n.click()})()`);
  };
  await expandCommand(a);
  await pause(1800);
  // 명령 카드의 두 미리보기만 추적한다. 스트리밍 중 새로 등록한 관찰자와 활성 개수를 구분한다.
  const card = JSON.stringify(surface(a) + " .command-card");
  await evaluate(`(() => {
    const target = document.querySelector(${card});
    const resize = window.ResizeObserver, intersection = window.IntersectionObserver;
    const active = new Set();
    let starts = 0;
    const track = Base => class extends Base {
      observe(element, ...args) {
        if (target.contains(element) && element.closest(".command-preview-section")) {
          active.add(this);
          starts++;
        }
        return super.observe(element, ...args);
      }
      disconnect() { active.delete(this); super.disconnect(); }
    };
    window.ResizeObserver = track(resize);
    window.IntersectionObserver = track(intersection);
    window.previewObservers = () => ({ active: active.size, starts });
    window.restoreObservers = () => {
      window.ResizeObserver = resize;
      window.IntersectionObserver = intersection;
      delete window.previewObservers;
      delete window.restoreObservers;
    };
    target.querySelector(".command-heading").click();
  })()`);
  await wait("window.previewObservers().active === 4", "접힌 명령과 출력의 크기·교차 관찰자 등록");
  const output = `document.querySelector(${card}).querySelector('[data-testid=command-output-sample] pre')?.textContent`;
  const firstOutput = await evaluate(output);
  await wait(`${output} !== ${JSON.stringify(firstOutput)} && window.previewObservers().starts === 4`, "실시간 출력 변경 시 관찰자 재사용");
  await click(surface(a) + ' [data-testid="monitoring-nav"]');
  await wait("window.previewObservers().active === 0", "채팅을 숨기면 명령 미리보기 관찰 중지");
  await chat(a);
  await wait("window.previewObservers().active === 4", "채팅 복귀 시 명령 미리보기 관찰 재개");
  await expandCommand(a);
  await wait("window.previewObservers().active === 0", "명령을 펼치면 미리보기 관찰 해제");
  await evaluate("window.restoreObservers()");
  await wait(`(()=>{const t=document.querySelector(${JSON.stringify(surface(a) + ' .transcript')});return t.scrollHeight>t.clientHeight})()`, "A 읽기 위치를 확인할 스크롤 영역");
  await evaluate(`(()=>{const t=document.querySelector(${JSON.stringify(surface(a) + ' .transcript')});t.scrollTop=0;t.dispatchEvent(new Event('scroll'))})()`);
  await wait("window.sessionPeriods().includes(1000)", "실행 중인 명령의 경과 시간 갱신");
  await input(a, "A 초안 보존");
  await click(surface(a) + ' [data-testid="monitoring-nav"]');
  await wait(`document.querySelector(${JSON.stringify(switcher)})?.open===false`, "모니터링에서는 대화 메뉴를 먼저 접어서 표시");
  await click(surface(a) + ' [data-testid="view-page-nav"]');
  await wait("document.querySelector('.home-sidebar .session-tabs-switcher') && document.querySelectorAll('.session-tabs-switcher').length===1 && document.querySelectorAll('[role=tab]').length===1", "프로젝트 목록을 열어도 현재 대화 탭과 접근성 ID가 하나만 존재");
  await click(switcher + " > summary");
  await wait(`document.querySelector(${JSON.stringify(switcher)})?.open`, "프로젝트 목록에서 대화 메뉴 열기");
  await click(surface(a) + ' [data-testid="project-list-close"]');
  await wait(`document.querySelector(${JSON.stringify(switcher)})?.open===false`, "프로젝트 목록을 닫고 모니터링의 대화 메뉴로 복귀");
  await click(switcher + " > summary");
  await wait(`document.querySelector(${JSON.stringify(switcher + " [role=tablist][aria-orientation=vertical]")}) && document.querySelector(${JSON.stringify(switcher)})?.open`, "모니터링에서 사이드바 세로 탭을 열어 전환 가능");
  await click('[aria-label="새 대화 탭 추가"]');
  await wait("document.querySelectorAll('[role=tab]').length===2", "두 번째 독립 탭 생성");
  const second = (await sessions()).find(item => item.id !== a) ;
  const b      = String(second?.id)                             ;
  if (obj(firstSession?.workspace).workspaceKey !== obj(second?.workspace).workspaceKey) throw Error("새 탭이 프로젝트를 복제하지 않았습니다.");
  await chat(b);
  await wait(focusedTab(b), "모니터링에서 추가한 새 탭에 초점 이동");
  await wait("!window.sessionPeriods().includes(1000)", "비활성 탭은 실행을 이어가되 명령·모니터 경과 시간 갱신 중지");
  const beforeOpen = await calls()                                                                                                                                                                                           ;
  const collision  = String(await evaluate(`(async()=>{try{await window.www.openConversation(await window.www.workspace(${JSON.stringify(b)}),${JSON.stringify(threadA)});return 'allowed'}catch(e){return String(e)}})()`)) ;
  if (collision === "allowed" || !collision.includes("다른 탭")) throw Error("다른 탭 소유 thread 열기 거부 실패: " + collision);
  const afterOpen = await calls();
  if (afterOpen.slice(beforeOpen.length).some(call => call.method === "thread/read" && obj(call.params).threadId === threadA)) throw Error("중복 thread/read가 Native에 전달됐습니다.");
  checks.push("B는 A 소유 thread를 IPC에서 거부하고 Native read 미호출");
  await input(b, "session-B");
  await pressPrompt("Enter", surface(b));
  await wait(`window.www.listSessions().then(s=>s.filter(x=>x.busy&&x.approvalCount===1).length===2)`, "두 세션 동시 실행·동일 ID 승인 대기");
  const live    = await sessions()                                   ;
  const threadB = String(live.find(item => item.id === b)?.threadId) ;
  if (!threadA || !threadB || threadA === threadB) throw Error("서로 다른 Native thread가 아닙니다.");
  const events   = obj(await evaluate(`(async()=>{const a=await window.www.workspace(${JSON.stringify(a)}),b=await window.www.workspace(${JSON.stringify(b)});return {a:await window.www.events(a),b:await window.www.events(b)}})()`)) ;
  const request  = (key: string) => (Array.isArray(events[key]) ? events[key] as Data[] : []).find(event => event.kind === "request" && event.requestId === 42)                                                                         ;
  const requestA = request("a")                                                                                                                                                                                                         ;
  const requestB = request("b")                                                                                                                                                                                                         ;
  if (!requestA?.approvalToken || !requestB?.approvalToken || requestA.approvalToken === requestB.approvalToken) throw Error("승인 토큰 격리 실패");
  const callsBeforeToken = await calls()                                                                                                                                                                                                             ;
  const misuse           = String(await evaluate(`(async()=>{try{await window.www.respond(await window.www.workspace(${JSON.stringify(b)}),42,'accept',${JSON.stringify(requestA.approvalToken)});return 'allowed'}catch(e){return String(e)}})()`)) ;
  if (misuse === "allowed" || !misuse.includes("다른 대화 탭")) throw Error("다른 탭 토큰 거부 실패: " + misuse);
  if ((await calls()).slice(callsBeforeToken.length).some(row => !row.method && row.id === 42)) throw Error("오용 토큰이 Native에 전달됐습니다.");
  checks.push("같은 requestId 42의 서로 다른 토큰과 교차 오용 거부");
  for (const session of [a,b]) await expandCommand(session);
  await wait(`document.querySelector(${JSON.stringify(surface(a) + ' .command-card pre')})?.textContent.includes('session-A-tick-') && document.querySelector(${JSON.stringify(surface(b) + ' .command-card pre')})?.textContent.includes('session-B-tick-')`, "양쪽 Native 출력 스트리밍");
  const before = String(await evaluate(`document.querySelector(${JSON.stringify(surface(a) + ' .command-card pre')}).textContent`));
  await pause(500);
  const after = String(await evaluate(`document.querySelector(${JSON.stringify(surface(a) + ' .command-card pre')}).textContent`));
  if (before === after) throw Error("백그라운드 A 출력이 진행되지 않았습니다.");
  await evaluate(`document.querySelector(${JSON.stringify(tab(b))}).focus()`);
  await key("ArrowLeft");
  await wait(`${focusedTab(a)} && document.querySelector(${JSON.stringify(switcher)})?.open`, "대화 좌측 방향키가 모니터링 탭을 열고 사이드바 항목에 초점 이동");
  await key("ArrowDown");
  await wait(`${focusedTab(b)} && document.activeElement.closest('main.work')`, "사이드바 아래 방향키가 대화 본문의 탭과 초점을 복원");
  await key("Home");
  await wait(focusedTab(a), "Home 키가 첫 탭으로 이동");
  await key("End");
  await wait(focusedTab(b), "End 키가 마지막 탭으로 이동");
  await select(a);
  await wait(`document.querySelector(${JSON.stringify(surface(a) + ' [data-testid="prompt-input"]')}).value==='A 초안 보존' && !document.querySelector(${JSON.stringify(surface(a) + ' [data-testid="activity-panel"]')}).hidden && document.querySelector(${JSON.stringify(surface(a) + ' .transcript')}).scrollTop<2`, "A 초안·읽기 위치·상세 패널 보존");
  await wait(`document.querySelector(${JSON.stringify(tab(a))}).parentElement.querySelector('.session-tab-close').disabled && document.querySelector(${JSON.stringify(tab(b))}).parentElement.querySelector('.session-tab-close').disabled`, "실행·승인 탭 닫기 UI 제한");
  const closeBusy = String(await evaluate(`window.www.closeSession(${JSON.stringify(a)}).then(()=> 'allowed',e=>String(e))`));
  if (closeBusy === "allowed") throw Error("실행 탭 직접 닫기가 허용됐습니다.");
  await click(surface(a) + ' [data-testid="monitoring-return-chat"]');
  await click(surface(a) + ' .approval.open [data-decision="accept"]');
  await wait(`window.www.listSessions().then(s=>s.find(x=>x.id===${JSON.stringify(a)})?.approvalCount===0 && s.find(x=>x.id===${JSON.stringify(b)})?.approvalCount===1)`, "A 승인 후 B 승인 대기 유지");
  await pressPrompt("Escape", surface(a));
  await wait(`window.www.listSessions().then(s=>!s.find(x=>x.id===${JSON.stringify(a)})?.busy && s.find(x=>x.id===${JSON.stringify(b)})?.busy)`, "A 중단 후 B 실행 유지");
  await wait(`document.querySelector(${JSON.stringify(tab(a))}).parentElement.querySelector('.session-tab-close').disabled`, "초안 있는 유휴 탭 닫기 UI 제한");
  await input(a, "");
  await wait(`!document.querySelector(${JSON.stringify(tab(a))}).parentElement.querySelector('.session-tab-close').disabled`, "초안 제거 후 닫기 가능");
  const allCalls = await calls()                                                                                                      ;
  const pidA     = Number(allCalls.find(row => row.method === "turn/start" && JSON.stringify(row.params).includes("session-A"))?.pid) ;
  const pidB     = Number(allCalls.find(row => row.method === "turn/start" && JSON.stringify(row.params).includes("session-B"))?.pid) ;
  if (!pidA || !pidB || pidA === pidB) throw Error("별도 Native PID 근거가 없습니다.");
  await click(tab(a) + ' + .session-tab-close');
  await wait(`window.www.listSessions().then(s=>s.length===1&&s[0].id===${JSON.stringify(b)})`, "유휴 A 탭 제거와 B 보존");
  let exited = false;
  for (let i = 0; i < 100; i++) { try { process.kill(pidA, 0); } catch { exited = true; break; } await pause(50); }
  if (!exited) throw Error("닫은 A Native 프로세스가 살아 있습니다.");
  checks.push("유휴 탭 닫기 후 실제 자식 PID 종료");
  await wait(focusedTab(b), "현재 탭을 닫으면 남은 대화 탭으로 초점 복원");
  await wait(`document.querySelector(${JSON.stringify(surface(b) + ' .approval.open')})`, "B 승인 요청 보존");
  await click(surface(b) + ' .approval.open [data-decision="accept"]');
  await pressPrompt("Escape", surface(b));
  await wait(`window.www.listSessions().then(s=>s.length===1&&!s[0].busy)`, "B 종료");
  const lastClose = String(await evaluate(`window.www.closeSession(${JSON.stringify(b)}).then(()=> 'allowed',e=>String(e))`));
  if (lastClose === "allowed") throw Error("마지막 탭 직접 닫기가 허용됐습니다.");
  await wait(`document.querySelector(${JSON.stringify(tab(b))}).parentElement.querySelector('.session-tab-close').disabled`, "마지막 탭 UI 닫기 제한");
  await click('[aria-label="새 대화 탭 추가"]');
  await wait("document.querySelectorAll('[role=tab]').length===2", "프로젝트 격리용 탭 생성");
  const c     = String((await sessions()).find(item => item.id !== b)?.id) ;
  const clone = (await sessions()).find(item => item.id === c)             ;
  if (obj(clone?.workspace).workspaceKey !== obj(second?.workspace).workspaceKey) throw Error("신규 탭 프로젝트 복제 실패");
  await select(b);
  await input(b, "숨은 대화 초안");
  await click(surface(b) + ' [data-testid="new-conversation"]');
  await wait(`document.querySelector(${JSON.stringify(surface(b) + ' [data-testid="prompt-input"]')}).value==='' && document.querySelector(${JSON.stringify(tab(b))}).parentElement.querySelector('.session-tab-close').disabled`, "같은 탭의 숨은 대화 초안도 탭 닫기 차단");
  await wait(`document.querySelector(${JSON.stringify(surface(b) + ` [data-thread-id="${threadB}"]`)})`, "초안 보관 대화 목록");
  await click(surface(b) + ` [data-thread-id="${threadB}"]`);
  await wait(`document.querySelector(${JSON.stringify(surface(b) + ' [data-testid="prompt-input"]')}).value==='숨은 대화 초안'`, "숨은 대화 초안 복원");
  await input(b, "");
  await evaluate(`(async() => {
    const input = document.querySelector(${JSON.stringify(surface(b) + ' [data-testid="prompt-input"]')});
    const canvas=document.createElement("canvas");
    canvas.width=4;
    canvas.height=4;
    canvas.getContext("2d").fillRect(0,0,4,4);
    const png=await new Promise(resolve=>canvas.toBlob(resolve,"image/png"));
    const data=new DataTransfer();
    data.items.add(new File([png],"draft.png",{type:"image/png"}));
    input.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }));
  })()`);
  const imageDraft = `document.querySelector(${JSON.stringify(surface(b) + ' [data-testid="chat-attachment"] img')})`;

  const closeDraftTab = `document.querySelector(${JSON.stringify(tab(b))}).parentElement.querySelector('.session-tab-close')`;
  await wait(`!!${imageDraft} && ${closeDraftTab}.disabled`, "텍스트 없이 이미지 첨부가 남은 탭 닫기 차단");
  await click(surface(b) + ' [data-testid="new-conversation"]');
  await wait("!" + imageDraft + " && " + closeDraftTab + ".disabled && !" +
    `document.querySelector(${JSON.stringify(surface(b) + ' [data-testid="new-conversation"]')}).disabled`, "다른 대화로 전환한 뒤 이미지 초안이 남은 탭 닫기 차단");
  const previousThread = surface(b) + ` [data-thread-id="${threadB}"]:not(:disabled)`;
  await wait(`document.querySelector(${JSON.stringify(previousThread)})`, "이미지 초안이 있던 대화 선택 가능");
  await click(previousThread);
  await wait(`${imageDraft}?.src.startsWith('blob:') && ${imageDraft}?.naturalWidth>0 && ${closeDraftTab}.disabled`, "첨부가 복원되고 탭 닫기 차단이 유지됨");
  const attachment = JSON.stringify(surface(b) + ' [data-testid="chat-attachment"]');
  await evaluate(`document.querySelector(${attachment}).focus()`);
  await wait(`document.activeElement === document.querySelector(${attachment})`, "복원한 첨부에 키보드 초점");
  await key("Delete");
  await wait(`!${imageDraft} && !${closeDraftTab}.disabled`, "첨부 제거 뒤 탭 닫기 허용");
  await select(c);
  await click(surface(c) + ' [data-testid="view-page-nav"]');
  await wait(`document.querySelector(${JSON.stringify(surface(c) + ' [data-testid="open-www"]')})`, "WWW 프로젝트 선택 준비");
  const favorite = surface(c) + ' [data-group-id="rpa"] .home-project-favorite';
  await wait(`document.querySelector(${JSON.stringify(favorite)})?.getAttribute('aria-pressed')==='false'`, "프로젝트 이름과 즐겨찾기가 별도 버튼으로 표시");
  await click(favorite);
  await wait(`document.querySelector(${JSON.stringify(favorite)})?.getAttribute('aria-pressed')==='true' && document.querySelector(${JSON.stringify(favorite)})?.textContent==='★'`, "별표에서 즐겨찾기 상태 변경");
  await click(surface(c) + ' [data-testid="open-www"]');
  await wait(`window.www.workspace(${JSON.stringify(c)}).then(x=>x.path===${JSON.stringify(root)})`, "C 프로젝트 전환");
  const isolated = obj(await evaluate(`(async()=>({b:await window.www.workspace(${JSON.stringify(b)}),c:await window.www.workspace(${JSON.stringify(c)})}))()`));
  if (obj(isolated.b).path !== workspace || obj(isolated.c).path !== root) throw Error("다른 탭 프로젝트 격리 실패");
  checks.push("새 탭 프로젝트 복제 후 전환은 기존 탭에 영향 없음");
  await select(b);
  await click('[aria-label="새 대화 탭 추가"]');
  await wait("window.www.listSessions().then(rows=>rows.length===3)", "RPA 프로젝트를 복제한 미조회 탭 생성");
  const rpaClone = String((await sessions()).find(item => item.id !== b && item.id !== c)?.id);
  await wait(`window.www.workspace(${JSON.stringify(rpaClone)}).then(w=>w.path===${JSON.stringify(workspace)} && !w.isWww && Boolean(w.wwwWorkspaceKey))`, "새 탭에서 RPA 선택과 WWW 정본 키 확인");
  const listButton = surface(rpaClone) + ' [data-testid="view-page-nav"]';
  await wait(`document.querySelector(${JSON.stringify(listButton)})`, "미조회 RPA 탭의 프로젝트 목록 버튼 준비");
  await click(listButton);
  const rpaSidebar   = surface(rpaClone) + ' .home-sidebar'                                                                                  ;
  const listedRpa    = rpaSidebar + ' [data-group-id="rpa"] .home-project-list .home-project-entry[title=' + JSON.stringify(workspace) + ']' ;
  const mislistedWww = rpaSidebar + ' [data-group-id="rpa"] .home-project-list .home-project-entry[title=' + JSON.stringify(root) + ']'      ;
  await wait(`document.querySelector(${JSON.stringify(listedRpa)}) && document.querySelector(${JSON.stringify(rpaSidebar + ' .home-www')}) && !document.querySelector(${JSON.stringify(mislistedWww)})`, "대시보드 미조회 RPA 탭에서도 등록한 WWW는 전용 행으로만 표시");
  await evaluate(`window.www.closeSession(${JSON.stringify(rpaClone)})`);
  await wait("window.www.listSessions().then(rows=>rows.length===2)", "미조회 RPA 검증 탭 정리");
  await wait(`document.querySelector(${JSON.stringify(surface(b))})?.hidden === false
    && !document.querySelector(${JSON.stringify(tab(c))})
    && !document.querySelector('main.work .tab-project-group')
    && document.querySelector(${JSON.stringify(tab(b) + " + .session-tab-close")})?.disabled`, "RPA의 마지막 탭을 유지하고 WWW 탭과 프로젝트 그룹을 상단에서 제외");
  await click(surface(b) + ' [data-testid="dashboard-nav"]');
  await wait("window.sessionPeriods().filter(ms => ms === 15000).length === 1", "대시보드에 다시 진입하면 주기 갱신 재개");
  const previousDashboardTimer = Number(await evaluate("window.dashboardTimer()"));
  await wait(`document.querySelector(${JSON.stringify(switcher)})`, "다른 프로젝트는 수직 전환 메뉴에서 선택");
  await click(switcher + " > summary");
  await select(c);

  await wait(`window.dashboardTimer() !== ${previousDashboardTimer} && window.sessionPeriods().filter(ms => ms === 15000).length <= 1`, "비활성 프로젝트의 대시보드 타이머 해제와 새 프로젝트의 중복 방지");
  await evaluate("window.restorePeriods()");
  await click('[aria-label="새 대화 탭 추가"]');
  await wait(`document.querySelectorAll('main.work [role=tab]').length===2
    && !document.querySelector(${JSON.stringify(tab(b))})
    && !document.querySelector('main.work .tab-project-name')
    && document.querySelector('main.work .session-tab-create')`, "WWW 세션 두 개와 추가 버튼만 상단에 표시");
  const d = String((await sessions()).find(item => item.id !== b && item.id !== c)?.id);
  await evaluate(`document.querySelector(${JSON.stringify(tab(d))}).focus()`);
  await key("ArrowLeft");
  await wait(focusedTab(c), "왼쪽 화살표는 다른 프로젝트를 건너뛰고 같은 프로젝트의 이전 탭 선택");
  await click(surface(c) + ' [data-testid="chat-nav"]');
  await wait(`document.querySelector(${JSON.stringify(surface(c) + ' main.work [role=tab]')})`, "기존 WWW 탭을 대화 화면으로 전환");
  await evaluate(`document.querySelector(${JSON.stringify(tab(c))}).focus()`);
  await key("ArrowRight");
  await wait(focusedTab(d), "오른쪽 화살표로 새 WWW 대화 복귀");
  await chat(d);
  await input(d, "session-WWW");
  await pressPrompt("Enter", surface(d));
  const active = `window.www.listSessions().then(s=>s.find(x=>x.id===${JSON.stringify(d)}))`;
  await wait(`${active}.then(x=>x?.busy&&x.approvalCount===1)`, "대시보드 미조회 WWW 탭의 활성 대화와 승인");
  const beforeWww = obj(await evaluate(active));
  await click(surface(d) + ' [data-testid="view-page-nav"]');
  const wwwButton = surface(d) + ' .home-www'                                                                       ;
  const rpaList   = surface(d) + ' [data-group-id="rpa"] .home-project-list [data-testid="open-current-workspace"]' ;
  await wait(`document.querySelector(${JSON.stringify(wwwButton)}) && !document.querySelector(${JSON.stringify(rpaList)})`, "등록한 현재 WWW는 대시보드 미조회 상태에도 RPA 목록에서 제외");
  await wait(`document.querySelector(${JSON.stringify(wwwButton)})?.disabled===false`, "실행 중에도 현재 WWW는 재선택 가능");
  await click(wwwButton);
  await wait(`!document.querySelector(${JSON.stringify(surface(d) + ' [data-testid="project-list-close"]')}) && !document.querySelector(${JSON.stringify(surface(d) + ' main.work')})?.hidden`, "현재 WWW 선택은 프로젝트 목록만 닫고 대화 유지");
  const afterWww = obj(await evaluate(active));
  if (obj(afterWww.workspace).selectionEpoch !== obj(beforeWww.workspace).selectionEpoch || afterWww.threadId !== beforeWww.threadId || afterWww.approvalCount !== 1 || afterWww.busy !== true) {
    throw Error("현재 WWW 재선택으로 활성 대화 또는 선택 경계가 바뀌었습니다.");
  }
  checks.push("새 WWW 탭의 재선택 뒤 동일 선택·대화·승인 유지");
  await click(surface(d) + ' .approval.open [data-decision="accept"]');
  await pressPrompt("Escape", surface(d));
  await wait(`${active}.then(x=>!x?.busy)`, "WWW 재선택 검사 세션 종료");
  await screenshot("sessions-final");
  const summary = { result: "passed", evidence, checks, threadA, threadB, pidA, pidB, coverage: "실제 Electron·IPC·별도 stdio 자식, 합성 Native fixture. 실제 모델·Windows·OS IME 미검증." };
  await fs.writeFile(path.join(evidence, "summary.json"), JSON.stringify(summary, null, 2));
  console.log(JSON.stringify(summary));
} catch (error) {
  await fs.writeFile(path.join(evidence, "partial-checks.json"), JSON.stringify(checks, null, 2));
  await fs.writeFile(path.join(evidence, "failure.txt"), String(error));
  console.error(String(error) + "\n증거: " + evidence);
  process.exitCode = 1;
} finally {
  socket?.close();
  child.kill("SIGTERM");
  await Promise.race([new Promise<void>(resolve => child.once("close", () => resolve())), pause(3000)]);
  if (child.exitCode === null) child.kill("SIGKILL");
  await stdout.close();
  await stderr.close();
}
