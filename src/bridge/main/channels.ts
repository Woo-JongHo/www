/**
 * 탭별 IPC 등록과 호출 전후의 상태 알림을 한 곳에서 관리한다.
 * @moduleApi
 * @architecture arch.native.lifecycle
 * @implements RESP-NATIVE-LIFECYCLE
 */
type Handler = (_event: unknown, ...args: unknown[]) => unknown;
export type RegisterChannel = (channel: string, handler: Handler) => void;

export function createSessionChannels(stopping: () => boolean, changed: () => void) {
  const handlers = new Map<string, Handler>();
  const handle: RegisterChannel = (channel, handler) => { handlers.set(channel, handler); };

  async function invoke(channel: string, args: unknown[]): Promise<unknown> {
    if (stopping()) throw new Error("대화 탭을 닫고 있습니다.");
    const handler = handlers.get(channel);
    if (!handler) throw new Error("지원하지 않는 세션 요청입니다.");
    try {
      const pending = handler(undefined, ...args);
      changed();
      return await pending;
    } finally { changed(); }
  }

  return { handle, invoke };
}
