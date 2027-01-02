/**
 * @architecture arch.native.bridge
 * @implements RESP-NATIVE-BRIDGE
 */
import { contextBridge, ipcRenderer } from "electron";
import type { NativeSessionSummary, ResourceSnapshot, ScopedAppEvent, WwwApi } from "../shared";

// 세션 목록을 읽는 동안 같은 기기의 두 단조 시계 원점을 대조한다.
let mainOffset: number | undefined;
async function listSessions(): Promise<NativeSessionSummary[]> {
  const before = performance.now();
  const origin = Date.now() - before;
  const { items, now, origin: mainOrigin } = await ipcRenderer.invoke("sessions:list", true);
  const after = performance.now();
  const offset = origin - mainOrigin;
  // 기준 시각이 왕복 구간 안에 있고 시스템 시각이 안정적인 경우만 사용한다.
  if (Math.abs(Date.now() - after - origin) <= 2 && now - offset >= before - 2 && now - offset <= after + 2) {
    mainOffset = offset;
  }
  return items;
}

// 기준점이 없을 때도 화면 준비와 세션 실행은 각자의 단조 시계에서 잰다.
function withStart(entry: ScopedAppEvent): ScopedAppEvent {
  if (entry.method !== "turn/startAccepted" && entry.method !== "turn/completed") return entry;
  const params = entry.params as { requestStartedMs?: unknown; emitted?: number; emittedAt?: number } | null;
  const start = params?.requestStartedMs;
  if (!start || typeof start !== "object" || !params || typeof params.emitted !== "number" || typeof params.emittedAt !== "number") return entry;
  const { rendererStartedMs, dispatched, received, transit } = start as Record<string, number>;
  if (![rendererStartedMs, dispatched, received, transit].every(Number.isFinite)) return entry;
  const preparation = dispatched - rendererStartedMs;
  const roundTrip = Math.max(0, performance.now() - dispatched - (params.emitted - received));
  const delivery = Date.now() - params.emittedAt;
  // 전송 중 시계가 바뀌어도 왕복 시간 밖의 값을 더하지 않는다.
  const outbound = transit >= 0 && transit <= roundTrip + 2;
  const inbound = delivery >= 0 && delivery <= roundTrip + 2;
  const inconsistent = outbound && inbound && Math.abs(transit + delivery - roundTrip) > 2;
  const delay = inconsistent ? undefined : outbound ? Math.min(transit, roundTrip)
    : inbound ? Math.max(0, roundTrip - delivery) : undefined;
  const requestStartedMs = delay === undefined ? undefined : received - preparation - delay;
  return { ...entry, params: { ...params, requestStartedMs } };
}

