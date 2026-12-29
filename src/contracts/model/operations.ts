/**
 * @moduleApi
 * @architecture arch.native.protocol
 * @implements RESP-NATIVE-PROTOCOL
 */
export interface FtaRun { runId: string; startedAt: string; endedAt: string | null; status: string; notes: string }

export interface FtaCase { runId: string; caseKey: string; save: string; archive: string }

export interface FtaAction {
  id: string; runId: string; caseKey: string; title: string; reason: string;
  at: string; resolvedAt: string | null; unit: string;
}

export interface FtaMonitoring {
  runs: FtaRun[]; cases: FtaCase[]; actions: FtaAction[]; lastChecked: string | null; error: string | null;
}

export interface TodoItem {
  id: string; projectId: string; projectName: string; sourceId: string; title: string; reason: string; at: string;
  kind: "fta" | "github" | "work"; workId: string | null; url: string | null; pinned: boolean; attention: boolean;
  localProjectKey: string | null;
}

export interface ItemSource {
  projectId: string; projectName: string; source: "work" | "github"; checkedAt: string; error: string | null;
}

export type OperationsCommand =
  | { action:"read"|"collect"|"choose"|"pull"|"publish" }
  | { action:"resolve"; id:string }
  | { action:"pin"; id:string; pinned:boolean };

export interface OperationsSnapshot {
  items: TodoItem[];
  sources: ItemSource[];
  fta: FtaMonitoring;
  hasDirectory:boolean;
  syncedAt:string|null;
  message:string|null;
}
