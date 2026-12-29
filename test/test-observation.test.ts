/** @verifies RESP-VERIFICATION-OBSERVATION */
import { expect, test } from "bun:test";
import { createTestOutputReader, groupTestCases, mergeTestObservations, readTestOutput, unobservedTestCount } from "../src/platform/model/test-observation.mts";

test("TAP 출력에 보고된 이름과 성공·실패·건너뜀·TODO를 읽는다", () => {
  const observation = readTestOutput([
    "TAP version 13",
    "1..4",
    "ok 1 - 원장 읽기 성공",
    "not ok 2 - 화면 반영 실패",
    "  ---",
    "  output: |",
    "    ok 99 - 진단 블록에 포함된 가짜 결과",
    "  ...",
    "ok 3 - 스킵 대상 # SKIP fixture 없음",
    "not ok 4 - 추후 작업 # TODO 미구현",
  ].join("\n"));
  expect(observation.cases).toEqual([
    { name: "원장 읽기 성공", status: "passed" },
    { name: "화면 반영 실패", status: "failed" },
    { name: "스킵 대상", status: "skipped" },
    { name: "추후 작업", status: "todo" },
  ]);
});

test("실행 중에는 완성된 출력 줄만 표시하고 마지막에 잘린 줄을 이어 읽는다", () => {
  const reader = createTestOutputReader();
  reader.push("TA");
  reader.push("P version 13\r\nok 1 - 정상 사례\r\nnot ok 2 - 중간");
  expect(reader.observation.cases).toEqual([{ name: "정상 사례", status: "passed" }]);
  reader.push("에 끊긴 이름");
  expect(reader.finish().cases.at(-1)).toEqual({ name: "중간에 끊긴 이름", status: "failed" });
});

test("Bun 이름과 상태를 읽고 리포터 밖의 유사 출력을 무시한다", () => {
  const observation = readTestOutput([
    "(pass) 일반 명령의 문자",
    "bun test v1.4.0 (34cbb9a40)",
    "\x1b[32m(pass)\x1b[0m 묶음 > 하위 사례 [1.23ms]",
    "(fail) 원장 검증",
    "(skip) 환경 미제공",
    "(todo) 파일 검사",
    "Ran 4 tests across 1 file. [6.00ms]",
    "(pass) 명령 종료 뒤 출력",
  ].join("\n"));
  expect(observation.cases).toEqual([
    { name: "묶음 > 하위 사례", status: "passed", suite: "묶음" },
    { name: "원장 검증", status: "failed" },
    { name: "환경 미제공", status: "skipped" },
    { name: "파일 검사", status: "todo" },
  ]);
  expect(readTestOutput("ok 1 - 이것만으로는 확인할 수 없음").cases).toEqual([]);
});

test("Bun 꼬리 요약은 집계만 복구하고 전달받지 않은 개별 결과를 만들지 않는다", () => {
  const tail = readTestOutput([
    " 92 pass",
    " 0 fail",
    " 673 expect() calls",
    "Ran 92 tests across 4 files. [15.95s]",
  ].join("\n"));
  expect(tail).toEqual({
    recognized: true,
    cases: [],
    omitted: 0,
    summary: { passed: 92, failed: 0, skipped: 0, todo: 0, total: 92 },
  });
  expect(unobservedTestCount(tail)).toBe(92);

  const detailed = readTestOutput("bun test v1.4.0\ntest/example.test.ts:\n(pass) 첫째\n(pass) 둘째\n");
  const merged = mergeTestObservations(detailed, tail);
  expect(merged?.cases.map(result => result.name)).toEqual(["첫째", "둘째"]);
  expect(merged?.summary).toEqual(tail.summary);
  expect(merged && unobservedTestCount(merged)).toBe(90);
});

test("Bun 실행에서 이미 표시한 실패를 종료 요약으로 한 번 더 세지 않는다", () => {
  const observation = readTestOutput([
    "bun test v1.4.0 (34cbb9a40)",
    "(fail) 같은 이름을 실제로 두 번 실행 [0.13ms]",
    "(fail) 같은 이름을 실제로 두 번 실행 [0.12ms]",
    "(pass) 뒤 파일의 검사",
    "2 tests failed:",
    "(fail) 같은 이름을 실제로 두 번 실행 [0.13ms]",
    "(fail) 같은 이름을 실제로 두 번 실행 [0.12ms]",
    "Ran 3 tests across 2 files. [5.00ms]",
  ].join("\n"));
  expect(observation.cases).toEqual([
    { name: "같은 이름을 실제로 두 번 실행", status: "failed" },
    { name: "같은 이름을 실제로 두 번 실행", status: "failed" },
    { name: "뒤 파일의 검사", status: "passed" },
  ]);
  expect(readTestOutput([
    "bun test v1.4.0 (34cbb9a40)",
    "1 tests failed:",
    "(fail) 종료 요약에서 처음 제공한 실패",
  ].join("\n")).cases).toEqual([{ name: "종료 요약에서 처음 제공한 실패", status: "failed" }]);
});

