import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { constants, promises as fs } from "node:fs";
import path from "node:path";
import { promisify } from "node:util";

const git = promisify(execFile);
const copy = promisify(execFile);
const gitEnvironment = { ...process.env, GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: "/dev/null", GIT_OPTIONAL_LOCKS: "0" };

export type Entry = { path: string; kind: "file"; digest: string; mode: number }
  | { path: string; kind: "link"; target: string };

/** Windows가 상대 symlink 대상을 `\\`로 돌려줘도 저장 snapshot은 OS 독립 POSIX 표기로 고정한다. */
export function snapshotLinkTarget(target: string, platform = process.platform): string {
  return platform === "win32" ? target.replace(/\\/g, "/") : target;
}

function within(root: string, target: string): boolean {
  const relative = path.relative(root, target);
  return relative === "" || (!path.isAbsolute(relative) && relative !== ".." && !relative.startsWith(`..${path.sep}`));
}

function safeRelative(value: string): boolean {
  return value.length > 0 && !path.isAbsolute(value) && !value.includes("\\")
    && value.split("/").every(part => part !== "" && part !== "." && part !== ".." && part !== ".git");
}

async function trackedPaths(root: string): Promise<string[]> {
  const { stdout } = await git("git", ["-C", root, "ls-files", "-z", "--cached", "--others", "--exclude-standard", "--deduplicate"], {
    encoding: "buffer", maxBuffer: 32 * 1024 * 1024, env: gitEnvironment,
  });
  const text = stdout.toString("utf8");
  if (!Buffer.from(text, "utf8").equals(stdout)) throw new Error("Git 경로가 올바른 UTF-8이 아닙니다.");
  const names = text.split("\0").filter(Boolean).sort();
  if (names.some(name => !safeRelative(name))) throw new Error("격리 사본에 안전하지 않은 경로가 있습니다.");
  return names;
}

async function capture(root: string): Promise<Entry[]> {
  const entries: Entry[] = [];
  for (const name of await trackedPaths(root)) {
    const file = path.join(root, name);
    let stat;
    try { stat = await fs.lstat(file); }
    catch (error) {
      if (error instanceof Error && "code" in error && error.code === "ENOENT") continue;
      throw error;
    }
    const parent = await fs.realpath(path.dirname(file));
    if (!within(root, parent)) throw new Error(`원본 밖으로 연결된 상위 경로: ${name}`);
    if (stat.isSymbolicLink()) {
      const rawTarget = await fs.readlink(file);
      if (path.isAbsolute(rawTarget) || !within(root, path.resolve(parent, rawTarget)) || !within(root, await fs.realpath(file))) {
        throw new Error(`원본 밖을 가리키는 심볼릭 링크: ${name}`);
      }
      entries.push({ path: name, kind: "link", target: snapshotLinkTarget(rawTarget) });
      continue;
    }
    if (!stat.isFile()) throw new Error(`일반 파일이 아닌 Git 항목: ${name}`);
    const handle = await fs.open(file, constants.O_RDONLY | constants.O_NOFOLLOW);
    try {
      if (!(await handle.stat()).isFile()) throw new Error(`파일이 바뀌었습니다: ${name}`);
      const bytes = await handle.readFile();
      entries.push({ path: name, kind: "file", digest: createHash("sha256").update(bytes).digest("hex"), mode: stat.mode & 0o777 });
    } finally { await handle.close(); }
  }
  return entries;
}

export async function captureProjectSnapshot(project: string): Promise<{ digest: string; entries: Entry[] }> {
  const entries = await capture(await fs.realpath(project));
  if (!entries.length) throw new Error("기록할 Git 파일이 없습니다.");
  return { digest: createHash("sha256").update(JSON.stringify(entries)).digest("hex"), entries };
}

