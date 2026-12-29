/**
 * 탭별 프로젝트 목록의 최신 응답, 즐겨찾기 저장과 탭 포커스를 관리한다.
 * @moduleApi
 * @architecture arch.chat.workspace
 * @implements RESP-CHAT-WORKSPACE
 */
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { ProjectInfo, WwwApi, WorkspaceSelection, SelectionRef } from "../shared";

export function useProjectCatalog(
  api: Pick<WwwApi, "listProjects" | "setProjectFavorite">,
  { workspace, requireSelection, matchesSelection }: {
    workspace: WorkspaceSelection | null;
    requireSelection(): WorkspaceSelection;
    matchesSelection(value: SelectionRef): boolean;
  },
  sessionId: string,
  active: boolean,
  projectListOpen: boolean,
) {
  const [projects, setProjects] = useState<readonly ProjectInfo[]>([]);
  const projectTabFocus = useRef<string | null>(null);
  useLayoutEffect(() => {
    const tabId = projectTabFocus.current;
    projectTabFocus.current = null;
    if (active && tabId && document.activeElement === document.body) document.getElementById(tabId)?.focus({ preventScroll: true });
  }, [active, projects]);
  const projectGeneration = useRef(0);

  const [projectError           , setProjectError          ] = useState("");
  const [projectLoading         , setProjectLoading        ] = useState(false);
  const [favoritePending        , setFavoritePending       ] = useState(false);

  const refreshProjects = async () => {
    const selected   = requireSelection()                                                           ;
    const generation = ++projectGeneration.current                                                  ;
    const isCurrent  = () => generation === projectGeneration.current && matchesSelection(selected) ;
    setProjectLoading(true);
    setProjectError("");
    try {
      const result = await api.listProjects(selected);
      if (isCurrent()) {
        const focused = document.activeElement;
        projectTabFocus.current = focused?.matches(".session-tab-item [role=tab]")
          && focused.closest(".session-surface")?.id === `session-panel-${sessionId}` ? focused.id : null;
        setProjects(result);
      }
    } catch (failure) {
      if (isCurrent()) {
        setProjects([]);
        setProjectError(String(failure));
      }
    } finally { if (isCurrent()) setProjectLoading(false); }
  };
  useEffect(() => { if (active && workspace) void refreshProjects(); }, [workspace?.workspaceKey, workspace?.selectionEpoch, active, projectListOpen]);

  const toggleFavorite = async (item: ProjectInfo) => {
    if (favoritePending) return;
    const selected = requireSelection();
    setFavoritePending(true);
    setProjectError("");
    try {
      await api.setProjectFavorite(selected, item.workspaceKey, !item.favorite);
      if (matchesSelection(selected)) await refreshProjects();
    } catch (failure) { if (matchesSelection(selected)) setProjectError(`즐겨찾기 저장 실패: ${String(failure)}`); }
    finally { setFavoritePending(false); }
  };

  return { projects, projectError, setProjectError, projectLoading, favoritePending, refreshProjects, toggleFavorite };
}
