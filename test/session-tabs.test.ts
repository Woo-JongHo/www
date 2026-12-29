import      { expect, test                       } from "bun:test"                               ;
import      { createElement                      } from "react"                                  ;
import      { renderToStaticMarkup               } from "react-dom/server"                       ;
import      { closeReason, SessionTabs, sessionTabDestination, sessionsInWorkspace } from "../src/projects/session-tabs" ;
import      { retainedSessionId                  } from "../src/projects/use-sessions"  ;
import type { NativeSessionSummary               } from "../src/shared"                          ;

const workspace = { name: "프로젝트", path: "/repo", branch: null, changes: 0, workspaceKey: "repo", selectionEpoch: 1, processEpoch: "p" };
const tab = (id: string, extra: Partial<NativeSessionSummary> = {}): NativeSessionSummary => ({
  id, title: id, workspace, threadId: null, busy: false, approvalCount: 0, failed: false,
  connectionGeneration: 0, transport: "disconnected", activeTurnId: null, turnStarting: false, interrupting: false,
  compaction: { state: "idle" },
  ...extra,
});
const render = (tabs: NativeSessionSummary[], activeId: string, canClose?: (id: string) => { allowed: boolean; reason?: string }) => renderToStaticMarkup(createElement(SessionTabs, { tabs, activeId, creating: false, onSelect: () => {}, onCreate: () => {}, onClose: () => {}, canClose }));

test("탭의 선택과 패널 연결, 실제 상태 및 닫기 제한을 제공한다", () => {
  const html   = render([tab("a", { busy: true, approvalCount: 1 }), tab("b", { failed: true })], "b", (id) => id === "b" ? { allowed: false, reason: "초안이 있습니다." } : { allowed: true }) ;
  const first  = html.match(/<button[^>]*id="session-tab-a"[^>]*>/)?.[0] ?? ""                                                                                                                  ;
  const second = html.match(/<button[^>]*id="session-tab-b"[^>]*>/)?.[0] ?? ""                                                                                                                  ;
  for (const attribute of ['aria-controls="session-panel-a"', 'aria-selected="false"', 'tabindex="-1"', 'aria-describedby="session-close-reason-a"']) expect(first).toContain(attribute);
  for (const attribute of ['aria-controls="session-panel-b"', 'aria-selected="true"', 'tabindex="0"', 'aria-describedby="session-close-reason-b"']) expect(second).toContain(attribute);
  expect(html).toContain("실행 중"                                                                      ) ;
  expect(html).toContain("승인 1"                                                                       ) ;
  expect(html).toContain("실패"                                                                         ) ;
  expect(html).toMatch  (/aria-label="a 탭 닫기: 승인 요청을 처리한 뒤 닫을 수 있습니다\."[^>]*disabled/) ;
  expect(html).toMatch  (/aria-label="b 탭 닫기: 초안이 있습니다\."[^>]*disabled/                       ) ;
});

test("마지막 탭은 닫을 수 없고 방향키는 목록 끝에서 순환한다", () => {
  expect(render([tab("a")], "a")                  ).toMatch(/aria-label="a 탭 닫기: 마지막 탭은 닫을 수 없습니다\."[^>]*disabled/) ;
  expect(sessionTabDestination("ArrowRight", 2, 3)).toBe   (0                                                                    ) ;
  expect(sessionTabDestination("ArrowLeft", 0, 3) ).toBe   (2                                                                    ) ;
  expect(sessionTabDestination("Home", 1, 3)      ).toBe   (0                                                                    ) ;
  expect(sessionTabDestination("End", 1, 3)       ).toBe   (2                                                                    ) ;
  expect(sessionTabDestination("Enter", 1, 3)).toBeNull();
  expect(sessionTabDestination("ArrowLeft", 0, 0)).toBeNull();
});

test("세로 전환기는 카탈로그 그룹과 표시명 순서를 보존하고 연결된 경로의 세션만 배치한다", () => {
  const catalogRoot   = { projectId: "catalog-root", groupId: "alpha", group: "개발 도구", name: "개발 환경", workspaceKey: "www-local", path: "/www", favorite: false }                        ;
  const catalogTarget = { projectId: "catalog-target", groupId: "beta", group: "팀 프로젝트", name: "원산지 업무", workspaceKey: workspace.workspaceKey, path: workspace.path, favorite: true } ;
  const unlinked      = { ...catalogTarget, projectId: "catalog-unlinked", name: "통계", workspaceKey: "", path: "", favorite: false }                                                          ;
  const rootTab       = tab("root", { workspace: { ...workspace, workspaceKey: catalogRoot.workspaceKey } })                                                                                    ;
  const targetTab     = tab("target")                                                                                                                                                           ;
  const oldTab        = tab("old", { workspace: { ...workspace, workspaceKey: "old-local", name: "디스크 폴더" } })                                                                             ;
  const html = renderToStaticMarkup(createElement(SessionTabs, {
    tabs: [targetTab, oldTab, rootTab], activeId: targetTab.id, creating: false, orientation: "vertical",
    projects: [catalogRoot, catalogTarget, unlinked],
    onSelect() {}, onCreate() {}, onClose() {}, onOpenProject() {},
  }));
  expect(html).toMatch(/aria-label="개발 도구".*?>개발 환경<.*?id="session-tab-root".*?aria-label="팀 프로젝트".*?>원산지 업무<.*?id="session-tab-target".*?disabled="">통계<.*?id="session-tab-old"/);
  expect(html).not.toContain("디스크 폴더");
});

