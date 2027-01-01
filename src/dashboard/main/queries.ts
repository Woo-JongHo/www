/**
 * 등록된 프로젝트와 선택 세대에 한정한 대시보드·RPA 읽기 요청을 처리한다.
 * @moduleApi
 * @architecture arch.native.lifecycle
 * @implements RESP-NATIVE-LIFECYCLE
 */
import { readDashboard, readDashboardWork, readWorkCatalog } from "./dashboard";
import { readRpaStandard } from "../../node-map/main/rpa-standard";
import type { FtaNodeMap, ProjectInfo } from "../../shared";
import type { RegisterChannel } from "../../bridge/main/channels";

interface ProjectQueries {
  assertSelection(expected: unknown): void;
  workspace(): string;
  wwwRoot: string;
  projects(): Promise<readonly ProjectInfo[]>;
  nodeMap?(): Promise<FtaNodeMap>;
}

function dashboardDetail(value: unknown) {
  if (value === undefined) return;
  if (!value || typeof value !== "object" || Array.isArray(value)
    || Object.keys(value).sort().join(",") !== "projectKey,workId"
    || !("projectKey" in value) || typeof value.projectKey !== "string"
    || !("workId" in value) || typeof value.workId !== "string") throw new Error("작업 식별자가 올바르지 않습니다.");
  return { projectKey: value.projectKey, workId: value.workId };
}

export function registerProjectQueries(handle: RegisterChannel, queries: ProjectQueries) {
  const { assertSelection } = queries;
  handle("rpa:node-map", async (_event, expected) => {
    assertSelection(expected);
    if (!queries.nodeMap) throw Error("FTA Node Map 저장소 연결이 없습니다.");
    const result = await queries.nodeMap();
    assertSelection(expected);
    return result;
  });
  handle("rpa:standard", async (_event, expected) => {
    assertSelection(expected);
    const root = queries.workspace();
    const registered = await queries.projects();
    assertSelection(expected);
    if (root === queries.wwwRoot || !registered.some(project => project.path === root)) return null;
    const result = await readRpaStandard(root);
    assertSelection(expected);
    return result;
  });
  handle("dashboard:catalog", async (_event, expected, projectKey) => {
    assertSelection(expected);
    if (typeof projectKey !== "string" || !projectKey || projectKey === "fta-origin") throw Error("프로젝트 식별자가 올바르지 않습니다.");
    const root = queries.workspace();
    const registered = await queries.projects();
    assertSelection(expected);
    const matches = registered.filter(item => item.projectId === projectKey);
    const project = matches[0];
    if (matches.length !== 1 || !project || !root || project.path !== root) throw Error("현재 선택한 프로젝트만 조회할 수 있습니다.");
    const result = await readWorkCatalog({ key: projectKey, name: project.name, path: root, kind: project.isWww ? "www" : "rpa" });
    assertSelection(expected);
    return result;
  });
  handle("dashboard:get", async (_event, expected, input) => {
    assertSelection(expected);
    const detail = dashboardDetail(input);
    const registered = await queries.projects();
    assertSelection(expected);
    // 이전 프로필에 연결 경로가 있어도 제외된 프로젝트는 카드와 상세 모두 수집하지 않는다.
    const approvedProjects = registered.filter(project => project.path && project.projectId !== "fta-origin").map(project => ({
      key: project.projectId, name: project.name, path: project.path, kind: project.isWww ? "www" as const : "rpa" as const,
    }));
    const result = detail === undefined ? await readDashboard(approvedProjects)
      : await readDashboardWork(approvedProjects, detail.projectKey, detail.workId);
    assertSelection(expected);
    return result;
  });
}
