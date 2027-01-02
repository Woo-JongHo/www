/**
 * @moduleApi
 * @architecture arch.native.protocol
 * @implements RESP-NATIVE-PROTOCOL
 */
import type { DashboardSnapshot, DashboardWorkDetail, WorkDecision, WorkDecisionCommand } from "./dashboard";
import type { OperationsCommand, OperationsSnapshot } from "./operations";
import type { FtaNodeMap, RpaStandardSnapshot } from "./node-map";
import type { ResourceSnapshot } from "./activity";
import type { ChatTheme, NativeModelOption, NativeGoalAction, NativeGoalResult } from "./chat";
import type { NativeSessionSummary, ConversationSelection } from "./session";
import type { SelectionRef, WorkspaceSelection, ProjectInfo } from "./workspace";
import type { ScopedAppEvent, RpcId } from "./events";
import type { ConversationCatalog, SideQuestionContext } from "./conversation";
import type { DevelopmentPolicyInfo, DevelopmentWorkStatus, WorkReportCatalog, WorkReportDocument, NativeReportJob } from "./report";

export type BoxboxStatus = { current: null; state: "offline" } | { current: string } & (
  | { state: "available"; latest: string }
  | { state: "current" | "offline" | "installed" | "failed" }
);

export interface WwwApi<MapSnapshot> {
  boxboxUpdate(target?: string): Promise<BoxboxStatus | null>;
  feedback?: import("../../platform/model/feedback-contract").FeedbackApi;
  chatTheme(): Promise<ChatTheme>;
  setChatTheme(theme: ChatTheme): Promise<ChatTheme>;
  listSessions(): Promise<NativeSessionSummary[]>;
  createSession(selection?: SelectionRef): Promise<NativeSessionSummary>;
  closeSession(sessionId: string): Promise<void>;
  onSessions(listener: (sessions: NativeSessionSummary[]) => void): () => void;
  listConversations(selection: SelectionRef, cursor?: string): Promise<ConversationCatalog>;
  olderConversation(selection: SelectionRef, threadId: string, cursor: string | null): Promise<{ events: ScopedAppEvent[]; nextCursor: string | null }>;
  openConversation(selection: SelectionRef, threadId: string): Promise<ConversationSelection>;
  newConversation(selection: SelectionRef): Promise<ConversationSelection>;
  openExternal(url: string, sessionId?: string): Promise<void>;
  openChatLinkWindow(url: string, selection: SelectionRef): Promise<{ ok: true } | { ok: false; message: string }>;
  connectProject(selection: SelectionRef, projectId: string): Promise<ConversationSelection | null>;
  workspace(sessionId?: string): Promise<WorkspaceSelection>;
  listProjects(selection: SelectionRef): Promise<readonly ProjectInfo[]>;
  dashboard(selection: SelectionRef): Promise<DashboardSnapshot>;
  wwwNodeMap(refreshHealth?: boolean): Promise<MapSnapshot>;
  operations(selection:SelectionRef, command:OperationsCommand):Promise<OperationsSnapshot>;
  ftaNodeMap(selection: SelectionRef): Promise<FtaNodeMap>;
  rpaStandard(selection: SelectionRef): Promise<RpaStandardSnapshot>;
  dashboardWork(selection: SelectionRef, projectKey: string, workId: string): Promise<DashboardWorkDetail>;
  workCatalog(selection: SelectionRef, projectKey: string): Promise<DashboardWorkDetail[]>;
  changeWorkDecision(selection: SelectionRef, input: WorkDecisionCommand): Promise<WorkDecision>;
  linkWork(selection: SelectionRef, threadId: string, workId: string): Promise<void>;
  retryWorkVerification(selection: SelectionRef, input: {
    threadId: string; workId: string; digest: string; attemptId: string; criterionIds: string[]; requestId: string;
  }): Promise<{ attemptId: string; result: "passed" | "failed" }>;
  workVerificationArtifact(selection: SelectionRef, threadId: string, workId: string, attemptId: string, path: string): Promise<string>;
  selectWww(selection: SelectionRef): Promise<ConversationSelection>;
  setProjectFavorite(selection: SelectionRef, workspaceKey: string, favorite: boolean): Promise<void>;
  switchProject(selection: SelectionRef, projectId: string): Promise<ConversationSelection>;
  startThread(selection: SelectionRef): Promise<{ threadId: string }>;
  startTurn(selection: SelectionRef, threadId: string, text: string, model?: string, image?: string | readonly string[], effort?: string, rendererStartedMs?: number): Promise<{ turnId: string }>;
  listModels(selection: SelectionRef): Promise<NativeModelOption[]>;
  compactThread(selection: SelectionRef, threadId: string): Promise<void>;
  controlGoal(selection: SelectionRef, threadId: string, action: NativeGoalAction): Promise<NativeGoalResult>;
  askSideQuestion(selection: SelectionRef, threadId: string, question: string, context: SideQuestionContext[]): Promise<string>;
  steerTurn(selection: SelectionRef, threadId: string, expectedTurnId: string, text: string, clientUserMessageId: string, image?: string | readonly string[]): Promise<{ turnId: string }>;
  interrupt(selection: SelectionRef, threadId: string, turnId: string): Promise<void>;
  respond(selection: SelectionRef, requestId: RpcId, decision: string, approvalToken: string): Promise<void>;
  events(selection: SelectionRef): Promise<ScopedAppEvent[]>;
  refreshActivity(selection: SelectionRef): Promise<void>;
  activityResources(selection: SelectionRef): Promise<ResourceSnapshot | null>;
  onActivityResources(listener: (snapshot: ResourceSnapshot) => void): () => void;
  onEvent(listener: (event: ScopedAppEvent) => void): () => void;
  probeReady             ()                                   : Promise<{ enabled: boolean; windowVisible?: boolean; readinessMs?: number; developmentPolicyAvailable?: boolean; developmentWorkId?: string; expectDevelopmentComplete?: boolean; checkInterruptPending?: boolean; checkReports?: boolean; checkNativeReports?: boolean; checkActivity?: boolean }>;
  probeFinish            (result: Record<string, unknown>    ): Promise<void>;
  developmentPolicy      (sessionId?: string)                                   : Promise<DevelopmentPolicyInfo>;
  developmentStatus      (workId: string, sessionId?: string): Promise<DevelopmentWorkStatus>;
  completeDevelopmentWork(workId: string, sessionId?: string): Promise<{ workId: string; status: string }>;
  listReports            (sessionId?: string)                                   : Promise<WorkReportCatalog>;
  readReport             (reportId: string, sessionId?: string): Promise<WorkReportDocument>;
  chooseReportRepository (sessionId?: string)                                   : Promise<boolean>;
  exportReport           (reportId: string, sessionId?: string): Promise<string | null>;
  nativeReportStatus     (sessionId?: string)                                   : Promise<{ enabled: boolean; jobs: NativeReportJob[] }>;
  setNativeReportEnabled (enabled: boolean, sessionId?: string): Promise<boolean>;
  retryNativeReport      (key: string, sessionId?: string): Promise<NativeReportJob>;
}