test("가로 탭은 현재 프로젝트의 열린 세션과 추가 버튼만 표시한다", () => {
  const current = tab("www-1", { workspace: { ...workspace, name: "WWW", workspaceKey: "www" } });
  const sibling = tab("www-2", { workspace: { ...workspace, name: "WWW", workspaceKey: "www" } });
  const other   = tab("woo-1", { workspace: { ...workspace, name: "WOO", workspaceKey: "woo" } });
  const html = renderToStaticMarkup(createElement(SessionTabs, {
    tabs: [other, current, sibling], activeId: current.id, creating: false,
    projects: [
      { projectId: "woo", groupId: "tools", group: "도구", name: "WOO", workspaceKey: "woo", path: "/woo", favorite: false },
      { projectId: "www", groupId: "tools", group: "도구", name: "WWW", workspaceKey: "www", path: "/www", favorite: false },
      { projectId: "empty", groupId: "work", group: "업무", name: "RPA", workspaceKey: "rpa", path: "/rpa", favorite: false },
    ],
    onSelect() {}, onCreate() {}, onClose() {}, onOpenProject() {},
  }));
  expect(html)    .toContain   ('id="session-tab-www-1"')      ;
  expect(html)    .toContain   ('id="session-tab-www-2"')      ;
  expect(html)    .toContain   ('class="session-tab-create"')  ;
  expect(html)    .not.toContain('id="session-tab-woo-1"')      ;
  expect(html)    .not.toContain("tab-project-group")           ;
  expect(html)    .not.toContain("tab-project-name")            ;
  expect(html)    .not.toContain(">RPA<")                       ;
});

test("마지막 탭 보호는 다른 프로젝트의 세션 수와 무관하다", () => {
  const current = tab("www", { workspace: { ...workspace, workspaceKey: "www" } });
  const other   = tab("woo", { workspace: { ...workspace, workspaceKey: "woo" } });
  const html    = render([current, other], current.id);
  expect(sessionsInWorkspace([current, other], current.id)).toEqual([current]);
  expect(html).toMatch(/aria-label="www 탭 닫기: 마지막 탭은 닫을 수 없습니다\."[^>]*disabled/);
});

test("활성 탭을 닫으면 같은 프로젝트의 남은 세션을 선택한다", () => {
  const current = tab("www-1", { workspace: { ...workspace, workspaceKey: "www" } });
  const sibling = tab("www-2", { workspace: { ...workspace, workspaceKey: "www" } });
  const other   = tab("woo", { workspace: { ...workspace, workspaceKey: "woo" } });
  expect(retainedSessionId([other, current, sibling], [other, sibling], current.id)).toBe(sibling.id);
});

test("빈 카탈로그에서는 프로젝트를 생성하지 않고 열린 대화 탭만 유지한다", () => {
  const html = render([tab("기존 대화")], "기존 대화");
  expect(html)    .toContain('role="tab"'      ) ;
  expect(html).not.toContain("tab-project-name") ;
  expect(html).not.toContain('role="group"'    ) ;
});

test("부모 턴이 쉬고 있어도 실행 중인 하위 작업이 있는 탭은 닫히지 않는다", () => {
  const html  = render([tab("a", { activeSubagentCount: 1 }), tab("b")], "b")    ;
  const close = html.match(/<button[^>]+class="session-tab-close"[^>]+>/g) ?? [] ;
  expect(close[0])    .toContain("하위 작업이 진행 중입니다.") ;
  expect(close[0])    .toContain("disabled"                  ) ;
  expect(close[1]).not.toContain("disabled"                  ) ;
  expect(html    )    .toContain("하위 작업 중"              ) ;
});

test("실제 닫기 판정은 탭의 차단 안내와 같고 마지막 탭과 승인 보호를 우선한다", () => {
  const local = { allowed: false, reason: "초안 보존" };
  for (const state of [{ approvalCount: 2, busy: true }, { activeSubagentCount: 1 }, { busy: true }, {}]) {
    const item = tab("a", state);
    const reason = closeReason(item, false, local);
    expect(reason).not.toBe("");
    expect(render([item, tab("b")], "a", () => local)).toContain("a 탭 닫기: " + reason);
    expect(closeReason(item, true, local)).toBe("마지막 탭은 닫을 수 없습니다.");
  }
  expect(closeReason(tab("a"), false, { allowed: true })).toBe("");
});
