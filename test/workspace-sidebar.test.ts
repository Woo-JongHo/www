/** @verifies RESP-CHAT-WORKSPACE */
import      { expect, test          } from "bun:test"                                   ;
import      { createElement         } from "react"                                      ;
import      { renderToStaticMarkup  } from "react-dom/server"                           ;
import      { ConversationList      } from "../src/sidebar/conversation-list" ;
import type { ConversationListProps } from "../src/sidebar/conversation-list" ;
import      { sidebarNavigation     } from "../src/sidebar/navigation"        ;
import { useConversationCatalog } from "../src/workspace/selection/use-conversation-catalog";

test("프로젝트에 따른 메뉴 노출과 실패·리포트 안내를 구분한다", () => {
  const state    = { showRpaStandard: false, failedDraft: false, reportHint: "" }                                       ;
  const normal   = sidebarNavigation(state)                                                                             ;
  const origin   = sidebarNavigation({ ...state, projectId: "fta-origin", failedDraft: true, reportHint: "새 보고서" }) ;
  const standard = sidebarNavigation({ ...state, projectId: "other", showRpaStandard: true })                           ;

  expect(normal.visiblePages.map(page => page.id)  ).toEqual      (["dashboard", "chat", "ecosystem", "reports", "monitoring"]                ) ;
  expect(origin.visiblePages).toEqual(normal.visiblePages);
  expect(origin.visiblePages.filter(page => page.label === "Node Map").map(page => page.id)).toEqual(["ecosystem"]);
  expect(standard.visiblePages.map(page => page.id)).toEqual      (["dashboard", "rpa-standard", "chat", "ecosystem", "reports", "monitoring"]) ;
  expect(normal.hints                              ).toMatchObject({ chat: "", reports: "" }                                                  ) ;
  expect(origin.hints                              ).toMatchObject({ chat: "실패한 요청 확인", reports: "새 보고서" }                         ) ;
});

function render(options: Partial<ConversationListProps>) {
  const props: ConversationListProps = {
    items: [{ id: "one", title: "회의", preview: "WWW 작업", cwd: "/", status: "idle", updatedAt: null }],
    hidden: false, threadId: "one", search: "", loading: false, error: "", hasMore: true,
    selectionBlocked: false, switching: false,
    onSearch: unexpectedAction, onSelect: unexpectedAction, onRefresh: unexpectedAction,
    ...options,
  };
  return renderToStaticMarkup(createElement(ConversationList, props));
}

function unexpectedAction(): never {
  throw new Error("표시 중에 대화 전환이나 요청이 발생했습니다.");
}

test("목록 표시와 첫 조회의 준비 상태가 일치하고 숨은 목록은 조회를 시작하지 않는다", () => {
  const workspace = { name: "WWW", path: "/", branch: null, changes: 0, workspaceKey: "www", selectionEpoch: 1, processEpoch: "p" };
  function InitialList({ catalogVisible }: { catalogVisible: boolean }) {
    const { list } = useConversationCatalog({
      api: { listConversations: unexpectedAction }, workspace, capture: () => ({ selected: workspace, isCurrent: () => true }),
      catalogVisible,
    });
    expect(list.hidden).toBe(!catalogVisible);
    expect(list.loading).toBe(catalogVisible);
    return createElement(ConversationList, {
      ...list, threadId: null, selectionBlocked: false, switching: false, onSelect: unexpectedAction,
    });
  }
  for (const catalogVisible of [true, false]) {
    const html = renderToStaticMarkup(createElement(InitialList, { catalogVisible }));
    if (!catalogVisible) continue;
    expect(html).not.toContain("저장된 대화가 없습니다.");
    expect(html).toContain("불러오는 중");
  }
});

test("제목과 미리보기를 검색하고 결과가 없어도 이전 페이지를 요청할 수 있다", () => {
  const missing = render({ search: "없는 대화" });
  expect(render({ search: "회의" })          )    .toContain('data-thread-id="one"'                    ) ;
  expect(render({ search: "www" })           )    .toContain('aria-current="true"'                     ) ;
  expect(missing                             )    .toContain("불러온 대화 중 일치하는 항목이 없습니다.") ;
  expect(missing                             )    .toContain('data-testid="load-more-conversations"'   ) ;
  expect(missing                             ).not.toContain('data-testid="conversation-item"'         ) ;
  for (const state of [{ loading: true }, { error: "목록 조회 실패" }]) {
    const html = render({ search: "없는 대화", ...state });
    expect(html).not.toContain("일치하는 항목이 없습니다.");
    expect(html).toContain(state.loading ? "불러오는 중" : "목록 조회 실패");
    expect(html).toContain('data-testid="load-more-conversations"');
    expect(render({ search: "회의", ...state })).toContain('data-thread-id="one"');
  }
  expect(render({ items: [] })               )    .toContain("이 작업 폴더에 저장된 대화가 없습니다."  ) ;
  expect(render({ items: [], loading: true })).not.toContain("저장된 대화가 없습니다."                 ) ;
  expect(render({ items: [], error: "실패" })).not.toContain("저장된 대화가 없습니다."                 ) ;
});

test("조회와 전환 중에는 목록 요청만 막고 대화 선택은 별도 조건을 따른다", () => {
  for (const props of [{ switching: true }, { loading: true }]) {
    const html = render(props);
    expect(html)    .toMatch(/<button[^>]*disabled[^>]*aria-label="대화 목록 새로고침"/) ;
    expect(html)    .toMatch(/data-testid="load-more-conversations"[^>]*disabled/      ) ;
    expect(html).not.toMatch(/data-testid="conversation-item"[^>]*disabled/            ) ;
  }
  const blocked = render({ selectionBlocked: true, hasMore: false, threadId: "other" });
  expect(blocked)    .toMatch  (/data-testid="new-conversation"[^>]*disabled/ ) ;
  expect(blocked)    .toMatch  (/data-testid="conversation-item"[^>]*disabled/) ;
  expect(blocked).not.toContain('data-testid="load-more-conversations"'       ) ;
});

test("실행 중에도 현재 행으로 돌아갈 수 있으며 새 대화와 다른 대화로 전환할 수 없다", () => {
  const item = { title: "실행", preview: "작업", cwd: "/", status: "active", updatedAt: null } as const;
  const html = render({ selectionBlocked: true, items: [{ ...item, id: "one" }, { ...item, id: "two" }] });
  expect(html).toMatch(/data-thread-id="one"[^>]*aria-current="true"/);
  expect(html).not.toMatch(/data-thread-id="one"[^>]*disabled/);
  expect(html).toMatch(/data-thread-id="two"[^>]*disabled/);
  expect(html).toMatch(/data-testid="new-conversation"[^>]*disabled/);
  expect(render({ selectionBlocked: true, switching: true })).toMatch(/data-thread-id="one"[^>]*disabled/);
});

test("검색어를 지울 수 있고 일치 건수와 미리보기·수정 날짜를 표시한다", () => {
  const selected = render({
    items: [
      { id: "one", title: "회의", preview: "WWW 작업", cwd: "/", status: "idle", updatedAt: 1700000000 },
      { id: "two", title: "메모", preview: "메모", cwd: "/", status: "idle", updatedAt: null },
    ],
    search: "  wWw  ",
  });
  expect(selected).toContain('aria-label="검색어 지우기"');
  expect(selected).toContain("1 / 2");
  expect(selected).toContain('class="conversation-preview">WWW 작업');
  expect(selected).toContain("2023-11-14T22:13:20.000Z");
  expect(selected).not.toContain('data-thread-id="two"');
  expect(render({})).not.toContain('aria-label="검색어 지우기"');
});
