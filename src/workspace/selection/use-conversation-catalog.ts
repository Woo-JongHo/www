/**
 * 현재 작업 공간의 대화 목록, 검색어, 이전 페이지 요청을 함께 관리한다.
 *
 * @architecture arch.chat.workspace
 * @implements RESP-CHAT-WORKSPACE
 */
import      { useEffect, useRef, useState } from "react"            ;
import type { WorkspaceSelection, WwwApi  } from "../../shared"     ;
import      { mergeCatalog                } from "./catalog"        ;
import type { LoadedCatalog, RefreshMode  } from "./catalog"        ;

interface CatalogInput {
  api: Pick<WwwApi, "listConversations">;
  workspace: WorkspaceSelection | null;
  capture(): { selected: WorkspaceSelection; isCurrent(): boolean } | null;
  catalogVisible: boolean;
}

function emptyCatalog(): LoadedCatalog {
  return { threads: [], nextCursor: null, loadedEarlierPages: false };
}

export function useConversationCatalog(input: CatalogInput) {
  const { api, workspace, capture, catalogVisible } = input;
  const [catalog, setCatalog] = useState(emptyCatalog);
  const [status, setStatus] = useState<"idle" | "loading" | "settled">("idle");
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const generation  = useRef(0)                                        ;
  const visible = useRef(false);
  const manualRequest = useRef<{ refreshPending: boolean } | null>(null) ;

  function invalidate() {
    generation.current++;
    manualRequest.current = null;
  }

  function clear() {
    invalidate();
    setCatalog(emptyCatalog());
    setStatus("idle");
    setError("");
    setSearch("");
  }

  async function refresh(mode: RefreshMode = "background") {
    // 탭별 구독은 첫 렌더의 refresh를 보관한다. 숨김 중 완료된 턴은 복귀 시 한 번 조회한다.
    if (mode === "background" && !visible.current) return;
    // 사용자가 요청한 페이지를 가져오는 동안 자동 갱신은 한 건만 예약한다.
    if (mode === "background" && manualRequest.current) {
      manualRequest.current.refreshPending = true;
      return;
    }
    const scope    = capture()                                                     ;
    const cursor   = mode === "more" ? catalog.nextCursor ?? undefined : undefined ;
    if (!scope || (mode === "more" && cursor === undefined)) return;

    const request = ++generation.current                                    ;
    const page    = mode === "background" ? null : { refreshPending: false } ;
    const isCurrent = () => generation.current === request && scope.isCurrent();

    manualRequest.current = page;
    setStatus("loading");
    setError("");
    try {
      const result = await api.listConversations(scope.selected, cursor);
      if (isCurrent()) setCatalog(previous => mergeCatalog(previous, result, mode));
    } catch (failure) {
      if (isCurrent()) {
        // 자동 갱신으로 실패 안내와 재시도 커서를 덮지 않는다.
        if (page) page.refreshPending = false;
        setError(String(failure).trim() || "대화 목록을 불러오지 못했습니다.");
      }
    } finally {
      if (isCurrent()) {
        manualRequest.current = null;
        setStatus("settled");
        if (page?.refreshPending) void refresh();
      }
    }
  }

  useEffect(() => invalidate, [workspace?.workspaceKey, workspace?.path, workspace?.selectionEpoch, workspace?.processEpoch]);
  const shouldLoad = workspace !== null && catalogVisible;
  useEffect(() => {
    visible.current = shouldLoad;
    if (shouldLoad) void refresh();
    return () => {
      visible.current = false;
      // 같은 선택의 패널을 접어도 사용자가 요청한 페이지는 끝까지 받는다.
      if (!manualRequest.current) invalidate();
    };
  }, [workspace?.workspaceKey, workspace?.path, workspace?.selectionEpoch, workspace?.processEpoch, shouldLoad]);

  const list = {
    hidden  : !catalogVisible            ,
    items   : catalog.threads             ,
    hasMore : Boolean(catalog.nextCursor) ,
    // 첫 화면과 프로젝트 전환 직후에는 아직 조회 효과가 실행되지 않았다.
    loading : status === "loading" || (status === "idle" && shouldLoad),
    search, error,
    onSearch: setSearch,
    onRefresh: refresh,
  };
  return { list, refresh, clear };
}
