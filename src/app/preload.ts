/**
 * @architecture arch.native.bridge
 * @implements RESP-NATIVE-BRIDGE
 */
import { contextBridge, ipcRenderer } from "electron";
import type { NativeSessionSummary, ResourceSnapshot, ScopedAppEvent, WwwApi } from "../shared";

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
  listSessions: () => ipcRenderer.invoke("sessions:list"),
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
  startTurn: (selection, threadId, text, model, image, effort) => ipcRenderer.invoke("turn:start", selection, threadId, text, model, image, effort),
  listModels: (selection) => ipcRenderer.invoke("models:list", selection),
  compactThread: (selection, threadId) => ipcRenderer.invoke("thread:compact", selection, threadId),
  controlGoal: (selection, threadId, action) => ipcRenderer.invoke("thread:goal", selection, threadId, action),
  askSideQuestion: (selection, threadId, question, context) => ipcRenderer.invoke("thread:side-question", selection, threadId, question, context),
  steerTurn: (selection, threadId, turnId, text, id, image) => ipcRenderer.invoke("turn:steer", selection, threadId, turnId, text, id, image),
  interrupt: (selection, threadId, turnId) => ipcRenderer.invoke("turn:interrupt", selection, threadId, turnId),
  respond: (selection, requestId, decision, approvalToken) => ipcRenderer.invoke("approval:respond", selection, requestId, decision, approvalToken),
  events: (selection) => ipcRenderer.invoke("events:get", selection),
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
    const handler = (_event: Electron.IpcRendererEvent, entry: ScopedAppEvent) => listener(entry);
    ipcRenderer.on("app:event", handler);
    return () => ipcRenderer.removeListener("app:event", handler);
  }
};
contextBridge.exposeInMainWorld("www", api);
