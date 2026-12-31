/**
 * @architecture arch.native.lifecycle
 * @implements RESP-NATIVE-LIFECYCLE
 */
import { constants } from "node:fs";
import { open, realpath, stat } from "node:fs/promises";
import { extname, isAbsolute, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";

const MAX_LINK_LENGTH = 8192;
const MAX_ARTIFACT_SIZE = 16 * 1024 * 1024;
const LOCAL_POLICY = "<!doctype html><meta charset=utf-8><meta http-equiv=Content-Security-Policy content=\"default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; font-src data:; base-uri 'none'; form-action 'none'\">";
const PNG_SIGNATURE = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

export function chatWindowWebUrl(value: string): string | null {
  try {
    const url = new URL(value);
    return (url.protocol === "http:" || url.protocol === "https:") && !url.username && !url.password
      ? url.href : null;
  } catch {
    return null;
  }
}

function inside(root: string, target: string): boolean {
  const name = relative(root, target);
  return name !== "" && name !== ".." && !name.startsWith(".." + sep) && !isAbsolute(name);
}

function localPath(value: string): string | null {
  if (isAbsolute(value)) return value;
  try { return fileURLToPath(value); }
  catch { return null; }
}

function failure(message: string) {
  return { ok: false as const, message };
}

export async function resolveChatLinkWindow(value: unknown, roots: readonly string[]) {
  if (typeof value !== "string" || value.length > MAX_LINK_LENGTH) return failure("링크 주소가 올바르지 않습니다.");
  const remote = chatWindowWebUrl(value);
  if (remote) return { ok: true as const, kind: "web" as const, url: remote };
  const requested = localPath(value);
  if (!requested) return failure("웹 주소 또는 로컬 HTML·PNG 주소만 새 창으로 열 수 있습니다.");
  const allowed = roots.filter(root => inside(root, requested));
  if (!allowed.length) return failure("현재 프로젝트 또는 다운로드 폴더의 파일만 열 수 있습니다.");
  const extension = extname(requested).toLowerCase();
  if (![".html", ".htm", ".png"].includes(extension)) return failure("로컬 HTML·PNG 파일만 열 수 있습니다.");

  try {
    const actual = await realpath(requested);
    const canonicalRoots = await Promise.all(allowed.map(root => realpath(root)));
    if (!canonicalRoots.some(root => inside(root, actual)) || extname(actual).toLowerCase() !== extension) {
      return failure("링크가 가리키는 파일은 허용된 폴더 또는 파일 형식의 범위를 벗어납니다.");
    }
    const expected = await stat(actual, { bigint: true });
    const handle = await open(actual, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
    try {
      const file = await handle.stat({ bigint: true });
      const current = await realpath(requested);
      const currentFile = await stat(current, { bigint: true });
      if (current !== actual || [expected, currentFile].some(entry => entry.dev !== file.dev || entry.ino !== file.ino)) {
        return failure("읽는 중 파일의 위치가 바뀌었습니다. 다시 열어 주세요.");
      }
      if (!file.isFile()) return failure("링크가 일반 파일을 가리켜야 합니다.");
      if (file.size > BigInt(MAX_ARTIFACT_SIZE)) return failure("16MB 이하의 로컬 파일만 열 수 있습니다.");
      const size = Number(file.size);
      const bytes = Buffer.alloc(size + 1);
      let offset = 0;
      while (offset < bytes.length) {
        const { bytesRead } = await handle.read(bytes, offset, bytes.length - offset, offset);
        if (bytesRead === 0) break;
        offset += bytesRead;
      }
      if (offset !== size) return failure("읽는 중 파일의 크기가 바뀌었습니다. 다시 열어 주세요.");
      const content = bytes.subarray(0, offset);
      if (extension === ".png") {
        if (!content.subarray(0, PNG_SIGNATURE.length).equals(PNG_SIGNATURE)) return failure("PNG 형식의 파일을 읽을 수 없습니다.");
        return { ok: true as const, kind: "local" as const, url: "data:image/png;base64," + content.toString("base64") };
      }
      const html = content.toString("utf8").replace(/^\s*<!doctype\s+html\s*>/i, "");
      return { ok: true as const, kind: "local" as const,
        url: "data:text/html;charset=utf-8;base64," + Buffer.from(LOCAL_POLICY + html).toString("base64") };
    } finally {
      await handle.close();
    }
  } catch (error) {
    if (error && typeof error === "object" && "code" in error && error.code === "ENOENT") {
      return failure("파일을 찾을 수 없습니다. 파일 이름과 위치를 확인하세요.");
    }
    return failure("로컬 파일을 읽을 수 없습니다.");
  }
}
