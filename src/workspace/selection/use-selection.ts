/**
 * 현재 탭의 작업 공간과 대화, 리소스를 함께 교체한다.
 * 비동기 구독은 ref에서 최신 선택을 읽고 화면은 같은 값의 상태를 사용한다.
 *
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

export function useSelection() {
  const [workspace, setWorkspace] = useState<WorkspaceSelection | null>(null);
  const selectionRef = useRef<WorkspaceSelection | null>(null);
  const [threadId  , setThreadId ] = useState<string | null>(null);
  const [switching , setSwitching] = useState(false);
  const threadRef        = useRef<string | null>(null)  ;
  const switchingRef     = useRef(false)                ;
  const switchGeneration = useRef(0)                    ;
  const queuedEvents     = useRef<ScopedAppEvent[]>([]) ;
  const [projectStorageWarnings, setProjectStorageWarnings] = useState<readonly ResourceScope[]>([]);
  const [resources, setResources] = useState<ResourceSnapshot | null>(null);
  const resourceRef     = useRef<ResourceSnapshot | null>(null) ;
  const resourceVersion = useRef(0)                             ;
  const liveConnection  = useRef(0)                             ;
  const resourceQueue   = useRef<ResourceSnapshot[]>([])        ;

  const requireSelection = (): WorkspaceSelection => {
    if (!selectionRef.current) throw new Error("프로젝트 선택을 기다려 주세요.");
    return selectionRef.current;
  };
  const matchesSelection = (value: SelectionRef, selected = selectionRef.current) => selected !== null && sameSelection(value, selected);
  const acceptResources = (snapshot: ResourceSnapshot) => {
    const scope = { ...snapshot, workspaceKey: snapshot.scope.workspaceKey };
    if (!matchesSelection(scope) || snapshot.scope.threadId !== threadRef.current) return false;
    const previous = resourceRef.current;
    if (previous && previous.scope.workspaceKey === snapshot.scope.workspaceKey
      && previous.scope.threadId === snapshot.scope.threadId && previous.selectionEpoch === snapshot.selectionEpoch
      && (previous.revision > snapshot.revision
        || (previous.revision === snapshot.revision && previous.durableRevision > snapshot.durableRevision))) return false;
    resourceRef.current = snapshot;
    resourceVersion.current++;
    setResources(snapshot);
    return true;
  };

  // 조회 도중 실시간 갱신이 왔다면 같은 버전의 응답으로 그 상태를 덮지 않는다.
  function beginResourceLoad(selected: SelectionRef) {
    const version = resourceVersion.current;
    return (snapshot: ResourceSnapshot | null) => {
      if (!snapshot || !matchesSelection(selected)) return false;
      const latest = resourceRef.current;
      if (
        version !== resourceVersion.current && latest
        && snapshot.revision <= latest.revision
        && snapshot.durableRevision <= latest.durableRevision
      ) return false;
      return acceptResources(snapshot);
    };
  }

  function selectWorkspace(next: WorkspaceSelection) {
    selectionRef.current = next;
    setWorkspace(next);
  }

  function selectThread(id: string | null) {
    threadRef.current = id;
    setThreadId(id);
  }

  function applySelection(result: ConversationSelection, projectChanged: boolean) {
    if (projectChanged) {
      liveConnection.current = 0;
      if (result.resourceStorageWarnings?.length) setProjectStorageWarnings(result.resourceStorageWarnings);
    }
    selectWorkspace(result.workspace);
    selectThread(projectChanged ? null : result.threadId);
    resourceRef.current = null;
    setResources(null);
    if (!projectChanged && result.resources) acceptResources(result.resources);
  }

  const transition = {
    selectionRef, threadRef, switchingRef, switchGeneration, queuedEvents, resourceQueue,
    setSwitching, applySelection, acceptResources,
  };

  return {
    workspace, threadId, resources, projectStorageWarnings, switching, transition,
    selectWorkspace, selectThread, requireSelection, matchesSelection,
    acceptResources, beginResourceLoad, liveConnection,
  };
}
