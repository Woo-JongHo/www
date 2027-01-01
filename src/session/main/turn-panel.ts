/**
 * 턴에 전달할 작업 문맥과 추가 지시의 준비·저장·복구를 한 선택 세대에 묶는다.
 * @moduleApi
 * @architecture arch.native.lifecycle
 * @implements RESP-NATIVE-LIFECYCLE
 */
import { createWorkPanelSession } from "../../work-panel/main/work-panel-session";
import { nativeWorkPanelContext, type WorkPanelSnapshot } from "../../work-panel/model/work-panel";
import { registerVerificationRead } from "../../work-panel/main/verification";
import { readWorkPanelBinding, restoreWorkPanelBinding, saveWorkPanelTransition, type WorkPanelBinding } from "../../work-panel/main/work-panel-binding";
import { requestedWwwPlanWorkIds } from "../../activity/model/www-activity";

interface PanelOptions {
  publish(snapshot: WorkPanelSnapshot): void;
  enabled(): boolean;
  busy(): boolean;
  switching(): boolean;
  thread(): string | null;
  workspace(): string;
  selectionGuard(): () => boolean;
}

export function createTurnPanel(options: PanelOptions) {
  const workPanel = createWorkPanelSession({
    publish: options.publish,
    verificationPending: thread => thread === options.thread() && options.busy(),
    canRefresh: () => !options.switching() && !options.busy(),
    refresh: (threadId, workId) => select(threadId, [workId], false),
  });

  function register(handle: Parameters<typeof registerVerificationRead>[0], assertSelection: (expected: unknown) => void) {
    registerVerificationRead(handle, assertSelection, () => ({
      root: options.workspace(), threadId: options.thread(), binding: workPanel.snapshot, bindingEpoch: workPanel.bindingEpoch,
    }));
  }

  async function select(threadId: string, ids: readonly string[], persist: boolean) {
    if (!options.enabled() || (!persist && options.busy())) return null;
    const current = options.selectionGuard();
    const root = options.workspace();
    return workPanel.select(root, threadId, ids, persist, () =>
      current() && options.workspace() === root && options.thread() === threadId);
  }

  function unconfirmed(threadId: string, reason: string): void {
    workPanel.apply({ threadId, state: "failed", workId: null, detail: null, reason, capturedAt: new Date().toISOString() });
  }

  async function restore(root: string, threadId: string, current: () => boolean) {
    try {
      const binding = await readWorkPanelBinding(root, threadId);
      if (!binding || !current()) return;
      if (binding.state === "pending") {
        unconfirmed(threadId, "이전 추가 지시의 작업 연결이 확정되지 않았습니다. /plan으로 작업을 선택하세요.");
      } else if (binding.state === "bound") {
        await select(threadId, [binding.workId], false);
      } else {
        workPanel.apply({
          threadId, state: "ambiguous", workId: null, detail: null,
          reason: "한 턴에는 하나의 하네스 작업만 연결할 수 있습니다.", capturedAt: new Date().toISOString(),
        });
      }
    } catch (error) {
      if (current()) workPanel.publish({
        threadId, state: "failed", workId: null, detail: null,
        reason: `하네스 작업 연결을 복원하지 못했습니다: ${String(error)}`, capturedAt: new Date().toISOString(),
      });
    }
  }

  function startContext(thread: string, snapshot: WorkPanelSnapshot | null) {
    return nativeWorkPanelContext(snapshot) ?? (workPanel.snapshot?.threadId === thread ? null : undefined);
  }

  async function link(threadId: string, workId: string, assertCurrent: () => void, confirm: (message: string) => Promise<void>) {
    const root = options.workspace();
    const epoch = workPanel.bindingEpoch;
    const unchanged = workPanel.guard(options.selectionGuard(), false);
    function current() {
      assertCurrent();
      const snapshot = workPanel.snapshot;
      if (!unchanged() || epoch !== workPanel.bindingEpoch || (snapshot && (snapshot.threadId !== threadId || snapshot.state !== "ambiguous"))) {
        throw new Error("작업 연결이 이미 있거나 선택 상태가 변경됐습니다.");
      }
      return true;
    }
    async function load() {
      current();
      const next = await workPanel.load(root, threadId, [workId]);
      if (next?.state !== "available" || !next.detail || next.workId !== workId) throw new Error(next?.reason ?? "작업을 확인할 수 없습니다.");
      const binding = await readWorkPanelBinding(root, threadId);
      if (binding && binding.state !== "ambiguous") throw new Error("이미 연결됐거나 접수 확인을 기다리는 대화입니다.");
      current();
      return next;
    }
    const initial = await load();
    await confirm(`현재 대화에 작업을 연결할까요? 이후 대화에 이 작업의 상태가 포함됩니다.\n대화 ${threadId}\n작업 ${workId}\n${initial.detail?.title}`);
    const next = await load();
    if (initial.detail?.digest !== next.detail?.digest) throw new Error("확인 중 작업이 변경됐습니다. 새로고침 후 다시 연결하세요.");
    await workPanel.store(root, next, current);
    current();
    workPanel.apply(next);
  }

  function steer(thread: string, text: string, selected: () => boolean, connected: () => boolean, active: () => boolean) {
    const ids = requestedWwwPlanWorkIds(text);
    const root = options.workspace();
    const panelSelected = workPanel.guard(() => selected() && options.workspace() === root && options.thread() === thread, true);
    const current = () => panelSelected() && connected();
    const sending = () => current() && active();
    let snapshot: WorkPanelSnapshot | null = null;
    let prepared: { previous: WorkPanelBinding | null } | null = null;

    async function prepare() {
      snapshot = await workPanel.load(root, thread, ids);
      const context = nativeWorkPanelContext(snapshot) ?? (snapshot || workPanel.snapshot?.threadId === thread ? null : undefined);
      if (snapshot && ids.length) {
        const previous = await readWorkPanelBinding(root, thread);
        if (previous?.state !== "bound" || previous.workId !== snapshot.workId) {
          if (!sending()) throw new Error("작업 연결을 준비하는 동안 실행 상태가 변경됐습니다.");
          await saveWorkPanelTransition(root, thread, { state: "pending", workId: snapshot.workId }, sending);
          prepared = { previous };
        }
      }
      return context;
    }

    function accept() {
      if (!snapshot || !current()) return;
      if (!prepared) return workPanel.apply(snapshot);
      return storeAccepted(snapshot);
    }

    async function storeAccepted(snapshot: WorkPanelSnapshot) {
      // 접수 이후 저장 실패 시 pending을 남겨 이전 연결의 자동 복원을 막는다.
      prepared = null;
      try { await workPanel.store(root, snapshot, current); }
      catch (error) {
        if (current()) unconfirmed(thread, `추가 지시는 접수됐으나 작업 연결을 저장하지 못했습니다. /plan으로 다시 선택하세요. ${String(error)}`);
        return;
      }
      if (current()) workPanel.apply(snapshot);
    }

    async function reject(uncertain: boolean) {
      if (!prepared) return;
      if (uncertain) {
        if (panelSelected()) unconfirmed(thread, "추가 지시의 작업 전환 접수를 확인하지 못했습니다. /plan으로 작업을 다시 선택하세요.");
        return;
      }
      try { await restoreWorkPanelBinding(root, thread, prepared.previous, panelSelected); }
      catch (error) {
        if (panelSelected()) unconfirmed(thread, `기존 작업 연결을 복원하지 못했습니다. /plan으로 다시 선택하세요. ${String(error)}`);
      }
    }
    return { ids, prepare, sending, accept, reject, enabled: options.enabled, get pending() { return prepared !== null; } };
  }

  return { workPanel, register, restore, select, link, startContext, steer, requestedIds: requestedWwwPlanWorkIds };
}
