import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { project, type Block } from "../../../src/projection";
import { mergeRetainedEvents, type AppEvent, type RpcId } from "../../../src/shared";
import { comparisonApi } from "./bridge";

function TranscriptRow({ block, decide, pending }: {
  block: Block;
  decide(id: RpcId, decision: "accept" | "decline", approvalToken: string): void;
  pending: boolean;
}) {
  switch (block.kind) {
    case "user":
      return <article><strong>내 질문</strong><p>{block.text}</p>{block.error && <p>{block.error}</p>}</article>;
    case "answer":
      return <article><strong>Codex 답변</strong><p>{block.text}</p></article>;
    case "explanation":
      return <article><strong>공개 작업 설명</strong><p>{block.text}</p></article>;
    case "command":
      return <details><summary>{block.command} · {block.exitCode ?? "종료 코드 미확인"}</summary><pre>{block.output}</pre></details>;
    case "files":
      return <article><strong>파일 변경</strong><ul>{block.changes.map(change => <li key={change.path}>{change.path}</li>)}</ul></article>;
    case "approval": {
      const token = block.approvalToken;
      return <article aria-label="승인 요청"><p>{block.summary}</p>{block.open && token && <div>
        <button type="button" disabled={pending} onClick={() => decide(block.requestId, "accept", token)}>허용</button>
        <button type="button" disabled={pending} onClick={() => decide(block.requestId, "decline", token)}>거절</button>
      </div>}</article>;
    }
  }
}

function projectConnections(events: readonly AppEvent[]) {
  const groups = new Map<number, AppEvent[]>();
  for (const event of events) {
    if (!("connectionGeneration" in event) || typeof event.connectionGeneration !== "number") continue;
    const generation = event.connectionGeneration;

    const group = groups.get(generation);
    if (group) group.push(event);
    else groups.set(generation, [event]);
  }
  return [...groups].sort(([a], [b]) => a - b).map(([generation, group]) => ({
    generation,
    projection: project(group.sort((a, b) => a.seq - b.seq)),
  }));
}

function Comparison() {
  const [events, setEvents] = useState<readonly AppEvent[]>([]);
  const [workspace, setWorkspace] = useState("");
  const [thread, setThread] = useState<string | null>(null);

  const [draft, setDraft] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [ready, setReady] = useState(false);

  const locked = useRef(false);

  const connectionVersion = useRef(0);

  const connections = useMemo(() => projectConnections(events), [events]);

  const active = connections.at(-1);

  const projection = active?.projection ?? project([]);

  const approvalPending = projection.blocks.some(block => block.kind === "approval" && block.open);

  useEffect(() => {
    let disposed = false;

    let unsubscribe: (() => void) | undefined;

    function showError(error: unknown) {
      if (!disposed) setError(String(error));
    }

    async function connect() {
      const stop = await comparisonApi.onEvent(event => {
        if (event.method === "transport/closed") {
          connectionVersion.current += 1;
          setThread(null);
        }
        setEvents(current => mergeRetainedEvents(current, [event]).slice(-2_000));
      });
      if (disposed) { stop(); return; }
      unsubscribe = stop;
      const [snapshot, selected] = await Promise.all([comparisonApi.events(), comparisonApi.workspace()]);
      if (disposed) return;
      setEvents(current => mergeRetainedEvents(snapshot, current));
      setWorkspace(selected.path);
      setReady(true);
      requestAnimationFrame(() => requestAnimationFrame(() => {
        if (!disposed) void comparisonApi.probeReady().then(probe => {
          if (probe.enabled && probe.readinessMs !== undefined) return comparisonApi.probeFinish({ readinessMs: probe.readinessMs });
        }).catch(showError);
      }));
    }
    void connect().catch(async (error: unknown) => {
      showError(error);
      if (disposed) return;
      try {
        const probe = await comparisonApi.probeReady();
        if (probe.enabled) await comparisonApi.probeFinish({ error: String(error) });
      } catch (probeError) { showError(probeError); }
    });
    return () => { disposed = true; unsubscribe?.(); };
  }, []);

  async function perform(action: () => Promise<void>) {
    if (!ready || locked.current) return;
    locked.current = true;
    setPending(true);
    setError("");
    try { await action(); }
    catch (error) { setError(String(error)); }
    finally { locked.current = false; setPending(false); }
  }

  function send() {
    const text = draft.trim();
    if (!text || projection.working || approvalPending) return;
    void perform(async () => {
      const version = connectionVersion.current;

      const selected = thread ?? (await comparisonApi.startThread()).threadId;
      if (version !== connectionVersion.current) return;
      setThread(selected);
      await comparisonApi.startTurn(selected, text);
      setDraft(current => current.trim() === text ? "" : current);
    });
  }

  return <main>
    <header><h1>WWW Tauri 비교</h1><p>{workspace || "작업 폴더 조회 중"}</p>
      <button type="button" disabled={!ready || pending || thread !== null} onClick={() => void perform(async () => {
        const selected = await comparisonApi.chooseWorkspace();
        if (selected) setWorkspace(selected.path);
      })}>작업 폴더 선택</button>
    </header>
    <section aria-label="대화 내용" tabIndex={0}>{connections.map(connection =>
      <Fragment key={connection.generation}>{connection.projection.blocks.map(block =>
        <TranscriptRow key={block.id} block={block} pending={pending || connection !== active}
          decide={(id, decision, token) => void perform(() => comparisonApi.respond(id, decision, token))}/>
      )}</Fragment>
    )}</section>
    <footer>
      {error && <p role="alert">{error}</p>}
      <form onSubmit={event => { event.preventDefault(); send(); }}>
        <textarea aria-label="메시지" value={draft} onChange={event => setDraft(event.target.value)} />
        <button type="submit" disabled={!ready || pending || projection.working || !draft.trim() || approvalPending}>보내기</button>
        <button type="button" disabled={pending || !projection.working || !projection.turnId || !thread} onClick={() => {
          const activeTurn = projection.turnId;
          if (thread && activeTurn) void perform(() => comparisonApi.interrupt(thread, activeTurn));
        }}>중단</button>
      </form>
    </footer>
  </main>;
}

const root = document.getElementById("root");
if (root) createRoot(root).render(<Comparison />);