test("Node TAP 사례에 묶음 경로를 표시하고 묶음 판정을 사례로 집계하지 않는다", () => {
  const tap = [
    "TAP version 13",
    "# Subtest: 기존 저장 대화",
    "    # Subtest: 현재 턴을 복원한다",
    "    ok 1 - 현재 턴을 복원한다",
    "      ---",
    "      type: 'test'",
    "      ...",
    "    1..1",
    "ok 1 - 기존 저장 대화",
    "  ---",
    "  type: 'suite'",
    "  ...",
    "# Subtest: 앱 재실행",
    "    # Subtest: 설정 읽기",
    "        # Subtest: 현재 턴을 복원한다",
    "        not ok 1 - 현재 턴을 복원한다",
    "          ---",
    "          type: 'test'",
    "          ...",
    "        1..1",
    "    not ok 1 - 설정 읽기",
    "      ---",
    "      type: 'suite'",
    "      ...",
    "    1..1",
    "not ok 2 - 앱 재실행",
    "  ---",
    "  type: 'suite'",
    "  ...",
    "ok 3 - 별개의 검사",
    "1..3",
  ].join("\n");
  const reader = createTestOutputReader();
  const suiteMarker = tap.indexOf("  type: 'suite'");
  reader.push(tap.slice(0, suiteMarker));
  expect(reader.observation.cases).toEqual([{ name: "기존 저장 대화 > 현재 턴을 복원한다", status: "passed", suite: "기존 저장 대화" }]);
  reader.push(tap.slice(suiteMarker));
  expect(reader.finish().cases).toEqual([
    { name: "기존 저장 대화 > 현재 턴을 복원한다", status: "passed", suite: "기존 저장 대화" },
    { name: "앱 재실행 > 설정 읽기 > 현재 턴을 복원한다", status: "failed", suite: "앱 재실행" },
    { name: "별개의 검사", status: "passed" },
  ]);
});

test("Bun 파일 헤더가 나뉘어 도착해도 같은 명령의 대상과 네 가지 판정을 보존한다", () => {
  const reader = createTestOutputReader();
  const first = "bun test v1.4.0\ntest/test-observ";
  const middle = "ation.test.ts:\n(pass) TAP 상태\n(fail) Bun 중복\n(skip) 환경 부족\n(todo) 추가 조건\n";
  const rest = "test\\workflow-windows-command.test.ts:\n(pass) 실행 파일\n1 tests failed:\n(fail) Bun 중복\n";
  reader.push(first);
  expect(reader.observation.cases).toEqual([]);
  reader.push(middle);
  expect(groupTestCases(reader.observation.cases).map(group => group.name)).toEqual(["테스트 출력 해석"]);
  reader.push(rest);
  const observed = reader.finish();
  expect(observed).toEqual(readTestOutput(first + middle + rest));
  expect(groupTestCases(observed.cases).map(({ name, counts }) => ({ name, counts }))).toEqual([
    { name: "테스트 출력 해석", counts: { passed: 1, failed: 1, skipped: 1, todo: 1 } },
    { name: "Windows 실행 파일 선택", counts: { passed: 1, failed: 0, skipped: 0, todo: 0 } },
  ]);
});

