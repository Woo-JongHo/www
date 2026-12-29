/**
 * 프로젝트·대화 전환 결과를 작업 화면과 읽기 상태에 연결한다.
 *
 * @architecture arch.chat.workspace
 * @implements RESP-CHAT-WORKSPACE
 */
import { createTransitions } from "./transitions";
import type { TransitionContext } from "./transitions";
import type { WorkspaceView } from "../sidebar/navigation";
import type { ProjectInfo, ResourceScope, WorkspaceSelection } from "../../shared";

type NavigationContext = Omit<TransitionContext, "restoreReadingState" | "onProject" | "onConversation"> & {
  workspace: WorkspaceSelection | null;
  view: WorkspaceView;
  setView(view: WorkspaceView): void;
  setTargetKey(key: string): void;
  setProjectListOpen(open: boolean): void;
  closeProjectList(): void;
  setProjectStorageWarnings(warnings: readonly ResourceScope[]): void;
  clearConversations(): void;
  clearReportHint(): void;
  restoreReading(threadId: string | null, path: string): void;
  setInputNotice(notice: string): void;
  refreshConversations(): Promise<unknown>;
  refreshProjects(): Promise<unknown>;
  refreshDashboard(): Promise<unknown>;
};

export function createWorkspaceNavigation(ctx: NavigationContext) {
  const { selectConversation, changeProject } = createTransitions({
    ...ctx,
    restoreReadingState(result, projectChanged) {
      if (projectChanged) {
        if (result.resourceStorageWarnings?.length) ctx.setProjectStorageWarnings(result.resourceStorageWarnings);
        ctx.clearConversations();
        ctx.clearReportHint();
      }
      ctx.restoreReading(ctx.threadRef.current, result.workspace.path);
      ctx.setInputNotice("");
    },
    onProject(project, destination) {
      ctx.setError("");
      ctx.setProjectError("");
      ctx.setTargetKey(project.projectId);
      ctx.setView(destination);
      ctx.setProjectListOpen(false);
    },
    onConversation() {
      ctx.setView("chat");
      void ctx.refreshConversations();
      void ctx.refreshProjects();
    },
  });

  function openDashboardProject(project: ProjectInfo) {
    if (!ctx.workspace || !ctx.selectionRef.current) return;
    if (project.workspaceKey === ctx.workspace.workspaceKey) {
      if (ctx.view === "home" || ctx.view === "start") {
        ctx.setTargetKey(project.projectId);
        ctx.setView("dashboard");
        if (ctx.view === "home") void ctx.refreshDashboard();
      }
      ctx.closeProjectList();
    } else { void changeProject(project, "dashboard"); }
  }

  return { selectConversation, changeProject, openDashboardProject };
}
