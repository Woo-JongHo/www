/**
 * @verifies RESP-CHAT-WORKSPACE
 */
import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { eventTarget, WorkFlow } from "../src/dashboard/renderer/work-flow";
import { projectWork, type WorkEvent, type WorkSnapshot } from "../src/dashboard/renderer/work-model";
import type { WorkRoute } from "../src/dashboard/renderer/work-navigation";
import fixture from "./fixtures/www-work.json";

const at = "2026-12-30T05:00:00Z";
const snapshot = projectWork({
  projectKey: "www", workId: "W-24", title: "대화 복원", status: "verifying", sourcePath: "work.json",
  areas: [], owner: "QA", blockedReason: null, nextAction: null, capturedAt: at, currentTaskId: "Claude",
  digest: "r1", documents: [], plan: [
    { taskId: "Claude", goal: "복원", dependencies: [], criterionIds: [], verification: "" },
    { taskId: "QA", goal: "검증", dependencies: ["Claude"], criterionIds: ["T-041"], verification: "탭 순서" }
  ],
  criteria: [{ id: "T-041", description: "탭 순서", required: true, result: "unverified", evidenceCount: 0 }],
  decisions: [{ id: "D-06", title: "순서", version: 2, status: "adopted", reason: "복원", source: null,
    criterionIds: ["T-041"], statement: "순서 유지", updatedAt: at, proposer: "QA" }]
});
const request: WorkEvent = { id: "h", at, type: "fix_requested", subject: "QA → Claude", seq: 1 };
const run: WorkEvent = { id: "r", at, type: "failed", subject: "탭 순서", runId: "r1", seq: 2, criterionIds: ["T-041"], role: "QA" };

function screen(route: WorkRoute, patch: Partial<WorkSnapshot> = {}) {
  const unexpected = () => { throw new Error("조회 중 화면 이동"); };
  return renderToStaticMarkup(<WorkFlow snapshot={{ ...snapshot, ...patch }} route={route} navigate={unexpected} update={unexpected}/>);
}

test("W-24에서는 의존선 네 개와 인계·수정 요청 세 개를 별도로 표시한다", () => {
  const data: Partial<WorkSnapshot> = {
    agents: fixture.agents.map(agent => ({ ...agent, criterionIds: [] })),
    dependencies: fixture.dependencies.map(([from, to]) => [from, to]),
    events: fixture.events.map(event => ({ ...event, id: String(event.seq) })),
  };
  const html = screen({ view: "flow", runId: "Claude" }, data);
  expect(html.match(/stroke-dasharray/g)).toHaveLength(4);
  expect(html.match(/수신 확인 기록 없음/g)).toHaveLength(3);
  expect(html).toContain("Claude · 수정 대기");
  expect(screen({ view: "timeline", role: "QA" }, data)).toContain("3 / 6건");
});

test("선행 조건은 전달 증거가 아니며 수정 요청의 수신은 별도 기록이 필요하다", () => {
  const plan = screen({ view: "flow", runId: "QA" });
  expect(plan).toContain("실제 인계나 수정 요청 기록이 없습니다");
  expect(plan).toContain("선행 · Claude");
  expect(plan).toContain("T-041 검증 열기");
  const html = screen({ view: "flow", eventId: "h" }, { events: [request] });
  expect(html).toContain("수신 확인 기록 없음");
  expect(html).toContain("QA → Claude");
  expect(html).not.toContain("실행 중");
  expect(screen({ view: "flow", eventId: "h" }, { events: [{ ...request, acknowledgedAt: at, artifact: "검증.md" }] })).toContain("수신 확인 ·");
  expect(screen({ view: "flow" }, { events: [{ ...request, type: "handoff_rejected" }] })).toContain("인계 거절 · 사유 미기록");
  expect(screen({ view: "flow" }, { events: [{ ...request, type: "acknowledged" }] })).not.toContain("수신 확인 기록 없음");
});

test("순환이나 끊어진 참조가 있어도 실행 목록과 복귀 경로를 제공한다", () => {
  const html = screen({ view: "flow", runId: "삭제" }, { dependencies: [["Claude", "QA"], ["QA", "Claude"]] });
  expect(html).not.toContain("<svg");
  expect(html).toContain("선행 · QA");
  expect(html).toContain("목록으로");
});

test("타임라인은 원본 결정 버전과 검증 시도 및 전달 ID로 이동한다", () => {
  expect(eventTarget(snapshot, { ...request, subject: "D-06", version: 2, type: "adopted" })).toEqual({ view: "decision", decisionId: "D-06", version: 2 });
  expect(eventTarget(snapshot, run)).toEqual({ view: "test", caseId: "T-041", runId: "r1" });
  expect(eventTarget(snapshot, request)).toEqual({ view: "flow", eventId: "h" });
  expect(eventTarget(snapshot, { ...run, criterionIds: ["A", "B"] })).toEqual({ view: "timeline", eventId: "r" });
});

test("같은 시각과 잘못된 시각, 병렬 구간을 구별하고 역할·기간·종류를 함께 필터링한다", () => {
  const concurrent = { ...run, id: "r2", subject: "두 번째 시도", endedAt: "2026-12-30T05:10:00Z" };
  const events = [request, run, concurrent, { ...run, id: "r3", at: "unknown" }];
  const html = screen({ view: "timeline" }, { events });
  expect(html).toContain("시각 미상");
  expect(html).toContain("종료 시각 미상");
  expect(html).toContain("width:100%");
  expect(html).not.toContain("NaN");
  const seen = screen({ view: "timeline", role: "QA", status: "failed", from: "2026-12-30T05:02:00Z" }, { events });
  expect(seen).toContain("1 / 4건");
  expect(seen).toContain("두 번째 시도");
  expect(seen).not.toContain("QA → Claude");
  expect(screen({ view: "timeline", role: "Claude" }, { events })).toContain("1 / 4건");
  expect(screen({ view: "timeline" }, { events: [run, request] })).not.toContain("NaN");
});
