/**
 * @verifies RESP-BLUEPRINT-ECOSYSTEM
 * @verifies RESP-BLUEPRINT-VIEW
 */
import { describe, expect, test } from "bun:test";
import architecture from "../src/architecture.generated.json";
import { createArchitectureTree } from "../src/ecosystem/model/architecture-tree";
import { systemFlows, systemNodes, systemParts, systemQuestions, systemSource, type SystemNode } from "../src/ecosystem/model/system-map";

describe("WWW 시스템 구조 지도", () => {
  test("모든 실행 경계와 질문이 현재 스냅샷의 담당 코드와 탐색 가능한 책임을 가리킨다", () => {
    const tree = createArchitectureTree(architecture);
    for (const target of [...Object.values(systemNodes), ...Object.values(systemParts).flat(), ...systemFlows, ...systemQuestions]) {
      const source = systemSource(architecture.structure, target);
      expect(source?.file).toEqual(target.file);
      expect(source?.id).toBe(tree.location(target.id).selectedId);
      expect(target.file).not.toMatch(/fta/i);
    }
  });
  test("대화 요청과 복원은 Codex에서 화면으로 돌아오고 로컬 앱 저장소를 거치지 않는다", () => {
    const roundTrip: SystemNode[] = ["renderer", "bridge", "main", "rpc", "engine", "rpc", "main", "bridge", "renderer"];
    for (const flow of [systemFlows[0]!, systemFlows[1]!, systemQuestions[3]!]) {
      expect(flow.steps.map(([node]) => node)).toEqual(roundTrip);
    }
    expect(systemFlows[1]!.steps.map(([, label]) => label).join(" ")).toContain("thread/turns/list");
    expect(systemFlows[2]!.steps.map(([node]) => node)).toEqual(["engine", "harness", "records", "harness", "records", "main", "bridge", "renderer"]);
  });
  test("모든 질문과 흐름은 관련 구성 요소와 연속된 처리 단계를 갖는다", () => {
    const connections = new Set(["renderer-bridge", "bridge-main", "main-rpc", "rpc-engine", "main-records", "engine-harness", "harness-records"]);
    for (const route of [...systemFlows, ...systemQuestions]) {
      expect(route.steps.map(([node]) => node)).toContain(route.node);
      for (const [i, [node, label]] of route.steps.entries()) {
        expect(label.trim().length).toBeGreaterThan(0);
        const previous = route.steps[i - 1]?.[0];
        if (previous) expect(connections.has(previous + "-" + node) || connections.has(node + "-" + previous)).toBe(true);
      }
    }
  });
  test("질문별로 연결된 노드와 세부 책임을 구분한다", () => {
    expect(systemQuestions.map(q => [q.node, q.id])).toEqual([
      ["records", "arch.chat.work.panel"], ["harness", "arch.development.execution"],
      ["main", "arch.native.lifecycle"], ["renderer", "arch.chat.sessions.restore"], ["harness", "arch.development.review"],
    ]);
  });
  test("책임이 없거나 대표 파일의 소유권이 달라지면 이동 경로를 제공하지 않는다", () => {
    expect(systemSource({ ...architecture.structure, nodes: [] }, systemNodes.main)).toBeNull();
    expect(systemSource(architecture.structure, { ...systemNodes.main, file: systemNodes.bridge.file })).toBeNull();
  });
});
