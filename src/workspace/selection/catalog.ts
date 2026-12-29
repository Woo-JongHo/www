/**
 * 저장 대화의 페이지 순서와 자동 갱신 시 유지할 검색 범위를 결정한다.
 *
 * @architecture arch.chat.workspace
 * @implements RESP-CHAT-WORKSPACE
 */
import type { ConversationCatalog } from "../../contracts/model/conversation";

export type RefreshMode = "background" | "reset" | "more";

export interface LoadedCatalog extends ConversationCatalog {
  loadedEarlierPages: boolean;
}

export function mergeCatalog(current: LoadedCatalog, page: ConversationCatalog, mode: RefreshMode): LoadedCatalog {
  if (mode === "more") {
    const threads = new Map([...current.threads, ...page.threads].map(item => [item.id, item]));
    return { threads: [...threads.values()], nextCursor: page.nextCursor, loadedEarlierPages: true };
  }

  // 자동 갱신은 최신 항목만 교체한다. 다음 커서는 마지막으로 불러온 페이지의 것이다.
  if (mode === "background" && current.loadedEarlierPages) {
    const refreshed = new Set(page.threads.map(item => item.id))              ;
    const earlier   = current.threads.filter(item => !refreshed.has(item.id)) ;
    return { ...current, threads: [...page.threads, ...earlier] };
  }

  return { ...page, loadedEarlierPages: false };
}