const api: WwwApi = {
  feedback: process.argv.includes("--www-feedback-enabled") ? {
    status: session => ipcRenderer.invoke("feedback:status", session),
    configure: settings => ipcRenderer.invoke("feedback:configure", settings),
    readiness: (session, ready) => ipcRenderer.invoke("feedback:readiness", session, ready),
    submit: (session, text) => ipcRenderer.invoke("feedback:submit", session, text),
    decide: (session, id, sha, accepted) => ipcRenderer.invoke("feedback:decide", session, id, sha, accepted),
    openReport: (session, id) => ipcRenderer.invoke("feedback:report", session, id),
  } : undefined,
  boxboxUpdate: target => ipcRenderer.invoke("boxbox:update", target),
  chatTheme: () => ipcRenderer.invoke("chat-theme:get"),
  setChatTheme: (theme) => ipcRenderer.invoke("chat-theme:set", theme),
  listSessions,
  createSession: selection => ipcRenderer.invoke("sessions:create", selection),
  closeSession: sessionId => ipcRenderer.invoke("sessions:close", sessionId),
  onSessions: listener => {
    const handler = (_event: Electron.IpcRendererEvent, sessions: NativeSessionSummary[]) => listener(sessions);
    ipcRenderer.on("sessions:changed", handler);
    return () => ipcRenderer.removeListener("sessions:changed", handler);
  },
  listConversations: (selection, cursor) => ipcRenderer.invoke("conversations:list", selection, cursor),
  olderConversation: (selection, threadId, cursor) => ipcRenderer.invoke("conversations:older", selection, threadId, cursor),
  openConversation: (selection, threadId) => ipcRenderer.invoke("conversations:open", selection, threadId),
  newConversation: (selection) => ipcRenderer.invoke("conversations:new", selection),
  openExternal: (url, sessionId) => ipcRenderer.invoke("link:open", url, sessionId),
  openChatLinkWindow: (url, { sessionId, workspaceKey, selectionEpoch, processEpoch }) =>
    ipcRenderer.invoke("link:open-window", url, { sessionId, workspaceKey, selectionEpoch, processEpoch }),
  connectProject: (selection, id) => ipcRenderer.invoke("projects:connect", selection, id),
  workspace: (sessionId) => ipcRenderer.invoke("workspace:get", sessionId),
  listProjects: (selection) => ipcRenderer.invoke("projects:list", selection),
  dashboard: (selection) => ipcRenderer.invoke("dashboard:get", selection),
  wwwNodeMap: (refreshHealth) => ipcRenderer.invoke("www:node-map", refreshHealth === true),
  operations: (selection, command) => ipcRenderer.invoke("operations:run",selection,command),
  ftaNodeMap: (selection) => ipcRenderer.invoke("rpa:node-map", selection),
  rpaStandard: (selection) => ipcRenderer.invoke("rpa:standard", selection),
  dashboardWork: (selection, projectKey, workId) => ipcRenderer.invoke("dashboard:get", selection, { projectKey, workId }),
  workCatalog: (selection, projectKey) => ipcRenderer.invoke("dashboard:catalog", selection, projectKey),
  changeWorkDecision: (selection, input) => ipcRenderer.invoke("dashboard:decision", selection, input),
  linkWork: (selection, threadId, workId) => ipcRenderer.invoke("dashboard:link", selection, threadId, workId),
  retryWorkVerification: (selection, input) => ipcRenderer.invoke("verification:retry", selection, input),
  workVerificationArtifact: (selection, threadId, workId, attemptId, path) => ipcRenderer.invoke("verification:artifact", selection, { threadId, workId, attemptId, path }),
  selectWww: (selection) => ipcRenderer.invoke("projects:www", selection),
  setProjectFavorite: (selection, key, favorite) => ipcRenderer.invoke("projects:favorite", selection, key, favorite),
  switchProject: (selection, key) => ipcRenderer.invoke("projects:switch", selection, key),
  startThread: (selection) => ipcRenderer.invoke("thread:start", selection),
  startTurn: (selection, threadId, text, model, image, effort, started) => {
    const at = started === undefined ? undefined : mainOffset === undefined
      ? { rendererStartedMs: started, dispatched: performance.now(), sentAt: Date.now() }
      : started + mainOffset;
    return ipcRenderer.invoke("turn:start", selection, threadId, text, model, image, effort, at);
  },
  listModels: (selection) => ipcRenderer.invoke("models:list", selection),
  compactThread: (selection, threadId) => ipcRenderer.invoke("thread:compact", selection, threadId),
  controlGoal: (selection, threadId, action) => ipcRenderer.invoke("thread:goal", selection, threadId, action),
  askSideQuestion: (selection, threadId, question, context) => ipcRenderer.invoke("thread:side-question", selection, threadId, question, context),
  steerTurn: (selection, threadId, turnId, text, id, image) => ipcRenderer.invoke("turn:steer", selection, threadId, turnId, text, id, image),
  interrupt: (selection, threadId, turnId) => ipcRenderer.invoke("turn:interrupt", selection, threadId, turnId),
  respond: (selection, requestId, decision, approvalToken) => ipcRenderer.invoke("approval:respond", selection, requestId, decision, approvalToken),
  events: async (selection) => (await ipcRenderer.invoke("events:get", selection)).map(withStart),
  refreshActivity: (selection) => ipcRenderer.invoke("activity:refresh", selection),
  activityResources: (selection) => ipcRenderer.invoke("activity:resources", selection),
  onActivityResources: (listener) => {
    const handler = (_event: Electron.IpcRendererEvent, snapshot: ResourceSnapshot) => listener(snapshot);
    ipcRenderer.on("activity:resources", handler);
    return () => ipcRenderer.removeListener("activity:resources", handler);
  },
  probeReady              : () => ipcRenderer.invoke("probe:ready")                                              ,
  probeFinish             : (result) => ipcRenderer.invoke("probe:finish", result)                               ,
  developmentPolicy       : (sessionId) => ipcRenderer.invoke("development:policy", sessionId)                                       ,
  developmentStatus       : (workId, sessionId) => ipcRenderer.invoke("development:status", workId, sessionId)                         ,
  completeDevelopmentWork : (workId, sessionId) => ipcRenderer.invoke("development:complete", workId, sessionId)                       ,
  listReports             : (sessionId) => ipcRenderer.invoke("reports:list", sessionId)                                             ,
  readReport              : (reportId, sessionId) => ipcRenderer.invoke("reports:read", reportId, sessionId)                           ,
  chooseReportRepository  : (sessionId) => ipcRenderer.invoke("reports:choose", sessionId)                                           ,
  exportReport            : (reportId, sessionId) => ipcRenderer.invoke("reports:export", reportId, sessionId)                         ,
  nativeReportStatus      : (sessionId) => ipcRenderer.invoke("reports:native-status", sessionId)                                    ,
  setNativeReportEnabled  : (enabled, sessionId) => ipcRenderer.invoke("reports:native-enabled", enabled, sessionId)                   ,
  retryNativeReport       : (key, sessionId) => ipcRenderer.invoke("reports:native-retry", key, sessionId)                             ,
  onEvent                 : (listener) => {
    const handler = (_event: Electron.IpcRendererEvent, entry: ScopedAppEvent) => listener(withStart(entry));
    ipcRenderer.on("app:event", handler);
    return () => ipcRenderer.removeListener("app:event", handler);
  }
};
contextBridge.exposeInMainWorld("www", api);
