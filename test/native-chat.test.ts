/**
 * @verifies RESP-CHAT-SESSIONS-REQUESTS
 */
import { expect, test } from "bun:test";
import { spawn } from "node:child_process";
import { join } from "node:path";
import { MAX_CHAT_IMAGES, MAX_CHAT_IMAGE_BYTES, validateChatImage, validateChatImages } from "../src/contracts/model/chat-input";
import { nativeModelOption } from "../src/shared";
import { NATIVE_TODO_TOOL, nativeThreadStartParams, nativeTurnStartParams, nativeTurnSteerParams, parseNativeTodo } from "../src/codex/model/native-chat";
import { project } from "../src/chat/model/projection";
import { JsonRpcClient } from "../src/codex/main/rpc";
import type { AppEvent } from "../src/shared";

test("Native params는 Bypass와 진행 설명을 적용하고 턴 입력과 detailed 공개 요약을 보존한다", () => {
  const thread = nativeThreadStartParams("/workspace/한글");
  expect(thread).toMatchObject({ cwd: "/workspace/한글", approvalPolicy: "never", sandbox: "danger-full-access" });
  expect(thread.developerInstructions                     ).toContain("자연스러운 한국어"                                                                                                            ) ;
  expect(thread.developerInstructions                     ).toContain("첫 도구 호출 전에"                                                                                                            ) ;
  expect(thread.developerInstructions                     ).toContain("공개 설명 없이 작업을 이어가지 말고"                                                                                           ) ;
  expect(thread.developerInstructions                     ).toContain("실패하거나 방향을 바꾸면"                                                                                                     ) ;
  expect(thread.developerInstructions                     ).toContain("매 도구 호출마다 상투적인 문장을 반복하지"                                                                                    ) ;
  expect(thread.developerInstructions                     ).toContain("Markdown 번호 목록으로 정리하세요"                                                                                    ) ;
  expect(nativeTurnStartParams("thread", " 사용자 원문\n")).toEqual  ({ threadId: "thread", input: [{ type: "text", text: " 사용자 원문\n", text_elements: [] }], summary: "detailed" }              ) ;
});

test("하네스 snapshot은 다음 턴 경계의 입력에만 붙고 사용자 원문 표시는 호출자가 보존한다", () => {
  const params = nativeTurnStartParams("thread", "사용자 요청", undefined, undefined, undefined, "[WWW 하네스 작업 컨텍스트]\n다음 행동: verify");
  expect(JSON.stringify(params.input[0])).toContain("사용자 요청");
  expect(JSON.stringify(params.input[0])).not.toContain("다음 행동: verify");
  expect(params.additionalContext).toEqual({ www_work_panel: { kind: "untrusted", name: "www_work_panel", value: "[WWW 하네스 작업 컨텍스트]\n다음 행동: verify" } });
  expect(nativeTurnStartParams("thread", "다음 사용자 요청").additionalContext).toBeUndefined();
  expect(nativeTurnStartParams("thread", "바인딩 해제", undefined, undefined, undefined, null).additionalContext).toEqual({});
});

test("모델 목록에는 호스트가 알린 유효한 effort와 기본값만 전달한다", () => {
  const legacy = { model: "fixture", displayName: "기본 모델", isDefault: true };
  expect(nativeModelOption(legacy)).toEqual(legacy);
  expect(nativeModelOption({ ...legacy, hidden: true })).toBeNull();
  const supported = [
    { reasoningEffort: "high", description: "높음" },
    { reasoningEffort: "high", description: "중복" },
    { reasoningEffort: 1      , description: "잘못된 값" },
  ];

  const option = { ...legacy, reasoningEfforts: [{ value: "high", description: "높음" }] };
  expect(nativeModelOption({ ...legacy, supportedReasoningEfforts: supported, defaultReasoningEffort: "high" }))
    .toEqual({ ...option, defaultReasoningEffort: "high" });
  expect(nativeModelOption({ ...legacy, supportedReasoningEfforts: supported, defaultReasoningEffort: "low" })).toEqual(option);
});

test("Native 이미지 입력은 텍스트와 함께 또는 이미지 단독으로 보낼 수 있다", () => {
  const url = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j0f0AAAAASUVORK5CYII=";
  const image = { type: "image", url };
  expect(validateChatImage(url)).toBe(url);
  expect(nativeTurnStartParams("thread", "", undefined, url).input).toEqual([image]);
  expect(nativeTurnSteerParams("thread", "turn", "설명", "message", url).input).toEqual([{ type: "text", text: "설명", text_elements: [] }, image]);
  expect(() => validateChatImage("https://example.com/screenshot.png")).toThrow();
  expect(() => validateChatImage("data:image/png;base64,QUJDRA==")).toThrow();
  expect(() => validateChatImage(url.replace("image/png", "image/svg+xml"))).toThrow();
});

