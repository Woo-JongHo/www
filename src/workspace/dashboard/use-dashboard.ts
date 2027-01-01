/**
 * @architecture arch.chat.workspace
 * @implements RESP-CHAT-WORKSPACE
 */
import      { useCallback, useEffect, useRef, useState               } from "react"                      ;
import type { DashboardSnapshot, DashboardWork, SelectionRef, WwwApi, WorkspaceView } from "../../shared"               ;
import type { useSelection                                           } from "../selection/use-selection" ;

export async function refreshSnapshot(
  api        : Pick<WwwApi, "dashboard">          ,
  selection  : { selected: SelectionRef; isCurrent(): boolean },
  generation : { current: number }                ,
  onSnapshot : (value: DashboardSnapshot) => void ,
  onError    : (message: string) => void          ,
  onFinish   : () => void                         ,
) {
  const request = ++generation.current;
  const current = () => request === generation.current && selection.isCurrent();
  try {
    const snapshot = await api.dashboard(selection.selected);
    if (current()) onSnapshot(snapshot);
  } catch (failure) {
    if (current()) onError(String(failure));
  } finally {
    if (request === generation.current) onFinish();
  }
}

export function useDashboard(api: WwwApi, selection: ReturnType<typeof useSelection>, view: WorkspaceView, setView: (view: WorkspaceView) => void, active: boolean) {
  const { workspace, matchesSelection, requireSelection, capture } = selection;
  const [loaded, setLoaded] = useState<{ selected: SelectionRef; snapshot: DashboardSnapshot } | null>(null);
  const snapshot = loaded && matchesSelection(loaded.selected) ? loaded.snapshot : null;
  const [loading  , setLoading ] = useState(false);
  const [failure, setFailure] = useState<{ selected: SelectionRef; message: string } | null>(null);
  const error = failure && matchesSelection(failure.selected) ? failure.message : "";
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
    const scope = capture();
    if (!scope) return;
    setLoading(true);
    await refreshSnapshot(api, scope, generation, value => {
      setLoaded({ selected: scope.selected, snapshot: value });
      setFailure(null);
    }, message => setFailure({ selected: scope.selected, message }), () => setLoading(false));
  };

  const onLoadWork = useCallback(async (card: DashboardWork) => {
    const selected = requireSelection()                                          ;
    const result   = await api.dashboardWork(selected, card.projectKey, card.id) ;
    if (!matchesSelection(selected)) throw new Error("프로젝트가 변경되어 이전 작업 상세를 표시하지 않습니다.");
    return result;
  }, [api]);

  useEffect(() => {
    if (!active || !workspace || (view !== "home" && view !== "dashboard" && view !== "work")) return;
    void refreshDashboard();
    const timer = window.setInterval(() => { void refreshDashboard(); }, 15_000);
    return () => { window.clearInterval(timer); generation.current++; };
  }, [active, workspace?.workspaceKey, workspace?.selectionEpoch, workspace?.processEpoch, view === "home", view === "dashboard", view === "work"]);

  return {
    snapshot, loading, error, onLoadWork, refreshDashboard,
    targetKey, setTargetKey, operationFocus, mapUnit, openOperations, openMap,
  };
}
