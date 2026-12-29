/** @verifies RESP-CHAT-WORKSPACE */
import      { expect, test                       } from "bun:test"                   ;
import      { createReadingMemory                } from "../src/chat/reading/memory" ;
import      { createChatDraft                    } from "../src/chat/renderer/chat-draft"          ;
import      { blankReadingState, conversationKey } from "../src/chat/model/chat-state"          ;

test("같은 대화 ID의 초안·위치·펼침 상태를 프로젝트와 탭별로 격리한다", () => {
  const first  = createReadingMemory()                                                  ;
  const second = createReadingMemory()                                                  ;
  const key    = conversationKey("/one", "same")                                        ;
  const other  = conversationKey("/two", "same")                                        ;
  const state  = { draft: "초안", scrollTop: 127, followTail: false, newContent: true } ;
  first.save(key, state);
  const rows = first.rowMemory(key);
  rows.set("command", true);

  expect(first.restore("/one", "same")        ).toEqual(state              ) ;
  expect(first.rowMemory(key)                 ).toBe   (rows               ) ;
  expect(first.rowMemory(other).has("command")).toBe   (false              ) ;
  expect(second.rowMemory(key).has("command") ).toBe   (false              ) ;
  expect(first.restore("/two", "same")        ).toEqual(blankReadingState()) ;
  expect(second.restore("/one", "same")       ).toEqual(blankReadingState()) ;
  expect(first.hasOtherDraft(key)             ).toBe   (false              ) ;
  expect(first.hasOtherDraft(other)           ).toBe   (true               ) ;
});

test("이미지만 남은 숨은 대화는 닫기를 막고 첨부를 비우면 해제한다", () => {
  const memory = createReadingMemory()                                                                     ;
  const key    = conversationKey("/project", "old")                                                        ;
  const active = conversationKey("/project", "current")                                                    ;
  const image  = { id: "image", file: new File(["image"], "draft.png"), thumbnail: new Blob(["preview"]) } ;
  memory.save(key, { ...blankReadingState(), image: [image] });
  expect(memory.hasOtherDraft(active)).toBe(true);
  expect(memory.restore("/project", "old").image?.[0]).toBe(image);
  memory.save(key, blankReadingState());
  expect(memory.hasOtherDraft(active)).toBe(false);
});

test("새 스레드를 받으면 같은 프로젝트의 임시 초안만 지우고 전송 중 편집과 행 상태를 유지한다", () => {
  const memory              = createReadingMemory()                                                 ;
  const pending             = conversationKey("/one", null)                                         ;
  const other               = conversationKey("/two", null)                                         ;
  const rows                = memory.rowMemory(pending)                                             ;
  const revisions: number[] = []                                                                    ;
  const composer            = createChatDraft(view => revisions.push(view.promptSnapshot.revision)) ;
  memory.save(pending, { ...blankReadingState(), draft: "전송할 질문" });
  memory.save(other, { ...blankReadingState(), draft: "다른 프로젝트" });
  composer.edit("ㅎ");
  composer.edit("한글 입력");
  memory.adoptThread("/one", "new");

  expect(memory.restore("/one", null)                    )    .toEqual(blankReadingState()) ;
  expect(memory.restore("/one", "new")                   )    .toEqual(blankReadingState()) ;
  expect(memory.restore("/two", null).draft              )    .toBe   ("다른 프로젝트"    ) ;
  expect(memory.rowMemory(pending)                       )    .toBe   (rows               ) ;
  expect(memory.rowMemory(conversationKey("/one", "new"))).not.toBe   (rows               ) ;
  expect(composer.save().draft                           )    .toBe   ("한글 입력"        ) ;
  expect(revisions                                       )    .toEqual([0]                ) ;
});
