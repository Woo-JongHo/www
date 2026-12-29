/**
 * @architecture arch.chat.workspace
 * @implements RESP-CHAT-WORKSPACE
 */
import { useEffect, useMemo, useState } from "react";
import { eventTurnId } from "../../chat/model/chat-state";
import type { ScopedAppEvent, SelectionRef, WwwApi } from "../../shared";

type Page = Awaited<ReturnType<WwwApi["olderConversation"]>>;
type WindowState = {
  key: string;
  cursors: (string | null)[];
  page?: Page;
  pending?: boolean;
  error?: string;
};

function history(events: ScopedAppEvent[]) {
  return events.find(event => event.historical && event.method === "conversation/restored");
}

function metadata(event?: ScopedAppEvent) {
  return (event?.params ?? {}) as { nextCursor?: string | null; reload?: boolean; gaps?: unknown[] };
}

// 이전 한 페이지와 현재 대화만 함께 그린다. 두 구간이 겹치면 현재 턴 전체를 우선한다.
export function historyWindow(older: ScopedAppEvent[], latest: ScopedAppEvent[]) {
  const current = new Set(latest.map(eventTurnId).filter(Boolean));
  // 보관 구간 맨 앞의 완료 조각만 남은 경우에는 저장된 온전한 턴을 우선한다.
  const first = latest.map(eventTurnId).find(id => id !== null);
  const clipped = first && metadata(history(latest)).reload
    && !latest.some(event => event.method === "turn/started" && eventTurnId(event) === first)
    && latest.some(event => event.method === "turn/completed" && eventTurnId(event) === first)
    && older.some(event => event.method === "turn/started" && eventTurnId(event) === first);
  const remaining = clipped ? latest.filter(event => eventTurnId(event) !== first) : latest;
  if (clipped) current.delete(first);
  let overlapping = false;
  const marker = history(latest);
  const gaps = [...(metadata(history(older)).gaps ?? []), ...(metadata(marker).gaps ?? [])];
  const prior = older.filter(event => {
    if (event.method === "conversation/restored") return false;
    if (event.method === "turn/started") overlapping = current.has(eventTurnId(event));
    return !overlapping;
  });
  return [...prior, ...remaining.map(event => event === marker
    ? { ...event, params: { ...metadata(marker), viewingOlder: true, complete: false, gaps } } : event)];
}

export function useHistoryPage(api: WwwApi, selection: SelectionRef | null | undefined, thread: string | null, latest: ScopedAppEvent[]) {
  const marker = history(latest);
  const { nextCursor, reload } = metadata(marker);
  const key = JSON.stringify([selection?.processEpoch, selection?.selectionEpoch, selection?.sessionId,
    thread, marker?.connectionGeneration, marker?.seq, nextCursor, reload]);
  const [stored, setWindow] = useState<WindowState>({ key, cursors: [] });
  const state: WindowState = stored.key === key ? stored : { key, cursors: [] };
  useEffect(() => { setWindow(previous => previous.key === key ? previous : { key, cursors: [] }); }, [key]);

  const events = useMemo(() => state.page ? historyWindow(state.page.events, latest) : latest, [latest, state.page]);
  const cursor = state.page ? state.page.nextCursor : reload ? null : nextCursor;
  const depth = state.cursors.length;
  const load = async (cursors: (string | null)[]) => {
    if (!selection || !thread || state.pending) return;
    if (!cursors.length) return setWindow({ key, cursors });
    setWindow({ ...state, pending: true, error: undefined });
    try {
      const page = await api.olderConversation(selection, thread, cursors[cursors.length - 1]!);
      if (page.nextCursor !== null && cursors.includes(page.nextCursor)) throw Error("이전 이력의 페이지가 반복됩니다.");
      setWindow(current => current.key === key ? { key, cursors, page } : current);
    } catch (error) {
      setWindow(current => current.key === key ? { ...state, error: error instanceof Error ? error.message : "이전 이력 조회 실패" } : current);
    }
  };
  const more = cursor != null || (reload && !state.page);
  const historyControls = thread && (depth || more) ? <span className="history-pages">
    {more && <button type="button" data-testid="history-older" disabled={state.pending}
      onClick={() => void load([...state.cursors, cursor ?? null])}>이전 이력</button>}
    {depth > 0 && <button type="button" disabled={state.pending} onClick={() => void load(state.cursors.slice(0, -1))}>다음 이력</button>}
    {depth > 1 && <button type="button" disabled={state.pending} onClick={() => void load([])}>최신</button>}
    {state.pending && <span role="status">조회 중</span>}
    {state.error && <span role="alert">{state.error}</span>}
  </span> : null;
  return { events, historyControls, viewedPage: state.page };
}
