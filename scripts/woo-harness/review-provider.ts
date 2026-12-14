import { createHash } from "node:crypto";
import { execFile } from "node:child_process";
import { constants, promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { resolveExecutionEnvironment } from "../workflow/evidence.ts";

const exec = promisify(execFile);
const digestPattern = /^[a-f0-9]{64}$/;
const hash = (value: string | Uint8Array) => createHash("sha256").update(value).digest("hex");
const object = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === "object" && !Array.isArray(value);

export interface AnthropicAccess { fingerprint: string; expiresAt: string | null }
type ReviewProvider = "anthropic" | "openai";
interface ProviderBlock { version: 1; provider: ReviewProvider; fingerprint: string; receiptDigest: string; code: string; observedAt: number }

/** 자격 증명 원문은 남기지 않고 계정·권한과 실행 경로의 식별값만 계산한다. */
export function accessFingerprint(status: unknown, executable: { path: string; digest: string }, environment: NodeJS.ProcessEnv): AnthropicAccess | null {
  if (!object(status) || status.loggedIn !== true || typeof status.authMethod !== "string" || typeof status.apiProvider !== "string"
    || !path.isAbsolute(executable.path) || !digestPattern.test(executable.digest)) return null;
  if (![status.email, status.orgId, environment.ANTHROPIC_API_KEY, environment.ANTHROPIC_AUTH_TOKEN, environment.CLAUDE_CODE_OAUTH_TOKEN].some(value => typeof value === "string" && value.length > 0)) return null;
  const identity = ["loggedIn", "authMethod", "apiProvider", "email", "orgId", "subscriptionType", "planTier"].map(key => [key, status[key] ?? null]);
  const tokens = ["ANTHROPIC_API_KEY", "ANTHROPIC_AUTH_TOKEN", "CLAUDE_CODE_OAUTH_TOKEN"].map(key => [key, environment[key] ? hash(environment[key]) : null]);
  return { fingerprint: hash(JSON.stringify({ identity, executable, tokens })), expiresAt: typeof status.loginExpiresAt === "string" ? status.loginExpiresAt : null };
}

/** 모델 추론 없이 CLI의 현재 로그인 상태를 확인한다. */
export async function readAnthropicAccess(): Promise<AnthropicAccess | null> {
  try {
    const resolved = await resolveExecutionEnvironment(process.cwd(), "claude");
    if (!resolved.executable) return null;
    const result = await exec(resolved.executable.path, ["auth", "status", "--json"], { timeout: 10_000, maxBuffer: 64 * 1024 });
    return accessFingerprint(JSON.parse(result.stdout), resolved.executable, process.env);
  } catch { return null; }
}

/** Terra의 선택은 app-server에서 검증하고, 여기서는 실행 파일과 로컬 로그인 상태만 확인한다. */
export async function readReviewAccess(provider: ReviewProvider): Promise<AnthropicAccess | null> {
  if (provider === "anthropic") return readAnthropicAccess();
  try {
    const { executable } = await resolveExecutionEnvironment(process.cwd(), "codex");
    if (!executable) return null;
    const { stdout, stderr } = await exec(executable.path, ["login", "status"], { timeout: 10_000, maxBuffer: 64 * 1024 });
    const codexHome = process.env.CODEX_HOME ?? path.join(os.homedir(), ".codex");
    let credentialDigest: string | null = null;
    try {
      const file = path.join(codexHome, "auth.json");
      const stat = await fs.stat(file);
      if (!stat.isFile() || stat.size > 64 * 1024) return null;
      credentialDigest = hash(await fs.readFile(file));
    } catch (error) { if (!(error instanceof Error && "code" in error && error.code === "ENOENT")) throw error; }
    const identity = [executable, stdout.trim(), stderr.trim(), codexHome, credentialDigest,
      ...[process.env.OPENAI_API_KEY, process.env.CODEX_API_KEY].map(key => key ? hash(key) : null)];
    return { fingerprint: hash(JSON.stringify(identity)), expiresAt: null };
  } catch { return null; }
}

export function reviewProviderDirectory(): string {
  return path.join(os.homedir(), ".local", "share", "woo-harness", "providers");
}

function blockFile(provider: ReviewProvider, access: AnthropicAccess, directory: string): string {
  return path.join(directory, `${provider === "anthropic" ? "" : `${provider}-`}${access.fingerprint}.json`);
}

function validBlock(value: unknown, provider: ReviewProvider, fingerprint: string): value is ProviderBlock {
  return object(value) && value.version === 1 && value.provider === provider && value.fingerprint === fingerprint
    && typeof value.receiptDigest === "string" && digestPattern.test(value.receiptDigest)
    && typeof value.code === "string" && value.code.length > 0 && typeof value.observedAt === "number" && Number.isSafeInteger(value.observedAt);
}

/** 같은 인증 상태의 403은 원본 실패가 기록된 동안 재요청하지 않는다. */
export async function reviewAccessBlocked(provider: ReviewProvider, access: AnthropicAccess, directory = reviewProviderDirectory()): Promise<boolean> {
  if (!digestPattern.test(access.fingerprint)) throw new Error("검토 인증 식별값이 올바르지 않습니다.");
  const file = blockFile(provider, access, directory);
  try {
    const handle = await fs.open(file, constants.O_RDONLY | constants.O_NOFOLLOW);
    try {
      const stat = await handle.stat();
      if (!stat.isFile() || stat.size > 16_384) throw new Error("검토 차단 기록의 형식이 올바르지 않습니다.");
      const value: unknown = JSON.parse(await handle.readFile("utf8"));
      if (!validBlock(value, provider, access.fingerprint)) throw new Error("검토 차단 기록이 손상됐습니다.");
      return true;
    } finally { await handle.close(); }
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "ENOENT") return false;
    throw error;
  }
}

/** 실제 403 원문의 해시만 기록한다. 다른 오류는 인증 차단으로 둔갑시키지 않는다. */
export async function rememberReview403(provider: ReviewProvider, raw: string, access: AnthropicAccess, directory = reviewProviderDirectory(), requireExpiryMatch = false): Promise<void> {
  if (!digestPattern.test(access.fingerprint) || Buffer.byteLength(raw) > 1024 * 1024) throw new Error("검토 실패 원문 또는 인증 식별값이 올바르지 않습니다.");
  const value: unknown = JSON.parse(raw);
  if (!object(value) || (provider === "openai" ? !object(value.error) || value.error.code !== 403
    : value.type !== "result" || value.is_error !== true || value.api_error_status !== 403)) throw new Error("검토 실패 원문이 확인된 HTTP 403이 아닙니다.");
  if (requireExpiryMatch && (!access.expiresAt || value.credential_expires_at !== access.expiresAt)) throw new Error("검토 실패 당시와 현재 자격 증명이 일치하지 않습니다.");
  const code = typeof value.api_error_code === "string" && /^[a-zA-Z0-9_.-]{1,128}$/.test(value.api_error_code) ? value.api_error_code : "http_403";
  const block: ProviderBlock = { version: 1, provider, fingerprint: access.fingerprint, receiptDigest: hash(raw), code, observedAt: Date.now() };
  await fs.mkdir(directory, { recursive: true, mode: 0o700 });
  const file = blockFile(provider, access, directory);
  try { await fs.writeFile(file, `${JSON.stringify(block)}\n`, { flag: "wx", mode: 0o600 }); }
  catch (error) {
    if (!(error instanceof Error && "code" in error && error.code === "EEXIST") || !await reviewAccessBlocked(provider, access, directory)) throw error;
  }
}
