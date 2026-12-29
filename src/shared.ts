/**
 * @moduleApi
 * @architecture arch.native.protocol
 * @implements RESP-NATIVE-PROTOCOL
 */
import type architectureSnapshot from "./architecture.generated.json";
import type { WwwApi as ContractWwwApi } from "./contracts/model/ipc";

export interface HealthMetric {
  name    : string;
  score   : number;
  max     : number;
  measure : string;
  detail  : string;
  files   : string[];
}

export interface HealthEntry {
  id      : string;
  parent  : string | null;
  subject : string;
  date    : string;
  total   : number;
  metrics : HealthMetric[];
  changed : string[];
  cost?   : {
    edges        : number ;
    runtime      : number ;
    cross        : number ;
    crossRuntime : number ;
    tasks        : Array<{
      name        : string  ;
      files       : number  ;
      areas       : number  ;
      neighbors   : number  ;
      direct?     : number  ;
      indirect?   : number  ;
      references? : number  ;
      symbols?    : number  ;
      missing     : string[];
      cochange?   : {
        direct: number; indirect: number; original: number; retained: number; hostOnly: number; outside?: number;
        details?: Array<{ commit: string; path: string; state: "unreached" | "hostOnly" | "outside" }>;
      };
      withHost?   : { direct: number; indirect: number } | null;
    }>;
  };
}

export interface HealthHistory {
  version  : string;
  entries  : HealthEntry[];
  warning? : string;
}

export type WwwMapSnapshot = typeof architectureSnapshot & { health?: HealthHistory };
export type WwwApi = ContractWwwApi<WwwMapSnapshot>;
export * from "./contracts/model/events";
export type * from "./contracts/model/workspace";
export * from "./contracts/model/chat";
export type * from "./contracts/model/operations";
export type * from "./contracts/model/node-map";
export type * from "./contracts/model/dashboard";
export type * from "./contracts/model/activity";
export * from "./contracts/model/session";
export type * from "./contracts/model/conversation";
export type * from "./contracts/model/report";
