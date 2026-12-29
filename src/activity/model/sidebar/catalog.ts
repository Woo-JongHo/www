/**
 * @architecture arch.chat.activity.catalog
 * @implements RESP-CHAT-ACTIVITY-CATALOG
 */
import type { AppEvent } from "../../../contracts/model/events";

export type HookTrustStatus = "managed" | "untrusted" | "trusted" | "modified";

export interface ActivitySkillsListResult {
  complete : boolean           ;
  skills   : SkillCatalogItem[];
}

export interface ActivityHooksListResult {
  complete : boolean          ;
  hooks    : HookCatalogItem[];
}

export interface SkillCatalogItem {
  name    : string  ;
  path    : string  ;
  enabled : boolean ;
  scope   : string  ;
}

export interface HookCatalogItem {
  key          : string  ;
  eventName    : string  ;
  sourcePath   : string  ;
  displayOrder : number  ;
  handlerType  : string  ;
  enabled      : boolean ;
  source       : string  ;
  trustStatus  : HookTrustStatus | null ;
}

interface RawSkillMetadata extends SkillCatalogItem {
  description : string;
}

interface RawHookMetadata extends HookCatalogItem {
  currentHash : string  ;
  isManaged   : boolean ;
  timeoutSec  : number  ;
  trustStatus : HookTrustStatus ;
  command?    : string  ;
  async?      : boolean ;
  server?     : string  ;
  tool?       : string  ;
}

export interface CatalogSnapshot<Item> {
  seq        : number  ;
  generation : number  ;
  complete   : boolean ;
  items      : Item[]  ;
}

