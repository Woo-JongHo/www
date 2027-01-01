/**
 * @verifies RESP-CHAT-WORKSPACE
 * @verifies RESP-NATIVE-PROJECTS
 */
import { expect, test } from "bun:test";
import { mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { captureSource, verify } from "../scripts/workflow/evidence.ts";
import type { WorkVerificationRun } from "../src/contracts/model/dashboard";
import type { AppEvent } from "../src/contracts/model/events";
import { project } from "../src/chat/model/projection";
import { dashboardApplicability } from "../src/dashboard/main/dashboard-evidence";
import { acceptedFixRequests, fixRequestMarker, projectWork, summarizeWork, withFixRequests } from "../src/dashboard/renderer/work-model";
import { workDetailExample, workExample } from "./fixtures/work-example";
import fixture from "./fixtures/www-work.json";

test("W-24의 현재 담당, 실패 두 건 및 결정별 근거를 함께 찾는다", () => {
  const work = workExample();
  expect(work.goal).toBe(fixture.goal);
  expect(summarizeWork(work)).toMatchObject({
    total: 5, passed: 2, failed: 2, not_run: 1, blocked: 0,
    action: { kind: "failure", title: "Claude 수정 대기", owner: "Claude", targetId: "T-041" },
  });
  const failures = work.cases.filter(item => item.result === "failed");
  expect(failures.map(item => item.id)).toEqual(["T-041", "T-042"]);
  expect(failures[0]).toMatchObject({ expected: "A-B-C", actual: "A-C-B", decisionId: "D-06" });
  expect(work.decisions.find(item => item.id === failures[0].decisionId)?.source).toBe("demo/chat/D-06");
  expect(work.cases.filter(item => item.decisionIds.includes("D-07")).map(item => [item.id, item.result]))
    .toEqual([["T-043", "passed"], ["T-045", "not_run"]]);
  expect(work.decisions[0].id).toBe("D-05");
});

test("중복·재실행은 분모나 이전 실패를 바꾸지 않으며 연결과 사용자 승인이 우선한다", () => {
  const work = workExample();
  const summary = summarizeWork(work);
  work.cases.push({ ...work.cases[0], running: true });
  work.events.push(...work.events);
  expect(summarizeWork(work)).toEqual(summary);
  work.approval = "권한 요청";
  expect(summarizeWork(work).action.kind).toBe("approval");
  work.stale = true;
  expect(summarizeWork(work).action.kind).toBe("sync");
  work.stale = false;
  work.approval = undefined;
  expect(summarizeWork(work).action.kind).toBe("failure");
});

test("일반 제안은 실패를 가리지 않고 차단 결정만 해당 버전의 검토를 우선한다", () => {
  const work = workExample();
  const proposal = work.decisions.find(item => item.id === "D-05")!;
  const initial = summarizeWork(work);
  expect(initial.action.kind).toBe("failure");
  work.blockedReason = "D-050, D-05-old, prior_D-05, D-06";
  expect(summarizeWork(work).action.kind).toBe("failure");
  work.blockedReason = "승인 대기 [D-05]";
  expect(summarizeWork(work)).toMatchObject({
    action: { kind: "approval", targetId: "D-05", version: 1 }, unresolved: initial.unresolved,
  });
  expect(summarizeWork({ ...work, agents: [], cases: work.cases.filter(item => item.result === "passed") }).unresolved).toBe(1);
  work.blockedReason = null;
  proposal.blocking = true;
  expect(summarizeWork(work).action.targetId).toBe("D-05");
  work.stale = true;
  expect(summarizeWork(work).action.kind).toBe("sync");
  work.stale = false;
  work.blockedReason = "D-05";
  for (const status of ["adopted", "rejected"] as const) {
    proposal.status = status;
    expect(summarizeWork(work).action.kind).toBe("failure");
  }
});

test("동급 실패는 차단 후속 수, 이른 시각, 식별자 순으로 우선한다", () => {
  const work = workExample();
  work.cases[1].planIds = ["Claude"];
  expect(summarizeWork(work).action.targetId).toBe("T-042");
  work.cases[0].planIds = ["Codex"];
  expect(summarizeWork(work).action.targetId).toBe("T-041");
  work.events[3].at = work.events[4].at;
  work.cases.reverse();
  expect(summarizeWork(work).action.targetId).toBe("T-041");
});

test("제안·채택을 서로 다른 시각과 행위자로 보존하고 대기 초안을 채택 근거로 연결하지 않는다", () => {
  const input = workDetailExample();
  const previous = input.decisions!.find(item => item.id === "D-06")!;
  input.decisions!.push({ ...previous, version: 2, status: "proposed", criterionIds: ["T-045"] });
  input.decisionEvents = [
    { id: "D-06", version: 1, action: "propose", actor: "제안자", at: fixture.events[1].at },
    { id: "D-06", version: 1, action: "adopt", actor: "결정권자", at: fixture.events[2].at },
  ];
  input.decisionEvents.push(input.decisionEvents[1]);
  const work = projectWork(input);
  expect(work.events.map(event => [event.seq, event.type, event.role, event.version]))
    .toEqual([[1, "proposed", "제안자", 1], [2, "adopted", "결정권자", 1]]);
  expect(work.cases.find(item => item.id === "T-045")?.decisionIds).toEqual(["D-07"]);
  expect(work.cases.find(item => item.id === "T-041")?.decisionIds).toEqual(["D-06"]);
});

test("계획의 의존선은 인계로 집계하지 않고 같은 실행의 실패를 한 사건으로 센다", () => {
  const input = workDetailExample();
  input.plan = [
    { taskId: "작성", goal: "작성", criterionIds: ["T-041", "T-042"], dependencies: [], verification: "회귀 검사" },
    { taskId: "검토", goal: "검토", criterionIds: ["T-045"], dependencies: ["작성"], verification: "동료 검토" },
  ];
  const work = projectWork(input);
  expect(work.dependencies).toEqual([["작성", "검토"]]);
  expect(work.events.some(event => event.type === "handoff")).toBe(false);
  work.cases[0].failureRunId = work.cases[1].failureRunId = "run";
  work.events.push({ id: "run", runId: "run", type: "failed", subject: "회귀 검사", at: fixture.events[1].at, seq: 2 });
  // 공동 실행 실패 1건, 미실행 1건, 검토 대기 1건.
  expect(summarizeWork(work)).toMatchObject({ failed: 2, unresolved: 3 });
});

test("미평가·이전 버전의 통과는 세지 않고, 명세 없음과 완료 검토를 구분한다", () => {
  const input = workDetailExample();
  input.criteria = input.criteria.slice(2, 4);
  expect(summarizeWork(projectWork(input)).action.kind).toBe("review");
  input.criteria[0].applicability = { status: "stale", reasons: ["결정 개정"] };
  input.criteria[1].applicability = undefined;
  const stale = projectWork(input);
  expect(summarizeWork(stale)).toMatchObject({ passed: 0, not_run: 0, unknown: 2, action: { kind: "missing" } });
  expect(stale.cases[0].review).toBe(true);
  input.criteria = [];
  expect(summarizeWork(projectWork(input))).toMatchObject({ total: 0, action: { title: "명세 없음" } });
});

function workWithFailedRun() {
  const input = workDetailExample();
  const failed: WorkVerificationRun = {
    id: "current", name: "확인", args: [], result: "failed", exitCode: 1, signal: null, executionError: null,
    evidenceIssues: [], startedAt: fixture.events[3].at, completedAt: fixture.events[4].at, criterionIds: ["T-041"],
    sourceHead: null, sourceDigest: "r2", artifacts: [], environment: "mac-arm64",
  };
  const late: WorkVerificationRun = {
    ...failed, id: "late", startedAt: fixture.events[4].at, sourceDigest: "r1", result: "passed", exitCode: 0,
  };
  input.verification = { currentRunIds: [], runs: [late, failed, late] };
  input.criteria[0].applicability = { status: "stale", reasons: ["검증 실패"], failureCurrent: true, failureRunId: failed.id };
  return projectWork(input);
}

test("다른 버전의 늦은 성공은 현재 실패를 덮지 않으며 실행 이력에만 남는다", () => {
  const work = workWithFailedRun();
  expect(work.cases[0]).toMatchObject({ actual: "종료 코드 1", result: "failed", review: false });
  expect(work.cases[0].runs.map(row => row.id)).toEqual(["late", "current"]);
  expect(work.environment).toBe("mac-arm64");
  expect(work.events.find(event => event.runId === "current")?.endedAt).toBe(fixture.events[4].at);
});

test("실제 Chat의 수락 응답과 표식이 정확히 일치해야 수정 요청 하나를 남긴다", () => {
  const work = workWithFailedRun();
  const marker = fixRequestMarker(work.cases[0], work);
  expect(marker).toBeTruthy();
  expect(fixRequestMarker(work.cases[1], work)).toBeNull();
  const prompt = { clientRequestId: "message", threadId: "chat", text: `수정 요청\n${marker}` };
  const sent = { clientRequestId: "message", threadId: "chat", turnId: "turn" };
  const question: AppEvent = { kind: "notification", seq: 1, at: fixture.events[4].at, method: "turn/userPrompt", params: prompt };
  const accepted: AppEvent = { kind: "notification", seq: 2, at: fixture.events[5].at, method: "turn/startAccepted", params: sent };
  const requests = (events: AppEvent[], thread = "chat") => acceptedFixRequests(project(events).blocks, events, thread);
  expect(requests([question])).toEqual([]);
  expect(requests([question, { ...accepted, method: "turn/startFailed" }])).toEqual([]);
  expect(requests([question, accepted], "other")).toEqual([]);
  expect(requests([question, { ...accepted, params: { ...sent, threadId: "other" } }])).toEqual([]);
  const messages = requests([question, accepted, { ...accepted, seq: 3 }]);
  const merged = withFixRequests(work, messages);
  const fixes = merged.events.filter(event => event.type === "fix_requested");
  expect(fixes).toHaveLength(1);
  expect(fixes[0]).toMatchObject({ runId: "current", at: accepted.at, messageId: "message", criterionIds: ["T-041"] });
  expect(fixes[0].acknowledgedAt).toBeUndefined();
  expect(merged.agents).toEqual(work.agents);
  expect(withFixRequests({ ...work, projectId: "other" }, messages).events).toEqual(work.events);
  expect(withFixRequests({ ...work, workId: "other" }, messages).events).toEqual(work.events);
  for (const changed of [marker!.replace("T-041", "T-042"), marker!.replace("current", "late"), `> ${marker}`, `${marker} 기타`]) {
    const altered = requests([{ ...question, params: { ...prompt, text: changed } }, accepted]);
    expect(withFixRequests(work, altered).events).toEqual(work.events);
  }
  expect(requests([question, { ...accepted, historical: true }])[0].at).toBe("");
});

test("추가 지시는 접수 미확인과 실패를 제외하고 같은 턴의 사용자 메시지 ID를 보존한다", () => {
  const work = workWithFailedRun();
  const params = { threadId: "chat", turnId: "turn", clientUserMessageId: "steer", text: fixRequestMarker(work.cases[0], work) };
  const requests = (method: string) => {
    const events: AppEvent[] = [{ kind: "notification", method, params, seq: 1, at: fixture.events[5].at }];
    return acceptedFixRequests(project(events).blocks, events, "chat");
  };
  expect(requests("turn/steerPending")).toEqual([]);
  expect(requests("turn/steerUncertain")).toEqual([]);
  expect(requests("turn/steerFailed")).toEqual([]);
  expect(requests("turn/steerAccepted")[0].messageId).toBe("steer:chat:turn:steer");
});

test("실제 명령 실패만 현재 실패로 분리하고 입력이나 환경이 바뀌면 이전 근거로 남긴다", async () => {
  const repo = await realpath(await mkdtemp(join(tmpdir(), "www-work-model-")));
  try {
    const inputs = ["feature.txt"];
    const file = join(repo, inputs[0]);
    await writeFile(file, "원래 입력");
    const criteria = [{ id: "C1", required: true, description: "입력 확인", result: "failed", evidence: [] }];
    const attempt = await verify({ repo, record: { criteria }, inputs, command: "node", args: ["-e", "process.exit(1)"], criterionIds: ["C1"] });
    const record = { schemaVersion: 2, criteria, workflow: { inputs, verifications: [attempt] } };
    const observations = {
      environment: async () => attempt.environment,
      observedEnvironment: async () => { throw Error("별도 관찰값이 없는 검증입니다."); },
      source: async () => (await captureSource({ repo, inputs })).digest,
      artifacts: async () => [], missingArtifacts: new Set<string>(),
    };
    const current = new Set<string>();
    const assess = async () => (await dashboardApplicability(repo, record, observations, current)).get("C1");
    expect(await assess()).toMatchObject({ status: "stale", failureCurrent: true, failureRunId: attempt.id });
    expect(current.size).toBe(0);
    record.workflow.verifications.push({ ...attempt, id: "attempt-abcdef" });
    expect((await assess())?.failureRunId).toBeUndefined();
    record.workflow.verifications.pop();
    attempt.environmentStable = false;
    expect((await assess())?.failureCurrent).toBeUndefined();
    attempt.environmentStable = true;
    await writeFile(file, "변경된 입력");
    expect((await assess())?.failureCurrent).toBeUndefined();
  } finally {
    await rm(repo, { recursive: true, force: true });
  }
});
