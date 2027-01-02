/**
 * @architecture arch.native.lifecycle
 * @implements RESP-NATIVE-LIFECYCLE
 */
import { appBuildInfo } from "../platform/model/build-info";
import { app, BrowserWindow, dialog, ipcMain, session as electronSession, shell, type MessageBoxOptions } from "electron";
import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { basename, dirname, extname, join, resolve } from "node:path";
import { openProjectHost } from "../host/main/project-host";
import { createSessionHost } from "../host/main/session-host";
import { DEFAULT_CHAT_THEME, isChatTheme } from "../contracts/model/chat";
import type { DashboardSnapshot } from "../contracts/model/dashboard";
import { reportFileStem } from "../../scripts/workflow/report-names.ts";
import { createBoxboxUpdater } from "./main/boxbox-update";
import { chatWindowWebUrl, resolveChatLinkWindow } from "./main/chat-link-window";

const APP_PATH = app.getAppPath();
const DIST = join(APP_PATH, "dist");
const ARCHIVED_APP = APP_PATH.endsWith(".asar");
const PROBE_PATH = process.env.WWW_PROBE_PATH;
if (PROBE_PATH) {
  const profile = process.argv.find(arg => arg.startsWith("--user-data-dir="))?.slice("--user-data-dir=".length);
  if (!profile) throw new Error("Probe 격리 user-data-dir이 필요합니다.");
  app.setPath("userData", resolve(profile));
}
const ownsInstance = app.requestSingleInstanceLock();
if (!ownsInstance) app.exit(0);
const workspacePath = ARCHIVED_APP ? join(app.getPath("userData"), "workspace") : APP_PATH;
if (ownsInstance && ARCHIVED_APP) mkdirSync(workspacePath, { recursive: true, mode: 0o700 });
const WWW_ROOT = ownsInstance ? realpathSync(workspacePath) : workspacePath;
const sessionHost = createSessionHost(randomUUID(), !!PROBE_PATH);
const { sessions, reportAbort } = sessionHost;
const nativeEntry = process.hrtime.bigint();
let stopping = false;
let window: BrowserWindow | null = null;
let ledger: ReturnType<typeof sessionHost.openLedger>;
let projectHost: ReturnType<typeof openProjectHost>;
const closing = new Set<string>();
let lastSessions = "";
let previewSession: Electron.Session | undefined;
let feedback: ReturnType<typeof projectHost.openFeedback> | null = null;
const feedbackReadiness = new Map<string, boolean>();

function feedbackCanApply(): boolean {
  const open = sessions.list();
  return !stopping && open.length > 0 && open.every(session => {
    const summary = session.summary();
    return feedbackReadiness.get(session.id) === true && !summary.busy && summary.approvalCount === 0;
  });
}

function feedbackThread(value: unknown): string {
  const threadId = sessions.get(sessionId(value)).summary().threadId;
  if (!threadId) throw new Error("대화를 시작한 뒤 WWW 수정 요청을 사용하세요.");
  return threadId;
}

function record(value: unknown): Record<string, unknown> { if (!value || typeof value !== "object") throw new Error("Invalid app-server response"); return value as Record<string, unknown>; }
function publishSessions(): void {
  if (stopping) return;
  const snapshot = sessions.list().map(session => session.summary());
  const fingerprint = JSON.stringify(snapshot);
  if (fingerprint === lastSessions) return;
  lastSessions = fingerprint;
  window?.webContents.send("sessions:changed", snapshot);
}
let mapTimer: ReturnType<typeof setInterval> | undefined;

async function confirmWorkAction(message: string) {
  if (!window || window.isDestroyed()) return false;
  const { response } = await dialog.showMessageBox(window, {
    type: "warning", message: "작업 변경을 확인해 주세요.", detail: message,
    buttons: ["취소", "확인"], cancelId: 0, defaultId: 0,
  });
  return response === 1;
}

function addSession(workspace: string, projectId: string | null) {
  return sessionHost.addSession({
    id: randomUUID(), workspace, projectId, appVersion: appBuildInfo.version,
    ledger, projects: projectHost.projects, wwwRoot: WWW_ROOT, dist: DIST,
    allowDevelopmentTools: !ARCHIVED_APP,
    confirmWorkAction,
    ftaNodeMap: projectHost.ftaNodeMap,
    onEvent: event => window?.webContents.send("app:event", event),
    onResources: snapshot => window?.webContents.send("activity:resources", snapshot),
    onChanged: publishSessions,
    async chooseDirectory(title, createDirectory) {
      const result = await dialog.showOpenDialog(window!, { title, properties: createDirectory ? ["openDirectory", "createDirectory"] : ["openDirectory"] });
      return result.canceled ? null : result.filePaths[0] ?? null;
    },
    async exportReport(document) {
      const result = await dialog.showSaveDialog(window!, { title: "작업 보고서 저장", defaultPath: `${reportFileStem(document.report)}.html`, filters: [{ name: "HTML 보고서", extensions: ["html"] }] });
      if (result.canceled || !result.filePath) return null;
      writeFileSync(result.filePath, document.html, { encoding: "utf8", mode: 0o600 });
      return result.filePath;
    },
    openExternal: url => shell.openExternal(url)
  });
}
function sessionId(value: unknown): string | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== "string" || !value) throw new Error("대화 탭 ID가 올바르지 않습니다.");
  return value;
}
function selectedSession(value: unknown) {
  const expected = record(value);
  const id = sessionId(expected.sessionId);
  // 구형 단일 탭 요청만 명확한 기본 세션으로 보완한다.
  if (id === undefined && sessions.list().length !== 1) throw new Error("여러 대화 탭에서는 세션 ID가 필요합니다.");
  const session = sessions.get(id);
  const selection = { ...expected, sessionId: session.id };
  session.assertSelection(selection);
  return { session, selection };
}
function registerChatTheme(): void {
  const file = join(app.getPath("userData"), "chat-theme.json");
  let theme = DEFAULT_CHAT_THEME;
  try {
    const saved: unknown = JSON.parse(readFileSync(file, "utf8"));
    if (isChatTheme(saved)) theme = saved;
  } catch { /* 저장값이 없거나 읽을 수 없으면 기본 테마를 사용한다. */ }
  ipcMain.handle("chat-theme:get", () => theme);
  ipcMain.handle("chat-theme:set", (_event, value: unknown) => {
    if (!isChatTheme(value)) throw new Error("지원하지 않는 채팅 테마입니다.");
    const temporary = `${file}.${randomUUID()}.tmp`;
    try {
      writeFileSync(temporary, JSON.stringify(value) + "\n", { flag: "wx", mode: 0o600 });
      renameSync(temporary, file);
    } finally { rmSync(temporary, { force: true }); }
    theme = value;
    return theme;
  });
}