const skillScopes = new Set(["user", "repo", "system", "admin"]);
const hookSources = new Set([
  "system",
  "user",
  "project",
  "mdm",
  "sessionFlags",
  "plugin",
  "cloudRequirements",
  "cloudManagedConfig",
  "legacyManagedConfigFile",
  "legacyManagedConfigMdm",
  "unknown",
]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function optionalRecord(value: unknown): Record<string, unknown> | null {
  return isRecord(value) ? value : null;
}

export function record(value: unknown): Record<string, unknown> { return optionalRecord(value) ?? {}; }
export function list(value: unknown): unknown[] { return Array.isArray(value) ? value : []; }
export function text(value: unknown): string { return typeof value === "string" ? value : ""; }

export function normalizedPath(value: unknown): string {
  return text(value).replaceAll("\\", "/").replace(/\/{2,}/g, "/").replace(/\/$/, "");
}

export function absolutePath(value: unknown): string {
  const path = normalizedPath(value);
  return path.startsWith("/") || /^[A-Za-z]:\//.test(path) ? path : "";
}

function validErrors(value: unknown): boolean {
  return Array.isArray(value) && value.every((item) => {
    const error = optionalRecord(item);
    return error !== null && typeof error.message === "string" && typeof error.path === "string";
  });
}

function responseEntry(value: unknown, cwd: string): { entry: Record<string, unknown> | null; valid: boolean } {
  const response = optionalRecord(value);
  if (!response || !Array.isArray(response.data)) return { entry: null, valid: false };
  const matches = response.data.map(optionalRecord).filter((item): item is Record<string, unknown> => item?.cwd === cwd);
  const entry = matches.length === 1 ? matches.at(0) ?? null : null;
  return { entry, valid: entry !== null && response.data.every((item) => optionalRecord(item) !== null) };
}

function validSkill(value: unknown): value is RawSkillMetadata {
  const item = optionalRecord(value);
  return item !== null
    && typeof item.name        === "string"
    && item.name.length         > 0
    && typeof item.path        === "string"
    && item.path.length         > 0
    && typeof item.description === "string"
    && typeof item.enabled     === "boolean"
    && typeof item.scope       === "string"
    && skillScopes.has(item.scope);
}

function validHookHandler(item: Record<string, unknown>): boolean {
  if (item.handlerType === "command") return typeof item.command === "string" && (item.async === undefined || typeof item.async === "boolean");
  if (item.handlerType === "mcpTool") return typeof item.server === "string" && typeof item.tool === "string";
  return item.handlerType === "prompt" || item.handlerType === "agent";
}

function isHookTrustStatus(value: unknown): value is HookTrustStatus {
  return value === "managed" || value === "untrusted" || value === "trusted" || value === "modified";
}

function validHook(value: unknown): value is RawHookMetadata {
  const item = optionalRecord(value);
  return item !== null
    && typeof item.key          === "string"
    && item.key.length           > 0
    && typeof item.eventName    === "string"
    && item.eventName.length     > 0
    && absolutePath(item.sourcePath).length > 0
    && typeof item.displayOrder === "number"
    && Number.isSafeInteger(item.displayOrder)
    && typeof item.enabled      === "boolean"
    && typeof item.currentHash  === "string"
    && typeof item.isManaged    === "boolean"
    && typeof item.timeoutSec   === "number"
    && Number.isSafeInteger(item.timeoutSec)
    && item.timeoutSec          >= 0
    && typeof item.source       === "string"
    && hookSources.has(item.source)
    && isHookTrustStatus(item.trustStatus)
    && validHookHandler(item);
}

export function parseSkillsListResponse(value: unknown, cwd: string): ActivitySkillsListResult {
  const found                       = responseEntry(value, cwd)                                ;
  const entry                       = found.entry                                              ;
  const input                       = entry && Array.isArray(entry.skills) ? entry.skills : [] ;
  const skills : SkillCatalogItem[] = []                                                       ;
  const paths                       = new Set<string>()                                        ;
  let malformed                     = (
    !found.valid
    || !entry
    || !validErrors(entry.errors)
    || !Array.isArray(entry.skills)
  ) ;
  for (const value of input) {
    if (!validSkill(value)) { malformed = true; continue; }
    const path = normalizedPath(value.path);
    if (paths.has(path)) { malformed = true; continue; }
    paths.add(path);
    skills.push({ name: value.name, path, enabled: value.enabled, scope: value.scope });
  }
  const complete = !malformed && entry !== null && Array.isArray(entry.errors) && entry.errors.length === 0;
  return { complete, skills };
}

export function parseHooksListResponse(value: unknown, cwd: string): ActivityHooksListResult {
  const found                     = responseEntry(value, cwd)                                                                        ;
  const entry                     = found.entry                                                                                      ;
  const input                     = entry && Array.isArray(entry.hooks) ? entry.hooks : []                                           ;
  const hooks : HookCatalogItem[] = []                                                                                               ;
  const keys                      = new Set<string>()                                                                                ;
  const warningsValid             = Array.isArray(entry?.warnings) && entry.warnings.every((warning) => typeof warning === "string") ;
  let malformed                   = (
    !found.valid
    || !entry
    || !validErrors(entry.errors)
    || !warningsValid
    || !Array.isArray(entry.hooks)
  ) ;
  for (const value of input) {
    if (!validHook(value)) { malformed = true; continue; }
    const key = value.key;
    if (keys.has(key)) { malformed = true; continue; }
    keys.add(key);
    hooks.push({
      key,
      eventName    : value.eventName,
      sourcePath   : normalizedPath(value.sourcePath),
      displayOrder : Number(value.displayOrder),
      handlerType  : value.handlerType,
      enabled      : value.enabled,
      source       : value.source,
      trustStatus  : value.trustStatus,
    });
  }
  const complete = !malformed
    && entry !== null
    && Array.isArray(entry.errors)
    && Array.isArray(entry.warnings)
    && entry.errors.length === 0
    && entry.warnings.length === 0;
  return { complete, hooks };
}

export function skillCatalog(event: AppEvent): CatalogSnapshot<SkillCatalogItem> | null {
  if (event.method !== "activity/skillsListed") return null;
  const params                         = record(event.params)          ;
  const items     : SkillCatalogItem[] = []                            ;
  const seenPaths                      = new Set<string>()             ;
  let malformed                        = !Array.isArray(params.skills) ;
  for (const value of list(params.skills)) {
    const item = record(value)             ;
    const path = normalizedPath(item.path) ;
    const name = text(item.name)           ;
    if (
         !path
      || !name
      || typeof item.enabled !== "boolean"
      || seenPaths.has(path)
    ) { malformed = true; continue; }
    seenPaths.add(path);
    items.push({ name, path, enabled: item.enabled, scope: text(item.scope) });
  }
  const generation = Number.isSafeInteger(params.requestGeneration) ? Number(params.requestGeneration) : event.seq;
  return { seq: event.seq, generation, complete: params.complete === true && !malformed, items };
}

export function hookCatalog(event: AppEvent): { scope: "workspace" | "thread"; threadId: string | null; snapshot: CatalogSnapshot<HookCatalogItem> } | null {
  if (event.method !== "activity/hooksListed") return null;
  const params   = record(event.params)      ;
  const threadId = text(params.threadId) || null;
  const scope    = params.scope === "thread" || params.scope === "workspace"
    ? params.scope
    : threadId === null ? "workspace" : "thread";

  const items    : HookCatalogItem[] = []                                                                                           ;
  const seenKeys                     = new Set<string>()                                                                            ;
  let malformed                      = !Array.isArray(params.hooks) || (scope === "thread" ? threadId === null : threadId !== null) ;
  for (const value of list(params.hooks)) {
    const item         = record(value)                   ;
    const key          = text(item.key)                  ;
    const eventName    = text(item.eventName)            ;
    const sourcePath   = normalizedPath(item.sourcePath) ;
    const handlerType  = text(item.handlerType)          ;
    const displayOrder = item.displayOrder               ;
    if (
         !key
      || !eventName
      || !sourcePath
      || !handlerType
      || typeof displayOrder !== "number"
      || !Number.isSafeInteger(displayOrder)
      || typeof item.enabled !== "boolean"
      || seenKeys.has(key)
    ) { malformed = true; continue; }
    seenKeys.add(key);
    const trustStatus = isHookTrustStatus(item.trustStatus) ? item.trustStatus : null;
    items.push({ key, eventName, sourcePath, handlerType, displayOrder: Number(displayOrder), enabled: item.enabled, source: text(item.source), trustStatus });
  }
  const generation = Number.isSafeInteger(params.requestGeneration) ? Number(params.requestGeneration) : event.seq;
  return { scope, threadId, snapshot: { seq: event.seq, generation, complete: params.complete === true && !malformed, items } };
}

export function newer<Item>(current: CatalogSnapshot<Item> | null | undefined, candidate: CatalogSnapshot<Item>): boolean {
  return !current || candidate.generation > current.generation || candidate.generation === current.generation && candidate.seq > current.seq;
}
