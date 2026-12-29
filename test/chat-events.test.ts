/** @verifies RESP-CHAT-WORKSPACE */
import      { expect, test                     } from "bun:test"                                 ;
import      { createElement                    } from "react"                                    ;
import      { renderToStaticMarkup             } from "react-dom/server"                         ;
import      { subscribeSessionEvents           } from "../src/chat/events/session-events"        ;
import      { useSelection                     } from "../src/workspace/selection/use-selection" ;
import type { ResourceSnapshot, ScopedAppEvent } from "../src/shared"                            ;

const workspace = {
  name: "WWW", path: "/www", branch: null, changes: 0,
  workspaceKey: "www", selectionEpoch: 1, processEpoch: "process",
};

function event(seq: number, method = "turn/started", params: unknown = { threadId: "a" }): ScopedAppEvent {
  return { ...workspace, seq, method, params, kind: "notification", at: "2026-12-22", connectionGeneration: 2 };
}

function resource(revision: number): ResourceSnapshot {
  return {
    scope: { workspaceKey: "www", threadId: "a" },
    processEpoch: "process", selectionEpoch: 1, revision, durableRevision: 0,
    observations: [], storage: "saved",
    coverage: { startedAt: null, completeness: "partial", gaps: [] },
  };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: Error) => void;
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}

// React가 만든 탭별 ref와 실제 수락 규칙을 사용한다. 화면 렌더링은 Electron에서 검사한다.
function createSelection() {
  let selection!: ReturnType<typeof useSelection>;
  function Tab() {
    selection = useSelection();
    return null;
  }
  renderToStaticMarkup(createElement(Tab));
  return selection;
}

function start() {
  const history   = deferred<ScopedAppEvent[]>()        ;
  const initial   = deferred<ResourceSnapshot | null>() ;
  const selection = createSelection()                   ;
  selection.liveConnection.current = 2;
  const { switchingRef } = selection.transition;
  const calls: string[] = []                                            ;
  const receipts        = { current: new Map<string, number | null>() } ;
  let emit!: (value: ScopedAppEvent) => void;
  let publish!: (value: ResourceSnapshot) => void;
  const stop = subscribeSessionEvents({
    api       : {
      onEvent(listener) {
        calls.push("events+");
        emit = listener;
        return () => calls.push("events-");
      },
      onActivityResources(listener) {
        calls.push("resources+");
        publish = listener;
        return () => calls.push("resources-");
      },
      async workspace() {
        calls.push("workspace");
        return workspace;
      },
      events           : () => history.promise,
      activityResources: () => initial.promise,
    },
    selection : {
      ...selection,
      acceptResources(snapshot) {
        calls.push("resource:" + snapshot.revision);
        return selection.acceptResources(snapshot);
      },
      beginResourceLoad(selected) {
        const restore = selection.beginResourceLoad(selected);
        return snapshot => {
          const accepted = restore(snapshot);
          if (accepted) calls.push("restored");
          return accepted;
        };
      },
    },
    latestSession  : { current: { workspace, threadId: "a" } } ,
    sendState      : { sending: false }                        ,
    timingReceipts : receipts                                  ,
    consumeEvents(snapshot, live) {
      calls.push("batch:" + snapshot.map(item => item.seq) + "/" + live.map(item => item.seq));
    },
    refreshConversations() { calls.push("refresh"); },
    setAutoReportHint(hint) { calls.push("hint:" + hint); },
    setError(message) { calls.push("error:" + message); },
  });
  return { history, initial, calls, emit, publish, stop, receipts, switchingRef };
}

test("구독을 먼저 열고 초기 이력과 대기열을 한 번 합치며 늦은 리소스 응답을 거른다", async () => {
  const tab = start();
  expect(tab.calls).toEqual(["events+", "resources+", "workspace"]);
  tab.publish(resource(1));
  await Promise.resolve();
  tab.emit(event(2));
  tab.publish(resource(2));
  expect(tab.calls.slice(3)).toEqual(["resource:2"]);
  tab.history.resolve([event(1), event(3, "turn/started", { threadId: "b" })]);
  await tab.history.promise;
  expect(tab.calls.slice(4)).toEqual(["batch:1/2", "resource:1"]);
  tab.publish(resource(4));
  tab.initial.resolve(resource(3));
  await tab.initial.promise;
  expect(tab.calls.slice(6)).toEqual(["resource:4"]);
  tab.stop();
});

