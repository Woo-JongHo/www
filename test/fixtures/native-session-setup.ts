import { removeSqliteFixture } from "./remove-sqlite-fixture";
import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdtemp, mkdir, realpath } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createActivityLedger } from "../../src/activity/main/activity-ledger";
import { createWorkspaceMetadataReader } from "../../src/session/main/workspace-metadata";
import { createTurnPanel } from "../../src/session/main/turn-panel";
import { createNativeSession } from "../../src/session/main/native-session";
import { createSessionRegistry } from "../../src/session/main/session-registry";
import { createProjectRegistry, type ProjectRegistryIO } from "../../src/projects/main/projects.mts";
import { createCatalogProjects } from "../../src/projects/main/project-catalog";
import { openMapStore } from "../../src/node-map/main/node-map-store";
import { createNativeReportHarness } from "../../src/reports/main/native-reports";
import { judgeNativeReport } from "../../src/reports/main/report-judge";
import type { NativeSessionSummary, ResourceSnapshot, ScopedAppEvent, SelectionRef } from "../../src/shared";

export type Session = ReturnType<typeof createNativeSession>;
export async function until(check: () => boolean): Promise<void> {
  const deadline = Date.now() + 5000;
  while (!check()) {
    if (Date.now() >= deadline) throw new Error("Native fixture 사건 대기 시간 초과");
    await new Promise(resolve => setTimeout(resolve, 10));
  }
}
export async function setup(hooks: { confirmWorkAction?: (message: string) => Promise<boolean>; createTurnEngine?: Parameters<typeof createNativeSession>[0]["createTurnEngine"]; beforeUpsert?: () => Promise<void>; projectIO?: ProjectRegistryIO; stageProbe?: boolean; compactionTimeoutMs?: number; onChild?: (child: ChildProcessWithoutNullStreams, count: number) => void; openExternal?: (url: string) => Promise<void> } = {}, fixtureDirectory = import.meta.dir) {
  const root = await realpath(await mkdtemp(join(tmpdir(), "www-sessions-")));
  const userData = join(root, "profile");
  const first = join(root, "first");
  const second = join(root, "second");
  await Promise.all([mkdir(userData), mkdir(first), mkdir(second)]);
  const sessions = createSessionRegistry<Session>();
  const events: ScopedAppEvent[] = [];
  const resources: ResourceSnapshot[] = [];
  const children: ChildProcessWithoutNullStreams[] = [];
  let publishedSummaries: NativeSessionSummary[] = [];
  const interruptSnapshots: NativeSessionSummary[] = [];
  const processEpoch = randomUUID();
  const database = join(userData, "projects.sqlite3");
  const store = openMapStore(database);
  try {
    store.exec(`INSERT INTO projects(project_id,group_id,display_name,sort_order) VALUES
      ('second','rpa','연결된 로컬 프로젝트',2), ('unconnected','rpa','연결할 프로젝트',3)`);
  } finally { store.close(); }
  const local = createProjectRegistry({ userData, io: hooks.projectIO });
  await local.register(second, "second");
  const projects = createCatalogProjects({ database, wwwRoot: first, local });
  const actualLedger = createActivityLedger({ userData, processEpoch, onSnapshot: snapshot => {
    for (const session of sessions.list()) session.acceptResourceSnapshot(snapshot);
  } });
  const ledger = { ...actualLedger, async upsert(...args: Parameters<typeof actualLedger.upsert>) { await hooks.beforeUpsert?.(); return actualLedger.upsert(...args); } };
  const reports = createNativeReportHarness({ judge: input => judgeNativeReport(input) });
  const readMetadata = createWorkspaceMetadataReader();
  let directory: string | null = null;
  let changes = 0;
  function add(id: string, workspace: string, workspaceMetadata?: Parameters<typeof createNativeSession>[0]["workspaceMetadata"]) {
    const session = createNativeSession({
      createTurnEngine: hooks.createTurnEngine,
      confirmWorkAction: hooks.confirmWorkAction,
      id, workspace, projectId: workspace === first ? "www" : workspace === second ? "second" : null, processEpoch, appVersion: "test", ledger, projects, createTurnPanel, workspaceMetadata: workspaceMetadata ?? readMetadata, wwwRoot: first, dist: root,
      reports: { enabled: false }, reportHarness: () => reports, ownership: sessions, compactionTimeoutMs: hooks.compactionTimeoutMs,
      onEvent: event => {
        events.push(event);
        if (event.method === "turn/interruptRequested") interruptSnapshots.push(...publishedSummaries);
      }, onResources: snapshot => resources.push(snapshot), onChanged() { changes++; publishedSummaries = sessions.list().map(existing => existing.summary()); },
      chooseDirectory: async () => directory, exportReport: async () => null, openExternal: hooks.openExternal ?? (async () => {}),
      spawnNative(cwd) {
        const child = spawn(process.execPath, [join(fixtureDirectory, hooks.stageProbe ? "activity-app-server.ts" : "chat-ui-app-server.ts")], { cwd, stdio: ["pipe", "pipe", "pipe"], env: { ...process.env, ...(hooks.stageProbe ? { WWW_STAGE_PROBE: "1" } : {}) } });
        children.push(child);
        hooks.onChild?.(child, children.length);
        return child;
      }
    });
    sessions.add(session);
    return session;
  }
  async function close() {
    await Promise.all(sessions.list().map(session => session.stop()));
    await ledger.close();
    await removeSqliteFixture(root);
  }
  return { root, first, second, database, add, close, sessions, events, resources, children, interruptSnapshots, latestSummaries: () => publishedSummaries, changes: () => changes, choose(path: string | null) { directory = path; } };
}
export const selected = (session: Session): SelectionRef => session.workspaceInfo();
export async function start(session: Session): Promise<string> {
  const result = await session.invoke("thread:start", [selected(session)]) as { threadId: string };
  return result.threadId;
}
