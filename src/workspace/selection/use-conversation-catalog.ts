/**
 * 현재 작업 공간의 대화 목록, 검색어, 이전 페이지 요청을 함께 관리한다.
 *
 * @architecture arch.chat.workspace
 * @implements RESP-CHAT-WORKSPACE
 */
import      { useEffect, useRef, useState } from "react"            ;
import      { sameSelection               } from "../../chat/model/chat-state" ;
import type { WorkspaceSelection, WwwApi  } from "../../shared"     ;
import      { mergeCatalog                } from "./catalog"        ;
import type { LoadedCatalog, RefreshMode  } from "./catalog"        ;

interface CatalogInput {
  api: Pick<WwwApi, "listConversations">;
  workspace: WorkspaceSelection | null;
  current(): WorkspaceSelection | null;
  chatVisible: boolean;
  mapVisible: boolean;
}

function emptyCatalog(): LoadedCatalog {
  return { threads: [], nextCursor: null, loadedEarlierPages: false };
}

export function useConversationCatalog(input: CatalogInput) {
  const { api, workspace, current, chatVisible, mapVisible } = input;
  const [catalog, setCatalog] = useState(emptyCatalog);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const generation  = useRef(0)                                        ;
  const earlierPage = useRef<{ refreshPending: boolean } | null>(null) ;

  function invalidate() {
    generation.current++;
    earlierPage.current = null;
  }

  function clear() {
    invalidate();
    setCatalog(emptyCatalog());
    setLoading(false);
    setError("");
    setSearch("");
  }

  async function refresh(mode: RefreshMode = "background") {
    // 이전 페이지를 가져오는 동안 자동 갱신은 한 건만 예약한다.
    if (mode === "background" && earlierPage.current) {
      earlierPage.current.refreshPending = true;
      return;
    }
    const selected = current()                                                     ;
    const cursor   = mode === "more" ? catalog.nextCursor ?? undefined : undefined ;
    if (!selected || (mode === "more" && cursor === undefined)) return;

    const request = ++generation.current                                    ;
    const page    = cursor === undefined ? null : { refreshPending: false } ;
    const isCurrent = () => {
      const active = current();
      return generation.current === request && active !== null && sameSelection(active, selected);
    };

    earlierPage.current = page;
    setLoading(true);
    setError("");
    try {
      const result = await api.listConversations(selected, cursor);
      if (isCurrent()) setCatalog(previous => mergeCatalog(previous, result, mode));
    } catch (failure) {
      if (isCurrent()) {
        // 자동 갱신으로 실패 안내와 재시도 커서를 덮지 않는다.
        if (page) page.refreshPending = false;
        setError(String(failure));
      }
    } finally {
      if (isCurrent()) {
        earlierPage.current = null;
        setLoading(false);
        if (page?.refreshPending) void refresh();
      }
    }
  }

  useEffect(() => {
    if (workspace && (chatVisible || mapVisible)) void refresh();
    return invalidate;
  }, [workspace?.path, workspace?.selectionEpoch, chatVisible, mapVisible]);

  const list = {
    items   : catalog.threads             ,
    hasMore : Boolean(catalog.nextCursor) ,
    search                                , loading, error,
    onSearch: setSearch,
    onRefresh: refresh,
  };
  return { list, refresh, clear };
}
