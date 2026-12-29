/**
 * 탭의 연결과 활동 조회, 실행 시계를 만들고 새 연결의 시작을 세션에 알린다.
 * @architecture arch.native.lifecycle
 * @implements RESP-NATIVE-LIFECYCLE
 */
import { createSessionChannels } from "../../bridge/main/channels";
import { randomUUID } from "node:crypto";
import { mergeAccountLimits, type LimitBucket } from "../../activity/model/resources/quota";
import { nativeModelOption } from "../../contracts/model/chat";
import { createActivityInventory } from "../../activity/main/inventory";
import { createNativeConnection } from "./connection";
import { createNativeTiming } from "./native-timing";
import type { ConversationEvent } from "./conversations";

type ConnectionOptions = Parameters<typeof createNativeConnection>[0];
export type SessionClient = Parameters<ConnectionOptions["message"]>[0];
export type SessionMessage = Parameters<ConnectionOptions["message"]>[1];

export interface SessionRuntimeOptions extends Pick<ConnectionOptions,
  "appVersion" | "spawnNative" | "activeProject" | "starting" | "closed" | "failed" | "message"> {
  stopping(): boolean;
  changed(): void;
  publish(event: ConversationEvent): void;
  captureWorkspace(): { cwd: string; current(): boolean };
}

export function createSessionRuntime(options: SessionRuntimeOptions) {
  const { appVersion, spawnNative, activeProject, closed, failed, message, publish } = options;
  const channels = createSessionChannels(options.stopping, options.changed);
  const nativeTiming = createNativeTiming({
    now: () => performance.now(),
    id: randomUUID,
    emit: params => publish({ kind: "notification", method: "diagnostics/timing", params }),
  });

  let accountLimits: { generation: number; buckets: LimitBucket[] } | null = null;
  const connection = createNativeConnection({
    appVersion, spawnNative, activeProject, closed, failed, message,
    starting: options.starting,
    ready(client, connectionGeneration) {
      publish({ kind: "transport", method: "transport/connected", params: { connectionGeneration } });
      void loadRateLimits(client);
    },
    diagnostic(method, params) { publish({ kind: "transport", method, params }); },
  });

  const inventory = createActivityInventory(client => {
    const scope = options.captureWorkspace();
    return { cwd: scope.cwd, current: () => scope.current() && connection.client === client };
  }, publish);

  function record(value: unknown): Record<string, unknown> {
    if (!value || typeof value !== "object") throw new Error("Invalid app-server response");
    return value as Record<string, unknown>;
  }

  function rateLimitPayload(value: unknown): Record<string, unknown> {
    if (!value || typeof value !== "object" || Array.isArray(value)) return {};
    const data = record(value);
    const pick = (input: unknown, keys: string[]): Record<string, unknown> | null => {
      if (!input || typeof input !== "object" || Array.isArray(input)) return null;
      return Object.fromEntries(Object.entries(input).filter(([key]) => keys.includes(key)));
    };
    const snapshot = (input: unknown): Record<string, unknown> | null => {
      const limit = pick(input, ["limitId", "limitName", "normalModelSlug", "primary", "secondary"]);
      if (!limit) return null;
      const { primary, secondary, ...metadata } = limit;
      const window          = (input: unknown): Record<string, unknown> | null | undefined => input === null ? null : pick(input, ["usedPercent", "windowDurationMins", "resetsAt"]) ?? undefined ;
      const primaryWindow   = window(primary)                                                                                                                                                     ;
      const secondaryWindow = window(secondary)                                                                                                                                                   ;
      return { ...metadata, ...(primaryWindow === undefined ? {} : { primary: primaryWindow }), ...(secondaryWindow === undefined ? {} : { secondary: secondaryWindow }) };
    };
    const limits = data.rateLimitsByLimitId;
    return { rateLimits: snapshot(data.rateLimits), rateLimitsByLimitId: limits && typeof limits === "object" && !Array.isArray(limits) ? Object.fromEntries(Object.entries(limits).map(([key, limit]) => [key, snapshot(limit)])) : null };
  }

  function publishAccountLimits(client: SessionClient, value: unknown): void {
    if (options.stopping() || connection.client !== client) return;
    const params = rateLimitPayload(value);
    if (accountLimits?.generation !== connection.generation) accountLimits = { generation: connection.generation, buckets: [] };
    mergeAccountLimits(accountLimits.buckets, params);
    publish({ kind: "notification", method: "account/rateLimits/updated", params });
  }

  async function loadRateLimits(client: SessionClient): Promise<void> {
    let timeout: ReturnType<typeof setTimeout> | undefined;
    try {
      const result = await Promise.race([client.request("account/rateLimits/read", {}), new Promise<never>((_resolve, reject) => { timeout = setTimeout(() => reject(new Error("한도 응답 대기 시간 초과")), 5000); })]);
      publishAccountLimits(client, result);
    } catch {
      if (!options.stopping() && connection.client === client) publish({ kind: "notification", method: "account/rateLimits/unavailable", params: {} });
    } finally { clearTimeout(timeout); }
  }

  function retainedLimits(): ConversationEvent | null {
    if (connection.client && accountLimits?.generation === connection.generation && accountLimits.buckets.length > 0) {
      const rateLimitsByLimitId = Object.fromEntries(accountLimits.buckets.map(({ id, name, model, primary, secondary }) =>
        [id, { limitId: id, limitName: name, normalModelSlug: model, primary, secondary }]));
      return { kind: "notification", method: "account/rateLimits/updated", params: { rateLimitsByLimitId }, historical: true };
    }
    return null;
  }

  async function listModels(client: SessionClient, assertCurrent: () => void) {
    const models              = new Map<string, NonNullable<ReturnType<typeof nativeModelOption>>>() ;
    const seen                = new Set<string>()                                                    ;
    let cursor: string | null = null                                                                 ;
    do {
      assertCurrent();
      const page = record(await client.request("model/list", { cursor, limit: 100, includeHidden: false }));
      assertCurrent();
      if (connection.client !== client || !Array.isArray(page.data)) throw new Error("현재 연결의 모델 목록을 확인할 수 없습니다.");
      for (const raw of page.data) {
        const item = nativeModelOption(raw);
        if (item) models.set(item.model, item);
      }
      cursor = typeof page.nextCursor === "string" && page.nextCursor ? page.nextCursor : null;
      if (cursor) {
        if (seen.has(cursor) || seen.size >= 20) throw new Error("모델 목록의 페이지를 모두 확인할 수 없습니다.");
        seen.add(cursor);
      }
    } while (cursor);
    return [...models.values()];
  }

  return { connection, nativeTiming, inventory, channels, rateLimitPayload, publishAccountLimits, retainedLimits, listModels };
}
