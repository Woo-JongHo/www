/**
 * @moduleApi
 * @architecture arch.chat.work.panel
 * @implements RESP-HARNESS-WORK-PANEL
 */
import { readDashboardWorkPanel } from "../../dashboard/main/dashboard";
import { workPanelDetail, type WorkPanelSnapshot } from "../model/work-panel";
import { saveWorkPanelBinding, saveWorkPanelTransition } from "./work-panel-binding";

export const workPanelProject = (root: string) => ({ key: "www", name: "WWW", path: root, kind: "www" as const });

interface WorkPanelSessionOptions {
  publish(snapshot: WorkPanelSnapshot): void;
  verificationPending(threadId: string): boolean;
  canRefresh(): boolean;
  refresh(threadId: string, workId: string): Promise<unknown>;
  read?: typeof readDashboardWorkPanel;
  store?: (root: string, snapshot: WorkPanelSnapshot, canCommit: () => boolean) => Promise<void>;
}

async function storeSelection(root: string, snapshot: WorkPanelSnapshot, canCommit: () => boolean): Promise<void> {
  if (snapshot.workId) await saveWorkPanelBinding(root, snapshot.threadId, snapshot.workId, canCommit);
  else await saveWorkPanelTransition(root, snapshot.threadId, { state: "ambiguous", workId: null }, canCommit);
}

export function createWorkPanelSession(options: WorkPanelSessionOptions) {
  const read = options.read ?? readDashboardWorkPanel;
  const store = options.store ?? storeSelection;
  let snapshot: WorkPanelSnapshot | null = null;
  let revision = 0;
  // 조회 시도와 구분한다. 같은 작업의 정상 새로고침은 원문 읽기를 무효화하지 않는다.
  let bindingEpoch = 0;
  let retrying: WorkPanelSnapshot["retrying"];
  let watch: { threadId: string; workId: string; timer: ReturnType<typeof setInterval> } | null = null;

  function stopWatch(): void {
    if (watch) clearInterval(watch.timer);
    watch = null;
  }

  function startWatch(threadId: string, workId: string): void {
    if (watch?.threadId === threadId && watch.workId === workId) return;
    stopWatch();
    let pending = false;
    const timer = setInterval(() => {
      if (pending || !options.canRefresh()) return;
      pending = true;
      void options.refresh(threadId, workId).finally(() => { pending = false; });
    }, 4_000);
    timer.unref();
    watch = { threadId, workId, timer };
  }

  function publish(input: WorkPanelSnapshot): void {
    if (snapshot?.threadId !== input.threadId || snapshot.workId !== input.workId || snapshot.state !== input.state) {
      bindingEpoch++;
      retrying = undefined;
    }
    snapshot = { ...input, retrying };
    options.publish(snapshot);
  }

  function clearRetry() {
    if (!retrying || !snapshot) return;
    retrying = undefined;
    publish(snapshot);
  }

  function beginRetry(target: NonNullable<WorkPanelSnapshot["retrying"]>) {
    if (snapshot?.state !== "available" || retrying) throw new Error("재실행할 작업 연결을 확인하세요.");
    const active = { ...target };
    retrying = active;
    publish(snapshot);
    return () => { if (retrying === active) clearRetry(); };
  }

  function apply(input: WorkPanelSnapshot): void {
    const next = { ...input, verificationPending: input.state === "available" && options.verificationPending(input.threadId) };
    if (snapshot?.threadId !== next.threadId || snapshot.workId !== next.workId || snapshot.state !== next.state
      || snapshot.reason !== next.reason || snapshot.detail?.digest !== next.detail?.digest
      || Boolean(snapshot.verificationPending) !== next.verificationPending) publish(next);
    if (next.workId) startWatch(next.threadId, next.workId);
    else stopWatch();
  }

  async function load(root: string, threadId: string, ids: readonly string[]): Promise<WorkPanelSnapshot | null> {
    const capturedAt = new Date().toISOString();
    if (ids.length > 1) {
      return { threadId, state: "ambiguous", workId: null, detail: null, reason: "한 턴에는 하나의 하네스 작업만 연결할 수 있습니다.", capturedAt };
    }
    const workId = ids[0] ?? (snapshot?.threadId === threadId ? snapshot.workId : null);
    if (!workId) return null;
    try {
      const detail = await read(workPanelProject(root), workId);
      return { threadId, state: "available", workId: detail.workId, detail: workPanelDetail(detail), reason: null, capturedAt };
    } catch (error) {
      return { threadId, state: "failed", workId, detail: null, reason: `하네스 작업을 다시 읽지 못했습니다: ${String(error)}`, capturedAt };
    }
  }

  function guard(current: () => boolean, supersede: boolean): () => boolean {
    const request = supersede ? ++revision : revision;
    return () => request === revision && current();
  }

  async function select(root: string, threadId: string, ids: readonly string[], persist: boolean, scope: () => boolean) {
    const current = guard(scope, persist);
    const next = await load(root, threadId, ids);
    if (!next || !current()) return null;
    if (persist && ids.length && (!next.workId || snapshot?.workId !== next.workId)) {
      try { await store(root, next, current); }
      catch (error) {
        if (!current()) return null;
        throw error;
      }
    }
    if (!current()) return null;
    apply(next);
    return next;
  }

  return {
    get bindingEpoch() { return bindingEpoch; },
    get snapshot() { return snapshot; },
    apply, publish, load, store, guard, select, beginRetry, clearRetry,
    reset() {
      revision++;
      bindingEpoch++;
      retrying = undefined;
      snapshot = null;
      stopWatch();
    },
  };
}
