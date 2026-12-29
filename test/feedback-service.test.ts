/**
 * @verifies RESP-NATIVE-LIFECYCLE
 */
import { expect, test } from "bun:test";
import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { acceptedFeedbackRequest, consumeFeedbackOutput, isWwwFeedback } from "../src/feedback/main/feedback-service";

test("채팅에서 보고한 WWW 화면 문제를 자동 접수 대상으로 식별한다", () => {
  expect(isWwwFeedback("오른쪽 패널에 스킬 불이 안 들어와")).toBe(true);
  expect(isWwwFeedback("이 앱에서 확인 보고서가 안 떠")).toBe(true);
  expect(isWwwFeedback("채팅창에 새 답변이 안 보여")).toBe(true);
  expect(isWwwFeedback("오른쪽 패널은 잘 보여")).toBe(false);
});

test("인용·코드 예시와 프로젝트 일반 오류는 자동 수정 요청으로 접수하지 않는다", () => {
  expect(isWwwFeedback("> 오른쪽 패널에 스킬 불이 안 들어와\n인용문을 다듬어 줘")).toBe(false);
  expect(isWwwFeedback("```\n이 앱에서 보고서가 안 떠\n```\n예시를 설명해 줘")).toBe(false);
  expect(isWwwFeedback("내 프로젝트의 API가 멈춰서 로그를 봐 줘")).toBe(false);
});

test("Native가 접수한 새 요청과 같은 턴의 추가 지시를 별도 수정 요청으로 식별한다", () => {
  const input = "오른쪽 패널에 스킬 불이 안 들어와";
  const start = acceptedFeedbackRequest("turn:start", ["thread", input], { turnId: "turn" });
  const steer = (id: string, result: unknown) => acceptedFeedbackRequest("turn:steer", ["thread", "turn", input, id], result);
  const first = steer("first", { turnId: "turn" });
  const second = steer("second", { turnId: "turn" });
  expect(start).toMatchObject({ threadId: "thread", input, key: "thread:turn" });
  expect(first).toMatchObject({ threadId: "thread", input });
  expect(first).toEqual(steer("first", { turnId: "turn" }));
  expect(new Set([start?.key, first?.key, second?.key]).size).toBe(3);
  expect(steer("first", { turnId: "other-turn" })).toBeNull();
  expect(steer("first", {})).toBeNull();
});

test("원격 후보는 성공 종료 뒤에만 적용 대기 상태로 전달한다", async () => {
  const received: unknown[] = [];
  let finish!: (code: number) => void;
  const exit = new Promise<number>(resolve => { finish = resolve; });
  let streamEnded!: () => void;
  const ended = new Promise<void>(resolve => { streamEnded = resolve; });
  async function* output() {
    yield JSON.stringify({ stage: "ci" });
    yield JSON.stringify({ stage: "ready", candidateSha: "candidate" });
    streamEnded();
  }
  const pending = consumeFeedbackOutput(output(), exit, async event => { received.push(event.stage); });
  await ended;
  expect(received).toEqual(["ci"]);
  finish(0);
  await pending;
  expect(received).toEqual(["ci", "ready"]);
});

test("후보를 출력했어도 원격 프로세스가 실패하면 적용 대기로 전달하지 않는다", async () => {
  const child = spawn(process.execPath, ["-e", 'console.log(JSON.stringify({ stage: "ready" })); process.exitCode = 1;']);
  const lines = createInterface({ input: child.stdout, crlfDelay: Infinity });
  const exit = new Promise<number | null>((resolve, reject) => {
    child.once("error", reject);
    child.once("close", resolve);
  });
  const events: unknown[] = [];
  await expect(consumeFeedbackOutput(lines, exit, async event => { events.push(event); })).rejects.toThrow("완료 상태를 확인하지 못했습니다");
  expect(events).toEqual([]);
});

test("재현을 시작할 수 없는 원격 실패도 HTML 경로와 중단 상태를 전달한다", async () => {
  const blocked = { stage: "blocked", reportPath: "/repo/.www/feedback/report.html" };
  async function* output() { yield JSON.stringify(blocked); }
  const received: unknown[] = [];
  await consumeFeedbackOutput(output(), Promise.resolve(1), async event => { received.push(event); });
  expect(received).toEqual([blocked]);
});
