/**
 * @verifies RESP-BLUEPRINT-VIEW
 */
import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { HealthView } from "../src/ecosystem/renderer/health-view";
import type { HealthEntry, HealthHistory } from "../src/shared";

function entry(id: string, total: number, parent: string | null): HealthEntry {
  return {
    id, parent, total,
    subject : "모듈 연결 조정",
    date    : "2026-12-29T02:20:30Z",
    changed : ["src/map.ts"],
    metrics : [
      { name: "결합도", score: total / 10, max: 15, measure: "의존 초과분 7", detail: "위험 합계 계산", files: ["src/frame.ts"] },
      { name: "복잡도", score: 10 - total / 10, max: 10, measure: "분기 수", detail: "최대 분기 수", files: [] },
      { name: "중복성", score: 8, max: 8, measure: "중복 함수 0", detail: "중복 본문", files: [] },
    ],
  };
}

function render(history?: HealthHistory, error: string | null = null) {
  return renderToStaticMarkup(<HealthView history={history} error={error} loading={false} refresh={() => { throw Error("서버 렌더 중 새로고침"); }}/>);
}

test("선택 항목 바로 아래가 다른 커밋이어도 첫 부모의 같은 지표명과 비교한다", () => {
  const parent = entry("123456789", 70, null);
  parent.metrics.reverse();
  const html = render({ version: "v1", entries: [entry("working", 71.2, parent.id), entry("other", 82, null), parent] });
  for (const text of ["작업본", "기준 12345678", "개선 +1.20", "개선 +0.12", "악화 -0.12", "유지", "위험 합계 계산", "src/frame.ts", "src/map.ts"]) {
    expect(html).toContain(text);
  }
});

test("부모 커밋이 없는 항목은 직전 기록과 차이를 만들지 않는다", () => {
  const html = render({ version: "v1", entries: [entry("head", 80, "missing"), entry("other", 70, null)] });
  expect(html).toContain("부모 커밋 기록 없음");
  expect(html).toContain("비교 없음");
  expect(html).not.toContain("개선 +");
  expect(html).not.toContain("악화 -");
});

test("이력이 비거나 로드에 실패하면 임의의 점수를 표시하지 않는다", () => {
  expect(render()).toContain("표시할 건전성 기록이 없습니다");
  const html = render({ version: "v1", entries: [], warning: "커밋 정보 없음" }, "읽기 실패");
  expect(html).toContain("커밋 정보 없음");
  expect(html).toContain("읽기 실패");
  expect(html).toContain("새로고침");
  expect(html).not.toContain("/ 100");
});

test("대표 작업의 의존 증감은 첫 부모의 같은 작업 이름으로 비교한다", () => {
  const parent = entry("parent", 70, null);
  const next   = entry("next",   70, parent.id);
  const tasks  = Array.from({ length: 8 }, (_, i) => ({
    name: "작업 " + (i + 1), files: 2, areas: 3, neighbors: 10 + i, direct: 7, indirect: 23, symbols: 17, references: 25, missing: [],
  }));
  parent.cost = { edges: 411, runtime: 224, cross: 115, crossRuntime: 88, tasks: [...tasks].reverse() };
  next.cost   = { edges: 410, runtime: 224, cross: 110, crossRuntime: 89,
    tasks: tasks.map(task => ({ ...task, neighbors: task.neighbors - 2, direct: 8, indirect: 19, symbols: 14, references: 31 })) };
  const html = render({ version: "v2", entries: [next, entry("other", 80, null), parent] });
  expect(html).toContain("8 <small>+1</small>");
  expect(html).toContain("19 <small>-4</small>");
  expect(html).toContain("14 <small>-3</small>");
  expect(html).toContain("31 <small>+6</small>");
  expect(html.match(/data-testid="health-task"/g)).toHaveLength(8);
  expect(html.match(/<small>-2<\/small>/g)).toHaveLength(8);
  expect(html).toContain("의존 관계 410 <small>-1</small>");
  expect(html).toContain("정적 참조(타입 전용 제외) 224 <small>유지</small>");
  expect(html).toContain("영역 간 의존 110 <small>-5</small>");
  expect(html).toContain("영역 간 정적 참조(타입 전용 제외) 89 <small>+1</small>");
});