/** 사본의 모든 파일을 식별하고 원본 밖으로 나가는 링크를 거부한다. */
export async function captureDirectorySnapshot(destination: string, options: { ignoreGit?: boolean; ignoreRootNames?: string[] } = {}): Promise<{ digest: string; entries: Entry[] }> {
  const rootStat = await fs.lstat(destination);
  if (!rootStat.isDirectory()) throw new Error("사본 경로는 심볼릭 링크가 아닌 실제 디렉터리여야 합니다.");
  const root = await fs.realpath(destination);
  const actual: Entry[] = [];
  async function walk(directory: string, prefix: string): Promise<void> {
    for (const name of await fs.readdir(directory)) {
      if (!prefix && name === ".git" && options.ignoreGit) continue;
      if (!prefix && options.ignoreRootNames?.includes(name)) continue;
      const relative = prefix ? `${prefix}/${name}` : name;
      const file = path.join(directory, name);
      const stat = await fs.lstat(file);
      if (stat.isSymbolicLink()) {
        const rawTarget = await fs.readlink(file);
        if (path.isAbsolute(rawTarget) || !within(root, path.resolve(directory, rawTarget)) || !within(root, await fs.realpath(file))) {
          throw new Error(`사본 밖을 가리키는 심볼릭 링크: ${relative}`);
        }
        actual.push({ path: relative, kind: "link", target: snapshotLinkTarget(rawTarget) });
      }
      else if (stat.isDirectory()) await walk(file, relative);
      else if (stat.isFile()) {
        const handle = await fs.open(file, constants.O_RDONLY | constants.O_NOFOLLOW);
        try {
          const bytes = await handle.readFile();
          actual.push({ path: relative, kind: "file", digest: createHash("sha256").update(bytes).digest("hex"), mode: stat.mode & 0o777 });
        } finally { await handle.close(); }
      } else throw new Error(`사본에 일반 파일이 아닌 항목이 있습니다: ${relative}`);
    }
  }
  await walk(root, "");
  actual.sort((left, right) => left.path < right.path ? -1 : left.path > right.path ? 1 : 0);
  return { digest: createHash("sha256").update(JSON.stringify(actual)).digest("hex"), entries: actual };
}

/** 사본의 추가·삭제·변경을 모두 검출하며 링크를 따라가지 않는다. */
export async function verifyProjectSnapshot(destination: string, expected: readonly Entry[], options: { ignoreDependencies?: boolean } = {}): Promise<boolean> {
  const actual = await captureDirectorySnapshot(destination, { ignoreGit: true, ignoreRootNames: options.ignoreDependencies ? ["node_modules"] : [] });
  return JSON.stringify(actual.entries) === JSON.stringify(expected);
}

async function headOf(root: string): Promise<string | null> {
  try {
    const { stdout } = await git("git", ["-C", root, "rev-parse", "--verify", "HEAD"], { encoding: "utf8", env: gitEnvironment });
    const head = stdout.trim();
    if (!/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(head)) throw new Error("Git HEAD 형식이 올바르지 않습니다.");
    return head;
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === 128) return null;
    throw error;
  }
}

export async function projectHead(project: string): Promise<string | null> {
  return headOf(await fs.realpath(project));
}

async function createIndependentGit(root: string, dest: string, head: string | null): Promise<void> {
  const { stdout } = await git("git", ["-C", root, "rev-parse", "--show-toplevel"], { encoding: "utf8", env: gitEnvironment });
  if (await fs.realpath(stdout.trim()) !== root) throw new Error("격리 대상은 Git 저장소의 루트여야 합니다.");
  if (!head) {
    await fs.mkdir(dest, { mode: 0o700 });
    await git("git", ["init", "-q", dest], { env: gitEnvironment });
    return;
  }
  await git("git", ["clone", "--quiet", "--no-local", "--no-hardlinks", "--no-checkout", "--", root, dest], { env: gitEnvironment, maxBuffer: 4 * 1024 * 1024 });
  await git("git", ["-C", dest, "remote", "remove", "origin"], { env: gitEnvironment });
  await git("git", ["-C", dest, "read-tree", head], { env: gitEnvironment });
  if (await headOf(dest) !== head) throw new Error("격리 Git HEAD가 원본과 다릅니다.");
}

