/**
 * 하나의 사용자 프로필에 속한 지도와 운영 데이터를 열고 초기 프로젝트를 확인한다.
 * @moduleApi
 * @architecture arch.native.lifecycle
 * @implements RESP-NATIVE-LIFECYCLE
 */
import { loadWwwNodeMap, openProjectMaps } from "../../projects/main/project-maps";
import { commandFrom, operationsService } from "../../operations/main/operations";

export function openProjectHost(userData: string, root: string, dist: string, bundled: boolean) {
  const maps    = openProjectMaps(userData, root, dist, bundled);
  const execute = operationsService(userData);

  async function initialProject(workspace: string) {
    const project = (await maps.projects.list()).find(item => item.path === workspace);
    if (!project) throw Error("초기 검증 폴더가 프로젝트 카탈로그에 연결되지 않았습니다.");
    return project.projectId;
  }

  function startRefresh() {
    const refresh = () => { void maps.refreshFtaMap().catch(error => console.warn("Node Map 갱신 실패", error)); };
    refresh();
    const timer = setInterval(refresh, 10_000);
    timer.unref();
    return timer;
  }

  function run(value: unknown, context: Parameters<typeof execute>[1]) {
    return execute(commandFrom(value), context);
  }

  return {
    projects  : maps.projects,
    ftaNodeMap: maps.ftaNodeMap,
    wwwNodeMap: (archiveTemp?: string) => loadWwwNodeMap(dist, archiveTemp),
    initialProject, startRefresh, run,
  };
}
