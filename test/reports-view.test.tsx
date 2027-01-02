/**
 * @verifies RESP-REPORTS-VIEW
 */
import { expect, test } from "bun:test";
import { reportFrameHtml, reportReader, reportSelection } from "../src/reports/renderer/reports-view";
import type { WorkReportCatalog, WorkReportDocument, WorkReportSummary } from "../src/shared";

const report: WorkReportSummary = {
  id        : "one",
  workId    : "work-1",
  title     : "첫 보고서",
  summary   : "HTML 내보내기",
  outcome   : "completed",
  kind      : "authored",
  createdAt : "2026-12-01T00:00:00Z",
};
const catalog: WorkReportCatalog = {
  repository : "/a",
  reports    : [report, { ...report, id: "two", title: "둘", summary: "분석" }, { ...report, id: "automatic", kind: "snapshot" }],
  warnings   : [],
};
const document: WorkReportDocument = { report, html: "<p>첫 보고서</p>", current: true, stale: false, reasons: [] };

test("검색과 기록 유형 전환은 보이는 문서만 선택하며 필터를 풀면 이전 선택을 복원한다", () => {
  const filter = { mode: report.kind, selectedId: "two", query: " html " };
  expect(reportSelection(catalog, filter)).toEqual({ visible: [report], activeId: "one" });
  expect(reportSelection(catalog, { ...filter, mode: "snapshot" }).activeId).toBe("automatic");
  expect(reportSelection(catalog, { ...filter, query: "" }).activeId).toBe("two");
  expect(reportSelection(catalog, { ...filter, query: "없음" }).activeId).toBeNull();
  expect(reportSelection(null, filter)).toEqual({ visible: [], activeId: null });
});

test("프로젝트나 선택이 바뀌면 이전 원문을 즉시 숨기고 같은 문서 갱신은 원문을 유지한다", () => {
  const ready = { repository: "/a", id: report.id, status: "ready", document } as const;
  expect(reportReader(ready, "/a", report.id)).toBe(ready);
  expect(reportReader(ready, "/b", report.id)).toEqual({ status: "reading" });
  expect(reportReader(ready, "/a", "two")).toEqual({ status: "reading" });
  expect(reportReader(ready, "/a", null)).toEqual({ status: "empty" });
  expect(reportReader(ready, undefined, report.id)).toEqual({ status: "empty" });
});

test("읽기 실패는 같은 선택에서만 표시하고 재시도 중에는 이전 오류를 숨긴다", () => {
  const failed = { repository: "/a", id: report.id, status: "failed", error: "읽기 실패" } as const;
  expect(reportReader(failed, "/a", report.id)).toBe(failed);
  expect(reportReader(failed, "/b", report.id)).toEqual({ status: "reading" });
  expect(reportReader(null, "/a", report.id)).toEqual({ status: "reading" });
});


test("앱에서도 결과로 바로 이동하는 네 번째 목차를 연결한다", () => {
  expect(reportFrameHtml('href="#section-4"')).toBe('href="about:srcdoc#section-4"');
});
