/** @verifies RESP-CHAT-WORKSPACE */
import { expect, test } from "bun:test";
import { captureNativeActivity } from "../src/diagnostics/activity";
import { openChat, type ChatProbe } from "../src/diagnostics/chat";
import { verifyEcosystem } from "../src/diagnostics/navigation";
import { waitForEvent, type ProbeContext } from "../src/diagnostics/probe";
import { afterTwoFrames } from "../src/chat/events/use-frame-timing";

test("진단은 화면마다 두 프레임을 기다리고 누락된 탐색 단계에서 멈춘다", async () => {
  const calls: string[] = [];
  class Button {
    constructor(readonly name: string) {}
    click() { calls.push(this.name); }
  }
  const entries = new Map([
    ['[data-testid="open-current-workspace"]', new Button("project")],
    ['[data-testid="chat-nav"]', new Button("chat")],
  ]);
  const globals = {
    HTMLButtonElement: Button,
    document: { querySelector: (selector: string) => entries.get(selector) ?? null },
    requestAnimationFrame(callback: FrameRequestCallback) { calls.push("frame"); callback(1); return 1; },
  };
  const descriptors = Object.getOwnPropertyDescriptors(globalThis);
  try {
    Object.assign(globalThis, globals);
    await openChat(afterTwoFrames);
    expect(calls).toEqual(["project", "frame", "frame", "chat", "frame", "frame"]);
    const api = { workspace: async () => ({}), events: async () => [{ method: "ready", seq: 2 }] } as unknown as ProbeContext["api"];
    expect((await waitForEvent(api, "ready")).seq).toBe(2);
    await expect(waitForEvent(api, "absent", 0)).rejects.toThrow("absent");
    await expect(verifyEcosystem(afterTwoFrames, {} as ChatProbe)).rejects.toThrow("ecosystem navigation");
    const context = { api, initial: true, afterTwoFrames, openActivity: () => calls.push("activity"), onError: (message: string) => { throw Error(message); } };
    await expect(captureNativeActivity(context, {} as HTMLTextAreaElement,
      new Button("navigation") as unknown as HTMLButtonElement)).rejects.toThrow("detail monitor control");
    expect(calls.slice(-2)).toEqual(["navigation", "activity"]);
  } finally {
    for (const key of Object.keys(globals)) {
      if (descriptors[key]) Object.defineProperty(globalThis, key, descriptors[key]);
      else Reflect.deleteProperty(globalThis, key);
    }
  }
});