test("TAP 부모 판정을 제외하고 파일·스위트·분류 미확인에 사례를 배정한다", () => {
  const { cases } = readTestOutput([
    "TAP version 14",
    "# Subtest: test/other.test.ts",
    "    # Subtest: 내부 스위트",
    "        ok 1 - 사례 # SKIP 현재 환경",
    "        1..1",
    "    ok 1 - 내부 스위트",
    "    1..1",
    "ok 1 - test/other.test.ts",
    "# Subtest: 이름 있는 스위트",
    "    not ok 1 - 보류 사례 # TODO 남은 작업",
    "    1..1",
    "ok 2 - 이름 있는 스위트",
    "# Subtest: 독립 사례",
    "ok 3 - 독립 사례",
    "# Subtest: /tmp/empty.test.mjs",
    "ok 4 - /tmp/empty.test.mjs",
    "  ---",
    "  type: 'test'",
    "  ...",
    "1..4",
  ].join("\n"));
  expect(cases).toEqual([
    { name: "test/other.test.ts > 내부 스위트 > 사례", status: "skipped", file: "test/other.test.ts", suite: "내부 스위트" },
    { name: "이름 있는 스위트 > 보류 사례", status: "todo", suite: "이름 있는 스위트" },
    { name: "독립 사례", status: "passed" },
    { name: "/tmp/empty.test.mjs", status: "passed", file: "/tmp/empty.test.mjs" },
  ]);
  expect(groupTestCases(cases).map(group => group.name)).toEqual(["test/other.test.ts", "이름 있는 스위트", "분류 미확인", "/tmp/empty.test.mjs"]);
});

test("보관 한도 뒤의 실패를 우선 보관하고 생략 건수를 한 번만 센다", () => {
  const successes = Array.from({ length: 10 }, (_, index) => `ok ${index + 1} - ${"가".repeat(30_000)}`);
  const failure = "실패".repeat(15_000);
  const observation = readTestOutput(["TAP version 13", ...successes, `not ok 11 - ${failure}`].join("\n"));
  const groups = groupTestCases(observation.cases);
  expect(groups.map(group => group.counts)).toEqual([{ passed: 7, failed: 1, skipped: 0, todo: 0 }]);
  expect(observation.cases.at(-1)?.name).toBe(failure);
  expect(observation.cases.length + observation.omitted).toBe(11);
});

test("긴 TAP 결과 줄을 조각과 EOF에서 한 번씩 생략하고 스위트와 진단 줄은 제외한다", () => {
  const longName = "가".repeat(40_000);
  const reader = createTestOutputReader();
  reader.push(`TAP version 13\n# Subtest: ${longName}\n    not ok 1 - ${longName.slice(0, 32_768)}`);
  expect(reader.observation.omitted).toBe(0);
  reader.push(`${longName.slice(32_768)}\n    1..1\nnot ok 1 - ${longName}\n`);
  reader.push(`ok 2 - 정상 사례\n  ---\n  output: |\n    not ok 99 - ${longName}\n  ...\nnot ok 3 - ${longName}`);
  expect(reader.finish()).toEqual({
    recognized: true,
    cases: [{ name: "정상 사례", status: "passed" }],
    omitted: 2,
  });
});

test("Bun의 긴 실패 줄을 생략해도 종료 요약에서 다시 세지 않는다", () => {
  const longName = "가".repeat(40_000);
  expect(readTestOutput([
    "bun test v1.4.0",
    "test/test-observation.test.ts:",
    `(fail) ${longName}`,
    "(pass) 정상 사례",
    "1 tests failed:",
    `(fail) ${longName}`,
  ].join("\n"))).toEqual({
    recognized: true,
    cases: [{ name: "정상 사례", status: "passed", file: "test/test-observation.test.ts" }],
    omitted: 1,
  });
});

test("연속 Bun 또는 TAP 혼합 실행에서 첫 실행 합계를 명령 전체로 표시하지 않는다", () => {
  const single = "bun test v1.4.0\n(pass) 첫 사례\n 1 pass\n 0 fail\nRan 1 test across 1 file.\n";
  for (const next of [single, "TAP version 13\nok 1 - 다음 사례\n1..1\n"]) {
    const result = readTestOutput(single + next);
    expect(result.cases).toHaveLength(2);
    expect(result.summary).toBeUndefined();
  }
});

test("실시간 출력과 완료 출력이 겹쳐도 한쪽에만 남은 실패와 같은 이름의 반복 횟수를 보존한다", () => {
  const stream = readTestOutput("bun test v1.4.0\n(pass) 하나\n(pass) 반복\n(pass) 반복\n");
  const final = readTestOutput("bun test v1.4.0\n(pass) 반복\n(fail) 마지막 실패\n 1 pass\n 1 fail\nRan 2 tests across 1 file.");
  const result = mergeTestObservations(stream, final);
  expect(result?.cases.map(item => item.name)).toEqual(["하나", "반복", "반복", "마지막 실패"]);
  expect(result?.cases.at(-1)?.status).toBe("failed");
  expect(result?.summary).toBeUndefined();
  expect(result?.partial).toBe(true);
  expect(mergeTestObservations(stream, stream)).toEqual(stream);
});
