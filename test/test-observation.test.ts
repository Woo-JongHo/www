/** @verifies RESP-CHAT-MESSAGES-PROJECTION */
import { expect, test } from "bun:test";
import { createTestOutputReader, readTestOutput } from "../src/test-observation";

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
    { name: "묶음 > 하위 사례", status: "passed" },
    { name: "원장 검증", status: "failed" },
    { name: "환경 미제공", status: "skipped" },
    { name: "파일 검사", status: "todo" },
  ]);
  expect(readTestOutput("ok 1 - 이것만으로는 확인할 수 없음").cases).toEqual([]);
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
  expect(reader.observation.cases).toEqual([{ name: "기존 저장 대화 > 현재 턴을 복원한다", status: "passed" }]);
  reader.push(tap.slice(suiteMarker));
  expect(reader.finish().cases).toEqual([
    { name: "기존 저장 대화 > 현재 턴을 복원한다", status: "passed" },
    { name: "앱 재실행 > 설정 읽기 > 현재 턴을 복원한다", status: "failed" },
    { name: "별개의 검사", status: "passed" },
  ]);
});
