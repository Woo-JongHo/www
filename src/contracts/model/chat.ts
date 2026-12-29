/**
 * @moduleApi
 * @architecture arch.native.protocol
 * @implements RESP-NATIVE-PROTOCOL
 */
export const MAX_PROMPT_CHARS = 100_000;
export const MAX_CHAT_IMAGES  = 8;

export const MAX_CHAT_IMAGE_BYTES = 8 * 1024 * 1024;
export const CHAT_IMAGE_REQUIREMENT = `${MAX_CHAT_IMAGE_BYTES / (1024 * 1024)}MiB 이하의 PNG, JPEG, WebP 이미지만`;

export const CHAT_IMAGE_TYPES: readonly string[] = ["image/png", "image/jpeg", "image/webp"];

export interface NativeModelOption {
  model: string;
  displayName: string;
  isDefault: boolean;

  reasoningEfforts?      : { value: string; description: string }[] ;
  defaultReasoningEffort?: string                                   ;
}

export function nativeModelOption(raw: unknown): NativeModelOption | null {
  if (!raw || typeof raw !== "object" || !("model" in raw) || typeof raw.model !== "string" || !raw.model
    || !("displayName" in raw) || typeof raw.displayName !== "string" || ("hidden" in raw && raw.hidden === true)) return null;
  const model: NativeModelOption = { model: raw.model, displayName: raw.displayName, isDefault: "isDefault" in raw && raw.isDefault === true };
  if (!("supportedReasoningEfforts" in raw) || !Array.isArray(raw.supportedReasoningEfforts)) return model;

  const supported: unknown[] = raw.supportedReasoningEfforts;

  const options = new Map<string, { value: string; description: string }>();
  for (const option of supported) {
    if (option && typeof option === "object" && "reasoningEffort" in option && "description" in option
      && typeof option.reasoningEffort === "string" && option.reasoningEffort.trim()
      && typeof option.description === "string" && !options.has(option.reasoningEffort)) {
      options.set(option.reasoningEffort, { value: option.reasoningEffort, description: option.description });
    }
  }
  if (options.size === 0) return model;
  model.reasoningEfforts = [...options.values()];
  if ("defaultReasoningEffort" in raw && typeof raw.defaultReasoningEffort === "string" && options.has(raw.defaultReasoningEffort)) {
    model.defaultReasoningEffort = raw.defaultReasoningEffort;
  }
  return model;
}

export type NativeGoalAction = { operation: "get" | "pause" | "resume" | "clear" } | { operation: "set"; objective: string };

export type NativeGoalStatus = "active" | "paused" | "blocked" | "usageLimited" | "budgetLimited" | "complete";

export type NativeGoalResult = { goal: { objective: string; status: NativeGoalStatus } | null } | { cleared: boolean };

export type ChatTheme = "www-workbench" | "terminal-basic" | "www-mint";

export const DEFAULT_CHAT_THEME: ChatTheme = "www-workbench";

export function isChatTheme(value: unknown): value is ChatTheme {
  return value === "www-workbench" || value === "terminal-basic" || value === "www-mint";
}
