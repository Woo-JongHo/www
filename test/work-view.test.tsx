/**
 * @verifies RESP-CHAT-WORKSPACE
 */
import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { WorkOverview } from "../src/dashboard/renderer/work-overview";
import type { WorkViewProps } from "../src/dashboard/renderer/work-navigation";
import { workDetailExample, workExample } from "./fixtures/work-example";

function overview(changes: Partial<WorkViewProps["snapshot"]> = {}) {
  const unexpected = () => { throw new Error("화면 조회가 명령을 실행했습니다."); };
  return renderToStaticMarkup(<WorkOverview
    snapshot={{ ...workExample(), ...changes }} detail={workDetailExample()} route={{ view: "overview" }}
    threadId={null} execution={false} stale={!!changes.stale} projectCases={null} projectError={null}
    navigate={unexpected} update={unexpected} openChat={unexpected} draft={unexpected} refresh={unexpected} back={unexpected}
  />);
}

test("W-24에서 목표, 담당, 실패 원인과 실제 전달을 한 화면으로 읽는다", () => {
  const html = overview();
  for (const text of ["앱 재시작 후 대화와 탭 순서 복원", "Claude 수정 대기", "A-C-B", "실패 2건 보기",
    "통과 2", "미실행 1", "T-041", "T-042", "QA → Claude", "D-06", "D-07"]) expect(html).toContain(text);
  expect(html.indexOf("D-05")).toBeLessThan(html.indexOf("D-06"));
  expect(html).toContain("wf-graph");
});

test("연결과 승인 상태가 실패보다 먼저 나오며 과거 결과는 남는다", () => {
  const offline = overview({ stale: true, approval: "승인 대기" });
  expect(offline).toContain("다시 연결");
  expect(offline).toContain("T-041");
  expect(offline).not.toContain("승인 요청 보기");
  const waiting = overview({ approval: "승인 대기" });
  expect(waiting).toContain("승인 요청 보기");
  expect(waiting).not.toContain("실패 2건 보기");
  expect(overview({ cases: [], agents: [], dependencies: [], events: [] })).toContain("명세 없음");
});

test("재실행 중에도 직전 실패가 남고 차단 결정만 먼저 검토한다", () => {
  const snapshot = workExample();
  snapshot.cases[0].running = true;
  const html = overview(snapshot);
  expect(html).toContain("1건 재실행 중");
  expect(html).toContain("실패 2건 보기");
  expect(overview({ blockedReason: "D-05 검토 대기" })).toContain("차단 결정 검토");
});
