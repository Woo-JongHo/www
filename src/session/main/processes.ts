/**
 * 탭이 열었던 app-server 전체를 추적한다. 프로젝트가 바뀌어도 종료 중인 자식은 마지막 close까지 기다린다.
 * @architecture arch.native.lifecycle
 * @implements RESP-NATIVE-LIFECYCLE
 */
import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { nativeCodexEnvironment, resolveNativeCodex } from "../../codex/main/native-command";

type Child = ChildProcessWithoutNullStreams;

function launch(workspace: string) {
  return spawn(resolveNativeCodex(), ["app-server"], {
    cwd: workspace, env: nativeCodexEnvironment(), stdio: ["pipe", "pipe", "pipe"],
  });
}

export function createNativeProcesses(spawnNative: (workspace: string) => Child = launch) {
  const children = new Set<Child>();
  const stopping = new Map<Child, Promise<void>>();

  function start(workspace: string) {
    const child = spawnNative(workspace);
    children.add(child);
    child.once("close", () => children.delete(child));
    return child;
  }

  function terminate(child: Child): Promise<void> {
    const pending = stopping.get(child);
    if (pending) return pending;
    if (!children.has(child)) return Promise.resolve();
    const closed = new Promise<void>(resolveClose => {
      // exit 뒤에도 자손이 출력 파이프를 보유하면 close가 늦게 온다.
      child.once("close", () => resolveClose());
      if (child.exitCode !== null || child.signalCode !== null) return;
      const timer = setTimeout(() => { child.kill("SIGKILL"); }, 500);
      child.once("exit", () => clearTimeout(timer));
      child.once("close", () => clearTimeout(timer));
      child.kill();
    });
    stopping.set(child, closed);
    void closed.finally(() => stopping.delete(child));
    return closed;
  }

  async function drain() {
    await Promise.allSettled([...children].map(terminate).concat([...stopping.values()]));
  }

  return { start, terminate, drain };
}
