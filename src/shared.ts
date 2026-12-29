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
}

export interface HealthHistory {
  version  : string;
  entries  : HealthEntry[];
  warning? : string;
}

export type WwwMapSnapshot = typeof architectureSnapshot & { health?: HealthHistory };
export type WwwApi = ContractWwwApi<WwwMapSnapshot>;
export * from "./contracts/model/dashboard";
export * from "./contracts/model/activity";
export * from "./contracts/model/session";
export * from "./contracts/model/conversation";
export * from "./contracts/model/report";
