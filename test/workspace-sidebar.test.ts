/** @verifies RESP-CHAT-WORKSPACE */
import      { expect, test          } from "bun:test"                                   ;
import      { createElement         } from "react"                                      ;
import      { renderToStaticMarkup  } from "react-dom/server"                           ;
import      { ConversationList      } from "../src/workspace/sidebar/conversation-list" ;
import type { ConversationListProps } from "../src/workspace/sidebar/conversation-list" ;
import      { sidebarNavigation     } from "../src/workspace/sidebar/navigation"        ;

test("프로젝트에 따른 메뉴 노출과 실패·리포트 안내를 구분한다", () => {
  const state    = { showRpaStandard: false, failedDraft: false, reportHint: "" }                                       ;
  const normal   = sidebarNavigation(state)                                                                             ;
  const origin   = sidebarNavigation({ ...state, projectId: "fta-origin", failedDraft: true, reportHint: "새 보고서" }) ;
  const standard = sidebarNavigation({ ...state, projectId: "other", showRpaStandard: true })                           ;

  expect(normal.visiblePages.map(page => page.id)  ).toEqual      (["dashboard", "chat", "ecosystem", "reports", "monitoring"]                ) ;
  expect(origin.visiblePages.map(page => page.id)  ).toEqual      (["dashboard", "node-map", "chat", "ecosystem", "reports", "monitoring"]    ) ;
  expect(standard.visiblePages.map(page => page.id)).toEqual      (["dashboard", "rpa-standard", "chat", "ecosystem", "reports", "monitoring"]) ;
  expect(normal.hints                              ).toMatchObject({ chat: "", reports: "작업 이야기" }                                       ) ;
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

function unexpectedAction() {
  throw new Error("표시 중에 대화 전환이나 요청이 발생했습니다.");
}

test("제목과 미리보기를 검색하고 결과가 없어도 이전 페이지를 요청할 수 있다", () => {
  const missing = render({ search: "없는 대화" });
  expect(render({ search: "회의" })          )    .toContain('data-thread-id="one"'                    ) ;
  expect(render({ search: "www" })           )    .toContain('aria-current="true"'                     ) ;
  expect(missing                             )    .toContain("불러온 대화 중 일치하는 항목이 없습니다.") ;
  expect(missing                             )    .toContain('data-testid="load-more-conversations"'   ) ;
  expect(missing                             ).not.toContain('data-testid="conversation-item"'         ) ;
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
  const blocked = render({ selectionBlocked: true, hasMore: false });
  expect(blocked)    .toMatch  (/data-testid="new-conversation"[^>]*disabled/ ) ;
  expect(blocked)    .toMatch  (/data-testid="conversation-item"[^>]*disabled/) ;
  expect(blocked).not.toContain('data-testid="load-more-conversations"'       ) ;
});
