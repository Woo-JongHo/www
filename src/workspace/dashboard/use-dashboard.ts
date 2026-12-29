/**
 * @architecture arch.chat.workspace
 * @implements RESP-CHAT-WORKSPACE
 */
import      { useCallback, useEffect, useRef, useState               } from "react"                      ;
import type { DashboardSnapshot, DashboardWork, SelectionRef, WwwApi } from "../../shared"               ;
import      { sameSelection                                          } from "../../chat/model/chat-state"           ;
import type { useSelection                                           } from "../selection/use-selection" ;
import type { WorkspaceView                                          } from "../../sidebar/navigation"      ;

export async function refreshSnapshot(
  api        : Pick<WwwApi, "dashboard">          ,
  selection  : { current: SelectionRef | null }   ,
  generation : { current: number }                ,
  onSnapshot : (value: DashboardSnapshot) => void ,
  onError    : (message: string) => void          ,
  onFinish   : () => void                         ,
) {
  const selected = selection.current;
  if (!selected) return;
  const request = ++generation.current;
  const current = () => {
    const latest = selection.current;
    return request === generation.current && latest !== null && sameSelection(selected, latest);
  };
  try {
    const snapshot = await api.dashboard(selected);
    if (current()) onSnapshot(snapshot);
  } catch (failure) {
    if (current()) onError(String(failure));
  } finally {
    if (request === generation.current) onFinish();
  }
}

export function useDashboard(api: WwwApi, selection: ReturnType<typeof useSelection>, view: WorkspaceView, setView: (view: WorkspaceView) => void) {
  const { workspace, matchesSelection, requireSelection, transition } = selection;
  const [snapshot , setSnapshot] = useState<DashboardSnapshot | null>(null);
  const [loading  , setLoading ] = useState(false);
  const [error    , setError   ] = useState("");
  const generation = useRef(0);
  const [targetKey      , setTargetKey     ] = useState<string | null>(null);
  const [operationFocus , setOperationFocus] = useState("");
  const [mapUnit        , setMapUnit       ] = useState("");

  function openOperations(id: string) {
    setOperationFocus(id);
    setView("fta-operations");
  }

  function openMap(id: string) {
    setMapUnit(id);
    setView("node-map");
  }

  const refreshDashboard = async () => {
    const selected = transition.selectionRef.current;
    if (!selected) return;
    setLoading(true);
    setError("");
    await refreshSnapshot(api, transition.selectionRef, generation, setSnapshot, setError, () => setLoading(false));
  };

  const onLoadWork = useCallback(async (card: DashboardWork) => {
    const selected = requireSelection()                                          ;
    const result   = await api.dashboardWork(selected, card.projectKey, card.id) ;
    if (!matchesSelection(selected)) throw new Error("프로젝트가 변경되어 이전 작업 상세를 표시하지 않습니다.");
    return result;
  }, [api]);

  useEffect(() => {
    if (!workspace || (view !== "home" && view !== "dashboard")) return;
    void refreshDashboard();
    const timer = window.setInterval(() => { void refreshDashboard(); }, 15_000);
    return () => { window.clearInterval(timer); generation.current++; };
  }, [workspace?.workspaceKey, workspace?.selectionEpoch, view === "home", view === "dashboard"]);

  return {
    snapshot, loading, error, onLoadWork, refreshDashboard,
    targetKey, setTargetKey, operationFocus, mapUnit, openOperations, openMap,
  };
}
