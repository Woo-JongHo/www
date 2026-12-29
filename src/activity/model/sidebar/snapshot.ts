/**
 * @architecture arch.chat.activity.catalog
 * @implements RESP-CHAT-ACTIVITY-CATALOG
 */
import type { AppEvent } from "../../../contracts/model/events";

export function orderedEvents(events: readonly AppEvent[]): AppEvent[] {
  const unique = new Map<number, AppEvent>();
  for (const event of events) if (!unique.has(event.seq)) unique.set(event.seq, event);
  return [...unique.values()].sort((left, right) => left.seq - right.seq);
}

export interface ActivitySnapshotBatch {
  snapshot : AppEvent[] ;
  live     : AppEvent[] ;
}

/** snapshot 요청 중 도착한 live 사건을 같은 seq 경계에서 합치기 위한 renderer 전용 큐다. */
export class ActivitySnapshotBoundary {
  private generation = 0;
  private pending: number | null = null;
  private queued: AppEvent[] = [];

  begin(): number {
    const token = ++this.generation;
    this.pending = token;
    return token;
  }

  queue(event: AppEvent): boolean {
    if (this.pending === null) return false;
    this.queued.push(event);
    return true;
  }

  complete(token: number, snapshot: readonly AppEvent[], live: readonly AppEvent[] = []): ActivitySnapshotBatch | null {
    if (token !== this.pending) return null;
    const batch = { snapshot: [...snapshot], live: orderedEvents([...this.queued, ...live]) };
    this.pending = null;
    this.queued = [];
    return batch;
  }

  fail(token: number, live: readonly AppEvent[] = []): ActivitySnapshotBatch | null {
    return this.complete(token, [], live);
  }

  cancel(token: number): void {
    if (token !== this.pending) return;
    this.pending = null;
    this.queued = [];
  }
}
