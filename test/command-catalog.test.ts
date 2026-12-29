/** @verifies RESP-CHAT-SESSIONS-READING */
import { test, expect } from "bun:test";
import { slashCommand, slashOptionsFor } from "../src/chat/model/commands";
test("자동완성 순서, 실행 중 허용 명령, 인자와 단어 경계를 보존한다", () => {
  expect(slashOptionsFor("/", false)).toEqual(["/model", "/compact", "/btw", "/goal", "/theme"]);
  expect(slashOptionsFor("/", true)).toEqual(["/btw"]);
  expect(slashOptionsFor("/g", false)).toEqual(["/goal"]);
  expect(slashOptionsFor("/btw ", false)).toEqual([]);
  for (const option of slashOptionsFor("/", false)) expect(option.slice(1)).toBe(slashCommand(option) ?? "");
  expect(slashCommand(" /goal\n완료 ")).toBe("goal");
  expect(slashCommand("/model arg")).toBeNull();
  expect(slashCommand("/btwx")).toBeNull();
});
