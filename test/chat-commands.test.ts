/** @verifies RESP-CHAT-WORKSPACE */
import      { expect, test } from "bun:test"                          ;
import      { sideContext  } from "../src/chat/commands/side-context" ;
import type { Block        } from "../src/chat/model/projection"                 ;

function answer(text: string, streaming = false, threadId = "a"): Block {
  return { kind: "answer", id: text, turnId: "turn", threadId, text, streaming };
}

test("사이드 질문은 같은 대화의 확정된 질문과 답변만 원래 순서대로 사용한다", () => {
  const user = { kind: "user", id: "u", turnId: "turn", threadId: "a", text: "질문", state: "accepted", error: null } as const;
  expect(sideContext([
    user,
    answer("이전 대화", false, "b"),
    answer("작성 중", true),
    { ...user, state: "failed" },
    answer("  "),
    answer("응답"),
  ], "a")).toEqual([
    { role: "user", text: "질문" },
    { role: "assistant", text: "응답" },
  ]);
});

test("사이드 질문은 발화별 2천 자, 최근 여덟 건으로 제한한다", () => {
  const blocks = Array.from({ length: 9 }, (_, index) => answer(String(index).repeat(2001)));
  expect(sideContext(blocks, "a").map(item => item.text)).toEqual(
    Array.from("12345678", digit => digit.repeat(2000)),
  );
});
