import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { fixDraft, WorkTest } from "../src/dashboard/renderer/work-test";
import { fixRequestMarker, projectWork } from "../src/dashboard/renderer/work-model";
import type { WorkViewProps } from "../src/dashboard/renderer/work-navigation";
import type { DashboardWorkDetail } from "../src/contracts/model/dashboard";
import fixture from "./fixtures/www-work.json";

const detail: DashboardWorkDetail = {
  projectKey: fixture.projectId, workId: fixture.workId, title: fixture.title, sourcePath: "work.json",
  status: "verifying", owner: "QA", areas: ["Chat"], blockedReason: null, nextAction: null,
  capturedAt: "2026-12-30T05:38:00Z", currentTaskId: null, digest: "r1", plan: [], documents: [],
  criteria: fixture.cases.map(c => ({
    id: c.id, description: c.title, required: true, evidenceCount: c.actual === null ? 0 : 1,
    result: c.result === "failed" || c.result === "passed" ? c.result : "unverified",
    applicability: { status: "current", reasons: [], failureCurrent: c.result === "failed", failureRunId: c.result === "failed" ? "run-1" : undefined },
  })),
  decisions: fixture.decisions.map(d => ({
    ...d, status: d.status === "adopted" ? "adopted" : "proposed", proposer: "QA", updatedAt: "2026-12-30T05:08:00Z",
    statement: d.title, criterionIds: fixture.cases.filter(c => c.decisionId === d.id).map(c => c.id),
  })),
  verification: { currentRunIds: [], runs: [{
    id: "run-1", result: "failed", criterionIds: ["T-041", "T-042"], name: "bun", args: ["test"],
    exitCode: 1, signal: null, executionError: null, evidenceIssues: [], sourceHead: "abc123", sourceDigest: "r1",
    startedAt: "2026-12-30T05:31:00Z", artifacts: [{ path: "test.log", available: true, kind: "generated" }],
  }] },
};
const snapshot = projectWork(detail);
snapshot.cases = snapshot.cases.map((item, index) => ({ ...item, expected: fixture.cases[index].expected, actual: fixture.cases[index].actual }));
const unexpected = (): never => { throw new Error("조회 중에는 명령이나 원문 요청을 발행할 수 없습니다."); };
function render(route: Partial<WorkViewProps["route"]>, overrides: Partial<WorkViewProps> = {}) {
  return renderToStaticMarkup(<WorkTest snapshot={snapshot} detail={detail} route={{ view: "test", ...route }}
    threadId="thread" execution stale={false} projectCases={null} projectError={null} navigate={unexpected} update={unexpected}
    back={unexpected} refresh={unexpected} openChat={unexpected} draft={unexpected} readEvidence={unexpected} retryFailed={unexpected}
    {...overrides}/>);
}

test("실패 목록에서 기대·실제와 채택 결정, 선택한 시도의 원문 참조를 조회한다", () => {
  const html = render({ status: "failed", caseId: "T-041", runId: "run-1" });
  expect(html.match(/data-case-id="[^"]+"/g)).toEqual(['data-case-id="T-041"', 'data-case-id="T-042"']);
  for (const text of ["A-B-C", "A-C-B", "D-06 · 탭 순서 별도 저장", "근거 보기 · test.log", "실패 2건 재실행"]) expect(html).toContain(text);
  expect(html).not.toContain("D-07 · 세션 ID 유지");
  expect(html).not.toContain("일치하도록");
});

test("필터를 함께 적용하고 일부만 일치하는 실행과 Discussion 및 동기화 실패를 차단한다", () => {
  const html = render({ query: " A-C-B ", decisionId: "D-06", owner: "QA" });
  expect(html).toContain("필터 결과 1건");
  expect(html).toContain("일치하도록");
  expect(render({ caseId: "T-041" }, { execution: false })).toContain("Discussion");
  expect(render({}, { stale: true })).toContain("다시 연결한 뒤");
  expect(render({}, { detail: { ...detail, decisionError: "결정 읽기 실패" } })).toContain("연결 결정을 다시 조회");
  expect(render({ caseId: "없는 ID" })).toContain("전체 목록으로");
  expect(render({ decisionId: "D-07" }).match(/data-case-id="[^"]+"/g)).toEqual(['data-case-id="T-045"', 'data-case-id="T-043"']);
});

test("프로젝트는 같은 프로젝트의 명세만 집계하고 선택한 항목의 페이지를 표시한다", () => {
  const cases = Array.from({ length: 1933 }, (_, index) => ({ ...snapshot.cases[2], workId: "other", id: "other-" + index }));
  const projectCases = [snapshot, { ...snapshot, workId: "other", cases }, { ...snapshot, projectId: "elsewhere" }];
  const html = render({ scope: "project", workId: "other", caseId: "other-1932" }, { projectCases });
  expect(html).toContain((1938).toLocaleString());
  expect(html).toContain("49 / 49");
  expect(html).toContain('data-case-id="other-1932"');
  expect(html.match(/data-case-id=/g)).toHaveLength(18);
  expect(render({}, { projectCases })).toContain("필터 결과 5건");
});

test("프로젝트 미수신 및 명세 없음과 조회 실패를 구분한다", () => {
  expect(render({ scope: "project" })).toContain("불러오는 중");
  expect(render({ scope: "project" }, { projectCases: [] })).toContain("명세 없음");
  const error = render({ scope: "project" }, { projectError: "목록 실패" });
  expect(error).toContain("다시 불러오기");
  expect(error).not.toContain("명세 없음");
});

test("프로젝트 요약에는 없는 실행 이력을 선택 작업에서만 가져오고 조회 오류 시 재실행을 막는다", () => {
  const projectCases = [{ ...snapshot, cases: snapshot.cases.map(item => ({ ...item, runs: [] })) }];
  const html = render({ scope: "project", caseId: "T-041", runId: "run-1" }, { projectCases, projectError: "연결 끊김" });
  expect(html).toContain("근거 보기 · test.log");
  expect(html).toContain("다시 연결한 뒤");
  expect(html).not.toContain("실행을 찾을 수 없습니다");
  expect(render({}, { bound: false, execution: false })).toContain("연결된 대화에서만");
});

test("같은 실패 시도와 명세에 전송된 수정 요청만 중복을 막는다", () => {
  const draft = fixDraft(snapshot.cases[0], snapshot);
  for (const text of ["A-B-C", "A-C-B", "test.log", "QA", "D-06"]) expect(draft).toContain(text);
  expect(draft.split("\n").at(-1) ?? null).toBe(fixRequestMarker(snapshot.cases[0], snapshot));
  const event = { id: "sent", at: detail.capturedAt, seq: 1, type: "fix_requested", subject: "QA", criterionIds: ["T-041"], runId: "run-1" };
  const sent = { ...snapshot, events: [event] };
  const html = render({ caseId: "T-041" }, { snapshot: sent });
  expect(html).toContain("수정 요청 전달됨");
  expect(html).not.toContain("수정 요청 초안 열기");
  expect(render({ caseId: "T-042" }, { snapshot: sent })).toContain("수정 요청 초안 열기");
  expect(render({ caseId: "T-041" }, { snapshot: { ...snapshot, events: [{ ...event, runId: "old" }] } })).toContain("수정 요청 초안 열기");
});
