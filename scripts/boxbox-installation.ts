/** Codex가 활성화한 로컬 설치만 WWW 저작 하네스에 연결한다. */
import { createHash, randomUUID } from "node:crypto";
import { existsSync, lstatSync, mkdirSync, readFileSync, realpathSync, renameSync, rmdirSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";
import { canonicalToolFromSettings, writeCanonicalArchitecture } from "./generate-architecture.ts";

function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw Error("BoxBox 설치 설정 형식 오류");
  return Object.fromEntries(Object.entries(value));
}

const read = (file: string) => record(JSON.parse(readFileSync(file, "utf8")));
const sha = (file: string) => createHash("sha256").update(readFileSync(file)).digest("hex");

function verify(repo: string, settings: Record<string, unknown>) {
  const snapshot = JSON.parse(readFileSync(path.join(repo, "src/architecture.generated.json"), "utf8"));
  writeCanonicalArchitecture(repo, snapshot, true, canonicalToolFromSettings(settings));
}

export function syncBoxbox(repo: string, codexHome: string, installations: string, check = verify) {
  const file = path.join(repo, ".www/development.local.json");
  const config = path.join(codexHome, "config.toml");
  if (!existsSync(config) || !existsSync(file)) return;
  const stat = lstatSync(file);
  if (!stat.isFile() || realpathSync(path.dirname(file)) !== path.join(realpathSync(repo), ".www")) return;
  const before = readFileSync(file, "utf8");
  const local = record(JSON.parse(before));
  if (!local.architectureCanonical) return;
  const pin = record(local.architectureCanonical);
  const current = pin.version;
  const launcher = "plugin/scripts/boxbox.mjs";
  if (typeof current !== "string" || local.boxboxLauncher !== path.join(installations, current, launcher)) return;

  const registration = readFileSync(config, "utf8");
  const { plugins, marketplaces } = record(Bun.TOML.parse(registration));
  if (!plugins || !marketplaces) return;
  const plugin = record(plugins)["boxbox@boxbox-plugins"];
  const market = record(marketplaces)["boxbox-plugins"];
  if (!plugin || !market || record(plugin).enabled !== true) return;
  const { source, source_type } = record(market);
  if (source_type !== "local" || typeof source !== "string" || path.dirname(source) !== installations) return;
  const version = path.basename(source);
  if (version === current || !/^\d+\.\d+\.\d+(-[\w.-]+)?$/.test(version) || Bun.semver.order(version, current) <= 0) return;

  const cache = path.join(codexHome, "plugins/cache/boxbox-plugins/boxbox", version);
  const runtime = path.join(source, "plugin/runtime.json");
  const cli = path.join(source, "runtime/node_modules/boxbox/dist/cli.js");
  const candidate = path.join(source, launcher);
  const bundle = path.join(source, "bundle.json");
  const pluginFile = path.join(cache, ".codex-plugin/plugin.json");
  const cacheRuntime = path.join(cache, "runtime.json");
  const cacheLauncher = path.join(cache, "scripts/boxbox.mjs");
  const files = [bundle, pluginFile, cacheRuntime, cacheLauncher, candidate, runtime, cli, path.join(path.dirname(cli), "../package.json")];
  const fingerprints = files.map(sha);
  const manifest = read(bundle);
  const cached = read(pluginFile);
  const engine = read(runtime);
  const cliSha256 = sha(cli);
  if (manifest.host !== "codex" || manifest.npmName !== "boxbox-plugin" || manifest.version !== version
    || cached.name !== "boxbox" || cached.version !== version || manifest.engineCliSha256 !== cliSha256
    || engine.node !== local.boxboxNode || engine.cli !== cli || sha(runtime) !== sha(cacheRuntime)
    || sha(candidate) !== sha(cacheLauncher)) throw Error("BoxBox 등록·캐시·설치 정보 불일치");
  for (const target of [...files, engine.node]) {
    if (typeof target !== "string" || !path.isAbsolute(target) || !lstatSync(target).isFile()
      || realpathSync(target).startsWith(realpathSync(repo) + path.sep)) throw Error("저장소 밖의 BoxBox 정규 파일이 필요합니다.");
  }

  const next = { ...local, boxboxLauncher: candidate, architectureCanonical: { ...pin, version, runtime, cli, cliSha256 } };
  check(repo, next);
  const temporary = file + "." + randomUUID();
  const lock = file + ".sync-lock";
  mkdirSync(lock);
  try {
    writeFileSync(temporary, JSON.stringify(next, null, 2) + "\n", { flag: "wx", mode: stat.mode & 0o777 });
    if (files.some((target, i) => sha(target) !== fingerprints[i]) || readFileSync(config, "utf8") !== registration
      || !lstatSync(file).isFile() || readFileSync(file, "utf8") !== before) {
      throw Error("검사 중 BoxBox 설정 또는 설치본 변경");
    }
    renameSync(temporary, file);
  } finally {
    try { rmSync(temporary, { force: true }); } finally { rmdirSync(lock); }
  }
  return version;
}

if (import.meta.main) {
  const installations = process.platform === "win32"
    ? path.join(process.env.LOCALAPPDATA!, "BoxBox/Codex")
    : path.join(process.env.XDG_DATA_HOME || path.join(homedir(), ".local/share"), "boxbox/codex");
  try {
    const updated = syncBoxbox(process.argv[2]!, process.env.CODEX_HOME || path.join(homedir(), ".codex"), installations);
    if (updated) console.log(updated);
  } catch (error) {
    // TOML 파서 오류에는 사용자 설정 원문이 포함될 수 있다.
    console.error(error instanceof Error && error.message.startsWith("BoxBox ") ? error.message : "설치 정보 또는 호환성 검사 실패");
    process.exitCode = 1;
  }
}
