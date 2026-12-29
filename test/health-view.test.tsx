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
