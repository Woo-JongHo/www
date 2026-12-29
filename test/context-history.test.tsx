/**
 * @verifies RESP-CHAT-ACTIVITY-PROJECTION
 * @verifies RESP-CHAT-ACTIVITY-VIEW
 */
import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { ContextHistoryView } from "../src/activity/renderer/context-history-view";
import { projectContextHistory } from "../src/activity/model/context-history";
import { compactionTimestamp, type AppEvent, type NativeCompactionRecord } from "../src/shared";

test("압축 시각은 유효한 밀리초만 UTC로 변환한다", () => {
  expect(compactionTimestamp(0)).toBe("1970-01-01T00:00:00.000Z");
  expect(compactionTimestamp(1234)).toBe("1970-01-01T00:00:01.234Z");
  for (const value of [null, "1", -1, 0.5, NaN, Infinity, Number.MAX_SAFE_INTEGER]) {
    expect(compactionTimestamp(value)).toBeNull();
  }
});

function event(seq: number, method: string, params: unknown, historical = false): AppEvent {
  return { seq, method, params, at: `2026-12-23T00:00:${String(seq).padStart(2, "0")}Z`, kind: "notification", ...(historical ? { historical: true } : {}) };
}

function compact(seq: number, method: "item/started" | "item/completed", id: string, threadId = "t"): AppEvent {
  return event(seq, method, { threadId, turnId: `turn-${id}`, item: { type: "contextCompaction", id, startedAtMs: 1_766_448_000_000, ...(method === "item/completed" ? { completedAtMs: 1_766_448_001_000 } : {}) } });
}

function manual(overrides: Partial<NativeCompactionRecord> = {}): NativeCompactionRecord {
  return {
    id                  : "manual-1",
    threadId            : "t",
    observedAt          : "2026-12-23T00:00:10Z",
    startedAt           : "2026-12-23T00:00:10Z",
    completedAt         : null,
    cause               : "manual",
    outcome             : "timed_out",
    beforeContextTokens : null,
    afterContextTokens  : null,
    message             : "압축 결과를 확인할 수 없습니다.",
    ...overrides,
  };
}

describe("컨텍스트와 압축 이력 투영", () => {
  test("누적·최근 요청을 점유량으로 쓰지 않고 명시 한도만 표시한다", () => {
    const result = projectContextHistory([event(1, "thread/tokenUsage/updated", { threadId: "t", tokenUsage: { total: { totalTokens: 900 }, last: { totalTokens: 30 }, modelContextWindow: 128_000 } })], "t");
    expect(result.occupiedTokens).toBeNull();
    expect(result.limitTokens).toBe(128_000);
  });

  test("중복 완료와 재접속 복원은 한 번만 세고 다른 대화를 섞지 않는다", () => {
    const repeated = compact(2, "item/completed", "same");
    const result = projectContextHistory([
      event(1, "conversation/restored", { threadId: "t", complete: true }, true),
      compact(2, "item/started", "same"),
      repeated,
      { ...repeated, seq: 3, historical: true },
      compact(4, "item/completed", "other", "other-thread"),
    ], "t");
    expect(result.completedCount).toBe(1);
    expect(result.records).toHaveLength(1);
    expect(result.records[0]).toMatchObject({ id: "same", cause: "unknown", outcome: "completed" });
  });

  test("수동 요청 기록과 같은 호스트 item은 원인을 보존한 한 사건으로 합친다", () => {
    const result = projectContextHistory([compact(2, "item/completed", "host-item")], "t", [manual({ id: "host-item", outcome: "unknown" })]);
    expect(result.completedCount).toBe(1);
    expect(result.records).toMatchObject([{ id: "host-item", cause: "manual", outcome: "completed" }]);
    const failed = { ...compact(3, "item/completed", "failed-item"), params: { threadId: "t", turnId: "turn-failed-item", item: { type: "contextCompaction", id: "failed-item", success: false, error: "host failure" } } };
    const failure = projectContextHistory([failed], "t", [manual({ id: "failed-item", outcome: "completed" })]);
    expect(failure.completedCount).toBe(0);
    expect(failure.records).toMatchObject([{ id: "failed-item", cause: "manual", outcome: "failed", message: "host failure" }]);
  });

  test("완료되지 않은 자동 여부 미확인 사건과 수동 실패·시간 초과를 0이나 완료로 바꾸지 않는다", () => {
    const result = projectContextHistory([compact(1, "item/started", "running")], "t", [manual(), manual({ id: "failed", outcome: "failed", message: "요청 거절" })]);
    expect(result.completedCount).toBe(0);
    expect(result.records.map((row) => row.outcome).sort()).toEqual(["failed", "timed_out", "unknown"]);
    expect(result.records.find((row) => row.id === "running")?.cause).toBe("unknown");
  });

  test("Date 범위 밖의 호스트 timestamp는 예외 없이 미확인으로 둔다", () => {
    const invalid = event(1, "item/completed", { threadId: "t", turnId: "a", item: { type: "contextCompaction", id: "invalid-time", startedAtMs: 9_000_000_000_000_000, completedAtMs: 9_000_000_000_000_000 } });
    expect(projectContextHistory([invalid], "t").records[0]).toMatchObject({ startedAt: null, completedAt: invalid.at });
  });

  test("불완전 복원은 집계 범위를 부분 이력으로 밝힌다", () => {
    const result = projectContextHistory([event(20, "conversation/restored", { threadId: "t", complete: false }, true), compact(21, "item/completed", "one")], "t");
    expect(result.partial).toBe(true);
  });

  test("다음 페이지 커서나 reload 표식이 있는 최신 페이지는 부분 이력으로 밝힌다", () => {
    for (const params of [
      { threadId: "t", complete: true, nextCursor: "older" },
      { threadId: "t", complete: true, nextCursor: null, reload: true },
    ]) {
      expect(projectContextHistory([event(20, "conversation/restored", params, true)], "t").partial).toBe(true);
    }
  });

  test("저장 이력의 실제 timestamp가 없으면 복원 관측 시각을 발생 시각으로 쓰지 않는다", () => {
    const restored = { ...event(2, "item/completed", { threadId: "t", turnId: "a", item: { type: "contextCompaction", id: "no-time" } }), historical: true };
    expect(projectContextHistory([restored], "t").records[0]).toMatchObject({ startedAt: null, completedAt: null });
    expect(renderToStaticMarkup(<ContextHistoryView events={[restored]} threadId="t"/>)).toContain("시각 미확인");
  });
});

