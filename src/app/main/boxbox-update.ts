/**
 * @architecture arch.native.lifecycle
 * @implements RESP-NATIVE-LIFECYCLE
 */
import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { delimiter, isAbsolute, join } from "node:path";
import { promisify } from "node:util";
import { nativeCodexEnvironment, resolveNativeCodex } from "../../codex/main/native-command";
import type { BoxboxStatus } from "../../contracts/model/ipc";

const run = promisify(execFile);
const release = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;
const registry = "https://registry.npmjs.org/";

function valid(value: unknown): value is string {
  return typeof value === "string" && release.test(value) && value.split(".").every(n => Number.isSafeInteger(Number(n)));
}

export function installedVersion(value: unknown) {
  if (!value || typeof value !== "object" || !("installed" in value) || !Array.isArray(value.installed)) throw Error("Codex 플러그인 응답 오류");
  const plugin = value.installed.find(item => item?.pluginId === "boxbox@boxbox-plugins" && item.enabled === true && item.installed === true);
  if (!plugin) return null;
  const version: unknown = plugin.version;
  if (typeof version !== "string" || !valid(version.split("-")[0]) || !/^[\d.]+(?:-[\w.-]+)?$/.test(version)) throw Error("BoxBox 설치 버전 오류");
  return version;
}

function newer(latest: string, current: string) {
  const parts = current.split("-")[0]!.split(".").map(Number);
  for (const [i, n] of latest.split(".").map(Number).entries()) {
    if (n !== parts[i]) return n > parts[i]!;
  }
  return current.includes("-");
}

async function installed() {
  const { stdout } = await run(resolveNativeCodex(), ["plugin", "list", "--marketplace", "boxbox-plugins", "--json"],
    { cwd: homedir(), env: nativeCodexEnvironment(), timeout: 10_000, windowsHide: true });
  return installedVersion(JSON.parse(stdout));
}

async function latestVersion() {
  const response = await fetch(registry + "boxbox-plugin/latest", { signal: AbortSignal.timeout(6000), redirect: "error" });
  if (!response.ok) throw Error("npm 조회 실패");
  const data: unknown = await response.json();
  if (!data || typeof data !== "object" || !("name" in data) || data.name !== "boxbox-plugin" || !("version" in data) || !valid(data.version)) throw Error("npm 버전 오류");
  return data.version;
}

export function releaseNotes(text: string, version: string) {
  const section = text.split(/^## /m).find(part => part.startsWith("[" + version + "]"));
  return section?.split("\n").slice(1).join("\n").replace(/^### /gm, "").replaceAll("**", "").trim().slice(0, 1400);
}

async function notes(version: string) {
  const response = await fetch(`https://raw.githubusercontent.com/Woo-JongHo/boxbox/v${version}/CHANGELOG.md`,
    { signal: AbortSignal.timeout(6000), redirect: "error" });
  return response.ok ? releaseNotes(await response.text(), version) : undefined;
}

async function install(version: string) {
  if (!valid(version)) throw Error("잘못된 설치 버전");
  const env = nativeCodexEnvironment();
  const args = ["exec", "--yes", "--registry=" + registry, "--package=boxbox-plugin@" + version, "--", "boxbox", "--codex"];
  let executable = "npm";
  if (process.platform === "win32") {
    const base = (env.PATH ?? "").split(delimiter).find(dir => isAbsolute(dir) && existsSync(join(dir, "node.exe")) && existsSync(join(dir, "node_modules/npm/bin/npm-cli.js")));
    if (!base) throw Error("Node.js와 npm을 찾지 못했습니다.");
    executable = join(base, "node.exe");
    args.unshift(join(base, "node_modules/npm/bin/npm-cli.js"));
  }
  const cwd = await mkdtemp(join(tmpdir(), "www-boxbox-update-"));
  try {
    await run(executable, args, { cwd, env, timeout: 180_000, windowsHide: true });
  } finally {
    await rm(cwd, { recursive: true, force: true });
  }
}

export function createBoxboxUpdater(
  confirm: (current: string, latest: string, changes: string) => Promise<boolean>,
  tools = { installed, latestVersion, notes, install },
) {
  let installedHere: string | undefined;
  let pending: Promise<BoxboxStatus | null> | undefined;
  async function check(target?: string): Promise<BoxboxStatus | null> {
    const current = await tools.installed().catch(() => undefined);
    if (current === undefined) return { current: null, state: "offline" };
    if (!current) return null;
    const latest = await tools.latestVersion().catch(() => null);
    if (!valid(latest)) return { current, state: "offline" };
    if (!newer(latest, current)) return { current, state: installedHere === current ? "installed" : "current" };
    const offer: BoxboxStatus = { current, state: "available", latest };
    if (target !== latest) return offer;
    const changes = await tools.notes(latest).catch(() => undefined);
    if (!await confirm(current, latest, changes || "이 버전의 변경 사항을 불러오지 못했습니다.")) return offer;
    try {
      if (await tools.installed() !== current) return check();
      await tools.install(latest);
      if (await tools.installed() === latest) {
        installedHere = latest;
        return { current: latest, state: "installed" };
      }
    } catch { /* 설치 출력에는 사용자 경로가 포함될 수 있다. */ }
    return { current, state: "failed" };
  }
  return (target?: string) => {
    pending ??= check(target).finally(() => { pending = undefined; });
    return pending;
  };
}
