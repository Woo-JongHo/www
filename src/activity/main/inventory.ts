/**
 * 탭별 카탈로그 조회의 세대를 관리한다. 같은 범위의 새 조회가 시작되면 이전 결과는 폐기한다.
 * @moduleApi
 * @architecture arch.native.lifecycle
 * @implements RESP-NATIVE-LIFECYCLE
 */
import { parseHooksListResponse, parseSkillsListResponse } from "../model/activity-sidebar";
import type { AppEvent } from "../../contracts/model/events";

interface Client {
  request(method: string, params: unknown): Promise<unknown>;
}

type Publish = (event: Omit<AppEvent, "seq" | "at">) => void;

export function createActivityInventory(
  capture: (client: Client) => { cwd: string; current(): boolean },
  publish: Publish,
) {
  let generation = 0;
  const pending = new Map<string, number>();

  async function query(client: Client, kind: "skills" | "hooks", threadId: string | null, forceReload: boolean) {
    const { cwd, current } = capture(client);
    const scope = threadId === null ? "workspace" : "thread";
    const key = JSON.stringify([kind, cwd, threadId]);
    const requestGeneration = ++generation;
    pending.set(key, requestGeneration);
    const method = kind === "skills" ? "activity/skillsListed" : "activity/hooksListed";
    const context = { cwd, scope, requestGeneration, ...(kind === "hooks" ? { threadId } : {}) };
    try {
      const result = kind === "skills"
        ? parseSkillsListResponse(await client.request("skills/list", { cwds: [cwd], forceReload }), cwd)
        : parseHooksListResponse(await client.request("hooks/list", threadId === null ? { cwds: [cwd] } : { threadId }), cwd);
      if (current() && pending.get(key) === requestGeneration) {
        publish({ kind: "notification", method, params: { ...context, ...result } });
      }
    } catch {
      if (current() && pending.get(key) === requestGeneration) {
        publish({ kind: "notification", method, params: { ...context, complete: false, [kind]: [] } });
      }
    } finally {
      if (pending.get(key) === requestGeneration) pending.delete(key);
    }
  }

  function unavailable(cwd: string) {
    pending.delete(JSON.stringify(["skills", cwd, null]));
    pending.delete(JSON.stringify(["hooks", cwd, null]));
    const skillsGeneration = ++generation;
    const hooksGeneration = ++generation;
    publish({ kind: "notification", method: "activity/skillsListed", params: { cwd, scope: "workspace", requestGeneration: skillsGeneration, complete: false, skills: [] } });
    publish({ kind: "notification", method: "activity/hooksListed", params: { cwd, scope: "workspace", threadId: null, requestGeneration: hooksGeneration, complete: false, hooks: [] } });
  }

  return {
    loadSkills: (client: Client, forceReload = false) => query(client, "skills", null, forceReload),
    loadHooks: (client: Client, threadId: string | null = null) => query(client, "hooks", threadId, false),
    clear: () => pending.clear(),
    unavailable,
  };
}