test("화면은 수동·미확인 원인, 실패·시간 초과와 전후 값 부재를 구분한다", () => {
  const html = renderToStaticMarkup(<ContextHistoryView
    events={[compact(1, "item/completed", "auto-unknown")]}
    threadId="t"
    records={[manual()]}
    compaction={{ state: "failed", message: "연결 시간 초과" }}
    partial
  />);
  expect(html).toContain("점유량</dt><dd>미확인");
  expect(html).toContain("한도</dt><dd>미확인");
  expect(html).toContain("수동");
  expect(html).toContain("원인 미확인");
  expect(html).toContain("시간 초과");
  expect(html).toContain("전후 점유량 비교값 미제공");
  expect(html).toContain("부분 이력");
  expect(html).toContain("최근 수동 압축 실패 · 연결 시간 초과");
});

test("화면은 시작과 완료 시각을 서로 다른 항목으로 표시한다", () => {
  const html = renderToStaticMarkup(<ContextHistoryView events={[]} threadId="t" records={[manual({
    outcome: "completed",
    startedAt: "2026-12-23T00:00:10Z",
    completedAt: "2026-12-23T00:00:20Z",
  })]}/>);
  expect(html).toContain("시작 <time");
  expect(html).toContain("완료 <time");
  expect(html).toContain('dateTime="2026-12-23T00:00:10Z"');
  expect(html).toContain('dateTime="2026-12-23T00:00:20Z"');
});

test("호스트 시각이 없을 때 실시간 시작과 완료의 첫 수신 시각만 쓰고 복원 시각은 제외한다", () => {
  const params = { threadId: "t", turnId: "turn", item: { type: "contextCompaction", id: "auto" } };
  const start = event(1, "item/started", params);
  const end = event(3, "item/completed", params);
  const result = projectContextHistory([start, event(2, "item/started", params), end, event(4, "item/completed", params)], "t");
  expect(result.records[0]).toMatchObject({ startedAt: start.at, completedAt: end.at, cause: "unknown" });
  expect(result.completedCount).toBe(1);
  const restored = projectContextHistory([{ ...start, historical: true }, { ...end, historical: true }], "t");
  expect(restored.records[0]).toMatchObject({ startedAt: null, completedAt: null });
});
