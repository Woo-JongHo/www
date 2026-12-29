/**
 * @verifies RESP-CHAT-ACTIVITY-CATALOG
 * @verifies RESP-CHAT-ACTIVITY-PROJECTION
 */
import { expect, test } from "bun:test";
import { createActivitySidebarState, parseSkillsListResponse, projectActivitySidebarState, updateActivitySidebarState } from "../src/activity/model/activity-sidebar";
import { projectNativeActivity } from "../src/activity/model/native-activity";
import { normalizeNativeResources } from "../src/activity/model/resources/ledger";
import type { AppEvent } from "../src/shared";

function event(seq: number, method: string, params: unknown): AppEvent {
  return { seq, method, params, kind: "notification", at: new Date(seq * 1000).toISOString() };
}

test("다른 대화의 누적치 역행은 현재 대화의 요청 병합과 토큰 기준을 오염시키지 않는다", () => {
  function usage(seq: number, threadId: string, totalTokens: number) {
    const value = { inputTokens: totalTokens, outputTokens: 0, cachedInputTokens: 0, reasoningOutputTokens: 0, totalTokens };
    return event(seq, "thread/tokenUsage/updated", { threadId, turnId: "same", tokenUsage: { total: value, last: value } });
  }
  const events = [
    event(1, "thread/configured", { threadId: "a", isNew: true }),
    event(2, "thread/configured", { threadId: "b", isNew: true }),
    event(3, "turn/userPrompt", { threadId: "a", clientRequestId: "req", text: "질문" }),
    usage(4, "b", 120),
    usage(5, "a", 10),
    usage(6, "b", 60),
    event(7, "turn/startAccepted", { threadId: "a", clientRequestId: "req", turnId: "same" }),
    usage(8, "a", 15),
  ];
  const active = projectNativeActivity(events, "a");
  expect(active.turns).toHaveLength(1);
  expect(active.turns[0]).toMatchObject({ prompt: "질문", usageSeries: [10, 15], usageBasis: "total_delta" });
  expect(active.usage?.totalTokens).toBe(15);
  expect(projectNativeActivity(events, "b").turns[0]?.usage).toBeNull();
});

test("원장과 상세 화면은 같은 명령 실패를 관측하고 원장에는 미등록 문서 원문이 남지 않는다", () => {
  const path = "/private/example/SKILL.md";
  const item = { id: "cmd", type: "commandExecution", status: "completed", command: "cat", exitCode: 2, commandActions: [{ type: "read", path }] };
  const end = event(1, "item/completed", { threadId: "t", turnId: "one", item });
  const result = normalizeNativeResources(end, "/workspace", { documentIdentity: () => { throw new Error(path); } });
  expect(result.gaps).toEqual(["native-missing"]);
  expect(JSON.stringify(result)).not.toContain(path);
  expect(result.observations.map(row => row.status)).toEqual(["failed"]);
  expect(projectNativeActivity([end], "t").turns[0]?.entries.map(row => row.status)).toEqual(["failed", "failed"]);
});

test("목록 경로와 읽기 경로를 대조하며 재연결 때만 같은 읽기의 반응을 다시 허용한다", () => {
  const skill = { name: "s", path: "C:\\skills\\s\\SKILL.md", description: "", enabled: true, scope: "repo" };
  const catalog = parseSkillsListResponse({ data: [{ cwd: "C:/skills", skills: [skill], errors: [] }] }, "C:/skills");
  const read = { id: "one", type: "commandExecution", cwd: "C:/skills", commandActions: [{ type: "read", path: "s/SKILL.md" }] };
  const scope = { threadId: "t", turnId: "turn", item: read };
  const state = updateActivitySidebarState(createActivitySidebarState(), [
    event(1, "transport/connected", { connectionGeneration: 1 }),
    event(2, "activity/skillsListed", catalog),
    event(3, "item/started", scope),
  ], { emitPulses: true });
  const next = updateActivitySidebarState(state, [
    event(4, "item/started", scope),
    event(5, "transport/connected", { connectionGeneration: 2 }),
    event(6, "item/started", scope),
  ], { emitPulses: true });
  const view = projectActivitySidebarState(next, "t");
  expect(view.skills).toHaveLength(1);
  expect(view.skills[0]).toMatchObject({ catalogued: true, lastActivitySeq: 6 });
  expect(view.pulses.map(pulse => pulse.seq)).toEqual([3, 6]);
  expect(projectActivitySidebarState(state, "t").skills[0]?.lastActivitySeq).toBe(3);
});