test("세션 호스트 비교는 이전 호스트 집계만 사용하고 기록 부재를 0으로 표시하지 않는다", () => {
  const parent = entry("parent", 70, null);
  const next   = entry("next",   70, parent.id);
  const cost   = { edges: 5, runtime: 5, cross: 1, crossRuntime: 1 };
  const task   = { name: "대화 전환과 Git 조회", files: 2, areas: 1, neighbors: 2, direct: 1, indirect: 3, missing: [] };
  const history = { version: "v3", entries: [next, parent] };
  parent.cost = { ...cost, tasks: [task] };
  next.cost = { ...cost, tasks: [task] };
  expect(render(history)).not.toContain("health-session-host");
  next.cost = { ...cost, tasks: [{ ...task, withHost: null }] };
  expect(render(history)).toContain("측정 불가 · 기준 파일 또는 세션 호스트 누락");
  next.cost = { ...cost, tasks: [{ ...task, withHost: { direct: 4, indirect: 7 } }] };
  expect(render(history)).toContain("직접 4 <small>비교 없음</small>");
  parent.cost = { ...cost, tasks: [{ ...task, withHost: { direct: 5, indirect: 7 } }] };
  const html = render(history);
  expect(html).toContain("직접 4 <small>-1</small>");
  expect(html).toContain("간접 7 <small>유지</small>");
  expect(html).toContain("실제 호출 횟수는 측정하지 않습니다");
});

test("기준 파일이 없던 작업은 비교하지 않고 현재 누락도 0으로 표시하지 않는다", () => {
  const parent = entry("parent", 70, null);
  const next   = entry("next",   70, parent.id);
  const task   = { name: "모니터", files: 1, areas: 1, neighbors: 6, missing: [] };
  const cost   = { edges: 1, runtime: 1, cross: 1, crossRuntime: 1 };
  const gap    = { ...task, neighbors: 0, missing: ["src/monitor/view.tsx"] };
  expect(render({ version: "v1", entries: [parent] })).toContain("변경 범위 기록이 없습니다");
  parent.cost = { ...cost, tasks: [gap] };
  next.cost   = { ...cost, tasks: [task] };
  const history = { version: "v2", entries: [next, parent] };
  expect(render(history)).toContain("6 <small>비교 없음</small>");
  next.cost = { ...cost, tasks: [gap] };
  expect(render(history)).toContain("측정 불가 · 기준 파일 누락 src/monitor/view.tsx");
  expect(render(history)).not.toContain("<td>0 ");
});

test("기준 외 교집합을 원래 관계의 감소와 구분하고 구버전의 빈 값은 합산하지 않는다", () => {
  const current = entry("working", 80, null);
  const history = { version: "v3", entries: [current] };
  const sample = { direct: 1, indirect: 2, original: 4, retained: 4, hostOnly: 1 };
  const task = { name: "대화 전환과 Git 조회", files: 2, areas: 1, neighbors: 3, direct: 4, indirect: 7,
    withHost: { direct: 5, indirect: 9 }, missing: [], cochange: sample };
  const cost = { edges: 10, runtime: 8, cross: 5, crossRuntime: 4 };
  current.cost = { ...cost, tasks: [task] };
  expect(render(history)).toContain("<td>4</td><td>1</td><td>0</td><td>—</td>");
  current.cost = { ...cost, tasks: [{ ...task, cochange: { ...sample, outside: 1 } }] };
  expect(render(history)).toContain("<td>4</td><td>1</td><td>0</td><td>1</td>");
  expect(render(history)).not.toContain("health-sample-details");
  current.cost.tasks[0].cochange = { ...sample, retained: 3, hostOnly: 0, outside: 0,
    details: [{ commit: "a".repeat(40), path: "src/work-panel/model/work-panel.ts", state: "unreached" }] };
  const rendered = render(history);
  expect(rendered).toContain("health-sample-details");
  expect(rendered).toContain("src/work-panel/model/work-panel.ts");
  expect(rendered).toContain(">aaaaaaa</code>");
  current.cost.tasks.push({ ...task, name: "다른 작업", cochange: undefined });
  expect(render(history)).toContain("측정 불가 · 경로 확인 필요");
  expect(render(history)).not.toContain("<tfoot>");
});
