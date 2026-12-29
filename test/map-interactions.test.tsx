/**
 * @verifies RESP-BLUEPRINT-VIEW
 * @verifies RESP-CHAT-WORKSPACE
 */
import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { EcosystemGuide } from "../src/ecosystem/renderer/ecosystem-guide";
import { initialMapNavigation, navigateMap } from "../src/node-map/renderer/node-map-view";
import { draggedPosition } from "../src/node-map/renderer/node-map-canvas";

const anchor = { left: 20, right: 100, top: 15, bottom: 65 };

test("지도 검색에서 선택한 Task로 이동하고 형제 Unit은 같은 상세 위치를 유지한다", () => {
  const searched = navigateMap(initialMapNavigation, { type: "query", query: "송장" });
  const selected = navigateMap(searched, { type: "open", id: "a.1", parent: "a", anchor });
  expect(selected).toMatchObject({ selection: "a.1", query: "", focus: { id: "a", seq: 1 }, anchor });
  const sibling = navigateMap(selected, { type: "choose", id: "a.2" });
  expect(sibling).toMatchObject({ selection: "a.2", focus: selected.focus, anchor });
  const again = navigateMap(sibling, { type: "open", id: "a.1", parent: "a", anchor });
  expect(again.focus).toEqual({ id: "a", seq: 2 });
  const list = navigateMap(again, { type: "mode", mode: "list" });
  expect(list).toMatchObject({ mode: "list", selection: "", anchor: null });
});

test("지도 새로고침으로 닫은 초기 Unit을 다시 열지 않고 다른 요청은 수용한다", () => {
  const first = navigateMap(initialMapNavigation, { type: "initial", id: "a.1", parent: "a" });
  const closed = navigateMap(first, { type: "choose", id: "" });
  expect(navigateMap(closed, { type: "initial", id: "a.1", parent: "a" })).toBe(closed);
  const next = navigateMap(closed, { type: "initial", id: "b.1", parent: "b" });
  expect(next).toMatchObject({ selection: "b.1", focus: { id: "b", seq: 2 }, anchor: null });
});

test("드래그 중 확대와 가장자리 자동 스크롤을 월드 좌표에 한 번씩 적용한다", () => {
  const drag = {
    start  : { x: 30, y: 20 },
    cursor : { x: 50, y: 10 },
    at     : { x: 12, y: 25 },
    camera : { x: 100, y: 100, scale: 2 },
  };
  expect(draggedPosition({ ...drag, liveCamera: drag.camera })).toEqual({ x: 22, y: 20 });
  expect(draggedPosition({ ...drag, liveCamera: { x: 96, y: 106, scale: 2 } })).toEqual({ x: 24, y: 17 });
});

test("생태계 안내는 검색 근거가 도착하면 구조 링크를 표시하고 지도별 화살표를 구분한다", () => {
  const props = { namespace: "tab2", active: true, onLocate: () => { throw Error("초기 렌더에서 이동"); } };
  const pending = renderToStaticMarkup(<EcosystemGuide {...props}/>);
  expect(pending).toContain("tab2-eco-arrow");
  expect(pending).not.toContain("blueprint-source-link");
  const ready = renderToStaticMarkup(<EcosystemGuide {...props} search={file => [{ id: "arch.chat", title: file }]}/>);
  expect(ready).toContain("blueprint-source-link");
  expect(ready).toContain("arch.chat");
});
