/**
 * 대화 탭 목록을 동기화하고 활성 탭, 생성, 닫기와 포커스를 관리한다.
 *
 * @moduleApi
 * @architecture arch.chat.workspace
 * @implements RESP-CHAT-WORKSPACE
 */
import      { useCallback, useEffect, useRef, useState } from "react"          ;
import      { ACTIVE_SUBAGENT_CLOSE_REASON             } from "../../contracts/model/session"   ;
import type { NativeSessionSummary                     } from "../../contracts/model/session"   ;
import      { sessionsInWorkspace                     } from "./session-tabs" ;
import type { SessionCloseState, SessionTabsProps      } from "./session-tabs" ;

export function retainedSessionId(previous: readonly NativeSessionSummary[], next: readonly NativeSessionSummary[], activeId: string | null) {
  if (next.some(session => session.id === activeId)) return activeId;
  const workspaceKey = previous.find(session => session.id === activeId)?.workspace.workspaceKey;
  return next.find(session => session.workspace.workspaceKey === workspaceKey)?.id ?? next[0]?.id ?? null;
}

export function useSessions() {
  const [sessions, setSessions] = useState<NativeSessionSummary[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState("");
  const [closeStates, setCloseStates] = useState(new Map<string, SessionCloseState>());
  const defaultId    = useRef<string | null>(null) ;
  const sessionsRef  = useRef<NativeSessionSummary[]>([]) ;
  const updateSerial = useRef(0)                   ;

  // 구독으로 더 최신 목록을 받았다면 늦게 도착한 초기 조회는 버린다.
  useEffect(() => {
    let disposed = false;
    const accept = (next: NativeSessionSummary[]) => {
      if (disposed) return;
      if (!defaultId.current) defaultId.current = next[0]?.id ?? null;
      const previous = sessionsRef.current;
      sessionsRef.current = next;
      setSessions(next);
      setActiveId(active => retainedSessionId(previous, next, active));
    };
    const unsubscribe = window.www.onSessions((next) => { updateSerial.current++; accept(next); }) ;
    const serial      = updateSerial.current                                                       ;
    void window.www.listSessions().then((next) => { if (serial === updateSerial.current) accept(next); })
      .catch((failure: unknown) => { if (!disposed) setError(String(failure)); });
    return () => { disposed = true; unsubscribe(); };
  }, []);

  const onCloseState = useCallback((id: string, next: SessionCloseState) => {
    setCloseStates(previous => {
      const old = previous.get(id);
      if (old?.allowed === next.allowed && old.reason === next.reason) return previous;
      const updated = new Map(previous);
      updated.set(id, next);
      return updated;
    });
  }, []);
  const canClose = (id: string): SessionCloseState => {
    const session = sessions.find(item => item.id === id);
    if (!session                                 ) return { allowed: false, reason: "이미 닫힌 탭입니다." };
    if (sessionsInWorkspace(sessions, id).length <= 1) return { allowed: false, reason: "현재 프로젝트의 마지막 대화 탭은 유지합니다." };
    if ((session.activeSubagentCount ?? 0) > 0   ) return { allowed: false, reason: ACTIVE_SUBAGENT_CLOSE_REASON };
    if (session.busy || session.approvalCount > 0) return { allowed: false, reason: "실행·승인 처리가 끝난 뒤 닫아 주세요." };
    return closeStates.get(id) ?? { allowed: false, reason: "대화 상태를 확인하고 있습니다." };
  };

  const focusActiveTab = () => requestAnimationFrame(() => {
    const tab      = document.querySelector<HTMLButtonElement>(".session-tab-item.is-active [role=tab]") ;
    const switcher = tab?.closest<HTMLDetailsElement>(".session-tabs-switcher")                          ;
    if (switcher) switcher.open = true;
    tab?.focus();
  });
  const select = (id: string) => {
    setActiveId(id);
    focusActiveTab();
  };

  const create = async () => {
    if (creating || !activeId) return;
    setCreating(true);
    setError("");
    try {
      const selection = await window.www.workspace(activeId)      ;
      const session   = await window.www.createSession(selection) ;
      const previous = sessionsRef.current;
      if (!previous.some(item => item.id === session.id)) {
        sessionsRef.current = [...previous, session];
        setSessions(sessionsRef.current);
      }
      select(session.id);
    } catch (failure) { setError(String(failure)); }
    finally { setCreating(false); }
  };

  const close = async (id: string) => {
    const permission = canClose(id);
    if (!permission.allowed) { setError(permission.reason ?? "이 탭을 닫을 수 없습니다."); return; }
    setError("");
    try {
      await window.www.closeSession(id);
      const previous = sessionsRef.current;
      const next = previous.filter(item => item.id !== id);
      sessionsRef.current = next;
      setSessions(next);
      setActiveId(active => retainedSessionId(previous, next, active));
      setCloseStates(previous => { const next = new Map(previous); next.delete(id); return next; });
      focusActiveTab();
    } catch (failure) { setError(String(failure)); }
  };

  const tabControls: SessionTabsProps = {
    tabs     : sessions       ,
    activeId : activeId ?? "" ,
    creating                  ,
    canCreate : activeId !== null           ,
    error     : error || undefined          ,
    onSelect  : select                      ,
    onCreate  : () => { void create(); }    ,
    onClose   : (id) => { void close(id); } ,
    canClose                  ,
  };

  return { sessions, activeId, initialId: defaultId.current, error, onCloseState, tabControls };
}