let measuring: Promise<void> | undefined;
function measureWorkingTree() {
  if (!measuring) {
    measuring = new Promise<void>((done, fail) => {
      execFile("node", [join(APP_PATH, "scripts/health-history.ts")], { cwd: APP_PATH, timeout: 60000 }, error => {
        if (error) fail(new Error("건전성 분석을 실행하지 못했습니다. Node 설치와 Git 저장소를 확인하세요."));
        else done();
      });
    }).finally(() => { measuring = undefined; });
  }
  return measuring;
}

function healthHistory() {
  const built = join(DIST, "health-history.json");
  const local = join(APP_PATH, ".www", "health-history.json");
  const candidates = [built];
  if (!app.isPackaged && !PROBE_PATH && existsSync(local)) {
    try {
      if (!existsSync(built) || statSync(local).mtimeMs > statSync(built).mtimeMs) candidates.unshift(local);
    } catch { /* 갱신 중 사라진 로컬 이력 대신 빌드 기록을 사용한다. */ }
  }
  let legacy;
  for (const file of candidates) {
    try {
      const report: unknown = JSON.parse(readFileSync(file, "utf8"));
      if (!report || typeof report !== "object" || !("version" in report)
        || ("warning" in report && typeof report.warning !== "string")
        || !("entries" in report) || !Array.isArray(report.entries)) continue;
      const version = report.version;
      if (version !== "v3" && version !== "v2" && version !== "v1") continue;
      if (!report.entries.every(entry => validEntry(entry, version))) continue;
      if (version === "v3") return report;
      if (version === "v2") legacy = report;
      legacy ??= report;
    } catch { /* 건전성 기록이 없어도 기존 구조 지도는 열린다. */ }
  }
  return legacy ?? { version: "v3", entries: [], warning: "건전성 기록을 읽을 수 없습니다. WWW에서 npm run health를 실행해 다시 측정하세요." };
}

function validSampleDetails(rows: unknown, unreached: number, hostOnly: number, outside: number) {
  if (!Array.isArray(rows) || rows.length !== unreached + hostOnly + outside) return false;
  const seen = new Set<string>();
  for (const row of rows) {
    if (!row || typeof row.commit !== "string" || !/^[a-f0-9]{40}$/.test(row.commit)
      || typeof row.path !== "string" || !row.path.startsWith("src/") || row.path.split("/").some((part: string) => part === ".." || part === "." || !part)) return false;
    const key = row.commit + row.path;
    if (seen.has(key)) return false;
    seen.add(key);
    if (row.state === "unreached") unreached--;
    else if (row.state === "hostOnly") hostOnly--;
    else if (row.state === "outside") outside--;
    else return false;
  }
  return !unreached && !hostOnly && !outside;
}

function validCost(value: unknown): boolean {
  if (!value || typeof value !== "object") return false;
  const count = (n: unknown) => typeof n === "number" && Number.isSafeInteger(n) && n >= 0;
  const cost: Record<string, unknown> = Object.fromEntries(Object.entries(value));
  return [cost.edges, cost.runtime, cost.cross, cost.crossRuntime].every(count)
    && Array.isArray(cost.tasks) && cost.tasks.length === 8 && cost.tasks.every((item: unknown) => {
      if (!item || typeof item !== "object") return false;
      const task: Record<string, unknown> = Object.fromEntries(Object.entries(item));
      const sample = task.cochange;
      if (sample !== undefined) {
        if (!sample || typeof sample !== "object") return false;
        const { direct, indirect, original, retained, hostOnly, outside, details } = Object.fromEntries(Object.entries(sample));
        if (![direct, indirect, original, retained, hostOnly].every(count)
          || hostOnly > retained || retained > original || retained - hostOnly > direct + indirect
          || (outside !== undefined && (!count(outside) || direct + indirect > retained - hostOnly + outside))
          || (details !== undefined && (!count(outside) || !validSampleDetails(details, original - retained, hostOnly, outside)))
          || (hostOnly && !task.withHost)) return false;
      }
      const host = task.withHost;
      if (host !== undefined && host !== null && (
        typeof host !== "object" || !("direct" in host) || !("indirect" in host)
        || !count(host.direct) || !count(host.indirect) || !count(task.direct) || !count(task.indirect)
      )) return false;
      return typeof task.name === "string" && [task.files, task.areas, task.neighbors].every(count)
        && ((task.direct === undefined && task.indirect === undefined) || (count(task.direct) && count(task.indirect)))
        && ((task.references === undefined && task.symbols === undefined) || (count(task.references) && count(task.symbols)))
        && Array.isArray(task.missing) && task.missing.every(file => typeof file === "string");
    });
}

