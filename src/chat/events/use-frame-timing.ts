/**
 * 실시간 이벤트 수신부터 React 반영 후 두 번째 화면 프레임까지의 시간을 기록한다.
 *
 * @moduleApi
 * @architecture arch.chat.workspace
 * @implements RESP-CHAT-WORKSPACE
 */
import type { NativeTimingEvent, ScopedAppEvent } from "../../shared";
import { useEffect } from "react";
import type { RefObject } from "react";
import { timingParams } from "../transcript/timing";

export const afterTwoFrames = () => new Promise<void>((resolve) =>
  requestAnimationFrame(() =>
    requestAnimationFrame(() => resolve())
  )
);

// 처리한 수신 키도 중복 표시 방지용으로 남는다. 대기 중인 키가 있을 때만 사건 기록을 찾는다.
function hasPendingReceipt(receipts: ReadonlyMap<string, number | null>) {
  for (const at of receipts.values()) if (at !== null) return true;
  return false;
}

export function useFrameTiming(
  timingReceipts : RefObject<Map<string, number | null>> ,
  events         : readonly ScopedAppEvent[]             ,
  sendEventStart : number                                ,
  chatVisible    : boolean                               ,
) {
  useEffect(() => {
    const receipts = timingReceipts.current;
    if (!Number.isFinite(sendEventStart) || !hasPendingReceipt(receipts)) return;
    const committed: { seq: number; timing: NativeTimingEvent; receivedAt: number }[] = [];
    for (const event of events) {
      if (event.historical || event.seq < sendEventStart) continue;
      const timing = timingParams(event);
      if (!timing) continue;
      const key        = timing.traceId + ":" + event.seq ;
      const receivedAt = receipts.get(key)                ;
      if (typeof receivedAt !== "number") continue;
      committed.push({ seq: event.seq, timing, receivedAt });
      receipts.set(key, null);
    }
    if (!committed.length) return;
    void afterTwoFrames().then(() => {
      if (timingReceipts.current !== receipts) return;
      const frameAt = performance.now();
      for (const { seq, timing, receivedAt } of committed) {
        if (performance.getEntriesByName("www:renderer-commit-frame").length >= 128) performance.clearMarks("www:renderer-commit-frame");
        performance.mark("www:renderer-commit-frame", { detail: {
          traceId: timing.traceId, phase: timing.phase, status: timing.status, seq,
          mainElapsedMs: timing.elapsedMs, rendererReceiveToFrameMs: frameAt - receivedAt,
          chatVisible, definition: "renderer receive to second animation frame after React commit; main clock is separate",
        } });
      }
    });
  }, [events, sendEventStart, chatVisible]);
}
