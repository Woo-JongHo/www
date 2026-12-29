/**
 * 탭의 연결 시도와 app-server 수명을 관리한다. 선택을 바꾸면 이전 자식의 사건은 전달하지 않는다.
 * @architecture arch.native.lifecycle
 * @implements RESP-NATIVE-LIFECYCLE
 */
import type { ChildProcessWithoutNullStreams } from "node:child_process";
import { JsonRpcClient, type RpcMessage } from "../../codex/main/rpc";
import type { TransportState } from "../../contracts/model/events";
import type { NativeTimingTrace } from "./native-timing";
import { createNativeProcesses } from "./processes";

interface ConnectionOptions {
  appVersion: string;
  activeProject(): Promise<{ workspace: string }>;
  spawnNative?(workspace: string): ChildProcessWithoutNullStreams;
  starting(): void;
  ready(client: JsonRpcClient, generation: number): void;
  closed(client: JsonRpcClient, error: Error): void;
  failed(): void;
  diagnostic(method: "transport/stderr" | "transport/error", params: { text: string } | { message: string }): void;
  message(client: JsonRpcClient, message: RpcMessage): void;
}

export function createNativeConnection(options: ConnectionOptions) {
  const processes = createNativeProcesses(options.spawnNative);
  let current: { child: ChildProcessWithoutNullStreams; client: JsonRpcClient } | null = null;
  let connecting: Promise<JsonRpcClient> | null = null;
  let transport: TransportState = "disconnected";
  let generation = 0;
  let projectEpoch = 0;
  let stopped = false;

  async function connect(trace?: NativeTimingTrace): Promise<JsonRpcClient> {
    trace?.mark("connect", "started");
    const epoch = projectEpoch;
    try {
      if (stopped) throw new Error("앱 종료 중");
      const { workspace } = await options.activeProject();
      if (epoch !== projectEpoch) throw new Error("이전 프로젝트 연결 취소");
      const client = await connectNative(workspace, trace);
      if (current?.client !== client) throw new Error("Native 연결이 종료됐습니다.");
      trace?.mark("connect", "completed");
      return client;
    } catch (error) {
      trace?.mark("connect", "failed");
      throw error;
    }
  }

  function connectNative(workspace: string, trace?: NativeTimingTrace): Promise<JsonRpcClient> {
    if (current && transport === "connected") return Promise.resolve(current.client);
    if (connecting) return connecting;
    options.starting();
    generation++;
    transport = "disconnected";
    const child = processes.start(workspace);
    const client = new JsonRpcClient(child);
    current = { child, client };
    const owns = () => current?.client === client;

    client.once("closed", (error: Error) => {
      if (!owns()) return;
      current = null;
      connecting = null;
      transport = "closed";
      options.closed(client, error);
    });
    client.on("stderr", (text: string) => { if (owns()) options.diagnostic("transport/stderr", { text }); });
    client.on("protocolError", (message: string) => { if (owns()) options.diagnostic("transport/error", { message }); });
    client.on("message", (message: RpcMessage) => { if (owns()) options.message(client, message); });

    trace?.mark("initialize", "started");
    const pending = client.request("initialize", {
      clientInfo: { name: "www", title: "WWW", version: options.appVersion },
      capabilities: { experimentalApi: true },
    }).then(() => {
      if (!owns()) throw new Error("이전 프로젝트 연결 취소");
      client.notify("initialized", {});
      trace?.mark("initialize", "completed");
      transport = "connected";
      options.ready(client, generation);
      return client;
    }).catch((error: unknown) => {
      trace?.mark("initialize", "failed");
      if (owns()) {
        current = null;
        transport = "error";
        void processes.terminate(child);
        options.failed();
      }
      throw error;
    }).finally(() => { if (connecting === pending) connecting = null; });
    connecting = pending;
    return pending;
  }

  function reset() {
    projectEpoch++;
    const previous = current;
    current = null;
    connecting = null;
    transport = "disconnected";
    if (previous) void processes.terminate(previous.child);
  }

  return {
    connect, reset,
    get generation() { return generation; },
    get transport() { return transport; },
    get client() { return transport === "connected" && current ? current.client : null; },
    terminate(client: JsonRpcClient) {
      if (current?.client === client) void processes.terminate(current.child);
    },
    stop() {
      stopped = true;
      reset();
      return processes.drain();
    },
  };
}
