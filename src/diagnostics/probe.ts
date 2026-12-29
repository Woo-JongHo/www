/**
 * 화면 검증에서 공유하는 관측·입력 경계와 시작 옵션.
 * @architecture arch.chat.workspace
 * @implements RESP-CHAT-WORKSPACE
 */
import type { AppEvent } from "../contracts/model/events";
import type { WwwApi } from "../shared";

export type ProbeOptions = Awaited<ReturnType<WwwApi["probeReady"]>>;
export type FrameWait = () => Promise<void>;

export interface ProbeContext {
  api            : WwwApi    ;
  initial        : boolean   ;
  afterTwoFrames : FrameWait ;
  openActivity(): void;
  onError(message: string): void;
}

export function readEvents(api: WwwApi) {
  return api.workspace().then(selected => api.events(selected));
}

/** 기존 기록까지 검색하므로 같은 이벤트가 반복되면 호출부에서 순번을 별도로 확인한다. */
export const waitForEvent = async (api: WwwApi, method: string, timeoutMs = 15000): Promise<AppEvent> => {
  const deadline = performance.now() + timeoutMs;
  while (performance.now() < deadline) {
    const event = (await readEvents(api)).find((entry) => entry.method === method);
    if (event) return event;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error(`Probe timed out waiting for ${method}`);
};

/** React가 입력값 변경을 감지하도록 브라우저의 기본 setter로 값을 바꾼 뒤 input 이벤트를 보낸다. */
export function setTextareaValue(textarea: HTMLTextAreaElement, value: string): void {
  const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set;
  setter?.call(textarea, value);
  textarea.dispatchEvent(new Event("input", { bubbles: true }));
}
