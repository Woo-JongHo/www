/**
 * @architecture arch.chat.activity.catalog
 * @implements RESP-CHAT-ACTIVITY-CATALOG
 */
interface HookLifecycle {
  seq: number;
  turnId: string;
  startedAt: number | null;
  started: boolean;
  completed: boolean;
  historical: boolean;
}

interface ActivityDedupeIndex {
  buckets : Set<string>[] ;
  size    : number        ;
}

export interface ActivityLifecycleState {
  dedupe         : ActivityDedupeIndex;
  hookLifecycles : Map<string, HookLifecycle>[];
}

// 해시는 버킷을 고르는 데만 쓴다. 중복 판정은 버킷 안의 실제 문자열을 비교하므로 확률적 누락이 없다.
// 각 업데이트는 바뀐 버킷만 복사해 React 이전 state를 변경하지 않는다.
const DEDUPE_BUCKETS = 64;

function newDedupeIndex(): ActivityDedupeIndex {
  return { buckets: Array.from({ length: DEDUPE_BUCKETS }, () => new Set<string>()), size: 0 };
}

function dedupeBucket(key: string): number {
  let hash = 0x811c9dc5;
  for (let index = 0; index < key.length; index += 1) {
    hash = Math.imul(hash ^ key.charCodeAt(index), 0x01000193) >>> 0;
  }
  return hash % DEDUPE_BUCKETS;
}

export function createActivityLifecycle(): ActivityLifecycleState {
  return {
    dedupe: newDedupeIndex(),
    hookLifecycles: Array.from({ length: DEDUPE_BUCKETS }, () => new Map()),
  };
}

/** 한 배치가 변경하는 버킷만 복제하고 연결 세대가 바뀌면 실행 이력을 초기화한다. */
export function beginActivityLifecycle(current: ActivityLifecycleState) {
  const state = { dedupe: current.dedupe, hookLifecycles: current.hookLifecycles };
  let dedupeWritable = false;
  let dedupeFresh = false;
  const copiedBuckets = new Set<number>();
  const copiedLifecycleBuckets = new Set<number>();
  const resetDedupe = () => {
    Object.assign(state, createActivityLifecycle());
    dedupeWritable = true;
    dedupeFresh = true;
    copiedBuckets.clear();
    copiedLifecycleBuckets.clear();
  };
  const remember = (key: string): boolean => {
    const index = dedupeBucket(key);
    if (state.dedupe.buckets[index]!.has(key)) return false;
    if (!dedupeWritable) {
      state.dedupe = { buckets: [...state.dedupe.buckets], size: state.dedupe.size };
      dedupeWritable = true;
    }
    if (!dedupeFresh && !copiedBuckets.has(index)) {
      state.dedupe.buckets[index] = new Set(state.dedupe.buckets[index]);
      copiedBuckets.add(index);
    }
    state.dedupe.buckets[index]!.add(key);
    state.dedupe.size += 1;
    return true;
  };
  const writeHookLifecycle = (index: number, key: string, lifecycle: HookLifecycle): void => {
    if (state.hookLifecycles === current.hookLifecycles) state.hookLifecycles = [...state.hookLifecycles];
    if (!copiedLifecycleBuckets.has(index)) {
      state.hookLifecycles[index] = new Map(state.hookLifecycles[index]);
      copiedLifecycleBuckets.add(index);
    }
    state.hookLifecycles[index]!.set(key, lifecycle);
  };
  // handler ID는 재사용된다. 다른 turn의 첫 시작은 개별 Hook 완료 없이도 새 실행의 근거다.
  // 같은 turn에서 metadata가 완전히 같은 완료→시작은 재전송과 새 호출을 구분할 수 없다.
  // 완료 선관측은 활성 Hook과 별도로 보존하고, 복원은 이미 관측한 live 실행을 되감지 않는다.
  const hookLifecycle = (key: string, run: Record<string, unknown>, turnId: string, started: boolean, historical: boolean, seq: number): boolean => {
    const index = dedupeBucket(key);
    const previous = state.hookLifecycles[index]!.get(key);
    if (previous && seq <= previous.seq) return false;
    const retiredTurn = (id: string) => JSON.stringify(["retired-hook-turn", key, id]);
    if (previous && turnId) {
      const retiredKey = retiredTurn(turnId);
      if (state.dedupe.buckets[dedupeBucket(retiredKey)]!.has(retiredKey)) return false;
    }
    const rawTime = run.startedAt;
    const parsedTime = typeof rawTime === "number" ? rawTime : typeof rawTime === "string" ? Date.parse(rawTime) : NaN;
    const startedAt = Number.isFinite(parsedTime) ? parsedTime : null;
    const timeOrder = startedAt !== null && previous && previous.startedAt !== null
      ? Math.sign(startedAt - previous.startedAt) : 0;
    const newerStart = timeOrder > 0;
    const otherTurn = previous !== undefined && !!turnId && !!previous.turnId && turnId !== previous.turnId;
    if (previous) {
      if ((historical && !previous.historical) || timeOrder < 0) return false;
      if (otherTurn) {
        // 같은 handler의 버킷에 정확한 turn key를 두되 활성 상태를 완료로 덮어쓰지 않는다.
        const completionKey = JSON.stringify(["completed-hook-turn", key, turnId]);
        const completion = state.hookLifecycles[index]!.get(completionKey);
        if (started) {
          if (completion && ((historical && !completion.historical) || !(startedAt !== null && completion.startedAt !== null && startedAt > completion.startedAt))) return false;
        } else if (!newerStart) {
          if (!completion || !(historical && !completion.historical) && startedAt !== null && (completion.startedAt === null || startedAt > completion.startedAt)) {
            writeHookLifecycle(index, completionKey, { seq, turnId, startedAt, started: false, completed: true, historical });
          }
          return false;
        }
      } else if (started && !newerStart) return false;
    }
    if (otherTurn) remember(retiredTurn(previous.turnId));
    writeHookLifecycle(index, key, {
      seq,
      turnId: turnId || previous?.turnId || "",
      startedAt: startedAt ?? previous?.startedAt ?? null,
      started: started || (!newerStart && previous?.started === true),
      completed: !started,
      historical,
    });
    remember(key);
    return started;
  };
  return { state, resetDedupe, remember, hookLifecycle };
}
