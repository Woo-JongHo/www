/**
 * @verifies RESP-CHAT-WORKSPACE
 */
import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { decisionRows, WorkDecision } from "../src/dashboard/renderer/work-decision";
import type { WorkViewProps } from "../src/dashboard/renderer/work-navigation";
import { workDetailExample, workExample } from "./fixtures/work-example";

function unexpected(): never {
  throw Error("결정을 읽는 동안 명령이나 탐색이 발생했습니다.");
}

function page(decisionId: string, patch: Partial<WorkViewProps> = {}) {
  const view: WorkViewProps = {
    route: {view: "decision", decisionId, version: 1}, snapshot: workExample(), detail: {...workDetailExample(), decisionRevision: 3},
    execution: true, stale: false, threadId: "current", projectCases: null, projectError: null,
    update: unexpected, navigate: unexpected, back: unexpected, refresh: unexpected, draft: unexpected,
    openChat: unexpected, changeDecision: unexpected, ...patch,
  };
  return renderToStaticMarkup(<WorkDecision {...view}/>);
}

test("대기 우선 정렬 후 결정의 ID·본문·근거와 상태를 함께 검색한다", () => {
  const snapshot = workExample();
  const filter = (query: string, status?: string) =>
    decisionRows([snapshot], {view: "decision", query, status}).map(row => row.item.id);
  expect(filter("")).toEqual(["D-05", "D-07", "D-06"]);
  expect(filter(" d-06 ", "adopted")).toEqual(["D-06"]);
  expect(filter("세션 ID", "proposed")).toEqual([]);
  expect(filter("수정 시각")).toEqual(["D-06"]);
  snapshot.decisions[0].statement = "첫 탭 지연";
  expect(filter("첫 탭")).toEqual(["D-05"]);
});

test("W-24에서 D-06은 두 실패, D-07은 세션 ID 관련 명세 두 개에 연결된다", () => {
  const order = page("D-06");
  expect(order).toContain("T-041");
  expect(order).toContain("T-042");
  expect(order).toContain("demo/chat/D-06");
  expect(order).not.toContain("T-043");
  const session = page("D-07");
  expect(session).toContain("T-043");
  expect(session).toContain("통과");
  expect(session).toContain("T-045");
  expect(session).toContain("미실행");
  expect(session).not.toContain("T-041");
  expect(session).not.toContain("T-042");
  expect(session).toContain("근거 대화 열기");
});

test("작업과 버전이 다른 같은 결정 ID가 선택을 가로채지 않는다", () => {
  const snapshot = workExample();
  const base = snapshot.decisions.find(d => d.id === "D-07")!;
  snapshot.decisions.unshift({...base, title: "변경안", version: 2, status: "proposed", previousVersion: 1, criterionIds: []});
  const other = {...snapshot, workId: "other", decisions: [{...base, statement: "다른 작업의 결정"}]};
  const route = {view: "decision", decisionId: base.id, workId: snapshot.workId, scope: "project", version: 1} as const;
  const props = {snapshot, route, projectCases: [other, snapshot]};
  const active = page(base.id, props);
  expect(active).toContain("변경안 v2 보기");
  expect(active).not.toContain("다른 작업의 결정");
  const next = page(base.id, {...props, route: {...route, version: 2}});
  expect(next).toContain("이전 문장 · v1");
  expect(next).not.toContain("T-043");
  expect(page(base.id, {...props, route: {...route, version: 3}})).toContain("결정 버전을 찾을 수 없습니다");
});

test("대화 연결·실행 권한과 최신 상태가 모두 있어야 변경 동작이 보인다", () => {
  expect(page("D-07")).toContain("변경 제안");
  expect(page("D-07", {stale: true})).not.toContain("변경 제안");
  expect(page("D-07", {changeDecision: undefined})).not.toContain("변경 제안");
  expect(page("D-07", {execution: false})).toContain("실행 모드로 전환");
  expect(page("D-05", {execution: false})).not.toContain(">기각</button>");
  const snapshot = workExample();
  snapshot.decisions[0].threadId = "other";
  expect(page("D-05", {snapshot})).toContain("다른 대화의 메시지");
  snapshot.decisions[0].source = null;
  expect(page("D-05", {snapshot})).toContain("연결된 출처 메시지가 없습니다.");
});

test("제안 권한만 있는 작업에서는 초안과 검토 요청만 열고 검토 권한이 있으면 채택·기각도 연다", () => {
  const detail = {...workDetailExample(), decisionRevision: 3};
  const propose = {...detail, decisionAccess: "propose" as const};
  expect(page("D-07", {detail: propose})).toContain("변경 제안");
  const snapshot = workExample();
  snapshot.decisions[0].status = "draft";
  expect(page("D-05", {detail: propose, snapshot})).toContain("검토 요청");
  const pending = page("D-05", {detail: propose});
  expect(pending).toContain("채택·기각에는 구현 권한");
  expect(pending).not.toContain(">채택</button>");
  expect(pending).not.toContain(">기각</button>");
  const review = page("D-05", {detail: {...detail, decisionAccess: "review"}});
  expect(review).toContain(">채택</button>");
  expect(review).toContain(">기각</button>");
  expect(page("D-07", {detail: {...detail, decisionAccess: "read"}})).not.toContain("변경 제안");
  expect(page("D-07", {detail: workDetailExample()})).toContain("결정 버전을 확인할 수 없어");
  expect(page("D-07", {bound: false})).toContain("작업에 연결된 대화에서만");
});
