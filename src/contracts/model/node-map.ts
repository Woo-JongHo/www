/**
 * @moduleApi
 * @architecture arch.native.protocol
 * @implements RESP-NATIVE-PROTOCOL
 */
export interface MapIO {
  id:string; label:string; direction:"input"|"output"; kind:"folder"|"file"|"external"|"data";
  guide?:{folder:string;format:string;owner:string};
  condition?:string; pathKey?:string; relative?:string; boundary?:boolean;
}

export interface FunctionContract {
  parameters:{name:string;value:string}[]; returns:string;
}

export interface MapLogExample {
  kind:MapLog["kind"]; level:string; message:string; source:"observed"|"illustrative"; path:string; line:number;
}

export interface MapStep {
  contract?:FunctionContract;
  title:string; condition:string; path:string; symbol:string; line:number; endLine:number; code:string;
}

export interface MapLog {
  condition:string; level:string; text:string; path:string; line:number;
  kind:"success"|"failure"|"summary"|"progress"|"warning"|"runner";
}

export interface UnitMapDetail {contract?:FunctionContract;io:MapIO[];steps:MapStep[];logs:MapLog[];unresolved:string[]}

export interface MapNode {
  detail?:UnitMapDetail;
  id: string; kind: "process" | "task" | "unit"; name: string; parent: string | null;
  policy?: RpaStandardUnit;
  code?: string;
  description?: string;
  descriptionLine?: number;
  path: string | null; symbol: string | null; line: number | null; endLine: number | null;
}

export interface FtaNodeMap {
  localPaths?:Record<string,string>;
  liveCheckedAt?: string;
  nodes: MapNode[]; capturedAt: string | null; fingerprint: string | null; error: string | null;
}

export interface RpaStandardUnit {
  id     : string                                             ;
  effect : "none" | "read" | "write_local" | "write_external" ;
  rerun  : boolean | "unknown"                                ;
  abort  : boolean | null                                     ;
}

export type RpaStandardRun =
  | { state: "missing" | "invalid" | "limit" }
  | { state: "unfinished"; id: string }
  | {
      state: "observed"; id: string; status: "completed" | "partial" | "incomplete" | "failed";
      finishedAt: string; exitCode: number;
      units: { id: string; status: "completed" | "failed" | "skipped"; seconds: number }[];
      logs: { name: string; present: boolean }[];
    };

export interface RpaStandardCase {
  id        : string                        ;
  unit      : string                        ;
  condition : string                        ;
  expected  : string                        ;
  handling  : string                        ;
  rerun     : "safe" | "unsafe" | "unknown" ;
}

export type RpaStandardSnapshot = {
  projectId: string;
  standardVersion: string;
  coreVersion: string;
  processes: { id: string; name: string; tasks: { id: string; name: string; units: RpaStandardUnit[] }[] }[];
  core: { status: "matched" | "different" | "missing" | "invalid"; matched: number; total: number; differences: string[] };
  cases: RpaStandardCase[] | null;
  run: RpaStandardRun;
} | null;
