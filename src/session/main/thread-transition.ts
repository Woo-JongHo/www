/**
 * 전환 한 번에 속한 RPC 사건을 이전 대화와 후보로 나눠 보관한다.
 * @architecture arch.native.lifecycle
 * @implements RESP-NATIVE-LIFECYCLE
 */
import type { JsonRpcClient, RpcMessage } from "../../codex/main/rpc";
import type { SelectionRef } from "../../contracts/model/workspace";

type TransitionKind = "open" | "start" | "clear" | "reconnect";
const changedConnection = "대화 전환 중 Native 연결이 변경됐습니다. 다시 열어 주세요.";

export function createThreadTransition(
  kind: TransitionKind, candidate: string | null, active: string | null,
  selection: SelectionRef, initialClient: JsonRpcClient | null,
) {
  let previous = (kind === "open" || kind === "clear") && active !== candidate ? active : null;
  let client = initialClient;
  let error: Error | null = null;
  let bytes = 0;
  const prior: RpcMessage[] = [];
  const incoming: RpcMessage[] = [];

  function hold(source: JsonRpcClient, threadId: string, message: RpcMessage) {
    if (error || (candidate !== threadId && previous !== threadId && kind !== "start")) return;
    if (client && client !== source) {
      error = new Error(changedConnection);
      return;
    }
    client = source;
    const size = Buffer.byteLength(JSON.stringify(message), "utf8");
    if (incoming.length + prior.length >= 2000 || bytes + size > 4 * 1024 * 1024) {
      error = new Error("대화 전환 중 Native 사건이 보관 한도를 넘었습니다. 다시 열어 주세요.");
      return;
    }
    bytes += size;
    if (threadId === previous) prior.push(message);
    else incoming.push(message);
  }

  return {
    selection, hold,
    get client() { return client; },
    get error() { return error; },
    bind(source: JsonRpcClient) {
      if (client && client !== source) throw new Error(changedConnection);
      client = source;
    },
    takePrevious() {
      if (previous === null) return null;
      const threadId = previous;
      previous = null;
      return { threadId, messages: prior.splice(0) };
    },
    takeIncoming() {
      if (error) throw error;
      return incoming.splice(0);
    },
  };
}

export type ThreadTransition = ReturnType<typeof createThreadTransition>;
export type { TransitionKind };