function validEntry(value: unknown, version: "v1" | "v2" | "v3"): boolean {
  if (!value || typeof value !== "object") return false;
  const entry: Record<string, unknown> = Object.fromEntries(Object.entries(value));
  if (version !== "v1" ? !validCost(entry.cost) : "cost" in entry) return false;
  return typeof entry.id === "string" && typeof entry.subject === "string" && typeof entry.date === "string"
    && (entry.parent === null || typeof entry.parent === "string") && Number.isFinite(entry.total)
    && Array.isArray(entry.changed) && entry.changed.every(file => typeof file === "string")
    && Array.isArray(entry.metrics) && entry.metrics.length === (version === "v3" ? 6 : 10) && entry.metrics.every((item: unknown) => {
      if (!item || typeof item !== "object") return false;
      const metric: Record<string, unknown> = Object.fromEntries(Object.entries(item));
      return typeof metric.name === "string" && typeof metric.detail === "string" && typeof metric.measure === "string"
        && Number.isFinite(metric.score) && Number.isFinite(metric.max) && Array.isArray(metric.files)
        && metric.files.every(file => typeof file === "string");
    });
}

function registerIpc(): void {
  const boxboxUpdate = createBoxboxUpdater(async (current, latest, changes) => {
    if (!window || stopping) return false;
    const { response } = await dialog.showMessageBox(window, {
      type: "info", title: "BoxBox 업데이트", message: `BoxBox v${current} → v${latest}`,
      detail: `npm에서 boxbox-plugin@${latest}를 설치해 Codex만 업데이트합니다. 설치 후 Codex를 다시 시작하세요.\n\n${changes}`,
      buttons: ["취소", "업데이트 설치"], defaultId: 0, cancelId: 0, noLink: true,
    });
    return response === 1 && !stopping;
  });
  ipcMain.handle("boxbox:update", (_event, target: unknown) => {
    if (!window || _event.senderFrame !== window.webContents.mainFrame) throw Error("WWW 기본 창에서만 업데이트할 수 있습니다.");
    if (PROBE_PATH || ["0", "off", "false"].includes(process.env.BOXBOX_UPDATE_CHECK?.toLowerCase() ?? "")) return null;
    if (target !== undefined && typeof target !== "string") throw Error("설치 버전 오류");
    return boxboxUpdate(target);
  });
  ipcMain.handle("link:open-window", async (event, value: unknown, expected: unknown) => {
    if (!window || event.senderFrame !== window.webContents.mainFrame) {
      return { ok: false, message: "채팅의 대화 탭에서 링크를 열어 주세요." };
    }
    let workspacePath: string;
    try {
      if (typeof record(expected).sessionId !== "string") throw new Error("대화 탭 식별자가 필요합니다.");
      workspacePath = selectedSession(expected).session.summary().workspace.path;
    } catch {
      return { ok: false, message: "대화 탭의 선택이 바뀌었습니다. 현재 대화에서 다시 열어 주세요." };
    }
    const target = await resolveChatLinkWindow(value, [workspacePath, app.getPath("downloads")]);
    try {
      if (!window || window.isDestroyed()) throw new Error("대화 창이 닫혔습니다.");
      selectedSession(expected);
    } catch {
      return { ok: false, message: "링크를 읽는 동안 대화 탭의 선택이 바뀌었습니다." };
    }
    if (!target.ok) return target;
    if (!previewSession) {
      previewSession = electronSession.fromPartition("www-chat-link-preview", { cache: false });
      previewSession.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));
      previewSession.setPermissionCheckHandler(() => false);
      previewSession.on("will-download", event => event.preventDefault());
    }
    const preview = new BrowserWindow({ show: false, width: 1100, height: 800, webPreferences: {
      session: previewSession, sandbox: true, contextIsolation: true, nodeIntegration: false, webviewTag: false,
    } });
    preview.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
    const restrict = (details: { url: string; preventDefault(): void }) => {
      if (target.kind === "local" || !chatWindowWebUrl(details.url)) details.preventDefault();
    };
    preview.webContents.on("will-frame-navigate", restrict);
    preview.webContents.on("will-redirect", restrict);
    const selectionChanged = "링크를 읽는 동안 대화 탭의 선택이 바뀌었습니다.";
    let failure = "새 창에서 링크를 불러오지 못했습니다.";
    let deadline: ReturnType<typeof setTimeout> | undefined;
    let watchSelection: ReturnType<typeof setInterval> | undefined;
    const guard = new Promise<never>((_resolve, reject) => {
      const abort = (message: string) => {
        failure = message;
        reject(new Error(message));
      };
      deadline = setTimeout(() => abort("새 창에서 링크 응답을 기다리는 시간이 초과됐습니다."), 12_000);
      watchSelection = setInterval(() => {
        try { selectedSession(expected); }
        catch { abort(selectionChanged); }
      }, 125);
    });
    try {
      const ready = new Promise<void>(resolveReady => preview.webContents.once("dom-ready", resolveReady));
      await Promise.race([ready, preview.loadURL(target.url), guard]);
      try {
        selectedSession(expected);
      } catch {
        failure = selectionChanged;
        throw new Error(failure);
      }
      preview.show();
      return { ok: true };
    } catch {
      if (!preview.isDestroyed()) preview.destroy();
      return { ok: false, message: failure };
    } finally {
      clearTimeout(deadline);
      clearInterval(watchSelection);
    }
  });
  ipcMain.handle("operations:run", (_event, expected:unknown, value:unknown) => {
    const {session,selection}=selectedSession(expected);
    return projectHost.run(value, {
      check:()=>session.assertSelection(selection),
      dashboard:async()=>await session.invoke("dashboard:get",[selection]) as DashboardSnapshot,
      choose:async()=>{
        const result=await dialog.showOpenDialog(window!,{title:"FTA 실행 로그 폴더",properties:["openDirectory"]});
        return result.canceled?null:result.filePaths[0]??null;
      }
    });
  });
  ipcMain.handle("www:node-map", async (event, refresh: unknown) => {
    if (!window || event.senderFrame !== window.webContents.mainFrame) throw new Error("WWW 창에서만 지도를 조회할 수 있습니다.");
    if (refresh === true && !app.isPackaged && !PROBE_PATH) await measureWorkingTree();
    const archiveTemp = (app.isPackaged || PROBE_PATH) && extname(APP_PATH) === ".asar" ? app.getPath("temp") : undefined;
    return { ...projectHost.wwwNodeMap(archiveTemp), health: healthHistory() };
  });
  const scopedChannels = ["dashboard:get", "dashboard:catalog", "dashboard:decision", "dashboard:link", "verification:retry", "verification:artifact", "rpa:standard", "rpa:node-map", "projects:www", "conversations:list", "conversations:older", "conversations:open", "conversations:new", "activity:refresh", "activity:resources", "projects:list", "projects:favorite", "projects:switch", "projects:connect", "thread:start", "models:list", "thread:compact", "thread:side-question", "thread:goal", "turn:start", "turn:steer", "turn:interrupt", "approval:respond", "events:get"];
  for (const channel of scopedChannels) ipcMain.handle(channel, (event, ...args: unknown[]) => {
    if ((channel === "dashboard:decision" || channel === "dashboard:link" || channel === "verification:retry")
      && (!window || event.senderFrame !== window.webContents.mainFrame)) throw new Error("WWW 기본 창에서만 작업을 변경할 수 있습니다.");
    const { session, selection } = selectedSession(args[0]);
    const payload = args.slice(1);
    const service = feedback;
    if (!service || (channel !== "turn:start" && channel !== "turn:steer")) return session.invoke(channel, [selection, ...payload]);
    feedbackReadiness.set(session.id, false);
    return Promise.resolve(session.invoke(channel, [selection, ...payload])).then(result => {
      try { service.submitAccepted(channel, payload, result); }
      catch (error) { console.warn("WWW 수정 요청 접수에 실패했습니다.", error); }
      return result;
    });
  });
  const unscopedChannels: Record<string, number> = { "workspace:get": 0, "reports:native-status": 0, "reports:native-enabled": 1, "reports:native-retry": 1, "reports:list": 0, "reports:read": 1, "reports:choose": 0, "reports:export": 1, "development:policy": 0, "development:status": 1, "development:complete": 1, "link:open": 1 };
  for (const [channel, count] of Object.entries(unscopedChannels)) ipcMain.handle(channel, (_event, ...args: unknown[]) => sessions.get(sessionId(args[count])).invoke(channel, args.slice(0, count)));
  if (feedback) {
    const service = feedback;
    ipcMain.handle("feedback:status", (_event, value: unknown) => service.snapshot(sessions.get(sessionId(value)).summary().threadId));
    ipcMain.handle("feedback:configure", (_event, value: unknown) => service.configure(value));
    ipcMain.handle("feedback:readiness", (_event, value: unknown, ready: unknown) => {
      if (typeof ready !== "boolean") throw new Error("앱 교체 가능 상태가 올바르지 않습니다.");
      const session = sessions.get(sessionId(value));
      feedbackReadiness.set(session.id, ready);
      service.maybeApply();
    });
    ipcMain.handle("feedback:submit", (_event, value: unknown, input: unknown) => {
      if (typeof input !== "string" || !service.submit(feedbackThread(value), randomUUID(), input, true)) {
        throw new Error("자동 수정 설정과 요청 내용을 확인하세요.");
      }
    });
    ipcMain.handle("feedback:decide", (_event, session: unknown, id: unknown, sha: unknown, accepted: unknown) => {
      service.decide(feedbackThread(session), id, sha, accepted);
    });
    ipcMain.handle("feedback:report", async (_event, session: unknown, id: unknown) => {
      const error = await shell.openPath(service.report(feedbackThread(session), id));
      if (error) throw new Error(error);
    });
  }
  ipcMain.handle("sessions:list", (_event, withClock) => {
    const items = sessions.list().map(session => session.summary());
    if (withClock !== true) return items;
    const now = performance.now();
    return { items, now, origin: Date.now() - now };
  });
  ipcMain.handle("sessions:create", async (_event, expected: unknown) => {
    if (stopping) throw new Error("앱 종료 중");
    const source = expected === undefined ? sessions.get() : selectedSession(expected).session;
    if (closing.has(source.id)) throw new Error("대화 탭을 닫고 있습니다.");
    const context = await source.cloneContext();
    if (stopping || closing.has(source.id)) throw new Error("대화 탭을 닫고 있습니다.");
    return addSession(context.workspace, context.projectId).summary();
  });
  ipcMain.handle("sessions:close", async (_event, value: unknown) => {
    const id = sessionId(value);
    if (id === undefined) throw new Error("닫을 대화 탭 ID가 필요합니다.");
    const session = sessions.get(id);
    session.assertClosable();
    if (closing.has(id)) throw new Error("대화 탭을 닫고 있습니다.");
    if (sessions.list().filter(item => !closing.has(item.id)).length <= 1) throw new Error("마지막 대화 탭은 닫을 수 없습니다.");
    closing.add(id);
    try { await session.stop(); sessions.remove(id); }
    finally { closing.delete(id); feedbackReadiness.delete(id); publishSessions(); feedback?.maybeApply(); }
  });
  ipcMain.handle("probe:ready", () => ({
    enabled: !!PROBE_PATH && process.env.WWW_NATIVE_PROBE !== "1",
    ...(PROBE_PATH ? { windowVisible: window?.isVisible() === true } : {}),
    ...(PROBE_PATH && process.env.WWW_PROBE_ACTIVITY === "1" ? { checkActivity: true } : {}),
    ...(PROBE_PATH && process.env.WWW_PROBE_REPORTS === "1" ? { checkReports: true } : {}),
    ...(PROBE_PATH && process.env.WWW_PROBE_NATIVE_REPORTS === "1" ? { checkNativeReports: true } : {}),
    ...(PROBE_PATH ? { readinessMs: Number(process.hrtime.bigint() - nativeEntry) / 1e6, developmentPolicyAvailable: true } : {}),
    ...(PROBE_PATH && process.env.WWW_PROBE_DEVELOPMENT_WORK_ID ? { developmentWorkId: process.env.WWW_PROBE_DEVELOPMENT_WORK_ID } : {}),
    ...(PROBE_PATH && process.env.WWW_PROBE_EXPECT_DEVELOPMENT_COMPLETE === "1" ? { expectDevelopmentComplete: true } : {}),
    ...(PROBE_PATH && process.env.WWW_PROBE_INTERRUPT_PENDING === "1" ? { checkInterruptPending: true } : {})
  }));
  ipcMain.handle("probe:finish", async (_event, result: unknown) => {
    // 격리된 검증 프로필은 결과 저장 후 대화형 종료 확인 없이 정리한다.
    const finishProbe = () => {
      quitConfirmed = true;
      setImmediate(() => app.quit());
    };
    if (!PROBE_PATH) throw new Error("Probe mode is disabled");
    mkdirSync(join(PROBE_PATH, ".."), { recursive: true });
    if (!window) throw new Error("Probe window is unavailable");
    if (typeof record(result).error === 'string') {
      writeFileSync(PROBE_PATH, JSON.stringify({ shell: 'electron', ...record(result) }, null, 2) + '\n');
      finishProbe();
      return;
    }
    let reportArtifacts: Record<string, unknown> | null = null;
    if (process.env.WWW_PROBE_REPORTS === "1" && record(result).reportId) {
      const meaningReportId = process.env.WWW_PROBE_REPORT_MEANING_ID;
      if (meaningReportId) await selectReport(window, meaningReportId);
      async function selectReport(window: BrowserWindow, meaningReportId: string) {
        if (!/^report-[a-f0-9-]+$/.test(meaningReportId)) throw new Error("Invalid meaning probe report ID");
        const selected = await sessions.get().readReport(meaningReportId);
        const mode = selected.report.kind === "authored" ? "작성 보고서" : "자동 기록";
        await window.webContents.executeJavaScript(`(() => { const mode=[...document.querySelectorAll('.reports-modes button')].find(x=>x.textContent===${JSON.stringify(mode)}); if(!mode)throw Error('보고서 mode 없음'); mode.click(); })()`);
        const selectionDeadline = Date.now() + 10_000;
        let selectedFrame = false;
        while (!selectedFrame && Date.now() < selectionDeadline) {
          selectedFrame = await window.webContents.executeJavaScript(`(() => { const title=${JSON.stringify(selected.report.title)}; const button=[...document.querySelectorAll('.report-entry')].find(x=>x.querySelector('strong')?.textContent===title); button?.click(); const frame=document.querySelector('.report-frame'); return !!frame&&frame.title===title+' 작업 보고서'; })()`);
          if (!selectedFrame) await new Promise(resolve => setTimeout(resolve, 40));
        }
        if (!selectedFrame) throw new Error("Meaning probe did not select the requested report through ReportsView");
      }

      const saved = await sessions.get().readReport(meaningReportId ?? record(result).reportId);
      // Verification-only DOM observation, reused in the real sandbox frame and independent document.
      const meaningExpression = `(() => {
        const visible=e=>{if(!e||!e.getClientRects().length)return false;for(let p=e;p;p=p.parentElement){const s=getComputedStyle(p);if(s.display==='none'||s.visibility==='hidden'||Number(s.opacity)===0)return false;if(p.tagName==='DETAILS'&&!p.open&&!p.querySelector(':scope > summary')?.contains(e))return false;}return true;};
        const text=e=>{if(!visible(e))return '';const w=document.createTreeWalker(e,NodeFilter.SHOW_TEXT);const parts=[];while(w.nextNode()){const p=w.currentNode.parentElement;if(visible(p)&&!p.closest('#report-raw,.history-entry'))parts.push(w.currentNode.textContent);}return parts.join(' ').replace(/\\s+/g,' ').trim();};
        const regions={};for(const [key,selector] of Object.entries({conclusion:'#section-1',approach:'#section-2',results:'#section-3',verification:'#report-verification',next:'#report-next'})){const e=document.querySelector(selector);regions[key]={text:text(e),visible:visible(e),height:e?.getBoundingClientRect().height??0};}
        const background=e=>{for(let p=e;p;p=p.parentElement){const c=getComputedStyle(p).backgroundColor;if(c!=='transparent'&&c!=='rgba(0, 0, 0, 0)')return c;}return getComputedStyle(document.body).backgroundColor;};
        const states=[];for(const label of ['당시 통과로 기록','당시 실패로 기록','당시 차단으로 기록','미검증으로 기록']){const e=[...document.querySelectorAll('article.document *')].find(e=>visible(e)&&e.textContent.trim()===label&&![...e.children].some(c=>c.textContent.trim()===label));if(e){const c=getComputedStyle(e),opacityChain=[];for(let p=e;p;p=p.parentElement)opacityChain.push(Number(getComputedStyle(p).opacity));states.push({label,color:c.color,background:background(e),fontSize:c.fontSize,text:text(e),height:e.getBoundingClientRect().height,opacityChain,fullyOpaque:opacityChain.every(value=>value===1)});}}
        const css=getComputedStyle(document.documentElement);return {title:document.querySelector('h1')?.textContent,regions,states,tokens:{green:css.getPropertyValue('--green').trim(),red:css.getPropertyValue('--red').trim(),amber:css.getPropertyValue('--amber').trim()},rawClosed:document.querySelector('#report-raw')?.open===false};
      })()`;
      let embedded : Record<string, unknown> | null = null                                        ;
      const deadline                                = Date.now() + 10_000                         ;
      const walk = (value: unknown): Record<string, unknown>[] => {
        if (!value || typeof value !== "object" || Array.isArray(value)) return [];
        const node = record(value);
        return [node, ...(Array.isArray(node.children) ? node.children : []).flatMap(walk), ...walk(node.contentDocument)];
      };
      async function readEmbeddedReport(window: BrowserWindow, childSession: string) {
        const tree          = record(await window.webContents.debugger.sendCommand("DOM.getDocument", { depth: -1, pierce: true }, childSession))                                                                                                                  ;
        const frameDocument = walk(tree.root).find((node) => node.documentURL === "about:srcdoc")                                                                                                                                                                  ;
        const heading       = frameDocument ? walk(frameDocument).find((node) => node.nodeName === "H1") : undefined                                                                                                                                               ;
        const title         = heading ? walk(heading).map((node) => typeof node.nodeValue === "string" ? node.nodeValue : "").join("") : ""                                                                                                                        ;
        const storyNode     = frameDocument ? walk(frameDocument).find((node) => Array.isArray(node.attributes) && node.attributes.some((value: unknown, index: number, values: unknown[]) => value === "id" && values[index + 1] === "report-story")) : undefined ;
        const story         = storyNode ? walk(storyNode).map((node) => typeof node.nodeValue === "string" ? node.nodeValue : "").join("") : ""                                                                                                                    ;
        if (heading && title === saved.report.title) {
          const box   = record(await window.webContents.debugger.sendCommand("DOM.getBoxModel", { backendNodeId: heading.backendNodeId }, childSession)) ;
          const model = record(box.model)                                                                                                                ;
          if (typeof model.height === "number" && model.height > 0 && storyNode && story) {
            const storyBox   = record(await window.webContents.debugger.sendCommand("DOM.getBoxModel", { backendNodeId: storyNode.backendNodeId }, childSession)) ;
            const storyModel = record(storyBox.model)                                                                                                             ;
            const storyTop   = Array.isArray(storyModel.border) && typeof storyModel.border[1] === "number" ? storyModel.border[1] : null                         ;
            if (typeof storyModel.height === "number" && storyModel.height > 0) return { title, height: model.height, story, storyHeight: storyModel.height, storyTop, url: "about:srcdoc" };
          }
        }
        return null;
      }

      async function inspectReportLinks(window: BrowserWindow, childSession: string, embedded: Record<string, unknown>) {
        if (saved.report.kind === "authored") {
          // Separate observer samples; remove temporary nodes before reading the actual report.
          const sampleExpression = `(() => { const faded=document.createElement('div'),sample=document.createElement('p'); faded.style.opacity='0.1'; faded.innerHTML='<span>당시 통과로 기록</span>'; sample.textContent='literal-s s   sample   keeps'; document.querySelector('article.document').prepend(faded); document.querySelector('#section-1').prepend(sample); try { return ${meaningExpression}; } finally { faded.remove(); sample.remove(); } })()`;
          const sampled = record(await window.webContents.debugger.sendCommand("Runtime.evaluate", { expression: sampleExpression, returnByValue: true }, childSession));
          if (sampled.exceptionDetails) throw new Error(`Meaning observer sample failed: ${JSON.stringify(sampled.exceptionDetails)}`);
          embedded.observerSamples = record(sampled.result).value;
        }
        const observed = record(await window.webContents.debugger.sendCommand("Runtime.evaluate", { expression: meaningExpression, returnByValue: true }, childSession));
        if (observed.exceptionDetails) throw new Error(`Meaning iframe observation failed: ${JSON.stringify(observed.exceptionDetails)}`);
        embedded.meaning = record(observed.result).value;
        const parentBefore = await window.webContents.executeJavaScript("location.href");
        const anchors: unknown[] = [];
        for (let index = 1; index <= 6; index++) {
          const clickExpression = `(() => { const link=document.querySelector('.toc a[href="about:srcdoc#section-${index}"]'); if(!link)throw Error('iframe anchor missing'); const before=scrollY; link.click(); return {before}; })()`;
          const clicked = record(await window.webContents.debugger.sendCommand("Runtime.evaluate", { expression: clickExpression, returnByValue: true }, childSession));
          if (clicked.exceptionDetails) throw new Error(`iframe anchor click failed: ${JSON.stringify(clicked.exceptionDetails)}`);
          await new Promise(resolve => setTimeout(resolve, 100));
          const expression = `(() => { const target=document.querySelector('#section-${index}'); if(!target)throw Error('iframe section missing'); const top=target.getBoundingClientRect().top; return {index:${index},hash:location.hash,top,viewport:innerHeight,after:scrollY,visible:top>=-1&&top<innerHeight}; })()`;
          const navigation = record(await window.webContents.debugger.sendCommand("Runtime.evaluate", { expression, returnByValue: true }, childSession));
          if (navigation.exceptionDetails) throw new Error(`iframe anchor navigation failed: ${JSON.stringify(navigation.exceptionDetails)}`);
          anchors.push({ ...record(record(navigation.result).value), before: record(record(clicked.result).value).before });
        }
        embedded.anchorNavigation = { anchors, parentUnchanged: parentBefore === await window.webContents.executeJavaScript("location.href") };
      }

      window.webContents.debugger.attach("1.3");
      try {
        let childSession: string | undefined;
        while (!embedded && Date.now() < deadline) {
          if (!childSession) childSession = await attachReportFrame(window);
          if (!childSession) { await new Promise((resolve) => setTimeout(resolve, 40)); continue; }
          embedded = await readEmbeddedReport(window, childSession);
          if (!embedded) await new Promise((resolve) => setTimeout(resolve, 40));
        }
        if (embedded && meaningReportId && childSession) await inspectReportLinks(window, childSession, embedded);
      } finally { window.webContents.debugger.detach(); }
      if (!embedded) {
        writeFileSync(join(PROBE_PATH, "..", "embedded-frames.json"), JSON.stringify(window.webContents.mainFrame.frames.map((frame) => ({ url: frame.url, processId: frame.processId, routingId: frame.routingId })), null, 2));
        throw new Error("Probe did not observe the report title inside the sandboxed iframe");
      }
      const reportWindow = new BrowserWindow({ show: false, width: 1200, height: 900, webPreferences: { sandbox: true, nodeIntegration: false, contextIsolation: true } });
      try {
        await reportWindow.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(saved.html)}`);
        const standaloneMeaning = meaningReportId ? await reportWindow.webContents.executeJavaScript(meaningExpression) : null;
        writeFileSync(join(PROBE_PATH, "..", "report-desktop.png"), (await reportWindow.webContents.capturePage()).toPNG());
        writeFileSync(join(PROBE_PATH, "..", "report-print.pdf"), await reportWindow.webContents.printToPDF({ printBackground: true, pageSize: "A4" }));
        reportWindow.setContentSize(360, 860);
        await reportWindow.webContents.executeJavaScript("new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))");
        const mobile = await reportWindow.webContents.executeJavaScript("({width:innerWidth,scrollWidth:document.documentElement.scrollWidth,headings:[...document.querySelectorAll('h2')].map(x=>x.textContent)})");
        writeFileSync(join(PROBE_PATH, "..", "report-mobile.png"), (await reportWindow.webContents.capturePage()).toPNG());
        reportWindow.webContents.debugger.attach("1.3");
        await reportWindow.webContents.debugger.sendCommand("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "reduce" }] });
        const reducedMotion = await reportWindow.webContents.executeJavaScript("({enabled:matchMedia('(prefers-reduced-motion: reduce)').matches,animations:document.getAnimations().length})");
        reportWindow.webContents.debugger.detach();
        reportArtifacts = { embedded, mobile, reducedMotion, printed: true, ...(meaningReportId ? { meaning: { reportId: meaningReportId, kind: saved.report.kind, standalone: standaloneMeaning } } : {}) };
      } finally { reportWindow.destroy(); }
    }
    const screenshot = await window.webContents.capturePage();
    writeFileSync(join(PROBE_PATH, "..", "electron-chat.png"), screenshot.toPNG());
    const activityArtifacts = await captureActivity(window, PROBE_PATH);
    writeFileSync(PROBE_PATH, `${JSON.stringify({ shell: "electron", ...record(result), reportArtifacts, activityArtifacts }, null, 2)}\n`);
    finishProbe();
  });
}

async function attachReportFrame(window: BrowserWindow): Promise<string | undefined> {
  const targets = record(await window.webContents.debugger.sendCommand("Target.getTargets"));
  const frames  = Array.isArray(targets.targetInfos) ? targets.targetInfos : [];
  const target  = frames.find((value: unknown) => value && typeof value === "object" && "type" in value
    && value.type === "iframe" && "url" in value && value.url === "about:srcdoc");
  if (!target) return;
  const attached = record(await window.webContents.debugger.sendCommand("Target.attachToTarget", {
    targetId: record(target).targetId, flatten: true,
  }));
  if (typeof attached.sessionId !== "string") return;
  await window.webContents.debugger.sendCommand("DOM.enable", {}, attached.sessionId);
  return attached.sessionId;
}

async function captureActivity(window: BrowserWindow, directory: string) {
  let activityArtifacts: unknown = null;
  if (process.env.WWW_PROBE_ACTIVITY === "1") {
    window.setContentSize(1040, 800);
    await window.webContents.executeJavaScript("new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))");
    writeFileSync(join(directory, "..", "activity-narrow.png"), (await window.webContents.capturePage()).toPNG());
    window.webContents.debugger.attach("1.3");
    try {
      await window.webContents.debugger.sendCommand("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "reduce" }] });
      activityArtifacts = await window.webContents.executeJavaScript("(() => { const panel=document.querySelector('[data-testid=activity-panel]:not([hidden])'); const row=panel?.querySelector('.na-row'); if(!panel||!row) throw Error('활동 패널 행 없음'); const wasReacting=row.classList.contains('is-reacting'); row.classList.add('has-activity','is-reacting'); const animation=getComputedStyle(row).animationName; if(!wasReacting) row.classList.remove('is-reacting'); return {width:panel.getBoundingClientRect().width,overflow:panel.scrollWidth>panel.clientWidth,reducedMotion:matchMedia('(prefers-reduced-motion: reduce)').matches,rowAnimation:animation}; })()");
    } finally { window.webContents.debugger.detach(); }
    const observed = record(activityArtifacts);
    if (observed.overflow !== false || observed.reducedMotion !== true || observed.rowAnimation !== "none") throw new Error("활동 패널 좁은 화면·모션 축소 검사 실패");
  }
  return activityArtifacts;
}

function createWindow(): void {
  window = new BrowserWindow({ show: !(PROBE_PATH && process.env.WWW_NATIVE_PROBE === "1") || process.env.WWW_PROBE_SHOW_WINDOW === "1", width: 1440, height: 900, minWidth: 1040, minHeight: 680, backgroundColor: "#0b0b0c", webPreferences: { additionalArguments: feedback ? ["--www-feedback-enabled"] : [], preload: join(DIST, "preload.js"), contextIsolation: true, nodeIntegration: false, sandbox: true } });
  window.on("close", confirmActiveQuit);
  window.once("closed", () => {
    if (previewSession) {
      for (const preview of BrowserWindow.getAllWindows()) {
        if (preview.webContents.session === previewSession) preview.destroy();
      }
    }
    window = null;
  });
  if (PROBE_PATH && process.env.WWW_PROBE_REPORTS === "1") window.webContents.on("console-message", (_event, ...details) => console.log("report-probe-console", ...details));
  window.webContents.on("will-navigate", (event) => event.preventDefault());
  window.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  window.webContents.on("did-start-loading", () => feedbackReadiness.clear());
  window.once("ready-to-show", () => {
    const health = process.env.WWW_UPDATE_HEALTH_FILE;
    const updateDirectory = join(app.getPath("userData"), "feedback", "updates");
    if (health && dirname(resolve(health)) === updateDirectory && /^[0-9a-f-]{36}[.]json$/.test(basename(health))) {
      try { writeFileSync(health, JSON.stringify({ commit: appBuildInfo.commit }), { flag: "wx", mode: 0o600 }); }
      catch (error) { console.warn("앱 교체 확인 파일을 쓰지 못했습니다.", error); }
    }
  });
  void window.loadFile(join(DIST, "index.html"));
  window.setTitle(`WWW ${appBuildInfo.label}`);
  window.on("page-title-updated", (event) => event.preventDefault());
}

app.on("second-instance", () => {
  if (!window || window.isDestroyed()) return;
  if (window.isMinimized()) window.restore();
  window.show();
  window.focus();
});

if (ownsInstance) void app.whenReady().then(async () => {
  if (process.platform === "darwin") app.dock?.setIcon(join(DIST, "www.png"));
  mkdirSync(app.getPath("userData"), { recursive: true, mode: 0o700 });
  const userData = realpathSync(app.getPath("userData"));
  app.setPath("userData", userData);
  const workspace = realpathSync(PROBE_PATH && process.env.WWW_PROBE_WORKSPACE ? resolve(process.env.WWW_PROBE_WORKSPACE) : app.getPath("home"));
  projectHost = openProjectHost(userData, WWW_ROOT, DIST, app.isPackaged || !!PROBE_PATH);
  mapTimer = projectHost.startRefresh();
  ledger = sessionHost.openLedger(userData);
  const initial = PROBE_PATH && process.env.WWW_PROBE_WORKSPACE ? await projectHost.initialProject(workspace) : null;
  if (!stopping) {
    if (process.platform === "darwin" && !PROBE_PATH) feedback = projectHost.openFeedback({
      currentApp: app.isPackaged ? resolve(dirname(process.execPath), "../..") : null,
      currentBuild: { commit: appBuildInfo.commit, dirty: appBuildInfo.dirty },
      canApply: feedbackCanApply,
      quit: () => app.quit(),
    });
    addSession(workspace, initial);
    registerChatTheme();
    registerIpc();
    createWindow();
    feedback?.pump();
  }
}).catch((error: unknown) => { console.error("WWW 초기화 실패", error); app.quit(); });
app.on("window-all-closed", () => app.quit());
let quitFinished = false;
let quitConfirmed = false;
let confirmingQuit = false;

function confirmActiveQuit(event: { preventDefault(): void }): boolean {
  if (stopping || quitConfirmed) return false;
  const needsConfirmation = confirmingQuit || sessions.list().some(session => {
    const state = session.summary();
    return state.busy || state.approvalCount > 0 || (state.activeSubagentCount ?? 0) > 0;
  });
  if (!needsConfirmation) return false;
  event.preventDefault();
  if (confirmingQuit) return true;

  const options: MessageBoxOptions = {
    type: "warning",
    title: "WWW 종료",
    message: "아직 진행 중인 작업이 있습니다.",
    detail: "앱을 종료하면 실행 중인 요청과 하위 작업, 대기 중인 승인 요청이 중단될 수 있습니다.",
    buttons: ["계속 실행", "종료"],
    defaultId: 0,
    cancelId: 0,
    noLink: true,
  };
  confirmingQuit = true;
  void showQuitConfirmation(options);
  return true;
}

async function showQuitConfirmation(options: MessageBoxOptions): Promise<void> {
  try {
    const owner = window && !window.isDestroyed() ? window : null;
    const { response } = await (owner ? dialog.showMessageBox(owner, options) : dialog.showMessageBox(options));
    if (response === 1) {
      quitConfirmed = true;
      app.quit();
    }
  } catch (error: unknown) {
    console.warn("앱 종료 확인을 표시할 수 없습니다.", error);
  } finally {
    confirmingQuit = false;
  }
}

app.on("before-quit", event => {
  if (!ownsInstance || quitFinished) return;
  if (confirmActiveQuit(event)) return;
  event.preventDefault();
  if (stopping) return;
  stopping = true;
  clearInterval(mapTimer);
  reportAbort.abort();
  let deadline: ReturnType<typeof setTimeout> | undefined;
  let expired = false;
  const close = Promise.allSettled(sessions.list().map(session => session.stop())).then(() => expired ? { clean: false } : ledger?.close() ?? { clean: false });
  void Promise.race([close, new Promise<{ clean: boolean }>(resolveClose => {
    deadline = setTimeout(() => { expired = true; resolveClose({ clean: false }); }, 2000);
  })]).then(result => {
    clearTimeout(deadline);
    if (expired || !result.clean) console.warn("리소스 원장 종료 내구성 미확정");
    quitFinished = true;
    if (expired) app.exit(0);
    else app.quit();
  });
});
