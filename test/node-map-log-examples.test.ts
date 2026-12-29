import { expect, test } from "bun:test";
import { examplesForUnit } from "../src/node-map/renderer/node-map-log-examples";
import type { MapLog } from "../src/shared";

function entry(text: string, kind: MapLog["kind"] = "summary"): MapLog {
  return { text, kind, level: "INFO", path: "task/example.py", line: 111, condition: "집계 후" };
}

test("연결된 형식과 소스 위치를 보존하고 실제 이력 대신 예시임을 표시한다", () => {
  const rows = examplesForUnit("p1.t1.u1", [entry("처리 %d건 · %s · %r · %.2f초")]);
  expect(rows).toEqual([{
    message: "처리 1건 · 예시 · '예시' · 1.0초", kind: "summary", level: "INFO",
    source: "illustrative", path: "task/example.py", line: 111,
  }]);
  expect(examplesForUnit("p1.t1.u1", [])).toEqual([]);
});

test("Unit 실행 예시는 현재 식별자만 사용하고 경로와 미지원 서식은 표시하지 않는다", () => {
  const rows = examplesForUnit("p1.t2.u3", [
    entry("[Unit] %s 종료 — %s (%s)", "runner"), entry("C:\\private\\a"), entry("\\\\server\\dir"),
    entry("/Users/example"), entry("/home/example"), entry("미지원 %x"),
  ]);
  expect(rows).toHaveLength(1);
  expect(rows[0]).toMatchObject({ message: "[Unit] p1.t2.u3 종료 — 0.3초 (ok)", source: "illustrative" });
});
