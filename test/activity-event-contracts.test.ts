/**
 * @verifies RESP-CHAT-ACTIVITY-PROJECTION
 * @verifies RESP-CHAT-ACTIVITY-CATALOG
 */
import { expect, test } from "bun:test";
import { projectNativeActivity } from "../src/activity/model/native-activity";
import { createStageTracker } from "../src/activity/model/overview/stages";
import { normalizeNativeResources } from "../src/activity/model/resources/ledger";
import { nativeItemOutcome } from "../src/activity/model/resources/native-event";
import { createTurnUsage } from "../src/activity/model/resources/quota";
import { newer, skillCatalog } from "../src/activity/model/sidebar/catalog";
import { beginActivityLifecycle, createActivityLifecycle } from "../src/activity/model/sidebar/lifecycle";
import { ActivitySnapshotBoundary } from "../src/activity/model/sidebar/snapshot";
import type { AppEvent } from "../src/contracts/model/events";

function event(seq: number, method: string, params: unknown): AppEvent {
  return { seq, method, params, kind: "notification", at: "2026-12-29T00:00:00Z" };
}

test("스냅샷 재시도에 실패해도 대기 중 수신한 최신 카탈로그가 오래된 세대를 이긴다", () => {
  const boundary = new ActivitySnapshotBoundary();
  const before   = boundary.begin();
  const skill    = { path: "C:/tools/SKILL.md", name: "report", enabled: true, scope: "user" };
  const first    = event(3, "activity/skillsListed", {
    requestGeneration: 8, complete: true, skills: [skill, { ...skill, path: "C:\\tools\\SKILL.md" }],
  });
  const late = event(7, "activity/skillsListed", { requestGeneration: 7, complete: true, skills: [] });
  expect(boundary.queue(first)).toBe(true);
  const retry = boundary.begin();
  expect(boundary.complete(before, [late])).toBeNull();
  const batch = boundary.fail(retry, [late, { ...first, params: null }]);
  expect(batch).toEqual({ snapshot: [], live: [first, late] });
  const fresh = skillCatalog(first);
  const stale = skillCatalog(late);
  expect(fresh).toMatchObject({ generation: 8, complete: false, items: [skill] });
  if (!stale) throw Error("이전 세대의 목록이 사라졌습니다.");
  expect(newer(fresh, stale)).toBe(false);
});

test("다른 연결에서 같은 훅 ID를 재사용해도 이전 화면의 중복 판정은 유지된다", () => {
  const first = beginActivityLifecycle(createActivityLifecycle());
  expect(first.hookLifecycle("h", { startedAt: 4 }, "t1", true, false, 1)).toBe(true);
  const next = beginActivityLifecycle(first.state);
  expect(next.hookLifecycle("h", { startedAt: 3 }, "t2", true, false, 2)).toBe(false);
  next.resetDedupe();
  expect(next.hookLifecycle("h", { startedAt: 3 }, "t2", true, false, 2)).toBe(true);
  const replay = beginActivityLifecycle(first.state);
  expect(replay.hookLifecycle("h", { startedAt: 4 }, "t1", true, false, 3)).toBe(false);
});

test("종료 코드가 실패이면 읽기 식별자 생성 오류와 무관하게 명령 실패는 기록한다", () => {
  const item = {
    id: "cmd", type: "commandExecution", status: "completed", exitCode: 5,
    commandActions: [{ type: "read", path: "/private/skills/custom/SKILL.md" }],
  };
  const input = event(1, "item/completed", { threadId: "thread", turnId: "turn", item });
  const result = normalizeNativeResources(input, "/repo", { documentIdentity() { throw Error("읽기 실패"); } });
  expect(nativeItemOutcome(item, false)).toBe("running");
  expect(nativeItemOutcome(item, true)).toBe("failed");
  expect(result.gaps).toEqual(["native-missing"]);
  expect(result.observations.map(row => [row.action, row.status])).toEqual([["invoke", "failed"]]);
  expect(JSON.stringify(result)).not.toContain("/private/");
});

test("늦은 누적량 증가로 같은 스레드의 다음 턴만 무효화한다", () => {
  type Turn = Parameters<typeof createTurnUsage>[0][number];
  const turns: Turn[] = [];
  const usage = createTurnUsage(turns, false);
  const tokens = (n: number) => ({ inputTokens: n, totalTokens: n, outputTokens: 0, cachedInputTokens: 0, reasoningOutputTokens: 0 });
  function append(threadId: string, n: number) {
    const turn: Turn = { threadId, endedAt: "done", usage: null, usageBasis: "unavailable", usageSeries: [], lastRequestUsage: null };
    usage.startThread(threadId);
    usage.begin(turn);
    turns.push(turn);
    usage.observe(turn, { total: tokens(n), last: tokens(1) });
    return turn;
  }
  const first = append("a", 10);
  const other = append("b", 5);
  const next  = append("a", 18);
  expect(next.usageSeries).toEqual([8]);
  usage.observe(first, { total: tokens(11), last: tokens(1) });
  expect(next).toMatchObject({ usage: null, usageBasis: "unavailable", usageSeries: [] });
  expect(other.usageSeries).toEqual([5]);
  expect(append("b", 12).usageSeries).toEqual([7]);
});

test("같은 작업을 재시도한 뒤 이전 영수증과 연결 종료 뒤의 늦은 영수증을 버린다", () => {
  const start = event(1, "turn/started", { threadId: "thread", turn: { id: "turn" } });
  const stage = createStageTracker(projectNativeActivity([start], "thread").turns[0], false);
  const work  = { workId: "work-11111111-1111-4111-8111-111111111111", phase: "build" };
  stage.configure({ developmentStage: "available" });
  for (const attemptId of ["first", "retry"]) {
    const input = { ...work, attemptId, status: "running", source: "role_declaration" };
    stage.observe(event(2, "www/developmentStage", input), input);
  }
  const receipt = { ...work, attemptId: "first", completedAt: start.at, outcome: "passed", source: "workflow_receipt" };
  stage.observe(event(3, "www/harnessObserved", receipt), receipt);
  const build = () => stage.snapshot().skills.find(skill => skill.id === "www-build");
  expect(build()?.declaration?.attemptId).toBe("retry");
  expect(build()?.basis).toContain("하네스 실행 미연결");
  stage.close();
  const late = { ...receipt, attemptId: "retry" };
  stage.observe(event(4, "www/harnessObserved", late), late);
  expect(build()?.basis).toContain("하네스 실행 미연결");
  expect(stage.snapshot().stageConnection).toContain("연결 종료");
});