test("이전 연결과 다른 대화는 거르고 보고서 상태 누락과 미지원 값을 구분한다", async () => {
  const tab = start();
  await Promise.resolve();
  tab.history.resolve([]);
  await tab.history.promise;
  tab.emit({ ...event(1), connectionGeneration: 1 });
  tab.emit(event(2, "turn/completed", { threadId: "other" }));
  tab.emit(event(3, "reports/autoState", { status: "saved" }));
  tab.emit(event(4, "reports/autoState", {}));
  tab.emit(event(5, "reports/autoState", { status: "unknown" }));
  tab.emit(event(6, "turn/completed"));
  tab.switchingRef.current = true;
  tab.emit(event(7));
  expect(tab.calls.slice(4)).toEqual(["batch:/3", "hint:새 보고서", "batch:/4", "batch:/5", "hint:", "batch:/6", "refresh"]);
  tab.stop();
});

test("탭 해제 후에는 늦은 이력과 구독 콜백을 무시하고 수신 시각을 비운다", async () => {
  const tab = start();
  await Promise.resolve();
  tab.receipts.current.set("trace:1", 1);
  tab.stop();
  tab.history.resolve([event(1)]);
  await tab.history.promise;
  tab.emit(event(2));
  tab.publish(resource(3));
  expect(tab.calls.slice(3)).toEqual(["events-", "resources-"]);
  expect(tab.receipts.current.size).toBe(0);
});

test("이력 요청 실패 시 대기 이벤트를 먼저 전달하고 실시간 처리를 재개한다", async () => {
  const tab = start();
  await Promise.resolve();
  tab.emit(event(1));
  tab.history.reject(new Error("offline"));
  await tab.history.promise.catch(() => undefined);
  // 이력 실패로 선택된 대화가 없으므로 특정 대화의 이벤트는 아직 받을 수 없다.
  tab.emit(event(2));
  tab.emit(event(3, "reports/autoState", { status: "judging" }));
  expect(tab.calls.slice(3)).toEqual(["batch:/1", "error:Error: offline", "batch:/3", "hint:판단 중"]);
  tab.stop();
});

test("조회 중 실시간 갱신이 오면 같은 버전의 응답을 거르고 저장 완료는 반영한다", () => {
  const tab = createSelection();
  tab.selectWorkspace(workspace);
  tab.selectThread("a");
  const restore = tab.beginResourceLoad(workspace);
  tab.acceptResources(resource(4));
  expect(restore(resource(4))).toBe(false);

  expect(restore({ ...resource(4), durableRevision: 4 })).toBe(true);

  // 저장 버전만 커도 더 오래된 관측 내역은 덮어쓸 수 없다.
  expect(restore({ ...resource(3), durableRevision: 5 })).toBe(false);
});

test("조회 결과는 요청한 선택과 응답의 대화가 모두 현재 탭에 맞을 때만 적용한다", () => {
  const tab = createSelection();
  tab.selectWorkspace(workspace);
  tab.selectThread("a");
  const restore = tab.beginResourceLoad(workspace);
  expect(restore(null)).toBe(false);
  expect(restore(resource(1))).toBe(true);
  tab.selectThread("b");
  expect(restore(resource(2))).toBe(false);
  tab.selectThread("a");
  tab.selectWorkspace({ ...workspace, selectionEpoch: 2 });
  expect(restore({ ...resource(3), selectionEpoch: 2 })).toBe(false);
});

test("구독을 해제한 뒤 도착한 초기 리소스는 복원하지 않는다", async () => {
  const tab = start();
  await Promise.resolve();
  tab.history.resolve([]);
  await tab.history.promise;
  tab.stop();
  tab.initial.resolve(resource(1));
  await tab.initial.promise;
  expect(tab.calls).not.toContain("restored");
});

test("프로젝트 전환 때 이전 리소스 커서를 비우고 탭별 대기열과 연결 세대를 격리한다", () => {
  const tab   = createSelection();
  const other = createSelection();
  tab.selectWorkspace(workspace);
  tab.selectThread("a");
  tab.liveConnection.current = 3;
  tab.transition.queuedEvents.current.push(event(1));
  tab.transition.resourceQueue.current.push(resource(1));
  expect(tab.acceptResources(resource(10))).toBe(true);
  const restore = tab.beginResourceLoad(workspace);
  const next = { ...workspace, selectionEpoch: 2 };
  tab.transition.applySelection({ workspace: next, threadId: "a", resources: resource(3), events: [] }, true);
  expect(tab.requireSelection()).toBe(next);
  expect(tab.transition.threadRef.current).toBeNull();
  expect(tab.liveConnection.current).toBe(0);
  expect(restore(resource(11))).toBe(false);
  expect(other.transition.queuedEvents.current).toEqual([]);
  expect(other.transition.resourceQueue.current).toEqual([]);
  expect(other.transition.selectionRef.current).toBeNull();
  tab.selectThread("a");
  expect(tab.acceptResources({ ...resource(1), selectionEpoch: 2 })).toBe(true);
});
