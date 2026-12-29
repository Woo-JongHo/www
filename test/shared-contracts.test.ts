/** @verifies RESP-NATIVE-PROTOCOL */
import { expect, test } from "bun:test";
import { commandFrom } from "../src/operations/main/operations";
import * as shared from "../src/shared";
import { isChatTheme, nativeModelOption } from "../src/contracts/model/chat";
import { eventsBySequence, mergeRetainedEvents, type ScopedAppEvent } from "../src/contracts/model/events";
import { compactionTimestamp } from "../src/contracts/model/session";
import type { SelectionRef } from "../src/contracts/model/workspace";
import type { OperationsCommand } from "../src/contracts/model/operations";
import type { FtaNodeMap } from "../src/contracts/model/node-map";
import type { DashboardSnapshot } from "../src/contracts/model/dashboard";

test("공용 진입점은 전용 계약과 같은 런타임 구현을 제공한다", () => {
  expect(shared.isChatTheme).toBe(isChatTheme);
  expect(shared.nativeModelOption).toBe(nativeModelOption);
  expect(shared.compactionTimestamp).toBe(compactionTimestamp);
  expect(shared.mergeRetainedEvents).toBe(mergeRetainedEvents);
  expect(isChatTheme(shared.DEFAULT_CHAT_THEME)).toBe(true);
  expect(shared.nativeModelOption({ model: "one", displayName: "표시", hidden: true })).toBeNull();
});

test("선택과 연결 세대를 보존하고 실시간 사건이 같은 번호의 보관본보다 우선한다", () => {
  const selected: SelectionRef = { sessionId: "tab", workspaceKey: "project", selectionEpoch: 3, processEpoch: "process" };
  const incoming: ScopedAppEvent = {
    ...selected, connectionGeneration: 5, seq: 2, at: "now",
    kind: "notification", method: "item/completed", params: { threadId: "chat" },
  };
  const live: shared.ScopedAppEvent[] = [incoming];
  const stale = { ...incoming, method: "item/started", historical: true };
  expect(mergeRetainedEvents(live, [stale])).toBe(live);
  const earlier = { ...stale, seq: 1 };
  expect(shared.mergeRetainedEvents(live, [earlier, stale])).toEqual([earlier, incoming]);
  expect(live).toEqual([incoming]);
  const duplicate = { ...earlier, method: "later-copy" };
  expect(mergeRetainedEvents(live, [earlier, duplicate, stale])).toEqual([earlier, incoming]);
  const reversed = [incoming, earlier, duplicate];
  const ordered = eventsBySequence(reversed);
  expect(ordered).toEqual([earlier, duplicate, incoming]);
  expect(reversed).toEqual([incoming, earlier, duplicate]);
  expect(eventsBySequence(ordered)).toBe(ordered);
});

// 세 메서드 중 하나라도 전용 계약과 달라지면 타입 검사에서 실패한다.
type Api = shared.WwwApi;
type Matches<A, B> = [A, B] extends [B, A] ? true : false;
type RequireMatch<T extends true> = T;
type DashboardContract = RequireMatch<Matches<DashboardSnapshot, Awaited<ReturnType<Api["dashboard"]>>>>;
type MapContract = RequireMatch<Matches<FtaNodeMap, Awaited<ReturnType<Api["ftaNodeMap"]>>>>;
type CommandContract = RequireMatch<Matches<OperationsCommand, Parameters<Api["operations"]>[1]>>;

test("운영 명령에서 추가 속성을 제거하고 문자열로 보낸 고정 상태를 거부한다", () => {
  const command: OperationsCommand = { action: "pin", id: "work", pinned: true };
  const parsed: shared.OperationsCommand = commandFrom({ ...command, unrelated: 1 });
  expect(parsed).toEqual(command);
  expect(() => commandFrom({ ...command, pinned: "true" })).toThrow();
});
