/**
 * @verifies RESP-BLUEPRINT-ECOSYSTEM
 * @verifies RESP-BLUEPRINT-VIEW
 */
import { expect, test } from "bun:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ChatFlowView } from "../src/ecosystem/renderer/chat-flow-view";
import { ChatFlowEvidence } from "../src/ecosystem/renderer/chat-flow-evidence";
import { readFileSync } from "node:fs";
import architecture from "../src/architecture.generated.json";
import { flow, matchesFlow, phases, roles, stores, transfers, type Store } from "../src/ecosystem/model/chat-flow";
import { createArchitectureTree } from "../src/ecosystem/model/architecture-tree";

test("채팅 단계가 실재하는 책임과 명세 및 탐색 가능한 세부 흐름을 가리킨다", () => {
  const tree = createArchitectureTree(architecture);
  const spec = readFileSync("docs/specs/chat.md", "utf8");
  expect(new Set(flow.map(n => n.key)).size).toBe(9);
  for (const node of flow) {
    expect(tree.location(node.owner).selectedId).toBe(node.owner);
    expect(tree.summary(node.owner).declarations.length).toBeGreaterThan(0);
    expect(spec).toContain("### " + node.requirement);
    expect(phases[node.phase]).toBeTruthy();
    expect(roles[node.role]).toBeTruthy();
    expect(node.steps.length).toBeGreaterThanOrEqual(3);
  }
  expect(flow[0].steps).toHaveLength(5);
  expect(flow[0].exception).toContain("자동으로 재전송하지 않습니다");
});

test("승인 경로에는 파일 반영이 있고 거절 경로는 쓰기 없이 결과로 이어진다", () => {
  expect(flow.slice(1).map((n, i) => [flow[i].key, n.key])).toEqual(transfers.slice(0, -1).map(([from, to]) => [from, to]));
  expect(transfers.at(-1)?.slice(0,3)).toEqual(["decision", "response", "거절 응답"]);
  expect(flow.filter(n => matchesFlow(n, 3)).map(n => n.key)).toEqual(["prompt", "decision", "apply"]);
  for (const key of Object.keys(stores) as Store[]) expect(flow.some(n => matchesFlow(n, 0, key))).toBe(true);
  expect(flow.filter(n => matchesFlow(n, 0, "git")).map(n => n.key)).toEqual(["file", "check"]);
});

test("역할별 지도는 승인 대기와 각 경로의 별도 키보드 버튼을 표시한다", () => {
  const html = renderToStaticMarkup(createElement(ChatFlowView, {
    architecture, observation: { turn: "running", sending: false, approvals: 1, files: 0 },
    onLocate: () => { throw Error("렌더링 중에 코드 지도를 열 수 없습니다."); },
  }));
  expect(html).toContain("승인 대기 1건");
  expect(html).not.toContain("실행 완료");
  for (const node of flow) expect(html).toContain(node.title + " 세부 흐름");
  for (const [, , data] of transfers) expect(html).toContain(" · " + data + '"');
  expect(html.match(/role="button"/g)).toHaveLength(flow.length + transfers.length);
});

test("근거는 구조의 실제 파일을 가리키고 미확인 상태를 테스트 통과와 구분한다", () => {
  const render = (id: string) => renderToStaticMarkup(createElement(ChatFlowEvidence, {
    architecture, id, onLocate: () => { throw Error("예상하지 못한 이동"); },
  }));
  const html = render("arch.chat.composer");
  expect(html).toContain("src/chat/composer/input.ts:");
  expect(html).toContain("실행 결과 미확인");
  expect(html).toContain("직접 참조하는 다른 책임");
  expect(render("arch.unknown")).toContain("근거를 찾을 수 없습니다");
});

test("중단 확인·결과 미확인·미실행을 서로 다른 관측으로 표시한다", () => {
  for (const [turn, label] of [["interrupted", "중단 확인"], ["unknown", "실행 결과 미확인"], ["idle", "실행 관측 없음"]] as const) {
    const html = renderToStaticMarkup(createElement(ChatFlowView, {
      architecture, observation: { turn, sending: false, approvals: 0, files: 0 },
      onLocate: () => { throw Error("예상하지 못한 이동"); },
    }));
    expect(html).toContain("현재 탭 · " + label);
  }
});

test("새 요청 전송에 실패하면 이전 완료 상태와 파일 수를 표시하지 않는다", () => {
  const html = renderToStaticMarkup(createElement(ChatFlowView, {
    architecture, observation: { turn: "completed", sending: false, sendFailed: true, approvals: 0, files: 2 },
    onLocate: () => { throw Error("예상하지 못한 이동"); },
  }));
  expect(html).toContain("요청 전송 실패");
  expect(html).not.toContain("실행 완료");
  expect(html).not.toContain("파일 변경 2개");
});

test("파일 승인 요약에 경로나 변경 전후 내용이 없을 수 있음을 안내한다", () => {
  const steps = (key: string) => flow.find(node => node.key === key)?.steps.flat().join(" ");
  expect(steps("prompt")).toContain("대상 파일 미제공");
  expect(steps("decision")).toContain("변경 전후 내용이 포함되지 않습니다");
  expect(steps("file")).toContain("내역이 없으면");
});
