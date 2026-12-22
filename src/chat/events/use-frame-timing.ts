/**
 * 실시간 이벤트 수신부터 React 반영 후 두 번째 화면 프레임까지의 시간을 기록한다.
 *
 * @architecture arch.chat.workspace
 * @implements RESP-CHAT-WORKSPACE
 */
import { useEffect } from "react";
import type { RefObject } from "react";
import type { NativeTimingEvent, ScopedAppEvent } from "../../shared";
import type { WorkspaceView } from "../../workspace/sidebar/navigation";
import { timingParams } from "../transcript/timing";

export const afterTwoFrames = () => new Promise<void>((resolve) =>
  requestAnimationFrame(() =>
    requestAnimationFrame(() => resolve())
  )
);

export function useFrameTiming(
  timingReceipts : RefObject<Map<string, number | null>> ,
  events         : readonly ScopedAppEvent[]             ,
  sendEventStart : number                                ,
  view           : WorkspaceView                         ,
) {
  useEffect(() => {
    const receipts = timingReceipts.current;
    if (!receipts.size || !Number.isFinite(sendEventStart)) return;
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
          chatVisible: view === "chat", definition: "renderer receive to second animation frame after React commit; main clock is separate",
        } });
      }
    });
  }, [events, sendEventStart, view]);
}
