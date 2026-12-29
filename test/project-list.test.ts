/** @verifies RESP-CHAT-WORKSPACE */
import      { expect, test                } from "bun:test"                               ;
import      { createElement               } from "react"                                  ;
import type { ComponentProps              } from "react"                                  ;
import      { renderToStaticMarkup        } from "react-dom/server"                       ;
import      { ProjectList, projectTabsFor } from "../src/projects/project-list" ;

const current  = { projectId: "www", groupId: "dev", group: "개발", name: "WWW", path: "/www", workspaceKey: "main", favorite: true, isWww: true } ;
const other    = { ...current, projectId: "docs", name: "문서", path: "/docs", workspaceKey: "docs", isWww: false };
const retired  = { ...other, projectId: "fta-origin", name: "원산지", path: "/fta", workspaceKey: "fta" };
const unlinked = { ...other, projectId: "new", name: "미연결", path: "", workspaceKey: "", favorite: false }                                       ;
const projects = [current, other, unlinked, retired];

function unexpected() {
  throw new Error("목록 표시만으로 작업이 실행되었습니다.");
}

type Props = ComponentProps<typeof ProjectList>;

function render(options: Partial<Props> = {}) {
  const props: Props = {
    projects, id: "list", hidden: false, panelRef: null, brand: "test", sessionSwitcher: null,
    view: "chat", workspaceKey: "main", selectionBlocked: false, favoritePending: false, loading: false, error: "",
    onOpen: unexpected, onHome: unexpected, onClose: unexpected, onFavorite: unexpected,
    onConnect: unexpected,
    ...options,
  };
  return renderToStaticMarkup(createElement(ProjectList, props));
}

test("전환 차단 중에는 현재 프로젝트 복귀만 허용하고 즐겨찾기 저장은 따로 제어한다", () => {
  const html = render({ selectionBlocked: true });
  expect(html                             )    .toContain('data-testid="open-current-workspace"'             ) ;
  expect(html                             ).not.toMatch  (/data-testid="open-current-workspace"[^>]*disabled/) ;
  expect(html                             )    .toMatch  (/data-project-id="docs"><button[^>]*disabled/) ;
  expect(html                             )    .toMatch  (/data-testid="connect-project"[^>]*disabled/       ) ;
  expect(html                             ).not.toMatch  (/home-project-favorite[^>]*disabled/               ) ;
  expect(render({ favoritePending: true }))    .toMatch  (/home-project-favorite[^>]*disabled/               ) ;
});

test("전체 화면의 복귀 버튼과 빈 목록·오류·지도 표시를 구분한다", () => {
  expect(render()                                    )    .toContain('data-testid="project-list-close"'          ) ;
  expect(render({ view: "home" })                    ).not.toContain('data-testid="project-list-close"'          ) ;
  expect(render()).not.toMatch(/fta-origin|원산지|fta-map-saved/);
  expect(render({ projects: [retired] })).toContain("등록된 프로젝트가 없습니다.");
  expect(render({ projects: [] })                    ).not.toContain("Node Map"                                  ) ;
  expect(render({ projects: [] })                    )    .toContain("등록된 프로젝트가 없습니다."               ) ;
  expect(render({ projects: [], loading: true })     ).not.toContain("등록된 프로젝트가 없습니다."               ) ;
  expect(render({ projects: [], error: "조회 실패" }))    .toContain('role="alert">조회 실패'                    ) ;
  expect(render({ workspaceKey: undefined })         )    .toMatch  (/data-testid="connect-project"[^>]*disabled/) ;
});

test("탭에서 현재 프로젝트는 대화로 복귀하고 연결된 다른 프로젝트만 전환한다", () => {
  const actions: string[] = [];
  const tabs = projectTabsFor({
    projects, workspaceKey: "main", selectionBlocked: false,
    onCurrent: () => actions.push("현재"),
    onChange: project => actions.push(project.projectId),
  });
  for (const id of ["new", "missing", "www", "fta-origin", "docs"]) tabs.onOpenProject(id);
  expect(tabs.projects.map(item => item.projectId)).toEqual(["www", "docs", "new"]);
  expect(actions).toEqual(["현재", "docs"]);
});
