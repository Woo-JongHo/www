/**
 * @moduleApi
 * @architecture arch.native.protocol
 * @implements RESP-NATIVE-PROTOCOL
 */
import type architectureSnapshot from "./architecture.generated.json";
import type { WwwApi as ContractWwwApi } from "./contracts/model/ipc";

export type WwwMapSnapshot = typeof architectureSnapshot;
export type WwwApi = ContractWwwApi<WwwMapSnapshot>;
export * from "./contracts/model/dashboard";
export * from "./contracts/model/activity";
export * from "./contracts/model/session";
export * from "./contracts/model/conversation";
export * from "./contracts/model/report";