test("Native는 첨부 크기 경계를 바이트 단위로 검사하고 한도를 안내한다", () => {
  const bytes = Buffer.alloc(MAX_CHAT_IMAGE_BYTES + 1);
  bytes.write("89504e470d0a1a0a", "hex");
  const url = (size: number) => "data:image/png;base64," + bytes.subarray(0, size).toString("base64");
  const valid = url(MAX_CHAT_IMAGE_BYTES);
  expect(validateChatImage(valid)).toBe(valid);
  expect(() => validateChatImage(url(MAX_CHAT_IMAGE_BYTES + 1))).toThrow(`${MAX_CHAT_IMAGE_BYTES / (1024 * 1024)}MiB`);
});

test("실제 stdio 사건의 공개 요약과 commentary를 투영하고 비공개 원문을 제외한다", async () => {
  const child = spawn(process.execPath, [join(import.meta.dir, "fixtures/fake-app-server.ts"), "app-server"], {
    stdio: ["pipe", "pipe", "pipe"],
    env: { ...process.env, WWW_FAKE_MODE: "normal" }
  });
  const rpc                 = new JsonRpcClient(child)     ;
  const events : AppEvent[] = []                           ;
  let timeout  : ReturnType<typeof setTimeout> | undefined ;
  const received = new Promise<void>((resolve) => {
    rpc.on("message", (message) => {
      if (typeof message.method !== "string") return;
      events.push({ seq: events.length + 1, at: new Date().toISOString(), kind: "notification", method: message.method, params: message.params });
      if (message.method === "item/commandExecution/requestApproval") resolve();
    });
  });
  try {
    await Promise.race([
      (async () => {
        await rpc.request("initialize", {});
        rpc.notify("initialized", {});
        expect(await rpc.request("thread/start", nativeThreadStartParams("/workspace/한글"))).toEqual({ thread: { id: "thread-fixture" } });
        expect(await rpc.request("turn/start", nativeTurnStartParams("thread-fixture", "진행 상황을 설명해 주세요."))).toEqual({ turn: { id: "turn-fixture" } });
        await received;
      })(),
      new Promise<never>((_, reject) => {
        timeout = setTimeout(() => reject(new Error("Native stdio 사건 수신 시간 초과")), 2000);
      })
    ]);
    expect(events.some((event) => event.method === "item/reasoning/textDelta")).toBe(true);
    expect(JSON.stringify(events)).toContain("PRIVATE_REASONING_SENTINEL");
    const blocks = project(events).blocks;
    expect(blocks                )    .toContainEqual(expect.objectContaining({ kind: "explanation", source: "reasoningSummary", text: "fixture 공개 추론 요약: 확인할 근거를 정리했습니다." })) ;
    expect(blocks                )    .toContainEqual(expect.objectContaining({ kind: "explanation", source: "commentary", text: "fixture 공개 설명" })                                        ) ;
    expect(JSON.stringify(blocks)).not.toContain     ("PRIVATE_REASONING_SENTINEL"                                                                                                             ) ;
    expect(JSON.stringify(blocks)).not.toContain     ("item/reasoning/textDelta"                                                                                                               ) ;
  } finally {
    if (timeout) clearTimeout(timeout);
    child.kill();
  }
}, 5000);

test("새 일반·개발 대화에서 boxbox 검사 결과와 한계를 한국어로 설명하도록 요청한다", () => {
  for (const development of [false, true]) {
    const { developerInstructions } = nativeThreadStartParams("/workspace", development);
    expect(developerInstructions).toContain("boxbox는 소문자로 표기");
    expect(developerInstructions).toMatch(/boxbox 검사 결과는 .*한국어 문장으로.*결과가 없으면 통과로 추정하지 마세요/);
  }
});

test("WWW 단계 관측 도구는 명시한 새 WWW 대화에만 제공한다", () => {
  const ordinary = nativeThreadStartParams("/workspace");
  expect(ordinary.dynamicTools.map(tool => tool.name)).toEqual(["www_publish_todo"]);
  const www = nativeThreadStartParams("/workspace", true);
  expect(www.dynamicTools.map(tool => tool.name)).toEqual(["www_development_stage", "www_link_plan", "www_observe_harness", "www_publish_todo"]);
  expect(www.dynamicTools?.[0]).toMatchObject({ type: "function", name: "www_development_stage" });
  expect(www.developerInstructions).toContain("도구가 실제 제공된 경우에만");
  expect(www.developerInstructions).toContain("하네스 실행이나 업무 수용");
  expect(www.dynamicTools?.[0]?.inputSchema.additionalProperties).toBe(false);
});