/** 검증 중 쓰기는 별도 사본에만 허용하며 입력과 사본의 지문을 대조한다. */
export async function copyDirectorySnapshot(source: string, destination: string): Promise<{ digest: string; entries: Entry[] }> {
  const root = await fs.realpath(source);
  const dest = path.join(await fs.realpath(path.dirname(destination)), path.basename(destination));
  if (within(root, dest) || within(dest, root)) throw new Error("후보와 검증 사본은 서로 포함할 수 없습니다.");
  const before = await captureDirectorySnapshot(root);
  try { await fs.lstat(dest); throw new Error("검증 사본 대상이 이미 있습니다."); }
  catch (error) { if (!(error instanceof Error && "code" in error && error.code === "ENOENT")) throw error; }
  const ordinaryCopy = async () => {
    let bytes = 0;
    for (const entry of before.entries) if (entry.kind === "file") bytes += (await fs.stat(path.join(root, entry.path))).size;
    const space = await fs.statfs(path.dirname(dest));
    if (space.bavail * space.bsize < bytes + 256 * 1024 * 1024) throw new Error("검증 사본에 필요한 공간과 최소 여유 256MiB가 부족합니다.");
    const links = process.platform === "win32" ? before.entries.filter(entry => entry.kind === "link") : [];
    const linkPaths = new Set(links.map(entry => entry.path));
    await fs.cp(root, dest, { recursive: true, errorOnExist: true, force: false, verbatimSymlinks: true,
      ...(links.length ? { filter: file => !linkPaths.has(path.relative(root, file).split(path.sep).join("/")) } : {}),
    });
    for (const entry of links) {
      // Windows에서는 파일 링크와 디렉터리 링크를 만들 때 종류를 명시해야 한다.
      const targetType = (await fs.stat(path.join(root, entry.path))).isDirectory() ? "dir" : "file";
      await fs.symlink(entry.target, path.join(dest, entry.path), targetType);
    }
  };
  const sameDevice = (await fs.stat(root)).dev === (await fs.stat(path.dirname(dest))).dev;
  if (process.platform === "darwin" && sameDevice) {
    try { await copy("/bin/cp", ["-c", "-R", "-n", root, dest], { maxBuffer: 1024 * 1024 }); }
    catch (error) {
      let exists = false;
      try { await fs.lstat(dest); exists = true; }
      catch (missing) {
        if (!(missing instanceof Error && "code" in missing && missing.code === "ENOENT")) throw missing;
      }
      if (exists) throw error;
      await ordinaryCopy();
    }
  } else await ordinaryCopy();
  if ((await captureDirectorySnapshot(root)).digest !== before.digest || (await captureDirectorySnapshot(dest)).digest !== before.digest) {
    throw new Error("검증 사본의 입력이 복사 중 바뀌었습니다.");
  }
  return before;
}

/** Git이 보는 현재 파일을 복사하며 기존 대상과 사용자 원본은 덮어쓰지 않는다. */
export async function copyProjectSnapshot(project: string, destination: string): Promise<{ digest: string; entries: Entry[] }> {
  const root = await fs.realpath(project);
  const dest = path.join(await fs.realpath(path.dirname(destination)), path.basename(destination));
  if (within(root, dest) || within(dest, root)) throw new Error("원본과 사본은 서로 포함할 수 없습니다.");
  const before = await capture(root);
  if (!before.length) throw new Error("복사할 Git 파일이 없습니다.");
  const head = await headOf(root);
  await createIndependentGit(root, dest, head);
  for (const entry of before.filter(item => item.kind === "file")) {
    const target = path.join(dest, entry.path);
    await fs.mkdir(path.dirname(target), { recursive: true });
    const source = await fs.open(path.join(root, entry.path), constants.O_RDONLY | constants.O_NOFOLLOW);
    try {
      const bytes = await source.readFile();
      if (createHash("sha256").update(bytes).digest("hex") !== entry.digest) throw new Error(`복사 중 원본이 바뀌었습니다: ${entry.path}`);
      await fs.writeFile(target, bytes, { flag: "wx", mode: entry.mode });
      await fs.chmod(target, entry.mode);
    } finally { await source.close(); }
  }
  for (const entry of before.filter(item => item.kind === "link")) {
    const target = path.join(dest, entry.path);
    await fs.mkdir(path.dirname(target), { recursive: true });
    const type = process.platform === "win32"
      ? (await fs.stat(path.join(root, entry.path))).isDirectory() ? "dir" : "file"
      : undefined;
    await fs.symlink(entry.target, target, type);
  }
  if (await headOf(root) !== head || JSON.stringify(await capture(root)) !== JSON.stringify(before)) throw new Error("복사 중 원본의 Git HEAD·파일 목록이나 내용이 바뀌었습니다.");
  if (!await verifyProjectSnapshot(dest, before)) throw new Error("복사한 파일이 원본 지문과 일치하지 않습니다.");
  return { digest: createHash("sha256").update(JSON.stringify(before)).digest("hex"), entries: before };
}
