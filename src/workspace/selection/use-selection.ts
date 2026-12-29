/**
 * 현재 탭의 작업 공간과 대화, 리소스를 함께 교체한다.
 * 비동기 구독은 ref에서 최신 선택을 읽고 화면은 같은 값의 상태를 사용한다.
 *
 * @moduleApi
 * @architecture arch.chat.workspace
 * @implements RESP-CHAT-WORKSPACE
 */
import      { useRef, useState        } from "react"            ;
import      { sameSelection           } from "../../chat/model/chat-state" ;
import type {
              ConversationSelection ,
              ResourceScope         ,
              ResourceSnapshot      ,
              ScopedAppEvent        ,
              SelectionRef          ,
              WorkspaceSelection
                                      } from "../../shared"     ;

interface SelectionView {
  workspace : WorkspaceSelection | null;
  threadId  : string | null;
  resources : ResourceSnapshot | null;
}

function createTransitionBuffers() {
  const queuedEvents   : ScopedAppEvent[]   = [];
  const resourceQueue  : ResourceSnapshot[] = [];
  return {
    switchingRef     : { current: false         },
    switchGeneration : { current: 0             },
    queuedEvents     : { current: queuedEvents  },
    resourceQueue    : { current: resourceQueue },
  };
}

/** 요청을 시작한 선택을 보존하고 응답을 반영할 때는 최신 탭·프로세스·프로젝트와 대조한다. */
export function captureSelection<T extends SelectionRef>(ref: { readonly current: T | null }) {
  const selected = ref.current;
  if (!selected) return null;
  return { selected, isCurrent: () => ref.current !== null && sameSelection(selected, ref.current) };
}

export function useSelection() {
  const [view, setView] = useState<SelectionView>({ workspace: null, threadId: null, resources: null });
  const [switching, setSwitching] = useState(false);
  const [projectStorageWarnings, setProjectStorageWarnings] = useState<readonly ResourceScope[]>([]);

  const selectionRef    = useRef<WorkspaceSelection | null>(null);
  const threadRef       = useRef<string | null>(null);
  const liveConnection  = useRef(0);
  const resourceCursor  = useRef<{ snapshot: ResourceSnapshot | null; version: number }>({ snapshot: null, version: 0 });
  const buffers         = useRef<ReturnType<typeof createTransitionBuffers> | null>(null);
  if (!buffers.current) buffers.current = createTransitionBuffers();

  const requireSelection = (): WorkspaceSelection => {
    if (!selectionRef.current) throw new Error("프로젝트 선택을 기다려 주세요.");
    return selectionRef.current;
  };
  const matchesSelection = (value: SelectionRef, selected = selectionRef.current) => selected !== null && sameSelection(value, selected);
  const acceptResources = (snapshot: ResourceSnapshot) => {
    const scope = { ...snapshot, workspaceKey: snapshot.scope.workspaceKey };
    if (!matchesSelection(scope) || snapshot.scope.threadId !== threadRef.current) return false;
    const previous = resourceCursor.current.snapshot;
    if (previous && previous.scope.workspaceKey === snapshot.scope.workspaceKey
      && previous.scope.threadId === snapshot.scope.threadId && previous.selectionEpoch === snapshot.selectionEpoch
      && (previous.revision > snapshot.revision
        || (previous.revision === snapshot.revision && previous.durableRevision > snapshot.durableRevision))) return false;
    resourceCursor.current.snapshot = snapshot;
    resourceCursor.current.version++;
    setView(previous => ({ ...previous, resources: snapshot }));
    return true;
  };

  // 조회 도중 실시간 갱신이 왔다면 같은 버전의 응답으로 그 상태를 덮지 않는다.
  function beginResourceLoad(selected: SelectionRef) {
    const version = resourceCursor.current.version;
    return (snapshot: ResourceSnapshot | null) => {
      if (!snapshot || !matchesSelection(selected)) return false;
      const latest = resourceCursor.current.snapshot;
      if (
        version !== resourceCursor.current.version && latest
        && snapshot.revision <= latest.revision
        && snapshot.durableRevision <= latest.durableRevision
      ) return false;
      return acceptResources(snapshot);
    };
  }

  function selectWorkspace(next: WorkspaceSelection) {
    selectionRef.current = next;
    setView(previous => ({ ...previous, workspace: next }));
  }

  function selectThread(id: string | null) {
    threadRef.current = id;
    setView(previous => ({ ...previous, threadId: id }));
  }

  function applySelection(result: ConversationSelection, projectChanged: boolean) {
    if (projectChanged) {
      liveConnection.current = 0;
      if (result.resourceStorageWarnings?.length) setProjectStorageWarnings(result.resourceStorageWarnings);
    }
    const workspace = result.workspace;
    const threadId  = projectChanged ? null : result.threadId;
    selectionRef.current = workspace;
    threadRef.current = threadId;
    resourceCursor.current.snapshot = null;
    setView({ workspace, threadId, resources: null });
    if (!projectChanged && result.resources) acceptResources(result.resources);
  }

  const transition = {
    ...buffers.current, selectionRef, threadRef,
    setSwitching, applySelection, acceptResources,
  };

  return {
    ...view, projectStorageWarnings, switching, transition,
    selectWorkspace, selectThread, requireSelection, matchesSelection,
    capture: () => captureSelection(selectionRef),
    acceptResources, beginResourceLoad, liveConnection,
  };
}