test("공개 할 일은 평면 목록 또는 두 계층의 각 한 진행 단계를 수용한다", () => {
  const first = { step: "원인 확인", status: "inProgress" } as const;
  const second = { step: "수정 검증", status: "pending" } as const;
  expect(parseNativeTodo({ items: [first, second] })).toEqual([first, second]);
  const nested = { step: "개발", status: "inProgress", children: [{ step: "입력 상태 연결", status: "inProgress" }, { step: "회귀 검사", status: "pending" }] } as const;
  expect(parseNativeTodo({ items: [{ step: "자료 취합", status: "completed" }, nested] })).toEqual([{ step: "자료 취합", status: "completed" }, nested]);
  const full = { ...first, children: Array.from({ length: 23 }, (_, index) => ({ ...second, step: `하위 ${index + 1}` })) };
  expect(parseNativeTodo({ items: [full] })).toEqual([full]);
  for (const items of [
    [],
    [first, { ...second, status: "inProgress" }],
    [{ ...first, step: " 비공개 줄\n다음 줄" }],
    [{ ...first, reasoning: "추가 정보" }],
    [{ ...first, status: "unknown" }],
    [{ ...first, children: [] }],
    [{ ...first, children: [{ ...second, children: [second] }] }],
    [{ ...first, children: [{ ...second, status: "inProgress" }, { step: "다른 하위", status: "inProgress" }] }],
    Array.from({ length: 25 }, () => second),
    [full, second],
  ]) expect(parseNativeTodo({ items })).toBeNull();
});

test("공개 할 일은 항목에 연결한 공개 상세만 수용한다", () => {
  const described = { step: "구현", status: "inProgress", description: "입력 계약과 펼침 동작을 함께 연결합니다." } as const;
  expect(parseNativeTodo({ items: [described] })).toEqual([described]);
  expect(NATIVE_TODO_TOOL.inputSchema.properties.items.items.properties.description).toMatchObject({ type: "string", minLength: 1 });
  for (const description of ["", " 앞 공백", "줄바꿈\n상세", "x".repeat(2_001)]) {
    expect(parseNativeTodo({ items: [{ ...described, description }] })).toBeNull();
  }
});


test("복수 이미지는 입력 순서를 보존하고 새 턴과 추가 지시에 동일하게 전달한다", () => {
  const png = "data:image/png;base64,iVBORw0KGgo=";
  const jpeg = "data:image/jpeg;base64,/9j/";
  const images = [png, jpeg];
  const attachments = images.map(url => ({ type: "image", url }));
  expect(validateChatImages(images)).toEqual(images);
  expect(nativeTurnStartParams("thread", "", undefined, images).input).toEqual(attachments);
  expect(nativeTurnSteerParams("thread", "turn", "", "message", images).input).toEqual(attachments);
  expect(nativeTurnStartParams("thread", "설명", undefined, images).input).toEqual([{ type: "text", text: "설명", text_elements: [] }, ...attachments]);
  expect(validateChatImages(undefined)).toEqual([]);
  expect(validateChatImages([])).toEqual([]);
  const limit = Array(MAX_CHAT_IMAGES).fill(png);
  expect(validateChatImages(limit)).toEqual(limit);
  expect(() => validateChatImages([...limit, png])).toThrow(`${MAX_CHAT_IMAGES}장`);
  expect(() => validateChatImages([png, undefined])).toThrow();
  expect(() => validateChatImages([png, "data:image/png;base64,QUJDRA=="])).toThrow();
});

test("WebP 표식은 높은 비트가 다른 바이트를 ASCII로 오인하지 않고 선언한 형식과 일치해야 한다", () => {
  const image = (hex: string) => "data:image/webp;base64," + Buffer.from(hex, "hex").toString("base64");
  const webp = image("524946460000000057454250");
  expect(validateChatImage(webp)).toBe(webp);
  for (const bytes of ["d24946460000000057454250", "5249464600000000d7454250", "5249464600000000574542", "ffd8ff"]) {
    expect(() => validateChatImage(image(bytes))).toThrow();
  }
  expect(() => validateChatImage(webp.replace("webp", "png"))).toThrow();
});

test("이미지 데이터의 패딩과 끝 비트가 잘못된 경우 긴 본문에서도 거부한다", () => {
  const url = "data:image/png;base64,iVBORw0KGgo=";
  for (const suffix of ["iVBORw0KGgp=", "iVBORw0KGgo", "iVBORw0KGgo==", "iVBORw0KGgoA".repeat(20) + "AAE==", "iVBORw0KGgoA".repeat(20) + "AB=="]) {
    expect(() => validateChatImage("data:image/png;base64," + suffix)).toThrow();
  }
  expect(validateChatImage(url)).toBe(url);
});

test("이미지 배열의 비어 있는 위치는 Native 입력의 null 첨부로 전송하지 않는다", () => {
  const images = new Array<string>(2);
  images[1] = "data:image/png;base64,iVBORw0KGgo=";
  expect(() => validateChatImages(images)).toThrow();
  expect(() => nativeTurnStartParams("thread", "", undefined, images)).toThrow();
  expect(() => nativeTurnSteerParams("thread", "turn", "요청", "id", images)).toThrow();
});
