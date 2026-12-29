/**
 * 세션의 프로젝트 조회·연결과 보고서 저장소를 선택 시점에 맞춰 등록한다.
 * @architecture arch.native.lifecycle
 * @implements RESP-NATIVE-LIFECYCLE
 */
import { existsSync } from "node:fs";
import { join } from "node:path";
import { createWorkspaceMetadataReader } from "./workspace-metadata";
import { registerSessionReports } from "../../reports/main/session";
import { readDashboard, readDashboardPlan } from "../../dashboard/main/dashboard";
import { registerProjectQueries } from "../../dashboard/main/queries";
import type { FtaNodeMap, ProjectInfo, SelectionRef, WorkspaceSelection } from "../../shared";

type ReportOptions = Parameters<typeof registerSessionReports>[1];
export interface SessionProjectOptions extends Omit<ReportOptions, "publish" | "isCurrent"> {
  projects: {
    list(): Promise<readonly ProjectInfo[]>;
    resolve(id: unknown): Promise<string>;
    connect(id: string, path: string): Promise<string>;
    requireRow(id: unknown): Pick<ProjectInfo, "projectId" | "name">;
    setFavorite(key: string, favorite: boolean): Promise<void>;
  };
  wwwRoot: string;
  workspaceMetadata?(workspace: string): Pick<WorkspaceSelection, "branch" | "changes"> | Promise<Pick<WorkspaceSelection, "branch" | "changes">>;
  ftaNodeMap?(): Promise<FtaNodeMap>;
}

interface ProjectAccess extends Pick<ReportOptions, "publish" | "isCurrent"> {
  workspace(): string;
  assertSelection(value: unknown): asserts value is SelectionRef;
  assertConversationIdle(): void;
  switchWorkspace(expected: SelectionRef, id: string, selectedPath?: string): Promise<unknown>;
}

export function developmentProject(key: string, path: string) {
  const project = { key, name: "WWW", path, kind: "www" as const };
  return {
    async hasUniqueWork(id: string) {
      const [entry] = (await readDashboard([project])).projects;
      return entry?.coverage === "complete" && entry.cards.filter(card => card.id === id).length === 1;
    },
    readPlan: (id: string, hash: string) => readDashboardPlan(project, id, hash),
  };
}

export function registerSessionProjects(handle: Parameters<typeof registerProjectQueries>[0], options: SessionProjectOptions, access: ProjectAccess) {
  const { projects } = options;
  const { assertConversationIdle, switchWorkspace, publish, isCurrent } = access;
  const assertSelection: ProjectAccess["assertSelection"] = access.assertSelection;
  registerProjectQueries(handle, {
    assertSelection, workspace: access.workspace, wwwRoot: options.wwwRoot,
    projects: () => projects.list(), nodeMap: options.ftaNodeMap,
  });
  handle("projects:list", async (_event, expected: unknown) => {
    assertSelection(expected);
    const result = await projects.list();
    assertSelection(expected);
    return result;
  });
  handle("projects:favorite", async (_event, expected: unknown, key: unknown, favorite: unknown) => {
    assertSelection(expected);
    if (typeof key !== "string" || typeof favorite !== "boolean") throw new Error("프로젝트 즐겨찾기 값이 올바르지 않습니다.");
    await projects.setFavorite(key, favorite); assertSelection(expected);
  });
  handle("projects:switch", async (_event, expected: unknown, key: unknown) => {
    assertSelection(expected); assertConversationIdle();
    if (typeof key !== "string") throw Error("프로젝트 ID가 올바르지 않습니다.");
    return switchWorkspace(expected, key);
  });
  handle("projects:connect", async (_event, expected: unknown, key: unknown) => {
    assertSelection(expected); assertConversationIdle();
    const project = projects.requireRow(key);
    const path = await options.chooseDirectory(project.name + " 폴더 연결", false);
    assertSelection(expected);
    if (!path) return null;
    return switchWorkspace(expected, project.projectId, path);
  });
  handle("projects:www", async (_event, expected: unknown) => {
    assertSelection(expected);
    assertConversationIdle();
    return switchWorkspace(expected, "www");
  });
  const readMetadata = options.workspaceMetadata ?? createWorkspaceMetadataReader();
  async function readProjectMetadata(path: string) {
    let info: Pick<WorkspaceSelection, "branch" | "changes">;
    try {
      info = await readMetadata(path);
    } catch {
      // 선택은 이미 확정됐으므로 부가 정보 실패로 전환 자체를 거절하지 않는다.
      info = { branch: null, changes: 0 };
    }
    const hasRpaProfile = path !== options.wwwRoot && existsSync(join(path, "rpa-workspace.json"));
    return { path, ...info, hasRpaProfile };
  }

  const reports = registerSessionReports(handle, {
    workspace: access.workspace(), reports: options.reports, reportHarness: options.reportHarness,
    chooseDirectory: options.chooseDirectory, exportReport: options.exportReport, publish, isCurrent,
  });
  return { reports, readProjectMetadata };
}
